// 表の列の幅（0.1.18。A-004 log-071 の 1A・2A、log-073 の 1B）。幅は .md に書かず、NoteDock の中だけに覚える。
// 覚える先はサーバーの Vault 別フォルダーの table-widths.json（server/table-widths.mjs）。localStorage にしないのは、
// Claude アプリのパネルがアプリの終了でサイトのデータを消し、ポートが変わっても別になるため（server/recent.mjs と同じ理由）。
// ノートごとに、幅を変えた表を { index, nth, head, widths } で並べる。head は見出しの行の文字、nth は同じ見出しの表のうちノートの中で何番目か（0から）、
// index はノートの中で何番目の表か（0から）、widths は列ごとの幅（px）。列の幅は見出しの文字で列に結び付けるので、
// 列を足しても、右クリックで列を動かしても、残りの列の幅は変わらない。
// 表の選び方：見出しと nth が同じ覚え（上や下にほかの表を足しても消しても付いてくる。同じ見出しの表が2つあっても分けて覚える）。
// なければ、同じ番号の表で見出しの半分より多くが同じ覚え（列を足した、見出しの文字を少し直した）。ただし、今ノートにあるほかの表の
// 見出しと nth にぴったり合う覚えは、その表のものなので使わない。どちらもなければ覚えた幅はない。

export const TABLE_WIDTH_MIN = 40
export const TABLE_WIDTH_MAX = 4000
// 1つのノートで覚える表の数。消した表の分がたまり続けないよう、古いほうから外す。
export const TABLE_ENTRIES_MAX = 20

const sameHead = (a, b) => a.length === b.length && a.every((name, i) => name === b[i])
const nthOf = (entry) => entry.nth ?? 0
const sameKey = (entry, key) => sameHead(entry.head, key.head) && nthOf(entry) === (key.nth ?? 0)

// 見出しと nth を1つの文字にしたもの。今ノートにある表の一覧（present）に使う。
export const tableKey = (head, nth = 0) => JSON.stringify([nth, ...head])

// 見出しのうち、長いほうの半分より多くが同じなら、同じ表とみなす（列を足した、見出しの文字を少し直した）。
// 2列の表で見出しを1つ直したときは同じ表とみなさない（幅は元に戻る）。
function overlaps(a, b) {
  const rest = [...b]
  const same = a.filter((name) => {
    const at = rest.indexOf(name)
    if (at < 0) return false
    rest.splice(at, 1)
    return true
  }).length
  return same * 2 > Math.max(a.length, b.length)
}

// key は { index, nth, head }。present は、今ノートにある表の tableKey の Set（なければ null）。
export function pickTableEntry(entries, key, present = null) {
  if (!Array.isArray(entries)) return null
  const exact = entries.find((entry) => sameKey(entry, key))
  if (exact) return exact
  return entries.find((entry) => entry.index === key.index && overlaps(entry.head, key.head) && !present?.has(tableKey(entry.head, nthOf(entry)))) ?? null
}

// 表の列ごとの幅（px か null）。覚えた幅がなければ null。
export function tableWidthsFor(entries, key, present = null) {
  const entry = pickTableEntry(entries, key, present)
  if (!entry) return null
  const used = new Set()
  const widths = key.head.map((name) => {
    const at = entry.head.findIndex((h, i) => h === name && !used.has(i))
    if (at < 0) return null
    used.add(at)
    return entry.widths[at] ?? null
  })
  return widths.some((w) => w !== null) ? widths : null
}

// 表の幅を覚え直したあとの並び。widths が null なら、その表を元の幅に戻す（覚えを消す）。
// from は、その表に今当たっている覚え（見出しを直した・列を足した前の覚え）の { head, nth }。あれば一緒に差し替える。
export function rememberTableWidths(entries, key, widths, from = null) {
  const list = Array.isArray(entries) ? entries : []
  const rest = list.filter((entry) => !sameKey(entry, key) && !(from && sameKey(entry, from)))
  if (!widths) return rest
  return [...rest, { index: key.index, nth: key.nth ?? 0, head: key.head, widths }].slice(-TABLE_ENTRIES_MAX)
}

