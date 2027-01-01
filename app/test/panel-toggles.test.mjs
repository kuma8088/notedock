import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { PANEL_OF_TOGGLE, createSideColumn, watchPanelToggles } from '../src/panel-toggles.mjs'

const read = (file) => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const html = read('public/index.html')
const tagOf = (id) => html.match(new RegExp(`<[a-z]+ id="${id}"[^>]*>`))[0]
const hiddenAtFirst = (panel) => / hidden[ >]/.test(tagOf(panel))

// hidden を変えると、見張りを呼ぶだけの偽の部品。
function fakePage() {
  const parts = {}
  const $ = (id) => parts[id]
  for (const [toggle, panel] of Object.entries(PANEL_OF_TOGGLE)) {
    parts[toggle] = { pressed: null, setAttribute(name, value) { if (name === 'aria-pressed') this.pressed = value } }
    let hidden = hiddenAtFirst(panel)
    const watchers = []
    parts[panel] = {
      watchers,
      get hidden() { return hidden },
      set hidden(value) { hidden = value; for (const call of watchers) call() },
    }
  }
  class Observer {
    constructor(call) { this.call = call }
    observe(target, options) {
      assert.deepEqual(options, { attributes: true, attributeFilter: ['hidden'] })
      target.watchers.push(this.call)
    }
  }
  parts['toggle-side'] = { dataset: { hint: 'いつもの説明' }, disabled: null, pressed: null, setAttribute(name, value) { if (name === 'aria-pressed') this.pressed = value } }
  const pressed = () => Object.keys(PANEL_OF_TOGGLE).filter((toggle) => $(toggle).pressed === 'true')
  return { $, Observer, pressed }
}

test('出し入れするボタン：始めた直後から、出ているパネルのボタンだけがオン', () => {
  const { $, Observer, pressed } = fakePage()
  $('files').hidden = false
  watchPanelToggles($, Observer)
  assert.deepEqual(pressed(), ['toggle-calendar', 'toggle-files'])
  for (const toggle of Object.keys(PANEL_OF_TOGGLE)) assert.match($(toggle).pressed, /^(true|false)$/, toggle)
})

test('出し入れするボタン：どの道でパネルを出し入れしても、そのパネルのボタンだけが変わる', () => {
  const { $, Observer, pressed } = fakePage()
  watchPanelToggles($, Observer)
  $('calendar').hidden = true
  assert.deepEqual(pressed(), [])
  for (const [toggle, panel] of Object.entries(PANEL_OF_TOGGLE)) {
    $(panel).hidden = false
    assert.deepEqual(pressed(), [toggle])
    $(panel).hidden = true
    assert.deepEqual(pressed(), [])
  }
})

test('出し入れするボタン：index.html の初めの値はパネルの hidden と合い、main.mjs は見張りを始める', () => {
  for (const [toggle, panel] of Object.entries(PANEL_OF_TOGGLE)) {
    assert.ok(tagOf(toggle).includes(`aria-pressed="${!hiddenAtFirst(panel)}"`), toggle)
  }
  assert.ok(tagOf('toggle-split').includes('aria-pressed="false"'))
  assert.match(read('src/main.mjs'), /^watchPanelToggles\(\$\)$/m)
})

test('出し入れするボタン：オンの色は、同じ強さの hover より後ろに置き、「編集」と「ソース」には当てない', () => {
  const css = read('src/style.css')
  const on = css.indexOf("#bar > button[aria-pressed='true'] {\n  background: color-mix(in srgb, var(--accent) 20%, var(--bg));\n  border-color: var(--accent);\n  color: var(--accent);\n}")
  assert.ok(on > css.indexOf('#bar button:hover,') && css.includes('#bar button:hover,'))
  const bar = html.slice(html.indexOf('<header id="bar">'), html.indexOf('</header>'))
  assert.deepEqual([...bar.matchAll(/<button id="([\w-]+)"[^>]*aria-pressed=/g)].map((m) => m[1]), [...Object.keys(PANEL_OF_TOGGLE), 'toggle-split', 'toggle-side'])
})

// 右の列（A-004 log-096）。press に渡す show は、main.mjs の showCalendar などと同じく、渡された値で出し入れする。
function fakeSide(off = false) {
  const page = fakePage()
  const classes = new Set()
  const body = { classList: { toggle(name, on) { if (on) classes.add(name); else classes.delete(name) } } }
  const saved = []
  watchPanelToggles(page.$, page.Observer)
  const side = createSideColumn(page.$, { body, off, emptyHint: '押せない理由', onChange: (value) => saved.push(value), Observer: page.Observer })
  const press = (panel) => side.press(panel, (show) => { page.$(panel).hidden = !show })
  const state = () => ({ off: classes.has('side-off'), pressed: page.$('toggle-side').pressed, disabled: page.$('toggle-side').disabled })
  return { ...page, side, press, state, saved }
}
const SHOWN = { off: false, pressed: 'true', disabled: false }
const HIDDEN = { off: true, pressed: 'false', disabled: false }

