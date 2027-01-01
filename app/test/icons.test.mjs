import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import mainTable from '../src/i18n/main.mjs'
import { ICONS, labelButton, setIcon, showHeadingButton, showSplitButton, showThemeButton } from '../src/icons.mjs'
import { tipLines, tipPlace } from '../src/tip.mjs'

// 0.1.6：上のボタンの段と書式のボタンの段を、Lucide のアイコンにした。
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
const iconsSrc = fs.readFileSync(new URL('../src/icons.mjs', import.meta.url), 'utf8')
const lucideText = fs.readFileSync(new URL('../scripts/licenses/lucide.txt', import.meta.url), 'utf8')
// 表の右上のボタンと、表を広げた窓の閉じるボタン（0.1.18）は、index.html ではなく table-size.mjs が絵を入れる。
const tableSizeSrc = fs.readFileSync(new URL('../src/table-size.mjs', import.meta.url), 'utf8')
const section = (id, end) => html.slice(html.indexOf(id), html.indexOf(end, html.indexOf(id)))
const bar = section('<header id="bar">', '</header>')
const toolbar = section('<div id="toolbar"', '<input id="toolbar-image"')
const buttonsOf = (part) => [...part.matchAll(/<button [^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0])

test('上の2段のボタンは、パンくずと右の枠の × を除いて、どれもアイコンと名前（aria-label）を持ち、文字と title を持たない', () => {
  const buttons = [...buttonsOf(bar), ...buttonsOf(toolbar)].filter((b) => !b.includes('id="pane-close"'))
  assert.equal(buttons.length, 35)
  for (const button of buttons) {
    const icon = button.match(/data-icon="([^"]+)"/)
    assert.ok(icon && ICONS[icon[1]], button)
    assert.match(button, / aria-label="[^"]+"/, button)
    assert.doesNotMatch(button, / title="/, button)
    // 中に残す文字は、メニューが開く印の ▾ だけ。
    const text = button.replace(/<span class="tool-caret" aria-hidden="true">▾<\/span>/, '').replace(/<[^>]+>/g, '').trim()
    assert.equal(text, '', button)
  }
  // 「見出し」と「囲み」はアイコンの横に ▾ を残す。
  for (const action of ['heading', 'callout']) {
    assert.match(toolbar, new RegExp(`data-action="${action}"[^>]*aria-haspopup="menu"><span class="tool-caret" aria-hidden="true">▾</span></button>`))
  }
  // ショートカットの案内は消さない。
  for (const hint of ['Find note (Cmd+O)', 'Bold (Cmd+B)', 'Italic (Cmd+I)', 'Link (Cmd+K)', 'Insert table (Cmd+Shift+T)', 'Turn line into task (Cmd+Alt+T)', 'Cmd+E takes you into the note to start writing']) {
    assert.ok(html.includes(hint), hint)
  }
})

test('使うアイコンはすべて写してあり、写したアイコンはすべて使う。絵は線の SVG の要素だけ', () => {
  const used = new Set([...html.matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1]))
  for (const name of ['sun', 'moon', 'columns-2', 'letter-h']) assert.ok(iconsSrc.includes(`'${name}'`), name)
  for (const level of [1, 2, 3, 4, 5, 6]) used.add(`heading-${level}`)
  used.add('sun')
  for (const m of tableSizeSrc.matchAll(/iconElement\('([^']+)'/g)) used.add(m[1])
  assert.deepEqual([...used].filter((name) => !ICONS[name]), [])
  assert.deepEqual(Object.keys(ICONS).filter((name) => !used.has(name)), [])
  for (const [name, parts] of Object.entries(ICONS)) {
    assert.ok(parts.length > 0, name)
    for (const [tag, attrs] of parts) {
      assert.ok(['path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse'].includes(tag), `${name} ${tag}`)
      for (const key of Object.keys(attrs)) assert.ok(!/^on/i.test(key) && key !== 'href', `${name} ${key}`)
      if ('fill' in attrs) assert.equal(attrs.fill, 'currentColor', name)
    }
  }
  // 出どころの版は、写した元のライセンスの文章と同じ。
  const tag = lucideText.match(/タグ (\d+\.\d+\.\d+)（コミット ([0-9a-f]{40})）/)
  assert.ok(tag)
  assert.ok(iconsSrc.includes(`タグ ${tag[1]}（コミット ${tag[2].slice(0, 7)}）`))
  for (const name of Object.keys(ICONS)) assert.ok(lucideText.includes(name), name)
  assert.match(lucideText, /ISC License/)
})

// DOM のない環境で、setIcon と labelButton を試すための小さな作り物。
function fakeDoc() {
  const make = (tag) => {
    const node = {
      tag,
      attrs: {},
      children: [],
      dataset: {},
      parent: null,
      ownerDocument: doc,
      setAttribute(k, v) { this.attrs[k] = String(v) },
      getAttribute(k) { return this.attrs[k] ?? null },
      removeAttribute(k) { delete this.attrs[k] },
      append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n) } },
      prepend(n) { n.parent = this; this.children.unshift(n) },
      replaceWith(n) { const i = this.parent.children.indexOf(this); n.parent = this.parent; this.parent.children[i] = n },
      querySelector(sel) { return sel === ':scope > svg.icon' ? this.children.find((c) => c.tag === 'svg' && c.attrs.class === 'icon') ?? null : null },
    }
    return node
  }
  const doc = { createElementNS: (ns, tag) => make(tag), make }
  return doc
}

