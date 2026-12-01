import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { TOAST_MS, setupToast } from '../src/toast.mjs'

// 0.1.6（本人の決定 A-004 log-012、log-013）：一時的な案内は、上の段の状態の表示に出さず、
// 画面の端に出して数秒でひとりでに消える知らせ（toast.mjs）で出す。フォーカスを取らず、入力も止めない。

const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

// setupToast を DOM のない環境で試すための作り物。時計は手で進める。
function toastEnv() {
  const timers = new Map()
  let now = 0
  let nextId = 0
  const win = {
    setTimeout(fn, ms) { nextId += 1; timers.set(nextId, { fn, at: now + ms }); return nextId },
    clearTimeout(id) { timers.delete(id) },
  }
  const focusCalls = []
  const make = (tag) => {
    const classes = new Set()
    return {
      tag, attrs: {}, children: [], textContent: '', listeners: {},
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
      setAttribute(k, v) { this.attrs[k] = String(v) },
      append(...nodes) { this.children.push(...nodes) },
      addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) },
      focus() { focusCalls.push(this) },
    }
  }
  const doc = { defaultView: win, createElement: make }
  const parent = make('div')
  const api = setupToast(doc, parent)
  const box = parent.children[0]
  const advance = (ms) => {
    now += ms
    for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn() }
  }
  const fire = (type) => { for (const fn of box.listeners[type] ?? []) fn({}) }
  const shown = () => (box.classList.contains('show') ? box.textContent : null)
  return { api, box, advance, fire, shown, parent, focusCalls }
}

test('知らせ：読み上げの領域（role="status"、aria-live="polite"）を出す前から置き、フォーカスを取らない', () => {
  const env = toastEnv()
  assert.equal(env.parent.children.length, 1)
  assert.equal(env.box.attrs.role, 'status')
  assert.equal(env.box.attrs['aria-live'], 'polite')
  assert.equal('tabindex' in env.box.attrs, false)
  env.api.show('コピーしました')
  assert.equal(env.shown(), 'コピーしました')
  assert.equal(env.focusCalls.length, 0)
})

test('知らせ：数秒でひとりでに消える。続けて出すと前の知らせを置き換え、消えるまでの時間も数え直す', () => {
  const env = toastEnv()
  env.api.show('コピーしました')
  env.advance(TOAST_MS - 1)
  assert.equal(env.shown(), 'コピーしました')
  env.api.show('チャットの入力欄へ送りました')
  // 1つの欄の中身を置き換える（積み重ねない）。
  assert.equal(env.parent.children.length, 1)
  assert.equal(env.shown(), 'チャットの入力欄へ送りました')
  env.advance(TOAST_MS - 1)
  assert.equal(env.shown(), 'チャットの入力欄へ送りました', '置き換えたところから数え直す')
  env.advance(1)
  assert.equal(env.shown(), null)
  assert.equal(env.box.textContent, '', '消えたら中身も空にする')
})

test('知らせ：マウスを乗せている間は消さず、離れてから数え直す', () => {
  const env = toastEnv()
  env.api.show('先に文字を選んでください')
  env.advance(1000)
  env.fire('pointerenter')
  env.advance(TOAST_MS * 3)
  assert.equal(env.shown(), '先に文字を選んでください')
  env.fire('pointerleave')
  env.advance(TOAST_MS - 1)
  assert.equal(env.shown(), '先に文字を選んでください')
  env.advance(1)
  assert.equal(env.shown(), null)
})

test('main.mjs：一時的な案内は hint から知らせ（toast）で出す。小さな画面（showMessage）や状態の表示（#status）には出さない', () => {
  assert.equal(main.includes('setStatusHint'), false)
  assert.equal(main.includes('dataset.hint'), false)
  assert.equal(main.includes('showHint'), false)
  for (const text of ['コピーしました', 'チャットの入力欄へ送りました', '先に文字を選んでください', 'コピーしたパスのノートが見つかりません', 'ノートを開いているところです']) {
    assert.ok(main.includes(`hint('${text}')`), text)
  }
  const fn = main.slice(main.indexOf('function hint('), main.indexOf('function leftDocument('))
  assert.match(fn, /toast\?\.show\(text\)/)
  assert.equal(fn.includes('showMessage'), false)
  // 知らせは左の枠だけで用意し、左の本文の欄（#editor）に置く。
  assert.match(main, /if \(PANE !== 'right'\) toast = setupToast\(document, \$\('editor'\)\)/)
  // 状態の表示に出す言葉は、保存の状態と、帯に全文が出る知らせの見出しだけ。
  const table = main.slice(main.indexOf('const STATUS_TEXT = {'), main.indexOf('}', main.indexOf('const STATUS_TEXT = {'))).replace(/\/\/.*$/gm, '')
  for (const text of ['コピーしました', '送りました', '入力は続けられます']) assert.equal(table.includes(text), false, text)
})

test('main.mjs：右の枠の案内は左へ頼み、左のページで1つだけ出す。右の枠から「チャットへ」で送ったときも左だけが知らせる', () => {
  const fn = main.slice(main.indexOf('function hint('), main.indexOf('function leftDocument('))
  assert.match(fn, /if \(PANE === 'right'\) \{\n\s*toLeft\(\{ type: MSG\.HINT, text \}\)\n\s*return\n\s*\}/)
  assert.match(main, /\} else if \(data\.type === MSG\.HINT\) \{\n\s*if \(typeof data\.text === 'string' && data\.text\) hint\(data\.text\)/)
  const send = main.slice(main.indexOf('function sendSelectionToChat('), main.indexOf('function bindRightChrome('))
  assert.match(send, /if \(PANE !== 'right'\) hint\('チャットの入力欄へ送りました'\)/)
  assert.match(main, /putRightState\(\{ askChat: data\.askChat \}\)\n\s*hint\('チャットの入力欄へ送りました'\)/)
})

test('main.mjs：パスのコピーは、知らせを待たずに、すぐ入力していた場所へフォーカスを戻す', () => {
  const copy = main.slice(main.indexOf('async function copyNotePath('), main.indexOf('// チャットからClaudeが設定ファイルを書き換えたら'))
  assert.ok(copy.includes("hint('コピーしました')"))
  assert.equal(copy.includes("await hint("), false)
})

test('style.css：知らせは出ていないときはマウスを通し、出ている間だけ見える。チャットの欄を上の端に置いたときは下の端へ移す', () => {
  assert.match(css, /#toast \{[^}]*position: absolute;[^}]*opacity: 0;[^}]*pointer-events: none;/)
  assert.match(css, /#toast\.show \{ opacity: 1; pointer-events: auto; \}/)
  assert.match(css, /body:has\(#chat-panel\[data-dock\^='top'\]:not\(\[hidden\]\)\) #toast \{ top: auto; bottom: 18px; \}/)
})

test('style.css：右の枠で saved を隠す指定は、案内の印（data-hint）に頼らない', () => {
  assert.equal(css.includes('#status[data-hint]'), false)
  assert.equal(css.includes(':not([data-hint])'), false)
  assert.match(css, /body\[data-pane='right'\] #status\[data-state='saved'\],\nbody\[data-pane='right'\] #status\[data-state='updated'\] \{ display: none; \}/)
})
