import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { language, setLanguage, t } from '../src/i18n/index.mjs'
import { createTaskSide } from '../src/task-side.mjs'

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

const task = (title, props = {}) => ({ path: `Tasks/${title}.md`, title, status: '未着手', start: '', due: '', parentTitle: '', parentPath: null, ...props })
const TASKS = [
  task('明日', { due: '2026-11-25' }),
  task('月末', { due: '2026-11-30' }),
  task('来月', { due: '2026-12-15' }),
  task('いつか'),
  task('済み', { status: '完了' }),
  task('外れた', { due: '2026-11-26', unlinked: true }),
]

let box
let store
let opened
let trashed
let day
let side
const make = (extra = {}) =>
  createTaskSide({
    box,
    store,
    keyOf: (name) => `${name}:v`,
    today: () => day,
    onOpen: (path) => opened.push(path),
    onTrash: (path) => trashed.push(path),
    onCreate: () => {},
    ...extra,
  })
beforeEach(() => {
  document.activeElement = null
  box = new FakeElement('section')
  store = memoryStore()
  opened = []
  trashed = []
  day = '2026-11-24'
  side = make()
})

const head = (key) => box.querySelector(`[data-key="${key}"]`)
const namesIn = (key) => box.querySelector(`.task-side-${key}`).querySelectorAll('.task-open').map((n) => n.textContent)
const load = (data) => async () => data
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test('区分は直近・今週・今月・来月以降・期日なし・完了・リンクが外れたタスクの順。始めは直近・今週・今月・期日なしを開き、ほかは件数だけ', async () => {
  await side.refresh(load({ tasks: TASKS }))
  const keys = box.querySelectorAll('.task-section-head').map((n) => n.dataset.key)
  assert.deepEqual(keys, ['soon', 'week', 'month', 'later', 'none', 'done', 'unlinked'])
  for (const key of ['soon', 'week', 'month', 'none']) assert.equal(head(key).getAttribute('aria-expanded'), 'true', key)
  for (const key of ['later', 'done', 'unlinked']) assert.equal(head(key).getAttribute('aria-expanded'), 'false', key)
  assert.deepEqual(namesIn('soon'), ['明日', '外れた'])
  // 11-30 は次の週（11-24 の週は 11-23〜11-29）。
  assert.match(head('week').textContent, /今週2/)
  assert.match(head('month').textContent, /今月3/)
  assert.match(head('later').textContent, /来月以降1/)
  assert.match(head('none').textContent, /期日なし1/)
  assert.match(head('done').textContent, /完了1/)
  assert.match(head('unlinked').textContent, /リンクが外れたタスク1/)
  // 出ているタスクは、開いている直近2・今週2・今月3・期日なし1の分だけ。
  assert.equal(box.querySelectorAll('.task-item').length, 8)
  assert.deepEqual(namesIn('none'), ['いつか'])
})

test('完了がなければ「完了」の区分は出さない。ほかの区分は0件でも出す', async () => {
  await side.refresh(load({ tasks: [task('いつか')] }))
  const keys = box.querySelectorAll('.task-section-head').map((n) => n.dataset.key)
  assert.deepEqual(keys, ['soon', 'week', 'month', 'later', 'none', 'unlinked'])
  assert.equal(box.querySelector('.task-side-soon').querySelector('.task-empty').textContent, 'ありません')
})