test('setIcon は ▾ を残してアイコンだけを差し替え、labelButton は名前と説明を決めて title を外す', () => {
  const doc = fakeDoc()
  const button = doc.make('button')
  const caret = doc.make('span')
  button.append(caret)
  button.setAttribute('title', '古い説明')
  setIcon(button, 'letter-h')
  assert.equal(button.children.length, 2)
  assert.equal(button.children[1], caret)
  const first = button.children[0]
  assert.equal(first.attrs.stroke, 'currentColor')
  assert.equal(first.attrs['aria-hidden'], 'true')
  setIcon(button, 'letter-h')
  assert.equal(button.children[0], first, '同じ絵なら作り直さない')
  setIcon(button, 'heading-2')
  assert.equal(button.children.length, 2)
  assert.notEqual(button.children[0], first)
  assert.equal(button.dataset.icon, 'heading-2')
  labelButton(button, '見出し（今は見出し2）', '見出しの大きさ')
  assert.equal(button.attrs['aria-label'], '見出し（今は見出し2）')
  assert.equal(button.dataset.hint, '見出しの大きさ')
  assert.equal(button.attrs.title, undefined)
  labelButton(button, '見出し')
  assert.equal(button.dataset.hint, undefined)
  assert.throws(() => setIcon(button, 'nai'))
})

test('名前の札：説明が名前で始まれば1行、違えば名前と説明の2行', () => {
  assert.deepEqual(tipLines('太字', '太字（Cmd+B）'), ['太字（Cmd+B）'])
  assert.deepEqual(tipLines('探す', 'ノートを探す（Cmd+O）'), ['探す', 'ノートを探す（Cmd+O）'])
  assert.deepEqual(tipLines('目次', undefined), ['目次'])
  assert.deepEqual(tipLines('引用', '引用'), ['引用'])
  assert.deepEqual(tipLines('', ''), [])
})

test('名前の札の場所：ボタンの下の中央。左右ではみ出すなら内側へ、下に入らなければ上へ', () => {
  const view = { width: 900, height: 600 }
  const size = { width: 100, height: 30 }
  assert.deepEqual(tipPlace({ left: 400, width: 26, top: 6, bottom: 32 }, size, view), { left: 363, top: 38 })
  assert.deepEqual(tipPlace({ left: 880, width: 26, top: 6, bottom: 32 }, size, view), { left: 796, top: 38 })
  assert.deepEqual(tipPlace({ left: 0, width: 26, top: 6, bottom: 32 }, size, view), { left: 4, top: 38 })
  assert.deepEqual(tipPlace({ left: 400, width: 26, top: 570, bottom: 596 }, size, view), { left: 363, top: 534 })
})

