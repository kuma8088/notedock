import assert from 'node:assert/strict'
import { test } from 'node:test'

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
    this.style = { setProperty: (k, v) => (props[k] = v) }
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

// ---- 0時を過ぎたとき（0.1.7、A-004 log-018）。前の日のノートに0時を過ぎて続く予定があるうちは、前の日のノートを出し続ける ----
const NIGHT = {
  '2026-12-05': '#### Today\n- [ ] 0:30 - 0:45 前の日の 0:30 の予定\n- [x] 4:30 - 5:30 Morning Routine\n- [ ] 9:00 - 12:00 Building business\n- [ ] 23:00 - 1:00 夜の作業\n\t- 台本の見直し',
  '2026-12-06': '#### Today\n- [ ] 0:30 - 1:00 今日のノートの夜の予定\n- [ ] 1:00 - 1:30 片づけ\n- [ ] 7:00 - 10:30 Building business',
}
const summaryText = (t) => [...t.box.walk()].find((n) => n.className === 'tl-summary')?.textContent ?? ''

test('22:50 に開いて 23:00、0:30、1:00 を過ぎるまで進める：1:00 までは前の日のノート、1:00 に今日のノートへ切り替える', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-05T22:50:00' })
  await open(t)
  assert.equal(t.side.path(), 'Daily/2026-12-05.md')
  await t.advance(10 * 60_000)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です'], '23:00 に前の日の予定を知らせる')
  // 0時を過ぎても前の日のノートのまま。線は24時より下を進む
  await t.advance(60 * 60_000)
  assert.equal(t.side.path(), 'Daily/2026-12-05.md', '0:00')
  await t.advance(30 * 60_000)
  assert.equal(t.side.path(), 'Daily/2026-12-05.md', '0:30')
  assert.equal(t.lineAt(), 24.5 * HOUR_PX)
  assert.ok(t.lineInside(), `0:30（scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}）`)
  assert.match(summaryText(t), /夜の作業あと30分/)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です'], '今日のノートの 0:30 の予定は知らせない')
  await t.advance(29 * 60_000 + 30_000)
  assert.equal(t.side.path(), 'Daily/2026-12-05.md', '0:59:30')
  assert.match(summaryText(t), /夜の作業あと1分/)
  // 1:00 ちょうどの回に今日のノートへ切り替え、今日の 1:00 の予定を1回だけ知らせる
  await t.advance(30_000)
  assert.equal(t.side.path(), 'Daily/2026-12-06.md', '1:00')
  assert.equal(t.lineAt(), 1 * HOUR_PX)
  assert.ok(t.lineInside(), `1:00（scrollTop ${t.side.scroller.scrollTop}、線 ${t.lineAt()}）`)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です', '1:00 片づけ の時間です'])
  await t.advance(10 * TICK_MS)
  assert.deepEqual(t.told, ['23:00 夜の作業 の時間です', '1:00 片づけ の時間です'], '2回は知らせない')
  assert.equal(t.side.path(), 'Daily/2026-12-06.md', '前の日のノートに戻らない')
})

test('前の日のノートを出しているあいだは、時計の回ごとに読み直さない', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-05T23:50:00' })
  await open(t)
  const before = t.loads.length
  await t.advance(60 * 60_000)
  assert.equal(t.side.path(), 'Daily/2026-12-05.md')
  assert.equal(t.loads.length, before, `読んだ日付：${t.loads.slice(before).join(', ')}`)
})

test('1:00 の切り替え：60秒ごとの読み直しが時計より先でも、今日の 1:00 の予定は1回だけ知らせる', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-06T00:59:40' })
  await open(t)
  assert.equal(t.side.path(), 'Daily/2026-12-05.md', '0:59:40 に開くと前の日のノート')
  t.setClock('2026-12-06T01:00:05')
  await t.side.refresh()
  assert.equal(t.side.path(), 'Daily/2026-12-06.md')
  t.setClock('2026-12-06T00:59:40')
  await t.advance(TICK_MS)
  assert.deepEqual(t.told, ['1:00 片づけ の時間です'])
  await t.advance(4 * TICK_MS)
  assert.deepEqual(t.told, ['1:00 片づけ の時間です'])
})

