// 本物の Polaris Planner の main.js を、ディスクの上の Vault で動かす試験の台。Obsidian の代わりは、Polaris Planner が使う分だけ。
// NoteDock の答えと書き込みを、本物と比べるために使う。Obsidian 本体の動きのうち、確かめていないものは「台の決め」と書く。
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

import { POLARIS_MAIN_JS } from './polaris-vault.mjs'

const require = createRequire(import.meta.url)
export const moment = require('./fixtures/polaris/moment.cjs')
const yaml = require('./fixtures/polaris/js-yaml.cjs')

// Polaris Planner が画面に出した知らせ（Notice）の文。
export const notices = []

class Component {
  register() {}
  registerEvent() {}
  registerInterval() {}
  registerDomEvent() {}
  addChild() {}
}
const frontInfo = (text) => {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/)
  return m ? { exists: true, frontmatter: m[1], contentStart: m[0].length } : { exists: false, frontmatter: '', contentStart: 0 }
}
const parseYaml = (text) => yaml.load(text, { schema: yaml.JSON_SCHEMA })
const normalizePath = (p) => p.replace(/[\\/]+/g, '/').replace(/^\/|\/$/g, '').normalize('NFC') || '/'

const obsidian = {
  Plugin: Component,
  PluginSettingTab: class {},
  Setting: class {},
  Notice: class { constructor(text) { notices.push(text) } },
  Modal: class {},
  Keymap: {},
  MarkdownRenderChild: class extends Component {},
  moment,
  normalizePath,
  getLinkpath: (link) => link.split('#')[0],
  getFrontMatterInfo: frontInfo,
  parseYaml,
  stringifyYaml: (value) => yaml.dump(value),
}
const module_ = { exports: {} }
// 画面の部品（ホームと「今日」のブロック）は外に出ていないので、最後に1行足して取り出す。
const source = `${fs.readFileSync(POLARIS_MAIN_JS, 'utf8')}\nmodule.exports.views = { Home, Compass };\n`
new Function('require', 'module', 'window', 'navigator', source)(() => obsidian, module_, { setTimeout, clearTimeout }, {})
export const PolarisPlanner = module_.exports
export const core = PolarisPlanner.core
export const { Home, Compass } = PolarisPlanner.views
// 0.1.2 からの決まり（予定の見出しの候補、前からのデイリーノートの場所、中に持っているテンプレート）がある版か。
export const NEWER = Boolean(core.pickHeading)
// 0.2.0 からの決まり（期間ごとの形、目標の枠）がある版か。
export const FORMS = Boolean(core.firstForm)

// 0.2.0 は、起動のたびに前後3年分のノートの場所を1つずつ計算し、動いているあいだ覚える。台は毎回起動し直すので、そのまま流すと書き込みの試験だけで6分を超え、CI の時間の上限に届く。
// 答えが引数だけで決まる2つの計算（pathAt と startOf）の答えを使い回す（週の始まりの設定は、試験の中で変えない）。
for (const name of ['pathAt', 'startOf']) {
  const own = PolarisPlanner.prototype[name]
  if (!own) continue
  const kept = new Map()
  PolarisPlanner.prototype[name] = function (...args) {
    const key = args.join('\n')
    if (!kept.has(key)) kept.set(key, own.apply(this, args))
    return kept.get(key)
  }
}

