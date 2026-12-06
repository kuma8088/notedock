import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'

import { keyLabel } from '../src/keys.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { hrefAt, noteContext } from '../src/preview.mjs'
import { checklistSpec, commentSpec, lineKindSpec } from '../src/toolbar.mjs'

// 0.1.7：Obsidian 1.15.1 の最初からのキー4つ（Cmd+L、Cmd+/、Cmd+D、Option+Enter）。本人の決定 A-004 log-020。

function make(doc, from = doc.length, to = from) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(from, to),
    extensions: [noteMarkdown(), EditorState.allowMultipleSelections.of(true), noteContext.of({ path: 'a/b.md', known: new Set(['a/c.md']) })],
  })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return state
}
const apply = (state, spec) => {
  const next = state.update(spec).state
  ensureSyntaxTree(next, next.doc.length, 5000)
  return next
}
const text = (state) => state.doc.toString()
// 行の全部を選んで Cmd+L を押したあとの文字。
const checklist = (doc) => {
  const state = make(doc, 0, doc.length)
  return text(apply(state, checklistSpec(state)))
}

// ---- Cmd+L（editor:toggle-checklist-status） ----

test('Cmd+L は Obsidian と同じく、文字→空の箱→[x]→空の箱と回り、箱は外さない', () => {
  assert.equal(checklist('a'), '- [ ] a')
  assert.equal(checklist('- a'), '- [ ] a')
  assert.equal(checklist('- [ ] a'), '- [x] a')
  assert.equal(checklist('- [x] a'), '- [ ] a')
  assert.equal(checklist('- [X] a'), '- [ ] a')
  assert.equal(checklist('- [/] a'), '- [ ] a', 'x 以外の印も埋まった箱として扱う')
  assert.equal(checklist(''), '- [ ] ')
  assert.equal(checklist('# 見出し'), '- [ ] # 見出し')
})

test('Cmd+L は番号・記号・字下げ・引用の > を残す', () => {
  assert.equal(checklist('1. a'), '1. [ ] a')
  assert.equal(checklist('1. [ ] a'), '1. [x] a')
  assert.equal(checklist('3) a'), '3) [ ] a')
  assert.equal(checklist('* a'), '* [ ] a')
  assert.equal(checklist('  - a'), '  - [ ] a')
  assert.equal(checklist('\t- [x] a'), '\t- [ ] a')
  assert.equal(checklist('> a'), '> - [ ] a')
  assert.equal(checklist('> - [ ] a'), '> - [x] a')
  assert.equal(checklist('> > a'), '> > - [ ] a')
})

test('Cmd+L で複数の行を選んだときは、Obsidian と同じく行の組み合わせで決まる', () => {
  assert.equal(checklist('- [ ] a\n- [x] b'), '- [x] a\n- [x] b', '空の箱が1つでもあれば全部 [x]')
  assert.equal(checklist('- [x] a\n- [x] b'), '- [ ] a\n- [ ] b', '全部埋まっていれば全部空の箱')
  assert.equal(checklist('a\n\nb'), '- [ ] a\n\n- [ ] b', '空の行はそのまま')
  // 箱のない行が混ざると、箱のある行は箱が外れる（Obsidian 1.15.1 の toggleCheckList のコードのまま）。
  assert.equal(checklist('- [ ] a\nb'), '- a\n- [ ] b')
})

test('Cmd+L はカーソルの行だけを変え、行の全体を選んだときは次の行に付けない', () => {
  const doc = 'あ\nい'
  const state = make(doc, 0, 2)
  assert.equal(text(apply(state, checklistSpec(state))), '- [ ] あ\nい')
  const empty = make('')
  const next = apply(empty, checklistSpec(empty))
  assert.equal(next.selection.main.head, 6, 'カーソルは箱のあとへ行く')
})

test('Cmd+L は「タスクにする」で作った行でも文字だけを変える（タスクのノートの status はボタンと同じく変えない）', () => {
  const line = '- [[Tasks/2026-12-06 買い物|→タスク]] 買い物'
  assert.equal(checklist(line), '- [ ] [[Tasks/2026-12-06 買い物|→タスク]] 買い物')
  const state = make(line, 0, line.length)
  const spec = checklistSpec(state)
  assert.deepEqual(Object.keys(spec).sort(), ['changes', 'scrollIntoView', 'selection'], '文書の変更だけで、ほかの効果は出さない')
})

test('チェックのボタンの動き（2回目で箱を外す）は変えない', () => {
  let state = make('a')
  state = apply(state, lineKindSpec(state, 'task'))
  assert.equal(text(state), '- [ ] a')
  state = apply(state, lineKindSpec(state, 'task'))
  assert.equal(text(state), 'a')
})

// ---- Cmd+/（editor:toggle-comments） ----

// 2回押すと元に戻るか。first は1回目のあとの文字。
function roundTrip(doc, from, to, first) {
  let state = make(doc, from, to)
  state = apply(state, commentSpec(state))
  assert.equal(text(state), first)
  state = apply(state, commentSpec(state))
  assert.equal(text(state), doc, '2回目で元に戻る')
  return state
}

