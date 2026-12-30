// Polaris Planner の配布の Vault に、架空の目標とタスクを入れた試験用の Vault を組み立てる。日付は 2027-01-15（金）。
// .obsidian には、設定の JSON と manifest と、Polaris Planner の main.js だけを置く（ほかのプラグインの本体は入れない）。
// 元の設定とテンプレートは fixtures/polaris/distribution.json（配布の Vault から写したもの）。
// 直に動かすと、フォルダーに書き出す：node test/polaris-vault.mjs <新しいフォルダー> [--no-polaris]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { formatDate } from '../src/periodic.mjs'

const FIXTURES = fileURLToPath(new URL('./fixtures/polaris/', import.meta.url))
const DIST = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'distribution.json'), 'utf8'))

export const TODAY = '2027-01-15'
export const NOW = '2027-01-15T08:00'
// 本物の Polaris Planner の main.js。ほかの版で流すときは、環境変数 POLARIS_MAIN_JS にフルパスを入れる。
export const POLARIS_MAIN_JS = process.env.POLARIS_MAIN_JS || path.join(FIXTURES, 'main.js')

// 配布の Vault のフォルダー名、書式、予定の見出し。
export const LAYOUT = Object.freeze({
  sheetFolder: '01_計画',
  dailyFolder: '01_計画',
  taskFolder: '03_タスク',
  projectFolder: '02_プロジェクト',
  templateFolder: '08_テンプレート',
  heading: '今日の予定',
  daily: 'YYYY/[04_日]/YYYY-MM-DD',
  weekly: 'GGGG/[03_週]/GGGG-[W]WW',
  monthly: 'YYYY/[02_月]/YYYY-MM',
  quarterly: 'YYYY/[01_四半期]/YYYY-[Q]Q',
  yearly: 'YYYY/YYYY',
})
const TEMPLATE_NAMES = { daily: 'デイリーノート', weekly: '週間', monthly: '月間', quarterly: '四半期', yearly: '年間' }

const json = (value) => `${JSON.stringify(value, null, 2)}\n`
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// 期間のノートの場所。period は daily・weekly・monthly・quarterly・yearly。
export function polarisNotePath(period, date = TODAY, layout = {}) {
  const at = { ...LAYOUT, ...layout }
  return `${period === 'daily' ? at.dailyFolder : at.sheetFolder}/${formatDate(date, '00:00', at[period])}.md`
}

function sheet(head, work, study, rest) {
  return `${head}\`\`\`polaris-planner\nシート\n\`\`\`\n\n## ターゲット\n\n### 仕事\n\n- [ ] 例：${work}\n\n### 勉強\n\n- [ ] 例：${study}\n\n${rest}`
}
const steps = (text, why = '', image = '') => `## 重要度チェック\n\n${why}\n\n## 具象イメージング\n\n${image}\n\n## リバースプランニング\n\n${text}\n`

function task(status, scheduled, project, extra = '') {
  return `---\n状態: ${status}\n優先度: 通常\n予定日: ${scheduled}\n案件:\n  - "[[${project}]]"\n${extra}tags:\n  - task\n---\n`
}

