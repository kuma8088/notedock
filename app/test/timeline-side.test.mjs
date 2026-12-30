import assert from 'node:assert/strict'
import { test } from 'node:test'

import { tagColorTable } from '../src/tag-colors.mjs'
import { FOLLOW_PAUSE_MS, HOUR_PX, TICK_MS, createTimelineSide } from '../src/timeline-side.mjs'

// timeline-side.mjs が使う分だけの、小さな DOM のまね。スクロールの欄（tl-scroll）は、中身の高さで scrollTop を詰める。
class FakeElement {
  constructor(doc, tag) {
    this.ownerDocument = doc
    this.tagName = tag.toUpperCase()
    this.children = []
    this.className = ''
    this.hidden = false
    this.text = ''
    this.title = ''
    this.attributes = {}
    this.listeners = {}
    this.clientHeight = 0
    this.top = 0
    const props = {}
    this.style = { props, setProperty: (k, v) => (props[k] = v) }
  }
  get classList() {
    return { add: (name) => (this.className = `${this.className} ${name}`.trim()) }
  }
  set textContent(value) {
    this.text = String(value)
    this.children = []
  }
  get textContent() {
    return this.text + this.children.map((c) => c.textContent).join('')
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value)
  }
  append(...nodes) {
    this.children.push(...nodes)
  }
  replaceChildren(...nodes) {
    this.text = ''
    this.children = [...nodes]
  }
  addEventListener(type, fn) {
    ;(this.listeners[type] ??= []).push(fn)
  }
  fire(type) {
    for (const fn of this.listeners[type] ?? []) fn({})
  }
  get scrollHeight() {
    return Math.max(this.clientHeight, ...this.children.map((c) => parseFloat(c.style.height) || 0))
  }
  get scrollTop() {
    return this.top
  }
  set scrollTop(value) {
    const next = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight))
    if (next === this.top) return
    this.top = next
    this.fire('scroll')
  }
  *walk() {
    for (const child of this.children) {
      yield child
      yield* child.walk()
    }
  }
}

function fakeDoc() {
  const doc = { createElement: (tag) => new FakeElement(doc, tag) }
  return doc
}

// 時計を差し替え、30秒ごとの時計を手で進める。load は日付ごとのノートの文字を返す。
function make({ notes, start, height = 147, notifying = () => true }) {
  // 読んだ日付の記録と、読めないことにする日付（0.1.7 の0時を過ぎたときの試験）。
  const loads = []
  const failing = new Set()
  // hold.on のあいだは読み込みを止めておき、release() で古い順に返す（読み込みが重なる試験）。
  const hold = { on: false, pending: [] }
  const release = async () => {
    for (let n = 0; n < 20; n++) {
      await new Promise((r) => setTimeout(r, 1))
      if (hold.pending.length === 0) {
        await new Promise((r) => setTimeout(r, 1))
        if (hold.pending.length === 0) return
      }
      hold.pending.shift()?.()
    }
  }
  const doc = fakeDoc()
  const box = new FakeElement(doc, 'section')
  let clock = new Date(start).getTime()
  let timer = null
  let resized = () => {}
  const notes2 = { ...notes }
  const told = []
  const side = createTimelineSide({
    box,
    load: async (day) => {
      loads.push(day)
      if (hold.on) await new Promise((r) => hold.pending.push(r))
      if (failing.has(day)) throw new Error('読めない')
      return day in notes2 ? { state: 'ok', path: `Daily/${day}.md`, text: notes2[day] } : { state: 'missing' }
    },
    notify: (text) => told.push(text),
    notifying,
    now: () => new Date(clock),
    schedule: (fn) => (timer = fn),
    cancel: () => (timer = null),
    observeSize: (el, fn) => (resized = fn),
  })
  side.scroller.clientHeight = height
  const line = () => [...side.scroller.walk()].find((n) => n.className === 'tl-now-line')
  return {
    side,
    box,
    told,
    loads,
    failing,
    hold,
    release,
    notes: notes2,
    // 時計を ms 進める（時計の回ごとに tick を呼ぶ）。
    async advance(ms) {
      const end = clock + ms
      while (clock < end) {
        clock = Math.min(end, clock + TICK_MS)
        await timer?.()
      }
    },
    setClock: (iso) => (clock = new Date(iso).getTime()),
    resize(h) {
      side.scroller.clientHeight = h
      resized()
    },
    // 今の時刻の線が、欄の見えている所（scrollTop から clientHeight の間）にあるか。
    lineInside() {
      const node = line()
      if (!node) return false
      const y = parseFloat(node.style.top)
      const s = side.scroller
      return y >= s.scrollTop && y <= s.scrollTop + s.clientHeight
    },
    lineAt: () => parseFloat(line()?.style.top),
  }
}

