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
  const doc = fakeDoc()
  const box = new FakeElement(doc, 'section')
  let clock = new Date(start).getTime()
  let timer = null
  let resized = () => {}
  const notes2 = { ...notes }
  const told = []
  const side = createTimelineSide({
    box,
    load: async (day) => (day in notes2 ? { state: 'ok', path: `Daily/${day}.md`, text: notes2[day] } : { state: 'missing' }),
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