// 覚えた幅を、使える幅（room）に収める。合計が room を超えるときは、同じ割合で縮める（40px より狭くはしない）。
// 窓を狭めたとき、左右に分けたときに、右の列が横のスクロールの外に隠れないように（log-073 の 1B）。null の列は 40px と数える。
// 40px まで縮んだ列はそこで止め、残りの列だけで縮め直す（止めた分で合計が room を超えないように）。
export function fitTableWidths(widths, room) {
  if (!Array.isArray(widths) || !Number.isFinite(room)) return widths ?? null
  const sum = widths.reduce((a, w) => a + (w ?? 0), 0)
  let space = room - widths.filter((w) => w === null).length * TABLE_WIDTH_MIN
  if (sum <= space || sum === 0) return widths
  const out = [...widths]
  let free = widths.flatMap((w, i) => (w === null ? [] : [i]))
  for (;;) {
    const k = Math.max(0, space) / free.reduce((a, i) => a + widths[i], 0)
    const small = free.filter((i) => widths[i] * k < TABLE_WIDTH_MIN)
    if (!small.length || small.length === free.length) {
      for (const i of free) out[i] = Math.max(TABLE_WIDTH_MIN, Math.floor(widths[i] * k))
      return out
    }
    for (const i of small) out[i] = TABLE_WIDTH_MIN
    space -= small.length * TABLE_WIDTH_MIN
    free = free.filter((i) => !small.includes(i))
  }
}

// 列 col の右の境目を dx 動かしたあとの幅。表の合計が room を超える分は、隣の列（右。最後の列なら左）から同じだけ引き、
// 表全体の幅を room より広げない（Word や Google ドキュメントの表と同じ。log-073 の 1B）。隣の列が 40px まで縮んだら、それ以上は広げない。
// 初めから room より広い表（列が多く、どれも 40px まで縮めても入らない）は、今の合計より広げない。
export function dragTableWidths(start, col, dx, room) {
  const widths = [...start]
  const total = start.reduce((a, b) => a + b, 0)
  const limit = Math.max(Number.isFinite(room) ? room : Infinity, total)
  let grow = Math.max(TABLE_WIDTH_MIN - start[col], Math.min(TABLE_WIDTH_MAX - start[col], Math.round(dx)))
  const excess = Math.max(0, total + grow - limit)
  if (excess > 0) {
    const side = col + 1 < widths.length ? col + 1 : col - 1
    const take = side >= 0 ? Math.min(excess, widths[side] - TABLE_WIDTH_MIN) : 0
    if (take > 0) widths[side] -= take
    grow -= excess - Math.max(0, take)
  }
  widths[col] += grow
  return widths
}

// 縮めて見せている表で列を動かしたあと、覚える幅（log-074 の 1A）。stored は覚えている幅（なければ null）、shown は動かす前に見えていた幅、
// next は動かしたあとに見えている幅、col は動かした列。
// - 動かさなかった列は、覚えている幅のまま。
// - 動かした列は、表を縮めた割合で割り戻す。割合は、40px で止めていない列の、見えている幅の合計と覚えている幅の合計の比（fitTableWidths が縮めた割合）。
//   こうすると、狭い枠で動かした列は、離したあとも同じくらいの幅で見える。
// - 広げた分を引いた隣の列は、動かした列と2つ合わせた幅を変えない。表全体の幅が変わらないので、広い窓に戻すと決めた広さで出る。
// 覚えていない列は、見えている幅で覚える。
export function restoreTableWidths(stored, shown, next, col) {
  const kept = (i) => (Array.isArray(stored) ? stored[i] ?? null : null)
  const clamp = (w) => Math.min(TABLE_WIDTH_MAX, Math.max(TABLE_WIDTH_MIN, w))
  const free = shown.flatMap((w, i) => (kept(i) !== null && w > TABLE_WIDTH_MIN ? [i] : []))
  const sum = (list, f) => list.reduce((a, i) => a + f(i), 0)
  const ratio = free.length ? Math.min(1, sum(free, (i) => shown[i]) / sum(free, kept)) : 1
  const back = (i) => (kept(i) !== null && ratio > 0 ? clamp(Math.round(next[i] / ratio)) : next[i])
  const out = next.map((w, i) => (w === shown[i] ? kept(i) ?? w : null))
  if (out[col] === null) out[col] = back(col)
  return out.map((w, i) => {
    if (w !== null) return w
    if (kept(i) === null || kept(col) === null) return back(i)
    return clamp(kept(i) + kept(col) - out[col])
  })
}

const isWidth = (w) => w === null || (Number.isFinite(w) && w >= TABLE_WIDTH_MIN && w <= TABLE_WIDTH_MAX)
const isHead = (head) => Array.isArray(head) && head.length > 0 && head.length <= 200 && head.every((name) => typeof name === 'string' && name.length <= 1000)
const isNth = (nth) => Number.isInteger(nth) && nth >= 0 && nth <= 10000

// 画面から届いた1つの表の分の形を確かめる（サーバーが書く前に使う）。
export function checkTableWidths({ index, nth, head, widths, from = null } = {}) {
  if (!Number.isInteger(index) || index < 0 || index > 10000 || !isNth(nth) || !isHead(head)) return false
  if (from !== null && !(from && typeof from === 'object' && isHead(from.head) && isNth(from.nth))) return false
  if (widths === null) return true
  return Array.isArray(widths) && widths.length === head.length && widths.every(isWidth)
}
