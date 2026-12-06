import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import mainTable from '../src/i18n/main.mjs'
import { t } from '../src/i18n/index.mjs'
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
    const node = {
      tag, attrs: {}, children: [], textContent: '', listeners: {}, vars: {},
      style: { setProperty(k, v) { this.owner.vars[k] = v }, removeProperty(k) { delete this.owner.vars[k] } },
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
      setAttribute(k, v) { this.attrs[k] = String(v) },
      append(...nodes) { this.children.push(...nodes) },
      addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) },
      focus() { focusCalls.push(this) },
    }
    node.style.owner = node
    return node
  }
  const doc = { defaultView: win, createElement: make }
  const parent = make('div')
  let topAt = null
  const api = setupToast(doc, parent, { top: () => topAt })
  const box = parent.children[0]
  const advance = (ms) => {
    now += ms
    for (const [id, t] of [...timers]) if (t.at <= now) { timers.delete(id); t.fn() }
  }
  const fire = (type, x = 0, y = 0) => { for (const fn of box.listeners[type] ?? []) fn({ clientX: x, clientY: y }) }
  const shown = () => (box.classList.contains('show') ? box.textContent : null)
  return { api, box, advance, fire, shown, parent, focusCalls, setTop: (v) => { topAt = v } }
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

test('知らせ：マウスを動かして乗せている間は消さず、離れてから数え直す', () => {
  const env = toastEnv()
  env.api.show('先に文字を選んでください')
  env.advance(1000)
  env.fire('pointerenter', 100, 20)
  env.fire('pointermove', 104, 21)
  env.advance(TOAST_MS * 3)
  assert.equal(env.shown(), '先に文字を選んでください')
  env.fire('pointerleave', 300, 200)
  env.advance(TOAST_MS - 1)
  assert.equal(env.shown(), '先に文字を選んでください')
  env.advance(1)
  assert.equal(env.shown(), null)
})

test('知らせ：止まっているマウスの下に出たときは、マウスを動かさなければ4秒で消える', () => {
  const env = toastEnv()
  env.api.show('コピーしました')
  // 知らせが出ると、止まっているマウスの下でも pointerenter が来る。同じ位置の pointermove が来ても、動いたとは数えない。
  env.fire('pointerenter', 150, 30)
  env.fire('pointermove', 150, 30)
  env.advance(TOAST_MS)
  assert.equal(env.shown(), null)
})

test('知らせ：検索の欄が開いているときは、その下に出す（出すたびに位置を決め直す）', () => {
  const env = toastEnv()
  env.setTop(52)
  env.api.show('コピーしました')
  assert.equal(env.box.vars['--toast-top'], '52px')
  env.setTop(null)
  env.api.show('コピーしました')
  assert.equal('--toast-top' in env.box.vars, false)
})

