// 右の列をまとめて隠したかと、パネルのボタンのオンとオフを、Claude アプリを終了しても残す（A-004 log-098）。
// 覚える先はサーバーの Vault 別フォルダー（server/panels.mjs）。起動したときの値は、サーバーが index.html の <body data-panels> に書いて渡す
// （答えを待つと、列が出てから消えたり、待つあいだに押した操作を古い値で取り消したりするため）。
// 項目ごとに [値, 変えた時刻] を持ち、サーバーも画面も、時刻の新しいほうを残す。だから、送る順番が入れ替わっても、送り直しが遅れて届いても、
// 届く前に読み込み直しても、窓が2つあっても、最後に押した分が残る。
// サーバーもこのファイルを読むので、ほかの部品は読み込まない。

// カレンダーと時間割は、置き場が決まっていないあいだの分を別に覚える（periodic.mjs の panelKey）。
export const PANEL_KEYS = ['side-off', 'calendar-shown', 'calendar-shown:no-root', 'timeline-shown', 'timeline-shown:no-root', 'tasks-shown', 'tags-shown', 'files-shown']

// 値は true と false。null は「覚えを消した」（まだ一度も覚えていないのとは分ける。古い値から戻らないように）。
const isItem = (item) => Array.isArray(item) && item.length === 2 && (typeof item[0] === 'boolean' || item[0] === null) && Number.isSafeInteger(item[1]) && item[1] >= 0

// 読んだ中身から、決まった項目と形のものだけを取り出す。
export const pickPanels = (panels) => Object.fromEntries(PANEL_KEYS.filter((key) => isItem(panels?.[key])).map((key) => [key, panels[key]]))

// PUT /api/panels の panels の形。知らない項目や形の違う値が1つでもあれば通さない。
export function checkPanels(panels) {
  if (!panels || typeof panels !== 'object' || Array.isArray(panels)) return false
  const count = Object.keys(panels).length
  return count > 0 && count === Object.keys(pickPanels(panels)).length
}

// 項目ごとに、時刻の新しいほうを残す。同じ時刻なら now のほう。
export function newerPanels(now, panels) {
  const next = { ...now }
  for (const [key, item] of Object.entries(panels)) if (!next[key] || item[1] > next[key][1]) next[key] = item
  return next
}

// <body data-panels> の値。属性がない・読めないときは空。
export function savedPanels(text) {
  try {
    return pickPanels(JSON.parse(text))
  } catch {
    return {}
  }
}

// 送り直すまでの時間。サーバーの入れ替わりにはすぐ追いつき、失敗が続くあいだは間をあける。人が押したら、短い間に戻す。
const RETRY_MS = 3000
const RETRY_MAX_MS = 60_000

// 読む所は、今までどおり localStorage の項目の名前を見る。ここは、変えた時刻つきの控えを localStorage に Vault ごとに置く。
// vault は Vault の印（同じポートを前に使った、ほかの Vault の控えを使わないため）。
// send(body) は PUT /api/panels を送り、{ status } を返す（つながらなければ reject）。
// start() を呼ぶまでは送らない（鍵と Vault の確認が済むまで。右の枠では呼ばないので、右の枠からは書かない）。
export function createPanelMemory({ storage, saved, vault, send, now = Date.now, later = setTimeout, cancel = clearTimeout }) {
  const box = `panels:${vault}`
  const local = pickPanels(storage.get(box))
  // 0.1.22 までの版が localStorage に書いた値は、時刻を 0 として引き継ぐ（覚えが1つでもあれば、そちらが残る）。
  for (const key of PANEL_KEYS) if (!local[key] && typeof storage.get(key) === 'boolean') local[key] = [storage.get(key), 0]

  const write = (key, value) => (value === null ? storage.remove(key) : storage.set(key, value))
  const items = newerPanels(saved, local)
  for (const key of Object.keys(items)) write(key, items[key][0])
  if (Object.keys(items).length) storage.set(box, items)

  // まだ届いていない分。起動したときは、サーバーより新しい分（前の画面が届ける前に閉じた分と、引き継ぐ分）。
  let waiting = Object.fromEntries(Object.entries(items).filter(([key, item]) => item !== saved[key]))
  let started = false
  let timer = 0
  let wait = RETRY_MS

  async function flush() {
    if (!started || !Object.keys(waiting).length) return
    cancel(timer)
    const panels = waiting
    waiting = {}
    const status = await send({ panels }).then((result) => result.status, () => 500)
    // つながらない・サーバーの側の失敗なら、送り直す。断られた（400番台）なら、送り直しても同じなのでやめる。
    if (status < 500) return
    waiting = newerPanels(waiting, panels)
    cancel(timer)
    timer = later(flush, wait)
    wait = Math.min(wait * 2, RETRY_MAX_MS)
  }

  function set(key, value) {
    const known = pickPanels(storage.get(box)) // ほかの窓が変えているかもしれないので、読み直す
    // 時計が戻っても、今の操作がいちばん新しくなるようにする。
    const item = [value, Math.max(now(), (known[key]?.[1] ?? 0) + 1)]
    write(key, value)
    storage.set(box, { ...known, [key]: item })
    waiting[key] = item
    wait = RETRY_MS
    // 1回の操作で変わる項目（列を戻して、パネルを出すなど）は、まとめて送る。
    queueMicrotask(flush)
  }

  return {
    start() {
      started = true
      flush()
    },
    set,
    remove: (key) => set(key, null),
    flush,
  }
}