// root の Vault を開いた Polaris Planner を返す。today は今日の日付。
// writes に、このプラグインが作った・変えたファイルが入る。store は端末ごとの控え（localStorage）。
export function openPolaris(root, today, store = {}) {
  const full = (file) => path.join(root, file.disk)
  // Obsidian は、ファイルの名前を NFC にそろえて持つ。ディスクの上の名前（disk）で読み書きする。
  const fileOf = (disk) => {
    const name = disk.normalize('NFC')
    return { path: name, disk, basename: name.split('/').pop().replace(/\.md$/, ''), stat: { mtime: fs.statSync(path.join(root, disk)).mtimeMs } }
  }
  // 一覧は、続けて聞かれるあいだ（次の await まで）使い回す。0.2.0 は、3年分の日のノートの場所を1つずつ聞く。
  let listed = null
  const list = () => {
    if (listed) return listed
    queueMicrotask(() => { listed = null })
    return (listed = walkVault())
  }
  const walkVault = () => {
    const out = []
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue
        const rel = dir ? `${dir}/${entry.name}` : entry.name
        if (entry.isDirectory()) walk(rel)
        else if (rel.endsWith('.md')) out.push(fileOf(rel))
      }
    }
    walk('')
    return out
  }
  const get = (p) => list().find((file) => file.path === p) ?? null
  const read = (file) => fs.readFileSync(full(file), 'utf8')
  const writes = []
  const vault = {
    getMarkdownFiles: list,
    getFileByPath: get,
    getFolderByPath: (p) => fs.existsSync(path.join(root, p)),
    createFolder: async (p) => fs.mkdirSync(path.join(root, p)),
    read: async (file) => read(file),
    cachedRead: async (file) => read(file),
    readBinary: async (file) => fs.readFileSync(full(file)),
    process: async (file, change) => {
      const before = read(file)
      const after = change(before)
      if (before !== after) {
        fs.writeFileSync(full(file), after)
        listed = null
        writes.push(`変更 ${file.path}`)
      }
      return after
    },
    create: async (p, text) => {
      fs.writeFileSync(path.join(root, p), text, { flag: 'wx' })
      listed = null
      writes.push(`作成 ${p}`)
      return get(p)
    },
  }
  const metadataCache = {
    // 台の決め：先頭に BOM があっても、プロパティは読める（Polaris Planner の props が、読めている前提で書いてある）。
    getFileCache: (file) => {
      const info = frontInfo(read(file).replace(/^\ufeff/, ''))
      const frontmatter = (info.exists && parseYaml(info.frontmatter)) || {}
      const links = [].concat(frontmatter.案件 || []).filter((value) => /\[\[/.test(value))
      return { frontmatter, frontmatterLinks: links.map((value, i) => ({ key: `案件.${i}`, link: value.replace(/^\[\[|\]\]$/g, '').split('|')[0] })) }
    },
    getFirstLinkpathDest: (name) => {
      const files = list()
      return files.find((file) => file.path === `${name}.md`) ?? files.filter((file) => file.basename === name.split('/').pop()).sort((a, b) => a.path.length - b.path.length)[0] ?? null
    },
  }
  const json = (rel, fallback) => {
    const file = path.join(root, '.obsidian', rel)
    return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\ufeff/, '')) : fallback
  }
  // 有効なプラグインだけが、設定と一緒に見える。
  const plugins = Object.fromEntries(json('community-plugins.json', []).map((id) => [id, { settings: json(`plugins/${id}/data.json`, {}), loadData: async () => json(`plugins/${id}/data.json`, null) }]))
  // 台の決め：core-plugins.json がなければ、Obsidian の初めの設定（デイリーノートは有効）。
  const dailyOn = json('core-plugins.json', { 'daily-notes': true })['daily-notes'] === true
  const app = {
    vault,
    metadataCache,
    fileManager: {
      processFrontMatter: async (file, change) => vault.process(file, (text) => {
        const info = frontInfo(text)
        const front = (info.exists && parseYaml(info.frontmatter)) || {}
        change(front)
        return `---\n${yaml.dump(front)}---\n${info.exists ? text.slice(info.contentStart) : text}`
      }),
    },
    workspace: { trigger() {}, getLeavesOfType: () => [] },
    plugins: { plugins },
    internalPlugins: { getEnabledPluginById: () => (dailyOn ? { options: json('daily-notes.json', {}) } : null) },
    loadLocalStorage: (key) => store[key] ?? null,
    saveLocalStorage: (key, value) => { store[key] = value },
  }
  const plugin = Object.create(PolarisPlanner.prototype)
  const saved = json('plugins/polaris-planner/data.json', null) ?? {}
  return Object.assign(plugin, {
    app,
    settings: { ...(plugin.filledIn?.(saved) ?? { ...core.DEFAULTS, ...saved }), date: '' },
    saved: Object.keys(saved).length ? saved : null,
    sheets: new Map(),
    notes: new Map(),
    rows: [],
    practice: core.readPractice('').parts,
    today: () => today,
    writes,
    store,
    _loaded: true,
    saveData: async () => {}, // 台の決め：設定のファイルは変えない
    queue() {},
  })
}

// 0.2.0 で、人がホームか日のノートを開いたときと同じに、まだ保存していない初めの値を保存したことにする（greet）。
export async function settleIn(plugin) {
  if (!FORMS) return plugin
  await plugin.decide()
  if (plugin.settings.setup === '') await plugin.saveSettings()
  return plugin
}

// 今日のノートを、ホームの「今日のノート」（openDaily）と同じ場所と型で作る。0.2.0 より前は makeNote だけ。
export async function makeDailyOf(plugin, date) {
  await plugin.loadSheets()
  return (await settleIn(plugin)).makeNote(date)
}

// 見るだけで読ませる。タスクもノートも書き換えない。
export async function readPolaris(root, today) {
  const plugin = openPolaris(root, today)
  plugin.lookingBack = () => true
  await plugin.loadSheets()
  await plugin.sync(plugin.dailyPath())
  return plugin
}
