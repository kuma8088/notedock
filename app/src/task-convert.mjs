// 「タスクにする」の画面の操作（段階1-C2）のうち、DOM に頼らない部分。
// 行の判定は task-line.mjs の taskFromLine。ここでは、エディターの文書との突き合わせ、リンクの文字、知らせの文を決める。
import { t, tn } from './i18n/index.mjs'
import { relativeHref } from './links.mjs'
import { periodicPlaceOf } from './periodic.mjs'
import { compileMoves, relinkText } from './relink.mjs'
import { TASK_FOLDER } from './tasks.mjs'
import { checkboxOf, childrenOf, taskFileName, taskFromLine } from './task-line.mjs'

// 行に付けるタスクへのリンクの表示名。0.1.8 から英語（本人の決定 A-004 log-024）。表示の言語に関わらずこれを書く。
export const TASK_LINK_LABEL = '→Task'
// 読むときに、作った形の行の印とみなす表示名。0.1.7 までに書いた「→タスク」も同じに扱う（今あるノートは書き換えない）。
export const TASK_LINK_LABELS = Object.freeze([TASK_LINK_LABEL, '→タスク'])

export function isTaskLinkLabel(text) {
  return TASK_LINK_LABELS.includes(String(text ?? '').trim())
}

// 選べない理由を、短い知らせにする（ボタンやキーで選んだとき）。
// 文は表の task-convert.reason.<理由>。
const REASONS = new Set(['no-source', 'no-line', 'front', 'code', 'heading', 'not-list', 'empty', 'week-link', 'struck', 'has-task-link', 'callout', 'rule', 'indented', 'table', 'html', 'math', 'comment', 'link-reference', 'alpha-list', 'footnote', 'periodic-unknown'])

// 開いている枠の、日付のノートの置き場の状態（設計1）。
//   { known: true, root: '90_Periodic' }：分かった。{ known: true, root: null }：ないと分かった（Vault の設定に日付のノートがない）。
//   { known: false, root: null }：まだ分からない・読めなかった。
// 左（pane が 'right' でない）は、カレンダーの問い合わせの結果（left。GET /api/periodic の返事。失敗したら null）。
// { disabled: true } なら「ない」、periodicRoot が文字なら「分かった」、ほか（null など）は「分からない」。
// 右は、別に問い合わせて覚えた置き場（right）。undefined はまだ分からない、null はない、ほかは分かった。
// 分かった置き場は、フォルダーの名前か、Polaris Planner と連動しているときの場所の決まり（periodic.mjs の periodicPlaceOf）。
export function periodicRootOf({ pane, left, right }) {
  const unknown = { known: false, root: null }
  if (pane === 'right') {
    if (right === undefined) return unknown
    return { known: true, root: right }
  }
  if (left?.disabled === true) return { known: true, root: null }
  const root = periodicPlaceOf(left)
  return root === null ? unknown : { known: true, root }
}

// POST /api/tasks が断ったときの知らせ。
export function createFailedText(status, error) {
  if (status === 400 && error === 'tasks-folder') return t('task-convert.createFailed.folder')
  if (status === 409) return t('task-convert.createFailed.names')
  if (status === 400 && error === 'body') return t('task-convert.createFailed.body')
  return t('task-convert.createFailed')
}

export function reasonText(reason) {
  return t(`task-convert.reason.${REASONS.has(reason) ? reason : 'not-list'}`)
}

// エディターの文書（CodeMirror の Text。改行は LF にそろっている）と、行の番号から、タスクにできるかを調べる。
// taskFromLine に渡すのは doc.toString() なので、返った from・to はそのまま文書の位置になる。念のため、行の位置と文字を突き合わせる。
export function taskForDocLine(doc, lineNumber, { path, periodicRoot, periodicUnknown = false, known, taskFolder }) {
  if (!doc || !Number.isInteger(lineNumber) || lineNumber < 1 || lineNumber > doc.lines) return { ok: false, reason: 'no-line' }
  const found = taskFromLine({ path, text: doc.toString(), line: lineNumber, periodicRoot, periodicUnknown, known, taskFolder })
  if (!found.ok) return found
  const line = doc.line(lineNumber)
  if (line.from !== found.from || line.to !== found.to || line.text !== found.lineText) return { ok: false, reason: 'no-line' }
  return found
}

