import assert from 'node:assert/strict'
import { test } from 'node:test'

import { TIP_DELAY_MS, setupTips } from '../src/tip.mjs'

// setupTips の動きを、DOM のない環境で確かめるための作り物。
// 札（#tip）の幅は、ブラウザーの position: fixed の箱と同じく、置いた場所から画面の右端までの幅に縮むものとして測る
// （前に右端で出した位置のまま測ると細長くなった不具合を、ここで再現できるように）。
function tipEnv({ width = 900, height = 600, keyDocs = [] } = {}) {
  const handlers = {}
  const timers = new Map()
  let now = 0
  let nextId = 0
  const win = {
    innerWidth: width,
    innerHeight: height,
    setTimeout(fn, ms) { nextId += 1; timers.set(nextId, { fn, at: now + ms }); return nextId },
    clearTimeout(id) { timers.delete(id) },
    addEventListener(type, fn) { (handlers['win:' + type] ??= []).push(fn) },
  }
  const textOf = (node) => node.textContent ?? node.children.map(textOf).join('')
  const make = (tag, props = {}) => {
    const node = {
      tag, attrs: {}, dataset: {}, style: {}, children: [], parent: null, hidden: false, isConnected: true,
      focusVisible: false, isTarget: false, textContent: undefined,
      rect: { left: 0, top: 6, width: 26, height: 26, right: 26, bottom: 32 },
      ...props,
      getAttribute(k) { return this.attrs[k] ?? null },
      setAttribute(k, v) { this.attrs[k] = String(v) },
      append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n) } },
      replaceChildren(...nodes) { this.children = []; this.append(...nodes) },
      contains(other) { for (let n = other; n; n = n.parent) if (n === this) return true; return false },
      closest() { for (let n = this; n; n = n.parent) if (n.isTarget) return n; return null },
      matches(sel) { return sel === ':focus-visible' ? this.focusVisible : false },
      getBoundingClientRect() { return this.rect },
    }
    Object.defineProperty(node, 'offsetWidth', {
      get() {
        const natural = Math.min(280, Math.max(...this.children.map((c) => textOf(c).length)) * 12 + 16)
        return Math.min(natural, win.innerWidth - parseFloat(this.style.left || '0'))
      },
    })
    Object.defineProperty(node, 'offsetHeight', {
      get() {
        const w = this.offsetWidth - 16
        return this.children.reduce((sum, c) => sum + Math.ceil((textOf(c).length * 12) / w) * 18, 8)
      },
    })
    return node
  }
  const body = make('body')
  const doc = { defaultView: win, body, createElement: (tag) => make(tag), addEventListener(type, fn) { (handlers[type] ??= []).push(fn) } }
  const fire = (type, event) => { for (const fn of handlers[type] ?? []) fn(event) }
  const advance = (ms) => {
    now += ms
    for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn() }
  }
  // ボタン（left の位置に幅26px）と、その中の絵。
  const button = (name, left, hint) => {
    const b = make('button', { isTarget: true, rect: { left, top: 6, width: 26, height: 26, right: left + 26, bottom: 32 } })
    b.attrs['aria-label'] = name
    if (hint) b.dataset.hint = hint
    const svg = make('svg')
    b.append(svg)
    body.append(b)
    return { b, svg }
  }
  const outside = make('div')
  body.append(outside)
  let menuOpen = false
  const api = setupTips(doc, { selector: 'button[aria-label]', blocked: () => menuOpen, keyDocs })
  const tip = body.children.find((c) => c.attrs['aria-hidden'] === 'true')
  const lines = () => (tip.hidden ? null : tip.children.map(textOf))
  return { fire, advance, button, outside, tip, lines, api, setMenu: (v) => { menuOpen = v }, win, winHandlers: (type) => handlers['win:' + type] ?? [] }
}

const over = (target) => ({ target, pointerType: 'mouse' })