test('タスクが1件もないときだけ、作り方の一言を出す（ボタンの名前は「タスクにする」）', async () => {
  await side.refresh(load({ tasks: [] }))
  const howTo = box.querySelector('.task-side-howto')
  assert.ok(howTo)
  // 0件のあいだは案内だけを出し、「直近 0 ありません」などの空の区分は並べない（0.1.16）。
  assert.equal(box.querySelectorAll('.task-side-fold').length, 0)
  assert.equal(box.querySelectorAll('.task-empty').length, 1)
  // 書式の段のボタンと、右クリックのメニューの名前と同じ言葉で書く。
  assert.ok(howTo.textContent.includes(`「${t('html.tool-maketask.label')}」`))
  assert.ok(howTo.textContent.includes(`「${t('main.menu.makeTask')}」`))
  // ボタンは書式の段にあり、名前が出ないアイコンだけなので、段とアイコンの印を書く（0.1.15）。段は幅で折り返すので、位置では書かない。
  assert.ok(howTo.textContent.includes('書式のボタンの段'))
  assert.ok(howTo.textContent.includes('クリップボードに＋が付いたアイコン'))
  // 押すと何が起きるか（その行がタスクになる）と、ノートに書いたチェックボックスの行は並ばないことも書く
  assert.ok(howTo.textContent.includes('その行がタスクになって'))
  assert.ok(howTo.textContent.includes('チェックボックスの行（- [ ]）は、ここには並びません'))
  const before = language()
  try {
    setLanguage('en')
    const en = t('task-side.howTo')
    assert.ok(en.includes('“Make task”'))
    assert.ok(en.includes('make it a task'))
    assert.ok(en.includes('clipboard-with-plus icon in the formatting toolbar'))
    assert.ok(en.includes('Checkbox lines in notes (- [ ]) aren’t listed here'))
  } finally {
    setLanguage(before)
  }
  await side.refresh(load({ tasks: [task('いつか')] }))
  assert.equal(box.querySelector('.task-side-howto'), null)
  assert.deepEqual(box.querySelectorAll('.task-section-head').map((n) => n.dataset.key), ['soon', 'week', 'month', 'later', 'none', 'unlinked'])
})

test('期日なしの完了も、来月以降の完了も「完了」に入る', async () => {
  await side.refresh(load({ tasks: [task('期日なし済み', { status: '完了' }), task('来年済み', { due: '2027-05-01', status: '完了' })] }))
  head('done').click()
  assert.deepEqual(namesIn('done'), ['来年済み', '期日なし済み'])
  assert.match(head('later').textContent, /来月以降0/)
})

test('区分の開閉を覚え、作り直しても残る。0.1.4 の形（{ done, unlinked }）も読む', async () => {
  store.set('task-side-folds:v', { done: true, unlinked: true })
  await side.refresh(load({ tasks: TASKS }))
  assert.equal(head('done').getAttribute('aria-expanded'), 'true')
  assert.equal(head('unlinked').getAttribute('aria-expanded'), 'true')
  assert.equal(head('soon').getAttribute('aria-expanded'), 'true')
  head('later').click()
  assert.equal(head('later').getAttribute('aria-expanded'), 'true')
  assert.equal(head('later').focused, true)
  assert.deepEqual(namesIn('later'), ['来月'])
  head('soon').click()
  assert.deepEqual(store.get('task-side-folds:v'), { soon: false, week: true, month: true, later: true, none: true, done: true, unlinked: true })
  const box2 = new FakeElement('section')
  const side2 = createTaskSide({ box: box2, store, keyOf: (name) => `${name}:v`, today: () => day, onOpen() {}, onTrash() {}, onCreate() {} })
  await side2.refresh(load({ tasks: TASKS }))
  assert.equal(box2.querySelector('[data-key="later"]').getAttribute('aria-expanded'), 'true')
  assert.equal(box2.querySelector('[data-key="soon"]').getAttribute('aria-expanded'), 'false')
})

test('タスクの名前を押すと開く。リンクが外れたタスクの「ゴミ箱へ」', async () => {
  await side.refresh(load({ tasks: TASKS }))
  box.querySelector('.task-side-soon').querySelector('.task-open').click()
  assert.deepEqual(opened, ['Tasks/明日.md'])
  head('unlinked').click()
  box.querySelector('.task-trash').click()
  assert.deepEqual(trashed, ['Tasks/外れた.md'])
})