const OWNER_DAY = '#### Today\n- [x] 4:30 - 5:30 Morning Routine\n- [ ] 7:00 - 10:30 Building business\n- [ ] 12:00 - 14:00 Building business\n- [ ] 19:00 就寝'

async function open(t) {
  await t.side.refresh()
  t.side.start()
}

test('長い予定の途中（7:00 - 10:30 の予定で 7:05 に開いて 9:30 まで進める）でも、今の時刻の線がいつも欄の中に見える', async () => {
  const t = make({ notes: { '2026-12-06': OWNER_DAY }, start: '2026-12-06T07:05:00' })
  await open(t)
  assert.ok(t.lineInside(), '開いた直後')
  for (let i = 0; i < (145 * 60_000) / TICK_MS; i++) {
    await t.advance(TICK_MS)
    assert.ok(t.lineInside(), `${i} 回目の時計（scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}）`)
  }
  assert.equal(t.lineAt(), (9.5 * HOUR_PX))
})

test('欄の高さが変わったら（下の欄が出た、窓を小さくした）、線が見えるように送り直す', async () => {
  const t = make({ notes: { '2026-12-06': OWNER_DAY }, start: '2026-12-06T09:30:00', height: 600 })
  await open(t)
  assert.ok(t.lineInside())
  t.resize(90)
  assert.ok(t.lineInside(), `低くなったあと（scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}）`)
  t.resize(400)
  assert.ok(t.lineInside(), '高くなったあと')
})

test('ほかの欄を出して開き直したあと（隠している間に高さが変わった）も、線が欄の中にある', async () => {
  const t = make({ notes: { '2026-12-06': OWNER_DAY }, start: '2026-12-06T08:00:00', height: 600 })
  await open(t)
  t.box.hidden = true
  t.resize(0)
  await t.advance(90 * 60_000)
  t.box.hidden = false
  t.resize(147)
  t.side.shown()
  assert.ok(t.lineInside(), `出し直したあと（scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}）`)
})

test('日付が変わったあとも、線が欄の中にある（新しい日のノートを読む）', async () => {
  const t = make({ notes: { '2026-12-06': OWNER_DAY, '2026-12-07': '#### Today\n- [ ] 0:30 - 2:00 夜の作業' }, start: '2026-12-06T23:40:00' })
  await open(t)
  assert.ok(t.lineInside())
  await t.advance(40 * 60_000)
  assert.equal(t.side.path(), 'Daily/2026-12-07.md')
  assert.ok(t.lineInside(), `0:20（scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}）`)
})

test('手でスクロールしたあとはしばらく送り直さない。過ぎたら、また線が見える所へ送る', async () => {
  const t = make({ notes: { '2026-12-06': OWNER_DAY }, start: '2026-12-06T08:00:00' })
  await open(t)
  // ホイールで昼の予定を見に行く
  t.side.scroller.fire('wheel')
  t.side.scroller.scrollTop = 12 * HOUR_PX
  assert.equal(t.lineInside(), false)
  await t.advance(FOLLOW_PAUSE_MS - TICK_MS)
  assert.equal(t.side.scroller.scrollTop, 12 * HOUR_PX, '止めている間は動かさない')
  t.resize(120)
  assert.equal(t.side.scroller.scrollTop, 12 * HOUR_PX, '止めている間は、高さが変わっても動かさない')
  await t.advance(2 * TICK_MS)
  assert.ok(t.lineInside(), '止める長さが過ぎたら送り直す')
})

test('欄の高さが変わって位置が詰まったときのスクロール（手の操作がない）は、手でしたものにしない', async () => {
  const t = make({ notes: { '2026-12-06': OWNER_DAY }, start: '2026-12-06T08:00:00' })
  await open(t)
  // 操作なしに位置が変わった（ブラウザーが詰めた）
  t.side.scroller.scrollTop = 0
  await t.advance(TICK_MS)
  assert.ok(t.lineInside(), `scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}`)
})

test('手でスクロールしたあとでも、欄を出し直したら今の時刻へ送る', async () => {
  const t = make({ notes: { '2026-12-06': OWNER_DAY }, start: '2026-12-06T08:00:00' })
  await open(t)
  t.side.scroller.fire('wheel')
  t.side.scroller.scrollTop = 12 * HOUR_PX
  t.side.shown()
  assert.ok(t.lineInside())
})

