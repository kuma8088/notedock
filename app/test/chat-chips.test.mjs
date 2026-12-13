import assert from 'node:assert/strict'
import test from 'node:test'

import fs from 'node:fs'

import { EditorSelection, EditorState } from '@codemirror/state'

import { CHAT_TEXT_MAX, chipFromToken, chipLabel, chipToken, createChipOff, samePath, splitChips, tooLongBy, uniqueChips, withChips } from '../src/chat-chips.mjs'
import { pickedLines, selectedLines } from '../src/lines.mjs'

test('札の場所の文と、その逆（0.1.18、log-076）', () => {
  assert.equal(chipToken({ path: 'a/b.md', from: 10, to: 10 }), '@a/b.md#L10')
  assert.equal(chipToken({ path: 'a/b.md', from: 10, to: 12 }), '@a/b.md#L10-12')
  assert.equal(chipToken({ path: 'a/b.md' }), '@a/b.md')
  assert.deepEqual(chipFromToken('@a/b.md#L10-12'), { path: 'a/b.md', from: 10, to: 12 })
  assert.deepEqual(chipFromToken('@a/b.md'), { path: 'a/b.md' })
  assert.equal(chipFromToken('@a/b.md#L5-2'), null)
  assert.equal(chipFromToken('@me'), null)
})

test('札の文字：開いているノートの行は「10行目を選択」、別のノートは名前を付け、ノートの札は名前だけ。場所は出さない', () => {
  assert.equal(chipLabel({ path: 'p/script.md', from: 10, to: 10 }, 'p/script.md'), '10行目を選択')
  assert.equal(chipLabel({ path: 'p/script.md', from: 10, to: 12 }, 'p/script.md'), '10〜12行目を選択')
  assert.equal(chipLabel({ path: 'p/outline.md', from: 4, to: 4 }, 'p/script.md'), 'outline の4行目を選択')
  assert.equal(chipLabel({ path: 'p/outline.md' }, 'p/script.md'), 'outline')
  assert.equal(chipLabel({ path: 'p/plan.md', from: 1, to: 5, label: 'plan#上' }, null), 'plan#上')
  // Mod がフルパスに直した吹き出しの場所も、開いているノートと同じとみなす。
  assert.equal(chipLabel({ path: '/Users/u/V/p/script.md', from: 3, to: 3 }, 'p/script.md'), '3行目を選択')
  assert.equal(samePath('/x/p/a.md', 'p/a.md'), true)
  assert.equal(samePath('p/a.md', 'q/a.md'), false)
})

test('送る文：札の場所を頭の1行に並べ、空行のあとに打った文。同じ場所は1つ。吹き出しでは頭の1行を札に戻す', () => {
  const chips = [{ path: 'a.md', from: 1, to: 2 }, { path: 'a.md', from: 1, to: 2, auto: true }, { path: 'b.md' }]
  assert.equal(uniqueChips(chips).length, 2)
  const text = withChips(chips, 'ここを直して')
  assert.equal(text, '@a.md#L1-2 @b.md\n\nここを直して')
  assert.deepEqual(splitChips(text), { chips: [{ path: 'a.md', from: 1, to: 2 }, { path: 'b.md' }], body: 'ここを直して' })
  assert.equal(withChips([], 'そのまま'), 'そのまま')
  // スラッシュコマンドは、頭ではなく1行目の引数の後ろに付ける（Mod が / で始まる文をコマンドとして動かすため）。
  assert.equal(withChips(chips, '/backlog 表の幅を直す'), '/backlog 表の幅を直す @a.md#L1-2 @b.md')
  assert.equal(withChips(chips, '/backlog 直す\n2行目'), '/backlog 直す @a.md#L1-2 @b.md\n2行目')
  // 頭の1行が場所だけでなければ、札にしない（打った文の中の @ はそのまま）。
  assert.deepEqual(splitChips('@a.md を見て'), { chips: [], body: '@a.md を見て' })
  assert.deepEqual(splitChips('ふつうの文'), { chips: [], body: 'ふつうの文' })
})