test('基準は今日。日付が変わったら、同じ一覧でも今日で区分けし直して描き直す', async () => {
  await side.refresh(load({ tasks: TASKS }))
  const before = head('soon')
  side.draw()
  assert.equal(head('soon'), before, '中身も日付も同じなら描き直さない')
  day = '2026-11-29'
  side.draw()
  assert.notEqual(head('soon'), before)
  assert.deepEqual(namesIn('soon'), ['明日', '外れた', '月末'])
  day = '2026-12-01'
  await side.refresh(load({ tasks: TASKS }))
  // 12月になると「来月」は今月に入り、来月以降から外れる。
  assert.match(head('later').textContent, /来月以降0/)
  assert.match(head('month').textContent, /今月1/)
})

test('隠しているときは読み込まず描かない', async () => {
  box.hidden = true
  let called = 0
  await side.refresh(async () => {
    called++
    return { tasks: TASKS }
  })
  assert.equal(called, 0)
  assert.equal(box.children.length, 0)
})

test('読めなかったら、前の一覧があればそのまま残す。なければそう書く', async () => {
  await side.refresh(async () => {
    throw new Error('x')
  })
  assert.match(box.textContent, /タスクの一覧を読めませんでした/)
  await side.refresh(load({ tasks: TASKS }))
  await side.refresh(async () => {
    throw new Error('x')
  })
  assert.deepEqual(namesIn('soon'), ['明日', '外れた'])
})

test('古い返事は捨てる（あとから頼んだものを描く）', async () => {
  let releaseOld
  const old = side.refresh(() => new Promise((resolve) => (releaseOld = () => resolve({ tasks: [task('古い', { due: '2026-11-24' })] }))))
  await side.refresh(load({ tasks: TASKS }))
  releaseOld()
  await old
  assert.deepEqual(namesIn('soon'), ['明日', '外れた'])
})

test('一覧が途中までのときは、頭に一言出す', async () => {
  await side.refresh(load({ tasks: TASKS, truncated: true }))
  assert.ok(box.querySelectorAll('.task-panel-note').length === 1)
  await side.refresh(load({ tasks: TASKS }))
  assert.equal(box.querySelector('.task-panel-note'), null)
})

// ---- 「直近 □ 日」の欄（段階1-F でパネルに置き、0.1.5 H でサイドバーの「直近」の見出しへ移した） ----

const SOON = [task('3日後', { due: '2026-11-27' }), task('5日後', { due: '2026-11-29' }), task('6日後', { due: '2026-11-30' })]
const soonNames = () => namesIn('soon')
const field = () => head('soon-days')
// Enter で確定したときと同じ（欄にフォーカスがあるまま change が来る）。
const commit = (value) => {
  field().focus()
  field().value = value
  field().fire('change')
}
const withSave = (onSoonDays) => make({ onSoonDays })

test('欄は「直近」の見出しの行にあり、開閉のボタンの中にはない。直近をたたんでも欄は出る', async () => {
  await side.refresh(load({ tasks: SOON }))
  assert.ok(field())
  assert.equal(head('soon').querySelector('[data-key="soon-days"]'), null)
  assert.ok(box.querySelector('.task-side-soon').querySelector('[data-key="soon-days"]'))
  head('soon').click()
  assert.ok(field())
  assert.match(head('soon').textContent, /直近1/)
})

test('日数は一覧に添えて届いた値で区分ける。ない・使えないときは3', async () => {
  await side.refresh(load({ tasks: SOON }))
  assert.equal(field().value, '3')
  assert.deepEqual(soonNames(), ['3日後'])
  await side.refresh(load({ tasks: SOON, soonDays: 5 }))
  assert.equal(field().value, '5')
  assert.deepEqual(soonNames(), ['3日後', '5日後'])
  // 値を持たない返事では、今の日数のまま。
  await side.refresh(load({ tasks: SOON }))
  assert.deepEqual(soonNames(), ['3日後', '5日後'])
  await side.refresh(load({ tasks: SOON, soonDays: 99 }))
  assert.equal(field().value, '3')
  assert.deepEqual(soonNames(), ['3日後'])
})

