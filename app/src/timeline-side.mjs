// 右のサイドバーの「時間割」の欄（0.1.7、BL-043）を描き、時計を進め、予定が始まったら知らせる。計算は timeline.mjs、ここは描くだけ。
// 時刻（now）と時計の予約（schedule・cancel）は差し替えられる（試験のため）。
import { DAY_MINUTES, clockOf, formatMinute, formatSpan, parseTimeline, startedBetween, startedText, timelineLanes, timelineNow } from './timeline.mjs'

// 1時間の高さ（px）。30分の予定で1行（12px の文字）が読める高さ。
export const HOUR_PX = 48
// 時計を見る間（ミリ秒）。分が変わってすぐに表示と知らせが追いつくよう、30秒ごと。
export const TICK_MS = 30_000

const el = (doc, tag, className, text) => {
  const node = doc.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

// box：欄の要素。load(day)：その日のノートを読む。{ state: 'ok', path, text } か { state: 'missing' | 'disabled' | 'error' }。
// notify(text)：予定が始まったときの知らせ。notifying()：知らせを出すか（欄を出す設定のときだけ）。
export function createTimelineSide({ box, load, notify, notifying = () => true, now = () => new Date(), schedule = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id), hourPx = HOUR_PX }) {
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

  // 今の予定の見分け方。行の番号は使わない（上に行を足すたびに変わり、帯が今の時刻へ戻ってしまうため）。
  const keyOf = (list) => list.map(({ entry }) => `${entry.start}-${entry.end}-${entry.title}`).join('\n')

  function setText(text) {
    entries = parseTimeline(text).entries
    state = 'ok'
    draw()
  }

  // 読み直す。日付が変わっていれば、新しい日のノートを読む。
  async function refresh() {
    const mine = ++asked
    const today = clockOf(now()).day
    let result
    try {
      result = await load(today)
    } catch {
      result = { state: 'error' }
    }
    if (mine !== asked) return
    if (today !== day) wantScroll = true
    day = today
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
    const shownMinute = today === day ? minute : null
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
    if (wantScroll && shownMinute !== null && scroller.clientHeight > 0) {
      wantScroll = false
      scroller.scrollTop = Math.max(0, px(shownMinute) - scroller.clientHeight / 3)
    }
  }

  // 時計：分が進んだら描き直し、その間に始まった予定を知らせる。日付が変わったら読み直す。
  function tick() {
    const date = now()
    const { day: today, minute } = clockOf(date)
    const ms = date.getTime()
    if (lastMs !== null && state === 'ok' && today === day && notifying()) {
      const from = minute - (ms - lastMs) / 60000
      const started = startedBetween(entries, from, minute)
      if (started.length) notify(startedText(started))
    }
    lastMs = ms
    if (today !== day) {
      if (!box.hidden || notifying()) refresh()
    } else {
      draw()
    }
  }

  function start() {
    if (timer) return
    const loop = () => {
      tick()
      timer = schedule(loop, TICK_MS)
    }
    lastMs = now().getTime()
    timer = schedule(loop, TICK_MS)
  }

  function stop() {
    if (timer) cancel(timer)
    timer = 0
  }

  // 欄を出したとき：今の時刻の所まで送る。
  function shown() {
    wantScroll = true
    draw()
  }

  return { refresh, setText, start, stop, shown, tick, path: () => path, element: box, scroller }
}
