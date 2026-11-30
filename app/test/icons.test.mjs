import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { ICONS, labelButton, setIcon } from '../src/icons.mjs'
import { tipLines, tipPlace } from '../src/tip.mjs'

// 0.1.6：上のボタンの段と書式のボタンの段を、Lucide のアイコンにした。
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
const iconsSrc = fs.readFileSync(new URL('../src/icons.mjs', import.meta.url), 'utf8')
const lucideText = fs.readFileSync(new URL('../scripts/licenses/lucide.txt', import.meta.url), 'utf8')
const section = (id, end) => html.slice(html.indexOf(id), html.indexOf(end, html.indexOf(id)))
const bar = section('<header id="bar">', '</header>')
const toolbar = section('<div id="toolbar"', '<input id="toolbar-image"')
const buttonsOf = (part) => [...part.matchAll(/<button [^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0])

test('上の2段のボタンは、パンくずと右の枠の × を除いて、どれもアイコンと名前（aria-label）を持ち、文字と title を持たない', () => {
  const buttons = [...buttonsOf(bar), ...buttonsOf(toolbar)].filter((b) => !b.includes('id="pane-close"'))
  assert.equal(buttons.length, 32)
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
  for (const hint of ['ノートを探す（Cmd+O）', '太字（Cmd+B）', '斜体（Cmd+I）', 'リンク（Cmd+K）', '表を入れる（Cmd+Shift+T）', 'カーソルの行をタスクにする（Cmd+Alt+T）', 'Cmd+E で本文へ移って書き始められます']) {
    assert.ok(html.includes(hint), hint)
  }
})

test('使うアイコンはすべて写してあり、写したアイコンはすべて使う。絵は線の SVG の要素だけ', () => {
  const used = new Set([...html.matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1]))
  for (const name of ['sun', 'moon', 'columns-2', 'panel-right-close', 'letter-h']) assert.ok(main.includes(`'${name}'`), name)
  for (const level of [1, 2, 3, 4, 5, 6]) used.add(`heading-${level}`)
  for (const name of ['sun', 'panel-right-close']) used.add(name)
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

test('main.mjs のつなぎ：起動でアイコンと札を用意し、明るさ・右に分ける・見出しのボタンは絵と名前を一緒に変える', () => {
  assert.match(main, /fillIcons\(document\)\n\s*setupTips\(document, \{ selector: '#bar button\[aria-label\], #toolbar button\[aria-label\]' \}\)/)
  assert.match(main, /setIcon\(button, dark \? 'sun' : 'moon'\)\n\s*labelButton\(button, dark \? '明るい画面にする' : '暗い画面にする'\)/)
  assert.match(main, /setIcon\(button, open \? 'panel-right-close' : 'columns-2'\)\n\s*labelButton\(button, open \? '分割を閉じる' : '右に分ける'/)
  assert.match(main, /setIcon\(headingButton, format\.heading > 0 \? `heading-\$\{format\.heading\}` : 'letter-h'\)/)
  // ボタンの中身を文字で書き換えない（アイコンが消える）。
  for (const id of ['toggle-theme', 'toggle-split', 'go-back']) assert.equal(main.includes(`$('${id}').textContent`), false, id)
  assert.equal(/button\.textContent = (open|dark) \?/.test(main), false)
})

test('保存の状態：ふだん出る短い状態は短く、何かをしてほしい知らせは日本語のまま', () => {
  const table = main.slice(main.indexOf('const STATUS_TEXT = {'), main.indexOf('}', main.indexOf('const STATUS_TEXT = {')))
  assert.match(table, /saved: 'saved',/)
  assert.match(table, /dirty: 'unsaved',/)
  assert.match(table, /saving: 'saving…',/)
  assert.match(table, /'save-failed': '保存できませんでした',/)
  assert.match(table, /conflict: '保存を止めています',/)
})
