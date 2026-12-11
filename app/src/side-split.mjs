// 右の列の欄（タスク・タグ・ファイルの一覧。0.1.7 から時間割も）の境目をドラッグして、高さを変えるための計算（0.1.5 M3）。画面には触らない。
// 覚えるのは欄どうしの割合（share）。欄の高さのうち、上下の余白と線を除いた分の割合で、flex-grow にそのまま使う。
// 割合がない（一度もドラッグしていない・ダブルクリックで戻した・保存の値が壊れている）ときは null を返し、
// 画面は今までどおりの決め方（style.css の #side-panels）で欄の高さを決める。

// 上から並ぶ順。時間割（0.1.7、A-004 log-018）はカレンダーのすぐ下なので先頭。
export const SPLIT_PANELS = ['timeline', 'tasks', 'tags', 'files']

const LIMIT = 1e6

// 保存の値を確かめる。欄の名前ごとに正の有限の数。知らない名前は捨てる。どれかの値がおかしい、
// または使える欄が2つより少ないときは、壊れているとして null（今までどおりの高さ）にする。
export function parseSplit(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out = {}
  for (const key of SPLIT_PANELS) {
    if (!Object.hasOwn(raw, key)) continue
    const value = raw[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > LIMIT) return null
    out[key] = value
  }
  return Object.keys(out).length >= 2 ? out : null
}

// 出ている欄（visible、上から順）に使う割合。合計は1。
// 出ている欄が1つ以下、覚えた割合がない、出ている欄のどれにも割合がないときは null（今までどおり）。
// 割合をまだ持たない欄（ドラッグしたときに隠していた欄）には、出ているほかの欄の割合の平均を当てる。
// 覚えた値は変えないので、隠すと前の割合に戻る。
// ただし時間割は、割合を覚えるまでは割合に入れず、今までどおりの高さ（style.css の #timeline）のままにする。
// 0.1.6 までに覚えた割合（時間割の値がない）を持っている人が、更新しただけで時間割の高さが変わらないようにするため。
export function sharesFor(saved, visible) {
  if (!saved) return null
  const keys = visible.filter((key) => key !== 'timeline' || saved[key] > 0)
  if (keys.length < 2) return null
  const known = keys.filter((key) => saved[key] > 0)
  if (known.length === 0) return null
  const mean = known.reduce((sum, key) => sum + saved[key], 0) / known.length
  const raw = Object.fromEntries(keys.map((key) => [key, saved[key] > 0 ? saved[key] : mean]))
  return normalize(raw)
}

function normalize(values) {
  const total = Object.values(values).reduce((sum, v) => sum + v, 0)
  if (!(total > 0)) return null
  return Object.fromEntries(Object.entries(values).map(([key, v]) => [key, v / total]))
}

// 境目を delta（px、下向きが正）動かしたときの、上の欄（upper）と下の欄（lower）の高さ。2つの合計は変えない。
// どちらの欄も、mins（見出しだけの高さ）より小さくしない。2つの合計が両方の最小に足りないときは動かさない。
export function dragPair(sizes, mins, upper, lower, delta) {
  const total = sizes[upper] + sizes[lower]
  const lo = mins[upper] ?? 0
  const hi = total - (mins[lower] ?? 0)
  if (!(hi >= lo) || !Number.isFinite(delta)) return { ...sizes }
  const next = Math.min(hi, Math.max(lo, sizes[upper] + delta))
  return { ...sizes, [upper]: next, [lower]: total - next }
}

// 時間割の下の境目を動かしたとき（0.1.7）。下に動かして時間割を広げるときは、下の欄を近い順に、いちばん小さい高さ（mins）まで押し縮める。
// 上に動かして狭めるときは、時間割の最小まで縮め、空いた分をすぐ下の欄に回す。
// sizes は動かし始めの高さ、order は出ている欄の上から順。合計は変えない。
export function dragCascade(sizes, mins, order, upper, delta) {
  const next = { ...sizes }
  const below = order.slice(order.indexOf(upper) + 1)
  if (below.length === 0 || !Number.isFinite(delta)) return next
  if (delta < 0) {
    const give = Math.min(-delta, Math.max(0, sizes[upper] - (mins[upper] ?? 0)))
    next[upper] -= give
    next[below[0]] += give
    return next
  }
  let want = delta
  for (const key of below) {
    const take = Math.min(want, Math.max(0, sizes[key] - (mins[key] ?? 0)))
    next[key] -= take
    next[upper] += take
    want -= take
  }
  return next
}

// 境目の読み上げの値（aria-valuenow・valuemin・valuemax。%）。sizes と mins は出ている欄の今の高さといちばん小さい高さ、order は上から順。
// ふつうの境目は、上下2つの欄の合計に対する上の欄の割合。時間割の下の境目（cascade）は下の欄を順に押し縮めるので、
// 時間割と下の欄全部の合計に対する割合にし、最大は下の欄を全部いちばん小さくしたときの高さ。合計が0なら null。
export function splitRange(sizes, mins, order, upper, lower, cascade = upper === 'timeline') {
  const below = cascade ? order.slice(order.indexOf(upper) + 1) : [lower]
  const a = sizes[upper]
  const total = below.reduce((sum, key) => sum + sizes[key], a)
  if (!(total > 0)) return null
  const pct = (value) => Math.max(0, Math.min(100, Math.round((value / total) * 100)))
  const floor = below.reduce((sum, key) => sum + (mins[key] ?? 0), 0)
  return { now: pct(a), min: pct(Math.min(a, mins[upper] ?? 0)), max: pct(Math.max(a, total - floor)) }
}

