// Polaris Planner の Vault のファイルの中身から、計算（core.generated.mjs）に渡す形を作る。Polaris Planner の read、plainTasks、
// lostTasks、rowsIn、keyOf、taskOf、sheetList、folder、dailyFormat、dailyPath と同じ答えになるように書いてある
// （同じかどうかは test/polaris-same.test.mjs が本物と比べる）。ファイルにも DOM にも触らない。
// パスは NFC にそろえて扱う（Obsidian と同じ）。ディスクの上の名前に戻すのは、呼ぶ側（server/polaris.mjs）。
import { normalizeKey, resolveWikiTarget } from '../links.mjs'
import { formatDate } from '../periodic.mjs'
import { parseFrontmatter } from '../yaml-lite.mjs'
import { core, day, label } from './core.generated.mjs'

export const baseOf = (path) => path.split('/').pop().replace(/\.md$/, '')

// Obsidian の normalizePath と同じ。「/」は Vault のいちばん上。
export function normalPath(path) {
  return String(path).replace(/[\\/]+/g, '/').replace(/^\/+|\/+$/g, '').replace(/[\u00a0\u202f]/g, ' ').normalize('NFC') || '/'
}

// フォルダーの頭（「01_計画/」。いちばん上なら空）。ノートのパスがこれで始まれば、その中にある。
export function folderOf(settings, key) {
  const path = normalPath(settings[key])
  return path === '/' ? '' : `${path}/`
}

// NoteDock の formatDate が moment と同じ答えになる書式か。使ってよい記号は YYYY GGGG Q MM M DD D WW W と [ ] だけ。
// 同じ文字の続きで見る（DDD は「年の何日目」で、DD と D ではない）。
const FORMAT_TOKENS = new Set(['YYYY', 'GGGG', 'Q', 'MM', 'M', 'DD', 'D', 'WW', 'W'])
export function isPlainFormat(format) {
  const rest = String(format).replace(/\[[^[\]]*\]/g, ' ')
  return !/[[\]\\]/.test(rest) && (rest.match(/([A-Za-z])\1*/g) ?? []).every((run) => FORMAT_TOKENS.has(run))
}

// 日のノートの書式。名前から日付を読むので、終わりが YYYY-MM-DD でなければ初めの設定を使う。
export function dailyFormatOf(settings) {
  const format = String(settings.dailyFormat)
  return /YYYY-MM-DD$/.test(format) ? format : core.DEFAULTS.dailyFormat
}

// 日のノートの場所。NoteDock で計算できない書式なら null。
export function dailyPathOf(settings, date) {
  const format = dailyFormatOf(settings)
  return isPlainFormat(format) ? normalPath(`${settings.dailyFolder}/${formatDate(date, '00:00', format)}.md`) : null
}

// Polaris Planner の設定が初めの値のままの人の、前からのデイリーノートの場所（settings.otherDaily。0.1.2 から。server/polaris.mjs の config が入れる）。なければ、または NoteDock で計算できない書式なら null。
export function otherDailyOf({ otherDaily }, date) {
  return otherDaily && isPlainFormat(otherDaily.format) ? normalPath(`${otherDaily.folder}/${formatDate(date, '00:00', otherDaily.format)}.md`) : null
}

// 日のノートの場所から、その日付。名前の終わりが日付でない書式の人は、settings.dateAt（server/polaris.mjs の config が入れる）で引く。
export const dayOfNote = (path, { dateAt }) => dateAt?.(path) ?? baseOf(path).slice(-10)

// 日のノートの文 text で、予定を読む見出し。0.1.2 からは、候補（settings.headings）のうち予定が書いてあるものを使う。path は日のノートの場所。
// settings.linked(行の文, path) は、予定がどの見出しにもないときに、タスクへのリンクだけの行を探すためのもの（server/polaris.mjs の linkedTask）。
export function headingOf(text, path, settings) {
  return (settings.headings && core.pickHeading(text, settings.headings, dayOfNote(path, settings), settings.linked && ((body) => settings.linked(body, path)))) || settings.heading
}

// 読むときにそろえる：先頭の BOM と CRLF。
export function plainText(text) {
  return text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
}

