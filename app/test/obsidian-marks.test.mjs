// 小さい表示の3つ（0.1.15。A-004 proposals.md の「そのほかの小さい所」）：行末の ^ブロックID を目立たなくする、脚注 [^1] を脚注として出す、
// - [/] と - [-] を箱として出す（Obsidian と同じ意味：途中、取りやめ）。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'

import { listItemStarts } from '../src/hanging.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { hiddenRanges, noteContext, previewField, setMode } from '../src/preview.mjs'
import { CheckboxWidget, TaskStatusWidget } from '../src/widgets.mjs'
import { parsed } from './parsed.mjs'

function make(doc, cursor = doc.length) {
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of({ path: 'a.md', known: new Set(['a.md']) }), previewField],
  }))
}

function nodes(state, name) {
  const found = []
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === name) found.push(state.doc.sliceString(node.from, node.to))
    },
  })
  return found
}

// 付いている印（mark と line）の class と、その範囲の文字（line は行の番号）。
function classed(state, name) {
  const out = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    const cls = deco.spec.class ?? ''
    if (cls.split(' ').includes(name)) out.push(to > from ? state.doc.sliceString(from, to) : state.doc.lineAt(from).number)
  })
  return out
}

function widgets(state, type) {
  const out = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    if (deco.spec.widget instanceof type) out.push({ text: state.doc.sliceString(from, to), widget: deco.spec.widget })
  })
  return out
}

test('^ブロックID：行末にあり、前が空白か行の頭のものだけ。薄くするだけで文字は残す', () => {
  const doc = 'ふつうの文 ^abc-1\n\n^solo\n\nx^no\n\n途中 ^mid の文\n\n`code ^c`\n\nend'
  const state = make(doc)
  assert.deepEqual(nodes(state, 'BlockId'), ['^abc-1', '^solo'])
  assert.deepEqual(classed(state, 'cm-block-id'), ['^abc-1', '^solo'])
  assert.deepEqual(hiddenRanges(state), ['`', '`'], 'ID は隠さない（隠すのはコードの印だけ）')
})

test('^ブロックID：のぞくだけの表示では、Obsidian の閲覧と同じく見せない', () => {
  const state = make('文 ^abc\n\nend').update({ effects: setMode.of('reading') }).state
  assert.ok(hiddenRanges(state).includes('^abc'))
})

test('脚注：本文の [^1] は上付きの番号。カーソルが触れていれば文字のまま', () => {
  const doc = '本文[^1] と[^note]。\n\n[^1]: 一つ目の 脚注\n[^note]: 一語\n\nend'
  const state = make(doc)
  assert.deepEqual(nodes(state, 'FootnoteRef'), ['[^1]', '[^note]'])
  assert.deepEqual(classed(state, 'cm-footnote-ref'), ['1', 'note'])
  assert.deepEqual(hiddenRanges(state), ['[^', ']', '[^', ']', '[^', ']', '[^', ']'])
  const near = make(doc, 3)
  assert.deepEqual(classed(near, 'cm-footnote-ref'), ['note'], 'カーソルのある [^1] は文字のまま')
})

test('脚注：行の頭の [^1]: は中身の行。1語だけの中身（リンクの定義として読まれる）も同じ。カーソルの行は記号を出す', () => {
  const doc = '本文[^1]\n\n[^1]: 一つ目の 脚注\n\n[^2]: 一語\n\nend'
  const state = make(doc)
  assert.deepEqual(nodes(state, 'FootnoteLabel'), ['[^1]'])
  assert.deepEqual(classed(state, 'cm-footnote-def'), [3, 5])
  assert.deepEqual(classed(state, 'cm-footnote-label'), ['1', '2'])
  const onLine = make(doc, doc.indexOf('一語'))
  assert.deepEqual(classed(onLine, 'cm-footnote-label'), ['1'])
  assert.deepEqual(classed(onLine, 'cm-footnote-def'), [3, 5], '行の見た目はカーソルがあっても同じ')
})

test('脚注：[^1](URL) はふつうのリンク、空白のある [^a b] は脚注にしない', () => {
  const state = make('[^1](https://example.com) と [^a b]\n')
  assert.deepEqual(nodes(state, 'FootnoteRef'), [])
  assert.equal(nodes(state, 'Link').length, 2)
})

test('- [/] と - [-]：見せるだけの箱。取りやめは文字に取り消し線。ほかの文字やカーソルの行は今までどおり', () => {
  const doc = '- [/] 途中のこと\n- [-] やめたこと\n1. [/] 番号\n- [?] ほかの印\n- 文の中の [/] は箱にしない\n- [ ] ふつう\n\nend'
  const state = make(doc)
  const boxes = widgets(state, TaskStatusWidget)
  assert.deepEqual(boxes.map((b) => [b.text, b.widget.kind]), [['[/]', 'progress'], ['[-]', 'cancelled'], ['[/]', 'progress']])
  assert.deepEqual(classed(state, 'cm-task-cancelled'), ['やめたこと'])
  assert.equal(widgets(state, CheckboxWidget).length, 1, 'ふつうのチェックボックスは今までどおり')
  // 記号（- と 1.）は箱の行では隠す。
  assert.ok(hiddenRanges(state).filter((text) => text === '- ' || text === '1. ').length >= 3)
  const onLine = make(doc, 3)
  assert.deepEqual(widgets(onLine, TaskStatusWidget).map((b) => b.widget.kind), ['cancelled', 'progress'], 'カーソルのある行は文字のまま')
})

test('- [/] と - [-]：折り返した2行目は、箱のあとの文字の先頭に揃える（ぶら下げ字下げ）', () => {
  const doc = '- [/] 途中\n- [-] 取りやめ\n- [?] ほか'
  const state = parsed(EditorState.create({ doc, extensions: [noteMarkdown()] }))
  assert.deepEqual(listItemStarts(state).map(({ text }) => doc.slice(text, doc.indexOf('\n', text) < 0 ? undefined : doc.indexOf('\n', text))), ['途中', '取りやめ', '[?] ほか'])
})

test('コードブロック・行内コード・表の中では、[^1]、^id、![[ノート]]、- [/] が当たらない（表の ![[ノート]] だけは [[ノート]] と同じくリンク）', () => {
  const doc = [
    '```',
    '[^1] と ![[Note]] ^abc',
    '- [/] 途中',
    '```',
    '',
    '行内 `[^1] ![[Note]] ^abc` と `- [/] x`',
    '',
    '| 名前 | メモ |',
    '|---|---|',
    '| x ^abc | y[^1] |',
    '| - [/] z | ![[Note]] |',
    '',
    'end',
  ].join('\n')
  const state = make(doc)
  assert.deepEqual(nodes(state, 'BlockId'), [])
  assert.deepEqual(nodes(state, 'FootnoteRef'), [])
  assert.deepEqual(nodes(state, 'FootnoteLabel'), [])
  assert.deepEqual(widgets(state, TaskStatusWidget), [])
  // ![[Note]] は、コードの中では読まず、表のマスでは [[Note]] と同じく読む（表は部品で描き、マスの中はリンクで出す）。
  assert.deepEqual(nodes(state, 'NoteEmbed'), ['![[Note]]'])
})

test('表のあとの段落では、^id と [^1] を今までどおり読む（表の読み取りの印が残らない）', () => {
  const state = make('| a | b |\n|---|---|\n| x ^in | y |\n\n表のあと[^2] ^after\n\nend')
  assert.deepEqual(nodes(state, 'BlockId'), ['^after'])
  assert.deepEqual(nodes(state, 'FootnoteRef'), ['[^2]'])
})
