// 右のサイドバーの「時間割」の欄（0.1.7、BL-043）を描き、時計を進め、予定が始まったら知らせる。計算は timeline.mjs、ここは描くだけ。
// 時刻（now）と時計の予約（schedule・cancel）は差し替えられる（試験のため）。
import { t } from './i18n/index.mjs'
import { DAY_MINUTES, carriesOver, clockOf, entryTagColor, formatMinute, formatSpan, parseTimeline, previousDay, startedBetween, startedText, timelineLanes, timelineNow, untitledEntry } from './timeline.mjs'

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

// box：欄の要素。load(day)：その日のノートを読む。{ state: 'ok', path, text, heading } か { state: 'missing' | 'disabled' | 'error' }。heading は予定の見出し（なければ Today）。
// notify(text)：予定が始まったときの知らせ。notifying()：知らせを出すか（欄を出す設定のときだけ）。
// observeSize(element, fn)：要素の高さが変わったら fn を呼ぶ（ふだんは ResizeObserver。試験で差し替える）。
// chooseRoot()：日付のノートの置き場が決まっていないときに出す「置き場を選ぶ」のボタンで呼ぶ（A-004 log-038）。渡さなければボタンを出さない。
const observeWithResizeObserver = (element, fn) => {
  const Observer = element.ownerDocument?.defaultView?.ResizeObserver
  if (Observer) new Observer(() => fn()).observe(element)
}
// 「2026-12-05」を「12/5」に。
const monthDay = (day) => day.slice(5).split('-').map(Number).join('/')

// 前の日の帯の24時より下へずらした今日の予定。shift は帯の時刻の文字をずらす前の時刻で書くため。
const shifted = (entry) => ({ ...entry, start: entry.start + DAY_MINUTES, end: entry.end + DAY_MINUTES, shift: DAY_MINUTES })