test('欄の数を変えると、すぐ区分けし直し、保存を頼み、欄にフォーカスを戻す', async () => {
  const saved = []
  side = withSave(async (days) => saved.push(days) > 0)
  await side.refresh(load({ tasks: SOON }))
  commit('6')
  assert.deepEqual(soonNames(), ['3日後', '5日後', '6日後'])
  assert.equal(field().value, '6')
  assert.equal(field().focused, true)
  await tick()
  assert.deepEqual(saved, [6])
  assert.equal(side.soonDays(), 6)
  assert.equal(box.querySelector('.task-soon-note'), null)
  // 同じ数のままなら頼まない。
  commit('6')
  await tick()
  assert.deepEqual(saved, [6])
})

test('保存できなければ元の日数に戻し、知らせを出す。一覧は消えない', async () => {
  for (const fail of [async () => false, async () => { throw new Error('net') }]) {
    box = new FakeElement('section')
    side = withSave(fail)
    await side.refresh(load({ tasks: SOON, soonDays: 3 }))
    commit('5')
    assert.deepEqual(soonNames(), ['3日後', '5日後'])
    await tick()
    assert.equal(field().value, '3')
    assert.deepEqual(soonNames(), ['3日後'])
    assert.equal(box.querySelector('.task-soon-note').textContent, '日数を保存できませんでした。元の日数に戻しました')
  }
})

test('使えない数（範囲の外・小数・空）は頼まずに元に戻し、知らせを出す', async () => {
  const saved = []
  side = withSave(async (days) => saved.push(days) > 0)
  await side.refresh(load({ tasks: SOON, soonDays: 4 }))
  for (const bad of ['32', '-1', '2.5', '', 'abc']) {
    commit(bad)
    assert.equal(field().value, '4', bad)
    assert.match(box.querySelector('.task-soon-note').textContent, /0から31までの数で入れてください/)
  }
  await tick()
  assert.deepEqual(saved, [])
  // 使える数に直すと、知らせは消える。
  commit('0')
  assert.equal(box.querySelector('.task-soon-note'), null)
  assert.deepEqual(soonNames(), [])
})

test('保存より前に頼んだ一覧の返事が遅れて来ても、変えた日数は戻らない', async () => {
  let finishSave
  side = withSave(() => new Promise((resolve) => { finishSave = resolve }))
  await side.refresh(load({ tasks: SOON, soonDays: 3 }))
  let answer
  const pending = side.refresh(() => new Promise((resolve) => { answer = resolve }))
  commit('6')
  answer({ tasks: SOON, soonDays: 3 })
  await pending
  assert.equal(field().value, '6')
  finishSave(true)
  await tick()
  // 保存のあとに頼んだ返事の日数は使う。
  await side.refresh(load({ tasks: SOON, soonDays: 6 }))
  assert.deepEqual(soonNames(), ['3日後', '5日後', '6日後'])
  await side.refresh(load({ tasks: SOON, soonDays: 2 }))
  assert.equal(field().value, '2')
  // 確定したあとフォーカスが欄に残っていても、届いた日数を見せる（フォーカスはそのまま）。
  assert.equal(field().focused, true)
})

test('欄に打っている途中に読み直しで中身が変わっても、打った数とフォーカスは残る', async () => {
  side = withSave(async () => true)
  await side.refresh(load({ tasks: SOON, soonDays: 3 }))
  field().focus()
  field().value = '1'
  await side.refresh(load({ tasks: [...SOON, task('増えた', { due: '2026-11-25' })], soonDays: 3 }))
  assert.deepEqual(soonNames(), ['増えた', '3日後'])
  assert.equal(field().value, '1')
  assert.equal(field().focused, true)
  assert.equal(document.activeElement, field())
})

