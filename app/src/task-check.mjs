// チェックの連動（エイリアス型、0.1.5 の K）の計算。DOM にもファイルにも頼らない。
// チェックの状態は、タスクのノートの status の1か所だけに持つ。ほかのノートの行にはタスクへのリンクだけがあり、
// エディターはそのリンクを、タスクの一覧（サーバーの GET /api/tasks）から作った「照合の表」で、タスクの状態どおりのチェックボックスとして出す。
// - taskDoneChange：タスクのノートの status を、完了にする・完了から外す計算（前の状態の覚え方は設計11）。
// - buildTaskTable：一覧から照合の表を作る。taskOfLink：リンクの行き先が、その表のタスクかを見る。
import { resolveHref, resolveWikiTarget } from './links.mjs'
import { pathKey } from './task-delete.mjs'
import { TASK_DEFAULT_STATUS, TASK_DONE_STATUS, TASK_STATUS_BEFORE, canonicalStatus, frontmatterBlock, isTaskDone, isTaskItems } from './tasks.mjs'
import { deleteProperty, parseFrontmatter, setProperty } from './yaml-lite.mjs'

// 完了を表す値は tasks.mjs の TASK_DONE_STATUS 1か所。ここからは出し直すだけ。
export { TASK_DONE_STATUS }

// 行末のコメント（「status: 進行中 # メモ」）。コメントを消さないよう、そういう行は書き換えない。
const LINE_COMMENT = /\s#/
// 行末のコメントから行の終わりまで（引用符で囲んでいない値から、コメントを外すとき用。LINE_COMMENT と同じ決め方）。
const COMMENT_TAIL = new RegExp(LINE_COMMENT.source + '.*$')