test('0:00 に始まる予定も知らせる。日付が変わった回に読み終えてから1回だけ（時計が先でも、読み直しが先でも）', async () => {
  const night = { '2026-12-06': OWNER_DAY, '2026-12-07': '#### Today\n- [ ] 0:00 - 1:00 夜の作業\n- [ ] 0:30 - 1:00 片づけ' }
  // 時計が先に日付の変わりを見る
  const a = make({ notes: night, start: '2026-12-06T23:59:40' })
  await open(a)
  await a.advance(TICK_MS)
  assert.deepEqual(a.told, ['0:00 夜の作業 の時間です'])
  await a.advance(4 * TICK_MS)
  assert.deepEqual(a.told, ['0:00 夜の作業 の時間です'], '2回は知らせない')
  // 60秒ごとの読み直しが先に日付の変わりを見る
  const b = make({ notes: night, start: '2026-12-06T23:59:40' })
  await open(b)
  b.setClock('2026-12-07T00:00:05')
  await b.side.refresh()
  b.setClock('2026-12-06T23:59:40')
  await b.advance(TICK_MS)
  assert.deepEqual(b.told, ['0:00 夜の作業 の時間です'])
  // 0:00 を過ぎてから開いたときは知らせない
  const c = make({ notes: night, start: '2026-12-07T00:00:10' })
  await open(c)
  await c.advance(2 * TICK_MS)
  assert.deepEqual(c.told, [])
})

// ---- 0時を過ぎたとき（0.1.7、A-004 log-018）。前の日のノートに0時を過ぎて続く予定があるうちは、前の日の帯の24時より下に今日のノートの予定を続けて、1本の帯にする（本人「a」） ----
const NIGHT = {
  '2026-12-05': '#### Today\n- [ ] 0:30 - 0:45 前の日の 0:30 の予定\n- [x] 4:30 - 5:30 Morning Routine\n- [ ] 9:00 - 12:00 Building business\n- [ ] 23:00 - 1:00 夜の作業\n\t- 台本の見直し',
  '2026-12-06': '#### Today\n- [ ] 0:30 - 1:00 今日の夜の予定\n- [ ] 1:00 - 1:30 片づけ\n- [ ] 4:30 - 5:30 Morning Routine\n- [ ] 7:00 - 10:30 Building business',
}
const nodes = (t, name) => [...t.box.walk()].filter((n) => n.className.split(' ').includes(name))
const summaryText = (t) => nodes(t, 'tl-summary')[0]?.textContent ?? ''
// 前の日のノートから続けて出しているか（見出しの横の印が出ているか）。
const bridged = (t) => nodes(t, 'tl-prev')[0]?.hidden === false
// 題名の帯の位置（px）と、帯の時刻の文字。
const block = (t, title) => nodes(t, 'tl-entry').find((n) => n.textContent.includes(title))
const blockTop = (t, title) => parseFloat(block(t, title)?.style.top)
const blockTime = (t, title) => nodes({ box: block(t, title) }, 'tl-entry-time')[0]?.textContent