test('名前の札：マウスを乗せて少し待つと出て、離れると消える。別のボタンへ移ると、そのボタンの札に替わる', () => {
  const env = tipEnv()
  const search = env.button('探す', 50, 'ノートを探す（Cmd+O）')
  const bold = env.button('太字', 200, '太字（Cmd+B）')
  env.fire('pointerover', over(search.svg))
  env.advance(TIP_DELAY_MS - 1)
  assert.equal(env.lines(), null, '待つ前には出ない')
  env.advance(1)
  assert.deepEqual(env.lines(), ['探す', 'ノートを探す（Cmd+O）'])
  // ボタンの中で絵からボタンへ動いても、出たまま。
  env.fire('pointerout', { target: search.svg, relatedTarget: search.b })
  env.fire('pointerover', over(search.b))
  assert.deepEqual(env.lines(), ['探す', 'ノートを探す（Cmd+O）'])
  // 別のボタンへ。
  env.fire('pointerout', { target: search.b, relatedTarget: bold.svg })
  env.fire('pointerover', over(bold.svg))
  assert.equal(env.lines(), null)
  env.advance(TIP_DELAY_MS)
  assert.deepEqual(env.lines(), ['太字（Cmd+B）'])
  env.fire('pointerout', { target: bold.svg, relatedTarget: env.outside })
  env.fire('pointerover', over(env.outside))
  assert.equal(env.lines(), null)
  env.advance(TIP_DELAY_MS)
  assert.equal(env.lines(), null)
})

test('名前の札：右端のボタンのあとで左のボタンに乗せても、札は細長くならず、画面の内側に収まる', () => {
  const env = tipEnv({ width: 900 })
  const theme = env.button('暗い画面にする', 866)
  const search = env.button('探す', 400, 'ノートを探す（Cmd+O）')
  env.fire('pointerover', over(theme.svg))
  env.advance(TIP_DELAY_MS)
  const rightLeft = parseFloat(env.tip.style.left)
  assert.ok(rightLeft + env.tip.offsetWidth <= 900 - 4, '右端の札は内側に寄る')
  env.fire('pointerout', { target: theme.svg, relatedTarget: search.svg })
  env.fire('pointerover', over(search.svg))
  env.advance(TIP_DELAY_MS)
  // 縮む前の幅（いちばん長い行の幅）で測って、ボタンの中央に置く。右端の位置のまま測ると、幅を小さく見積もって中央からずれる。
  const width = Math.min(280, 'ノートを探す（Cmd+O）'.length * 12 + 16)
  assert.equal(env.tip.offsetWidth, width)
  assert.equal(env.tip.offsetHeight, 8 + 18 * 2, '2行に収まる')
  assert.equal(parseFloat(env.tip.style.left), Math.round(400 + 13 - width / 2))
})

test('名前の札：右の枠のように狭い画面でも、札は両端の4pxの内側に置く', () => {
  const env = tipEnv({ width: 320 })
  const close = env.button('右の枠を閉じる', 290)
  env.fire('pointerover', over(close.b))
  env.advance(TIP_DELAY_MS)
  const left = parseFloat(env.tip.style.left)
  assert.ok(left >= 4 && left + env.tip.offsetWidth <= 320 - 4, `${left} + ${env.tip.offsetWidth}`)
})

test('名前の札：押したボタンからマウスが離れるまでと、メニューを開いている間は出さない', () => {
  const env = tipEnv()
  const heading = env.button('見出し', 20, '見出しの大きさ')
  const bold = env.button('太字', 200, '太字（Cmd+B）')
  env.fire('pointerover', over(heading.svg))
  env.advance(TIP_DELAY_MS)
  assert.ok(env.lines())
  // 押すとメニューが開く。押したボタンの中でマウスを動かして止めても出さない。
  env.fire('pointerdown', { target: heading.svg })
  env.setMenu(true)
  assert.equal(env.lines(), null)
  env.fire('pointerout', { target: heading.svg, relatedTarget: heading.b })
  env.fire('pointerover', over(heading.b))
  env.fire('pointerover', over(heading.svg))
  env.advance(TIP_DELAY_MS * 3)
  assert.equal(env.lines(), null)
  // メニューを開いたまま、ほかのボタンに乗せても出さない。
  env.fire('pointerout', { target: heading.svg, relatedTarget: bold.svg })
  env.fire('pointermove', { target: bold.svg, clientX: 210, clientY: 19 })
  env.fire('pointerover', over(bold.svg))
  env.advance(TIP_DELAY_MS)
  assert.equal(env.lines(), null)
  // メニューを閉じて、もう一度乗せ直せば出る。
  env.setMenu(false)
  env.fire('pointerout', { target: bold.svg, relatedTarget: heading.svg })
  env.fire('pointerover', over(heading.svg))
  env.advance(TIP_DELAY_MS)
  assert.deepEqual(env.lines(), ['見出しの大きさ'])
})