// 項目の値から、行末のコメントを外したもの（引用符で囲んだ値はそのまま）。文字の値でなければ空。
// 「"進行中" # メモ」のように、引用符で始まる値は、閉じる引用符を探し（二重引用符の中の \" と \\ は飛ばす。yaml-lite の unquote と同じ）、
// そのあとが何もないか行末のコメントだけのときだけ、囲みを外して読む。そうでない（囲みが閉じない・閉じたあとに文字が続く）ときは空にする
// （壊れた値を前の状態として覚えないように。チェックで外すと未着手に戻る。小1）。
function valueWithoutComment(item) {
  if (typeof item?.value !== 'string') return ''
  if (item.quoted) return item.value.trim()
  const raw = item.value.trim()
  const quote = raw[0]
  if (quote !== '"' && quote !== "'") return raw.replace(COMMENT_TAIL, '').trim()
  let end = -1
  for (let i = 1; i < raw.length; i += 1) {
    if (quote === '"' && raw[i] === '\\' && (raw[i + 1] === '"' || raw[i + 1] === '\\')) {
      i += 1
      continue
    }
    if (raw[i] === quote) {
      end = i
      break
    }
  }
  if (end < 0) return ''
  const rest = raw.slice(end + 1)
  if (rest.trim() !== '' && !/^\s+#/.test(rest)) return ''
  const reread = parseFrontmatter('---\nvalue: ' + raw.slice(0, end + 1) + '\n---').items[0]
  return reread?.quoted && typeof reread.value === 'string' ? reread.value.trim() : ''
}

// 1行の値を書いたときの行（setProperty の書き方に任せる。前の状態の行を status のすぐ下に入れるため）。
function renderedLine(key, value) {
  return setProperty('---\n---', key, value).split('\n').slice(1, -1)
}

// タスクのノートの文字 text（改行は LF にそろえたもの）の status を、done（true なら完了、false なら完了から外す）にする変更。
// 返り値：
// - { ok: true, change: null, status }：もう目当ての状態なので、何もしない。status は今の値。
// - { ok: true, change: { from, to, insert }, text, status }：この1つの変更を入れる。text は入れたあとの文字、status は新しい値。
// - { ok: false, reason }：書き換えない。'not-task'（先頭のプロパティがない・type: task でない）、
//   'complex'（入れ子などで1階層で読めない）、'comment'（status か前の状態の行に、行末のコメントがある）。
// 完了にするとき：今の値を前の状態として覚える。今の値が空なら覚えない（前の状態の行があれば消す）。
// 完了から外すとき：前の状態があればそれに、なければ（または前の状態も完了なら）未着手に戻し、前の状態の行を消す。
// 書く値は英語（0.1.8）。今の値や前の状態が 0.1.7 までの日本語（進行中など）なら、英語にそろえて書く（canonicalStatus）。知らない値はそのまま。
export function taskDoneChange(text, done) {
  const source = String(text ?? '')
  const front = frontmatterBlock(source)
  if (front === null) return { ok: false, reason: 'not-task' }
  const parsed = parseFrontmatter(front)
  if (!isTaskItems(parsed.items)) return { ok: false, reason: 'not-task' }
  if (!parsed.simple) return { ok: false, reason: 'complex' }
  const statusItem = parsed.items.find((item) => item.key === 'status')
  const beforeItem = parsed.items.find((item) => item.key === TASK_STATUS_BEFORE)
  const hasComment = (item) => Boolean(item) && parsed.lines.slice(item.start, item.end).some((line) => LINE_COMMENT.test(line))
  if (hasComment(statusItem) || hasComment(beforeItem)) return { ok: false, reason: 'comment' }
  if (statusItem && typeof statusItem.value !== 'string') return { ok: false, reason: 'complex' }
  const current = typeof statusItem?.value === 'string' ? statusItem.value.trim() : ''
  if (isTaskDone(current) === Boolean(done)) return { ok: true, change: null, status: current }

  let next
  let status
  if (done) {
    status = TASK_DONE_STATUS
    next = setProperty(front, 'status', status)
    next = current ? setBefore(next, canonicalStatus(current)) : deleteProperty(next, TASK_STATUS_BEFORE)
  } else {
    const remembered = typeof beforeItem?.value === 'string' ? beforeItem.value.trim() : ''
    status = remembered && !isTaskDone(remembered) ? canonicalStatus(remembered) : TASK_DEFAULT_STATUS
    next = deleteProperty(setProperty(front, 'status', status), TASK_STATUS_BEFORE)
  }
  return { ok: true, change: smallestChange(front, next), text: next + source.slice(front.length), status }
}

// 前の状態の行を書く。もうあれば値を入れ替え、なければ status の行のすぐ下に入れる（作るときの並び TASK_KEYS と同じ）。
function setBefore(front, value) {
  const { items, lines } = parseFrontmatter(front)
  if (items.some((item) => item.key === TASK_STATUS_BEFORE)) return setProperty(front, TASK_STATUS_BEFORE, value)
  const status = items.find((item) => item.key === 'status')
  if (!status) return setProperty(front, TASK_STATUS_BEFORE, value)
  lines.splice(status.end, 0, ...renderedLine(TASK_STATUS_BEFORE, value))
  return lines.join('\n')
}

// 前と後で同じ頭と同じ終わりを除いた、いちばん小さい1つの変更（エディターに入れるとき、カーソルや選択を動かしにくくする）。
function smallestChange(before, after) {
  let head = 0
  const max = Math.min(before.length, after.length)
  while (head < max && before[head] === after[head]) head += 1
  let tail = 0
  while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1
  return { from: head, to: before.length - tail, insert: after.slice(head, after.length - tail) }
}

// プロパティ欄のステータスのプルダウンで status を value にしたときの、新しいプロパティの文字（front は --- から --- まで）。
// 完了にしたら、今の値を前の状態として同じ変更で書く（今の値が空なら前の状態の行を消す）。完了から外したら、前の状態の行を消す。
// 完了どうし・完了でないものどうしの変更では、前の状態の行には触らない（K3、設計11）。
// 今の値に行末のコメントがあれば、コメントを外した値で完了かを見て、外した値を覚える（コメントまで覚えると、チェックで外せなくなるため。小1）。
// 外しても値に「 #」が残る（引用符で囲んだ値）ときは覚えない。チェックで外すと未着手に戻る。
export function statusChangeSource(front, value) {
  const { items } = parseFrontmatter(front)
  const statusItem = items.find((item) => item.key === 'status')
  const current = valueWithoutComment(statusItem)
  const nextValue = String(value ?? '')
  let next = setProperty(front, 'status', nextValue)
  const wasDone = isTaskDone(current)
  const nowDone = isTaskDone(nextValue.trim())
  if (nowDone && !wasDone) next = current && !LINE_COMMENT.test(current) ? setBefore(next, canonicalStatus(current)) : deleteProperty(next, TASK_STATUS_BEFORE)
  else if (!nowDone && wasDone) next = deleteProperty(next, TASK_STATUS_BEFORE)
  return next
}

// ---- 照合の表 ----

// .md を外し、Unicode の正規化（NFC）だけそろえたキー。大文字小文字はそのまま。
const exactKey = (path) => String(path ?? '').normalize('NFC').replace(/\.md$/i, '')

// タスクの一覧（GET /api/tasks の tasks）から、照合の表を作る。一覧がない（読めていない）ときは null。
// 表の1件：{ path, title, status, done }。
// 引く順は、まず大文字小文字まで同じパス（exact）、なければ大文字小文字を問わないキー（pathKey。task-unlinked.mjs の linkedKeys と同じ）。
// 大文字小文字だけが違うタスクが2つあるときは、問わないキーではどちらとも決めない（違うタスクのチェックボックスを出さないように）。
export function buildTaskTable(tasks) {
  if (!Array.isArray(tasks)) return null
  const exact = new Map()
  const folded = new Map()
  for (const task of tasks) {
    if (typeof task?.path !== 'string' || task.path === '') continue
    const status = typeof task.status === 'string' ? task.status : ''
    const entry = Object.freeze({ path: task.path, title: typeof task.title === 'string' ? task.title : '', status, done: isTaskDone(status.trim()) })
    exact.set(exactKey(task.path), entry)
    const key = pathKey(task.path)
    folded.set(key, folded.has(key) && folded.get(key)?.path !== task.path ? null : entry)
  }
  return Object.freeze({ exact, folded, size: exact.size })
}

// 表の中のタスクを、パスで探す。なければ null。
export function taskInTable(table, path) {
  if (!table || typeof path !== 'string') return null
  return table.exact.get(exactKey(path)) ?? table.folded.get(pathKey(path)) ?? null
}

// 2つのパスが、大文字小文字だけ違うのに、表では別々のタスクと決まらない（表がない・どちらかが表にない・同じ1件）か。
// そのときは、同じノートかもしれないので、裏からサーバーで書かない（開いているノートはエディター経由でだけ書く。設計12。小2）。
export function maybeSameNote(a, b, table) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  if (exactKey(a) === exactKey(b) || pathKey(a) !== pathKey(b)) return false
  const x = table ? taskInTable(table, a) : null
  const y = table ? taskInTable(table, b) : null
  return !(x && y && x !== y)
}

