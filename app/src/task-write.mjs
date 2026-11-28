// チェックの連動（K3）で、タスクのノートの status を書く道を選ぶ処理。DOM にもエディターにも頼らない（設計10・12）。
// エディター・サーバー・右の枠とのやり取りは、呼ぶ側（main.mjs）が関数で渡す。ここはどの道でどう書くか・どう結果を決めるかだけを持つ。
// 書くファイルは、いつもタスクのノート1つだけ。1回押して、エディターへの変更とサーバーへの書き込みの両方が起きることはない。
import { maybeSameNote, sameTaskNote, taskDoneChange } from './task-check.mjs'

// 右の枠への頼みの期限と、保存にかかる時間の見込み（左は、この2つを足した長さだけ右の返事を待つ）。
export const TASK_APPLY_MS = 3_000
export const TASK_SAVE_MS = 5_000

export const TASK_CHECK_FAILED = (done) => (done ? 'タスクを完了にできませんでした。' : 'タスクの完了を外せませんでした。')
const TASK_CHECK_REASONS = {
  'not-task': 'タスクのノートではなくなっていました。',
  complex: 'タスクのノートの先頭のプロパティに入れ子などがあるので、書き換えませんでした。',
  comment: 'タスクのノートの status に行末のコメントがあるので、書き換えませんでした。',
  busy: 'タスクのノートが、今は書き換えられません（編集できない・保存が止まっている・入力の途中など）。',
  readonly: 'タスクのノートは編集できません。',
}
export const taskCheckMessage = (done, reason) => TASK_CHECK_FAILED(done) + (TASK_CHECK_REASONS[reason] ?? '')
export const RIGHT_UNKNOWN = '右の枠でタスクのノートを書き換えられたか分かりません。今の一覧の状態を出します。'
export const MOVED_UNKNOWN = '保存の途中で別のノートを開いたので、タスクのノートを書き換えられたか分かりません。今の一覧の状態を出します。'
const KEPT = (done) => TASK_CHECK_FAILED(done) + 'タスクのノートの変更が保存できていません。競合を解いてください。'

// エディターに入れたときの返事（{ result, status, message }）を、押した側の結果（{ ok, status, message }）にする。
export const outcomeOf = (answer, done) =>
  answer?.result === 'ok'
    ? { ok: true, status: answer.status }
    : { ok: false, message: typeof answer?.message === 'string' && answer.message ? answer.message : TASK_CHECK_FAILED(done) }

// サーバーのタスクのノートを読み直し、もう目当ての状態になっているかで結果を決める（右の返事が来なかったときなど）。
// read(path)：{ text } を返す。読めなければ投げるか null。unknown：入っていなかったときの知らせ。
export async function decideFromServer(path, done, read, unknown) {
  const fresh = await Promise.resolve()
    .then(() => read(path))
    .catch(() => null)
  const plan = fresh && typeof fresh.text === 'string' ? taskDoneChange(fresh.text, done) : null
  if (plan?.ok && !plan.change) return { ok: true, status: plan.status }
  return { ok: false, message: unknown }
}