test('22:50 に開いて 23:00、0:30、0:59、1:00、1:30 まで進める：0時から1:00 までは前の日と今日の予定を1本の帯で出し、1:00 に今日だけの帯へ切り替える', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-05T22:50:00' })
  await open(t)
  assert.equal(bridged(t), false, '22:50 は前の日（12/5）が今日')
  await t.advance(10 * 60_000)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です'])
  await t.advance(60 * 60_000)
  assert.ok(bridged(t), '0:00 を過ぎたら、前の日の帯に今日の予定を続ける')
  assert.match(nodes(t, 'tl-prev')[0].textContent, /12\/5/)
  assert.equal(nodes(t, 'tl-day-start')[0]?.textContent, '12/6', '24時の線の下の時刻の列に、ここから今日のノートだと今日の日付で出す')
  assert.equal(nodes(t, 'tl-day-start')[0]?.title, 'この線から下は 12/6 のノート')
  // 今日の予定は、前の日の帯の24時より下（0:30 なら 24:30 の位置）に置く。帯の時刻の文字は今日の時刻のまま
  assert.equal(blockTop(t, '今日の夜の予定'), 24.5 * HOUR_PX)
  assert.equal(blockTime(t, '今日の夜の予定'), '0:30–1:00')
  assert.equal(blockTime(t, '夜の作業'), '23:00–翌1:00')
  assert.equal(blockTop(t, '前の日の 0:30 の予定'), 0.5 * HOUR_PX, '前の日の予定は前の日の位置のまま')
  await t.advance(30 * 60_000)
  assert.equal(t.lineAt(), 24.5 * HOUR_PX)
  assert.ok(t.lineInside(), `0:30（scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}）`)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です', '0:30 今日の夜の予定 の時間です'], '0:30 に今日の予定を知らせる')
  const s = summaryText(t)
  assert.match(s, /夜の作業あと30分/)
  assert.match(s, /今日の夜の予定あと30分/)
  assert.match(s, /次1:00 片づけ30分後/)
  // 重なる予定（23:00–翌1:00 と 0:30–1:00）は、今ある列の並べ方で横に並べる
  assert.deepEqual([block(t, '夜の作業').style.props['--lanes'], block(t, '今日の夜の予定').style.props['--lanes']], ['2', '2'])
  assert.notEqual(block(t, '夜の作業').style.props['--lane'], block(t, '今日の夜の予定').style.props['--lane'])
  await t.advance(29 * 60_000)
  assert.ok(bridged(t), '0:59')
  assert.match(summaryText(t), /夜の作業あと1分/)
  // 1:00 の回に今日だけの帯へ切り替え、今日の 1:00 の予定を1回だけ知らせる。0:30 の予定はもう知らせない
  await t.advance(60_000)
  assert.equal(bridged(t), false, '1:00')
  assert.equal(nodes(t, 'tl-day-start').length, 0)
  assert.equal(t.lineAt(), 1 * HOUR_PX)
  assert.equal(blockTop(t, '今日の夜の予定'), 0.5 * HOUR_PX, '今日の予定を今日の位置に戻す')
  assert.equal(block(t, '夜の作業'), undefined, '前の日の予定は出さない')
  assert.ok(t.lineInside(), `1:00（scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}）`)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です', '0:30 今日の夜の予定 の時間です', '1:00 片づけ の時間です'])
  await t.advance(30 * 60_000)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です', '0:30 今日の夜の予定 の時間です', '1:00 片づけ の時間です'], '1:30 まで、2回は知らせない')
  assert.equal(bridged(t), false, '前の日の帯に戻らない')
})

test('今日のノートに 0:30 と 4:30 の予定がない日：0:30 の「次」は今日のノートのいちばん近い予定、1:00 の切り替えでは何も知らせない', async () => {
  const notes = { '2026-12-05': NIGHT['2026-12-05'], '2026-12-06': '#### Today\n- [ ] 7:00 - 10:30 Building business' }
  const t = make({ notes, start: '2026-12-05T22:50:00' })
  await open(t)
  await t.advance(100 * 60_000)
  assert.ok(bridged(t))
  assert.match(summaryText(t), /次7:00 Building business/)
  assert.doesNotMatch(summaryText(t), /もうありません/)
  await t.advance(60 * 60_000)
  assert.equal(bridged(t), false)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です'])
})

test('今日のノートがまだない日：0時を過ぎても前の日の帯を出し、今日のノートがないことを書く', async () => {
  const notes = { '2026-12-05': NIGHT['2026-12-05'] }
  const t = make({ notes, start: '2026-12-06T00:30:00' })
  await open(t)
  assert.ok(bridged(t))
  assert.equal(t.lineAt(), 24.5 * HOUR_PX)
  assert.match(nodes(t, 'tl-note')[0].textContent, /今日のデイリーノートはまだありません/)
  assert.match(summaryText(t), /次今日の予定はもうありません/)
  assert.equal(nodes(t, 'tl-day-start').length, 0, '24時の線から下に今日のノートはないので、今日の日付の印を出さない')
  // 今日のノートを作って読み直したら、印を出す
  t.notes['2026-12-06'] = NIGHT['2026-12-06']
  await t.side.refresh()
  assert.ok(bridged(t))
  assert.equal(nodes(t, 'tl-day-start').length, 1)
})