test('Cmd+/ はカーソルの語を %% で囲み、語を選んだままにする', () => {
  const doc = 'foo bar baz'
  let state = make(doc, 5)
  state = apply(state, commentSpec(state))
  assert.equal(text(state), 'foo %%bar%% baz')
  assert.equal(state.sliceDoc(state.selection.main.from, state.selection.main.to), 'bar')
  roundTrip(doc, 5, 5, 'foo %%bar%% baz')
})

test('Cmd+/ は語のない所では %%%% を入れ、カーソルを間に置く', () => {
  const doc = 'foo  bar'
  let state = make(doc, 4)
  state = apply(state, commentSpec(state))
  assert.equal(text(state), 'foo %%%% bar')
  assert.equal(state.selection.main.head, 6)
  roundTrip(doc, 4, 4, 'foo %%%% bar')
})

test('Cmd+/ は選んだ所を囲み、もう一度で外す（1行・複数行・行の途中から・次の行の頭まで）', () => {
  roundTrip('あいう えお', 0, 3, '%%あいう%% えお')
  roundTrip('a\nb\nc', 0, 3, '%%a\nb%%\nc')
  roundTrip('abc\ndef', 1, 5, 'a%%bc\nd%%ef')
  roundTrip('a\nb\n', 0, 4, '%%a\nb\n%%')
})

test('Cmd+/ はコメントの中なら %% を外す（カーソルが端にあっても）', () => {
  const doc = '前 %%メモ%% 後'
  for (const at of [doc.indexOf('メ'), doc.indexOf('%%'), doc.lastIndexOf('%%') + 2]) {
    const state = make(doc, at)
    assert.equal(text(apply(state, commentSpec(state))), '前 メモ 後', `位置 ${at}`)
  }
  const block = '%%\n行1\n行2\n%%\n本文'
  const state = make(block, block.indexOf('行2'))
  assert.equal(text(apply(state, commentSpec(state))), '\n行1\n行2\n\n本文')
})

test('Cmd+/ は端がコメントにかかる選択を、そのコメントまで広げて1つにする', () => {
  const doc = 'aa %%bb%% cc'
  const state = make(doc, doc.indexOf('b') + 1, doc.length)
  assert.equal(text(apply(state, commentSpec(state))), 'aa %%bb cc%%')
  const head = make(doc, 0, doc.indexOf('b') + 1)
  assert.equal(text(apply(head, commentSpec(head))), '%%aa bb%% cc')
})

test('Cmd+/ はコードの中の %% を数えない', () => {
  const doc = '`a %% b` テキスト'
  const state = make(doc, doc.indexOf('テ') + 1)
  assert.equal(text(apply(state, commentSpec(state))), '`a %% b` %%テキスト%%')
})

// ---- Option+Enter（editor:follow-link） ----

test('Option+Enter で開くのは、カーソルのあるリンクの行き先（押したときと同じ）', () => {
  const at = (doc, needle, shift = 1) => hrefAt(make(doc), doc.indexOf(needle) + shift)
  assert.equal(at('前 [[c]] 後', 'c'), '/a/c.md')
  assert.equal(at('前 [[c]] 後', ']]', 2), '/a/c.md', 'リンクのすぐ後ろでも開く')
  assert.equal(at('前 [[c|名前]] 後', '名前'), '/a/c.md')
  assert.equal(at('前 [文字](../x.md) 後', '文字'), '../x.md')
  assert.equal(at('前 [文字](https://example.com/a) 後', 'example'), 'https://example.com/a')
  assert.equal(at('前 <https://example.com/b> 後', 'example'), 'https://example.com/b')
  assert.equal(at('前 https://example.com/c 後', 'example'), 'https://example.com/c')
})

test('Option+Enter はリンクでない所・開けないファイル・画像では何も開かない', () => {
  const at = (doc, needle) => hrefAt(make(doc), doc.indexOf(needle) + 1)
  assert.equal(at('ただの 文字', '文字'), null)
  assert.equal(at('前 [[資料.pdf]] 後', '資料'), null)
  assert.equal(at('前 ![絵](x.png) 後', '絵'), null)
  assert.equal(at('前 ![絵](x.png) 後', 'png'), null, '画像の URL の上でも開かない')
})

// ---- キーの割り当てと案内 ----

const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')

test('4つのキーは、CodeMirror の最初からのキー（Mod-d、Mod-/）より先に割り当てる', () => {
  const keys = main.slice(main.indexOf('const editorKeys = keymap.of(['), main.indexOf('])', main.indexOf('const editorKeys = keymap.of([')))
  const first = Math.min(keys.indexOf('...searchKeymap'), keys.indexOf('...defaultKeymap'))
  for (const [key, run] of [['Mod-l', 'runSpec(checklistSpec)'], ['Mod-/', 'runSpec(commentSpec)'], ['Mod-d', 'deleteLine'], ['Alt-Enter', 'followLinkAtCursor']]) {
    const at = keys.indexOf(`{ key: '${key}', run: ${run}, preventDefault: true }`)
    assert.ok(at >= 0, `${key} がある`)
    assert.ok(at < first, `${key} が最初からのキーより先`)
  }
})

test('チェックのボタンの名前にキーを書き、Windows では Ctrl+L と出す', () => {
  assert.match(html, /aria-label="チェック" data-hint="チェック項目（Cmd\+L）"/)
  assert.equal(keyLabel('チェック項目（Cmd+L）', false), 'チェック項目（Ctrl+L）')
})