// 右クリックで自前のメニューを出すか。出すのは、タスクにできる行の上だけ（ほかは標準のメニュー）。
// どのノートでも、画像の上（onMedia）と、画像などを埋め込んだだけの行では出さない（画像の保存やコピーなど、ブラウザーのメニューを使えるように）。
// 日付のノートの置き場がまだ分からないだけの行（'periodic-unknown'）でも、ふつうのノートと同じ決まりで出す。選んだあとで置き場を問い合わせて待つ。
// 週・月・四半期とタスクのノート以外（source: 'note'）は、箇条書きの行（found.list）で、文字を選んでいない（selected でない）ときだけ出す。
// ただの文の行や文字を選んでいるときは、貼り付けなどのブラウザーのメニューを使えるように。
// 出さない行も、ツールバーのボタンとキーではタスクにできる。
export function menuForLine(found, { onMedia = false, selected = false } = {}) {
  if (onMedia) return false
  const unknown = found?.reason === 'periodic-unknown'
  if (!unknown && !found?.ok) return false
  if (typeof found.title === 'string' && embedsOnly(found.title)) return false
  // 置き場が分からない間は、日付のノートかどうかも分からないので、ふつうのノートと同じ決まりにする
  // （問い合わせが失敗し続けても、ふつうのノートのただの文の行や選んだ文字の上で、ブラウザーのメニューを横取りしないように）。
  if (!unknown && found.source !== 'note') return true
  return found.list === true && !selected
}

// 右クリックを「文字を選んでいる」と見るか。選んだ文字があり、しかも右クリックした位置（pos）がその範囲の中にあるときだけ。
// 文字をコピーしたあと、選んだまま別の行を右クリックしたときは、選んでいないものとして扱う（その行で「タスクにする」を出すため）。
// range は { from, to }（CodeMirror の selection.main）。
// doc（CodeMirror の Text）を渡すと、範囲の端が行の境目にあるときの隣の行を除く：
// 三回クリックで行を選ぶと終わりが次の行の頭になり、行末から下へ選ぶと始まりが行末になる。
// その位置（次の行の左端・前の行の右端）の右クリックは、隣の行の上なので「選んでいる」としない。
export function selectedAt(range, pos, doc) {
  if (!range || !Number.isInteger(pos)) return false
  if (!(range.from < range.to && pos >= range.from && pos <= range.to)) return false
  if (doc) {
    if (pos === range.to && doc.lineAt(pos).from === pos) return false
    if (pos === range.from && doc.lineAt(pos).to === pos) return false
  }
  return true
}

// 埋め込み（![[…]]・![…](…)）と空白だけの文か。
const EMBEDS = /!\[\[[^\[\]\n]*\]\]|!\[[^\]\n]*\]\([^()\n]*\)/g
function embedsOnly(text) {
  return String(text ?? '').replace(EMBEDS, '').trim() === ''
}

// 返った path（Tasks/2026-11-24-….md）から、行末に足すリンクを作る。notePath はリンクを足すノート（元のノート）。
// どの Markdown でも動くように、そのノートからの相対パスの Markdown のリンクにする（[→Task](../../../Tasks/….md)）。
// 区切りごとに、空白・かっこ・# などを % で包む（relativeHref。ノートを動かしたときに relinkText が書き直す形と同じ）。
// notePath を渡し忘れたときは、ここで分かるエラーを投げる（取り消しの部品が、別の文字を探して黙って失敗しないように）。
export function taskLinkText(path, notePath) {
  if (typeof notePath !== 'string' || notePath === '') throw new TypeError('taskLinkText: notePath is missing')
  return '[' + TASK_LINK_LABEL + '](' + relativeHref(notePath, String(path)) + ')'
}

// 行末にリンクを足す変更。行末に空白があれば、空白の前（文の直後）に「 リンク」を入れる。
// 空白を残したまま後ろに足すと、リンクの前の空白が2つ以上になったり、行末の2つの空白（改行の印）が文の途中に来たりするため。
// notePath はリンクを足すノート（taskLinkText と同じ）。
export function linkChange({ from, lineText }, path, notePath) {
  const body = lineText.replace(/[\t ]+$/, '')
  return { from: from + body.length, to: from + body.length, insert: ' ' + taskLinkText(path, notePath) }
}