test('「23:00 - 7:00」の長い予定：4:30 の今日の予定を1本の帯で知らせ、7:00 の切り替えで二重に出さない', async () => {
  const notes = { '2026-12-05': '#### Today\n- [ ] 23:00 - 7:00 睡眠', '2026-12-06': NIGHT['2026-12-06'] }
  const t = make({ notes, start: '2026-12-05T22:50:00' })
  await open(t)
  await t.advance((4 * 60 + 40) * 60_000 + 60 * 60_000)
  // 4:30（前の日の帯の 28:30）
  assert.ok(bridged(t), '4:30 はまだ前の日の予定が続いている')
  assert.equal(blockTop(t, 'Morning Routine'), 28.5 * HOUR_PX)
  assert.deepEqual(t.told, ['23:00 睡眠 の時間です', '0:30 今日の夜の予定 の時間です', '1:00 片づけ の時間です', '4:30 Morning Routine の時間です'])
  await t.advance(150 * 60_000)
  assert.equal(bridged(t), false, '7:00')
  assert.deepEqual(t.told, ['23:00 睡眠 の時間です', '0:30 今日の夜の予定 の時間です', '1:00 片づけ の時間です', '4:30 Morning Routine の時間です', '7:00 Building business の時間です'])
  await t.advance(10 * TICK_MS)
  assert.equal(t.told.length, 5, '2回は知らせない')
})

test('前の日の帯を続けているあいだは、0時の回のあと時計の回ごとに読み直さない（1:00 の切り替えも読み直さない）', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-05T23:50:00' })
  await open(t)
  await t.advance(11 * 60_000)
  assert.ok(bridged(t))
  const before = t.loads.length
  await t.advance(60 * 60_000)
  assert.equal(bridged(t), false)
  assert.equal(t.loads.length, before, `読んだ日付：${t.loads.slice(before).join(', ')}`)
})

test('1:00 の切り替え：60秒ごとの読み直しが時計より先でも、今日の 1:00 の予定は1回だけ知らせる', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-06T00:59:40' })
  await open(t)
  assert.ok(bridged(t), '0:59:40 に開くと前の日の帯に続ける')
  t.setClock('2026-12-06T01:00:05')
  await t.side.refresh()
  assert.equal(bridged(t), false)
  t.setClock('2026-12-06T00:59:40')
  await t.advance(TICK_MS)
  assert.deepEqual(t.told, ['1:00 片づけ の時間です'])
  await t.advance(4 * TICK_MS)
  assert.deepEqual(t.told, ['1:00 片づけ の時間です'])
})

test('1:00 の切り替え：時計の回のすぐあとに60秒ごとの読み直しが重なっても、1:00 の予定を1回だけ知らせる', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-06T00:59:40' })
  await open(t)
  t.setClock('2026-12-06T01:00:10')
  const p = t.side.tick()
  const r = t.side.refresh()
  await Promise.all([p, r])
  assert.deepEqual(t.told, ['1:00 片づけ の時間です'])
  assert.equal(bridged(t), false)
})

test('0:59:50 に始めた読み直しが、1:00 の切り替えのあとに返っても、前の日の帯に戻さない', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-06T00:59:40' })
  await open(t)
  t.setClock('2026-12-06T00:59:50')
  t.hold.on = true
  const old = t.side.refresh()
  t.setClock('2026-12-06T01:00:10')
  await t.side.tick()
  t.hold.on = false
  await t.release()
  await old
  assert.equal(bridged(t), false)
  assert.equal(t.lineAt(), (60 + 10 / 60) / 60 * HOUR_PX)
  assert.deepEqual(t.told, ['1:00 片づけ の時間です'])
})

test('0時の回の読み直しが、すぐあとの読み直しに捨てられても、0:00 の予定を知らせる（新しい読み込みを待ってから）', async () => {
  const notes = { '2026-12-05': '#### Today\n- [ ] 22:00 - 23:30 夜', '2026-12-06': '#### Today\n- [ ] 0:00 - 1:00 夜の作業' }
  const t = make({ notes, start: '2026-12-05T23:59:40' })
  await open(t)
  t.setClock('2026-12-06T00:00:10')
  const p = t.side.tick()
  const r = t.side.refresh()
  await Promise.all([p, r])
  assert.deepEqual(t.told, ['0:00 夜の作業 の時間です'])
  await t.advance(4 * TICK_MS)
  assert.deepEqual(t.told, ['0:00 夜の作業 の時間です'])
})

test('開いたときの境目：0:59 に開くと前の日の帯に続け、1:00 に開くと今日だけ。開いただけでは知らせない', async () => {
  const a = make({ notes: NIGHT, start: '2026-12-06T00:59:00' })
  await open(a)
  assert.ok(bridged(a))
  assert.equal(a.lineAt(), (24 * 60 + 59) / 60 * HOUR_PX)
  const b = make({ notes: NIGHT, start: '2026-12-06T01:00:00' })
  await open(b)
  assert.equal(bridged(b), false)
  assert.equal(b.side.path(), 'Daily/2026-12-06.md')
  const c = make({ notes: NIGHT, start: '2026-12-06T00:30:00' })
  await open(c)
  assert.ok(bridged(c))
  await c.advance(TICK_MS)
  assert.deepEqual(c.told, [])
})

