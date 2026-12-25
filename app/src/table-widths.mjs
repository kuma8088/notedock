// 表の列の幅（0.1.18。A-004 log-071 の 1A・2A、log-073 の 1B）。幅は .md に書かず、NoteDock の中だけに覚える。
// 覚える先はサーバーの Vault 別フォルダーの table-widths.json（server/table-widths.mjs）。localStorage にしないのは、
// Claude アプリのパネルがアプリの終了でサイトのデータを消し、ポートが変わっても別になるため（server/recent.mjs と同じ理由）。
// ノートごとに、幅を変えた表を { index, nth, head, widths, total } で並べる（total は tableTotalFor。ないこともある）。head は見出しの行の文字、nth は同じ見出しの表のうちノートの中で何番目か（0から）、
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
  // 見出しの文字を直しただけの列（同じ場所の、前の見出しも今の見出しも、ほかの列に使われていない）は、前の幅のまま（0.1.19）。
  for (const i of widths.keys()) if (!key.head.includes(entry.head[i]) && !entry.head.includes(key.head[i])) widths[i] = entry.widths[i] ?? null
  return widths.some((w) => w !== null) ? widths : null
}

// 覚えた幅の、表全体の幅の決め方（0.1.19）。'auto' は割合だけを覚えた表（全体の幅は自動）、'fixed' は全体の幅も手で決めた表（droppedTableWidths）、
// null は 0.1.18 の覚え（chosenTableWidths）。
export function tableTotalFor(entries, key, present = null) {
  return pickTableEntry(entries, key, present)?.total ?? null
}

// 表の幅を覚え直したあとの並び。widths が null なら、その表を元の幅に戻す（覚えを消す）。
// from は、その表に今当たっている覚え（見出しを直した・列を足した前の覚え）の { head, nth }。あれば一緒に差し替える。
export function rememberTableWidths(entries, key, widths, from = null, total = null) {
  const list = Array.isArray(entries) ? entries : []
  const rest = list.filter((entry) => !sameKey(entry, key) && !(from && sameKey(entry, from)))
  if (!widths) return rest
  return [...rest, { index: key.index, nth: key.nth ?? 0, head: key.head, widths, ...(total ? { total } : {}) }].slice(-TABLE_ENTRIES_MAX)
}

// 0.1.18 で決めた幅（印のない覚え）を、上限（limit。tableWidthLimit）まで縮める（0.1.19）。決めた合計がそれより狭ければ、決めた幅のまま。
// 今の中身が本文の幅に収まるかでは分けない。分けると、1文字か窓の 1px で境目をまたいだときに、表の幅が数百 px 跳ぶ。
function chosenTableWidths(widths, total, limit) {
  return total === null ? fitTableWidths(widths, limit - 1) : widths
}

// 使える幅が、覚えた幅の合計に少しだけ（この幅まで）足りないとき、その分を一番広い列から引く。Windows のスクロールバー（15px）が出たり、
// 出ていない窓で決めた幅を見せたりしたときに、全部の列を縮めると、日付や名前のような短い列が折れるため（2026-12-25、Windows の実機で見つけた）。
// 足りない分がこれより多ければ、引かずに、今までどおり全部の列を同じ割合で縮める（log-073 の 1B）。この幅までを引いて残りを縮めると、
// 離したときの割り戻し（restoreTableWidths）で引いた分を戻せず、動かすたびに幅がずれる（2026-12-25 のレビュー）。
// 窓の幅を変えてこの境目を越えると、一番広い列が最大でこの幅だけ動く。
const NEARLY_FITS = 20
function nearlyFit(widths, columns, room) {
  const lack = widths.reduce((a, w) => a + (w ?? TABLE_WIDTH_MIN), 0) - Math.floor(room)
  return lack > 0 && lack <= NEARLY_FITS && widths.length === columns.length ? mendTableWidths(widths, columns, Math.floor(room)) : widths
}