// 2つのパス（開いているノートと押したタスクなど）が、同じタスクのノートか。
// パスそのもの（NFC だけそろえ、.md を外したもの）が同じなら同じ。大文字小文字だけ違うときは、表で両方を引いて、
// 同じ1件に決まるときだけ同じとする（taskInTable と同じ引き方。A.md と a.md が両方あれば、別のノート）。表がなければ同じとしない。
export function sameTaskNote(a, b, table) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  if (exactKey(a) === exactKey(b)) return true
  if (pathKey(a) !== pathKey(b) || !table) return false
  const found = taskInTable(table, a)
  return Boolean(found) && found === taskInTable(table, b)
}

// 2つのパスの間柄。'same'（sameTaskNote で同じ）・'maybe'（大文字小文字だけ違い、表で別々と決まらない。maybeSameNote）・'other'（別のノート）。
export function noteRelation(a, b, table) {
  if (sameTaskNote(a, b, table)) return 'same'
  return maybeSameNote(a, b, table) ? 'maybe' : 'other'
}

// path が、paths のどれかと同じノートかもしれないか（表で別々と決まるものだけを外す）。
// ゴミ箱へ移したノートが開いているか・右の枠を閉じるか・「取り消す」の知らせを消すかを決めるときに使う。
// 表は、移す前の一覧から作ったものを渡す（移したあとの一覧では、消えた方が表にないので、もう一方に引かれてしまう）。
// 表がない・決まらないときは、前と同じく同じノートとみなす（消えたノートを開いたまま書き続けないように）。
export function mayBeAmong(path, paths, table) {
  return Array.isArray(paths) && paths.some((item) => noteRelation(item, path, table) !== 'other')
}