// 作るタスクのノートの、予想のパス（Tasks/作成日-目標の文.md）。サーバーは、同じ名前があれば -2 を付け、Tasks の大文字小文字が
// 違えば実際の名前を使うが、どれも同じフォルダーの同じ深さなので、本文のリンクの直し方は変わらない。
export function expectedTaskPath(found, created) {
  return TASK_FOLDER + '/' + taskFileName(found.title, created)
}

// 移す子の行（found.children.lines）から、タスクのノートの本文を作る。行を改行でつなぎ、末尾に改行を1つ足す。
// リンクは、元のノート（notePath）から新しいノート（taskPath）へ動いたものとして直す（relinkText。相対のリンクと、
// 名前だけで別のノートを指すようになるリンク）。known は Vault のノートの一覧（Set か配列）。子がなければ ''。
export function movedBody(found, { notePath, taskPath, known }) {
  const lines = found?.children?.lines
  if (!lines?.length) return ''
  const before = [...(known ?? [])]
  const after = before.includes(taskPath) ? before : [...before, taskPath]
  const { text } = relinkText(lines.join('\n'), { note: notePath, after: taskPath, move: compileMoves([]), knownBefore: before, knownAfter: after })
  return text + '\n'
}

// 行のチェックボックス（[ ]・[x] など）を外す変更。at は { from, lineText }（行の頭の位置と行の文字）。
// 外す場所は、その行の文字から決め直す（planAfterCreate が、ずれた先の行を返すことがあるため）。なければ null。
export function checkboxRemoval({ from, lineText }) {
  const box = checkboxOf(lineText)
  return box ? { from: from + box.from, to: from + box.to, insert: '' } : null
}

// 1回の変更（dispatch）に入れる changes。行のチェックボックスを外し（あれば。設計4）、行末にリンクを足し、
// 子の行（children の from〜to。行の終わりから最後の子の行の終わりまで）を消す。
// どれも変更の前の文書の位置で書き、前から順に並べる。チェックボックスは行の頭の記号のすぐあと、リンクは行の終わり以下、
// 消すのは行の終わりから先なので、重ならない（中身のない行は選べないので、チェックボックスのあとには文字がある）。
// at・children は planAfterCreate が返したもの。children がなければリンクだけ。notePath はリンクを足すノート。
export function moveChanges(at, taskPath, children, notePath) {
  const box = checkboxRemoval(at)
  const link = linkChange(at, taskPath, notePath)
  return [...(box ? [box] : []), link, ...(children ? [{ from: children.from, to: children.to, insert: '' }] : [])]
}

// 文書の lineNumber 行目の子の行が、覚えた子の行（kids.text）とちょうど同じなら、今の文書での位置を返す。違えば null。
// 前から同じ文字で始まるだけでは足りない（最後の子の行に書き足した・子の行を足したときに、行の途中で消してしまうため）。
function sameChildren(doc, lineNumber, kids) {
  const now = childrenOf(doc.toString(), lineNumber - 1)
  return now && now.text === kids.text ? { from: now.from, to: now.to, text: now.text } : null
}

// 日付のノートの置き場を待っている間に、ノートや行が変わっていないか。
// before：待つ前の { path, view, lineNumber, text }（text はその行の文字）。now：待ったあとの { path, view, doc }。
// 同じノート・同じエディターで、行がまだあり、その行の文字が同じときだけ true。
export function sameLineAfterWait(before, now) {
  const doc = now?.doc
  const n = before?.lineNumber
  if (!doc || !Number.isInteger(n) || n < 1 || n > doc.lines) return false
  return before.path === now.path && before.view === now.view && doc.line(n).text === before.text
}

// POST /api/tasks のあと、覚えた行がまだ同じ場所に同じ文字であるか。
export function lineStillThere(doc, { from, to, lineText }) {
  if (!doc || to > doc.length) return false
  if (doc.sliceString(from, to) !== lineText) return false
  const line = doc.lineAt(from)
  return line.from === from && line.to === to
}