test('欄の外へ出て確定したとき（ほかを押した・Tab）は、フォーカスを欄に戻さず、移り終えてから描き直す', async () => {
  const saved = []
  side = withSave(async (days) => saved.push(days) > 0)
  await side.refresh(load({ tasks: SOON, soonDays: 3 }))
  const outside = new FakeElement('div')
  field().value = '5'
  outside.focus()
  field().fire('change')
  await tick()
  assert.deepEqual(soonNames(), ['3日後', '5日後'])
  assert.equal(document.activeElement, outside)
  assert.equal(field().focused, false)
  assert.deepEqual(saved, [5])
  // Tab で見出しへ移った：描き直したあとも、その見出しにフォーカスを戻す。
  field().value = '6'
  head('week').focus()
  field().fire('change')
  await tick()
  assert.deepEqual(soonNames(), ['3日後', '5日後', '6日後'])
  assert.equal(document.activeElement, head('week'))
})

test('サイドバーの中でボタンを押している間は描き直さず、離したあとに描き直す（クリックが消えないように）', async () => {
  side = withSave(async () => true)
  await side.refresh(load({ tasks: SOON, soonDays: 3 }))
  const weekHead = head('week')
  field().value = '6'
  box.fire('pointerdown', { button: 0 })
  weekHead.focus()
  field().fire('change')
  await tick()
  // まだ押している：見出しは入れ替わっていない。
  assert.equal(head('week'), weekHead)
  // 押している間に届いた読み直しでも入れ替えない。
  await side.refresh(load({ tasks: [...SOON, task('増えた', { due: '2026-11-25' })] }))
  assert.equal(head('week'), weekHead)
  // 押したボタンのクリックで描き直す（新しい日数と一覧で区分ける）。
  release()
  weekHead.click()
  // 今週は始め開いているので、押すとたたまれる。
  assert.equal(head('week').getAttribute('aria-expanded'), 'false')
  assert.deepEqual(soonNames(), ['増えた', '3日後', '5日後', '6日後'])
})

test('押して離しただけ（クリックで描き直さなかった）とき・押す操作がやめになったときは、そのあとに描き直す', async () => {
  for (const type of ['pointerup', 'pointercancel']) {
    box = new FakeElement('section')
    side = make()
    await side.refresh(load({ tasks: SOON }))
    box.fire('pointerdown', { button: 0 })
    await side.refresh(load({ tasks: [...SOON, task('増えた', { due: '2026-11-25' })] }))
    assert.deepEqual(soonNames(), ['3日後'], type)
    release(type)
    await tick()
    assert.deepEqual(soonNames(), ['増えた', '3日後'], type)
  }
})

test('右クリックなど左ボタン以外で押したときは、押している間の印を付けず、描き直しを止めない', async () => {
  await side.refresh(load({ tasks: SOON }))
  for (const button of [1, 2, undefined]) {
    box.fire('pointerdown', { button })
    await side.refresh(load({ tasks: [...SOON, task(`増えた${button}`, { due: '2026-11-25' })] }))
    assert.deepEqual(soonNames(), [`増えた${button}`, '3日後'], String(button))
  }
})

test('左ボタンで押したまま、右クリックのメニューが開いた・窓のフォーカスが外れた・画面が隠れたときも、押している間を終えて描き直す', async () => {
  const ends = [['contextmenu', () => release('contextmenu')], ['blur', blurWindow], ['visibilitychange', () => release('visibilitychange')]]
  for (const [name, end] of ends) {
    box = new FakeElement('section')
    side = make()
    await side.refresh(load({ tasks: SOON }))
    box.fire('pointerdown', { button: 0 })
    await side.refresh(load({ tasks: [...SOON, task('増えた', { due: '2026-11-25' })] }))
    assert.deepEqual(soonNames(), ['3日後'], name)
    end()
    await tick()
    assert.deepEqual(soonNames(), ['増えた', '3日後'], name)
    // 印が外れたので、そのあとの読み直しもすぐ描く。
    await side.refresh(load({ tasks: [...SOON, task('また', { due: '2026-11-24' })] }))
    assert.deepEqual(soonNames(), ['また', '3日後'], name)
  }
})

