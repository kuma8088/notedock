// タスクのノート（1つのタスクを1つのノートにしたもの）の決まりごと。DOM に頼らない。
import { t } from './i18n/index.mjs'
import { parseFrontmatter, setProperty } from './yaml-lite.mjs'

// ステータスの値。並びはプルダウンの順。値を変えるときはここだけを直す。
// 0.1.8 から、NoteDock がノートに書く値は表示の言語に関わらず英語（本人の決定 A-004 log-024）。
export const TASK_STATUSES = Object.freeze(['Not started', 'In progress', 'Done', 'On hold'])
export const TASK_DEFAULT_STATUS = TASK_STATUSES[0]
// 状態の種類（todo・doing・done・hold）。画面の名前は表の tasks.status.<種類>。
const STATUS_KINDS = Object.freeze({ 'Not started': 'todo', 'In progress': 'doing', Done: 'done', 'On hold': 'hold' })
// 0.1.7 までに書いた日本語の値。読むときは同じ状態として扱う。今あるノートの値は書き換えない。
const LEGACY_STATUSES = Object.freeze({ 未着手: 'Not started', 進行中: 'In progress', 完了: 'Done', 保留: 'On hold' })

// 読んだ値を、今の値（TASK_STATUSES のどれか）にそろえる。前後の空白は外す。0.1.7 までの日本語の値は英語にする。
// 知らない値はそのまま（前後の空白だけ外す）。英語の値の大文字小文字は区別する（done は知らない値）。
export function canonicalStatus(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  return LEGACY_STATUSES[text] ?? text
}

// 状態の種類（todo・doing・done・hold）。知らない値と空は null。
export function statusKind(value) {
  return STATUS_KINDS[canonicalStatus(value)] ?? null
}

// 画面に出す状態の名前（今の表示の言語）。知らない値はそのまま。
export function statusLabel(value) {
  const kind = statusKind(value)
  return kind ? t(`tasks.status.${kind}`) : String(value ?? '')
}
export const TASK_TYPE = 'task'
// タスクのノートを置くフォルダー（Vault の直下）。この下（サブフォルダーを含む）の type: task だけを集める。
export const TASK_FOLDER = 'Tasks'
export const TASK_DATE_KEYS = Object.freeze(['start', 'due'])
// プロパティの並び順。
// 完了にする前の状態を覚えるプロパティ（設計11）。完了にしたときに書き、外したときに消す。作るときは書かない。
export const TASK_STATUS_BEFORE = 'status_before'
const TASK_KEYS = ['title', 'type', 'status', TASK_STATUS_BEFORE, 'start', 'due', 'goal', 'parent']
// 空なら書かない項目。ほかは空でも欄を残し、あとから日付を入れられるようにする。
const OMIT_WHEN_EMPTY = new Set([TASK_STATUS_BEFORE, 'goal', 'parent'])
// 作るときに、いつも二重引用符で囲む項目。
const QUOTED_KEYS = new Set(['title', 'goal', 'parent'])

const DATE = /^\d{4}-\d{2}-\d{2}$/

// parseFrontmatter の items から、type: task のノートかを見分ける。
export function isTaskItems(items) {
  const type = items?.find((item) => item.key === 'type')
  return typeof type?.value === 'string' && type.value.trim() === TASK_TYPE
}

// 先頭のプロパティの部分（開きの --- の行から閉じの --- の行の終わりまで）の文字。なければ null。
// 見分け方はエディター（modes.mjs の frontmatterEnd、markdown-syntax.mjs の Frontmatter）と同じ：
// 1行目の行末の空白を外すと '---'、2行目から先で最初に行末の空白を外すと '---' になる行が閉じ。閉じがなければ null。'...' は閉じにしない。
export function frontmatterBlock(text) {
  const source = String(text ?? '')
  const firstEnd = source.indexOf('\n')
  if (firstEnd < 0 || source.slice(0, firstEnd).trimEnd() !== '---') return null
  let from = firstEnd + 1
  while (from <= source.length) {
    const next = source.indexOf('\n', from)
    const end = next < 0 ? source.length : next
    if (source.slice(from, end).trimEnd() === '---') return source.slice(0, end)
    if (next < 0) break
    from = next + 1
  }
  return null
}

// ノート全体（またはプロパティの部分だけ）の文字から見分ける。
export function isTaskNote(text) {
  const front = frontmatterBlock(text)
  return front ? isTaskItems(parseFrontmatter(front).items) : false
}

// タスクのノートで、その項目をどの欄で出すか。null なら、ほかのノートと同じ決め方にする。
export function taskFieldKind(key, value) {
  if (Array.isArray(value)) return null
  if (key === 'title') return 'text'
  if (key === 'status') return 'status'
  // 値が空か日付のときだけ日付の欄にする。それ以外（行末のコメントつきなど）は文字のまま見せて、隠さない。
  if (TASK_DATE_KEYS.includes(key) && (value === '' || DATE.test(value))) return 'date'
  return null
}

// プルダウンの選択肢。今の値が4つのどれでもなければ（空も含む）、先頭にそのまま足す。
// 0.1.7 までの日本語の値（未着手など）は4つのどれかとみなし、足さない（選ばれているのは selectedStatus）。
export function statusOptions(current) {
  const value = typeof current === 'string' ? current : ''
  return statusKind(value) ? [...TASK_STATUSES] : [value, ...TASK_STATUSES]
}

// プルダウンで選ばれている選択肢の値。日本語の値なら英語の値。開いただけではノートを書き換えない（選び直したときだけ書く）。
export function selectedStatus(current) {
  const value = typeof current === 'string' ? current : ''
  return statusKind(value) ? canonicalStatus(value) : value
}

