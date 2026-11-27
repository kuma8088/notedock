// 枠ごとに覚える「開いたノートの順番」と、タスクを削除したあとの戻り先の選び方（0.1.5 J）。DOM に頼らない。
// 覚えるのはメモリーの中だけ（読み込み直すと消える）。左右の枠はそれぞれ別のページなので、枠ごとに別々に持つ。
import { pathKey } from './task-delete.mjs'

// 覚える数の上限。古いものから捨てる。
export const TRAIL_MAX = 50

// 開いたノートを順番の末尾に足した、新しい配列を返す。直前と同じノート（pathKey が同じ）なら、足さずに書き方だけ新しくする
// （開き直し・名前の変更のあとの開き直しで、同じノートが続かないように）。
export function pushTrail(trail, path, max = TRAIL_MAX) {
  const list = Array.isArray(trail) ? trail.slice() : []
  if (typeof path !== 'string' || !path) return list
  if (list.length && pathKey(list.at(-1)) === pathKey(path)) list[list.length - 1] = path
  else list.push(path)
  return list.length > max ? list.slice(list.length - max) : list
}

// 削除したあとの戻り先。覚えた順を新しいほうからさかのぼり、最初に残ったノートを返す。
// gone：今消したノートと、一緒にゴミ箱へ移したノート（今開いているノートも入れる）。exists(path)：今もあるノートか。
// 返り値：{ path, index }（index は trail の中の位置。戻ったあとは、そこより後ろを捨てる）。見つからなければ null。
export function pickReturnNote(trail, { gone = [], exists = () => true } = {}) {
  const goneKeys = new Set((gone ?? []).filter((path) => typeof path === 'string').map(pathKey))
  const list = Array.isArray(trail) ? trail : []
  for (let index = list.length - 1; index >= 0; index--) {
    const path = list[index]
    if (typeof path !== 'string' || !path) continue
    if (goneKeys.has(pathKey(path))) continue
    if (!exists(path)) continue
    return { path, index }
  }
  return null
}

// 削除したあとに開いてみるノートの順。まず pickReturnNote の戻り先、次に fallback（リンク元のノート）。
// fallback は、一緒に移したノート（gone）か、戻り先と同じノートなら入れない。返り値：[{ path, index }]（fallback の index は null）。
export function returnCandidates(trail, { gone = [], exists = () => true, fallback = null } = {}) {
  const out = []
  const pick = pickReturnNote(trail, { gone, exists })
  if (pick) out.push(pick)
  const goneKeys = new Set((gone ?? []).filter((path) => typeof path === 'string').map(pathKey))
  if (typeof fallback === 'string' && fallback && !goneKeys.has(pathKey(fallback)) && !(pick && pathKey(pick.path) === pathKey(fallback))) {
    out.push({ path: fallback, index: null })
  }
  return out
}

// 戻ったあとの順番：戻り先より後ろ（消したノートなど）を捨て、戻り先を末尾にする。
export function trailAfterReturn(trail, { path, index }) {
  const list = Array.isArray(trail) ? trail.slice(0, Math.max(0, index)) : []
  return pushTrail(list, path)
}