test('名前の札：Tab・Shift+Tab で移ったとき（:focus-visible）はすぐ出し、マウスで押したときのフォーカスでは出さない。Esc やフォーカスが外れると消える', () => {
  const env = tipEnv()
  const search = env.button('探す', 50, 'ノートを探す（Cmd+O）')
  const files = env.button('ファイル', 300, 'フォルダーからノートを開く')
  env.fire('keydown', { key: 'Tab' })
  search.b.focusVisible = true
  env.fire('focusin', { target: search.b })
  assert.deepEqual(env.lines(), ['探す', 'ノートを探す（Cmd+O）'])
  // Tab：キーを押した時点で消え、次のボタンのフォーカスで出る。
  env.fire('keydown', { key: 'Tab', shiftKey: true })
  env.fire('focusout', { target: search.b })
  assert.equal(env.lines(), null)
  files.b.focusVisible = true
  env.fire('focusin', { target: files.b })
  assert.deepEqual(env.lines(), ['ファイル', 'フォルダーからノートを開く'])
  env.fire('keydown', { key: 'Escape' })
  assert.equal(env.lines(), null)
  // マウスで押したときのフォーカスでは出さず、押したあとも出っぱなしにならない。
  env.fire('pointerdown', { target: search.svg })
  env.fire('focusin', { target: search.b })
  env.advance(TIP_DELAY_MS * 3)
  assert.equal(env.lines(), null)
})

test('名前の札：キーを押さずにフォーカスだけが外れたとき（ほかの窓や本文へ移ったなど）も消える', () => {
  const env = tipEnv()
  const search = env.button('探す', 50, 'ノートを探す（Cmd+O）')
  env.fire('keydown', { key: 'Tab' })
  search.b.focusVisible = true
  env.fire('focusin', { target: search.b })
  assert.ok(env.lines())
  env.fire('focusout', { target: search.b })
  assert.equal(env.lines(), null)
})

test('名前の札：ダイアログを Esc で閉じてフォーカスがボタンに戻ったときは出さない（ブラウザーは :focus-visible にする）', () => {
  const env = tipEnv()
  const search = env.button('探す', 50, 'ノートを探す（Cmd+O）')
  // マウスで押してダイアログを開き、Esc で閉じる。フォーカスはボタンに戻り、:focus-visible になる。
  env.fire('pointerover', over(search.svg))
  env.fire('pointerdown', { target: search.svg })
  env.fire('pointerout', { target: search.svg, relatedTarget: env.outside })
  env.fire('pointerover', over(env.outside))
  env.fire('keydown', { key: 'Escape' })
  search.b.focusVisible = true
  env.fire('focusin', { target: search.b })
  env.advance(TIP_DELAY_MS * 3)
  assert.equal(env.lines(), null)
  // そのあと Tab で移れば出る。
  env.fire('keydown', { key: 'Tab' })
  env.fire('focusout', { target: search.b })
  env.fire('focusin', { target: search.b })
  assert.deepEqual(env.lines(), ['探す', 'ノートを探す（Cmd+O）'])
})

test('名前の札：メニューを開かないボタン（明るさ、右に分ける）を押したあとも、絵が替わってマウスが乗り直した扱いになっても出さない', () => {
  const env = tipEnv()
  const theme = env.button('暗い画面にする', 866)
  env.fire('pointerover', over(theme.svg))
  env.advance(TIP_DELAY_MS)
  assert.ok(env.lines())
  env.fire('pointerdown', { target: theme.svg })
  assert.equal(env.lines(), null)
  // 押すと絵が差し替わり、新しい絵の上で pointerover が来る。
  const sun = { ...theme.svg }
  sun.parent = theme.b
  theme.b.children = [sun]
  theme.b.attrs['aria-label'] = '明るい画面にする'
  env.fire('pointerover', over(sun))
  env.advance(TIP_DELAY_MS * 3)
  assert.equal(env.lines(), null)
  // ボタンから離れて乗せ直せば、新しい名前で出る。
  env.fire('pointerout', { target: sun, relatedTarget: env.outside })
  env.fire('pointermove', { target: env.outside, clientX: 700, clientY: 300 })
  env.fire('pointerover', over(env.outside))
  env.fire('pointerover', over(sun))
  env.advance(TIP_DELAY_MS)
  assert.deepEqual(env.lines(), ['明るい画面にする'])
})