// この枠で開いているタスクのノートに、status の変更を1回の変更として入れ、保存し終えるまで待つ（設計10・12）。
// editor（呼ぶ側が渡す受け口）：
// - path()：開いているノートのパス（エディターがなければ null）。table()：照合の表（なければ null）。
// - busy()：今は書き換えられないか（編集できない・保存が止まっている・変換中・欄の編集中）。text()：今の文書の文字。
// - session()：今のエディター・ノート・保存の仕組みを控えたもの。same(session)：まだ同じエディターで同じノートか。
// - insert(change)：変更を1回入れる。止められたら null。入れたら { revert() }（入れた直後のままなら同じ印で戻して true、戻せなければ false）。
// - flush(session)：控えた保存の仕組みで、保存し終えるまで待つ。savedClean()：保存し終えて、書きかけが残っていないか。
// - read(path)：サーバーのノート（{ text }）。保存の途中で本人が別のノートに移ったとき、入ったかを確かめるのに使う。
// 返り値：{ result: 'ok' | 'failed' | 'kept' | 'not-open', status, message }。'kept' は、入れた変更が保存できずにエディターに残ったとき。
export async function applyTaskDoneInEditor(path, done, editor) {
  if (!sameTaskNote(editor.path(), path, editor.table())) {
    // 大文字小文字だけ違う綴りで開いていて、表で別のノートと決まらないときは、開いていないとは言わない（サーバーで書かれないように。小2）。
    if (maybeSameNote(editor.path(), path, editor.table())) return { result: 'failed', message: taskCheckMessage(done, 'busy') }
    return { result: 'not-open' }
  }
  if (editor.busy()) return { result: 'failed', message: taskCheckMessage(done, 'busy') }
  const plan = taskDoneChange(editor.text(), done)
  if (!plan.ok) return { result: 'failed', message: taskCheckMessage(done, plan.reason) }
  const session = editor.session()
  if (!plan.change) {
    // もう目当ての状態でも、そのノートの保存が済んでいなければ、保存し終えるのを待ってから決める（設計12。小3）。
    // 入れた変更はないので、戻すものもない。
    await flushQuietly(editor, session)
    if (!editor.same(session)) return movedAway(session, path, done, editor)
    const again = taskDoneChange(editor.text(), done)
    if (!again.ok || again.change) return { result: 'failed', message: TASK_CHECK_FAILED(done) }
    if (editor.savedClean()) return { result: 'ok', status: again.status }
    return { result: 'kept', message: KEPT(done) }
  }
  const edit = editor.insert(plan.change)
  // 欄を守る決まり（frontmatterGuard）などで変更が止められたら、書けなかったとする（保存済みのまま ok と返さないように）。
  if (!edit) return { result: 'failed', message: taskCheckMessage(done, 'busy') }
  await flushQuietly(editor, session)
  // 保存の途中で本人が別のノートに移った（小2）。エディターはもう別のノートなので触らず、サーバーを読み直して決める。
  if (!editor.same(session)) return movedAway(session, path, done, editor)
  if (editor.savedClean()) return { result: 'ok', status: plan.status }
  // 保存できなかった。文書が入れた直後のままなら、入れた変更を同じ印で戻し、何も変えなかったことにする。
  if (edit.revert()) return { result: 'failed', message: TASK_CHECK_FAILED(done) + '保存できませんでした。' }
  return { result: 'kept', message: KEPT(done) }
}

// 保存し終えるまで待つ。投げても、保存できなかったとして先へ進む（あとの savedClean で見分ける）。
async function flushQuietly(editor, session) {
  try {
    await editor.flush(session)
  } catch {
    // 何もしない
  }
}

// 保存の途中で別のノートに移ったとき：控えたノートをサーバーで読み直し、目当ての状態なら書けたとする。
async function movedAway(session, path, done, editor) {
  const notePath = typeof session?.path === 'string' && session.path ? session.path : path
  const outcome = await decideFromServer(notePath, done, editor.read, MOVED_UNKNOWN)
  return outcome.ok ? { result: 'ok', status: outcome.status } : { result: 'failed', message: outcome.message }
}

// どちらの枠でも開いていないタスクのノートを、今の保存の道（ハッシュ照合）で書く。合わなければ1回だけ読み直してやり直す。
// server：{ read(path) → { text, hash, editable }, write(path, text, baseHash) → { conflict, hash } }。
export async function writeClosedTask(path, done, server) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const fresh = await Promise.resolve()
      .then(() => server.read(path))
      .catch(() => null)
    if (!fresh) return { ok: false, message: TASK_CHECK_FAILED(done) + 'タスクのノートを読めませんでした。' }
    if (!fresh.editable) return { ok: false, message: taskCheckMessage(done, 'readonly') }
    const plan = taskDoneChange(fresh.text, done)
    if (!plan.ok) return { ok: false, message: taskCheckMessage(done, plan.reason) }
    if (!plan.change) return { ok: true, status: plan.status }
    const saved = await Promise.resolve()
      .then(() => server.write(path, plan.text, fresh.hash))
      .catch(() => null)
    // 書けたのは、衝突でなく新しいハッシュが返ったときだけ（衝突以外の理由の 409 を、書けたとしない。小4）。
    if (saved && !saved.conflict && typeof saved.hash === 'string') return { ok: true, status: plan.status }
  }
  return { ok: false, message: TASK_CHECK_FAILED(done) + 'タスクのノートがちょうど書き換えられたか、保存できませんでした。' }
}

