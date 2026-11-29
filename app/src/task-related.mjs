// タスクのノートの「関連」の欄の中身を組み立てる（0.1.5 N2b、設計2-5・2-6・2-8・1-1）。DOM に頼らない。
// relatedOf(path, { tasks, linkedFrom, parentLink }) が { parent, children, notes, listed } を返す。
// - path：開いているタスクのノート。
// - tasks：タスクの一覧（GET /api/tasks の tasks。押したばかりの状態を重ねた taskView.shown().tasks）。読めていなければ null。
// - linkedFrom：このノートへのリンクがあるノートのパス（GET /api/backlinks の notes）。読めていなければ null。
// - parentLink：parent の値をプロパティ欄のリンクと同じ解き方（task-delete.mjs の propLinkTarget）で解いたもの（{ path, exists, label }）か null。
// 返り値：
// - parent：null（親なし）か { path, label, done } か { missing: true, label }（親のノートが見つからない）。tasks が null なら null。
// - children：{ path, label, done } の配列（サイドバーと同じ並び）。tasks が null なら null。一覧にないタスクのノートでは空。
// - notes：{ path, label } の配列（名前の逆順）。linkedFrom が null なら null。自分・親・サブタスクは除く（1回だけ出す）。
// - listed：このノートがタスクの一覧にあるか（tasks が null なら null）。
import { pathKey } from './task-delete.mjs'
import { compareTasks, taskLabel } from './task-buckets.mjs'
import { isTaskDone } from './tasks.mjs'

const nameOf = (path) => String(path ?? '').split('/').at(-1).replace(/\.md$/i, '')
const doneOf = (task) => isTaskDone(typeof task?.status === 'string' ? task.status.trim() : '')
const entryOf = (task) => ({ path: task.path, label: taskLabel(task), done: doneOf(task) })

// 一覧からパスで引く。パスそのものが先で、見つからないときだけキー（大文字小文字・濁点をそろえたもの）で引く（task-buckets.mjs の taskTree と同じ）。
function finder(tasks) {
  const byPath = new Map()
  const byKey = new Map()
  for (const task of tasks) {
    if (typeof task?.path !== 'string' || !task.path) continue
    if (!byPath.has(task.path)) byPath.set(task.path, task)
    if (!byKey.has(pathKey(task.path))) byKey.set(pathKey(task.path), task)
  }
  return (path) => (typeof path === 'string' && path ? byPath.get(path) ?? byKey.get(pathKey(path)) ?? null : null)
}

// 「このタスクがあるノート」の並び：ノートの名前（パスの最後の部分）の逆順。デイリーノートは日付の名前なので、新しい日が上に来る。
// 名前が同じなら、パスの逆順。濁点の持ち方の違いでは並びを変えない。
const sortKey = (path) => String(path).normalize('NFC')
export function compareRelatedNotes(a, b) {
  const na = sortKey(nameOf(a.path))
  const nb = sortKey(nameOf(b.path))
  if (na !== nb) return na < nb ? 1 : -1
  const pa = sortKey(a.path)
  const pb = sortKey(b.path)
  if (pa !== pb) return pa < pb ? 1 : -1
  return a.path < b.path ? 1 : a.path > b.path ? -1 : 0
}

export function relatedOf(path, { tasks = null, linkedFrom = null, parentLink = null } = {}) {
  const list = Array.isArray(tasks) ? tasks : null
  const find = list ? finder(list) : () => null
  const self = list ? find(path) : null
  let parent = null
  let children = null
  if (list) {
    const parentTask = self?.parentPath ? find(self.parentPath) : null
    if (parentTask && parentTask.path !== self.path) parent = entryOf(parentTask)
    else if (!self?.parentPath && parentLink) {
      // 一覧の parentPath が決まらないとき（Tasks/ の外の親、名前の重なるタスクを名前だけで書いたとき）は、プロパティ欄のリンクと同じ行き先にする。
      const listedParent = parentLink.exists ? find(parentLink.path) : null
      if (listedParent && pathKey(listedParent.path) !== pathKey(path)) parent = entryOf(listedParent)
      else if (parentLink.exists && pathKey(parentLink.path) !== pathKey(path)) parent = { path: parentLink.path, label: parentLink.label, done: false }
      else if (!parentLink.exists) parent = { missing: true, label: parentLink.label }
    }
    children = self
      ? list.filter((task) => task?.path && task.path !== self.path && task.parentPath && find(task.parentPath) === self).sort(compareTasks).map(entryOf)
      : []
  }
  let notes = null
  if (Array.isArray(linkedFrom)) {
    const skip = new Set([pathKey(path)])
    if (parent?.path) skip.add(pathKey(parent.path))
    // 一覧がまだないときも、プロパティ欄の親は先に除いておく（一覧が届いたときに行が消えて見えないように）。
    if (!list && parentLink?.exists) skip.add(pathKey(parentLink.path))
    for (const child of children ?? []) skip.add(pathKey(child.path))
    const seen = new Set()
    notes = []
    for (const note of linkedFrom) {
      if (typeof note !== 'string' || !note) continue
      const key = pathKey(note)
      if (skip.has(key) || seen.has(key)) continue
      seen.add(key)
      const task = list ? find(note) : null
      notes.push({ path: note, label: task ? taskLabel(task) : nameOf(note) })
    }
    notes.sort(compareRelatedNotes)
  }
  return { parent, children, notes, listed: list ? Boolean(self) : null }
}