export function createTimelineSide({ box, load, notify, notifying = () => true, chooseRoot = null, now = () => new Date(), schedule = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id), observeSize = observeWithResizeObserver, hourPx = HOUR_PX }) {
  const doc = box.ownerDocument
  // 今日のノート（day の日付）の置き場・読めたか・予定。
  let day = null
  let path = null
  let state = 'loading'
  let entries = []
  let heading
  // タグの色の表（tag-colors.mjs の tagColorTable）。読めていなければ null（帯は全部今の色）。setColors で入れる（0.1.8 BL-047）。
  let colors = null
  // 前の日のノート { day, path, entries }。0時を過ぎて続く予定があるあいだだけ持ち、時計の回で終わったと分かったら外す（戻さない）。
  let prev = null
  // いちばん新しい読み直しの promise。
  let latest = Promise.resolve()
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
  const title = el(doc, 'span', 'tl-title', t('timeline-side.title'))
  // 前の日のノートから続けて出しているときの印。
  const prevMark = el(doc, 'span', 'tl-prev')
  prevMark.hidden = true
  const clock = el(doc, 'span', 'tl-clock')
  head.append(title, prevMark, clock)
  const summary = el(doc, 'div', 'tl-summary')
  summary.setAttribute('aria-live', 'off')
  const scroller = el(doc, 'div', 'tl-scroll')
  const dayBox = el(doc, 'div', 'tl-day')
  scroller.append(dayBox)
  const note = el(doc, 'p', 'tl-note')
  const pick = el(doc, 'button', 'tl-choose', t('timeline-side.chooseRoot'))
  pick.type = 'button'
  pick.hidden = true
  if (chooseRoot) pick.addEventListener('click', () => chooseRoot())
  box.replaceChildren(head, summary, note, pick, scroller)
  for (const type of ['wheel', 'touchmove', 'keydown', 'pointerdown']) scroller.addEventListener(type, () => { intentAt = now().getTime() }, { passive: true })
  scroller.addEventListener('scroll', () => {
    const t = now().getTime()
    if (t - intentAt <= INTENT_MS) manualAt = t
  }, { passive: true })
  // ほかの欄を出す・閉じる、窓の大きさを変える、下の欄があとから描かれる：欄の高さが変わったら、線が見えているかを確かめ直す。
  observeSize(scroller, () => follow())

  // 今の予定の見分け方。行の番号は使わない（上に行を足すたびに変わり、帯が今の時刻へ戻ってしまうため）。
  const keyOf = (list) => list.map(({ entry }) => `${entry.start}-${entry.end}-${entry.title}`).join('\n')

  // 左の枠で打っている文字（notePath のノートの）で描き直す。出していないノートなら何もしない。
  function setText(text, notePath = path) {
    const list = parseTimeline(text, heading).entries
    if (prev && notePath === prev.path) prev.entries = list
    else if (notePath && notePath === path) {
      entries = list
      state = 'ok'
    } else return
    draw()
  }

  // 出す予定（list）と、時計の分に足す分（offset）と、前の日の帯に続けているか（bridging）。
  // 前の日のノートに0時を過ぎて続く予定があるあいだは、前の日の予定のあとに、今日の予定を24時より下へずらして続ける（1本の帯。本人「a」）。
  // 前の日の0時から数えるので offset は1440。続いていなければ今日の予定だけ（offset は0）。
  // 日付が変わってまだ今日のノートを読んでいないときは、offset は null（読み直す）。
  function viewAt(today, minute) {
    const bridging = Boolean(prev) && day === today && carriesOver(prev.entries, minute)
    const list = bridging ? [...prev.entries, ...entries.map(shifted)] : entries
    return { list, offset: day !== today ? null : bridging ? DAY_MINUTES : 0, bridging }
  }

  // 前の日の予定が終わったら、前の日のノートを外す（戻さない）。外すのは時計の回だけにする。
  // 打っている途中の文字（「23:00 - 1:0」は終わりのない予定と読む）や、その文字を読んだ読み直しで外すと、
  // 終わりの時刻を延ばしている間に帯が今日だけになって戻らないため。
  function settle(today, minute) {
    if (prev && day === today && !carriesOver(prev.entries, minute)) prev = null
  }

  const read = async (date) => {
    try {
      return await load(date)
    } catch {
      return { state: 'error' }
    }
  }

  // 読み直す。日付が変わったときと、前の日のノートの予定が続いているあいだは、前の日のノートも読む。
  // 今日のノートだけにしたあとは、前の日のノートは読まない。
  // あとから始めた読み直しに追い越されたときは、そのいちばん新しい読み直しの promise を返す（待つ側が読み終わりを待てるように）。
  function refresh() {
    latest = reload()
    return latest
  }

  async function reload() {
    const mine = ++asked
    const { day: today, minute } = clockOf(now())
    const sameDay = day === today
    const yesterday = previousDay(today)
    let before = null
    if (!sameDay || prev) {
      before = await read(yesterday)
      if (mine !== asked) return latest
    }
    const result = await read(today)
    if (mine !== asked) return latest
    if (before) {
      const list = before.state === 'ok' ? parseTimeline(before.text, before.heading).entries : null
      // 前の日の帯を続けている途中なら、続いていない文字を読んでも外さない（外すのは時計の回。settle）。
      if (list && (carriesOver(list, minute) || prev?.day === yesterday)) prev = { day: yesterday, path: before.path, entries: list }
      else if (!(before.state === 'error' && prev?.day === yesterday)) {
        // 前の日の帯を続けている途中で読めなかったときだけ、持っている前の日の予定のまま。
        prev = null
      }
    }
    if (!sameDay) wantScroll = true
    day = today
    path = result?.state === 'ok' ? result.path : null
    state = result?.state ?? 'error'
    if (state === 'ok') {
      heading = result.heading
      entries = parseTimeline(result.text, heading).entries
    }
    // 同じ日のうちに一時的に読めなかったときは、持っている予定のまま。日付が変わったのに読めなければ、前の日の予定を今日の位置に残さない。
    else if (state !== 'error' || !sameDay) entries = []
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
    if (info.current.length === 0) rows.push(rowOf(t('timeline-side.now'), t('timeline-side.nothingNow')))
    for (const { entry, left } of info.current) rows.push(rowOf(t('timeline-side.now'), entry.title || untitledEntry(), t('timeline-side.left', { span: formatSpan(left) })))
    if (info.next.length) rows.push(rowOf(t('timeline-side.next'), `${formatMinute(info.next[0].start)} ${info.next.map((e) => e.title).join(t('timeline.separator'))}`, t('timeline-side.until', { span: formatSpan(info.until) })))
    else rows.push(rowOf(t('timeline-side.next'), t('timeline-side.nothingNext')))
    summary.replaceChildren(...rows)
  }

  function draw() {
    if (box.hidden) return
    const { day: today, minute } = clockOf(now())
    const { list, offset, bridging } = viewAt(today, minute)
    clock.textContent = formatMinute(Math.floor(minute))
    prevMark.hidden = !bridging
    prevMark.textContent = bridging ? t('timeline-side.prev', { date: monthDay(prev.day) }) : ''
    prevMark.title = bridging ? t('timeline-side.prevHint', { prev: monthDay(prev.day), day: monthDay(day) }) : ''
    const message = state === 'disabled' ? t('timeline-side.disabled')
      : state === 'missing' ? t('timeline-side.missing')
      : state === 'error' && entries.length === 0 ? t('timeline-side.error')
      : state === 'ok' && entries.length === 0 ? t('timeline-side.noTimes')
      : ''
    note.textContent = message
    note.hidden = !message
    pick.hidden = !(state === 'disabled' && chooseRoot)
    summary.hidden = list.length === 0
    scroller.hidden = list.length === 0
    const shownMinute = offset === null ? null : minute + offset
    const info = timelineNow(list, shownMinute ?? -1)
    if (list.length) drawSummary(info)
    const lanes = timelineLanes(list)
    const last = Math.max(DAY_MINUTES, ...list.map((e) => e.end))
    const hours = Math.ceil(last / 60)
    const px = (m) => (m / 60) * hourPx
    dayBox.style.height = `${px(hours * 60)}px`
    const parts = []
    for (let h = 0; h <= hours; h++) {
      const line = el(doc, 'div', h === 24 ? 'tl-hour tl-midnight' : 'tl-hour')
      line.style.top = `${px(h * 60)}px`
      line.append(el(doc, 'span', 'tl-hour-label', h > 0 && h % 24 === 0 ? '24:00' : formatMinute(h * 60)))
      // 前の日の帯に続けているときは、24時の線から下が今日のノートだと、線のすぐ下の左の時刻の列に今日の日付で書く
      // （帯の側に書くと、0時をまたぐ前の日の帯の文字や今日の 0:00 の予定の頭に重なるため）。今日のノートがなければ書かない。
      if (h === 24 && bridging && state !== 'missing') {
        const mark = el(doc, 'span', 'tl-day-start', monthDay(day))
        mark.title = t('timeline-side.dayStart', { date: monthDay(day) })
        line.append(mark)
      }
      parts.push(line)
    }
    const currentSet = new Set(info.current.map(({ entry }) => entry))
    list.forEach((entry, i) => {
      const block = el(doc, 'div', 'tl-entry')
      if (entry.done) block.classList.add('tl-done')
      if (currentSet.has(entry)) block.classList.add('tl-current')
      const color = entryTagColor(entry, colors)
      if (color) block.classList.add(`tl-tag-${color}`)
      const { lane, lanes: count } = lanes[i]
      block.style.top = `${px(entry.start)}px`
      block.style.height = `${Math.max(px(entry.end - entry.start) - 2, 10)}px`
      block.style.setProperty('--lane', String(lane))
      block.style.setProperty('--lanes', String(count))
      const times = { start: formatMinute(entry.start), end: formatMinute(entry.end) }
      const span = entry.open ? t('timeline-side.openSpan', times) : entry.end - (entry.shift ?? 0) > DAY_MINUTES ? t('timeline-side.spanNextDay', times) : t('timeline-side.span', times)
      const top = el(doc, 'div', 'tl-entry-head')
      top.append(el(doc, 'span', 'tl-entry-time', span), el(doc, 'span', 'tl-entry-title', entry.title || untitledEntry()))
      block.append(top)
      if (entry.items.length) {
        const list = el(doc, 'ul', 'tl-items')
        for (const item of entry.items) list.append(el(doc, 'li', item.done ? 'tl-item tl-done' : 'tl-item', item.title))
        block.append(list)
      }
      block.title = [`${span} ${entry.title}`, ...entry.items.map((item) => t('timeline-side.item', { title: item.title }))].join('\n')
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
  // 日付が変わった回は、新しい日のノートを読み終えてから知らせる（0:00 に始まる予定を落とさないため）。読み直しがあとの読み直しに
  // 追い越されたときは、いちばん新しい読み直しを待ってから知らせる。
  // 前の日の帯に今日の予定を続けているあいだは、両方の予定から知らせる。前の日の予定が終わった回は読み直さずに今日だけの帯にする。
  // 前の回から今の回までの間に始まった予定だけを知らせるので、切り替えの前後で二重にも抜けにもならない。
  function tick() {
    const date = now()
    const { day: today, minute } = clockOf(date)
    const ms = date.getTime()
    // 前に時計を見た時刻を、今日の0時からの分で（日付が変わった直後は負になる）。
    const from = lastMs === null ? null : minute - (ms - lastMs) / 60000
    lastMs = ms
    const announce = () => {
      const { list, offset } = viewAt(today, minute)
      if (from === null || state !== 'ok' || offset === null || !notifying()) return
      const started = startedBetween(list, from + offset, minute + offset)
      if (started.length) notify(startedText(started))
    }
    if (day !== today) {
      if (!box.hidden || notifying()) return refresh().then(announce)
      return
    }
    settle(today, minute)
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

  // タグの色が変わったとき：ノートを読み直さずに、帯の色だけ描き直す。欄を隠していても表は持っておく（出したときの描き直しで使う）。
  function setColors(table) {
    colors = table ?? null
    draw()
  }

  // 欄を出したとき：今の時刻の所まで送る（手でスクロールしたあとでも）。
  function shown() {
    wantScroll = true
    manualAt = -Infinity
    draw()
  }

  // shows(notePath)：そのノートを帯に出しているか（左の枠で打っている文字を渡すかを決めるため）。
  const shows = (notePath) => Boolean(notePath) && (notePath === path || notePath === prev?.path)

  return { refresh, setText, setColors, start, stop, shown, tick, path: () => path, shows, element: box, scroller }
}
