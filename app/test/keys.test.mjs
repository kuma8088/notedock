import assert from 'node:assert/strict'
import test from 'node:test'

import { historyKey, isBodyKey, isChatSendKey, isCommandKey, keyLabel, localizeKeyHints } from '../src/keys.mjs'

const press = (key, mods = {}) => ({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods })

test('チャット欄：Enter と Cmd+Enter・Ctrl+Enter で送り、Shift+Enter と Option+Enter は送らない（改行）', () => {
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13 })), true)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, metaKey: true })), true)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, ctrlKey: true })), true)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, shiftKey: true })), false)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, altKey: true })), false)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, metaKey: true, shiftKey: true })), false)
  // Enter 以外は送らない。
  assert.equal(isChatSendKey(press('a', { keyCode: 65 })), false)
  assert.equal(isChatSendKey(press('Tab', { keyCode: 9 })), false)
})

test('チャット欄：日本語入力で変換を確定する Enter では送らない（Safari の isComposing が false・keyCode 229 も）', () => {
  assert.equal(isChatSendKey(press('Enter', { keyCode: 229, isComposing: true })), false)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, isComposing: true })), false)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 229, isComposing: false })), false)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 229, metaKey: true })), false)
  // 確定のあとのふつうの Enter は送る（境目の外）。
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, isComposing: false })), true)
})

test('チャット欄：@ の候補が出ているときの Enter は送らない（候補を選ぶ）。Cmd+Enter・Ctrl+Enter は送る', () => {
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13 }), true), false)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, metaKey: true }), true), true)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, ctrlKey: true }), true), true)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13, shiftKey: true }), true), false)
  assert.equal(isChatSendKey(press('Enter', { keyCode: 13 }), false), true)
})

test('MacではCmdだけをコマンドのキーとして扱う', () => {
  assert.equal(isCommandKey(press('e', { metaKey: true }), true), true)
  assert.equal(isCommandKey(press('e', { ctrlKey: true }), true), false)
  assert.equal(isCommandKey(press('e', { metaKey: true, ctrlKey: true }), true), false)
})

test('Mac以外ではCtrlだけをコマンドのキーとして扱う', () => {
  assert.equal(isCommandKey(press('e', { ctrlKey: true }), false), true)
  assert.equal(isCommandKey(press('e', { metaKey: true }), false), false)
})

test('本文へ移るキーは、MacではCmd+E、それ以外ではCtrl+Eだけ', () => {
  assert.equal(isBodyKey(press('e', { metaKey: true }), true), true)
  assert.equal(isBodyKey(press('E', { metaKey: true }), true), true)
  // MacのCtrl+Eは行の終わりへの移動なので使わない。
  assert.equal(isBodyKey(press('e', { ctrlKey: true }), true), false)
  assert.equal(isBodyKey(press('e', { ctrlKey: true }), false), true)
  assert.equal(isBodyKey(press('e', { metaKey: true }), false), false)
  // Shift・Alt付き、日本語の変換中、ほかの文字、修飾キーなしは使わない。
  assert.equal(isBodyKey(press('e', { metaKey: true, shiftKey: true }), true), false)
  assert.equal(isBodyKey(press('e', { metaKey: true, altKey: true }), true), false)
  assert.equal(isBodyKey(press('e', { metaKey: true, isComposing: true }), true), false)
  assert.equal(isBodyKey(press('o', { metaKey: true }), true), false)
  assert.equal(isBodyKey(press('e'), true), false)
})

test('取り消しとやり直しのキーを見分ける', () => {
  assert.equal(historyKey(press('z', { metaKey: true }), true), 'undo')
  assert.equal(historyKey(press('Z', { metaKey: true, shiftKey: true }), true), 'redo')
  assert.equal(historyKey(press('y', { metaKey: true }), true), 'redo')
  assert.equal(historyKey(press('z', { ctrlKey: true }), false), 'undo')
})

test('取り消しとやり直しではないキーには何も返さない', () => {
  assert.equal(historyKey(press('z'), true), null)
  assert.equal(historyKey(press('z', { ctrlKey: true }), true), null)
  assert.equal(historyKey(press('z', { metaKey: true, altKey: true }), true), null)
  assert.equal(historyKey(press('s', { metaKey: true }), true), null)
})

test('キーの案内は、MacではCmdのまま、Mac以外ではCtrlにする', () => {
  assert.equal(keyLabel('Claudeに送る（Cmd+Enterで送信）', true), 'Claudeに送る（Cmd+Enterで送信）')
  assert.equal(keyLabel('Claudeに送る（Cmd+Enterで送信）', false), 'Claudeに送る（Ctrl+Enterで送信）')
  assert.equal(keyLabel('表を入れる（Cmd+Shift+T）', false), '表を入れる（Ctrl+Shift+T）')
  assert.equal(keyLabel('CmdShiftではない文字', false), 'CmdShiftではない文字')
})

test('画面の title・placeholder・data-hint・kbd の案内を、Mac以外ではCtrlに書き換える', () => {
  const el = (attrs, text = '') => ({
    attrs: { ...attrs },
    textContent: text,
    getAttribute(n) { return this.attrs[n] ?? null },
    setAttribute(n, v) { this.attrs[n] = v },
  })
  const button = el({ title: '太字（Cmd+B）' })
  const input = el({ placeholder: 'Claudeに送る（Cmd+Enterで送信）' })
  const kbd = el({}, 'Cmd+V')
  const plain = el({ title: '閉じる' })
  // アイコンのボタン（0.1.6）は、マウスを乗せたときの説明を data-hint に持つ。
  const icon = el({ 'aria-label': '探す', 'data-hint': 'ノートを探す（Cmd+O）' })
  const root = {
    querySelectorAll(sel) {
      if (sel === '[title]') return [button, plain]
      if (sel === '[placeholder]') return [input]
      if (sel === '[data-hint]') return [icon]
      if (sel === 'kbd') return [kbd]
      return []
    },
  }
  localizeKeyHints(root, true)
  assert.equal(button.attrs.title, '太字（Cmd+B）')
  localizeKeyHints(root, false)
  assert.equal(button.attrs.title, '太字（Ctrl+B）')
  assert.equal(input.attrs.placeholder, 'Claudeに送る（Ctrl+Enterで送信）')
  assert.equal(kbd.textContent, 'Ctrl+V')
  assert.equal(plain.attrs.title, '閉じる')
  assert.equal(icon.attrs['data-hint'], 'ノートを探す（Ctrl+O）')
  assert.equal(icon.attrs['aria-label'], '探す')
})