function planNotes(layout) {
  const at = (period) => polarisNotePath(period, TODAY, layout)
  return {
    [at('yearly')]: sheet('', '動画の発信を仕事の柱にする', '資格の試験に合格する', steps('- [[2027-Q1]]\n\t- 仕事：例：動画を12本公開する\n\t- 勉強：例：問題集を1冊終える', '例：好きな仕事で暮らしたい', '例：机に合格証がある')),
    [at('quarterly')]: sheet('[[2027]]\n\n', '動画を12本公開する', '問題集を1冊終える', steps('- [[2027-01]]\n\t- 仕事：例：動画を4本公開する\n\t- 勉強：例：問題集を120問解く')),
    [at('monthly')]: sheet('[[2027-Q1]] [[2027]]\n\n', '動画を4本公開する', '問題集を120問解く', steps('- [[2027-W02]]（1/11〜1/17）\n\t- 仕事：例：1本目を公開する\n\t- 勉強：例：問題集を30問解く')),
    [at('weekly')]: sheet('[[2027-01]] [[2027-Q1]] [[2027]]\n\n', '1本目を公開する', '問題集を30問解く', steps('- [[2027-01-15|1月15日（金）]]：例：動画の構成を終える')),
    [at('daily')]: `[[2027-W02]]

\`\`\`polaris-planner
今日
\`\`\`

## 頭の中を書き出す

- 構成がまだ白紙。題を先に決めたい

## 実践設定シート

### デイリータスクの選択

- [x] [[動画の題を3つ書く]]
- [ ] [[動画の構成を書く]]
- [ ] [[問題集を8問解く]]
- [ ] 知人にお礼の連絡をする

## ${layout.heading}

- [x] 7:30 - 7:45 [[動画の題を3つ書く]]
- [ ] 20:00 - 20:45 [[動画の構成を書く]]
- [ ] 21:00 - 21:30 [[問題集を8問解く]]

## 今日の記録

- 
`,
    [`${layout.projectFolder}/動画づくり.md`]: '---\nカテゴリー: 仕事\n状態: 進行中\n場所: 自分の机\n並び: 1\n---\n\n```polaris-planner\nプロジェクト\n```\n\n## 進め方\n\n- [x] 題を決める\n- [ ] 1本目を公開する\n',
    [`${layout.projectFolder}/資格の勉強.md`]: '---\nカテゴリー: 勉強\n状態: 進行中\n場所: 自分の机\n並び: 2\n全体の量: 320\n単位: 問\n---\n\n```polaris-planner\nプロジェクト\n```\n',
    [`${layout.taskFolder}/動画の題を3つ書く.md`]: task('完了', '2027-01-15', '動画づくり', '完了日: 2027-01-15\ntimeEstimate: 15\n'),
    [`${layout.taskFolder}/動画の構成を書く.md`]: task('これから', '2027-01-15', '動画づくり', 'timeEstimate: 45\n'),
    [`${layout.taskFolder}/問題集を8問解く.md`]: task('これから', '2027-01-15', '資格の勉強', 'timeEstimate: 30\n目安の量: 8\n'),
    [`${layout.taskFolder}/記事の下書きを書く.md`]: task('これから', '2027-01-18', '動画づくり'),
    // 前からの NoteDock のタスク
    'Tasks/請求書を送る.md': '---\ntitle: "請求書を送る"\ntype: task\nstatus: Not started\nstart: \ndue: 2027-01-18\n---\n',
  }
}

// .obsidian の中の設定。フォルダー名と書式は layout に合わせる。
function obsidianSettings(layout, polaris) {
  const template = (period) => `${layout.templateFolder}/${TEMPLATE_NAMES[period]}`
  const out = structuredClone(DIST.obsidian)
  out['daily-notes.json'] = { folder: layout.dailyFolder, format: layout.daily, template: template('daily'), autorun: false }
  out['templates.json'] = { folder: layout.templateFolder }
  for (const period of Object.keys(TEMPLATE_NAMES)) {
    Object.assign(out['plugins/periodic-notes/data.json'][period], { folder: period === 'daily' ? layout.dailyFolder : layout.sheetFolder, format: layout[period], template: template(period) })
  }
  Object.assign(out['plugins/calendar/data.json'], { weeklyNoteFormat: layout.weekly, weeklyNoteTemplate: template('weekly'), weeklyNoteFolder: layout.sheetFolder })
  out['plugins/obsidian-day-planner/data.json'].plannerHeading = layout.heading
  out['plugins/tasknotes/data.json'].tasksFolder = layout.taskFolder
  const data = out['plugins/polaris-planner/data.json']
  Object.assign(data, { taskFolder: layout.taskFolder, projectFolder: layout.projectFolder, sheetFolder: layout.sheetFolder })
  // 配布の data.json に書いていない項目は、配布と違う値にしたときだけ書く（Polaris Planner の DEFAULTS を使う道も試すため）。
  if (layout.dailyFolder !== LAYOUT.dailyFolder) data.dailyFolder = layout.dailyFolder
  if (layout.daily !== LAYOUT.daily) data.dailyFormat = layout.daily
  if (layout.heading !== LAYOUT.heading) data.heading = layout.heading
  if (layout.templateFolder !== LAYOUT.templateFolder) {
    data.dailyTemplate = `${template('daily')}.md`
    data.projectTemplate = `${layout.templateFolder}/プロジェクト.md`
  }
  if (!polaris) {
    for (const rel of Object.keys(out)) if (rel.startsWith('plugins/polaris-planner/')) delete out[rel]
    out['community-plugins.json'] = out['community-plugins.json'].filter((id) => id !== 'polaris-planner')
  }
  return out
}