test('明るさ・見出しのボタンは、状態を変えると絵と名前（aria-label）が一緒に変わる。右に分けるは、絵と名前を変えずに説明と aria-pressed を変える', () => {
  const doc = fakeDoc()
  const svgOf = (button) => button.children.find((c) => c.tag === 'svg')
  const theme = doc.make('button')
  showThemeButton(theme, false)
  assert.deepEqual([theme.dataset.icon, theme.attrs['aria-label']], ['moon', '暗い画面にする'])
  const moon = svgOf(theme)
  showThemeButton(theme, true)
  assert.deepEqual([theme.dataset.icon, theme.attrs['aria-label']], ['sun', '明るい画面にする'])
  assert.notEqual(svgOf(theme), moon, '絵も差し替わる')
  assert.equal(theme.children.length, 1)

  const split = doc.make('button')
  setIcon(split, 'columns-2')
  showSplitButton(split, false)
  assert.deepEqual([split.dataset.icon, split.attrs['aria-label'], split.dataset.hint], ['columns-2', '右に分ける', 'ノートを左右に並べる'])
  assert.equal(split.attrs['aria-pressed'], 'false')
  showSplitButton(split, true)
  assert.deepEqual([split.dataset.icon, split.attrs['aria-label'], split.dataset.hint], ['columns-2', '右に分ける', '右の枠を閉じる'])
  assert.equal(split.attrs['aria-pressed'], 'true')
  showSplitButton(split, false)
  assert.deepEqual([split.dataset.icon, split.attrs['aria-label']], ['columns-2', '右に分ける'])
  assert.equal(split.attrs['aria-pressed'], 'false')

  const heading = doc.make('button')
  const caret = doc.make('span')
  heading.append(caret)
  showHeadingButton(heading, 0)
  assert.deepEqual([heading.dataset.icon, heading.attrs['aria-label'], heading.dataset.hint], ['letter-h', '見出し', '見出しの大きさ'])
  for (const level of [1, 2, 3, 4, 5, 6]) {
    showHeadingButton(heading, level)
    assert.deepEqual([heading.dataset.icon, heading.attrs['aria-label']], [`heading-${level}`, `見出し（今は見出し${level}）`])
    assert.equal(heading.children.at(-1), caret, '▾ は残る')
    assert.equal(heading.children.length, 2)
  }
  showHeadingButton(heading, 0)
  assert.deepEqual([heading.dataset.icon, heading.attrs['aria-label']], ['letter-h', '見出し'])
})

