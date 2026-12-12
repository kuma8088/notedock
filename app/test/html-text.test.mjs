// index.html の文字（0.1.8。A-004 log-023・log-024）。index.html は英語で書き、data-i18n の要素を i18n/html.mjs の表で書き直す。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { applyHotkeyHints } from '../src/hotkeys.mjs'
import { fillHtmlText } from '../src/html-text.mjs'
import { setLanguage } from '../src/i18n/index.mjs'
import html from '../src/i18n/html.mjs'

const source = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
const ATTRIBUTES = { 'aria-label': 'label', 'data-hint': 'hint', title: 'title', placeholder: 'placeholder' }

// index.html の開きタグを、属性と、すぐ後ろの文字（次のタグまで）だけを持つ要素にする。querySelectorAll は [属性] だけ。
function fakeDom(text) {
  const dash = (key) => 'data-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
  const elements = [...text.matchAll(/<(\w+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>([^<]*)/g)].map((m) => {
    const attrs = new Map([...m[2].matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map((a) => [a[1], a[2] ?? '']))
    return {
      tag: m[1],
      attrs,
      textContent: m[3],
      hasAttribute: (name) => attrs.has(name),
      getAttribute: (name) => attrs.get(name) ?? null,
      setAttribute: (name, value) => attrs.set(name, String(value)),
      dataset: new Proxy({}, {
        get: (_, key) => attrs.get(dash(key)),
        set: (_, key, value) => (attrs.set(dash(key), String(value)), true),
      }),
    }
  })
  return {
    elements,
    querySelectorAll: (selector) => elements.filter((el) => el.attrs.has(selector.match(/^\[([\w-]+)\]$/)[1])),
    byI18n: (name) => elements.find((el) => el.attrs.get('data-i18n') === name),
  }
}

function filled(lang) {
  const dom = fakeDom(source)
  setLanguage(lang)
  try {
    fillHtmlText(dom)
  } finally {
    setLanguage('ja')
  }
  return dom
}

// 書き直しの対象（文字と属性）を、表のキー → 値 にして返す。
function shown(dom) {
  const out = {}
  for (const el of dom.querySelectorAll('[data-i18n]')) {
    const key = `html.${el.attrs.get('data-i18n')}`
    if (Object.hasOwn(html.en, key)) out[key] = el.textContent
    for (const [name, suffix] of Object.entries(ATTRIBUTES)) if (el.attrs.has(name)) out[`${key}.${suffix}`] = el.attrs.get(name)
  }
  return out
}

// 見出しには、つながっているチャットのフォルダーの名前だけを出す（A-004 log-076）。読み込みの一瞬に別の名前が出ないよう、index.html では空にしておく。
test('チャット欄の見出しは、サーバーの答えが届くまで空（「Claude」と書いておかない。0.1.18）', () => {
  assert.match(source, /<span id="chat-title"><\/span>/)
})

test('index.html は英語で書いてあり、日本語の文字がない（チャットの ＋ のボタンの記号だけ）', () => {
  assert.match(source, /<html lang="en">/)
  const japanese = source.match(/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\u{3000}-\u{303f}\u{ff01}-\u{ff5e}]/gu) ?? []
  assert.deepEqual(japanese, ['＋'])
})

test('index.html に書いた英語は表の en と同じで、data-i18n の文字と属性は全部、表に en と ja がある', () => {
  const dom = fakeDom(source)
  const before = shown(dom)
  assert.ok(Object.keys(before).length >= 90, String(Object.keys(before).length))
  for (const [key, value] of Object.entries(before)) {
    assert.equal(html.en[key], value, key)
    assert.ok(html.ja[key], key)
  }
  // 表のキーは全部 index.html で使う（使わない文字を残さない）。
  assert.deepEqual(Object.keys(html.en).sort(), Object.keys(before).sort())
})

test('英語の表示では index.html のまま、日本語の表示では表の ja に書き直す。付いていない属性は足さない', () => {
  const plain = fakeDom(source)
  const en = filled('en')
  const ja = filled('ja')
  assert.deepEqual(shown(en), shown(plain))
  assert.deepEqual(shown(ja), Object.fromEntries(Object.keys(shown(plain)).map((key) => [key, html.ja[key]])))
  for (const [i, el] of ja.elements.entries()) assert.deepEqual([...el.attrs.keys()], [...plain.elements[i].attrs.keys()], el.tag)
  assert.equal(ja.byI18n('go-back').attrs.get('aria-label'), '戻る')
  assert.equal(ja.byI18n('title').textContent, 'ノート')
  assert.equal(ja.byI18n('chat-input').attrs.get('placeholder'), 'Claudeに送る（Enterで送信、Shift+Enterで改行。@ でノートや選んでいる行を指せます）')
  // 表に文字のない要素は、中の文字（右の枠を閉じる ×、アイコンのボタンの中身）を変えない。
  assert.equal(ja.byI18n('pane-close').textContent, '×')
  assert.equal(ja.byI18n('pane-close').attrs.get('aria-label'), '右の枠を閉じる')
})

test('キーの札：書き直したあとの文から、変えたキーの札を作る（英語は「Bold (Cmd+B)」、日本語は「太字（Cmd+B）」）', () => {
  const keys = new Map([['bold', 'Mod-Shift-b'], ['makeTask', 'Mod-Alt-t']])
  const hintOf = (dom, action) => dom.elements.find((el) => el.attrs.get('data-action') === action).attrs.get('data-hint')
  const en = filled('en')
  setLanguage('en')
  try {
    applyHotkeyHints(en, keys, true)
  } finally {
    setLanguage('ja')
  }
  assert.equal(hintOf(en, 'bold'), 'Bold (Cmd+Shift+B)')
  assert.equal(hintOf(en, 'maketask'), 'Turn line into task (Cmd+Option+T)')
  const ja = filled('ja')
  applyHotkeyHints(ja, keys, false)
  assert.equal(hintOf(ja, 'bold'), '太字（Ctrl+Shift+B）')
  assert.equal(hintOf(ja, 'maketask'), 'カーソルの行をタスクにする（Ctrl+Alt+T）')
})

test('ブラウザーで読み込むと、main.mjs の本文より先に1回だけ書き直す', async () => {
  const dom = fakeDom(source)
  globalThis.document = dom
  try {
    await import('../src/html-text.mjs?in-browser')
  } finally {
    delete globalThis.document
  }
  assert.equal(dom.byI18n('go-back').attrs.get('aria-label'), '戻る', 'テストは ja で流れている')
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  const imports = main.slice(0, main.search(/^(?!import|\s|\}|$)/m))
  assert.ok(imports.includes("import './html-text.mjs'"), 'main.mjs の import の並びにある')
})