test('開いたときの境目：0:59 に開くと前の日のノート、1:00 に開くと今日のノート。開いただけでは知らせない', async () => {
  const a = make({ notes: NIGHT, start: '2026-12-06T00:59:00' })
  await open(a)
  assert.equal(a.side.path(), 'Daily/2026-12-05.md')
  assert.equal(a.lineAt(), (24 * 60 + 59) / 60 * HOUR_PX)
  const b = make({ notes: NIGHT, start: '2026-12-06T01:00:00' })
  await open(b)
  assert.equal(b.side.path(), 'Daily/2026-12-06.md')
  const c = make({ notes: NIGHT, start: '2026-12-06T00:30:00' })
  await open(c)
  assert.equal(c.side.path(), 'Daily/2026-12-05.md')
  await c.advance(TICK_MS)
  assert.deepEqual(c.told, [])
})

test('前の日に0時を過ぎる予定がない日は、0時に今日のノートへ切り替える', async () => {
  const notes = { '2026-12-05': '#### Today\n- [ ] 22:00 - 23:30 夜\n- [ ] 23:30 - 24:00 片づけ\n- [ ] 23:45 就寝', '2026-12-06': '#### Today\n- [ ] 0:00 - 1:00 夜の作業' }
  const t = make({ notes, start: '2026-12-05T23:59:00' })
  await open(t)
  await t.advance(2 * TICK_MS)
  assert.equal(t.side.path(), 'Daily/2026-12-06.md')
  assert.deepEqual(t.told, ['0:00 夜の作業 の時間です'])
})

test('前の日のノートがない日は、今日のノートを出す（0:30 に開く・前の日のノートがないまま0時を過ぎる）', async () => {
  const notes = { '2026-12-06': NIGHT['2026-12-06'] }
  const a = make({ notes, start: '2026-12-06T00:30:00' })
  await open(a)
  assert.equal(a.side.path(), 'Daily/2026-12-06.md')
  const b = make({ notes, start: '2026-12-05T23:50:00' })
  await open(b)
  assert.equal(b.side.path(), null)
  await b.advance(11 * 60_000)
  assert.equal(b.side.path(), 'Daily/2026-12-06.md')
})

test('前の日のノートを出している途中で、そのノートを読めなかったときは、今日に切り替えずに前の日の予定のまま', async () => {
  const t = make({ notes: NIGHT, start: '2026-12-06T00:30:00' })
  await open(t)
  t.failing.add('2026-12-05')
  await t.side.refresh()
  assert.equal(t.side.path(), 'Daily/2026-12-05.md')
  assert.equal(t.lineAt(), 24.5 * HOUR_PX)
})

test('今日のノートを左で開いて書き換えている途中で0時を過ぎる：書いた予定で前の日のまま続け、消したら今日に切り替える', async () => {
  const notes = { '2026-12-05': '#### Today\n- [ ] 22:00 - 23:30 夜', '2026-12-06': NIGHT['2026-12-06'] }
  const t = make({ notes, start: '2026-12-05T23:40:00' })
  await open(t)
  // 23:50 に、左の枠で 0:45 まで続く予定を書いた（保存の前の打ちかけの文字。読み直しでも同じ文字を読む）
  await t.advance(10 * 60_000)
  const typing = (text) => {
    t.notes['2026-12-05'] = text
    t.side.setText(text)
  }
  typing('#### Today\n- [ ] 22:00 - 23:30 夜\n- [ ] 23:50 - 0:45 延長')
  await t.advance(20 * 60_000)
  assert.equal(t.side.path(), 'Daily/2026-12-05.md', '0:10')
  assert.equal(t.lineAt(), (24 * 60 + 10) / 60 * HOUR_PX)
  assert.match(summaryText(t), /延長あと35分/)
  // 0:20 に、終わりを 0:15 に書き換えた。次の時計の回に今日のノートへ切り替える
  await t.advance(10 * 60_000)
  typing('#### Today\n- [ ] 22:00 - 23:30 夜\n- [ ] 23:50 - 0:15 延長')
  await t.advance(TICK_MS)
  assert.equal(t.side.path(), 'Daily/2026-12-06.md')
  // 23:50 の予定は、23:50 の時計の回のあとに書いたので知らせていない。切り替えたときに今日の 0:30 の予定もまとめて知らせない
  assert.deepEqual(t.told, [])
})