test('main.mjs のつなぎ：起動でアイコンと札を用意し、状態の変わるボタンは icons.mjs の関数で絵と名前を変える。ボタンの中身を文字で書き換えない', () => {
  assert.match(main, /fillIcons\(document\)\n(\s*\/\/.*\n)*\s*setupTips\(document, \{ selector: '#bar button\[aria-label\], #toolbar button\[aria-label\], #note-path \.crumb-note, #chat-open', blocked: /)
  assert.match(main, /showThemeButton\(button, dark\)/)
  assert.match(main, /showSplitButton\(button, open\)/)
  assert.match(main, /showHeadingButton\(bar\.querySelector\('\[data-action="heading"\]'\), format\.heading\)/)
  for (const id of ['toggle-theme', 'toggle-split', 'go-back']) assert.equal(main.includes(`$('${id}').textContent`), false, id)
})

// CSS の詳細度を、[id, クラス・属性・疑似クラス, 要素] で数える（このテストで使う範囲の書き方だけ）。
function specificity(selector) {
  const s = selector.replace(/:not\(([^)]*)\)/g, ' $1 ')
  const ids = (s.match(/#[\w-]+/g) ?? []).length
  const classes = (s.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length
  const elements = (s.replace(/#[\w-]+|\.[\w-]+|\[[^\]]+\]|::?[\w-]+/g, ' ').match(/[a-z][\w-]*/gi) ?? []).length
  return [ids, classes, elements]
}
const less = (a, b) => a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2]

test('アイコンのボタンに display を付けても、hidden のボタン（今日のノート、狭い画面の「右に分ける」など）は隠れたまま', () => {
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const hideRule = '#bar button[data-icon][hidden],\n#toolbar button[data-icon][hidden] { display: none; }'
  const showAt = css.indexOf('#bar button[data-icon],\n#toolbar button[data-icon] {')
  assert.ok(showAt >= 0)
  assert.ok(css.indexOf(hideRule) > showAt, '隠す指定は、見せる指定よりあとにある')
  const hideSpec = specificity('#bar button[data-icon][hidden]')
  assert.deepEqual(hideSpec, [1, 2, 1])
  let checked = 0
  // 上の2段のボタンに none 以外の display を付ける指定は、どれも隠す指定より弱い。
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const display = body.match(/display:\s*([\w-]+)(\s*!important)?/)
    if (!display || display[1] === 'none') continue
    for (const selector of selectors.split(',').map((s) => s.trim())) {
      if (!/#(bar|toolbar)\b[^,]*\bbutton\b/.test(selector) || selector.includes('[hidden]')) continue
      assert.equal(display[2], undefined, `${selector} に !important がない`)
      assert.ok(less(specificity(selector), hideSpec), `${selector} は隠す指定より弱い`)
      checked += 1
    }
  }
  assert.ok(checked >= 1, '見せる指定を確かめた')
  // HTML で hidden のアイコンのボタン。
  assert.match(html, /<button id="today-note" type="button" hidden data-icon="calendar-check"/)
  // 設定を開くボタンは歯車（0.1.16。前はキーボードの絵で、キーの設定だけの画面に見えた）。
  assert.match(html, /<button id="open-hotkeys" type="button" data-icon="settings"/)
})

test('上の段が1段に収まらないか、パンくずが切れるときだけ、フォルダーを隠してノートの名前だけにする。状態の表示の長さは判断に入れない', () => {
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
  assert.match(css, /body\.crumbs-short #note-path \.crumb,\nbody\.crumbs-short #note-path \.crumb-sep \{ display: none; \}/)
  assert.match(css, /body\.crumbs-short #note-path \{ flex: 1000000 1 0; min-width: 4em; max-width: max-content; \}/)
  // 状態の表示は、並びを決めるときは最小の幅（flex-basis 0）。名前より後に広がり、入らなければ先に切れる。
  const status = css.match(/\n#status \{([^}]*)\}/)[1]
  for (const decl of ['flex: 1000 1 0;', 'min-width: 3.2em;', 'max-width: max-content;', 'overflow: hidden;', 'text-overflow: ellipsis;']) assert.ok(status.includes(decl), decl)
  assert.equal(/body\.crumbs-short #status/.test(css), false)
  const fit = main.slice(main.indexOf('function fitBar() {'), main.indexOf('function watchBarFit() {'))
  assert.match(fit, /if \(PANE === 'right' \|\| isNarrow\(\)\)/)
  assert.match(fit, /if \(!oneRow\(barRects\(\$\('bar'\)\)\) \|\| path\.scrollWidth > path\.clientWidth \+ 1\) body\.classList\.add\('crumbs-short'\)/)
  // 状態の表示の中の変化では測り直さない。フォントの読み込みと見た目の設定の変化では測り直す。
  const watch = main.slice(main.indexOf('function watchBarFit() {'), main.indexOf('function watchBarFit() {') + 1500)
  assert.match(watch, /records\.some\(\(record\) => !status\.contains\(record\.target\)\)/)
  assert.match(watch, /document\.fonts\?\.addEventListener\?\.\('loadingdone', scheduleBarFit\)/)
  const appearanceFn = main.slice(main.indexOf('function applyAppearance() {'), main.indexOf('async function syncAppearance('))
  assert.match(appearanceFn, /scheduleBarFit\(\)/)
  // 状態の表示は、文字が同じなら書き換えない。
  const setStatusFn = main.slice(main.indexOf('function setStatus('), main.indexOf('function bannerButton('))
  assert.match(setStatusFn, /if \(box\.textContent !== text\) box\.textContent = text/)
  // ノートの名前は Tab で移れて、札に場所の全体が出る。
  const crumbs = main.slice(main.indexOf('function renderCrumbs('), main.indexOf('// ---- 上の段を1段に収める'))
  assert.match(crumbs, /name\.tabIndex = 0\n\s*name\.setAttribute\('aria-label', \[vaultLabel \|\| 'Vault', \.\.\.parts\]\.join\(' › '\)\)/)
  assert.match(main, /selector: '#bar button\[aria-label\], #toolbar button\[aria-label\], #note-path \.crumb-note, #chat-open'/)
})

test('保存の状態：ふだん出る短い状態は短く、何かをしてほしい知らせは表示の言語で出す（0.1.8 から文字は i18n/main.mjs）', () => {
  const table = main.slice(main.indexOf('const STATUS_TEXT = {'), main.indexOf('}', main.indexOf('const STATUS_TEXT = {')))
  assert.match(table, /saved: 'main\.status\.saved',/)
  assert.match(table, /dirty: 'main\.status\.dirty',/)
  assert.match(table, /saving: 'main\.status\.saving',/)
  assert.match(table, /'save-failed': 'main\.status\.saveFailed',/)
  assert.match(table, /conflict: 'main\.status\.paused',/)
  const { en, ja } = mainTable
  assert.deepEqual([ja['main.status.saved'], ja['main.status.dirty'], ja['main.status.saving'], ja['main.status.saveFailed'], ja['main.status.paused']], ['saved', '未保存', 'saving', '保存できませんでした', '保存を止めています'])
  assert.deepEqual([en['main.status.saved'], en['main.status.dirty'], en['main.status.saving']], ['saved', 'unsaved', 'saving'])
})