// 組み立てた Vault の中身（{ 相対パス: 文字 }）。
// - polaris: false      Polaris Planner を入れていない Vault（ほかのプラグインの設定は残る）
// - obsidian: false     .obsidian のない Vault（Obsidian を使わない人）
// - layout              フォルダー名、書式、予定の見出し（LAYOUT のうち変えるものだけ）
// - settings            .obsidian の中のファイルの直し。{ 'daily-notes.json': { folder: '日誌' } } は項目を混ぜ、null はファイルを消し、
//                       文字と配列はそのまま中身にする（壊れた JSON や BOM の付いたものを置けるように）
// - files               ノートの足し引き。{ 'メモ.md': '…' } で足すか置き換え、null で消す
export function polarisVaultFiles({ polaris = true, obsidian = true, layout: changed = {}, settings = {}, files = {} } = {}) {
  const layout = { ...LAYOUT, ...changed }
  const out = {
    'AGENTS.md': '試験用の Vault。\n',
    'ホーム.md': DIST.notes.ホーム,
    'いつもの1日.md': DIST.notes.いつもの1日,
    ...planNotes(layout),
  }
  for (const [name, text] of Object.entries(DIST.templates)) out[`${layout.templateFolder}/${name}.md`] = text.replace(`## ${LAYOUT.heading}\n`, `## ${layout.heading}\n`)
  if (obsidian) {
    const inside = obsidianSettings(layout, polaris)
    for (const [rel, value] of Object.entries(settings)) inside[rel] = isObject(value) && isObject(inside[rel]) ? { ...inside[rel], ...value } : value
    for (const [rel, value] of Object.entries(inside)) {
      if (value !== null) out[`.obsidian/${rel}`] = typeof value === 'string' ? value : json(value)
    }
    if (polaris) out['.obsidian/plugins/polaris-planner/main.js'] ??= fs.readFileSync(POLARIS_MAIN_JS, 'utf8')
    if (settings['plugins/polaris-planner/main.js'] === null) delete out['.obsidian/plugins/polaris-planner/main.js']
  }
  Object.assign(out, files)
  for (const rel of Object.keys(out)) if (out[rel] === null) delete out[rel]
  return out
}

// 組み立てた Vault を root に書く。書いた中身を返す。
export function writePolarisVault(root, options) {
  const files = polarisVaultFiles(options)
  for (const [rel, text] of Object.entries(files)) {
    const full = path.join(root, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, text)
  }
  return files
}

// フォルダーの全ファイル（隠しファイルと .obsidian も）を { 相対パス: 文字 } で読む。前と後を比べるのに使う。
export function readTree(root) {
  const out = {}
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(next)
      else out[next] = fs.readFileSync(path.join(root, next), 'utf8')
    }
  }
  walk('')
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [root, ...flags] = process.argv.slice(2)
  if (!root || fs.existsSync(root)) throw new Error('まだないフォルダーを1つ渡してください')
  console.log(`${Object.keys(writePolarisVault(root, { polaris: !flags.includes('--no-polaris') })).length} files`)
}