// 欄に渡す中身（widgets.mjs の TaskRelatedWidget）。main.mjs が、タスクの一覧とリンクの返事のどちらが先に届いても、これで組み立て直す。
// - taskList：{ tasks, truncated }（taskView.shown()）か null。taskFailed：一覧を一度も読めていないうちに読めなかったら true。
// - links：{ notes, truncated }（GET /api/backlinks の返事。今のノートのもの）か null。linksFailed：読めなかったら true（前の中身があれば links を渡す）。
// 返り値の tasks・links は 'ok' | 'loading' | 'failed'。empty は、3つとも空と分かったとき（「関連するノートはありません」の1行）。
export function relatedView(path, { taskList = null, taskFailed = false, links = null, linksFailed = false, parentLink = null } = {}) {
  const tasks = Array.isArray(taskList?.tasks) ? taskList.tasks : null
  const linkedFrom = Array.isArray(links?.notes) ? links.notes : null
  const { parent, children, notes } = relatedOf(path, { tasks, linkedFrom, parentLink })
  const tasksState = tasks ? 'ok' : taskFailed ? 'failed' : 'loading'
  const linksState = linkedFrom ? 'ok' : linksFailed ? 'failed' : 'loading'
  return {
    path,
    parent,
    children,
    notes,
    tasks: tasksState,
    links: linksState,
    tasksTruncated: Boolean(tasks && taskList.truncated === true),
    linksTruncated: Boolean(linkedFrom && links.truncated === true),
    empty: tasksState === 'ok' && linksState === 'ok' && !parent && children.length === 0 && notes.length === 0,
  }
}

// リンクの返事（GET /api/backlinks）を、持っているものに重ねる（main.mjs の refreshRelated）。
// - state：{ links, linksSeq, failed }。links は使っている返事（{ path, notes, truncated }）か null、linksSeq はその返事を頼んだ順の番号、
//   failed はリンクを読めなかったノートのパスか null。
// - answer：{ data, latest, seq }。data は返事に問い合わせたパスを付けたもの（読めなければ null）、latest は最後に頼んだものか、seq は頼んだ順の番号。
// - 今のノートについての成功なら、最後に頼んだものでなくても使う（あとから頼んだものが失敗しても、中身を出せるように）。
//   ただし、今のノートについてもっとあとに頼んだ返事をもう使っていれば、古い返事で上書きしない。
// - 失敗は、最後に頼んだものだけを見る。今のノートの前の中身がなければ、failed に今のノートを入れる。
// 変わらないときは、渡された state をそのまま返す。
export function nextRelatedLinks(state, answer, currentPath) {
  if (!currentPath) return state
  const { links = null, linksSeq = 0 } = state ?? {}
  const sameNote = (p) => typeof p === 'string' && pathKey(p) === pathKey(currentPath)
  const { data = null, latest = false, seq = 0 } = answer ?? {}
  const haveCurrent = Boolean(links && sameNote(links.path))
  if (data && sameNote(data.path)) {
    if (haveCurrent && linksSeq > seq) return state
    return { links: { path: data.path, notes: data.notes, truncated: data.truncated === true }, linksSeq: seq, failed: null }
  }
  if (!data && latest && !haveCurrent) return { ...state, links, linksSeq, failed: currentPath }
  return state
}

// 中身が同じか（60秒ごとの読み直しで、同じなら欄を描き直さない）。中身は文字・真偽・配列・オブジェクトだけなので、JSON で比べる。
export function sameRelated(a, b) {
  if (a === b) return true
  if (!a || !b) return false
  return JSON.stringify(a) === JSON.stringify(b)
}