// 項目の名前。YAML では、引用符で囲んで書いてもよい（"進んだ量": 5）。
export const keyName = (key) => key.match(/^(["'])(.*)\1$/)?.[2] ?? key

// 引用符で囲んだ値の中身。後ろにコメントがあってもよい。囲んでいなければ null。
const QUOTED = [[/^"((?:[^"\\]|\\.)*)"(?:\s+#.*)?$/, /\\(["\\])/g, '$1'], [/^'((?:[^']|'')*)'(?:\s+#.*)?$/, /''/g, "'"]]
function unquoted(raw) {
  for (const [form, escaped, plain] of QUOTED) {
    const found = raw.match(form)
    if (found) return found[1].replace(escaped, plain)
  }
  return null
}
const withoutComment = (raw) => raw.replace(/(?:^|\s+)#.*$/, '')

// 一覧の値（「- a」を並べた形と、[a, b]）を、lines の start 行目（項目の名前の行）から読む。一覧でなければ null。
// yaml-lite.mjs の parseFrontmatter は、行末のコメントを値に含めるので使わない（オフの人のプロパティ欄が使うため、あちらは変えない）。
function listAt(lines, start) {
  const head = lines[start].replace(/^[^:]*:\s*/, '').trim()
  const itemOf = (raw) => unquoted(raw) ?? withoutComment(raw)
  if (head.startsWith('[')) {
    let flow = head
    for (let i = start + 1; !/\](\s+#.*)?$/.test(flow) && /^\s+\S/.test(lines[i] ?? ''); i++) flow = `${withoutComment(flow)} ${lines[i].trim()}`
    const inner = flow.match(/^\[(.*)\](?:\s+#.*)?$/)?.[1]
    return inner === undefined ? null : (inner.match(/\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,])+/g) ?? []).map((raw) => itemOf(raw.trim())).filter(Boolean)
  }
  if (withoutComment(head) !== '') return null
  const items = []
  for (const line of lines.slice(start + 1)) {
    if (/^\s*(#.*)?$/.test(line)) continue
    const raw = line.match(/^\s*-(?:\s+(.*))?$/)
    if (!raw || line === '---') break
    items.push(itemOf((raw[1] ?? '').trim()))
  }
  return items.length ? items : null
}

// ノートのプロパティ。引用符のない数字は数にする（「時刻: 540」は分の数。文字で渡すと9時と読まれない）。
export function propsOf(text) {
  const front = plainText(text).match(/^---\n(?:[\s\S]*?\n)?---(?=\n|$)/)
  if (!front) return {}
  const { items, lines } = parseFrontmatter(front[0])
  return Object.fromEntries(items.map(({ key: raw, value, start }) => {
    const key = keyName(raw)
    const list = listAt(lines, start)
    if (list || typeof value !== 'string') return [key, list ?? value]
    const text = unquoted(lines[start].slice(lines[start].indexOf(':') + 1).trim())
    if (text !== null) return [key, text]
    const bare = withoutComment(value)
    if (bare === '' || bare === '~' || bare === 'null') return [key, null]
    return [key, /^-?\d+(\.\d+)?$/.test(bare) ? Number(bare) : bare]
  }))
}

// older なら 0.1.1 までと同じく、引用と囲み（>）の記号を外さずに読む。記号を、計算が知らない1文字に替えて渡し、答えで戻す。
// heading は、「ターゲット」の代わりに目標を書いている見出し（Polaris Planner の設定の goalHeadings）。
export function parseSheet(text, older = false, heading = '') {
  if (!older) return core.parseSheet(plainText(text), { heading })
  return JSON.parse(JSON.stringify(core.parseSheet(plainText(text).replace(/^(\s*)>/gm, '$1\ue000'), { heading })).replaceAll('\ue000', '>'))
}

// 予定と「デイリータスクの選択」の行に、つながるタスクの場所（task）と、同じ仕事を見分ける名前（key）を付ける。
export function rowsIn(text, path, { settings, known }) {
  return [...core.readSchedule(text, headingOf(text, path, settings)), ...core.readPractice(text).rows].map((row) => {
    const task = taskOfRow(row, path, { settings, known })
    return { ...row, task, key: task || `文字：${label(row.text)}` }
  })
}

function taskOfRow(row, path, { settings, known }) {
  const dest = row.link && linkTo(path, row.link, known)
  return dest && dest.startsWith(folderOf(settings, 'taskFolder')) ? dest : ''
}

// 日のノートの文で、その仕事（key は rowsIn のもの）の行のチェックを付ける、外す。選択と予定の両方を直す（Polaris Planner の tick）。
export function tickRows(text, path, key, done, { settings, known }) {
  return core.tick(text, headingOf(text, path, settings), (row) => (taskOfRow(row, path, { settings, known }) || `文字：${label(row.text)}`) === key, done)
}

// tickRows と同じ書き換えを、1行ずつ書いても終わりまで進むようにしたもの。返り値は、文を渡すと直した文を返す関数で、書き終わるまで同じものを使う。
// 外すとき、tickRows は「全部の行に印がある」側（選択か予定）だけを外す。1行外したところで残りに触らなくなるので、外す側を初めに決めておく。
// 付けている途中で外すと、一部の行だけに印があり、上の決め方では外れない。ticked(行の文字) は、前に押した分が印を付けた行か。その行も外す。
export function rowTicker(path, key, done, { settings, known }, ticked = () => false) {
  if (done) return (text) => tickRows(text, path, key, true, { settings, known })
  let sides = null
  return (text) => {
    const rows = rowsIn(text, path, { settings, known }).filter((row) => row.box && row.key === key)
    const side = (row) => row.start === null
    sides ??= [true, false].filter((which) => rows.some((row) => side(row) === which) && rows.every((row) => side(row) !== which || row.done))
    const lines = text.split('\n')
    for (const row of rows) if (row.done && (sides.includes(side(row)) || ticked(lines[row.line]))) lines[row.line] = lines[row.line].replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[.\]/, '$1[ ]')
    return lines.join('\n')
  }
}

export function linkTo(from, link, known) {
  const file = link.split('#')[0]
  const found = file && resolveWikiTarget(from, file, known)
  return found?.exists ? normalizeKey(found.path) : null
}

// タスクのノートにつながっていない、文字だけの仕事。「デイリータスクの選択」に書いたものだけを扱う。
function plainTasks(rows, date) {
  const out = []
  for (const key of new Set(rows.filter((row) => row.start === null && !row.task).map((row) => row.key))) {
    const own = rows.filter((row) => row.key === key)
    const at = own.find((row) => row.start !== null)
    const done = own.filter((row) => row.start === null).every((row) => row.done)
    out.push({
      id: key,
      name: own[0].text.replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1'),
      project: '',
      plain: key,
      今日: date,
      状態: done ? '完了' : 'これから',
      ...(done && { 完了日: date }),
      ...(at && { 時刻: `${Math.floor(at.start / 60)}:${String(at.start % 60).padStart(2, '0')}`, timeEstimate: at.minutes }),
    })
  }
  return out
}

// - settings：初めの設定（DEFAULTS）に data.json を重ねたもの
// - known：Vault の全部のノートのパス（NFC）の Set。リンクの行き先を探すのに使う
// - sheets：年から週までのノート [{ path, data（parseSheet の答え）, error, 期間・own・placed・old（place.mjs の sheetAs の答え。なければ、名前を期間とする） }]。日のノートは入っていてもよい
// - projects・tasks：[{ path, props（propsOf の答え） }]
// - daily：今日のノート { path, text }。なければ null
// - questions：「質問型アクション」に書いた文
// - date：つながりを出す日。today：今日。仕事はいつも今日のもの
export function readPlanner({ settings, known, sheets, projects, tasks, daily, questions = daily ? core.readPractice(plainText(daily.text)).parts.質問型アクション : [], date, today }) {
  const sheetList = sheets
    .filter(({ path }) => !core.realDate(baseOf(path)))
    .map(({ path, data, error = false, ...as }) => ({ path, name: baseOf(path), 期間: baseOf(path), ...as, data, error }))
    .sort((a, b) => a.path.localeCompare(b.path, 'ja')) // 同じ期間が2枚あっても、毎回同じほうを出す
  const byPath = {}
  for (const { path, props } of projects) {
    if (!props.状態) continue
    // 休んだ仕事は、再開する日が来たら進行中として扱う。
    const back = props.状態 === '休み' && core.realDate(day(props.再開する日)) && day(props.再開する日) <= today
    byPath[path] = { ...props, 状態: back ? '進行中' : props.状態, id: path, name: baseOf(path) }
  }
  const text = daily ? plainText(daily.text) : ''
  const rows = daily ? rowsIn(text, daily.path, { settings, known }) : []
  const own = tasks.map(({ path, props }) => {
    // 案件は、最初のリンクだけを使う。
    const first = [props.案件].flat().map((value) => String(value ?? '').match(/\[\[([^\]|]+)/)?.[1]).find(Boolean)
    const dest = first && linkTo(path, first, known)
    return { ...props, id: path, name: baseOf(path), project: dest && byPath[dest] ? dest : '' }
  }).filter((task) => core.visible(task))
  const all = [...core.applySchedule(own, rows, today), ...plainTasks(rows, today)]
  const ids = new Set(all.map((task) => task.id))
  return {
    sheets: sheetList,
    plan: core.plan(sheetList, date),
    projects: byPath,
    tasks: all,
    // 選んだのに、タスクとして読めないノート（「状態」がない、しまってある）。
    lost: [...new Set(rows.filter((row) => row.start === null && row.task && !ids.has(row.task)).map((row) => row.task))],
    questions,
  }
}