// POST /api/tasks が成功したあとに、どうするか。
//   { action: 'link', at: { from, to, lineText }, moved }：その行の末尾にリンクを足す。moved は、覚えた場所からずれた行へ足すとき true。
//   { action: 'trash', reason }：リンクは足さず、作ったノートをゴミ箱へ。reason は 'switched'（別のノートを開いた）・
//     'stopped'（保存が止まった・書き換えられない）・'changed'（行が書き換わった、または同じ文字の行が見つからない・2つ以上ある）。
// 位置がずれただけ（上で行を足した・消したなど）なら、同じ文字の行がちょうど1つあるときだけ、そこへ足す。
// 子の行を移すとき（found.children がある）は、行のすぐ下の子の行もちょうど同じであることを確かめ、今の位置を children で返す
// （{ action: 'link', at, moved, children: { from, to, text } }）。子の行が書き換わった・足された・減ったときは 'changed'。
export function planAfterCreate({ sameNote, canWrite, doc, found }) {
  if (!sameNote) return { action: 'trash', reason: 'switched' }
  if (!canWrite) return { action: 'trash', reason: 'stopped' }
  const kids = found.children ?? null
  const link = (line, moved) => {
    if (!kids) return { action: 'link', at: { from: line.from, to: line.to, lineText: line.text }, moved }
    const children = sameChildren(doc, line.number, kids)
    return children ? { action: 'link', at: { from: line.from, to: line.to, lineText: line.text }, moved, children } : null
  }
  const changed = { action: 'trash', reason: 'changed' }
  if (lineStillThere(doc, found)) return link(doc.lineAt(found.from), false) ?? changed
  const same = []
  for (let n = 1; n <= doc.lines && same.length < 2; n++) {
    const line = doc.line(n)
    if (line.text === found.lineText) same.push(line)
  }
  if (same.length === 1) return link(same[0], true) ?? changed
  return changed
}

// リンクを足さなかった理由（表の task-convert.notLinked.why.<理由>。ほかは other）。
const NOT_LINKED_WHY = new Set(['switched', 'stopped', 'changed'])

// リンクを足さなかったときの知らせ。trashed はゴミ箱へ移せたか。moved は、本文に入れた下の行があるか（元のノートからは消していない）。
export function notLinkedText(reason, { trashed, taskPath, moved = false }) {
  const why = t(`task-convert.notLinked.why.${NOT_LINKED_WHY.has(reason) ? reason : 'other'}`)
  if (trashed) return t('task-convert.notLinked.trashed', { why })
  return t(moved ? 'task-convert.notLinked.leftCopied' : 'task-convert.notLinked.left', { why, path: taskPath })
}

// ノートを作ったあと、リンクを足す途中で失敗したときの知らせ。moved は notLinkedText と同じ。
export function leftoverText(taskPath, { moved = false } = {}) {
  return t(moved ? 'task-convert.leftover.copied' : 'task-convert.leftover', { path: taskPath })
}

// ノートを作れたかわからないまま失敗したとき（作る問い合わせの応答が届かなかったなど）の知らせ。元のノートは変えていない。
// moved は、送った本文に下の行を入れていたか。
export function createLostText({ moved = false } = {}) {
  if (!moved) return t('task-convert.createFailed')
  return t('task-convert.createLost')
}

// 自前のメニューの下に出す案内。
export const menuHint = () => t('task-convert.menuHint')

// 送る中身（作成日は画面の今日）。
// text は本文（movedBody の結果）。空なら送らない。
// status は、外したチェックボックスの記号から決めたもの（found.status）。チェックボックスがなければ送らない（サーバーの初期値の未着手）。
// 完了の前の状態は送らない（作るときは覚えない。設計11）。
export function taskRequestBody(found, created, text = '') {
  const body = { title: found.title, created }
  if (found.status) body.status = found.status
  if (found.due) body.due = found.due
  if (found.goal) body.goal = found.goal
  if (found.parent) body.parent = found.parent
  if (text) body.body = text
  return body
}

// 作ったあとの知らせ。期日は M/D で出す（年は出さない）。
// moved は、タスクのノートへ移した子の行の数（空の行は数えない）。1以上なら、移したことと、取り消すと戻ることを書く。
// 取り消してもタスクのノートは消えないこと（移した行は、タスクのノートにも残ること）も書く。
// checkbox は、行のチェックボックスを外したか（「取り消す」で一緒に戻ることを書く）。
export function createdText(due, { moved = 0, checkbox = false } = {}) {
  const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(due ?? '')
  const head = m ? t('task-convert.created.due', { due: `${Number(m[1])}/${Number(m[2])}` }) : t('task-convert.created.noDue')
  if (Number.isInteger(moved) && moved > 0) return tn(checkbox ? 'task-convert.created.movedCheckbox' : 'task-convert.created.moved', moved, { head })
  if (checkbox) return t('task-convert.created.checkbox', { head })
  return t('task-convert.created.plain', { head })
}