// 一覧（GET /api/tasks の tasks）の生の1件を、パスで探す（status_before などの項目も持つ）。引き方は taskInTable と同じ。なければ null。
export function taskOfList(tasks, path) {
  if (!Array.isArray(tasks)) return null
  const found = taskInTable(buildTaskTable(tasks), path)
  return found ? (tasks.find((task) => task?.path === found.path) ?? null) : null
}

// 1つのタスクの状態だけを変えた、新しい表（押してすぐ見た目を変えるとき用。K3）。表にないタスクなら、同じ表を返す。
export function withTaskStatus(table, path, status) {
  const found = taskInTable(table, path)
  if (!found) return table
  const tasks = [...table.exact.values()].map((entry) => (entry === found ? { ...entry, status } : entry))
  return buildTaskTable(tasks)
}

// 2つの表が、チェックボックスの見た目で同じか（同じなら描き直さなくてよい）。
export function sameTaskTable(a, b) {
  if (a === b) return true
  if (!a || !b || a.size !== b.size) return false
  for (const [key, entry] of a.exact) {
    const other = b.exact.get(key)
    if (!other || other.path !== entry.path || other.title !== entry.title || other.done !== entry.done) return false
  }
  return true
}

// リンクの行き先が、表のタスクか。notePath はリンクを書いたノート、known は Vault のノートの集まり（なければ null）。
// ref：{ wiki: 'Tasks/a' }（[[…]] の名前の部分。表示名・見出しは外したもの）か { href: '../Tasks/a.md' }（Markdown のリンクの行き先）。
// 解決のしかたは task-unlinked.mjs の linkedKeys と同じ。自分自身へのリンク（[[#見出し]] も）と、表にない行き先は null。
export function taskOfLink(table, notePath, ref, known = null) {
  if (!table || !ref) return null
  const from = String(notePath ?? '')
  let target = null
  if (typeof ref.wiki === 'string') {
    if (ref.wiki.trim() === '') return null
    target = resolveWikiTarget(from, ref.wiki, known)
  } else if (typeof ref.href === 'string') {
    target = resolveHref(from, ref.href)
  }
  if (!target?.path) return null
  if (pathKey(target.path) === pathKey(from)) return null
  return taskInTable(table, target.path)
}

// ---- 一覧の読み込みと、押してすぐ変えた見た目（K3） ----

