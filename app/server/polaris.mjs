// 「Polaris Planner と連動」の読み口と、書き込み（仕事の完了、仕事を足す、期間のノートを作る）。.obsidian の中は、FILES の固定の名前だけを読み、書かない。
// 今の resolveNotePath は「.」で始まるフォルダーを断る。その決まりは緩めず、ここだけの読み方を別に持つ。
// 呼ぶのは、連動がオンのときと、設定画面が installed を聞いたときだけ（app.mjs）。オフの人の .obsidian は開かない。
import fs from 'node:fs'
import path from 'node:path'

import { formatDate, isValidDate, periodInfo } from '../src/periodic.mjs'
import { normalizeKey } from '../src/links.mjs'
import { addSelectionRows, hasSelection, linkNameOf, taskNoteText } from '../src/polaris/add.mjs'
import { COPIED_SHA256, CORE_SHA256, blank, core, day as dayOf, isDone } from '../src/polaris/core.generated.mjs'
import { filledOwn, placesOf } from '../src/polaris/place.mjs'
import { baseOf, dailyFormatOf, dailyPathOf, dayOfNote, folderOf, headingOf, isPlainFormat, keyName, linkTo, normalPath, otherDailyOf, parseSheet, plainText, propsOf, readPlanner, rowsIn, rowTicker } from '../src/polaris/read.mjs'
import { nameProblem, plannerView } from '../src/polaris/view.mjs'
import { frontmatterBlock } from '../src/tasks.mjs'
import { deleteProperty, parseFrontmatter, setProperty } from '../src/yaml-lite.mjs'
import { createNoteMemo } from './note-memo.mjs'
import { createNote, readNote } from './notes.mjs'
import { resolveNotePath } from './paths.mjs'
import { knownAs } from './polaris-source.mjs'
import { SETTLE_TIMING, createSettledWriter } from './settled-write.mjs'
import { fingerprint } from './watch.mjs'

