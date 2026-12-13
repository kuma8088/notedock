// サーバーにつながっているかを、文字を打つ前から定期的に確かめる。DOMには触らない。
// check は 'up'（応答あり）、'down'（応答なし）、'skip'（今は確かめない）のどれかを返す。
export function createConnectionWatch({
  check,
  onChange,
  intervalMs = 5000,
  goneAfterMs = 30000,
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let state = 'online'
  let downCount = 0
  let lastUpAt = now()
  let timer = null
  let running = false
  let busy = false

  const change = (next) => {
    if (next === state) return
    state = next
    onChange(next)
  }

  async function run() {
    if (busy) return
    busy = true
    let answer
    try {
      answer = await check()
    } catch {
      answer = 'down'
    } finally {
      busy = false
    }
    if (!running || answer === 'skip') return
    if (answer === 'up') {
      downCount = 0
      lastUpAt = now()
      change('online')
      return
    }
    downCount += 1
    if (downCount < 2) return
    change(now() - lastUpAt >= goneAfterMs ? 'gone' : state === 'gone' ? 'gone' : 'offline')
  }

  function schedule() {
    clearTimer(timer)
    if (!running) return
    timer = setTimer(async () => {
      try {
        await run()
      } catch {
        // 画面側の失敗で見張りを止めない。
      }
      schedule()
    }, intervalMs)
  }

  return {
    start() {
      if (running) return
      running = true
      downCount = 0
      lastUpAt = now()
      schedule()
    },
    stop() {
      running = false
      clearTimer(timer)
      timer = null
    },
    poke() {
      if (running) run().catch(() => {})
    },
    state: () => state,
  }
}

// サーバーのバージョンが、画面を読み込んだときと変わったら（新しいバージョンに入れ替わったら）、読み込み直す。
// 先に save で書きかけを保存しきる。save は 'saved'（保存しきった）・'conflict'（ほかの変更とぶつかった）・
// 'failed'（まだ保存できない）のどれかを返す。saved のときだけ読み込み直す。
// conflict のときは、今の画面のまま notify でお知らせを1回だけ出す。conflict・failed のあとも、次の確かめでやり直す
// （ぶつかりを選び終えて保存できたら、読み込み直す）。
// loaded が null（読み込んだときのサーバーに見出しがなかった）でも、今のサーバーにバージョンがあれば、変わったとみなす。
export function createVersionWatch({ loaded, save, reload, notify }) {
  let busy = false
  let done = false
  let told = false
  return {
    async seen(version) {
      if (done || !version || version === loaded) return 'same'
      if (busy) return 'busy'
      busy = true
      try {
        let result
        try {
          result = await save()
        } catch {
          result = 'failed'
        }
        if (result === 'saved') {
          done = true
          reload()
          return 'reloaded'
        }
        if (result === 'conflict') {
          if (!told) {
            told = true
            try {
              notify()
            } catch {
              // お知らせを出せなくても、画面はそのまま。
            }
          }
          return 'conflict'
        }
        return 'failed'
      } finally {
        busy = false
      }
    },
  }
}

// 新しい版の段階（サーバーの update.mjs の status）ごとに出すボタン（0.1.19）。画面の上の知らせと設定の「新しい版」の欄で同じものを使う。
// 文は、段階ごとに main.mjs の UPDATE_TEXT で引く。ここにない段階（settling）では何も出さない。
const UPDATE_ACTIONS = {
  available: ['update', 'later'],
  downloading: [],
  ready: ['restart', 'later'],
  manual: ['close'],
  notArrived: ['restart', 'later'],
  failed: ['retry', 'later'],
}

export function updateView(update) {
  if (!update || !Object.hasOwn(UPDATE_ACTIONS, update.stage)) return null
  return { stage: update.stage, version: update.version, percent: update.percent, actions: UPDATE_ACTIONS[update.stage] }
}

// 設定の「新しい版」の欄に出すもの。state は GET /api/update-check の答え。note は i18n/hotkey-settings.mjs の hotkey-settings.update.* の名前か null。
export function updateSettings({ result, update }) {
  const note = result === 'failed' ? 'checkFailed' : update ? null : result === 'ok' ? 'none' : 'notChecked'
  return { view: updateView(update), note }
}

// 画面の上の知らせ。「あとで」と「閉じる」は、版と段階の組でこのタブに覚える。段階が進めば、また出る。
// 押したあとの10秒は、どこから続けられるかを出す（段階は 'later'）。
// 自動の確認を切っているときは出さない。開き直しても入らなかったとき（notArrived）だけは、再起動の確認の画面で約束しているので出す。
const UPDATE_LATER_KEY = 'notedock-update-later'
const UPDATE_LATER_MS = 10_000

export function createUpdateNotice({ store, show, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let put = []
  try {
    const saved = JSON.parse(store?.getItem(UPDATE_LATER_KEY) ?? '[]')
    if (Array.isArray(saved)) put = saved
  } catch {
    // 読めなければ、何も押していないことにする。
  }
  let view = null
  let timer = null
  const mark = (of) => `${of.version} ${of.stage}`
  return {
    seen({ check, update }) {
      view = updateView(update)
      const wanted = view && (check || view.stage === 'notArrived') && !put.includes(mark(view)) ? view : null
      if (!wanted && timer !== null) return
      clearTimer(timer)
      timer = null
      show(wanted)
    },
    later() {
      if (view) put = [...put.filter((one) => one !== mark(view)), mark(view)]
      try {
        store?.setItem(UPDATE_LATER_KEY, JSON.stringify(put))
      } catch {
        // 覚えられなくても、この画面のあいだは出さない。
      }
      clearTimer(timer)
      timer = setTimer(() => {
        timer = null
        show(null)
      }, UPDATE_LATER_MS)
      show({ stage: 'later', actions: [] })
    },
  }
}