// 測った高さ（枠の外側）から割合を作る。fixed は欄ごとの上下の余白と線の高さ（flex-basis: 0 でも残る分）。
export function sharesFromSizes(sizes, fixed = {}) {
  const content = {}
  for (const [key, size] of Object.entries(sizes)) content[key] = Math.max(0, size - (fixed[key] ?? 0))
  const total = Object.values(content).reduce((sum, v) => sum + v, 0)
  if (!(total > 0)) return null
  // 0 の欄（見出しだけまで縮めた欄）も、割合を0にせずに小さな値を残す（保存の値は正の数だけにするため）。
  for (const key of Object.keys(content)) if (content[key] <= 0) content[key] = total * 1e-4
  return normalize(content)
}

// 出ている欄の新しい割合（shares、合計1）を、覚えた値（saved）に混ぜる。隠している欄の値は残し、
// 出ている欄のうち前から値のあった欄の合計が変わらないように大きさをそろえる。全体の合計は1にする。
export function mergeSplit(saved, shares) {
  const old = saved ?? {}
  const keys = Object.keys(shares)
  const known = keys.filter((key) => old[key] > 0)
  let scale = 1
  if (known.length > 0) {
    const before = known.reduce((sum, key) => sum + old[key], 0)
    const now = known.reduce((sum, key) => sum + shares[key], 0)
    if (now > 0) scale = before / now
  }
  const merged = {}
  for (const key of SPLIT_PANELS) {
    if (Object.hasOwn(shares, key)) merged[key] = shares[key] * scale
    else if (known.length > 0 && old[key] > 0) merged[key] = old[key]
  }
  const total = Object.values(merged).reduce((sum, v) => sum + v, 0)
  return Object.fromEntries(Object.entries(merged).map(([key, v]) => [key, Math.round((v / total) * 1e6) / 1e6]))
}

// CSS の flex（flex-grow に割合、flex-basis 0、min-height に最小）が決める高さを、同じ決め方で計算する（試験のため）。
// room は、欄の余白と線を除いた、割合で分ける高さ。最小に当たった欄はそこで止め、残りをほかの欄で分け直す。
export function layoutHeights(shares, room, mins = {}) {
  const out = {}
  let free = Object.keys(shares)
  let left = room
  for (;;) {
    const total = free.reduce((sum, key) => sum + shares[key], 0)
    const stuck = free.filter((key) => (left * shares[key]) / total < (mins[key] ?? 0))
    if (stuck.length === 0) {
      for (const key of free) out[key] = (left * shares[key]) / total
      return out
    }
    for (const key of stuck) {
      out[key] = mins[key]
      left -= mins[key]
    }
    free = free.filter((key) => !stuck.includes(key))
    if (free.length === 0) return out
  }
}

// 右の列（と目次）が窓の右から占める幅（0.1.16、BL-063、A-004 log-059）。チャット欄は、この幅より左（本文の側）に置く。
// view は窓の幅、columns は出ている列の getBoundingClientRect の値。幅が0の列（出ていない）は数えない。小数は切り上げる（1px も重ねないように）。
export function chatSideWidth(view, columns) {
  const lefts = columns.filter((column) => column.right > column.left).map((column) => column.left)
  const side = lefts.length ? Math.max(0, Math.ceil(view - Math.min(...lefts))) : 0
  return view - side < CHAT_ROOM_MIN ? 0 : side
}

// 本文の側（窓の幅から右の列と目次の幅を引いた幅）がこれより狭いときは、チャット欄を右の列の左に置かず、0.1.15 と同じく窓の端から置く（0.1.16、A-004 log-060）。
// チャット欄の見出しに「Claude…」（56px）が出る幅は 186px（2026-12-11 に日本語と英語の表示で測った）。8 の倍数に切り上げた 192px に、左右の余白 16px ずつを足した。
// 右の列が 320px のときは、幅 544px より狭い窓で戻る。
export const CHAT_ROOM_MIN = 224

// チャット欄の端をドラッグしたときに覚える幅（0.1.16）。見た目の幅（style.css の #chat-panel の width）と同じく、本文の側の幅 - 32px を上限にする。
// ただし 0.1.15 と同じく 320px より狭い幅は覚えない。上限が 320px を下回るとき（本文の側が 352px より狭いとき。幅 640 以下の窓で右の列を出したときなど）は 320 を覚え、見た目はそれより狭い（A-004 code-review-4 の1）。
export function chatDragWidth(wanted, view, side) {
  return Math.round(Math.max(320, Math.min(wanted, view - side - 32)))
}

// 開いたときにチャット欄をたたむか（0.1.16、A-004 log-058）。640px 以下の窓（narrow）では、覚えた値（remembered）にかかわらずたたみ、
// 覚えた値は書き換えない（remember: false）。右の列が狭い窓で閉じて始め、覚えた値を書き換えないのと同じ。
export function chatFoldAtStart(narrow, remembered) {
  return { folded: narrow || remembered, remember: !narrow }
}