test('前の日に0時を過ぎる予定がない日は、0時に今日のノートへ切り替える', async () => {
  const notes = { '2026-12-05': '#### Today\n- [ ] 22:00 - 23:30 夜\n- [ ] 23:30 - 24:00 片づけ\n- [ ] 23:45 就寝', '2026-12-06': '#### Today\n- [ ] 0:00 - 1:00 夜の作業' }
  const t = make({ notes, start: '2026-12-05T23:59:00' })
  await open(t)
  await t.advance(2 * TICK_MS)
  assert.equal(t.side.path(), 'Daily/2026-12-06.md')
  assert.equal(bridged(t), false)
  assert.deepEqual(t.told, ['0:00 夜の作業 の時間です'])
})

test('前の日のノートがない日は、今日のノートを出す（0:30 に開く・前の日のノートがないまま0時を過ぎる）', async () => {
  const notes = { '2026-12-06': NIGHT['2026-12-06'] }
  const a = make({ notes, start: '2026-12-06T00:30:00' })
  await open(a)
  assert.equal(a.side.path(), 'Daily/2026-12-06.md')
  assert.equal(bridged(a), false)
  const b = make({ notes, start: '2026-12-05T23:50:00' })
  await open(b)
  assert.equal(b.side.path(), null)
  await b.advance(11 * 60_000)
  assert.equal(b.side.path(), 'Daily/2026-12-06.md')
})

test('前の日の帯を続けている途中で、前の日のノートを読めなかったときは、持っている前の日の予定のまま', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-06T00:30:00' })
  await open(t)
  t.failing.add('2026-12-05')
  await t.side.refresh()
  assert.ok(bridged(t))
  assert.equal(t.lineAt(), 24.5 * HOUR_PX)
  assert.ok(block(t, '夜の作業'))
})

test('日付が変わって今日のノートを読めないときは、前の日の予定を今日の位置に描かず、読めなかったと書く', async () => {
  const notes = { '2026-12-05': '#### Today\n- [ ] 22:00 - 23:30 夜の作業', '2026-12-06': '#### Today\n- [ ] 23:00 - 23:30 夜の作業' }
  const t = make({ notes, start: '2026-12-05T23:59:40' })
  await open(t)
  t.failing.add('2026-12-06')
  await t.advance(TICK_MS)
  assert.equal(nodes(t, 'tl-entry').length, 0, '前の日の帯を今日の位置に描かない')
  assert.match(nodes(t, 'tl-note')[0].textContent, /今日のデイリーノートを読めませんでした/)
  // 同じ日のうちに一時的に読めなかったときは、持っている予定のまま
  t.failing.delete('2026-12-06')
  await t.side.refresh()
  t.failing.add('2026-12-06')
  await t.side.refresh()
  assert.equal(nodes(t, 'tl-entry').length, 1)
})

test('前の日の帯を続けているあいだの読み直しでは、前の日のノートも読み直す（ほかで終わりを早めたら今日だけに切り替える）', async () => {
  const t = make({ notes: { ...NIGHT }, start: '2026-12-06T00:10:00' })
  await open(t)
  assert.ok(bridged(t))
  t.notes['2026-12-05'] = '#### Today\n- [ ] 23:00 - 0:05 夜の作業'
  await t.side.refresh()
  assert.equal(bridged(t), false)
})

test('0時を過ぎてから前の日の予定の終わりを延ばす：打ちかけの文字（「23:00 - 1:0」）で帯を今日だけにしない', async () => {
  const t = make({ notes: { ...NIGHT }, start: '2026-12-06T00:50:00' })
  await open(t)
  assert.ok(bridged(t))
  const typing = (text) => {
    t.notes['2026-12-05'] = text
    t.side.setText(text, 'Daily/2026-12-05.md')
  }
  const base = NIGHT['2026-12-05'].replace('- [ ] 23:00 - 1:00 夜の作業', '- [ ] 23:00 - %END% 夜の作業')
  typing(base.replace('%END%', '1:0'))
  // 保存のあとの読み直しも、同じ打ちかけの文字を読む
  await t.side.refresh()
  typing(base.replace('%END%', '2:00'))
  await t.advance(TICK_MS)
  assert.ok(bridged(t), '打ち終えたあとも前の日の帯に続けている')
  assert.ok(t.side.shows('Daily/2026-12-05.md'))
  assert.match(summaryText(t), /夜の作業あと1時間/)
})