test('読み込み直しで戻した札と、選んでいる行の札が同じ場所なら、1つにまとめる（0.1.18）', () => {
  const pinned = [{ path: 'a.md', from: 3, to: 5 }, { path: 'b.md' }]
  assert.deepEqual(uniqueChips([{ path: 'a.md', from: 3, to: 5, auto: true }, ...pinned]).map(chipToken), ['@a.md#L3-5', '@b.md'])
})

test('送る文の長さ：札の場所も入れて、ちょうど4000文字までは送れ、4001文字からは超えた分を返す。数え方と上限は Mod と同じ（0.1.18）', () => {
  assert.equal(tooLongBy('a'.repeat(4000)), 0)
  assert.equal(tooLongBy('a'.repeat(4001)), 1)
  assert.equal(tooLongBy(''), 0)
  const chips = [{ path: 'a.md', from: 1, to: 1 }] // '@a.md#L1' と空行で10文字
  assert.equal(tooLongBy(withChips(chips, 'a'.repeat(3990))), 0)
  assert.equal(tooLongBy(withChips(chips, 'a'.repeat(3991))), 1)
  assert.equal(tooLongBy(withChips(chips, 'a'.repeat(3995))), 5)
  assert.equal(tooLongBy(withChips(chips, `/x ${'a'.repeat(3988)}`)), 0) // スラッシュコマンドは空白1つで続ける
  assert.equal(tooLongBy(withChips(chips, `/x ${'a'.repeat(3989)}`)), 1)
  assert.equal(tooLongBy('😀'.repeat(2001)), 2) // Mod の slice と同じく、絵文字は2文字と数える
  const mod = fs.readFileSync(new URL('../../mod/hooks/chat.ts', import.meta.url), 'utf8')
  assert.equal(CHAT_TEXT_MAX, Number(/export const MAX_TEXT = (\d+)/.exec(mod)[1]))
})

test('送る文の長さ：超えるときは送る前に知らせて止まり、黙って切らない（main.mjs のソース）', () => {
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  const submit = main.slice(main.indexOf("box.addEventListener('submit'"), main.indexOf("input.addEventListener('keydown'", main.indexOf("box.addEventListener('submit'")))
  assert.match(submit, /const text = outgoing\(\)\n    if \(sayTooLong\(text\)\) return\n/)
  assert.ok(submit.indexOf('sayTooLong(text)') < submit.indexOf('sendState({ sendChat: { text, at } })'))
  assert.ok(submit.indexOf('sayTooLong(text)') < submit.indexOf("input.value = ''"))
  // 案内を出しているあいだに文・札・画像を変えたら、数を書き直す。
  assert.ok(main.includes("input.addEventListener('input', recheckLength)"))
  assert.match(main, /chipsBox\.hidden = !list\.length\n    recheckLength\(\)/)
  const images = main.slice(main.indexOf('const showImages = () =>'), main.indexOf('const addImages = async'))
  assert.match(images, /recheckLength\(\)/)
  const put = main.slice(main.indexOf('putInChat = (text) =>'), main.indexOf("$('chat-fold').addEventListener('click'"))
  assert.match(put, /recheckLength\(\)/)
})

// エディターの代わり。main.mjs の onUpdate と同じく、選び直すたびに pick を進める。
function editorWithLines(pane = 'left') {
  let state = EditorState.create({ doc: Array.from({ length: 20 }, (_, i) => `${i + 1}行目`).join('\n') })
  let pick = 0
  const run = (spec) => {
    const tr = state.update(spec)
    state = tr.state
    if (pickedLines({ transactions: [tr] })) pick += 1
  }
  return {
    run,
    select: (from, to = from) => run({ selection: EditorSelection.range(state.doc.line(from).from, state.doc.line(to).to) }),
    clear: () => run({ selection: { anchor: 0 } }),
    chip: () => {
      const lines = selectedLines(state)
      return lines && { path: 'a.md', ...lines, pane, pick }
    },
  }
}

