// 部品と右の列で、仕事のチェックを押したときの流れ（main.mjs の polarisActions.check）。DOM にも通信にも、渡された関数だけで触る。
// 書きかけを保存する → サーバーに頼む（POST /api/polaris/done）→ 読み直す。書くのはサーバーだけで、画面は押した見た目を先に出す。

// 答え view の仕事のうち、marks（id → 終わったか）にあるものの状態を替えたもの。
export function withDone(view, marks) {
  if (!view || !marks.size) return view
  const mark = (task) => (marks.has(task.id) ? { ...task, done: marks.get(task.id) } : task)
  return { ...view, tasks: view.tasks.map(mark), upcoming: view.upcoming.map(mark) }
}

// - save(id)：書きかけを保存する。保存しきれなければ false
// - send(id, done)：サーバーに頼む。{ ok, data }。届かなければ投げる
// - accept(marks)：書けた分を、持っている答えに入れる
// - show()：描き直す。refresh()：読み直す
// - tell(key, params)：できなかったことを知らせる
export function createPolarisCheck({ save, send, accept, show, refresh, tell }) {
  // 仕事の id → 最後に押した分の { done }。
  const pending = new Map()
  const marks = () => new Map([...pending].map(([id, press]) => [id, press.done]))
  async function attempt(id, press) {
    const { done } = press
    if (!(await save(id))) return { key: 'polaris.done.unsaved' }
    if (pending.get(id) !== press) return {} // 保存しているあいだに、反対に押した
    const { ok, data } = await send(id, done)
    if (ok) return { done: data?.done ?? done }
    return data?.key ? { key: data.key, params: data.params } : { key: 'polaris.done.unreached' }
  }
  return {
    shown: (view) => withDone(view, marks()),
    async press(id, done) {
      // 書いている途中に同じ向きで押したときは、何もしない。反対に押したら、あとの分だけを見せる（サーバーも、前の分をやめる）。
      if (pending.get(id)?.done === done) return
      const press = { done }
      pending.set(id, press)
      show()
      // できたら { done }（別の画面であとから反対に押していたら、そちらの状態）、できなければ { key, params }。
      const answer = await attempt(id, press).catch(() => ({ key: 'polaris.done.unreached' }))
      if (pending.get(id) !== press) return
      if (!answer.key) accept(new Map([[id, answer.done]]))
      pending.delete(id)
      show()
      refresh()
      if (answer.key) tell(answer.key, answer.params)
    },
  }
}