// 「取り消す」のあとの知らせ。moved は、移した行を戻したか。checkboxKept は、外したチェックボックスを戻さなかったか
// （代わりの「取り消す」で、行がもう箇条書きでない・もうチェックボックスがあるとき。checkboxLeftOut）。
export function undoneText({ moved = false, checkboxKept = false } = {}) {
  const key = `task-convert.undone${moved ? '.moved' : ''}${checkboxKept ? '.checkboxKept' : ''}`
  return t(key)
}

// 文書に、「タスクにする」で足したリンク（「 リンク」）があるか。notePath はリンクを足したノート（作ったときと同じもの）。
export function hasTaskLink(text, path, notePath) {
  return String(text).includes(' ' + taskLinkText(path, notePath))
}

// 履歴の undo・redo（Cmd+Z・Cmd+Shift+Z）で、足したリンクが文書から消えたか、戻ったか。
// 履歴の深さでは決めない。CodeMirror の履歴は長くなると古いほうから切り詰めるので、関係のない Cmd+Z でも深さが浅くなるため。
// 変更の前（before）と後（after）の文書で、リンクがあるかどうかが変わったときだけ答える。
// 'removed'：undo でリンクが消えた（「タスクにする」の変更まで戻った）。'restored'：undo か redo でリンクが戻った。
// どちらでもない（打った・消した変更、リンクに関係のない undo・redo、選んだ範囲だけの undo）なら null。
// notePath はリンクを足したノート。link は、Polaris Planner と連動して作ったときのリンク（[[名前]]）。
export function historyLinkChange(path, notePath, { undo = false, redo = false, before, after, link = '' }) {
  if (!path || (!undo && !redo) || typeof before !== 'string' || typeof after !== 'string') return null
  const had = link ? before.includes(link) : hasTaskLink(before, path, notePath)
  const has = link ? after.includes(link) : hasTaskLink(after, path, notePath)
  if (undo && had && !has) return 'removed'
  if (!had && has) return 'restored'
  return null
}

// ファイル欄で path（ノートかフォルダー）をゴミ箱へ移したとき、taskPath のタスクのノートもいっしょに移ったかもしれないか。
// 濁点の持ち方と大文字小文字はそろえて比べる。迷ったら移ったとみなす（タスクを見るのをやめるだけで、ノートは何も変えないため）。
export function trashedWith(taskPath, path) {
  const fold = (value) => String(value ?? '').normalize('NFC').toLowerCase()
  const task = fold(taskPath)
  const gone = fold(path).replace(/\/+$/, '')
  return Boolean(task && gone) && (task === gone || task.startsWith(`${gone}/`))
}

// Cmd+Z で作る前まで戻ったタスクのノートを、ほかの所でゴミ箱へ移したものと見なすか。key はタスクのノートのパス（normalizeKey したもの）、
// known はノートの一覧（normalizeKey したパスの Set。まだ読めていなければ null）。一覧を最後まで作れていて、そこにないときだけ true。
// 一覧が途中まで（truncated。ノートが多すぎるとき）なら、ないのは上限で切れたためかもしれないので、移したとは見なさない。
export function goneFromList(key, known, { truncated = false } = {}) {
  return Boolean(known) && !truncated && !known.has(key)
}

// 「取り消す」で、履歴の undo をそのまま使ってよいか。作った直後の文書と同じで、履歴の深さも同じときだけ。
export function canUndoDirectly({ doc, depth }, now) {
  return Boolean(now?.doc && doc && now.doc.eq(doc) && now.depth === depth)
}

// 「取り消す」で外すリンクが、文書にいくつあるか（取り消せなかったときの知らせを選ぶため）。
export function taskLinkCount(text, path, notePath) {
  const insert = ' ' + taskLinkText(path, notePath)
  let count = 0
  for (let at = String(text).indexOf(insert); at >= 0; at = String(text).indexOf(insert, at + 1)) count += 1
  return count
}