export const POLARIS_FILE_MAX = 10 * 1024 * 1024
// 変わったばかりのノートを、待って見直す回数。
const LOOKS = 3
// Polaris Planner の設定のうち、0.2.0 で増えたもの。0.1.x に戻した人の設定に残っていても、使わない。
const SINCE_FORMS = ['setup', 'forms', 'frame', 'practiceSheet', 'showProjects', 'showMemos', 'goalHeadings', 'asBefore', 'told']
// サーバーの今日。画面が今日の日付を送ってこない問い合わせで、場所の表を作る年を決めるのに使う。
const localDay = (now = new Date()) => [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
const pauseFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const FILES = Object.freeze({
  manifest: 'plugins/polaris-planner/manifest.json',
  main: 'plugins/polaris-planner/main.js',
  planner: 'plugins/polaris-planner/data.json',
  periodicNotes: 'plugins/periodic-notes/data.json',
  tasknotes: 'plugins/tasknotes/data.json',
  dayPlanner: 'plugins/obsidian-day-planner/data.json',
  dailyNotes: 'daily-notes.json',
  corePlugins: 'core-plugins.json',
  communityPlugins: 'community-plugins.json',
})
// Polaris Planner が決め打ちで読む、TaskNotes の項目の名前と状態の値。
const TASK_FIELDS = { status: '状態', scheduled: '予定日', projects: '案件', completedDate: '完了日' }
const TASK_STATUSES = ['これから', '完了']
const TODAY_BLOCK = /^```polaris-planner[ \t]*\n[ \t]*今日[ \t]*\n```/m

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// 期間のノートの名前（2027、2027-Q1、2027-01、2027-W02）と、日のノートの名前か。
const PERIOD = /^\d{4}(-Q[1-4]|-(0[1-9]|1[0-2])|-W(0[1-9]|[1-4]\d|5[0-3]))?$/
export function isPeriodName(name) {
  if (typeof name !== 'string') return false
  // 53週のない年の W53 は、次の年の週になる。
  return core.realDate(name) || (PERIOD.test(name) && (!name.includes('W') || core.periods(core.monday(name)).週 === name))
}

// タスクのノートの文 text（改行は LF）のプロパティを change(プロパティ) で直す。変わった項目の行だけを書き換え、変わらなければ同じ文を返す。
// 書き換えられなければ null（先頭の BOM、1階層で読めないプロパティ、直す行に行末のコメントがある。コメントを消さないため）。
// 名前を引用符で囲んである項目（"進んだ量": 5）は、囲んだまま直す。
function editProps(text, change) {
  const before = propsOf(text)
  const after = { ...before }
  change(after)
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => before[key] !== after[key])
  if (!changed.length) return text
  const front = frontmatterBlock(text)
  if (front === null) return null // 先頭に BOM がある
  const { simple, items, lines } = parseFrontmatter(front)
  if (!simple || items.some((item) => changed.includes(keyName(item.key)) && lines.slice(item.start, item.end).some((line) => /\s#/.test(line)))) return null
  let next = front
  for (const key of changed) {
    const written = items.find((item) => keyName(item.key) === key)?.key ?? key
    next = Object.hasOwn(after, key) ? setProperty(next, written, after[key]) : deleteProperty(next, written)
  }
  return next + text.slice(front.length)
}

// 完了にする、または元に戻す。何を変えるかは Polaris Planner の complete と reopen が決める。もうその状態なら同じ文を返す。
export const taskDoneText = (text, done, date) => editProps(text, (props) => (done ? core.complete(props, date) : core.reopen(props)))

// タスクのノートの文 text が、今も書き換えてよい仕事か。書き換えてよければ null。
// 'gone'（「状態」がない、しまってある）か 'recurring'（繰り返し。完了は TaskNotes に任せる）。
function taskProblem(text) {
  const props = propsOf(text)
  if (!core.visible(props)) return 'gone'
  return props.recurrence ? 'recurring' : null
}

// その仕事の行のチェックの並び。時刻や場所が変わっただけなら同じになる。
const marksOf = (rows) => rows.map((row) => `${row.start === null ? '選' : '予'}${row.done ? 'x' : '_'}`).join()

// 日のノートを保存した前と後の行（rowsIn の答え）と、タスクの状態から、その仕事を終わったことにするかを決める。Polaris Planner の sync と同じ決め方。
// Polaris Planner は、前にそろっていた状態を端末に覚えている。NoteDock は端末に覚えないので、保存の前の行がそろっていれば、その状態を使う。
// ただし、行のチェックが前と同じで、行だけが終わっているときは、どちらも変えない（ほかのアプリが付けた、オフの間に付けた、タスクに写せなかった、など）。
// 行を外すと、付けたチェックが失われる。Polaris Planner が、あとでタスクのほうを完了にそろえる。
// 両方が終わっていたのを見たこと（kept が true）があるときだけは、タスクが元に戻されたと分かるので、行を外す。
// before・after は、その仕事のチェックのある行だけ。taskDone はタスクの状態（文字だけの仕事は null）。
// 返り値：{ done, task（タスクのノートも書くか）, rows（行もそろえるか） }。触らないなら null。
export function decideDone(before, after, taskDone, kept) {
  const both = (rows) => core.sidesOf(rows) === '選予'
  const groups = [before.filter((row) => row.start === null), before.filter((row) => row.start !== null)].filter((rows) => rows.length).map((rows) => rows.every((row) => row.done))
  const was = groups.length && groups.every((done) => done === groups[0]) ? groups[0] : undefined
  const line = core.lineDone(core.settled(after, core.sidesOf(before)), was)
  // 文字だけの仕事は、選択と予定の両方に前からあるときだけそろえる。
  if (taskDone === null) return both(before) && both(after) && was !== undefined ? { done: line, task: false, rows: true } : null
  if (line && !taskDone && kept !== true && marksOf(before) === marksOf(after)) return null
  const side = core.winner(line, taskDone, was)
  return { done: side === 'line' ? line : taskDone, task: side === 'line', rows: side === 'task' || both(after) }
}

// notes()：Vault のノート一覧（app.mjs の notes() と同じもの）。batch・statBatch・sliceMs・pause は note-memo.mjs に渡す（テストで小さくする）。
// writer：ノートを書き換える所（settled-write.mjs の createSettledWriter）。書くとき（finish、settle、add）だけ使う。渡さなければ、backups（書く前の中身を残す所）で作る。isOn()：連動が今オンか。待ったあと、書く直前に見直す。
export function createPolaris(root, { notes, isHidden = () => false, isOn = () => true, backups, writer = createSettledWriter(root, { backups }), batch, statBatch, sliceMs = 15, pause } = {}) {
  // 固定の名前 → { fp, value }。変わっていないファイルは読み直さない。
  const kept = new Map()
  // 仕事の key → 最後に押した分（終わるまで）。
  const presses = new Map()
  // 決め直しを待っている仕事の key（settleLater）。
  const rechecking = new Set()
  // 最後に読めた Polaris Planner の設定。同期の途中でファイルが見えないあいだに使う。
  let lastSaved = null
  let realRoot = null
  let memo = null
  let memoKey = ''
  // 計画、プロジェクト、タスクのノートの一覧。自分の場所に同じ期間のノートができると、読むものが変わるので、読み直すたびに今の決まりで選ぶ。
  let memoList = null
  let memoKinds = null
  // 一覧が同じものの間は、同じ Set を使う（リンクの解決の表を作り直さないため）。
  let listedFrom = null
  let known = null
  let actual = null
  // まだ選んでいない期間の、その場で決めた形（decide）。期間の種類 → { key, form }。
  const decided = new Map()
  // 今日の仕事（行の key）→ 行とタスクが最後にそろっていた状態。サーバーが動いているあいだだけ覚える。
  let evenDay = ''
  const even = new Map()
  const wasEven = (date) => {
    if (date !== evenDay) even.clear()
    evenDay = date
    return even
  }

  // .obsidian の中のファイルの、実際の場所。リンクをたどった先が Vault の外なら断る。触るのは realpath の1回だけ。
  function locate(name) {
    realRoot ??= fs.realpathSync(root)
    const real = fs.realpathSync(path.join(root, '.obsidian', ...FILES[name].split('/')))
    const rel = path.relative(realRoot, real)
    if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error('path not allowed')
    return real
  }

  // { state: 'missing' }、{ state: 'bad' }（読めない・大きすぎる・Vault の外・中身がこわれている）、{ state: 'ok', value } のどれか。
  function load(name, parse) {
    try {
      const real = locate(name)
      const fp = fingerprint(real)
      const hit = kept.get(name)
      if (hit?.fp === fp) return { state: 'ok', value: hit.value }
      const stat = fs.statSync(real)
      if (!stat.isFile() || stat.size > POLARIS_FILE_MAX) return { state: 'bad' }
      const value = parse(fs.readFileSync(real, 'utf8').replace(/^\ufeff/, ''))
      // 読む前に取った印で覚える。読んでいる間に変わっても、次に読み直される。
      kept.set(name, { fp, value })
      return { state: 'ok', value }
    } catch (error) {
      return { state: error.code === 'ENOENT' || error.code === 'ENOTDIR' ? 'missing' : 'bad' }
    }
  }
  const json = (check) => (text) => {
    const value = JSON.parse(text)
    if (!check(value)) throw new Error('unexpected shape')
    return value
  }
  // 計算と、書き写した関数が、NoteDock の知っているものと同じなら 'now'（0.2.0）、'previous'（0.1.2）、'older'（0.1.1 まで）のどれか。違えば null。文字として比べるだけで、動かさない。
  const versionOf = (text) => {
    try {
      return knownAs(text, { core: CORE_SHA256, copied: COPIED_SHA256 })
    } catch {
      return null // 作りが変わって、切り出せない
    }
  }

  // 設定画面用。manifest があるかだけを見る。
  function installed() {
    try {
      locate('manifest')
      return true
    } catch {
      return false
    }
  }

  // 設定をまとめて読み、期間ごとの形（forms）と場所の決まり（places。place.mjs の placesOf）を付ける。{ stopped: 知らせ } なら、オフと同じ画面にする。
  function config(today = localDay()) {
    const stop = (kind, params = {}) => ({ stopped: { kind, key: `polaris.notice.${kind}`, params } })
    const read = {
      manifest: load('manifest', json(isObject)),
      planner: load('planner', json((value) => value === null || (isObject(value) && Object.entries(core.DEFAULTS).every(([key, own]) => typeof own !== 'string' || value[key] === undefined || typeof value[key] === 'string')))),
      periodicNotes: load('periodicNotes', json(isObject)),
      tasknotes: load('tasknotes', json(isObject)),
      dailyNotes: load('dailyNotes', json(isObject)),
      corePlugins: load('corePlugins', json((value) => isObject(value) || Array.isArray(value))),
      communityPlugins: load('communityPlugins', json(Array.isArray)),
    }
    if (read.manifest.state === 'missing') return stop('gone')
    for (const [name, { state }] of Object.entries(read)) if (state === 'bad') return stop('unreadable', { file: `.obsidian/${FILES[name]}` })
    const enabled = read.communityPlugins.value ?? []
    // core-plugins.json がなければ、Obsidian の初めの設定（デイリーノートは有効）。前の Obsidian は、有効なものの名前の配列で持つ。
    const cores = read.corePlugins.value ?? { 'daily-notes': true }
    const dailyOn = Array.isArray(cores) ? cores.includes('daily-notes') : cores['daily-notes'] === true
    const version = String(read.manifest.value.version ?? '')
    // 動いているあいだに設定のファイルが見えなくなるか、空になったら、最後に読めた設定のまま（Polaris Planner の onExternalSettingsChange と同じ）。
    const seen = read.planner.value && Object.keys(read.planner.value).length ? read.planner.value : null
    const lost = !seen && lastSaved !== null
    lastSaved = seen ?? lastSaved
    const source = load('main', versionOf).value ?? null
    const saved = lastSaved && source !== 'now' && source !== null ? Object.fromEntries(Object.entries(lastSaved).filter(([key]) => !SINCE_FORMS.includes(key))) : lastSaved
    const conf = {
      version,
      source,
      saved,
      // 見えなくなっているあいだは、自動では書かない（settle と whileOn）。
      lost,
      // 配る Vault の「まだ選んでいない」印だけがある人は、自動で作る・写すをオフから始める。期間ごとの値は、形のちがうものを捨てる（Polaris Planner の filledIn と同じ）。
      settings: { ...core.DEFAULTS, ...(saved?.setup === 'new' && { autoMake: false, autoCopy: false }), ...saved, ...chosenIn(saved), headings: null, otherDaily: null, linked: null, dateAt: null, older: false },
      periodicNotes: enabled.includes('periodic-notes') ? read.periodicNotes.value ?? {} : null,
      dailyNotes: dailyOn ? read.dailyNotes.value ?? {} : null,
      tasknotes: read.tasknotes.value ?? null,
      newer: source !== 'older',
    }
    conf.settings.older = !conf.newer
    if (conf.newer) {
      const { settings } = conf
      const dayPlanner = enabled.includes('obsidian-day-planner') ? load('dayPlanner', json(isObject)) : null
      if (dayPlanner?.state === 'bad') return stop('unreadable', { file: `.obsidian/${FILES.dayPlanner}` })
      // Polaris Planner の lookFor と同じ順。Day Planner の見出しは、決めていなければ「Day planner」、空ならノート全体（*）。
      const planned = dayPlanner ? { plannerHeading: 'Day planner', ...dayPlanner.value }.plannerHeading : null
      const theirs = planned === null ? [] : [planned || '*']
      settings.headings = [settings.heading, ...theirs, core.DEFAULTS.heading]
      settings.linked = (body, at) => linkedTask(body, at, settings)
      // theirDaily と同じ。日のノートの場所を自分で決めた人のノートは、ほかの場所から読まない。
      const own = conf.periodicNotes?.daily?.enabled ? conf.periodicNotes.daily : conf.dailyNotes
      const unset = ['dailyFolder', 'dailyFormat'].every((key) => settings[key] === core.DEFAULTS[key])
      if (own && unset) settings.otherDaily = { folder: normalPath(own.folder || '').replace(/^\/$/, ''), format: own.format || 'YYYY-MM-DD' }
    }
    listing()
    conf.forms = decide(conf, placesOf(conf, known, today))
    conf.places = placesOf(conf, known, today)
    if (conf.settings.setup === '') {
      Object.assign(conf.settings, unset(conf, today))
      conf.places = placesOf(conf, known, today)
    }
    conf.settings.dateAt = conf.places.dateAt
    conf.readOnly = versionProblem(version) ?? fieldProblem(read.tasknotes.value, enabled.includes('tasknotes')) ?? formatProblem(saved) ?? otherProblem(conf)
    return conf
  }

  // 設定が保存されていない人が、初めて入れた人か。ホームのブロックは設定のホームのノート、「シート」のブロックは期間のノートで見る（Vault の全部のノートは読まない）。
  // 前からの人だと分かったら、動いているあいだ覚える。
  let veteran = false
  let newcomerIn = null
  function newcomer(settings) {
    if (veteran) return false
    if (newcomerIn === listedFrom) return true
    const has = (rel, word) => {
      try {
        return known.has(rel) && core.hasBlock(readNote(root, disk(rel)).text, word)
      } catch {
        return false // 読めなければ、ないものとして扱う
      }
    }
    const folder = folderOf(settings, 'sheetFolder')
    const sheet = [...decided.values()].some(({ block }) => block) || [...known].some((rel) => rel.startsWith(folder) && !core.realDate(baseOf(rel)) && core.kindOf(baseOf(rel)) && has(rel, 'シート'))
    veteran = !core.isNewcomer(null, { homeBlock: has(normalPath(settings.homePath), ''), sheetBlock: sheet })
    newcomerIn = veteran ? null : listedFrom
    return !veteran
  }

  // 期間ごとの設定のうち、使える値だけ。
  function chosenIn(saved) {
    const forms = core.byKind(saved?.forms, (form) => Object.hasOwn(core.CHOICES, form))
    return {
      forms: Object.keys(forms).length ? forms : null,
      goalHeadings: core.byKind(saved?.goalHeadings, (name) => name === null || typeof name === 'string'),
      asBefore: core.KINDS.filter((kind) => Array.isArray(saved?.asBefore) && saved.asBefore.includes(kind)),
    }
  }

  // 設定に、まだ何も選んでいない人の値。Polaris Planner が、初めて保存するときに足すもの（unset）と同じ。
  // 初めての人には「まだ選んでいない」印。前からの人は、今の動きのまま。
  function unset(conf, today) {
    const { source, saved, forms, settings } = conf
    if (source === 'now' && !saved && newcomer(settings)) return { setup: 'new', autoMake: false, autoCopy: false }
    const { frame } = core.firstSettings({ saved, newcomer: false, found: {} })
    return { setup: 'kept', asBefore: core.KINDS.filter((kind) => forms[kind] === 'planner'), frame, practiceSheet: source !== 'now' || practiceUsed(conf, today) }
  }

  // 実践設定シートを使ってきた人か。日の型か、この7日の日のノートに、その見出しがあるか（Polaris Planner の practiceUsed と同じ）。
  // Polaris Planner は1回だけ決めて保存するので、場所の設定が同じなら決め直さない。
  let practiceKept = null
  function practiceUsed(conf, today) {
    const { places, settings, forms } = conf
    const own = conf.periodicNotes?.daily?.enabled ? conf.periodicNotes.daily : conf.dailyNotes
    const template = forms.日 === 'planner' ? own?.template || settings.dailyTemplate : places.dailyTemplate()
    const key = JSON.stringify([template, places.spot('日'), settings.dailyFolder, settings.dailyFormat])
    if (practiceKept?.key === key) return practiceKept.used
    let sure = !listedFrom.truncated
    const has = (read) => {
      try {
        return Object.keys(core.readPractice(plainText(read() ?? '')).at).length > 0
      } catch {
        sure = false
        return false
      }
    }
    const days = [0, 1, 2, 3, 4, 5, 6].map((n) => places.dailyPath(core.plus(today, -n))).filter((rel) => known.has(rel))
    const used = Boolean(template && has(() => templateText(template, conf))) || days.some((rel) => has(() => readNote(root, disk(rel)).text))
    if (sure) practiceKept = { key, used }
    return used
  }

  // 期間ごとの形。Polaris Planner で選んであればそれ、なければ、型といちばん新しいノートと枚数から決める。Polaris Planner の decide と同じく、
  // 場所の設定が同じなら、サーバーが動いているあいだは決め直さない。
  function decide(conf, places) {
    const { sheetFolder, dailyFolder, dailyFormat, dailyTemplate, forms } = conf.settings
    return Object.fromEntries(core.KINDS.map((kind) => {
      if (forms?.[kind]) return [kind, forms[kind]]
      const key = JSON.stringify([places.ownPlace(kind), sheetFolder, dailyFolder, dailyFormat, dailyTemplate])
      if (decided.get(kind)?.key === key) return [kind, decided.get(kind).form]
      const { template, latest, count } = places.material(kind)
      let sure = !listedFrom.truncated
      const text = (read) => {
        try {
          return read()
        } catch {
          sure = false
          return null
        }
      }
      const latestText = latest && text(() => readNote(root, disk(latest)).text)
      const form = core.firstForm({ template: template ? text(() => templateText(template, conf)) : null, latest: latestText, count, hasTemplate: Boolean(template) }, kind)
      // ほかのアプリの保存の途中では、ノートが一瞬だけ空に見える。空のノートから決めたことは覚えない。
      if (sure && latestText !== '') decided.set(kind, { key, form, block: core.hasBlock(latestText ?? '', 'シート') })
      return [kind, form]
    }))
  }

  // 型の文。ファイルがなければ、Polaris Planner の中にある同じ名前のもの（0.1.2 から）。どちらもなければ null。改行の形も BOM も、そのまま。
  function templateText(setting, { newer, source, settings }) {
    const from = normalPath(setting)
    const rel = [from, `${from}.md`].find((at) => at.endsWith('.md') && known.has(at))
    if (rel) return fs.readFileSync(resolveNotePath(root, disk(rel)), 'utf8')
    const name = `${from.replace(/\.md$/, '')}.md`
    if (!newer) return null
    // 日の型は、前の版のまま作る人には、前の版の型。
    return core.builtIn(name, source === 'previous' ? { setup: '' } : settings)
  }

  // Polaris Planner の linkedTask と同じ。日のノート at の行の文 body からリンクしているタスクのノート。{ path, done } か null。
  function linkedTask(body, at, settings) {
    listing()
    for (const m of body.matchAll(/(!?)(?:\[\[([^\]|#]+)[^\]]*\]\]|\[[^\]]*\]\(\s*(?:<([^>]*)>|([^)\s]*))[^)]*\))/g)) {
      let to = m[2] ?? m[3] ?? m[4]
      if (m[1] || !to || (m[2] === undefined && /^[a-z][a-z\d+.-]*:/i.test(to))) continue
      if (m[2] === undefined) {
        try {
          to = decodeURIComponent(to.replace(/#.*$/, ''))
        } catch {
          continue
        }
      }
      let dest
      if (/^\.{0,2}\//.test(to)) {
        const full = normalPath(to[0] === '/' ? to : path.posix.join(path.posix.dirname(at), to)).replace(/(\.md)?$/i, '.md')
        dest = known.has(full) ? full : null
      } else dest = linkTo(at, to, known)
      if (!dest || dest.startsWith(folderOf(settings, 'projectFolder'))) continue
      let props
      try {
        props = propsOf(readNote(root, disk(dest)).text)
      } catch {
        continue
      }
      const all = (value) => [value].flat().filter((item) => item !== null && item !== undefined && item !== '')
      const status = String(all(blank(props.状態) ? props.status : props.状態)[0] ?? '').trim()
      const done = /^(?:done|完了)$/i.test(status) || all(props.complete_instances).map(dayOf).includes(dayOfNote(at, settings))
      if (status && (done || !all(props.tags).includes('archived'))) return { path: dest, done }
    }
    return null
  }

  // 日のノートの場所を計算できない書式なら、同じ日付のノートが見つかっても、それが今日のノートだとは言い切れない。
  function formatProblem(settings) {
    const format = dailyFormatOf({ ...core.DEFAULTS, ...settings })
    return isPlainFormat(format) ? null : { key: 'polaris.readonly.format', params: { format } }
  }

  // 前からのデイリーノートの場所を計算できない書式なら、そこに今日のノートがあるのかが分からない。ないことにして書くと、行とタスクが食い違う。
  function otherProblem({ settings: { otherDaily }, places }) {
    return !otherDaily || places.readable('日') ? null : { key: 'polaris.readonly.format', params: { format: otherDaily.format } }
  }

  function versionProblem(version) {
    return load('main', versionOf).value ? null : { key: 'polaris.readonly.version', params: { version } }
  }

  // TaskNotes の項目の名前と状態の値が、Polaris Planner の使うものと違えば、違うものを並べる。
  // 設定のファイルがなく TaskNotes が有効なら、TaskNotes の初めの設定（英語の名前）なので、全部違う。
  function fieldProblem(settings, on) {
    if (!settings && !on) return null
    const fields = Object.entries(TASK_FIELDS).filter(([key, name]) => settings?.fieldMapping?.[key] !== name).map(([, name]) => name)
    const values = Array.isArray(settings?.customStatuses) ? settings.customStatuses.map((status) => status?.value) : []
    const lacks = [...fields, ...TASK_STATUSES.filter((value) => !values.includes(value))]
    return lacks.length ? { key: 'polaris.readonly.tasknotes', params: { names: lacks.join(', ') } } : null
  }

  // 書いてよいか。{ conf }（今の設定）か、書けない理由の { refuse: { key, params } }。ノートを読んで待っている間に、
  // オフにされたり、見るだけに変わったりするので、始めだけでなく、最後の await のあとにも見る。off は、オフのときの理由のキー。
  function writable(off, today) {
    if (!isOn()) return { refuse: { key: off, params: {} } }
    const conf = config(today)
    const refuse = conf.stopped ?? (listing().truncated ? { key: 'polaris.readonly.truncated' } : conf.readOnly)
    return refuse ? { refuse } : { conf }
  }

  // 日のノートに書いてよいかを決める設定。書き込みを待っているあいだに、これが変わったら書かない。
  const wayOf = (conf, date) => conf.stopped ? '' : JSON.stringify([undecided(conf), conf.places.formOf('日'), dailyPathOf(conf.settings, date), otherDailyOf(conf.settings, date), conf.settings.heading, folderOf(conf.settings, 'taskFolder')])

  // Vault の一覧。known は NFC のパスの Set、actual は NFC からディスクの上の名前へ。
  function listing() {
    const listed = notes()
    if (listed !== listedFrom) {
      listedFrom = listed
      known = new Set(listed.known.map(normalizeKey))
      actual = new Map(listed.known.map((rel) => [normalizeKey(rel), rel]))
    }
    return listed
  }
  const disk = (rel) => actual.get(normalizeKey(rel)) ?? rel

  // 計画、プロジェクト、タスクのノートから取り出したもの。変わったノートだけ読み直し、一度に読む量を区切って順番を譲る（note-memo.mjs）。
  function memoFor({ settings, places, forms }) {
    const folders = ['sheetFolder', 'projectFolder', 'taskFolder'].map((key) => folderOf(settings, key))
    const key = JSON.stringify([folders, settings.older, forms, settings.goalHeadings, places.owns])
    const [, projects, tasks] = folders
    // どのノートとして読むかは、ほかのノートが増えたり消えたりしても変わる。覚えを使い回すあいだも、いつも今の決まりで見る。
    memoKinds = (rel) => {
      const at = normalizeKey(rel)
      return { sheet: places.sheetAs(at), props: at.startsWith(projects) || at.startsWith(tasks) }
    }
    memoList = () => {
      const listed = listing()
      return { known: listed.known.filter((rel) => { const kind = memoKinds(rel); return kind.sheet || kind.props }), truncated: listed.truncated }
    }
    if (memo && key === memoKey) return memo
    memoKey = key
    memo = createNoteMemo(root, {
      list: () => memoList(),
      extract: (text, rel) => {
        const { sheet, props } = memoKinds(rel)
        // 前の版の場所のノートは、「ターゲット」で読む。
        const heading = sheet?.own && !sheet.old ? settings.goalHeadings?.[sheet.kind] || '' : ''
        return { sheet: sheet ? parseSheet(text, settings.older, heading) : null, props: props ? propsOf(text) : null }
      },
      batch,
      statBatch,
      sliceMs,
      pause,
    })
    return memo
  }

  // その日のノートの場所。path はディスクの上の名前（なければ null）、place はあるはずの場所（NoteDock で計算できない書式なら null）。
  function dailyAt({ settings }, date) {
    listing()
    let place = dailyPathOf(settings, date)
    if (!place) {
      // 書式が分からないときは、日のノートのフォルダーの中の、その日の名前のノートが1枚だけなら、それを使う。
      const found = [...known].filter((rel) => rel.startsWith(folderOf(settings, 'dailyFolder')) && baseOf(rel) === date)
      if (found.length !== 1) return { place: null, path: null }
      place = found[0]
    }
    // そこになければ、前からのデイリーノートの場所を見る。
    const other = otherDailyOf(settings, date)
    for (const at of [place, other]) {
      if (!at) continue
      const rel = disk(at)
      try {
        const full = resolveNotePath(root, rel)
        if (fs.lstatSync(full).isFile() && !isHidden(full)) return { place: at, path: rel }
      } catch {
        // なければ次を見る
      }
    }
    // まだなければ、作る場所。前からの場所がある人は、そこ。
    return { place: other ?? place, path: null }
  }

  // 日のノート rel の、予定の見出し。ノートがなければ（読めなければ）設定の見出し。
  function headingIn(rel, settings) {
    try {
      return headingOf(plainText(readNote(root, rel).text), normalizeKey(rel), settings)
    } catch {
      return settings.heading
    }
  }

  function dailyNote(conf, date) {
    const at = dailyAt(conf, date)
    try {
      return { ...at, text: at.path === null ? null : readNote(root, at.path).text }
    } catch {
      return { ...at, path: null, text: null }
    }
  }

  // 週から年までのノート（ディスクの上の名前。なければ null）。決まった場所になければ、計画のフォルダーの中の同じ名前のノートなら、置き場所は問わない。
  function sheetNote(conf, name) {
    listing()
    if (conf.places.formOf(core.kindOf(name)) === 'own') {
      const own = conf.places.ownNote(name)
      return own ? disk(own) : null
    }
    const { path: place, theirs } = conf.places.place(name)
    // Periodic Notes の場所に作る期間でも、計画のフォルダーにあれば、そちらが先。
    const first = theirs && conf.places.inFolder(name)
    if (first) return disk(first)
    if (place && known.has(place)) return disk(place)
    if (theirs) return null
    const folder = folderOf(conf.settings, 'sheetFolder')
    const found = [...known].filter((rel) => baseOf(rel) === name && rel.startsWith(folder)).sort((a, b) => a.localeCompare(b, 'ja'))
    return found.length ? disk(found[0]) : null
  }

  // 日のノートか期間のノート（name）に書く中身を用意する。{ path, text } か、作れない理由の { refuse: [{ key, params }, …] }。書かない。
  // 自分の形（own）の期間は、その人の型か白紙のままで、何も足さない。決まりは Polaris Planner の makeNote、place、filled、filledOwn と同じ（同じかどうかは test/polaris-link.test.mjs が本物と比べる）。
  function prepare(conf, name, now) {
    const refuse = (key, params, ...more) => ({ refuse: [{ key, params }, ...more] })
    const readOnly = listing().truncated ? { key: 'polaris.readonly.truncated' } : conf.readOnly
    if (readOnly) return refuse('polaris.make.obsidian', { name }, readOnly)
    const { places } = conf
    const place = places.place(name)
    if (place.problem) return { refuse: [place.problem] }
    const { date } = place
    if (!place.template) return { path: place.path, text: '', whole: true }
    const template = templateText(place.template, conf)
    if (template === null) return refuse('polaris.make.template', { path: normalPath(place.template) })
    const kind = core.kindOf(name)
    // Polaris Planner の形の期間でも、型が自分のものなら、Periodic Notes と同じに埋めるだけ。前の版のまま作る人が、前の版で作れていた場所だけは別。
    if (places.formOf(kind) === 'own' || ((place.theirs || !places.oldWay(kind)) && template !== '' && !core.isPlannerNote(template, kind))) {
      const filled = filledOwn(template, name, place, places.spot(kind).format, now.slice(11, 16))
      return filled.odd === undefined ? { path: place.path, text: filled.text, theirs: place.theirs, whole: true } : refuse('polaris.place.format', { format: filled.odd })
    }
    let odd = null
    const monday = periodInfo('weekly', date).start
    const format = (f, n) => {
      if (!isPlainFormat(f)) odd ??= f
      const day = n === undefined ? date : new Date(Date.parse(`${monday}T00:00Z`) + n * 864e5).toISOString().slice(0, 10)
      return formatDate(day, '00:00', f)
    }
    const text = core.fill(template, { date: name, title: name, time: now.slice(11, 16) }, format)
    return odd === null ? { path: place.path, text: places.renamed(text), theirs: place.theirs } : refuse('polaris.place.format', { format: odd })
  }

  // 期間の名前と同じ名前のノート。Vault 全体で探す。なければ undefined。
  // 探すのは、Polaris Planner と同じく、Polaris Planner の形で作る期間だけ（日は、前の版のまま作る人だけ）。0.1.2 までの版の日は、いつも探し、その人の書式の名前でも探す。
  function sameName({ places, source }, name) {
    const kind = core.kindOf(name)
    const before = source !== 'now'
    if (kind === '日' ? !before && (places.formOf(kind) === 'own' || !places.oldWay(kind)) : places.formOf(kind) === 'own') return undefined
    const names = before && kind === '日' ? [name, places.linkName(name)] : [name]
    return [...known].filter((rel) => names.includes(baseOf(rel))).sort()[0]
  }

  // 日のノートを開くか作る。返り値は次のどれか。呼ぶ側は、作る前に notes() の一覧を新しくしておく。
  // - { path, created }
  // - { path: null, elsewhere: { path, place } }：同じ名前のノートが、ほかの場所にだけある。place は作るとしたらここ、の場所（作れなければ null）。
  //   画面で「ここに作る」を選んだら、anyway: true で呼び直す
  // - { path: null, refuse: [{ key, params }, …] }：作れない理由
  // dryRun なら書かず、{ path, created: false } か、作れるときは { path: null }。
  function makeDaily(conf, date, { now, anyway = false, dryRun = false }) {
    const { path: found } = dailyAt(conf, date)
    if (found) return { path: found, created: false }
    const ready = prepare(conf, date, now)
    const same = anyway ? undefined : sameName(conf, date)
    if (same) return { path: null, elsewhere: { path: disk(same), place: ready.path ?? null } }
    if (ready.refuse) return { path: null, refuse: ready.refuse }
    if (dryRun) return { path: null }
    try {
      createNote(root, ready.path, ready.text)
    } catch (error) {
      if (error.code === 'EEXIST') return { path: ready.path, created: false }
      throw error
    }
    return { path: ready.path, created: true }
  }

  // 週から年までのノートを開くか作る。返り値は makeDaily と同じ。Polaris Planner と同じく、同じ名前のノートがほかの場所にあれば作らない（place は null）。
  // 作るのは name の1枚だけで、上や下の期間のノートは作らず、書き換えない。
  async function makeSheet(conf, name, { now, dryRun = false }) {
    listing()
    const found = sheetNote(conf, name)
    if (found) return { path: found, created: false }
    const ready = prepare(conf, name, now)
    // Periodic Notes の場所では、同じ名前がほかの期間のことがある。同じ場所にあれば、書くときに止まる。
    const same = ready.theirs ? undefined : sameName(conf, name)
    if (same) return { path: null, elsewhere: { path: disk(same), place: null } }
    if (ready.refuse) return { path: null, refuse: ready.refuse }
    if (dryRun) return { path: null }
    const today = now.slice(0, 10)
    const { data, stopped } = await read({ date: today, today })
    const { refuse, conf: after } = writable('polaris.add.off', today)
    if (refuse || stopped) return { path: null, refuse: [refuse ?? stopped] }
    // 読んでいるあいだに、使わない期間になった、場所や型が変わった、なら作らない。
    const again = prepare(after, name, now)
    if (again.refuse) return { path: null, refuse: again.refuse }
    if (JSON.stringify(again) !== JSON.stringify(ready)) return { path: null, refuse: [{ key: 'polaris.make.changed', params: { name } }] }
    try {
      createNote(root, ready.path, sheetText(ready, name, after, data.sheets, today))
    } catch (error) {
      if (error.code === 'EEXIST') return { path: ready.path, created: false }
      throw error
    }
    return { path: ready.path, created: true }
  }

  // テンプレートから作った期間のノートに、上の期間から決まるものを入れる。Polaris Planner の makeNote のあとに、そのノートを開いたとき（growNow）と同じ順。
  // 自分の型か白紙で作ったノート（whole）には、何も入れない。1年のノートが自分の形の人と、前の版が読んでいなかった場所に1年のノートを置く人には、上の目標を写さない。
  function sheetText({ path: at, text, theirs, whole = false }, name, { settings, places, source }, sheets, today) {
    const kind = core.kindOf(name)
    if (whole) return text
    const { up } = core.around(name)
    const above = up.map((key) => sheets.find((sheet) => sheet.期間 === key)).find((sheet) => sheet?.data.names.length)
    // 下の期間へのリンクは、「ノートを先に作る」がオフでも入れる。0.1.2 までの Polaris Planner は、オンのときだけ。
    if (settings.autoMake || source === 'now') text = core.fillSteps(settings.autoMake ? core.inherit(text, above?.data.names ?? []) : text, name, places.linkName)
    // 前の版のまま作る人の、Periodic Notes の場所のノートには、目標を写さない。
    if (theirs && places.oldWay(kind)) return text
    const as = places.sheetAs(at)
    const own = { name: baseOf(at), path: at, file: { path: at }, vague: places.vague(as ?? {}, at), 期間: name, data: parseSheet(text, settings.older) }
    const all = [...sheets, own]
    const yearForm = places.formOf('年')
    const planned = (sheet) => core.isPlan(sheet.data)
    const hasYear = (year) => (yearForm === 'off' ? year === today.slice(0, 4) || all.some((sheet) => sheet.期間.startsWith(year) && planned(sheet)) : all.some((sheet) => sheet.期間 === year && planned(sheet)))
    const inPlan = (sheet) => PERIOD.test(sheet.期間) && planned(sheet) && hasYear(core.around(sheet.期間).up.at(-1) ?? sheet.期間)
    const year = up.at(-1) ?? name
    const unseen = places.oldWay('年') && all.some((sheet) => sheet.期間 === year && sheet.their)
    if (!settings.autoCopy || yearForm === 'own' || unseen || core.past(name, today) || !inPlan(own)) return text
    const goals = core.above(own, all.filter(inPlan), all)
    return goals && core.noTargets(text) ? core.addGoals(core.addHeads(text, goals.sheet.data.names), goals.goals.filter((goal) => goal.group || !goals.sheet.data.names.length)) : text
  }

  // 画面がノートの種類を見分けるためのもの（src/periodic.mjs の periodicNoteOf）。GET /api/periodic と GET /api/polaris の答えに入れる。
  function placesAnswer({ settings, places }) {
    const folder = (path) => normalPath(path).replace(/^\/$/, '')
    const format = dailyFormatOf(settings)
    return {
      dailyFolder: folder(settings.dailyFolder),
      dailyFormat: isPlainFormat(format) ? format : null,
      sheetFolder: folder(settings.sheetFolder),
      otherDaily: settings.otherDaily && places.readable('日') ? settings.otherDaily : null,
      own: places.owns.filter(({ kind }) => places.readable(kind)).map((own) => ({ period: core.PLACES[own.kind][0], folder: folder(own.folder), format: own.format, ...(own.byName && { byName: true }) })),
    }
  }

  // 連動しているときの、日付のノートの場所（periodic.mjs の openPeriodic と periodicMonth に渡す）。連動が止まっていれば { stopped }。
  // answer は GET /api/periodic に足す分。
  function linked() {
    const conf = config()
    if (conf.stopped) return { stopped: conf.stopped }
    const { settings } = conf
    const places = placesAnswer(conf)
    const find = (period, date) => (period === 'daily' ? dailyAt(conf, date).path : sheetNote(conf, periodInfo(period, date).name))
    return {
      answer: {
        source: 'polaris',
        periodicRoot: places.dailyFolder,
        places,
      },
      find,
      // body は openPeriodic が形を確かめたもの。返り値は makeDaily と同じ。dryRun のときは exists と、時間割の見出し（heading）を足す。
      // 日のノートでは答えを、週から年では答えの Promise を返す。
      open({ period, date, now, anyway, dryRun }) {
        const shape = (made) => {
          if (dryRun !== true) return made
          const { created, ...rest } = made
          return { ...rest, exists: made.path !== null, heading: headingIn(made.path, settings) }
        }
        if (period === 'daily') return shape(makeDaily(conf, date, { now, anyway: anyway === true, dryRun: dryRun === true }))
        return makeSheet(conf, periodInfo(period, date).name, { now, dryRun: dryRun === true }).then(shape)
      },
    }
  }

  // 名前を指定して1枚作る（POST /api/polaris/note）。返り値は makeDaily と同じ。
  // link があれば、本文のリンクに書いた名前。その期間の名前（name）を足して返す。期間でなければ { name: null } だけ。
  async function make({ name, link, now, anyway = false, dryRun = false }) {
    const conf = config(now.slice(0, 10))
    if (conf.stopped) return link !== undefined && (conf.stopped.kind === 'gone' || !isPeriodName(link)) ? { name: null } : { path: null, refuse: [conf.stopped] }
    const period = link === undefined ? name : conf.places.periodOf(link)
    if (!period) return { name: null }
    const made = core.realDate(period) ? makeDaily(conf, period, { now, anyway, dryRun }) : await makeSheet(conf, period, { now, dryRun })
    return link === undefined ? made : { ...made, name: period }
  }

  // 設定とノートを読み、計算に渡す形にする。{ conf, data（readPlanner の答え）, note（日のノート）, readOnly }。止まっていれば { stopped }。
  async function read({ date, today }) {
    const conf = config(today)
    if (conf.stopped) return { stopped: conf.stopped }
    const { settings, places } = conf
    const { entries, listed } = await memoFor(conf).refresh()
    const inside = (key) => {
      const folder = folderOf(settings, key)
      return listed.known.filter((rel) => normalizeKey(rel).startsWith(folder))
    }
    const own = (key) => inside(key).filter((rel) => entries.get(rel)?.props).map((rel) => ({ path: normalizeKey(rel), props: entries.get(rel).props }))
    // 一覧にあるのに読めなかった計画のノートは、読めないものとして出す。一覧ができたあとに消えたものは外す。
    // 前の版の場所のノート（old）は、目標の見出しがあるものだけを使う（Polaris Planner の counts）。
    const sheets = listed.known.flatMap((rel) => {
      const as = places.sheetAs(normalizeKey(rel))
      if (!as) return []
      const data = entries.get(rel)?.sheet
      if (as.old && (!data || data.missing.includes('ターゲット'))) return []
      const at = normalizeKey(rel)
      // file と vague は、計算（core.above）が、リンクの先がこのノートかを決めるのに使う。
      const seen = { path: at, file: { path: at }, vague: places.vague(as, at), ...as }
      if (data) return [{ ...seen, data }]
      return fingerprint(path.join(root, rel)) === 'missing' ? [] : [{ ...seen, data: parseSheet(''), error: true }]
    })
    const note = dailyNote(conf, date)
    const readOnly = listed.truncated ? { key: 'polaris.readonly.truncated' } : conf.readOnly
    const text = date === today && !dayClosed(conf) ? note.text : null
    const data = readPlanner({
      settings,
      known,
      sheets,
      projects: own('projectFolder'),
      tasks: own('taskFolder'),
      daily: text === null ? null : { path: note.place, text },
      ...(conf.source === 'now' && { questions: date === today ? questionsIn(conf, today, text) : [] }),
      date,
      today,
    })
    return { conf, data, note, readOnly }
  }

  // オンのときの答え。date はつながりを出す日、today は今日（どちらも画面から受け取る）。
  async function view({ date, today = date }) {
    const { stopped, conf, data, note, readOnly } = await read({ date, today })
    if (stopped) return { on: true, active: false, notices: [stopped] }
    const { settings, places } = conf
    const planned = plannerView(data, { settings, date, today, disk, canWrite: !readOnly, formOf: places.formOf, linkName: places.linkName })
    if (date === today && note.text !== null && !dayClosed(conf)) planned.notices.push(...rowsOnly(data, note, settings, today))
    return {
      on: true,
      active: true,
      version: conf.version,
      readOnly,
      date,
      today,
      style: settings.style === 'question' ? 'question' : 'plain',
      // ノートのパスの頭（「03_タスク/」。いちばん上なら空）。
      places: placesAnswer(conf),
      folders: { sheets: folderOf(settings, 'sheetFolder'), tasks: folderOf(settings, 'taskFolder'), projects: folderOf(settings, 'projectFolder'), daily: folderOf(settings, 'dailyFolder') },
      daily: {
        path: note.path,
        place: note.place,
        heading: note.text === null ? settings.heading : headingOf(plainText(note.text), note.place, settings),
        settings: { heading: settings.heading, headings: settings.headings },
        block: note.text !== null && TODAY_BLOCK.test(plainText(note.text)),
        problem: places.place(date).problem ?? null,
        frame: hasFrame(conf, date, data.sheets, note),
        // 日を「今の自分の形のまま」にした人（0.2.0 から）。ノートに Polaris Planner のブロックを入れるようにすすめない。
        own: conf.source === 'now' && places.formOf('日') === 'own',
      },
      ...planned,
    }
  }

  // 「質問型アクション」に書いた文。0.2.0 では、実践設定シートがオフなら読まない。日のノートに実践設定シートの見出しがなければ、別のノートから読む（readSetup と同じ）。
  function questionsIn({ settings }, today, text) {
    if (!settings.practiceSheet) return []
    const day = core.readPractice(plainText(text ?? ''))
    if (Object.keys(day.at).some((part) => part !== 'デイリータスクの選択')) return day.parts.質問型アクション
    const rel = `${folderOf(settings, 'sheetFolder')}実践設定シート/${today} 実践設定シート.md`
    try {
      return known.has(rel) ? core.readPractice(plainText(readNote(root, disk(rel)).text)).parts.質問型アクション : []
    } catch {
      return []
    }
  }

  // 目標の枠を、その日のノートに出すか。ノートの中に「今日」のブロックがあるかは、画面が今の文で見る。Polaris Planner の Frames と同じ決まり。
  // 0.1.x には枠を消す設定がないので、出すのは 0.2.0 からの人だけ。
  function hasFrame(conf, date, sheets, note) {
    const { settings, places } = conf
    if (conf.source !== 'now' || note.path === null || !settings.frame || places.formOf('日') === 'off' || undecided(conf)) return false
    return core.frameWord({ kind: '日', name: date }, '', sheets, (name) => baseOf(places.linkName(name))) !== ''
  }

  // Polaris Planner を初めて入れて、まだ何も選んでいない人か。0.1.2 までには、この区別がない。
  const undecided = ({ source, settings }) => source === 'now' && settings.setup === 'new'

  // 日のノートの行を読まず、書かないか。まだ何も選んでいない初めての人と、日を使わない人（Polaris Planner の dayClosed と同じ。書式から日付が読めない人は、見るだけにして書かない）。
  const dayClosed = (conf) => undecided(conf) || conf.places.formOf('日') === 'off'

  // 今日のノートの行だけが終わっていて、タスクは終わっていない仕事の知らせ。書いている途中の仕事は、まだそろっていないので見ない。そろっている仕事は、その状態を覚える（decideDone の kept）。
  function rowsOnly(data, note, settings, today) {
    const rows = rowsIn(plainText(note.text), note.place, { settings, known }).filter((row) => row.box)
    const kept = wasEven(today)
    return data.tasks.filter((task) => !task.plain && !task.recurrence && !writer.busy(task.id)).flatMap((task) => {
      const own = rows.filter((row) => row.key === task.id)
      if (!own.length) return []
      const line = core.lineDone(own)
      if (line === isDone(task)) kept.set(task.id, line)
      if (!line || isDone(task)) return []
      const name = baseOf(task.id)
      return [{ kind: 'rowOnly', key: 'polaris.notice.rowOnly', params: { name }, name, path: disk(task.id) }]
    })
  }

  // rel のノートを、change(文) の答えに書き換えられるか。書かずに見るだけ。返り値は settled-write.mjs の write の答えと同じ。
  function canWrite(rel, change, problem = () => null) {
    try {
      const note = readNote(root, rel)
      const wrong = problem(note.text)
      if (wrong) return wrong
      const next = change(note.text)
      return next === null || (next !== note.text && !note.editable) ? 'locked' : 'ok'
    } catch (error) {
      return error.code === 'ENOENT' ? 'gone' : 'failed'
    }
  }

  // 仕事を完了にする、元に戻す（POST /api/polaris/done）。タスクのノートと、続けて今日のノートの行（選択と予定の両方）を書く。
  // id は、その日の答え（view）の仕事にあるものだけ。返り値は { done } か、できなかった理由の { refuse: { key, params } }。
  // 先に2つとも書けるかを見て、書けないなら、どちらも書かない。それでも行だけ書けなかったら（ほかのアプリが書き続けている、など）、
  // タスクはそのまま残し、行だけが残ったことを返す。行は、次に今日のノートを保存したときの settle か、Polaris Planner がそろえる。
  // 書く時刻の選び方と、書いたあとの見届けは settled-write.mjs。途中で同じ仕事をもう一度押したら、前の分はやめて、あとの分だけを書く。
  async function finish({ id, done, date }) {
    const key = normalizeKey(id)
    const before = presses.get(key)
    const press = { next: null, writing: false, jobs: before?.jobs ?? [] }
    if (before) before.next = press
    presses.set(key, press)
    press.result = finishLast({ id, done, date }, press).finally(() => {
      if (presses.get(key) === press) presses.delete(key)
    })
    return press.result
  }

  async function finishLast({ id, done, date }, press) {
    for (let looks = 1; ; looks++) {
      const result = await finishOnce({ id, done, date }, press)
      if (result.dropped) {
        // あとに押した分か、画面で行を戻した分がそろうのを待って、最後の状態を答える。先に答えると、この画面だけ途中の印のまま残る。
        const last = await press.next?.result.catch(() => null)
        await writer.idle(normalizeKey(id))
        return { done: last?.done ?? !done }
      }
      const { path: day } = daily(date)
      if (!result.refuse || press.writing || looks > LOOKS || !justChanged(actual ? disk(id) : null, day)) return result
      await pauseFor(SETTLE_TIMING.after)
    }
  }

  // rels のどれかが、変わったばかりか。ほかのアプリの保存の途中では、ノートが一瞬だけ空に見えるので、そのとき読んだ中身では断らず、少し待って見直す。
  function justChanged(...rels) {
    return rels.some((rel) => {
      try {
        return rel !== null && Date.now() - fs.statSync(resolveNotePath(root, rel)).mtimeMs < SETTLE_TIMING.after
      } catch {
        return false
      }
    })
  }

  // problem に、書き始める前に、連動をオフにされたり、見るだけに変わったりしていないかの確かめを足したもの。
  // 待っているあいだに変わったものがあれば書かない。'off' は、連動をオフにした、見るだけになった。'changed' は、日のノートの形や場所を変えた。
  // jobs は、1つの操作の書き込み。どれかが1行でも書いたあとは、オフになっても、途中で止めない。日のノート（isDay）は、自分がまだ書いていなければ、いつも見る。
  // by は { conf（決めたときの設定）, date, auto（使う人が押したのではなく、保存のあとに動いたもの） }。
  const whileOn = (jobs, { conf, date, auto = false }, problem = () => null, isDay = false) => (text, writing = false) => {
    const begun = jobs.some((job) => job.lines.size)
    if (!begun || (isDay && !writing)) {
      const now = writable('polaris.done.off', date)
      if (!begun && (now.refuse || (auto && now.conf.lost))) return 'off'
      if (now.conf && wayOf(now.conf, date) !== wayOf(conf, date)) return 'changed'
    }
    return problem(text)
  }

  // finish の1回分。書き始めたら press.writing を立てる。もっとあとに押した分があれば { dropped: true }。
  async function finishOnce({ id, done, date }, press) {
    const key = normalizeKey(id)
    const refuse = (kind, params = {}) => ({ refuse: { key: `polaris.done.${kind}`, params } })
    const seen = await view({ date })
    if (press.next) return { dropped: true }
    if (!seen.active) return { refuse: { key: seen.notices[0].key, params: seen.notices[0].params } }
    if (seen.readOnly) return { refuse: seen.readOnly }
    const task = [...seen.tasks, ...seen.upcoming].find((item) => item.id === id)
    if (!task) return refuse('gone')
    const name = task.title
    if (!task.check) return refuse('recurring', { name })
    // 書き始めるまで await を挟まない（ほかの保存が間に入らない）。
    const now = writable('polaris.done.off', date)
    if (now.refuse) return { refuse: { key: now.refuse.key, params: now.refuse.params } }
    const { settings } = now.conf
    const steps = []
    if (!task.plain) steps.push([task.path, (text) => taskDoneText(text, done, date), taskProblem])
    const { path: day, place } = dailyAt(now.conf, date)
    // 文字だけの仕事は、「デイリータスクの選択」の行が元。待っているあいだに名前を変えられて見つからなくなったら、できたとは答えない。
    // 今日のノートの行だけの仕事で、日のノートに書けなくなった（日を使わない設定にした、など）。
    if (task.plain && (!day || dayClosed(now.conf))) return refuse('changed', { name })
    const rowProblem = (text) => (rowsIn(plainText(text), place, { settings, known }).some((row) => row.start === null && row.key === key) ? null : 'gone')
    if (day && !dayClosed(now.conf)) steps.push([day, null, task.plain ? rowProblem : undefined])
    const kinds = { off: 'off', changed: 'changed', locked: done ? 'obsidian' : 'obsidianUndone', busy: 'busy', gone: 'gone', recurring: 'recurring', failed: 'failed' }
    // 行の書き換えは、書き始めるときの文から外す側を決めるので、そのたびに作る。
    const ticker = () => rowTicker(place, key, done, { settings, known }, (line) => press.jobs.some((job) => job.lines.has(line)))
    for (const [rel, change, problem] of steps) {
      const can = canWrite(rel, change ?? ticker(), problem)
      if (can !== 'ok') return refuse(kinds[can], { name, note: baseOf(rel) })
    }
    press.writing = true
    // 続きの行も、初めに渡しておく。待っている途中に NoteDock を閉じても書き切れ、反対に押したときは前の分が全部やめになる。
    const jobs = []
    const wrote = steps.map(([rel, change, problem]) => {
      const one = writer.write(rel, change ?? ticker(), { key, problem: whileOn(jobs, { conf: now.conf, date }, problem, !change), after: jobs.at(-1), whole: Boolean(change) })
      jobs.push(one.job)
      return one
    })
    press.jobs.push(...jobs)
    const rowsWritten = wrote.at(-1).written
    const [first, second = 'ok'] = await Promise.all(wrote.map((one) => one.settled))
    if (first === 'dropped' || second === 'dropped') return { dropped: true }
    if (first === 'off' || second === 'off') return { refuse: writable('polaris.done.off').refuse ?? { key: 'polaris.done.off', params: {} } }
    if (first !== 'ok') {
      if (steps.length > 1 && (await rowsWritten) === 'ok') {
        // 行を書いたあとに、タスクのほうが消され続けた。完了なら、行だけが残ったことを知らせる。外すときは、行の印を戻す。
        if (done) return { refuse: { key: 'polaris.notice.rowOnly', params: { name } } }
        await writer.write(day, rowTicker(place, key, true, { settings, known }), { key }).settled
      }
      return refuse(kinds[first], { name, note: baseOf(steps[0][0]) })
    }
    if (second !== 'ok') return refuse(done ? 'rowsLeft' : 'rowsLeftUndone', { name, note: baseOf(steps[1][0]) })
    if (!task.plain) wasEven(date).set(key, done)
    return { done }
  }

  // 仕事を足す（POST /api/polaris/task）。返り値は { path } か、できなかった理由の { refuse: [{ key, params }, …] }。
  // - 「仕事を足す」：project（プロジェクトのノート。決めないなら ''）と date（する日）。する日が今日なら、今日のノートの「デイリータスクの選択」にも行を足す
  // - 「タスクにする」（line がある）：ノートを1枚作るだけ。line は { due, date, done, body }。元の行は画面が直す
  // 書く順番：今日のノートがなければ作る → 行を書けるかを見る → タスクのノートを作る → 今日のノートに行を書く。
  // 行だけが書けなかったら、タスクは残し、path と refuse（行の書き足し方）の両方を返す。
  async function add({ title, project, date, today, now, line }) {
    const refuse = (key, params = {}) => ({ refuse: [{ key, params }] })
    let seen = await read({ date: today, today })
    // 読んでいるあいだに設定が変わったときも、変わったあとの設定で読み直す。
    const moved = () => !seen.stopped && isOn() && wayOf(seen.conf, today) !== wayOf(config(today), today)
    for (let looks = 1; !seen.stopped && looks <= LOOKS && ((seen.note.text === '' && justChanged(seen.note.path)) || moved()); looks++) {
      if (!moved()) await pauseFor(SETTLE_TIMING.after)
      seen = await read({ date: today, today })
    }
    if (seen.stopped || seen.readOnly) return { refuse: [seen.stopped ?? seen.readOnly] }
    if (moved()) return refuse('polaris.make.changed', { name: title.trim() })
    let ready = writable('polaris.add.off', today)
    if (ready.refuse) return { refuse: [ready.refuse] }
    const { settings, tasknotes } = ready.conf
    const name = title.trim().normalize('NFC')
    const wrong = core.nameError(name, [...known].map(baseOf))
    if (wrong) return { refuse: [nameProblem(wrong)] }
    // 「A.md」という名前だと、[[A.md]] は、作るノート（A.md.md）ではなく A.md を指す。
    if (/\.md$/i.test(name)) return refuse('polaris.name.extension')
    const rel = `${folderOf(settings, 'taskFolder')}${name}.md`
    const create = (fields, body = '') => {
      try {
        const text = taskNoteText(fields, body, tasknotes)
        createNote(root, rel, line?.done ? taskDoneText(text, true, line.date || today) : text)
        return null
      } catch (error) {
        return error.code === 'EEXIST' ? refuse('polaris.name.taken', { name }) : refuse('polaris.add.failed')
      }
    }
    if (line) return create({ date: line.date, due: line.due }, line.body) ?? { path: rel }

    const own = project && normalizeKey(project)
    if (own && !Object.hasOwn(seen.data.projects, own)) return refuse('polaris.add.project')
    const fields = { date, project: own && linkNameOf(own, known) }
    if (date !== today) return create(fields) ?? { path: rel }

    // 日のノートの行を読まない人では、日のノートを作らず、書かない（下で、見出しがない日と同じに書く）。
    const noDaily = dayClosed(ready.conf)
    const daily = noDaily ? {} : makeDaily(ready.conf, today, { now })
    if (daily.elsewhere) return refuse('polaris.add.elsewhere', { name: today, path: daily.elsewhere.path })
    if (daily.refuse) return { refuse: [...daily.refuse, { key: 'polaris.add.none', params: {} }] }
    if (daily.created || (!noDaily && seen.note.text === null)) {
      seen = await read({ date: today, today })
      const { conf } = ready
      ready = writable('polaris.add.off', today)
      if (ready.refuse) return { refuse: [ready.refuse, { key: 'polaris.add.none', params: {} }] }
      if (seen.stopped || seen.note.text === null || wayOf(ready.conf, today) !== wayOf(conf, today)) return { refuse: [{ key: 'polaris.make.changed', params: { name } }] }
    }
    // 足した1回分の、決めたときの設定のままかを見る書き込み。
    const write = (at, change, key, problem, isDay = false) => {
      const jobs = []
      const wrote = writer.write(at, change, { key, problem: whileOn(jobs, { conf: ready.conf, date: today }, problem, isDay) })
      jobs.push(wrote.job)
      return wrote.settled
    }
    // 書き始めるまで await を挟まない（ほかの保存が間に入らない）。
    const { tasks, projects } = seen.data
    // まだ1つも選んでいない日は、今出ている仕事も一緒に選ぶ。1つだけ選ぶと、ほかの仕事が今日から消えるため。
    const shown = tasks.some((task) => dayOf(task.今日) === today) ? [] : core.pickToday(tasks, projects, today, settings.count).map((task) => task.id)
    const place = seen.note.place
    if (noDaily || !hasSelection(plainText(seen.note.text))) {
      // 見出しがない日は、行の代わりに、タスクの「今日」に書く。
      const choose = (text) => editProps(text, (props) => { props.今日 = today })
      const locked = shown.find((task) => canWrite(disk(task), choose, taskProblem) !== 'ok')
      if (locked) return refuse('polaris.add.locked', { note: baseOf(locked) })
      const failed = create({ ...fields, chosen: today })
      if (failed) return failed
      const wrote = await Promise.all(shown.map((task) => write(disk(task), choose, `今日：${task}`, taskProblem)))
      const left = shown.filter((task, i) => wrote[i] !== 'ok').map(baseOf)
      return left.length ? { path: rel, ...refuse('polaris.add.othersLeft', { name, names: left.join(', ') }) } : { path: rel }
    }
    const withNew = new Set(known).add(rel)
    const row = (text) => {
      const there = new Set(rowsIn(plainText(text), place, { settings, known: withNew }).filter((item) => item.start === null).map((item) => item.key))
      return addSelectionRows(text, [...shown, rel].filter((task) => !there.has(task)).map((task) => linkNameOf(task, withNew)))
    }
    if (canWrite(daily.path, row) !== 'ok') return refuse('polaris.add.locked', { note: today })
    const failed = create(fields)
    if (failed) return failed
    const result = await write(daily.path, row, `行：${rel}`, undefined, true)
    if (result === 'ok') return { path: rel }
    return { path: rel, ...(['off', 'changed'].includes(result) ? refuse('polaris.add.changed', { name, note: today }) : refuse('polaris.add.rowLeft', { name, note: today, row: `- [ ] [[${name}]]` })) }
  }

  // 今日のノートを画面から保存したあとに、行のチェックとタスクの完了をそろえる（PUT /api/note）。before は保存の前の文、after は保存した文。
  // rel がその日のノートでないとき、見るだけのとき、止まっているときは何もしない。書けなかった分はそのまま残す（Polaris Planner と同じ）。
  // 今 NoteDock が書いている途中の仕事には触らない。undone は、その途中の行を画面で元に戻した分（settled-write.mjs の saved の答え）で、
  // 書き終えていた行を戻したものとして比べる。
  // 書き始めたら戻る（書き終わりは待たない）。画面の保存を待たせないため。
  // タスクのノートがほかのアプリの保存の途中で、タスクとして読めなかった仕事は、少し待って、そのときの今日のノートの行から決め直す（again）。
  // again は { keys（決め直す仕事の key）, looks（何回目か） }。
  function settle(rel, before, after, today, undone = [], again = null) {
    const conf = config(today)
    if (conf.stopped || conf.readOnly || conf.lost || listing().truncated) return
    const { settings } = conf
    if (dayClosed(conf)) return
    const { path: day, place } = dailyAt(conf, today)
    if (day === null || normalizeKey(day) !== normalizeKey(rel)) return
    const read = (text) => rowsIn(plainText(text), place, { settings, known }).filter((row) => row.box)
    const [was, old, now] = [read(before), read(undone.reduce((text, { change }) => change(text) ?? text, before)), read(after)]
    const unread = new Set()
    // 保存の途中に見えるか。重い機械では、空のまま長くとどまることがあるので、空なら更新日時によらず見直す。
    const midway = (note, text) => text === '' || justChanged(note)
    // 今日のノートも保存の途中で、行が見えないことがある。
    if (again && midway(day, after)) for (const key of again.keys) if (!now.some((row) => row.key === key)) unread.add(key)
    for (const { key, task } of new Map(now.map((row) => [row.key, row])).values()) {
      if (again && (!again.keys.has(key) || writer.busy(key) || presses.has(key))) continue // 待っているあいだに始まった、あとの操作に任せる
      const own = (rows) => rows.filter((row) => row.key === key)
      if (writer.busy(key)) {
        if (marksOf(own(was)) === marksOf(own(now))) continue
        writer.drop(key) // 書き始めるのを待っているあいだに、画面でこの仕事の行を変えて保存した。前の分はやめて、今の行から決め直す
      } else if (!again && rechecking.has(key)) continue // 決め直すときに、初めの保存の前と、そのときの行を比べる。ここで決めると、外したばかりのチェックを付け直す
      let props = null
      if (task) {
        let text
        try {
          text = readNote(root, disk(task)).text
          props = propsOf(text)
        } catch {
          continue
        }
        if (!core.visible(props) && midway(disk(task), text)) unread.add(key)
        if (!core.visible(props) || props.recurrence) continue // タスクとして読めないものと、繰り返しの仕事には触らない
      }
      const decided = decideDone(own(old), own(now), props && isDone(props), wasEven(today).get(key))
      if (!decided) continue
      level(key, task, decided, day, place, today, conf)
    }
    const looks = (again?.looks ?? 0) + 1
    if (unread.size && looks <= LOOKS) settleLater(rel, undone.reduce((text, { change }) => change(text) ?? text, before), today, { keys: unread, looks })
  }

  // settle で決められなかった仕事を、少し待って決め直す。タイマーから動くので、投げない（投げると、サーバーごと止まる）。
  async function settleLater(rel, before, today, again) {
    for (const key of again.keys) rechecking.add(key)
    await pauseFor(SETTLE_TIMING.after)
    for (const key of again.keys) rechecking.delete(key)
    try {
      settle(rel, before, readNote(root, rel).text, today, [], again)
    } catch (error) {
      console.error(error)
    }
  }

  // decideDone の答え decided のとおりに、タスクのノート、今日のノートの行の順に書く。タスクに書けなければ、行には触らない。
  async function level(key, task, decided, day, place, today, conf) {
    const { settings } = conf
    const by = { conf, date: today, auto: true }
    const settled = []
    const jobs = []
    if (decided.task) {
      const wrote = writer.write(disk(task), (text) => taskDoneText(text, decided.done, today), { key, problem: whileOn(jobs, by, taskProblem), whole: true })
      settled.push(wrote.settled)
      jobs.push(wrote.job)
    }
    if (decided.rows) settled.push(writer.write(day, rowTicker(place, key, decided.done, { settings, known }), { key, after: jobs.at(-1), problem: whileOn(jobs, by, undefined, true) }).settled)
    if ((await Promise.all(settled)).every((result) => result === 'ok') && task) wasEven(today).set(key, decided.done)
  }

  // その日のノートの、Polaris Planner の場所。連動の切り替えで、同じ日のノートが2枚にならないかを見るのに使う。
  function daily(date) {
    const conf = config(date)
    if (conf.stopped) return { place: null, path: null }
    return dailyAt(conf, date)
  }

  // 設定画面用。日のノートを置くフォルダー（いちばん上なら空の文字）と、日のノートを作れない理由。連動が止まっていれば、その理由だけ。
  function status(today) {
    const conf = config(today)
    if (conf.stopped) return { stopped: conf.stopped }
    const place = dailyPathOf(conf.settings, today) && dailyAt(conf, today).place
    const { refuse } = writable('polaris.done.off')
    return { ...(refuse ? { readOnly: refuse } : {}), folder: place ? place.split('/').slice(0, -1).join('/') : folderOf(conf.settings, 'dailyFolder').slice(0, -1), problem: conf.places.place(today).problem ?? null }
  }

  // 見るだけの理由か、止まっている理由。なければ null。チャットの Claude に、設定の答えで知らせる（app.mjs の GET /api/settings）。
  function trouble() {
    return writable('polaris.done.off').refuse ?? null
  }

  return { installed, config, trouble, view, daily, status, linked, finish, add, make, settle, reads: () => memo?.reads() ?? 0 }
}

// GET /api/polaris の date と today を確かめる。today がなければ date と同じ。使えなければ null。
export function polarisDates(params) {
  const date = params.get('date')
  const today = params.get('today') ?? date
  return isValidDate(date) && isValidDate(today) ? { date, today } : null
}

// POST /api/polaris/task の中身の形。名前に改行などの、見えない文字は受け取らない。
export function isPolarisTask({ title, project, date, line }) {
  // eslint-disable-next-line no-control-regex
  if (typeof title !== 'string' || /[\x00-\x1f\x7f]/.test(title)) return false
  if (line === undefined) return typeof project === 'string' && isValidDate(date)
  const dated = (value) => value === '' || isValidDate(value)
  return isObject(line) && dated(line.due) && dated(line.date) && typeof line.done === 'boolean' && typeof line.body === 'string'
}
