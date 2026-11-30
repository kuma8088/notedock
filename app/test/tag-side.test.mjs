import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { tagColorTable } from '../src/tag-colors.mjs'
import { TAGS_LOADING_TEXT, TAGS_STALLED_TEXT, TAGS_TRUNCATED_TEXT, createTagSide, sortTags, tagNoteRows, tagsShownAtStart } from '../src/tag-side.mjs'


// task-side.mjs が使う分だけの、小さな DOM のまね。
class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase()
    this.children = []
    this.className = ''
    this.hidden = false
    this.dataset = {}
    this.attributes = {}
    this.listeners = {}
    this.text = ''
    this.focused = false
    this.value = ''
  }
  get textContent() {
    return this.text + this.children.map((c) => c.textContent).join('')
  }
  set textContent(value) {
    this.text = String(value)
    this.children = []
  }
  get childNodes() {
    return this.children
  }
  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean)
    return {
      contains: (name) => names().includes(name),
      toggle: (name, on) => {
        const set = new Set(names())
        if (on ?? !set.has(name)) set.add(name)
        else set.delete(name)
        this.className = [...set].join(' ')
      },
    }
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value)
  }
  getAttribute(name) {
    return this.attributes[name] ?? null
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
  click(extra = {}) {
    for (const fn of this.listeners.click ?? []) fn({ metaKey: false, ctrlKey: false, ...extra })
  }
  focus() {
    this.focused = true
    document.activeElement = this
  }
  fire(type, event = {}) {
    for (const fn of this.listeners[type] ?? []) fn(event)
  }
  contains(node) {
    return node === this || [...this.walk()].includes(node)
  }
  *walk() {
    for (const child of this.children) {
      yield child
      yield* child.walk()
    }
  }
  matches(selector) {
    const data = selector.match(/^\[data-key="([^"]+)"\]$/)
    if (data) return this.dataset.key === data[1]
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1))
    return false
  }
  querySelector(selector) {
    for (const node of this.walk()) if (node.matches(selector)) return node
    return null
  }
  querySelectorAll(selector) {
    return [...this.walk()].filter((node) => node.matches(selector))
  }
}

const docListeners = {}
globalThis.document = {
  createElement: (tag) => new FakeElement(tag),
  activeElement: null,
  addEventListener: (type, fn) => (docListeners[type] ??= []).push(fn),
}
const winListeners = {}
globalThis.window = { addEventListener: (type, fn) => (winListeners[type] ??= []).push(fn) }
const release = (type = 'pointerup') => {
  for (const fn of docListeners[type] ?? []) fn({})
}
const blurWindow = () => {
  for (const fn of winListeners.blur ?? []) fn({})
}


function memoryStore() {
  const data = new Map()
  return {
    data,
    get: (key, fallback = null) => (data.has(key) ? JSON.parse(data.get(key)) : fallback),
    set: (key, value) => data.set(key, JSON.stringify(value)),
  }
}

// 読み直しの予約（schedule・cancel）のまね。fire() で、予約された関数を動かす。
function fakeTimers() {
  const pending = new Map()
  let next = 1
  return {
    pending,
    schedule: (fn, ms) => {
      const id = next++
      pending.set(id, { fn, ms })
      return id
    },
    cancel: (id) => pending.delete(id),
    fire() {
      const all = [...pending.entries()]
      pending.clear()
      for (const [, { fn }] of all) fn()
    },
  }
}

// 答えを順に返す問い合わせのまね。calls に呼ばれた回数（と名前）を残す。
function answers(list) {
  const calls = []
  const queue = [...list]
  const fn = async (name) => {
    calls.push(name)
    const next = queue.length > 1 ? queue.shift() : queue[0]
    return typeof next === 'function' ? next(name) : next
  }
  fn.calls = calls
  fn.push = (...more) => queue.push(...more)
  fn.set = (...more) => queue.splice(0, queue.length, ...more)
  return fn
}

const TAGS = { tags: [{ name: '読書', count: 2 }, { name: '仕事', count: 3 }, { name: 'あ', count: 2 }, { name: '仕事/会議', count: 1 }], truncated: false, loading: false }
const NOTES = { 仕事: ['a/会議.md', 'b/会議.md', 'メモ.md'], 読書: ['本.md'], あ: ['会議.md', 'x/会議.md'], '仕事/会議': ['c.md'] }
const notesAnswer = (name) => ({ name, notes: NOTES[name] ?? [], truncated: false, loading: false })

let box
let store
let opened
let timers
let loadTags
let loadNotes
let side
const make = (extra = {}) =>
  createTagSide({
    box,
    store,
    keyOf: (name) => `${name}:v`,
    loadTags: (...args) => loadTags(...args),
    loadNotes: (...args) => loadNotes(...args),
    onOpen: (path, event) => opened.push([path, Boolean(event?.metaKey)]),
    schedule: timers.schedule,
    cancel: timers.cancel,
    ...extra,
  })