test('期日を過ぎた未完了のタスクは、期日のあとに「期日超過」と文字でも出す。これからのもの・完了したものには付けない', async () => {
  await side.refresh(load({ tasks: [task('遅れ', { due: '2026-11-10' }), task('明日', { due: '2026-11-25' }), task('済み', { due: '2026-11-10', status: '完了' })] }))
  const dues = (key) => box.querySelector(`.task-side-${key}`).querySelectorAll('.task-due')
  assert.deepEqual(namesIn('soon'), ['遅れ', '明日'])
  assert.deepEqual(dues('soon').map((n) => n.textContent), ['11/10 期日超過', '11/25'])
  assert.deepEqual(dues('soon').map((n) => n.classList.contains('task-overdue')), [true, false])
  head('done').click()
  assert.deepEqual(dues('done').map((n) => n.textContent), ['11/10'])
})


// ---- 親子の字下げ（0.1.5 I）----
const kidOf = (title, parent, props = {}) => task(title, { parentPath: `Tasks/${parent}.md`, parentTitle: parent, ...props })
const rowsIn = (key) =>
  box
    .querySelector(`.task-side-${key}`)
    .querySelectorAll('.task-item')
    .map((n) => {
      const depth = (n.className.match(/task-depth-(\d)/) ?? [0, 0])[1]
      return `${depth}:${n.querySelector('.task-open').textContent}${n.classList.contains('task-ghost') ? '（薄）' : ''}`
    })

test('サブタスクは親の下に字下げして出し、「親：…」の文字は出さない', async () => {
  await side.refresh(load({ tasks: [task('親', { due: '2026-11-25' }), kidOf('子', '親', { due: '2026-11-26' }), kidOf('孫', '子', { due: '2026-11-26' })] }))
  assert.deepEqual(rowsIn('soon'), ['0:親', '1:子', '2:孫'])
  assert.doesNotMatch(box.textContent, /親：/)
  assert.equal(box.querySelector('.task-parent'), null)
  assert.match(head('soon').textContent, /直近3/)
})

test('親が別の区分なら薄い行で出す。件数に数えず、押すと親が開く。「リンクが外れたタスク」でも薄い行に「ゴミ箱へ」は出さない', async () => {
  const tasks = [task('親', { due: '2026-12-20' }), kidOf('子', '親', { due: '2026-11-25', unlinked: true })]
  store.set('task-side-folds:v', { unlinked: true })
  await side.refresh(load({ tasks }))
  assert.deepEqual(rowsIn('soon'), ['0:親（薄）', '1:子'])
  assert.match(head('soon').textContent, /直近1/)
  const ghost = box.querySelector('.task-side-soon').querySelector('.task-ghost')
  assert.ok(ghost.title)
  // 名前のボタンにも、ノートの場所と並べて薄い行の説明を出す（ボタンの title が li の title を隠すため）。読み上げにも添える。
  const ghostOpen = ghost.querySelector('.task-open')
  assert.match(ghostOpen.title, /^Tasks\/親\.md\n/)
  assert.match(ghostOpen.title, /区分には入っていない親のタスク/)
  assert.match(ghostOpen.getAttribute('aria-label'), /^親（.*区分には入っていない親のタスク.*）$/)
  // ふつうの行のボタンは、ノートの場所だけで、読み上げの言葉は足さない。
  const plainOpen = box
    .querySelector('.task-side-soon')
    .querySelectorAll('.task-item')
    .find((n) => !n.classList.contains('task-ghost'))
    .querySelector('.task-open')
  assert.equal(plainOpen.title, 'Tasks/子.md')
  assert.equal(plainOpen.getAttribute('aria-label'), null)
  ghost.querySelector('.task-open').click()
  assert.deepEqual(opened, ['Tasks/親.md'])
  assert.deepEqual(rowsIn('unlinked'), ['0:親（薄）', '1:子'])
  assert.match(head('unlinked').textContent, /リンクが外れたタスク1/)
  const trashes = box.querySelector('.task-side-unlinked').querySelectorAll('.task-trash')
  assert.equal(trashes.length, 1)
  trashes[0].click()
  assert.deepEqual(trashed, ['Tasks/子.md'])
})

