import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { showHint } from '../src/dialogs.mjs'

// 0.1.6（本人の決定 A-004 log-012）：一時的な案内は、上の段の状態の表示に出さず、
// 「Vaultの外へのリンクは開けません」などと同じ小さな画面（dialogs.mjs の showMessage）で全文を出す。

const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

// showMessage が使う document の作り物。開いている dialog を数える。
function fakeDocument() {
  const opened = []
  const make = (tag) => {
    const node = {
      tag, children: [], open: false, className: '', textContent: '', style: {}, listeners: {},
      append(...nodes) { this.children.push(...nodes) },
      addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) },
      showModal() { this.open = true; opened.push(this) },
      close() { this.open = false },
      remove() { opened.splice(opened.indexOf(this), 1) },
    }
    return node
  }
  return {
    opened,
    createElement: make,
    body: { append() {} },
    querySelector(sel) { return sel === 'dialog[open]' ? opened.find((d) => d.open) ?? null : null },
  }
}

const textOf = (node) => (node.children.length ? node.children.map(textOf).join('') : node.textContent)

test('showHint：小さな画面で全文を出す。ほかの画面が開いているときは重ねて出さない', async () => {
  const saved = globalThis.document
  const doc = fakeDocument()
  globalThis.document = doc
  try {
    const first = showHint('コピーしました')
    assert.equal(doc.opened.length, 1)
    assert.equal(textOf(doc.opened[0].children[0]), 'コピーしました')
    // 開いている間にもう一度：重ねない。
    const second = showHint('チャットの入力欄へ送りました')
    assert.equal(doc.opened.length, 1)
    assert.equal(await second, false)
    // 閉じるボタンで閉じると、待っていた側に戻る。
    const close = doc.opened[0].children[1].children[0]
    for (const fn of close.listeners.click) fn()
    assert.equal(await first, true)
    assert.equal(doc.opened.length, 0)
  } finally {
    globalThis.document = saved
  }
})

test('main.mjs：一時的な案内は showHint で出し、状態の表示（#status）には書かない', () => {
  assert.equal(main.includes('setStatusHint'), false)
  assert.equal(main.includes('dataset.hint'), false)
  for (const text of ['コピーしました', 'チャットの入力欄へ送りました', '先に文字を選んでください', 'コピーしたパスのノートが見つかりません', 'ノートを開いているところです']) {
    assert.ok(main.includes(`hint('${text}')`), text)
  }
  // 状態の表示に出す言葉は、保存の状態と、帯に全文が出る知らせの見出しだけ。
  const table = main.slice(main.indexOf('const STATUS_TEXT = {'), main.indexOf('}', main.indexOf('const STATUS_TEXT = {'))).replace(/\/\/.*$/gm, '')
  for (const text of ['コピーしました', '送りました', '入力は続けられます']) assert.equal(table.includes(text), false, text)
})

test('main.mjs：右の枠から「チャットへ」で送ったときは、受け取った左だけが知らせる（左右で2つ出さない）', () => {
  const send = main.slice(main.indexOf('function sendSelectionToChat('), main.indexOf('function bindRightChrome('))
  assert.match(send, /if \(PANE !== 'right'\) hint\('チャットの入力欄へ送りました'\)/)
  assert.match(main, /putRightState\(\{ askChat: data\.askChat \}\)\n\s*hint\('チャットの入力欄へ送りました'\)/)
})

test('main.mjs：パスのコピーは、知らせを閉じてから入力していた場所へフォーカスを戻す', () => {
  const copy = main.slice(main.indexOf('async function copyNotePath('), main.indexOf('// チャットからClaudeが設定ファイルを書き換えたら'))
  const at = copy.indexOf("await hint('コピーしました')")
  assert.ok(at > 0)
  assert.ok(at < copy.indexOf('view.focus()'))
})

test('style.css：右の枠で saved を隠す指定は、案内の印（data-hint）に頼らない', () => {
  assert.equal(css.includes('#status[data-hint]'), false)
  assert.equal(css.includes(':not([data-hint])'), false)
  assert.match(css, /body\[data-pane='right'\] #status\[data-state='saved'\],\nbody\[data-pane='right'\] #status\[data-state='updated'\] \{ display: none; \}/)
})

test('main.mjs：右の枠の案内は左へ頼み、左のページ全体の上の小さな画面で出す（右の枠の中では、左のチャットの欄が閉じるボタンに重なる）', () => {
  const fn = main.slice(main.indexOf('function hint('), main.indexOf('function leftDocument('))
  assert.match(fn, /if \(PANE === 'right'\) \{\n\s*toLeft\(\{ type: MSG\.HINT, text \}\)\n\s*return Promise\.resolve\(false\)\n\s*\}\n\s*return showHint\(text\)/)
  assert.match(main, /\} else if \(data\.type === MSG\.HINT\) \{\n\s*if \(typeof data\.text === 'string' && data\.text\) showHint\(data\.text\)/)
  // showHint を直に呼ぶのは、hint と左の受け取りだけ。
  assert.equal((main.match(/showHint\(/g) ?? []).length, 2)
})