test('左の枠で書き換えている途中で0時を過ぎる：前の日のノートに書いた予定で帯を続け、終わりを早めたら今日だけに切り替える', async () => {
  const notes = { '2026-12-05': '#### Today\n- [ ] 22:00 - 23:30 夜', '2026-12-06': NIGHT['2026-12-06'] }
  const t = make({ notes, start: '2026-12-05T23:40:00' })
  await open(t)
  // 23:50 に、左の枠で 0:45 まで続く予定を書いた（保存の前の打ちかけの文字。読み直しでも同じ文字を読む）
  await t.advance(10 * 60_000)
  const typing = (day, text) => {
    t.notes[day] = text
    assert.ok(t.side.shows(`Daily/${day}.md`), `${day} のノートを出している`)
    t.side.setText(text, `Daily/${day}.md`)
  }
  typing('2026-12-05', '#### Today\n- [ ] 22:00 - 23:30 夜\n- [ ] 23:50 - 0:45 延長')
  await t.advance(20 * 60_000)
  assert.ok(bridged(t), '0:10')
  assert.equal(t.lineAt(), (24 * 60 + 10) / 60 * HOUR_PX)
  assert.match(summaryText(t), /延長あと35分/)
  // 0:12 に、今日のノートに 0:20 の予定を書く。前の日の予定は残し、今日の予定を 24:20 の位置に足す
  await t.advance(2 * 60_000)
  typing('2026-12-06', `${NIGHT['2026-12-06']}\n- [ ] 0:20 - 0:25 メモ`)
  assert.equal(blockTop(t, 'メモ'), (24 * 60 + 20) / 60 * HOUR_PX)
  assert.ok(block(t, '延長'))
  await t.advance(8 * 60_000)
  assert.deepEqual(t.told, ['0:20 メモ の時間です'])
  // 前の日のノートの終わりを 0:15 に書き換えた。次の時計の回に今日だけの帯へ切り替える
  typing('2026-12-05', '#### Today\n- [ ] 22:00 - 23:30 夜\n- [ ] 23:50 - 0:15 延長')
  await t.advance(TICK_MS)
  assert.equal(bridged(t), false)
  assert.equal(t.side.shows('Daily/2026-12-05.md'), false)
  assert.equal(blockTop(t, 'メモ'), (20 / 60) * HOUR_PX)
  assert.deepEqual(t.told, ['0:20 メモ の時間です'])
})

// 0.1.8 BL-047：帯の色。タグの色が変わったら、ノートを読み直さずに帯の色だけ変わる。
const colorOf = (block) => block.className.split(' ').find((name) => name.startsWith('tl-tag-')) ?? null

test('帯の色：色付きのタグの行はそのタグの色、色のないタグの行・タグのない行は今の色。色を変えたら読み直さずに描き直す', async () => {
  const text = '#### Today\n- [ ] 4:30 - 5:30 朝 #メモ #Training\n  - [ ] 走る #仕事\n- [ ] 7:00 - 10:30 作業 #メモ\n- [ ] 12:00 - 14:00 昼の作業'
  const t = make({ notes: { '2026-12-05': text }, start: '2026-12-05T08:00:00' })
  await open(t)
  const blocks = () => nodes(t, 'tl-entry')
  assert.deepEqual(blocks().map(colorOf), [null, null, null])
  const loaded = t.loads.length
  t.side.setColors(tagColorTable({ Training: 'green', 仕事: 'blue' }))
  assert.deepEqual(blocks().map(colorOf), ['tl-tag-green', null, null])
  // 今の予定（7:00 - 10:30）の見せ方は、色を付けても残る。
  t.side.setColors(tagColorTable({ Training: 'green', メモ: 'red' }))
  assert.deepEqual(blocks().map(colorOf), ['tl-tag-red', 'tl-tag-red', null])
  assert.ok(blocks()[1].className.split(' ').includes('tl-current'))
  t.side.setColors(null)
  assert.deepEqual(blocks().map(colorOf), [null, null, null])
  assert.equal(t.loads.length, loaded)
  t.side.stop()
})

