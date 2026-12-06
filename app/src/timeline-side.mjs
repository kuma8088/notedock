// 右のサイドバーの「時間割」の欄（0.1.7、BL-043）を描き、時計を進め、予定が始まったら知らせる。計算は timeline.mjs、ここは描くだけ。
// 時刻（now）と時計の予約（schedule・cancel）は差し替えられる（試験のため）。
import { DAY_MINUTES, carriesOver, clockOf, formatMinute, formatSpan, parseTimeline, previousDay, startedBetween, startedText, timelineLanes, timelineNow } from './timeline.mjs'

// 1時間の高さ（px）。30分の予定で1行（12px の文字）が読める高さ。
export const HOUR_PX = 48
// 時計を見る間（ミリ秒）。分が変わってすぐに表示と知らせが追いつくよう、30秒ごと。
export const TICK_MS = 30_000
// 本人が手でスクロールしたあと、今の時刻の所へ送り直さない長さ（ミリ秒）。午後の予定などを見ている間に戻されないように。
export const FOLLOW_PAUSE_MS = 5 * 60_000
// スクロールの前の操作（ホイール、指、キー、スクロールバーを押す）から、この間に起きたスクロールを手でしたものとみなす（ミリ秒）。
// 自分で scrollTop を変えたときや、欄の高さが変わって位置が詰まったときのスクロールは、手でしたものにしない。
const INTENT_MS = 1000