test('名前の札：マウスをボタンに置いたまま、押して開いたダイアログを Esc で閉じても出さない。ボタンの外へ動かしてから乗せ直せば出る', () => {
  const env = tipEnv()
  const search = env.button('探す', 50, 'ノートを探す（Cmd+O）')
  env.fire('pointerover', over(search.svg))
  env.fire('pointerdown', { target: search.svg })
  // ダイアログがボタンを覆うと、マウスが動いていなくても pointerout が来る（行き先はダイアログ）。
  const dialog = { parent: null }
  env.fire('pointerout', { target: search.svg, relatedTarget: dialog })
  env.fire('pointerover', over(dialog))
  // ダイアログの中で、ボタンの上のままの位置の pointermove が来ても、押した印は消さない。
  env.fire('pointermove', { target: dialog, clientX: 63, clientY: 19 })
  // Esc で閉じると、フォーカスがボタンに戻り（:focus-visible）、マウスの下のボタンに pointerover がもう一度来る。pointermove は来ない。
  env.fire('keydown', { key: 'Escape' })
  search.b.focusVisible = true
  env.fire('focusin', { target: search.b })
  env.fire('pointerout', { target: dialog, relatedTarget: search.svg })
  env.fire('pointerover', over(search.svg))
  env.advance(TIP_DELAY_MS * 3)
  assert.equal(env.lines(), null)
  // ボタンの外へ動かしてから乗せ直せば出る。
  env.fire('pointerout', { target: search.svg, relatedTarget: env.outside })
  env.fire('pointermove', { target: env.outside, clientX: 300, clientY: 300 })
  env.fire('pointerover', over(env.outside))
  env.fire('pointermove', { target: search.svg, clientX: 63, clientY: 19 })
  env.fire('pointerover', over(search.svg))
  env.advance(TIP_DELAY_MS)
  assert.deepEqual(env.lines(), ['探す', 'ノートを探す（Cmd+O）'])
})

test('名前の札：右の枠（iframe）では、左の文書で押した Tab でフォーカスが移ってきたときも、すぐ出す', () => {
  const leftHandlers = {}
  const leftDoc = {
    addEventListener(type, fn) { (leftHandlers[type] ??= []).push(fn) },
    removeEventListener(type, fn) { leftHandlers[type] = (leftHandlers[type] ?? []).filter((f) => f !== fn) },
  }
  const env = tipEnv({ width: 400, keyDocs: [leftDoc] })
  const name = env.button('vault › Notes › 一段下のノート.md', 60)
  // 左の本文で Esc のあと Tab を押すと、keydown は左の文書で起き、フォーカスは右の枠のノートの名前へ移る。
  for (const fn of leftHandlers.keydown) fn({ key: 'Escape' })
  for (const fn of leftHandlers.keydown) fn({ key: 'Tab' })
  name.b.focusVisible = true
  env.fire('focusin', { target: name.b })
  assert.deepEqual(env.lines(), ['vault › Notes › 一段下のノート.md'])
  // 左の文書でほかのキーを押したあとに移ってきたフォーカス（Tab 以外）では出さない。
  env.fire('focusout', { target: name.b })
  for (const fn of leftHandlers.keydown) fn({ key: 'a' })
  env.fire('focusin', { target: name.b })
  assert.equal(env.lines(), null)
  // 右の枠のページが消えるときに、左の文書の見張りを外す。
  for (const fn of env.winHandlers('pagehide')) fn({})
  assert.equal((leftHandlers.keydown ?? []).length, 0)
})