// 代わりの「取り消す」で、外すリンクが見つからない（count が0）か、2つ以上ある（行を写したなど）ときの知らせ。
// どちらも、ノートは何も変えていない。moved は、タスクのノートへ移した行があるか（その行も戻していないことを書く）。
// checkbox は、作るときに行のチェックボックスを外したか（それも戻していないことを書く）。
export function undoFailedText(count, { moved = false, checkbox = false } = {}) {
  const head = count > 1 ? t('task-convert.undoFailed.many', { count }) : t('task-convert.undoFailed.missing')
  if (!moved && !checkbox) return head
  const kept = t(`task-convert.undoFailed.kept.${moved && checkbox ? 'both' : moved ? 'lines' : 'checkbox'}`)
  return t('task-convert.undoFailed.withKept', { head, kept })
}

function linkRemovalOnly(text, path, notePath) {
  const insert = ' ' + taskLinkText(path, notePath)
  const first = text.indexOf(insert)
  if (first < 0 || text.indexOf(insert, first + 1) >= 0) return null
  return { from: first, to: first + insert.length, insert: '' }
}

// 外したチェックボックス（checkbox。例 '[ ] '）を、pos のある行の箇条書きの記号のすぐあとへ戻す変更。
// その行がもう箇条書きでない・もうチェックボックスがある（あとで手で直した）ときは戻さない（null）。
function checkboxRestore(text, pos, checkbox) {
  if (!checkbox) return null
  const start = text.lastIndexOf('\n', pos - 1) + 1
  const next = text.indexOf('\n', start)
  const lineText = text.slice(start, next < 0 ? text.length : next)
  const [, quotePart, indent, restRaw] = /^((?:[\t ]*>[\t ]?)*)([\t ]*)([\s\S]*)$/.exec(lineText)
  const mark = /^(?:[-*+]|\d{1,9}[.)])(?:[\t ]+|$)/.exec(restRaw)
  if (!mark || checkboxOf(lineText)) return null
  const at = start + quotePart.length + indent.length + mark[0].length
  if (at > pos) return null
  return { from: at, to: at, insert: checkbox }
}

// 代わりの「取り消す」（linkRemoval・moveUndoChange）で、外したチェックボックス（checkbox）を戻せないか。
// 戻すものがない（checkbox が空）・リンクが見つからない（取り消せない）ときは false。
// notePath はリンクを足したノート（linkRemoval・moveUndoChange も同じ）。
export function checkboxLeftOut(text, path, notePath, checkbox = '') {
  if (!checkbox) return false
  const removal = linkRemovalOnly(text, path, notePath)
  return Boolean(removal) && !checkboxRestore(text, removal.from, checkbox)
}

// 履歴の undo を使えないとき（あとで打った文字がある）に、足したリンクだけを外す変更。
// 足した文字（「 リンク」）が文書にちょうど1つあるときだけ。見つからない・2つ以上なら null。
// checkbox（作るときに外したチェックボックスの文字。例 '[ ] '）があれば、その行へ戻す変更も入れて、配列で返す
// （行がもう箇条書きでない・もうチェックボックスがあるときは、リンクだけを外す）。checkbox がなければ、リンクを外す変更1つ。
export function linkRemoval(text, path, notePath, checkbox = '') {
  const removal = linkRemovalOnly(text, path, notePath)
  if (!removal) return null
  const restore = checkboxRestore(text, removal.from, checkbox)
  return restore ? [restore, removal] : removal
}

// 子の行を移したあとで、履歴の undo を使えないとき（あとで打った文字がある）に、足したリンクを外し、消した子の行
// （removedText。先頭の改行を含む）をその行のすぐ下へ戻す changes。linkRemoval の子のある版。
// 足した文字（「 リンク」）が文書にちょうど1つあるときだけ。見つからない・2つ以上なら null。
// checkbox は linkRemoval と同じ（外したチェックボックスも戻す）。
export function moveUndoChange(text, path, notePath, removedText, checkbox = '') {
  const removal = linkRemovalOnly(text, path, notePath)
  if (!removal) return null
  const next = text.indexOf('\n', removal.to)
  const end = next < 0 ? text.length : next
  const restore = checkboxRestore(text, removal.from, checkbox)
  return [...(restore ? [restore] : []), removal, { from: end, to: end, insert: removedText }]
}