// 完了を表す値。値を変えるときは TASK_STATUSES も直す（ここ1か所。task-check.mjs はこれを使う）。
export const TASK_DONE_STATUS = 'Done'

// 終わっているものとして扱うか。0.1.7 までの「完了」も終わっている。知らない値は終わっていないとみなす。
export function isTaskDone(status) {
  return statusKind(status) === 'done'
}

// goal・parent の値。[[…]] で送られた値（0.1.4 までの形）はそのまま書き、それ以外（"Tasks/a.md" のようなパス）は
// 前後の空白を外すだけで、[[ ]] で包まない・.md を足さない・外さない。
function linkValueOf(target) {
  if (!target) return ''
  return String(target).trim()
}

// プロパティ欄の1行を直せるか。DOM に頼らない形で決める。
// full: 名前・値・削除をすべて直せる（ふつうの編集）。value: 値だけでも直せる。
// - busy（ノートを動かしている間）は、すべて止める。
// - 入れ子などがある（simple でない）ときは、文字のまま編集するので欄では直さない。
// - 画面が編集できれば、すべて直せる。編集できないノート（画面も編集できない）では、どれも直せない。
// 前は閲覧の表示でもタスクの status・start・due の値だけ直せたが、閲覧の表示をなくしたので、その決まりもなくした。
export function propsRowAccess({ simple = true, viewEditable = false, busy = false } = {}) {
  if (busy || !simple) return { full: false, value: false }
  const full = viewEditable === true
  return { full, value: full }
}

// 日付の欄の確定のしかた。
// 日付の欄は、キーで打っている途中でも日付として成り立つと change が来る（年の1桁目で 0002 になる）。
// そこで、キーで打ったときは欄を離れる（blur）か Enter で確定し、カレンダーから選んだときは change ですぐ確定する。
// 「打った」とみなすのは、数字・Backspace・Delete・矢印のキーだけ（Cmd+Z や Shift などでは立てない）。
// 欄を空にして確定したときは、空の値（due: だけの行）を書く。日付を消す手段として、これは仕様として残す。
export const DATE_FIELD_IDLE = Object.freeze({ typed: false, pending: false })
const DATE_TYPING_KEY = /^(?:[0-9]|Backspace|Delete|ArrowUp|ArrowDown|ArrowLeft|ArrowRight)$/

export function isDateTypingKey(key) {
  return DATE_TYPING_KEY.test(String(key ?? ''))
}

// state: { typed, pending }。event: { type: 'keydown', key, composing } | { type: 'change', focused } | { type: 'blur' }。
// 返り値: 次の { typed, pending } と、今の値を書き込むか（commit）。
export function dateFieldStep(state, event) {
  const { typed = false, pending = false } = state ?? {}
  switch (event?.type) {
    case 'keydown':
      if (event.key === 'Enter') return { typed: false, pending: false, commit: pending }
      if (!event.composing && isDateTypingKey(event.key)) return { typed: true, pending, commit: false }
      return { typed, pending, commit: false }
    case 'change':
      if (typed && event.focused) return { typed, pending: true, commit: false }
      return { typed: false, pending: false, commit: true }
    case 'blur':
      return { typed: false, pending: false, commit: pending }
    default:
      return { typed, pending, commit: false }
  }
}

// タスクのノートのプロパティ（先頭の --- から --- まで）を組み立てる。
// title・goal・parent は、どんな文字でも標準の YAML で文字として読めるように、いつも二重引用符で囲む（\ と " は逃がす）。
// goal・parent は Vault の根からのパス（"Tasks/a.md"）。頭が - や ? のパスも、囲めば読める。
export function buildTaskFrontmatter({ title = '', status = TASK_DEFAULT_STATUS, start = '', due = '', goal = '', parent = '', [TASK_STATUS_BEFORE]: before = '' } = {}) {
  const values = { title, type: TASK_TYPE, status, [TASK_STATUS_BEFORE]: before, start, due, goal: linkValueOf(goal), parent: linkValueOf(parent) }
  let source = '---\n---'
  for (const key of TASK_KEYS) {
    // 親がないときは parent を、goal がないときは goal を、前の状態がないときは前の状態を書かない。
    if (OMIT_WHEN_EMPTY.has(key) && !values[key]) continue
    source = setProperty(source, key, values[key], { quote: QUOTED_KEYS.has(key) })
  }
  return source
}

// タスクのノートを1つ作るときの中身。本文は空、または渡されたもの。本文があれば、末尾を改行1つで終える形にそろえる
// （もう改行で終わっていれば足さない）。
export function buildTaskNote(props = {}, body = '') {
  const text = buildTaskFrontmatter(props) + '\n'
  const rest = body ? String(body).replace(/^\n+/, '') : ''
  if (!rest) return text
  return text + (rest.endsWith('\n') ? rest : rest + '\n')
}

// タスクのノートのプロパティを読む。type: task でなければ null。
export function readTaskProps(text) {
  const front = frontmatterBlock(text)
  if (!front) return null
  const { items } = parseFrontmatter(front)
  if (!isTaskItems(items)) return null
  const get = (key) => {
    const value = items.find((item) => item.key === key)?.value
    return typeof value === 'string' ? value : ''
  }
  return { title: get('title'), status: get('status'), [TASK_STATUS_BEFORE]: get(TASK_STATUS_BEFORE), start: get('start'), due: get('due'), goal: get('goal'), parent: get('parent') }
}