const el = (doc, tag, className, text) => {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

// box：欄の要素。load(day)：その日のノートを読む。{ state: 'ok', path, text } か { state: 'missing' | 'disabled' | 'error' }。
// notify(text)：予定が始まったときの知らせ。notifying()：知らせを出すか（欄を出す設定のときだけ）。
// observeSize(element, fn)：要素の高さが変わったら fn を呼ぶ（ふだんは ResizeObserver。試験で差し替える）。
const observeWithResizeObserver = (element, fn) => {
  const Observer = element.ownerDocument?.defaultView?.ResizeObserver
  if (Observer) new Observer(() => fn()).observe(element)
}
export function createTimelineSide({ box, load, notify, notifying = () => true, now = () => new Date(), schedule = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id), observeSize = observeWithResizeObserver, hourPx = HOUR_PX }) {
  const doc = box.ownerDocument
  let day = null
  let path = null
  let state = 'loading'
  let entries = []
  let lastMs = null
  let currentKey = ''
  let timer = 0
  let asked = 0
  let wantScroll = true
  // 今の時刻の線の位置（px。今日のノートでなければ null）。描くたびに決め直す。
  let lineY = null
  // 手でスクロールした時刻と、その前の操作の時刻（now() のミリ秒）。
  let manualAt = -Infinity
  let intentAt = -Infinity
  // 描くたびに作り直さず、スクロールの位置を保つ。
  const head = el(doc, 'div', 'tl-head')
  const title = el(doc, 'span', 'tl-title', '時間割')
  const clock = el(doc, 'span', 'tl-clock')
  head.append(title, clock)
  const summary = el(doc, 'div', 'tl-summary')
  summary.setAttribute('aria-live', 'off')
  const scroller = el(doc, 'div', 'tl-scroll')
  const dayBox = el(doc, 'div', 'tl-day')
  scroller.append(dayBox)
  const note = el(doc, 'p', 'tl-note')
  box.replaceChildren(head, summary, note, scroller)
  for (const type of ['wheel', 'touchmove', 'keydown', 'pointerdown']) scroller.addEventListener(type, () => { intentAt = now().getTime() }, { passive: true })
  scroller.addEventListener('scroll', () => {
    const t = now().getTime()
    if (t - intentAt <= INTENT_MS) manualAt = t
  }, { passive: true })
  // ほかの欄を出す・閉じる、窓の大きさを変える、下の欄があとから描かれる：欄の高さが変わったら、線が見えているかを確かめ直す。
  observeSize(scroller, () => follow())

  // 今の予定の見分け方。行の番号は使わない（上に行を足すたびに変わり、帯が今の時刻へ戻ってしまうため）。
  const keyOf = (list) => list.map(({ entry }) => `${entry.start}-${entry.end}-${entry.title}`).join('\n')

  function setText(text) {
    entries = parseTimeline(text).entries
    state = 'ok'
    draw()
  }

  // 出しているノートの日付（day）と時計の日付から、時計の分に足す分。今日のノートなら0。
  // 前の日のノートに0時を過ぎて続く予定がまだあるあいだは、前の日の0時から数えるので1440（帯の24時より下を進む）。
  // どちらでもない（日付が変わって、前の日の予定も終わった）ときは null（読み直して今日のノートに切り替える）。
  function offsetAt(today, minute) {
    if (day === today) return 0
    if (day === previousDay(today) && carriesOver(entries, minute)) return DAY_MINUTES
    return null
  }

  const read = async (date) => {
    try {
      return await load(date)
    } catch {
      return { state: 'error' }
    }
  }

  // 読み直す。今日のノートに切り替えるまでは、先に前の日のノートを読み、0時を過ぎて続く予定がまだあれば前の日のノートを出す。
  // 今日のノートに切り替えたあとは、前の日のノートは読まない。
  async function refresh() {
    const mine = ++asked
    const { day: today, minute } = clockOf(now())
    let shownDay = today
    let result = null
    if (day !== today) {
      const yesterday = previousDay(today)
      const before = await read(yesterday)
      if (mine !== asked) return
      if (before?.state === 'ok' && carriesOver(parseTimeline(before.text).entries, minute)) {
        result = before
        shownDay = yesterday
      } else if (before?.state === 'error' && day === yesterday && carriesOver(entries, minute)) {
        // 前の日のノートを出している途中で読めなかったときは、今日に切り替えず、持っている予定のまま描く。
        draw()
        return
      }
    }
    if (!result) {
      result = await read(today)
      if (mine !== asked) return
    }
    if (shownDay !== day) wantScroll = true
    day = shownDay
    path = result?.state === 'ok' ? result.path : null
    state = result?.state ?? 'error'
    if (state === 'ok') entries = parseTimeline(result.text).entries
    else if (state !== 'error') entries = []
    draw()
  }

  function rowOf(label, text, left) {
    const row = el(doc, 'div', 'tl-row')
    row.append(el(doc, 'span', 'tl-label', label), el(doc, 'span', 'tl-text', text))
    if (left) row.append(el(doc, 'span', 'tl-left', left))
    return row
  }

  function drawSummary(info) {
    const rows = []
    if (info.current.length === 0) rows.push(rowOf('今', '予定なし'))
    for (const { entry, left } of info.current) rows.push(rowOf('今', entry.title || '（名前のない予定）', `あと${formatSpan(left)}`))
    if (info.next.length) rows.push(rowOf('次', `${formatMinute(info.next[0].start)} ${info.next.map((e) => e.title).join('、')}`, `${formatSpan(info.until)}後`))
    else rows.push(rowOf('次', '今日の予定はもうありません'))
    summary.replaceChildren(...rows)
  }

  function draw() {
    if (box.hidden) return
    const { day: today, minute } = clockOf(now())
    const offset = offsetAt(today, minute)
    clock.textContent = formatMinute(Math.floor(minute))
    const message = state === 'disabled' ? '日付のノートの置き場が決まっていません'
      : state === 'missing' ? '今日のデイリーノートはまだありません'
      : state === 'error' && entries.length === 0 ? '今日のデイリーノートを読めませんでした'
      : state === 'ok' && entries.length === 0 ? '今日のデイリーノートに、時刻で始まる行がありません（例：- [ ] 9:00 - 10:00 打ち合わせ）'
      : ''
    note.textContent = message
    note.hidden = !message
    summary.hidden = entries.length === 0
    scroller.hidden = entries.length === 0
    const shownMinute = offset === null ? null : minute + offset
    const info = timelineNow(entries, shownMinute ?? -1)
    if (entries.length) drawSummary(info)
    const lanes = timelineLanes(entries)
    const last = Math.max(DAY_MINUTES, ...entries.map((e) => e.end))
    const hours = Math.ceil(last / 60)
    const px = (m) => (m / 60) * hourPx
    dayBox.style.height = `${px(hours * 60)}px`
    const parts = []
    for (let h = 0; h <= hours; h++) {
      const line = el(doc, 'div', h === 24 ? 'tl-hour tl-midnight' : 'tl-hour')
      line.style.top = `${px(h * 60)}px`
      line.append(el(doc, 'span', 'tl-hour-label', h === 24 ? '24:00' : formatMinute(h * 60)))
      parts.push(line)
    }
    const currentSet = new Set(info.current.map(({ entry }) => entry))
    entries.forEach((entry, i) => {
      const block = el(doc, 'div', 'tl-entry')
      if (entry.done) block.classList.add('tl-done')
      if (currentSet.has(entry)) block.classList.add('tl-current')
      const { lane, lanes: count } = lanes[i]
      block.style.top = `${px(entry.start)}px`
      block.style.height = `${Math.max(px(entry.end - entry.start) - 2, 10)}px`
      block.style.setProperty('--lane', String(lane))
      block.style.setProperty('--lanes', String(count))
      const span = entry.open ? `${formatMinute(entry.start)}〜` : `${formatMinute(entry.start)}–${entry.end > DAY_MINUTES ? '翌' : ''}${formatMinute(entry.end)}`
      const top = el(doc, 'div', 'tl-entry-head')
      top.append(el(doc, 'span', 'tl-entry-time', span), el(doc, 'span', 'tl-entry-title', entry.title || '（名前のない予定）'))
      block.append(top)
      if (entry.items.length) {
        const list = el(doc, 'ul', 'tl-items')
        for (const item of entry.items) list.append(el(doc, 'li', item.done ? 'tl-item tl-done' : 'tl-item', item.title))
        block.append(list)
      }
      block.title = [`${span} ${entry.title}`, ...entry.items.map((item) => `・${item.title}`)].join('\n')
      parts.push(block)
    })
    lineY = shownMinute === null ? null : px(shownMinute)
    if (shownMinute !== null) {
      const line = el(doc, 'div', 'tl-now-line')
      line.style.top = `${px(shownMinute)}px`
      parts.push(line)
    }
    dayBox.replaceChildren(...parts)
    const key = keyOf(info.current)
    if (key !== currentKey) {
      currentKey = key
      wantScroll = true
    }
    follow()
  }

  // 今の時刻の線が欄の中に見えるように送る。送るのは、送ると決めたとき（欄を出した、日付や今の予定が変わった）と、
  // 線が欄の上下の端の近くまで来たとき。手でスクロールしたあと FOLLOW_PAUSE_MS の間は送らない。
  function follow() {
    const height = scroller.clientHeight
    if (box.hidden || lineY === null || !(height > 0)) return
    if (now().getTime() - manualAt < FOLLOW_PAUSE_MS) return
    const top = scroller.scrollTop
    const margin = Math.min(height / 6, hourPx / 2)
    if (wantScroll || lineY < top + margin || lineY > top + height - margin) {
      wantScroll = false
      scroller.scrollTop = Math.max(0, lineY - height / 3)
    }
  }

  // 時計：分が進んだら描き直し、その間に始まった予定を知らせる。日付が変わったら読み直す。
  // 日付が変わった回は、新しい日のノートを読み終えてから知らせる（0:00 に始まる予定を落とさないため）。
  // 前の日のノートに0時を過ぎて続く予定があるあいだは読み直さず、前の日のノートのまま進める。その予定が終わった回に読み直し、
  // 今日のノートに切り替えてから知らせる。前の日の予定の始まりは前の日のうちに知らせてあり、今日の予定はこの回に始まったものだけを知らせる。
  function tick() {
    const date = now()
    const { day: today, minute } = clockOf(date)
    const ms = date.getTime()
    // 前に時計を見た時刻を、今日の0時からの分で（日付が変わった直後は負になる）。
    const from = lastMs === null ? null : minute - (ms - lastMs) / 60000
    lastMs = ms
    const announce = () => {
      const offset = offsetAt(today, minute)
      if (from === null || state !== 'ok' || offset === null || !notifying()) return
      const started = startedBetween(entries, from + offset, minute + offset)
      if (started.length) notify(startedText(started))
    }
    if (offsetAt(today, minute) === null) {
      if (!box.hidden || notifying()) return refresh().then(announce)
      return
    }
    announce()
    draw()
  }

  function start() {
    if (timer) return
    // 読み直しの promise を返す（試験で、時計の回ごとに読み終わりまで待てるように）。
    const loop = () => {
      const done = tick()
      timer = schedule(loop, TICK_MS)
      return done
    }
    lastMs = now().getTime()
    timer = schedule(loop, TICK_MS)
  }

  function stop() {
    if (timer) cancel(timer)
    timer = 0
  }

  // 欄を出したとき：今の時刻の所まで送る（手でスクロールしたあとでも）。
  function shown() {
    wantScroll = true
    manualAt = -Infinity
    draw()
  }

  return { refresh, setText, start, stop, shown, tick, path: () => path, element: box, scroller }
}