// 一覧の読み込みを1つにまとめる。fetchList()：一覧（GET /api/tasks の data）を返す。読めなければ null を返すか投げる。
// load() は、頼んだ人には自分の返事（読めなければ null）を返し、latest で「最後に頼んだものの返事か」を添える。
// 表やサイドバーに使うのは latest のものだけ（遅れて届いた古い返事で、新しい表を上書きしないように）。
// accept(data)：返事が使える中身かを確かめる（N2b の GET /api/backlinks は tasks を持たないので、呼ぶ側が渡す）。
// 渡さなければ、今までどおり tasks の配列があるかで確かめる。
const hasTaskList = (next) => Array.isArray(next?.tasks)
export function createLatestLoader(fetchList, { accept = hasTaskList } = {}) {
  let count = 0
  return {
    async load() {
      const mine = ++count
      let data = null
      try {
        const next = await fetchList()
        data = next && accept(next) ? next : null
      } catch {
        data = null
      }
      return { data, latest: mine === count }
    },
  }
}

// 一覧の tasks に、押したばかりで書き終わっていないタスクの状態（pending：パスのキー → { path, status }）を重ねた新しい配列。
// 押したタスクは、一覧の表で引く（パスそのものが先、大文字小文字だけ違うときは相手が1つに決まるときだけ）。
export function overlayTaskStatus(tasks, pending) {
  if (!Array.isArray(tasks) || !pending?.size) return tasks
  const table = buildTaskTable(tasks)
  const hits = new Map()
  for (const item of pending.values()) {
    const found = taskInTable(table, item.path)
    if (found) hits.set(found.path, item.status)
  }
  return tasks.map((task) => (typeof task?.path === 'string' && hits.has(task.path) ? { ...task, status: hits.get(task.path) } : task))
}

// サーバーの一覧（最後に使った返事）と、押したばかりのタスクの状態を持つ。見せるのは、いつも shown()（一覧に押した分を重ねたもの）。
// - begin(path, status, done)：押した。返り値は、その1回を表す印。同じ向き（done）で書いている途中なら false（2回目は何もしない）。
// - isLast(path, press)：その1回のあとに、反対に押していないか。
// - succeed(path, status)：書けた。一覧のそのタスクを新しい状態にして、押した分を外す（読み直しが遅れても、古い状態に戻って見えないように）。
// - fail(path)：書けなかった。押した分を外すだけ（一覧の状態に戻る）。
export function createTaskView() {
  let server = null
  const pending = new Map()
  return {
    setServer(data) {
      if (data && Array.isArray(data.tasks)) server = data
    },
    begin(path, status, done) {
      const key = exactKey(path)
      // 綴りが大文字小文字だけ違っても、一覧で同じ1件に決まるなら同じタスク（2回目は何もしない）。
      const table = server ? buildTaskTable(server.tasks) : null
      const [oldKey, old] = [...pending].find(([, item]) => item.path === path || sameTaskNote(item.path, path, table)) ?? []
      if (old && old.done === done) return false
      pending.delete(oldKey)
      const press = { path, status, done }
      pending.set(key, press)
      return press
    },
    succeed(path, status) {
      pending.delete(exactKey(path))
      if (server && typeof status === 'string') {
        const found = taskInTable(buildTaskTable(server.tasks), path)
        if (found) server = { ...server, tasks: server.tasks.map((task) => (task?.path === found.path ? { ...task, status } : task)) }
      }
    },
    fail(path) {
      pending.delete(exactKey(path))
    },
    isLast(path, press) {
      return pending.get(exactKey(path)) === press
    },
    isPending(path) {
      return pending.has(exactKey(path))
    },
    shown() {
      return server ? { ...server, tasks: overlayTaskStatus(server.tasks, pending) } : null
    },
  }
}

// 押してすぐ見せる状態。完了にするなら完了。外すなら、一覧の前の状態（完了でなければ）か、なければ未着手（taskDoneChange と同じ決め方）。
export function optimisticStatus(task, done) {
  if (done) return TASK_DONE_STATUS
  const before = typeof task?.[TASK_STATUS_BEFORE] === 'string' ? task[TASK_STATUS_BEFORE].trim() : ''
  return before && !isTaskDone(before) ? canonicalStatus(before) : TASK_DEFAULT_STATUS
}