// 左の枠で、タスクのノートの status を書き換える道を選ぶ（設計12）。返り値：{ ok, status, message }。
// route（呼ぶ側が渡す）：
// - table()：照合の表。leftPath()：左で開いているノート。rightPath()：右の枠で開いているノート（枠が閉じていれば null）。
// - applyLeft(path, done)：左のエディターに入れる（applyTaskDoneInEditor の返事）。askRight(path, done)：右に頼む（返事か { result: 'timeout' }）。
// - read(path)・write(path, text, baseHash)：サーバーのノート。
export async function chooseTaskWrite(path, done, route) {
  const table = route.table()
  // どちらかの枠で、大文字小文字だけ違う綴りのノートを開いていて、表で別のノートと決まらない（一覧が読めていない、など）ときは、
  // 同じノートかもしれないので、エディターにもサーバーにも書かない（小2）。
  if (!sameTaskNote(route.leftPath(), path, table) && !sameTaskNote(route.rightPath(), path, table) &&
    [route.leftPath(), route.rightPath()].some((open) => maybeSameNote(open, path, table))) {
    return { ok: false, message: taskCheckMessage(done, 'busy') }
  }
  if (sameTaskNote(route.leftPath(), path, table)) {
    const answer = await route.applyLeft(path, done)
    if (answer?.result !== 'not-open') return outcomeOf(answer, done)
  }
  if (sameTaskNote(route.rightPath(), path, table)) {
    const answer = await route.askRight(path, done)
    // 右から返事が来なかった（枠を閉じた直後・重いなど）。サーバーのノートを読み直して、変更が入ったかで決める。
    if (answer?.result === 'timeout') return decideFromServer(path, done, route.read, RIGHT_UNKNOWN)
    // 右がもうそのノートを開いていなければ、開いていないノートとして書く。
    if (answer?.result !== 'not-open') return outcomeOf(answer, done)
  }
  return writeClosedTask(path, done, { read: route.read, write: route.write })
}

// 左から右へ：右で開いているタスクのノートに変更を入れてもらう頼みを作る。頼みには期限を付け、右は期限を過ぎて届いた頼みを捨てる。
// 左は、期限に保存の時間を足した長さだけ待つ。返事が来なければ { result: 'timeout' }。
// waiters：pane.mjs の createReplyWaiters。post(message)：右へ送る。now()：今の時刻（ミリ秒）。
// 右の返事は、呼ぶ側が waiters.answer(id, …) で渡す（切れたあとに遅れて来た返事は、待ちがないので使われない）。
export function createRightAsker({ waiters, post, now = Date.now, type }) {
  return (path, done) => {
    const { id, promise } = waiters.wait(TASK_APPLY_MS + TASK_SAVE_MS, { result: 'timeout' })
    post({ type, id, path, done: done === true, deadline: now() + TASK_APPLY_MS })
    return promise
  }
}

// 右の枠で：左から頼まれた変更を入れて返事をする。期限を過ぎていれば入れずに捨てる（左はもう、サーバーを読み直して決めている）。
// apply(path, done)：applyTaskDoneInEditor の返事。reply(answer)：左へ返す（id を付けて）。
export async function answerApplyRequest({ id, path, done, deadline }, { now = Date.now, apply, reply }) {
  if (typeof path !== 'string' || !(now() <= Number(deadline))) return false
  let answer
  try {
    answer = await apply(path, done === true)
  } catch {
    answer = { result: 'failed', message: TASK_CHECK_FAILED(done === true) }
  }
  reply({ id, ...answer })
  return true
}

// 左の枠で：右の枠から頼まれたチェックを書き、結果を返す。setTaskDone(path, done)：chooseTaskWrite の結果。
export async function answerCheckRequest({ id, path, done }, { setTaskDone, reply }) {
  let outcome
  try {
    outcome = typeof path === 'string' ? await setTaskDone(path, done === true) : { ok: false }
  } catch {
    outcome = { ok: false, message: TASK_CHECK_FAILED(done === true) }
  }
  reply({ id, ok: outcome?.ok === true, status: outcome?.status, message: outcome?.message })
}
