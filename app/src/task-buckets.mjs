// サイドバーの「タスク」で使う、区分けと見せ方。DOM にもサーバーにも頼らない。
// 日付は 'YYYY-MM-DD' の文字だけで扱う（同じ形なら文字の大小がそのまま日付の前後になる）。
import { t } from './i18n/index.mjs'
import { isValidDate, periodInfo, periodicNoteOf } from './periodic.mjs'
import { TASK_STATUSES, isTaskDone, statusKind, statusLabel } from './tasks.mjs'

// 「直近」の日数の初期値と、設定で受け付ける範囲（整数）。Vault の settings.json の tasks.soonDays に持つ（段階1-F）。
// 0 は「その日と期日を過ぎたものだけ」。上は31：今月の区分が長くて31日なので、それより先を「直近」と呼ぶのは無理がある。
export const TASK_SOON_DAYS = 3
export const TASK_SOON_DAYS_MIN = 0
export const TASK_SOON_DAYS_MAX = 31

export function isSoonDays(value) {
  return Number.isInteger(value) && value >= TASK_SOON_DAYS_MIN && value <= TASK_SOON_DAYS_MAX
}

// 設定の値を日数にする。ない・範囲の外・整数でないときは初期値の3。
export function soonDaysOf(value) {
  return isSoonDays(value) ? value : TASK_SOON_DAYS
}
export const TASK_HOLD_STATUS = TASK_STATUSES[3]
// サイドバーの区分の並び。later は期日が来月以降の未完了、done は完了したもの（どちらも始めはたたんで件数だけ）。
export const TASK_SECTIONS = Object.freeze(['soon', 'week', 'month', 'later', 'none', 'done'])
export const taskSectionLabel = (key) => t(`task-buckets.section.${key}`)
// 始めの開閉。直近・今週・今月・期日なしは開き、来月以降と完了はたたむ（リンクが外れたタスクも、0.1.4 のサイドバーと同じくたたむ）。
export const TASK_SECTION_DEFAULT_OPEN = Object.freeze({ soon: true, week: true, month: true, later: false, none: true, done: false })
// 区分のほかに、サイドバーの下に出す「リンクが外れたタスク」（サーバーの unlinked）。開閉の記憶は区分と一緒に持つ。
export const TASK_SIDE_FOLDS = Object.freeze([...TASK_SECTIONS, 'unlinked'])