beforeEach(() => {
  document.activeElement = null
  box = new FakeElement('section')
  store = memoryStore()
  opened = []
  timers = fakeTimers()
  loadTags = answers([TAGS])
  loadNotes = answers([notesAnswer])
  side = make()
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const heads = () => box.querySelectorAll('.tag-head')
const headOf = (name) => heads().find((n) => n.querySelector('.tag-name').textContent === '#' + name)
const notesShown = () => box.querySelectorAll('.tag-note').map((n) => n.textContent)

test('並べ方は件数の多い順、同じなら名前の順。名前や件数が壊れたものは捨てる', () => {
  assert.deepEqual(sortTags(TAGS.tags).map((t) => t.name), ['仕事', 'あ', '読書', '仕事/会議'])
  assert.deepEqual(sortTags([{ name: 'b', count: 1 }, { name: 'a', count: 1 }, { name: '', count: 5 }, { name: 'x' }, null, { name: 3, count: 2 }]), [
    { name: 'a', count: 1 },
    { name: 'b', count: 1 },
  ])
  assert.deepEqual(sortTags(null), [])
})

test('欄には名前と件数を並べる。入れ子のタグもそのままの名前。初めはノートの一覧を読まない', async () => {
  await side.refresh()
  assert.deepEqual(heads().map((n) => n.textContent), ['▸#仕事3', '▸#あ2', '▸#読書2', '▸#仕事/会議1'])
  assert.equal(loadTags.calls.length, 1)
  assert.equal(loadNotes.calls.length, 0)
  assert.equal(box.querySelectorAll('.tag-note').length, 0)
})

test('タグを押すと、その下にノートの名前が並ぶ。同じ名前のノートにはフォルダーを添える', async () => {
  await side.refresh()
  headOf('仕事').click()
  await tick()
  assert.deepEqual(loadNotes.calls, ['仕事'])
  assert.equal(headOf('仕事').getAttribute('aria-expanded'), 'true')
  assert.deepEqual(notesShown(), ['会議a', '会議b', 'メモ'])
  assert.equal(store.get('tags-open:v'), '仕事')
})

test('同じ名前の判定は、そのタグのノートの一覧の中で見る。大文字と小文字は区別しない。一番上のノートは「一番上」', () => {
  assert.deepEqual(tagNoteRows(['会議.md', 'x/会議.md', 'y/Memo.md', 'memo.md', 'z/ひとつ.md']), [
    { path: '会議.md', name: '会議', folder: '一番上' },
    { path: 'x/会議.md', name: '会議', folder: 'x' },
    { path: 'y/Memo.md', name: 'Memo', folder: 'y' },
    { path: 'memo.md', name: 'memo', folder: '一番上' },
    { path: 'z/ひとつ.md', name: 'ひとつ', folder: '' },
  ])
})

test('開くタグは1つだけ。別のタグを押すと前のタグは閉じ、同じタグをもう一度押すと閉じる', async () => {
  await side.refresh()
  headOf('仕事').click()
  await tick()
  headOf('読書').click()
  await tick()
  assert.equal(headOf('仕事').getAttribute('aria-expanded'), 'false')
  assert.equal(headOf('読書').getAttribute('aria-expanded'), 'true')
  assert.deepEqual(notesShown(), ['本'])
  assert.equal(headOf('読書').focused, true)
  headOf('読書').click()
  await tick()
  assert.equal(headOf('読書').getAttribute('aria-expanded'), 'false')
  assert.equal(store.get('tags-open:v'), null)
  assert.equal(box.querySelectorAll('.tag-note').length, 0)
  // 閉じたときは読み直さない。
  assert.deepEqual(loadNotes.calls, ['仕事', '読書'])
})

test('開いたタグは覚えていて、作り直しても開いたまま。大文字と小文字が違っても同じタグとみなす', async () => {
  store.set('tags-open:v', '仕事')
  side = make()
  await side.refresh()
  assert.deepEqual(loadNotes.calls, ['仕事'])
  assert.deepEqual(notesShown(), ['会議a', '会議b', 'メモ'])
  store.set('tags-open:v', 'WORK')
  loadTags.set({ tags: [{ name: 'work', count: 1 }], truncated: false, loading: false })
  loadNotes.set({ name: 'work', notes: ['w.md'], truncated: false, loading: false })
  side = make()
  await side.refresh()
  assert.deepEqual(loadNotes.calls.at(-1), 'work')
  assert.deepEqual(notesShown(), ['w'])
})

test('ノートの名前を押すと onOpen にパスと押したときの様子（Cmd キー）を渡す', async () => {
  await side.refresh()
  headOf('読書').click()
  await tick()
  box.querySelector('.tag-note').querySelector('.task-open').click({ metaKey: true })
  box.querySelector('.tag-note').querySelector('.task-open').click()
  assert.deepEqual(opened, [['本.md', true], ['本.md', false]])
})

test('もうないノートは、読み直すと一覧から消える', async () => {
  await side.refresh()
  headOf('仕事').click()
  await tick()
  loadNotes.set({ name: '仕事', notes: ['a/会議.md', 'メモ.md'], truncated: false, loading: false })
  await side.refresh()
  // 同じ名前のノートが1つだけになったので、フォルダーも外れる。
  assert.deepEqual(notesShown(), ['会議', 'メモ'])
})

test('開いたタグが一覧から消えたら、読み終わった一覧なら忘れる。読み込みの途中なら覚えたまま', async () => {
  store.set('tags-open:v', '仕事')
  await side.refresh()
  loadTags.set({ tags: [{ name: '読書', count: 2 }], truncated: false, loading: true })
  await side.refresh()
  assert.equal(store.get('tags-open:v'), '仕事')
  assert.equal(box.querySelectorAll('.tag-note').length, 0)
  loadTags.set({ tags: [{ name: '読書', count: 2 }, { name: '仕事', count: 1 }], truncated: false, loading: false })
  await side.refresh()
  assert.deepEqual(notesShown(), ['会議a', '会議b', 'メモ'])
  loadTags.set({ tags: [{ name: '読書', count: 2 }], truncated: false, loading: false })
  await side.refresh()
  assert.equal(store.get('tags-open:v'), null)
  assert.deepEqual(heads().map((n) => n.getAttribute('aria-expanded')), ['false'])
  // あとで同じ名前のタグがまた出てきても、勝手には開かない。
  loadTags.set(TAGS)
  await side.refresh()
  assert.equal(heads().every((n) => n.getAttribute('aria-expanded') === 'false'), true)
})

test('中身が変わらなければ描き直さない。変われば描き直す', async () => {
  let drawn = 0
  const replace = box.replaceChildren.bind(box)
  box.replaceChildren = (...nodes) => {
    drawn++
    replace(...nodes)
  }
  await side.refresh()
  assert.equal(drawn, 1)
  await side.refresh()
  await side.refresh()
  assert.equal(drawn, 1)
  loadTags.set({ ...TAGS, tags: [...TAGS.tags, { name: '新しい', count: 1 }] })
  await side.refresh()
  assert.equal(drawn, 2)
  // 開いたタグのノートが同じなら、読み直しても描き直さない。
  headOf('読書').click()
  await tick()
  const after = drawn
  await side.refresh()
  assert.equal(drawn, after)
})

test('隠しているときは読まない', async () => {
  box.hidden = true
  await side.refresh()
  assert.equal(loadTags.calls.length, 0)
  assert.equal(box.children.length, 0)
})

test('loading の間は retryMs ごとに読み直し、loading が外れたらやめる。欄には一覧の上に「読み込んでいます」と出す', async () => {
  loadTags.set({ tags: [{ name: 'a', count: 1 }], truncated: false, loading: true }, { tags: [{ name: 'a', count: 2 }], truncated: false, loading: true }, { tags: [{ name: 'a', count: 3 }], truncated: false, loading: false })
  await side.refresh()
  assert.equal(timers.pending.size, 1)
  assert.equal([...timers.pending.values()][0].ms, 400)
  assert.equal(box.querySelector('.tag-loading').textContent, TAGS_LOADING_TEXT)
  // 読めた分の一覧は消さない。
  assert.deepEqual(heads().map((n) => n.textContent), ['▸#a1'])
  timers.fire()
  await tick()
  assert.equal(loadTags.calls.length, 2)
  assert.equal(timers.pending.size, 1)
  timers.fire()
  await tick()
  assert.equal(loadTags.calls.length, 3)
  assert.equal(timers.pending.size, 0)
  assert.equal(box.querySelector('.tag-loading'), null)
  assert.deepEqual(heads().map((n) => n.textContent), ['▸#a3'])
  assert.equal(side.waiting(), false)
})

test('loading の間に隠したら、予約が動いても読まず、次の予約もしない。stop() は予約を消す', async () => {
  loadTags.set({ tags: [], truncated: false, loading: true })
  await side.refresh()
  assert.equal(timers.pending.size, 1)
  // main.mjs を通さずに hidden を書き換えた（狭い幅でノートを開いた・目次を出した）ときも止まる。
  box.hidden = true
  timers.fire()
  await tick()
  assert.equal(loadTags.calls.length, 1)
  assert.equal(timers.pending.size, 0)
  box.hidden = false
  await side.refresh()
  assert.equal(timers.pending.size, 1)
  side.stop()
  assert.equal(timers.pending.size, 0)
  assert.equal(side.waiting(), false)
})

test('問い合わせの途中で隠したら、答えを使わず、予約もしない', async () => {
  let resolve
  loadTags = () => new Promise((r) => (resolve = r))
  const running = side.refresh()
  box.hidden = true
  resolve({ tags: [{ name: 'a', count: 1 }], truncated: false, loading: true })
  await running
  assert.equal(timers.pending.size, 0)
  assert.equal(box.children.length, 0)
})

test('ノートの一覧を待っている間に隠したら、loading が付いていても予約しない', async () => {
  store.set('tags-open:v', '仕事')
  loadTags.set({ ...TAGS, loading: true })
  let resolve
  loadNotes = () => new Promise((r) => (resolve = r))
  const running = side.refresh()
  await tick()
  box.hidden = true
  resolve({ name: '仕事', notes: ['a.md'], truncated: false, loading: true })
  await running
  assert.equal(timers.pending.size, 0)
})

test('ノートの一覧の答えに loading が付いている間も読み直す。外れたらやめる', async () => {
  store.set('tags-open:v', '仕事')
  loadNotes.set({ name: '仕事', notes: ['a.md'], truncated: false, loading: true }, { name: '仕事', notes: ['a.md', 'b.md'], truncated: false, loading: false })
  await side.refresh()
  assert.equal(timers.pending.size, 1)
  assert.deepEqual(notesShown(), ['a'])
  timers.fire()
  await tick()
  assert.deepEqual(notesShown(), ['a', 'b'])
  assert.equal(timers.pending.size, 0)
})

test('読めなかったときは、前の一覧を残す。一度も読めていなければそう出して予約しない。読み込みの途中なら3秒あけて読み直す', async () => {
  loadTags.set(null)
  await side.refresh()
  assert.equal(box.querySelector('.task-empty').textContent, 'タグの一覧を読めませんでした')
  assert.equal(timers.pending.size, 0)
  loadTags.set({ tags: [{ name: 'a', count: 1 }], truncated: false, loading: true }, () => {
    throw new Error('network')
  })
  await side.refresh()
  assert.equal(timers.pending.size, 1)
  timers.fire()
  await tick()
  // 読み込みの途中で失敗したので、3秒あけて読み直す（レビューの指摘D）。
  assert.equal(timers.pending.size, 1)
  assert.equal([...timers.pending.values()][0].ms, 3000)
  assert.deepEqual(heads().map((n) => n.textContent), ['▸#a1'])
  // 読めなかったら、読み込みの途中の表示は外す（レビューの指摘3）。
  assert.equal(box.querySelector('.tag-loading'), null)
  side.stop()
})

test('loading の途中で読めなかったら「読み込んでいます」を外す。隠して出し直す・次のきっかけで正しく戻る', async () => {
  loadTags.set({ tags: [{ name: 'a', count: 1 }], truncated: false, loading: true }, null)
  await side.refresh()
  assert.ok(box.querySelector('.tag-loading'))
  timers.fire()
  await tick()
  assert.equal(box.querySelector('.tag-loading'), null)
  assert.deepEqual(heads().map((n) => n.textContent), ['▸#a1'])
  // 読み込みの途中で失敗したので、3秒あけた読み直しの予約がある（レビューの指摘D）。
  assert.equal([...timers.pending.values()][0].ms, 3000)
  // 隠して出し直すと（main.mjs は欄を出したときに読み直す）、まだ読み込みの途中なら表示と予約が戻る。
  box.hidden = true
  side.stop()
  box.hidden = false
  loadTags.set({ tags: [{ name: 'a', count: 2 }, { name: 'b', count: 1 }], truncated: false, loading: true }, { tags: [{ name: 'a', count: 3 }, { name: 'b', count: 1 }], truncated: false, loading: false })
  await side.refresh()
  assert.ok(box.querySelector('.tag-loading'))
  assert.equal(timers.pending.size, 1)
  timers.fire()
  await tick()
  assert.equal(box.querySelector('.tag-loading'), null)
  assert.deepEqual(heads().map((n) => n.textContent), ['▸#a3', '▸#b1'])
  assert.equal(timers.pending.size, 0)
})

test('一度も読めていないうちに失敗し、次のきっかけで読み込みの途中の答えが来たら、「読み込んでいます」と一覧を出す', async () => {
  loadTags.set(() => {
    throw new Error('network')
  })
  await side.refresh()
  assert.equal(box.querySelector('.task-empty').textContent, 'タグの一覧を読めませんでした')
  assert.equal(box.querySelector('.tag-loading'), null)
  loadTags.set({ tags: [{ name: 'x', count: 1 }], truncated: true, loading: true })
  await side.refresh()
  assert.ok(box.querySelector('.tag-loading'))
  assert.equal(box.querySelector('.task-panel-note').textContent, TAGS_TRUNCATED_TEXT)
  assert.doesNotMatch(box.textContent, /読めませんでした/)
  assert.equal(timers.pending.size, 1)
  side.stop()
})

test('読み込みの途中で失敗したら、途中までだと知らせて数秒あけて読み直す。また loading なら0.4秒ごと、読み終われば止める', async () => {
  loadTags.set(
    { tags: [{ name: 'a', count: 1 }], truncated: false, loading: true },
    null,
    { tags: [{ name: 'a', count: 2 }], truncated: false, loading: true },
    { tags: [{ name: 'a', count: 3 }, { name: 'b', count: 1 }], truncated: false, loading: false },
  )
  await side.refresh()
  assert.equal([...timers.pending.values()][0].ms, 400)
  timers.fire()
  await tick()
  // 失敗：読み込み中の表示は外し、途中までだと知らせる。読み直しは3秒あける。
  assert.equal(box.querySelector('.tag-loading'), null)
  assert.equal(box.querySelector('.tag-stalled').textContent, TAGS_STALLED_TEXT)
  assert.deepEqual(heads().map((n) => n.textContent), ['▸#a1'])
  assert.equal(timers.pending.size, 1)
  assert.equal([...timers.pending.values()][0].ms, 3000)
  timers.fire()
  await tick()
  // また読み込みの途中の答え：知らせは「読み込んでいます」に戻り、0.4秒ごと。
  assert.equal(box.querySelector('.tag-stalled'), null)
  assert.ok(box.querySelector('.tag-loading'))
  assert.equal([...timers.pending.values()][0].ms, 400)
  timers.fire()
  await tick()
  // 読み終わった：知らせも予約もない。
  assert.equal(box.querySelector('.tag-loading'), null)
  assert.equal(box.querySelector('.tag-stalled'), null)
  assert.equal(timers.pending.size, 0)
  assert.deepEqual(heads().map((n) => n.textContent), ['▸#a3', '▸#b1'])
})

test('読み込みの途中で失敗し続けても、隠したら止める。読み終わった一覧のあとの失敗では予約しない', async () => {
  loadTags.set({ tags: [{ name: 'a', count: 1 }], truncated: false, loading: true }, null)
  await side.refresh()
  timers.fire()
  await tick()
  assert.equal(timers.pending.size, 1)
  timers.fire()
  await tick()
  // 続けて失敗しても、知らせを出したまま3秒ごとに読み直す。
  assert.equal(timers.pending.size, 1)
  assert.ok(box.querySelector('.tag-stalled'))
  box.hidden = true
  timers.fire()
  await tick()
  assert.equal(timers.pending.size, 0)
  // 読み終わった一覧のあとの失敗は、前と同じく予約しない（次のきっかけで読む）。
  box.hidden = false
  loadTags.set({ tags: [{ name: 'a', count: 1 }], truncated: false, loading: false }, null)
  await side.refresh()
  await side.refresh()
  assert.equal(timers.pending.size, 0)
  assert.equal(box.querySelector('.tag-stalled'), null)
})

test('初めて開いたとき（保存領域に何もない）はタグの欄を隠す。出した・隠したを覚えていれば、それに従う（本人の決定、2026-11-30）', () => {
  const s = memoryStore()
  assert.equal(tagsShownAtStart(s), false)
  s.set('tags-shown', true)
  assert.equal(tagsShownAtStart(s), true)
  s.set('tags-shown', false)
  assert.equal(tagsShownAtStart(s), false)
  // 壊れた値は、隠す。
  s.set('tags-shown', 'yes')
  assert.equal(tagsShownAtStart(s), false)
})

test('空の途中までの一覧のあとで失敗したら、「途中で止まりました」だけを出し、「タグはありません」とは言わない', async () => {
  loadTags.set({ tags: [], truncated: false, loading: true }, null, { tags: [], truncated: false, loading: false })
  await side.refresh()
  assert.ok(box.querySelector('.tag-loading'))
  assert.doesNotMatch(box.textContent, /タグはありません/)
  timers.fire()
  await tick()
  assert.ok(box.querySelector('.tag-stalled'))
  assert.equal(box.querySelector('.tag-loading'), null)
  assert.doesNotMatch(box.textContent, /タグはありません/)
  assert.equal([...timers.pending.values()][0].ms, 3000)
  // 読み終わって本当に空なら、そのときは「タグはありません」と出す。
  timers.fire()
  await tick()
  assert.equal(box.querySelector('.tag-stalled'), null)
  assert.match(box.textContent, /タグはありません/)
  assert.equal(timers.pending.size, 0)
})

test('ノートの一覧が読めなかったときは、前の一覧を残す。一度も読めていなければそう出す', async () => {
  store.set('tags-open:v', '仕事')
  loadNotes.set(null)
  await side.refresh()
  assert.match(box.querySelector('.tag-item').textContent, /ノートの一覧を読めませんでした/)
  loadNotes.set(notesAnswer)
  await side.refresh()
  assert.deepEqual(notesShown(), ['会議a', '会議b', 'メモ'])
  loadNotes.set(null)
  await side.refresh()
  assert.deepEqual(notesShown(), ['会議a', '会議b', 'メモ'])
  assert.equal(timers.pending.size, 0)
})

test('ノートの一覧を待っている間に別のタグに切り替えたら、前のタグの答えは捨てて、新しいタグを読む', async () => {
  await side.refresh()
  let resolve
  loadNotes = (name) => (name === '仕事' ? new Promise((r) => (resolve = r)) : Promise.resolve(notesAnswer(name)))
  headOf('仕事').click()
  await tick()
  headOf('読書').click()
  resolve(notesAnswer('仕事'))
  await tick()
  await tick()
  await tick()
  assert.equal(headOf('読書').getAttribute('aria-expanded'), 'true')
  assert.deepEqual(notesShown(), ['本'])
})

test('前のタグのノートの一覧を読めなかったあとで別のタグを押すと、そのタグは「読み込んでいます」と出す', async () => {
  await side.refresh()
  loadNotes.set(null)
  headOf('仕事').click()
  await tick()
  assert.match(box.querySelector('.tag-item').textContent, /ノートの一覧を読めませんでした/)
  let resolve
  loadNotes = () => new Promise((r) => (resolve = r))
  headOf('読書').click()
  const item = headOf('読書')
  assert.equal(item.getAttribute('aria-expanded'), 'true')
  const under = box.querySelectorAll('.tag-item').find((n) => n.children[0] === item)
  assert.equal(under.children[1].textContent, '読み込んでいます')
  await tick()
  resolve(notesAnswer('読書'))
  await tick()
  await tick()
  assert.deepEqual(notesShown(), ['本'])
})

test('切り替えたあとに届いた前のタグの失敗で、新しいタグが「読めませんでした」にならない', async () => {
  await side.refresh()
  let failA
  loadNotes = (name) => (name === '仕事' ? new Promise((r) => (failA = r)) : new Promise(() => {}))
  headOf('仕事').click()
  await tick()
  headOf('読書').click()
  failA(null)
  await tick()
  await tick()
  const under = box.querySelectorAll('.tag-item').find((n) => n.children[0] === headOf('読書'))
  assert.equal(under.children[1].textContent, '読み込んでいます')
})

test('読んでいる途中に呼ばれたら、重ねて問い合わせず、終わったあとにもう1回読む', async () => {
  let resolve
  let count = 0
  loadTags = () => {
    count++
    return count === 1 ? new Promise((r) => (resolve = r)) : Promise.resolve(TAGS)
  }
  const first = side.refresh()
  side.refresh()
  side.refresh()
  assert.equal(count, 1)
  resolve(TAGS)
  await first
  await tick()
  assert.equal(count, 2)
})

test('ノートが多くて一覧が途中までなら、知らせを出す', async () => {
  loadTags.set({ ...TAGS, truncated: true })
  await side.refresh()
  assert.equal(box.querySelector('.task-panel-note').textContent, TAGS_TRUNCATED_TEXT)
})

test('タグがなければ「タグはありません」。読み込みの途中なら出さない', async () => {
  loadTags.set({ tags: [], truncated: false, loading: false })
  await side.refresh()
  assert.match(box.textContent, /タグはありません/)
  loadTags.set({ tags: [], truncated: false, loading: true })
  await side.refresh()
  assert.doesNotMatch(box.textContent, /タグはありません/)
})

test('押している間は描き直さず、離したあとに描き直す', async () => {
  await side.refresh()
  box.fire('pointerdown', { button: 0 })
  loadTags.set({ ...TAGS, tags: [{ name: '新しい', count: 9 }] })
  await side.refresh()
  assert.equal(heads()[0].textContent, '▸#仕事3')
  release()
  await tick()
  assert.equal(heads()[0].textContent, '▸#新しい9')
})

test('引用符を含むタグでも、押したあとのフォーカスを戻せる', async () => {
  loadTags.set({ tags: [{ name: 'a"b', count: 1 }], truncated: false, loading: false })
  await side.refresh()
  heads()[0].click()
  await tick()
  assert.equal(heads()[0].focused, true)
})

// 起動したときと欄を出したときの見せ直しは、settled() で待つ（0.1.5 M3 の右の列のまとめてのレビューの指摘1）。
test('settled()：loading の付いた答えの間は待ち、loading の付かない答えを描いたら終わる', async () => {
  loadTags = answers([{ ...TAGS, tags: TAGS.tags.slice(0, 1), loading: true }, { ...TAGS, loading: true }, TAGS])
  let done = false
  await side.refresh()
  side.settled().then(() => {
    done = true
  })
  await tick()
  assert.equal(done, false)
  timers.fire()
  await tick()
  assert.equal(done, false)
  timers.fire()
  await tick()
  await tick()
  assert.equal(done, true)
  assert.equal(heads().length, 4)
})

test('settled()：読んでいないときはすぐ終わる。問い合わせが失敗したとき・隠したときも終わる', async () => {
  await side.refresh()
  let done = 0
  await side.settled().then(() => done++)
  assert.equal(done, 1)
  // loading の途中で失敗（途中までだと知らせて、数秒あけて読み直す予約は残る）でも、待ちは終える。
  loadTags = answers([{ ...TAGS, loading: true }, null])
  await side.refresh()
  const failed = side.settled().then(() => done++)
  timers.fire()
  await failed
  assert.equal(done, 2)
  assert.equal(side.waiting(), true)
  // 隠したとき
  loadTags = answers([{ ...TAGS, loading: true }])
  await side.refresh()
  const hidden = side.settled().then(() => done++)
  box.hidden = true
  side.stop()
  await hidden
  assert.equal(done, 3)
})

test('settled()：読んでいる途中に呼んでも、その答えに loading がなければ終わる', async () => {
  let release
  loadTags = () => new Promise((resolve) => (release = () => resolve(TAGS)))
  const reading = side.refresh()
  let done = false
  side.settled().then(() => {
    done = true
  })
  await tick()
  assert.equal(done, false)
  release()
  await reading
  await tick()
  assert.equal(done, true)
})

// ---- タグの色（0.1.5 M4） ----

// メニューを開く関数のまね。開いたメニューを menus に残す。close() で閉じたことにする（showMenu の onClose を呼ぶ）。
function fakeMenus() {
  const menus = []
  const open = (point, items, { onClose } = {}) => {
    const menu = { point, items, closed: false }
    menu.close = () => {
      if (menu.closed) return
      menu.closed = true
      onClose?.()
    }
    menu.choose = (label) => {
      const item = items.find((it) => it !== '-' && it.label.trim().endsWith(label))
      menu.close()
      item.run()
    }
    menus.push(menu)
  }
  return { menus, open }
}
const nameNode = (name) => headOf(name).querySelector('.tag-name')

test('タグの色：setColors で名前に色を出す。中身が同じ表なら描き直さない。入れ子のタグは親の色を引き継がない', async () => {
  await side.refresh()
  assert.equal(nameNode('仕事').classList.contains('tag-colored'), false)
  side.setColors(tagColorTable({ 仕事: 'red', 読書: 'blue' }))
  assert.equal(nameNode('仕事').className, 'task-section-label tag-name tag-colored tag-color-red')
  assert.equal(nameNode('読書').className, 'task-section-label tag-name tag-colored tag-color-blue')
  assert.equal(nameNode('仕事/会議').classList.contains('tag-colored'), false)
  const before = headOf('仕事')
  side.setColors(tagColorTable({ 読書: 'blue', 仕事: 'red' }))
  assert.equal(headOf('仕事'), before, '同じ中身なら描き直さない')
  // 色だけを変えても（タグの件数などは同じでも）描き直す。
  side.setColors(tagColorTable({ 仕事: 'green', 読書: 'blue' }))
  assert.equal(nameNode('仕事').className.includes('tag-color-green'), true)
  // 読み直しで描き直しても色はそのまま。
  loadTags.set({ ...TAGS, tags: [...TAGS.tags, { name: '新しい', count: 1 }] })
  await side.refresh()
  assert.equal(nameNode('仕事').className.includes('tag-color-green'), true)
  side.setColors(null)
  assert.equal(nameNode('仕事').classList.contains('tag-colored'), false)
})

test('タグの色：右クリックで6色と「色なし」のメニュー。今の色に印。選ぶとタグの名前で onColor を呼ぶ', async () => {
  const m = fakeMenus()
  const chosen = []
  side = make({ openMenu: m.open, onColor: (name, color) => chosen.push([name, color]) })
  await side.refresh()
  side.setColors(tagColorTable({ 仕事: 'red' }))
  let prevented = false
  headOf('仕事').fire('contextmenu', { clientX: 30, clientY: 40, preventDefault: () => (prevented = true) })
  assert.equal(prevented, true)
  assert.equal(m.menus.length, 1)
  const menu = m.menus[0]
  assert.deepEqual(menu.point, { clientX: 30, clientY: 40 })
  assert.deepEqual(menu.items.map((it) => (it === '-' ? '-' : it.label)), ['✓ 赤', '　オレンジ', '　黄', '　緑', '　青', '　紫', '-', '　色なし'])
  assert.equal(side.menuOpen(), true)
  menu.choose('青')
  assert.deepEqual(chosen, [['仕事', 'blue']])
  assert.equal(side.menuOpen(), false)
  // 色のないタグでは「色なし」に印。
  headOf('読書').fire('contextmenu', { clientX: 1, clientY: 1 })
  assert.equal(m.menus[1].items.at(-1).label, '✓ 色なし')
  m.menus[1].choose('色なし')
  assert.deepEqual(chosen.at(-1), ['読書', null])
  // メニューを渡していなければ何もしない（右クリックの既定のメニューのまま）。
  side = make()
  await side.refresh()
  let prevented2 = false
  headOf('仕事').fire('contextmenu', { clientX: 1, clientY: 1, preventDefault: () => (prevented2 = true) })
  assert.equal(prevented2, false)
})

test('タグの色：メニューを開けなかったときは、開いている印を残さない', async () => {
  side = make({ openMenu: () => { throw new Error('no menu') }, onColor: () => {} })
  await side.refresh()
  assert.throws(() => headOf('仕事').fire('contextmenu', { clientX: 1, clientY: 1 }), /no menu/)
  assert.equal(side.menuOpen(), false)
  side.setColors(tagColorTable({ 仕事: 'red' }))
  assert.equal(nameNode('仕事').classList.contains('tag-color-red'), true)
})

test('タグの色：メニューを開いたまま別のタグのメニューを開くと、前のメニューが閉じても開いている間の守りは外れない', async () => {
  // showMenu と同じく、新しいメニューを開くときに前のメニューを閉じる（前の onClose を呼ぶ）まね。
  let current = null
  const opened = []
  const open = (point, items, { onClose } = {}) => {
    const prev = current
    current = null
    prev?.onClose?.()
    current = { items, onClose, close() { if (current === this) { current = null; onClose?.() } } }
    opened.push(current)
  }
  side = make({ openMenu: open, onColor: () => {} })
  loadTags.set({ ...TAGS, loading: true })
  await side.refresh()
  headOf('仕事').fire('contextmenu', { clientX: 0, clientY: 0 })
  const target = headOf('読書')
  target.fire('contextmenu', { clientX: 0, clientY: 0 })
  assert.equal(opened.length, 2)
  assert.equal(side.menuOpen(), true, '前のメニューの onClose で外れない')
  // 開いている間に件数と並びの変わる答えと、色の変更が届いても描き直さない。
  loadTags.set({ tags: [{ name: '読書', count: 9 }, ...TAGS.tags.filter((t) => t.name !== '読書')], truncated: false, loading: true })
  timers.fire()
  await tick()
  await tick()
  side.setColors(tagColorTable({ 仕事: 'blue' }))
  await tick()
  assert.equal(headOf('読書'), target)
  // Escape などで閉じると描き直す。
  opened[1].close()
  assert.equal(side.menuOpen(), false)
  await tick()
  assert.notEqual(headOf('読書'), target)
  assert.equal(nameNode('仕事').classList.contains('tag-color-blue'), true)
})

test('タグの色：キーボードでメニューを開いたとき（位置が 0,0）は、ボタンの下に出す', async () => {
  const m = fakeMenus()
  side = make({ openMenu: m.open, onColor: () => {} })
  await side.refresh()
  const head = headOf('仕事')
  head.getBoundingClientRect = () => ({ left: 12, bottom: 50 })
  head.fire('contextmenu', { clientX: 0, clientY: 0 })
  assert.deepEqual(m.menus[0].point, { clientX: 12, clientY: 52 })
})

test('タグの色：メニューを開いている間は loading の読み直しでも描き直さず、閉じたら描き直す。選んだ相手は開いたときのタグ', async () => {
  const m = fakeMenus()
  const chosen = []
  side = make({ openMenu: m.open, onColor: (name, color) => chosen.push([name, color]) })
  loadTags.set({ ...TAGS, loading: true })
  await side.refresh()
  assert.equal(timers.pending.size, 1)
  const target = headOf('読書')
  target.fire('contextmenu', { clientX: 5, clientY: 5 })
  // 右クリックの contextmenu で、押している間の守り（released）が動いても描き直さない。
  for (const fn of docListeners.contextmenu ?? []) fn({})
  await tick()
  // 読み直しで件数が変わり、並びも変わる（読書が先頭に来る）。
  loadTags.set({ tags: [{ name: '読書', count: 9 }, ...TAGS.tags.filter((t) => t.name !== '読書')], truncated: false, loading: true })
  timers.fire()
  await tick()
  await tick()
  assert.equal(side.tags()[0].name, '読書')
  assert.equal(headOf('読書'), target, 'メニューを開いている間は描き直さない')
  assert.equal(box.querySelector('.task-count') && headOf('読書').querySelector('.task-count').textContent, '2')
  // 選んだら、開いたときのタグ（読書）に色を付ける。閉じたあとに描き直す。
  m.menus[0].choose('緑')
  assert.deepEqual(chosen, [['読書', 'green']])
  await tick()
  assert.notEqual(headOf('読書'), target)
  assert.equal(headOf('読書').querySelector('.task-count').textContent, '9')
  // Escape や外を押して閉じたとき（選ばずに閉じる）も、待っていた描き直しをする。
  const again = headOf('仕事')
  again.fire('contextmenu', { clientX: 5, clientY: 5 })
  loadTags.set({ tags: [{ name: '仕事', count: 20 }, { name: '読書', count: 9 }], truncated: false, loading: false })
  timers.fire()
  await tick()
  await tick()
  assert.equal(headOf('仕事'), again)
  m.menus[1].close()
  await tick()
  assert.equal(headOf('仕事').querySelector('.task-count').textContent, '20')
  assert.equal(chosen.length, 1)
  // メニューを開いている間に色が届いても（左右の枠の片方で変えたとき）、閉じたら色を出す。
  headOf('仕事').fire('contextmenu', { clientX: 5, clientY: 5 })
  side.setColors(tagColorTable({ 仕事: 'purple' }))
  assert.equal(nameNode('仕事').classList.contains('tag-colored'), false)
  m.menus[2].close()
  await tick()
  assert.equal(nameNode('仕事').className.includes('tag-color-purple'), true)
})