test('右の列：隠しても戻しても、パネルの hidden と6つのボタンのオンは変わらない。隠したかは onChange で伝える', () => {
  const { $, side, state, pressed, saved } = fakeSide()
  $('files').hidden = false
  assert.deepEqual(state(), SHOWN)
  side.toggle()
  assert.deepEqual(state(), HIDDEN)
  assert.deepEqual(pressed(), ['toggle-calendar', 'toggle-files'])
  side.toggle()
  assert.deepEqual(state(), SHOWN)
  assert.deepEqual(pressed(), ['toggle-calendar', 'toggle-files'])
  assert.deepEqual(saved, [true, false])
})

test('右の列：隠したまま始められる。隠しているあいだに自動でパネルが出ても、列は戻さない', () => {
  const { $, state, saved } = fakeSide(true)
  assert.deepEqual(state(), HIDDEN)
  $('files').hidden = false
  assert.deepEqual(state(), HIDDEN)
  assert.deepEqual(saved, [])
})

test('右の列：隠したままパネルのボタンを押すと列が戻る。オンのパネルはオフにせず、オフのパネルは出す', () => {
  for (const panel of Object.values(PANEL_OF_TOGGLE)) {
    for (const hidden of [false, true]) {
      const { $, press, state, saved } = fakeSide(true)
      $(panel).hidden = hidden
      press(panel)
      assert.equal($(panel).hidden, false, `${panel} ${hidden}`)
      assert.deepEqual(state(), SHOWN)
      assert.deepEqual(saved, [false])
      // 列が出ていれば、今までどおり出し入れする。
      press(panel)
      assert.equal($(panel).hidden, true)
    }
  }
})

test('右の列：パネルが全部オフなら押せない。目次だけでも出ていれば押せる', () => {
  const { $, state } = fakeSide()
  $('calendar').hidden = true
  assert.deepEqual(state(), { off: false, pressed: 'false', disabled: true })
  assert.equal($('toggle-side').dataset.hint, '押せない理由')
  $('outline').hidden = false
  assert.deepEqual(state(), SHOWN)
  assert.equal($('toggle-side').dataset.hint, 'いつもの説明')
})

test('右の列：main.mjs のつなぎと style.css', () => {
  const main = read('src/main.mjs')
  for (const [toggle, panel] of Object.entries(PANEL_OF_TOGGLE)) {
    assert.match(main, new RegExp(`\\$\\('${toggle}'\\)\\.addEventListener\\('click', \\(\\) => sideColumn\\.press\\('${panel}', \\w+\\)\\)`), toggle)
  }
  assert.match(main, /off: storage\.get\('side-off', false\) === true,/)
  assert.match(main, /panelMemory\.set\('side-off', off\)\n\s*syncChatSide\(\)/)
  assert.match(main, /!column\.hidden && !sideColumn\.isOff\(\)/)
  // パンくずのフォルダーを押したときは、人が一覧を頼んだので列を戻す。自動で出す道（showFiles など）では戻さない。
  assert.match(main, /sideColumn\.bring\(\)\n\s*showFiles\(true\)\n\s*renderFiles\(\)/)
  assert.equal(main.match(/sideColumn\.bring\(/g).length, 1)
  assert.match(main, /\$\('toggle-side'\)\.addEventListener\('click', sideColumn\.toggle\)/)
  assert.match(main, /^  syncChatSide = syncSide$/m)
  assert.match(main, /emptyHint: t\('main\.side\.empty'\)/)
  const css = read('src/style.css')
  assert.match(css, /#toggle-side:disabled \{ opacity: 0\.35; cursor: default; \}/)
  assert.match(css, /#toggle-side:disabled:hover \{ background: var\(--surface\); \}/)
  // 中の部品を visible にすると、隠した列の中でそれだけが見えてしまう。
  assert.doesNotMatch(css, /visibility: visible;/)
  assert.match(css, /\.files-row:hover \.files-more,\n\.files-row:focus-visible \.files-more \{ visibility: inherit; \}/)
  assert.match(css, /body\.side-off #side,\nbody\.side-off #outline \{\n  position: absolute;[^}]*visibility: hidden;/)
  assert.equal(css.match(/^ *body:not\(\.side-off\) #layout:has\(> #(side|outline):not\(\[hidden\]\)\) > #side-resize/gm).length, 2)
  assert.equal(css.match(/^ *body:not\(\[data-pane='right'\], \.side-off\) #layout:has\(/gm).length, 2)
})