test('行の札：送ったら外れ、選び直さずに続けて送っても付かない。同じ行でも選び直したらまた付く（0.1.19、log-081 の 2A）', () => {
  const editor = editorWithLines()
  const off = createChipOff()
  assert.equal(off.shown(editor.chip()), false)
  editor.select(10)
  assert.equal(off.shown(editor.chip()), true)
  off.hide(editor.chip())
  assert.equal(off.shown(editor.chip()), false)
  editor.clear()
  editor.select(10)
  assert.equal(off.shown(editor.chip()), true)
  off.hide(editor.chip())
  editor.select(10, 12)
  assert.equal(off.shown(editor.chip()), true)
  // ほかの行を選んでから、送った行に戻したときも付く。
  editor.select(10)
  assert.equal(off.shown(editor.chip()), true)
})

test('行の札：送ったあとに Claude がノートを書き換えて行の番号がずれても、外れたまま（0.1.19）', () => {
  const editor = editorWithLines()
  const off = createChipOff()
  editor.select(10)
  off.hide(editor.chip())
  editor.run({ changes: { from: 0, insert: '足した行\n足した行\n' } })
  assert.equal(editor.chip().from, 12)
  assert.equal(off.shown(editor.chip()), false)
  // 書き換えと同時に選択が動いたとき（元に戻すなど）も、選び直しに数えない。
  editor.run({ changes: { from: 0, to: 5 }, selection: { anchor: 5, head: 8 } })
  assert.equal(off.shown(editor.chip()), false)
})

test('行の札：左右の枠は別々に覚える。右へ移って戻っても、左で送った行は外れたまま（0.1.19）', () => {
  const left = editorWithLines('left')
  const right = editorWithLines('right')
  const off = createChipOff()
  left.select(3)
  right.select(5)
  right.select(3)
  off.hide(left.chip())
  assert.equal(off.shown(right.chip()), true)
  off.hide(right.chip())
  assert.equal(off.shown(right.chip()), false)
  assert.equal(off.shown(left.chip()), false)
  // 何も選ばずに送ったときは、何も覚えない。
  off.hide(null)
  assert.equal(off.shown(left.chip()), false)
})

test('行の札：送れたときだけ外す。長すぎるとき、つながっていないとき、送れなかったときは残す（main.mjs のソース）', () => {
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  const start = main.indexOf("box.addEventListener('submit'")
  const submit = main.slice(start, main.indexOf("input.addEventListener('keydown'", start))
  const at = (text) => {
    const i = submit.indexOf(text)
    assert.ok(i >= 0, text)
    return i
  }
  // 送る前に選んでいた行を控え、送れたことを確かめたあとで外す。送っているあいだに選び直した行は残る。
  assert.ok(at('sending || noPartner) return') < at('if (sayTooLong(text)) return'))
  assert.ok(at('if (sayTooLong(text)) return') < at('const sentLines = autoChip()'))
  assert.ok(at('const sentLines = autoChip()') < at('await sendState({ sendChat: { text, at } })'))
  assert.ok(submit.lastIndexOf('return\n') < at('chipOff.hide(sentLines)\n    drawChips()'))
  assert.equal(submit.split('chipOff.hide(').length, 2)
  // 選び直した数は、左は onUpdate で、右は STATE の知らせで進む。
  assert.ok(main.includes('if (pickedLines(update)) pickCount += 1'))
  assert.ok(main.includes("pane: 'left', pick: pickCount") && main.includes("pane: 'right', pick: rightState.pick"))
  assert.ok(main.includes('pick: pickCount,\n      excerpt: open') && main.includes('rightState.pick = data.pick'))
})
