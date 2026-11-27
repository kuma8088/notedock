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
// 返り値：{ path, index }（index は trail の中の位置。returnCandidates では、前のノートかリンク元（index: null）かの見分けに使う。
// 戻ったあとの順番を切る位置には使わない。trailAfterReturn を見る）。見つからなければ null。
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
// trail は戻り先を開く前の順番を渡す。切る位置は、戻り先のパス（pathKey が同じ）が trail の中で最後に出る所
// （pickReturnNote は新しいほうから選ぶので、その位置になる）。index は使わない（開いたときに上限で古いものを捨てると、ずれるため）。
// target はパスか { path }。trail に見つからなければ、末尾に足すだけ。
export function trailAfterReturn(trail, target) {
  const path = typeof target === 'string' ? target : target?.path
  const list = Array.isArray(trail) ? trail.slice() : []
  if (typeof path !== 'string' || !path) return list
  const key = pathKey(path)
  let at = list.length
  for (let i = list.length - 1; i >= 0; i--) {
    if (typeof list[i] === 'string' && pathKey(list[i]) === key) {
      at = i
      break
    }
  }
  return pushTrail(list.slice(0, at), path)
}

// 削除したあと、tries（returnCandidates の順）を1つずつ開いてみる。DOM に頼らない。
// open(target)：ノートを開く（openNote。呼ぶとすぐ request() の値が1つ増える）。request()：今までに頼まれた「開く」の数。
// current()：今開いているノート。start：削除を始めた時の request()（その後に本人が別のノートを開いたかを見分ける）。
// 本人が途中で別のノートを開いたら（request() がほかの理由で増えたら）、そこでやめて { opened: true, target: null } を返す
// （本人の操作を上書きしない）。開けたら { opened: true, target }。どれも開けなければ { opened: false, target: null }。
export async function openReturn(tries, { fromPath, open, request, current, start = request() }) {
  let expected = start
  for (const target of tries ?? []) {
    if (request() !== expected) return { opened: true, target: null }
    await open(target)
    expected += 1
    if (request() !== expected) return { opened: true, target: null }
    const now = current()
    if (typeof now === 'string' && now && pathKey(now) !== pathKey(fromPath)) return { opened: true, target }
  }
  if (request() !== expected) return { opened: true, target: null }
  return { opened: false, target: null }
}

// 戻り先を開くのを打ち切ったあとも、この枠で消したノート（gone のどれか）が開いたままか。
// 本人の押したノートがまだ開いていない、または開けなかったとき true。呼んだ側は、そのノートに打てないようにする
// （ゴミ箱へ移したノートに打った文字は、保存も一時保存もされずに消えるため）。
export function stillOnGone(current, gone) {
  if (typeof current !== 'string' || !current) return false
  const key = pathKey(current)
  return (Array.isArray(gone) ? gone : []).some((path) => typeof path === 'string' && pathKey(path) === key)
}