test('帯の色：欄を隠している間に色を変えても、出したときにその色で描く', async () => {
  const t = make({ notes: { '2026-12-05': '#### Today\n- [ ] 7:00 - 10:30 作業 #Training' }, start: '2026-12-05T08:00:00' })
  await open(t)
  t.box.hidden = true
  t.side.setColors(tagColorTable({ Training: 'purple' }))
  t.box.hidden = false
  t.side.shown()
  assert.deepEqual(nodes(t, 'tl-entry').map(colorOf), ['tl-tag-purple'])
  t.side.stop()
})

test('帯の色：0時をまたいで前の日の帯に続けているときも、前の日と今日の予定のそれぞれのタグの色', async () => {
  const t = make({
    notes: { '2026-12-05': '#### Today\n- [ ] 23:00 - 1:00 夜の作業 #仕事', '2026-12-06': '#### Today\n- [ ] 0:30 - 0:45 片付け #Training\n- [ ] 4:30 - 5:30 朝 #メモ' },
    start: '2026-12-06T00:10:00',
  })
  t.side.setColors(tagColorTable({ Training: 'green', 仕事: 'blue' }))
  await open(t)
  assert.deepEqual(nodes(t, 'tl-entry').map(colorOf), ['tl-tag-blue', 'tl-tag-green', null])
  t.side.stop()
})

// 置き場が決まっていないときの「置き場を選ぶ」のボタン（A-004 log-038）。
function chooseSide({ chooseRoot, result }) {
  const doc = fakeDoc()
  const box = new FakeElement(doc, 'section')
  let answer = result
  const side = createTimelineSide({
    box,
    load: async () => answer,
    notify: () => {},
    chooseRoot,
    now: () => new Date('2026-12-09T09:00:00'),
    schedule: () => 0,
    cancel: () => {},
    observeSize: () => {},
  })
  const button = () => box.children.find((n) => n.className === 'tl-choose')
  const note = () => box.children.find((n) => n.className === 'tl-note')
  return { side, button, note, set: (next) => (answer = next) }
}

test('置き場が決まっていないときだけ、案内の文の下に「置き場を選ぶ」のボタンを出し、押すと chooseRoot を呼ぶ', async () => {
  let asked = 0
  const t = chooseSide({ chooseRoot: () => asked++, result: { state: 'disabled' } })
  await t.side.refresh()
  assert.equal(t.note().textContent, '日付のノートの置き場が決まっていません')
  assert.equal(t.button().hidden, false)
  assert.equal(t.button().textContent, '置き場を選ぶ')
  t.button().fire('click')
  assert.equal(asked, 1)
  // 置き場が決まって今日のノートがまだない・あるときは出さない。
  t.set({ state: 'missing' })
  await t.side.refresh()
  assert.equal(t.button().hidden, true)
  t.set({ state: 'ok', path: 'Daily/2026-12-09.md', text: '- [ ] 9:00 - 10:00 打ち合わせ' })
  await t.side.refresh()
  assert.equal(t.button().hidden, true)
  t.set({ state: 'error' })
  await t.side.refresh()
  assert.equal(t.button().hidden, true)
})

test('chooseRoot を渡さなければ、置き場が決まっていなくてもボタンを出さない', async () => {
  const t = chooseSide({ result: { state: 'disabled' } })
  await t.side.refresh()
  assert.equal(t.button().hidden, true)
})

test('読んだノートに予定の見出し（heading）が付いていれば、その見出しの下だけを出す。打っている文字と前の日のノートも同じ', async () => {
  const doc = fakeDoc()
  const box = new FakeElement(doc, 'section')
  const note = (name, extra = '') => `## Today\n- 9:00 - 10:00 別の予定\n## 今日の予定\n- 11:00 - 12:00 ${name}\n${extra}`
  const notes = { '2026-12-05': note('前の日', '- 23:00 - 1:00 続き\n'), '2026-12-06': note('今日') }
  const side = createTimelineSide({ box, load: async (day) => ({ state: 'ok', path: day, text: notes[day], heading: '今日の予定' }), notify: () => {}, now: () => new Date('2026-12-06T00:30:00'), schedule: () => 1, cancel: () => {}, observeSize: () => {} })
  await side.refresh()
  const titles = () => [...box.walk()].filter((n) => n.className === 'tl-entry-title').map((n) => n.textContent)
  assert.deepEqual(titles(), ['前の日', '続き', '今日'])
  side.setText(note('打った'), '2026-12-06')
  assert.deepEqual(titles(), ['前の日', '続き', '打った'])
})