const DAY_MS = 86400000
const toMs = (date) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)))
const pad = (n, w = 2) => String(n).padStart(w, '0')
const fmt = (ms) => {
  const t = new Date(ms)
  return `${pad(t.getUTCFullYear(), 4)}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

export function addDays(date, days) {
  return fmt(toMs(date) + days * DAY_MS)
}

// 基準日の週（月曜〜日曜。週のノートと同じ ISO の区切り）と月の、最初と最後の日。
export function weekRange(date) {
  const start = periodInfo('weekly', date).start
  return { start, end: addDays(start, 6) }
}

export function monthRange(date) {
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  return { start: `${date.slice(0, 7)}-01`, end: fmt(Date.UTC(y, m, 0)) }
}

// タスクの期間。due が日付でなければ null（期日なし）。start が日付で due より前なら start〜due、そうでなければ due の1日。
export function taskSpan(task) {
  const due = String(task?.due ?? '').trim()
  if (!isValidDate(due)) return null
  const start = String(task?.start ?? '').trim()
  return { start: isValidDate(start) && start <= due ? start : due, end: due }
}

const overlaps = (span, range) => span.start <= range.end && span.end >= range.start

// 基準日（baseDate。サイドバーでは今日）から、タスクを区分に分ける。
// - 直近：期日が baseDate〜baseDate+soonDays に入るもの、または期日を過ぎた未完了（soonDays が使えない値なら3）
// - 今週・今月：期日がその週・月に入るか、開始日〜期日がその週・月にかかるもの
// - 来月以降：期日が今月の末日より後のもの（開始日〜期日が今月にかかるものは、今月にも入る）
// - 期日なし：期日が日付として読めないもの（開始日だけのものも、ここに入る）
// 当てはまる区分すべてに入れる。完了したものは上の5つに入れず、期日に関わらず全部を done にまとめる
// （サイドバーでチェックを入れたタスクを、そこで外せるように。期日なしの完了や、去年の完了も入る）。
// 返すのは区分ごとのタスクの配列。並びは期日の早い順、同じなら題名順。
export function bucketTasks(tasks, baseDate, { soonDays = TASK_SOON_DAYS } = {}) {
  if (!isValidDate(baseDate)) throw new Error(`Invalid date: ${baseDate}`)
  const out = { soon: [], week: [], month: [], later: [], none: [], done: [] }
  const soonEnd = addDays(baseDate, soonDaysOf(soonDays))
  const week = weekRange(baseDate)
  const month = monthRange(baseDate)
  for (const task of tasks ?? []) {
    const span = taskSpan(task)
    const done = isTaskDone(String(task?.status ?? '').trim())
    if (done) {
      out.done.push(task)
      continue
    }
    if (!span) {
      out.none.push(task)
      continue
    }
    const overdue = span.end < baseDate
    const inSoon = span.end >= baseDate && span.end <= soonEnd
    const inWeek = overlaps(span, week)
    const inMonth = overlaps(span, month)
    if (inSoon || overdue) out.soon.push(task)
    if (inWeek) out.week.push(task)
    if (inMonth) out.month.push(task)
    if (span.end > month.end) out.later.push(task)
  }
  for (const key of TASK_SECTIONS) out[key].sort(compareTasks)
  return out
}

// サイドバーの「タスク」の並べ方（0.1.5 H）。今日（today）を基準に bucketTasks で区分けし、
// 「リンクが外れたタスク」（サーバーの unlinked。完了したものも含む）を unlinked に足す。path のないものは出さない。
export function sideTaskModel(tasks, today, { soonDays = TASK_SOON_DAYS } = {}) {
  const list = (tasks ?? []).filter((task) => task?.path)
  const out = bucketTasks(list, today, { soonDays })
  out.unlinked = list.filter((task) => task.unlinked === true).sort(compareTasks)
  return out
}

// 区分の中の並びを、親子の木にする（0.1.5 I）。DOM に頼らない。
// list：区分に入ったタスク（並べ終えたもの。bucketTasks の順）。all：一覧の全部（区分の外の親を探すのに使う）。
// 返すのは、上から描く順の行 { task, depth, ghost }。depth は0が一番上の段。
// - 親は parentPath（サーバーが parent を解決したもの）でたどる。parentPath が null（親のノートがない・ゴミ箱へ移した）か、
//   all に見つからないときは、一番上の段に出す。
// - 親が区分に入っていなければ、親を ghost（薄い行。件数に数えない）として上に出し、その下に子を字下げして出す。
//   祖父母も入っていなければ、たどれるところまで全部を ghost で出す（どの親の子かが上へたどって分かるように）。
// - 親子の順は list の順のまま：親の行は、自分か子孫のうち list で一番先に来るものの位置に出る。
//   同じ親の子どうしも同じ決まりで、その子と、その下のタスクのうち list で一番先に来るものの順になる
//   （孫の期日が早ければ、その孫の親が、期日の早い兄弟より上に出る。ghost の行の期日は数えない）。
// - parent が輪になっていたら、たどったノートを覚えて止める。輪の中では、最初にたどり着いたところが上の段になる。
// list のタスクは、どれもちょうど1回だけ ghost でない行として出る。ghost の行の下には必ず子がある。
// 大文字小文字や濁点の持ち方だけが違う別のノート（大文字小文字を区別するディスク）は、キーが同じになる。
// そのため、ノートはパスそのもので見分ける。parentPath はまずパスそのもので親を引き、見つからないときだけキー（treeKey）で引く
// （サーバーが返す parentPath の書き方が、親のノートのパスと少し違うときのため）。
// その区分のタスクの行は、そのタスク自身から作る（list と all の並びが違っても、片方が消えないように）。
export function taskTree(list, all = list) {
  const byPath = new Map()
  const byKey = new Map()
  // list を先に入れる。同じノートが list と all の両方にあれば、list のほう（その区分のタスク）を使う。
  for (const task of [...(list ?? []), ...(all ?? [])]) {
    if (!task?.path) continue
    if (!byPath.has(task.path)) byPath.set(task.path, task)
    if (!byKey.has(treeKey(task.path))) byKey.set(treeKey(task.path), task)
  }
  const find = (path) => (path ? byPath.get(path) ?? byKey.get(treeKey(path)) ?? null : null)
  const inList = new Set((list ?? []).filter((task) => task?.path).map((task) => task.path))
  const nodes = new Map()
  const roots = []
  // own：その区分のタスク自身（chain の先頭）。ないとき（上へたどった親）は byPath の値。
  const nodeOf = (path, own = null) => {
    let node = nodes.get(path)
    if (!node) {
      node = { task: own ?? byPath.get(path), ghost: !inList.has(path), children: [], placed: false }
      nodes.set(path, node)
    }
    return node
  }
  for (const task of list ?? []) {
    if (!task?.path || nodes.get(task.path)?.placed) continue
    // 自分から上へ、まだ置いていないノートをたどる。置いてあるノートに着いたら、その下につなぐ。
    const chain = [task.path]
    const seen = new Set(chain)
    let anchor = null
    let cur = task
    for (;;) {
      const up = find(cur?.parentPath)?.path ?? null
      if (!up || seen.has(up)) break
      if (nodes.get(up)?.placed) {
        anchor = nodes.get(up)
        break
      }
      seen.add(up)
      chain.push(up)
      cur = byPath.get(up)
    }
    // 上の段から順に置く。
    let parent = anchor
    for (let i = chain.length - 1; i >= 0; i--) {
      const node = nodeOf(chain[i], i === 0 ? task : null)
      node.placed = true
      if (parent) parent.children.push(node)
      else roots.push(node)
      parent = node
    }
  }
  const out = []
  const walk = (node, depth) => {
    out.push({ task: node.task, depth, ghost: node.ghost })
    for (const child of node.children) walk(child, depth + 1)
  }
  for (const node of roots) walk(node, 0)
  return out
}

// 木を作るときにパスを比べるキー（task-delete.mjs の pathKey と同じそろえ方）。
const treeKey = (path) => String(path ?? '').normalize('NFC').toLowerCase().replace(/\.md$/i, '')

// 「新しいタスク」の入力を確かめる。title は前後の空白を外す。due は空か YYYY-MM-DD。
// 返り値：{ ok: true, title, due } か { ok: false, error: 'title' | 'due' }。
export function checkNewTask({ title, due } = {}) {
  // eslint-disable-next-line no-control-regex
  const text = String(title ?? '').replace(/\t/g, ' ').trim()
  // eslint-disable-next-line no-control-regex
  if (!text || /[\x00-\x1f\x7f]/.test(text)) return { ok: false, error: 'title' }
  const date = String(due ?? '').trim()
  if (date && !isValidDate(date)) return { ok: false, error: 'due' }
  return { ok: true, title: text, due: date }
}

// サイドバーの区分の中の並び（期日の早い順、同じなら題名順、それも同じならパス順）。タスクのノートの「関連」の欄のサブタスクも、この並び（N2b）。
export function compareTasks(a, b) {
  const da = taskSpan(a)?.end ?? '9999-99-99'
  const db = taskSpan(b)?.end ?? '9999-99-99'
  if (da !== db) return da < db ? -1 : 1
  const ta = taskLabel(a)
  const tb = taskLabel(b)
  if (ta !== tb) return ta < tb ? -1 : 1
  return String(a?.path ?? '') < String(b?.path ?? '') ? -1 : 1
}

// 題名の見せ方：**太字**・__太字__ の記号と、[[…]] の角かっこを外して文字だけにする。[[a|b]] は b を出す。
// Markdown のリンク [文字](URL) は文字だけにする（0.1.7、BL-040）。URL の中の1段のかっこと "説明" の付いた形も外す。画像 ![…](…) はそのまま。
export function plainTitle(text) {
  return String(text ?? '')
    .replace(/\[\[([^\[\]|]*)\|([^\[\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\[\]]*)\]\]/g, (all, target) => target.split('#')[0].split('/').at(-1) || target)
    .replace(/(?<!!)\[([^\[\]]*)\]\((?:[^()\s]|\([^()\s]*\))*(?:\s+"[^"]*")?\)/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

// 一覧に出す名前。title が空ならファイル名（.md を外す）。
export function taskLabel(task) {
  const title = plainTitle(task?.title)
  if (title) return title
  return String(task?.path ?? '').split('/').at(-1).replace(/\.md$/i, '')
}

// ステータスの見せ方。kind は表示の種類：todo（未着手）・doing（進行中）・hold（保留）・done（完了）・other（知らない値。値をそのまま見せる）。
// 英語の値も、0.1.7 までの日本語の値も同じに見せる。label は今の表示の言語の名前（todo は出さない）。
export function statusView(status) {
  const value = String(status ?? '').trim()
  const kind = value === '' ? 'todo' : statusKind(value)
  if (kind === 'todo') return { kind, label: '' }
  if (kind) return { kind, label: statusLabel(value) }
  return { kind: 'other', label: value }
}

// 期日の見せ方（M/D）と、基準日より前で終わっていないか。
export function dueView(task, baseDate) {
  const span = taskSpan(task)
  if (!span) return { text: '', overdue: false }
  const short = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`
  const text = span.start === span.end ? short(span.end) : t('task-buckets.range', { start: short(span.start), end: short(span.end) })
  return { text, overdue: span.end < baseDate && !isTaskDone(String(task?.status ?? '').trim()) }
}