test('main.mjs：一時的な案内は hint から知らせ（toast）で出す。小さな画面（showMessage）や状態の表示（#status）には出さない', () => {
  assert.equal(main.includes('setStatusHint'), false)
  assert.equal(main.includes('dataset.hint'), false)
  assert.equal(main.includes('showHint'), false)
  const hints = { 'main.hint.copied': 'コピーしました', 'main.hint.sentToChat': 'チャットの入力欄へ送りました', 'main.hint.selectFirst': '先に文字を選んでください', 'main.hint.pathNotFound': 'コピーしたパスのノートが見つかりません', 'main.opening': 'ノートを開いているところです' }
  for (const [key, text] of Object.entries(hints)) {
    assert.ok(main.includes(`hint(t('${key}'))`), key)
    assert.equal(t(key), text)
  }
  const fn = main.slice(main.indexOf('function hint('), main.indexOf('function leftDocument('))
  assert.match(fn, /toast\?\.show\(text\)/)
  assert.equal(fn.includes('showMessage'), false)
  // 知らせは左の枠だけで用意し、左の本文の欄（#editor）に置く。
  assert.match(main, /if \(PANE !== 'right'\) toast = setupToast\(document, \$\('editor'\), \{ top: toastTop \}\)/)
  // 検索の欄（.cm-panels-top）が開いていれば、その下に出す。
  assert.match(main, /function toastTop\(\) \{\n\s*const panels = \$\('editor'\)\.querySelector\('\.cm-panels-top'\)/)
  // 状態の表示に出す言葉は、保存の状態と、帯に全文が出る知らせの見出しだけ。
  const table = main.slice(main.indexOf('const STATUS_TEXT = {'), main.indexOf('}', main.indexOf('const STATUS_TEXT = {'))).replace(/\/\/.*$/gm, '')
  const statusKeys = [...table.matchAll(/'(main\.status\.\w+)'/g)].map((m) => m[1])
  assert.ok(statusKeys.length >= 8, String(statusKeys.length))
  for (const lang of ['en', 'ja']) {
    for (const key of statusKeys) {
      const text = mainTable[lang][key]
      assert.equal(typeof text, 'string', `${lang} ${key}`)
      for (const word of ['コピーしました', '送りました', '入力は続けられます', 'Copied', 'Sent', 'keep typing']) assert.equal(text.includes(word), false, `${lang} ${key} ${word}`)
    }
  }
})

test('main.mjs：右の枠の案内は左へ頼み、左のページで1つだけ出す。右の枠から「チャットへ」で送ったときも左だけが知らせる', () => {
  const fn = main.slice(main.indexOf('function hint('), main.indexOf('function leftDocument('))
  assert.match(fn, /if \(PANE === 'right'\) \{\n\s*toLeft\(\{ type: MSG\.HINT, text \}\)\n\s*return\n\s*\}/)
  assert.match(main, /\} else if \(data\.type === MSG\.HINT\) \{\n\s*if \(typeof data\.text === 'string' && data\.text\) hint\(data\.text\)/)
  const send = main.slice(main.indexOf('function sendSelectionToChat('), main.indexOf('function bindRightChrome('))
  assert.match(send, /if \(PANE !== 'right'\) hint\(t\('main\.hint\.sentToChat'\)\)/)
  assert.match(main, /putRightState\(\{ askChat: data\.askChat \}\)\n\s*hint\(t\('main\.hint\.sentToChat'\)\)/)
})

test('main.mjs：パスのコピーは、知らせを待たずに、すぐ入力していた場所へフォーカスを戻す', () => {
  const copy = main.slice(main.indexOf('async function copyNotePath('), main.indexOf('// チャットからClaudeが設定ファイルを書き換えたら'))
  assert.ok(copy.includes("hint(t('main.hint.copied'))"))
  assert.equal(copy.includes("await hint("), false)
})

test('style.css：知らせは出ていないときはマウスを通し、出ている間だけ見える。チャットの欄を上の端に置いたときは下の端へ移す', () => {
  assert.match(css, /#toast \{[^}]*position: absolute;[^}]*opacity: 0;[^}]*pointer-events: none;/)
  assert.match(css, /#toast\.show \{ opacity: 1; pointer-events: auto; \}/)
  // 検索の欄（CodeMirror の .cm-panels-top は z-index 300）より上に出す。
  const z = Number(css.match(/#toast \{[^}]*z-index: (\d+);/)[1])
  assert.ok(z > 300 && z < 1000, String(z))
  assert.match(css, /#toast \{[^}]*top: var\(--toast-top, 12px\);/)
  assert.match(css, /body:has\(#chat-panel\[data-dock\^='top'\]:not\(\[hidden\]\)\) #toast \{ top: auto; bottom: 18px; \}/)
})

test('style.css：右の枠で saved を隠す指定は、案内の印（data-hint）に頼らない', () => {
  assert.equal(css.includes('#status[data-hint]'), false)
  assert.equal(css.includes(':not([data-hint])'), false)
  assert.match(css, /body\[data-pane='right'\] #status\[data-state='saved'\],\nbody\[data-pane='right'\] #status\[data-state='updated'\] \{ display: none; \}/)
})

test('style.css：出していない上の知らせ（#banner、#port-moved-notice、#task-notice）は隠れる', () => {
  for (const id of ['banner', 'port-moved-notice', 'task-notice']) {
    const rule = css.match(new RegExp(`(?:^|\\})([^{}]*#${id}\\[hidden\\][^{}]*)\\{([^}]*)\\}`))
    assert.ok(rule && /display: none/.test(rule[2]), id)
  }
})