// 覚えた幅を、使える幅（room）に収める。合計が room を超えるときは、同じ割合で縮める（40px より狭くはしない）。
// 窓を狭めたとき、左右に分けたときに、右の列が横のスクロールの外に隠れないように（log-073 の 1B）。null の列は 40px と数える。
// 40px まで縮んだ列はそこで止め、残りの列だけで縮め直す（止めた分で合計が room を超えないように）。
export function fitTableWidths(widths, room) {
  if (!Array.isArray(widths) || !Number.isFinite(room)) return widths ?? null
  const sum = widths.reduce((a, w) => a + (w ?? 0), 0)
  let space = room - widths.filter((w) => w === null).length * TABLE_WIDTH_MIN
  if (sum <= space || sum === 0) return widths
  return shareWidths(widths, space)
}

// 幅の合計（null の列を除く）を、同じ割合で space にそろえる。
function shareWidths(widths, space) {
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

// 自動の幅（0.1.19。A-004 log-082）。本文の幅に収まらない表を、行ごとの「折り返さずに並べたときに要る幅」の平均まで広げる。
// 上限は、本文の幅の設定の 1.25 倍（ノーマル 700 → 875、ワイド 900 → 1125）。画面が狭ければ、表が使える幅（room）まで。
// パネルいっぱい（--note-width が 100%）では、本文がもう枠いっぱいなので room が fits を超えず、広げない。
// 折り返しの行数では決めない。行数は1文字で変わるので、表の幅が1文字で大きく跳ぶため。
const AUTO_WIDTH_RATIO = 1.25

// 本文の幅の設定（--note-width の文字）から決まる、表の幅の上限（px）。「パネルいっぱい」（100%）では、画面のほかに上限はない。
export function tableWidthLimit(noteWidth) {
  return noteWidth.trim().endsWith('%') ? Infinity : parseFloat(noteWidth) * AUTO_WIDTH_RATIO
}

// 列を狭くするときの下限（px）。約10文字。番号・状態・日付・名前のような短い列が、1文字ずつ折れないようにする。
const COLUMN_FLOOR = 160
// 下限の合計は、表の幅のこの割合まで。残りは長い文の列に回す。
const FLOOR_SHARE = 0.7

// いちばんマスの多い行。列の幅は、この行で測る。見出しの行だけでは、見出しよりマスの多い行の、はみ出した列の幅が分からない。
export function longestRow(rows) {
  return rows.reduce((a, row) => (row.cells.length > a.cells.length ? row : a))
}

// 行ごとに要る幅。rows は行ごとのマスの幅（中身と余白と枠）、columns は折り返さないときの列の幅。
// 中身の少ないマスも、列の分（下限まで）は場所を取る。最後の 1px は表の外側の線。
export function rowNeeds(rows, columns) {
  return rows.map((cells) => cells.reduce((a, w, i) => a + Math.max(w, Math.min(columns[i], COLUMN_FLOOR)), 1))
}

// fits は本文の幅で表が使える広さ、natural は折り返さないときの表の幅、needs は rowNeeds。
// 列がとても多い表は、どの列も 40px より狭くならないので、上限を超えても、横にスクロールせずに入る幅まで広げる（画面の幅まで）。
export function autoTableWidth({ fits, room, noteWidth, natural, columns, needs }) {
  const most = Math.max(fits, Math.min(room, noteWidth * AUTO_WIDTH_RATIO))
  const wanted = needs.reduce((a, w) => a + Math.min(most, Math.max(fits, w)), 0) / (needs.length || 1)
  const least = Math.min(room, columns.length * TABLE_WIDTH_MIN + 1)
  return Math.ceil(Math.min(natural, Math.max(fits, wanted, least)))
}

// 列ごとの下限（px）。折り返さない幅か COLUMN_FLOOR の小さいほう。合計が表の幅（width）の FLOOR_SHARE を超えるときは、
// 広い列からそろって下げる。条件で付けたり外したりしないので、1文字の違いで列の折れ方が大きく変わらない。
export function columnFloors(columns, width) {
  let level = COLUMN_FLOOR
  let left = width * FLOOR_SHARE
  const sorted = [...columns].sort((a, b) => a - b)
  for (const [i, w] of sorted.entries()) {
    const share = left / (sorted.length - i)
    if (w > share) {
      level = Math.min(level, share)
      break
    }
    left -= w
  }
  return columns.map((w) => Math.max(TABLE_WIDTH_MIN, Math.min(w, level)))
}

// 覚えた列の幅を割合として使い、合計を total にそろえる（0.1.19。表全体の幅は自動のままの表）。40px より狭くはしない。
// 幅を覚えていない列（null。足した列、見出しを直した列）は、折り返さないときの幅（columns）で数える。ただし覚えた列の平均まで。
export function spreadTableWidths(widths, total, columns) {
  const known = widths.filter((w) => w !== null)
  const mean = known.reduce((a, w) => a + w, 0) / known.length
  const out = shareWidths(widths.map((w, i) => w ?? Math.max(TABLE_WIDTH_MIN, Math.min(columns[i], mean))), total)
  // 切り捨てた数 px は、一番広い列に足す。
  const left = Math.round(total) - out.reduce((a, w) => a + w, 0)
  if (left > 0) out[out.indexOf(Math.max(...out))] += left
  return out
}

// 覚えた幅（stored）の表に付ける、列ごとの幅（0.1.19）。columns は折り返さないときの列の幅、space は自動の幅で並べるときの列の幅の合計、
// room は表が使える一番広い幅、limit は上限（tableWidthLimit）。total は tableTotalFor。
// 見出しよりマスの多い行がある表では、見出しのない列の幅は覚えない。割合では広げず、覚えた列の残りを、折り返さないときの幅の割合で分けて渡す。
// 折り返さないときの幅より広くはしない。
export function shownTableWidths({ stored, total, columns, space, room, limit }) {
  const more = columns.slice(stored.length)
  if (total === 'auto' && !more.length) return mendTableWidths(spreadTableWidths(stored.includes(null) ? stored : nearlyFit(stored, columns, space), space, columns), columns, space)
  const most = room - more.length * TABLE_WIDTH_MIN
  const widths = fitTableWidths(nearlyFit(chosenTableWidths(stored, total, limit), columns.slice(0, stored.length), most), most)
  if (!more.length) return mendTableWidths(widths, columns, Math.floor(room))
  const left = space - widths.reduce((a, w) => a + (w ?? TABLE_WIDTH_MIN), 0)
  return [...widths, ...(more.reduce((a, w) => a + w, 0) <= left ? more.map(Math.ceil) : shareWidths(more, left))]
}

// 折り返さない幅（columns）に 1px 足りないまでの列を、折れない幅（整数に切り上げ）にする。1px 未満の切り捨てで、触っていない列の日付や名前が折れないように。
// 見せるとき（shownTableWidths）、境目を押したとき、動かしているときの全部で通すので、離したあとも同じ幅で見え、0.1.19 までの四捨五入で折れた表も直る。
// 足した分で合計が most を超えたら、超えた分を、折り返している列か、折れない幅より広い列のうち、一番広い列から引く。引ける列がなければ、折れないほうを取る。
// held は、境目をつかんで動かしている列。引くとつまみがマウスからずれるので、ほかの列からだけ引く。
export function mendTableWidths(widths, columns, most, held = null) {
  const whole = columns.map(Math.ceil)
  // 四捨五入してから比べる。先に比べると、もう一度通したときに幅が変わる。
  const out = widths.map((width, i) => {
    if (width === null) return null
    const w = Math.round(width)
    return w > columns[i] - 1 && w < whole[i] ? whole[i] : w
  })
  let over = out.reduce((a, w) => a + (w ?? TABLE_WIDTH_MIN), 0) - most
  while (over > 0) {
    const spare = (i) => out[i] - (out[i] >= whole[i] ? whole[i] : TABLE_WIDTH_MIN)
    const free = out.flatMap((w, i) => (w !== null && i !== held && spare(i) > 0 ? [i] : []))
    if (!free.length) break
    const widest = free.reduce((a, i) => (out[i] > out[a] ? i : a))
    const take = Math.min(over, spare(widest))
    out[widest] -= take
    over -= take
  }
  return out
}

// 境目を押したとき。start は動かす前の列の幅（整数）、most は動かしているあいだの合計の上限（mendTableWidths）。
// auto は、表全体の幅が自動の表か（これから決める長い表も）。合計を今の幅のままにする。ほかの表は、使える幅（room）まで広がってよい。
export function dragStart({ shown, columns, room, auto, inner }) {
  const sum = Math.floor(shown.reduce((a, w) => a + w, 0))
  const wide = Math.floor(Math.max(room, sum))
  return { start: mendTableWidths(shown, columns, auto ? sum : wide), most: auto && inner ? sum : wide }
}

// 列 col の右の境目を dx 動かしたあとの幅。表の合計が room を超える分は、隣の列（右。最後の列なら左）から同じだけ引き、
// 表全体の幅を room より広げない（Word や Google ドキュメントの表と同じ。log-073 の 1B）。隣の列が 40px まで縮んだら、それ以上は広げない。
// 初めから room より広い表（列が多く、どれも 40px まで縮めても入らない）は、今の合計より広げない。
// keep が true なら、列を狭めた分だけ隣の列を広げ、表全体の幅を小さくしない（0.1.19。本文の幅に収まらない長い表の、中の境目。log-082）。
export function dragTableWidths(start, col, dx, room, keep = false) {
  const widths = [...start]
  const total = start.reduce((a, b) => a + b, 0)
  const limit = Math.max(Number.isFinite(room) ? room : Infinity, total)
  let grow = Math.max(TABLE_WIDTH_MIN - start[col], Math.min(TABLE_WIDTH_MAX - start[col], Math.round(dx)))
  const excess = Math.max(0, total + grow - limit)
  const side = col + 1 < widths.length ? col + 1 : col - 1
  if (keep && grow < 0 && side >= 0) widths[side] -= grow
  if (excess > 0) {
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
// - 広げた分を引いた隣の列（狭めた分を足した隣の列）は、表全体の幅が変わらなければ、動かした列と2つ合わせた幅を変えない。表全体の幅が変わらないので、広い窓に戻すと決めた広さで出る。
// 覚えていない列は、見えている幅で覚える。
// spread が true なら、覚えた幅を割合としてだけ使う表（spreadTableWidths）。広げて見せているときは、見えている幅をそのまま覚える。
// 割り戻すと 40px を下回る列が出て、そこで止めると、離したときに太く戻るため（0.1.19）。縮めて見せているときは、動かした列だけを割り戻す。
// 見えている幅を覚えると、40px で止めて見せている列の割合が変わり、広い窓で動かしていない列の幅まで変わるため。
export function restoreTableWidths(stored, shown, next, col, spread = false) {
  const kept = (i) => (Array.isArray(stored) ? stored[i] ?? null : null)
  const clamp = (w) => Math.min(TABLE_WIDTH_MAX, Math.max(TABLE_WIDTH_MIN, w))
  const free = shown.flatMap((w, i) => (kept(i) !== null && w > TABLE_WIDTH_MIN ? [i] : []))
  const sum = (list, f) => list.reduce((a, i) => a + f(i), 0)
  const ratio = free.length ? Math.min(1, sum(free, (i) => shown[i]) / sum(free, kept)) : 1
  if (spread && ratio === 1) return next
  const back = (i) => (kept(i) !== null && ratio > 0 ? clamp(Math.round(next[i] / ratio)) : next[i])
  const out = next.map((w, i) => (w === shown[i] ? kept(i) ?? w : null))
  if (spread) return out.map((w, i) => w ?? back(i))
  if (out[col] === null) out[col] = back(col)
  // 表全体が広がった分。使える幅まで広がったあとで隣の列が縮んだときは、2つ合わせた幅がこの分だけ増えている。
  // 縮めて見せている表は、もう使える幅いっぱいなので広がらない（切り捨ての 1〜2px は数えない）。
  const grown = ratio < 0.99 ? 0 : next.reduce((a, w, i) => a + w - shown[i], 0)
  return out.map((w, i) => {
    if (w !== null) return w
    if (kept(i) === null || kept(col) === null) return back(i)
    return clamp(kept(i) + kept(col) + grown - out[col])
  })
}

// つまみを離したときに覚える幅と、表全体の幅の決め方（0.1.19）。stored と total は今の覚え（なければ null）、shown と next は動かす前とあとに見えている幅、
// long は元の表が本文の幅に収まらないか、limit は上限（tableWidthLimit）。
// - 右端の境目：全体の幅を手で決めたことにする（'fixed'）。
// - 中の境目：一度決めた 'auto'・'fixed' は変えない。覚えのない長い表は割合だけ（'auto'）。本文の幅に収まる表は、見えている幅を決めたことにする（'fixed'）。
//   印なしのまま覚えると、上限より広げたときに、離すと上限まで戻る。
// - 0.1.18 で決めた長い表は、印のないまま覚える（上限が本文の幅の設定に付いてくる）。
// columns は折り返さないときの列の幅、room は表の列の合計に使える幅。広い列から引くだけで収めている表（nearlyFit）は、引いたあとの幅を元にする
// （離したときに、引いた列が元の幅に戻って跳ばないように）。
export function droppedTableWidths({ stored, total, shown, next, col, long, limit, columns = null, room = null }) {
  const last = col === next.length - 1
  const after = last ? 'fixed' : total ?? (long ? (stored ? null : 'auto') : 'fixed')
  // 割合だけの表の全体の幅を決めるときと、幅を覚えていない列があるときは、見えている幅をそのまま覚える。
  if (total === 'auto' && (last || stored.includes(null))) return { widths: next, total: after }
  // 上限で縮めて見せていた 0.1.18 の幅は、全体の幅を決めた印を付けるなら、縮めた幅を元にする（離したときに前の幅へ広がらないように）。
  const base = after === 'fixed' || stored?.includes(null) ? chosenTableWidths(stored, total, limit) : stored
  const seen = base && columns && !base.includes(null) ? nearlyFit(base, columns, room) : base
  return { widths: restoreTableWidths(seen, shown, next, col, total === 'auto'), total: after }
}

const isWidth = (w) => w === null || (Number.isFinite(w) && w >= TABLE_WIDTH_MIN && w <= TABLE_WIDTH_MAX)
const isHead = (head) => Array.isArray(head) && head.length > 0 && head.length <= 200 && head.every((name) => typeof name === 'string' && name.length <= 1000)
const isNth = (nth) => Number.isInteger(nth) && nth >= 0 && nth <= 10000

// 画面から届いた1つの表の分の形を確かめる（サーバーが書く前に使う）。
export function checkTableWidths({ index, nth, head, widths, from = null, total = null } = {}) {
  if (!Number.isInteger(index) || index < 0 || index > 10000 || !isNth(nth) || !isHead(head)) return false
  if (from !== null && !(from && typeof from === 'object' && isHead(from.head) && isNth(from.nth))) return false
  if (total !== null && total !== 'auto' && total !== 'fixed') return false
  if (widths === null) return true
  return Array.isArray(widths) && widths.length === head.length && widths.every(isWidth)
}