// 開いているノートがデイリーノートなら、その日付。場所は3つ（0.1.14）：<periodicRoot>/<年>/Daily/<月>/YYYY-MM-DD.md、
// 0.1.13 までの <periodicRoot>/<年>/Daily/YYYY-MM-DD.md、直下に並べる形の <periodicRoot>/YYYY-MM-DD.md。置き方の設定に関係なく、どれも認める。
// Polaris Planner と連動しているときは、periodicRoot に場所の決まり（periodic.mjs の periodicPlaceOf）を渡す。
export function dailyDateOf(path, periodicRoot) {
  if (!periodicRoot || !path) return null
  if (typeof periodicRoot === 'object') {
    const note = periodicNoteOf(periodicRoot, String(path))
    return note?.period === 'daily' ? note.name : null
  }
  const text = String(path)
  if (!text.startsWith(`${periodicRoot}/`)) return null
  const match = text.slice(periodicRoot.length + 1).match(/^(?:(\d{4})\/Daily\/(?:(\d{2})\/)?)?(\d{4}-\d{2}-\d{2})\.md$/)
  if (!match || !isValidDate(match[3])) return null
  const [, year, month, date] = match
  if (year !== undefined && !date.startsWith(year)) return null
  if (month !== undefined && date.slice(5, 7) !== month) return null
  return date
}

// 覚えておいた開閉（サイドバーの task-side-folds）を、知っている区分と「リンクが外れたタスク」だけ取り出す。
// 0.1.4 の形（{ done, unlinked }）もそのまま読める。ない区分は初期値（TASK_SECTION_DEFAULT_OPEN）。
export function sectionOpenState(saved) {
  const out = { ...TASK_SECTION_DEFAULT_OPEN, unlinked: false }
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    for (const key of TASK_SIDE_FOLDS) if (typeof saved[key] === 'boolean') out[key] = saved[key]
  }
  return out
}