test('字下げのクラスは4段で止める（5段より深いものも4段と同じ幅）', async () => {
  const tasks = [task('t0')]
  for (let i = 1; i <= 6; i++) tasks.push(kidOf(`t${i}`, `t${i - 1}`))
  await side.refresh(load({ tasks }))
  assert.deepEqual(rowsIn('none'), ['0:t0', '1:t1', '2:t2', '3:t3', '4:t4', '4:t5', '4:t6'])
})

test('親が完了なら、子の区分に薄い行で出て、「完了」では親がふつうの行。親をゴミ箱へ移した子は一番上の段', async () => {
  store.set('task-side-folds:v', { done: true })
  await side.refresh(load({ tasks: [task('親', { status: '完了' }), kidOf('子', '親'), task('捨てた親の子', { parentTitle: '捨てた親' })] }))
  assert.deepEqual(rowsIn('none'), ['0:親（薄）', '1:子', '0:捨てた親の子'])
  assert.match(head('none').textContent, /期日なし2/)
  assert.deepEqual(rowsIn('done'), ['0:親'])
})

test('行のチェックボックス（K3）：完了の行は入っている。押すと onCheck(path, 押したあとの状態)。キーで戻れるよう data-key を持つ', async () => {
  const checks = []
  side = make({ onCheck: (path, done) => checks.push([path, done]) })
  await side.refresh(load({ tasks: TASKS }))
  head('done').click()
  const boxOf = (title) => box.querySelector(`[data-key="check:${encodeURIComponent(`Tasks/${title}.md`)}"]`)
  assert.equal(boxOf('済み').checked, true)
  assert.equal(boxOf('明日').checked, false)
  assert.equal(boxOf('明日').getAttribute('aria-label'), '「明日」を完了にする')
  assert.equal(boxOf('済み').getAttribute('aria-label'), '「済み」の完了を外す')
  const tomorrow = boxOf('明日')
  tomorrow.checked = true
  tomorrow.fire('change')
  assert.deepEqual(checks, [['Tasks/明日.md', true]])
  // 押したあとの見た目は一覧から決めるので、チェックボックスそのものは一覧の状態に戻しておく。
  assert.equal(tomorrow.checked, false)
  // onCheck を渡さなければ、チェックボックスは出さない（今までどおり）。
  side = make()
  await side.refresh(load({ tasks: TASKS }))
  assert.equal(box.querySelectorAll('.task-check').length, 0)
})

test('update：押してすぐ変えた一覧を描く。start：頼む前に呼び、返事を渡す。読めなければ前の一覧を残す', async () => {
  side = make({ onCheck() {} })
  const finish = side.start()
  finish({ tasks: TASKS })
  assert.equal(box.querySelectorAll('.task-item').length, 8)
  side.update({ tasks: TASKS.map((t) => (t.title === '明日' ? { ...t, status: '完了' } : t)) })
  assert.deepEqual(namesIn('soon'), ['外れた'])
  side.start()(null)
  assert.deepEqual(namesIn('soon'), ['外れた'])
  // サイドバーを隠している間も受け取り、出したときに描く。
  box.hidden = true
  side.start()({ tasks: TASKS })
  box.hidden = false
  side.draw()
  assert.deepEqual(namesIn('soon'), ['明日', '外れた'])
})
