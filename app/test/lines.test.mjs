import assert from 'node:assert/strict'
import test from 'node:test'

import { EditorSelection, EditorState } from '@codemirror/state'

import { EXCERPT_MAX, excerptFrom, excerptOf, linesFrom, selectedExcerpt, selectedLines } from '../src/lines.mjs'

const DOC = 'a\nbb\nccc\ndddd\n'
const at = (anchor, head) => EditorState.create({ doc: DOC, selection: EditorSelection.single(anchor, head) })

test('何も選んでいなければ null', () => {
  assert.equal(selectedLines(at(3)), null)
})

test('1行の中の選択は、その行だけ', () => {
  assert.deepEqual(selectedLines(at(2, 4)), { from: 2, to: 2 })
})

test('複数行の選択は、始まりの行から終わりの行まで。逆向きに選んでも同じ', () => {
  assert.deepEqual(selectedLines(at(3, 8)), { from: 2, to: 3 })
  assert.deepEqual(selectedLines(at(8, 3)), { from: 2, to: 3 })
})

test('行ごと選んで次の行の頭で終わるときは、次の行を含めない', () => {
  // 2行目の頭（2）から4行目の頭（9）まで
  assert.deepEqual(selectedLines(at(2, 9)), { from: 2, to: 3 })
})

test('右の枠から届いた値は、正しい形のときだけ使う', () => {
  assert.deepEqual(linesFrom({ from: 2, to: 5 }), { from: 2, to: 5 })
  assert.equal(linesFrom({ from: 0, to: 5 }), null)
  assert.equal(linesFrom({ from: 5, to: 2 }), null)
  assert.equal(linesFrom({ from: '1', to: 2 }), null)
  assert.equal(linesFrom(null), null)
})

test('選んでいる文の最初の部分：空白と改行をまとめ、行の頭の Markdown の印を外し、長ければ切って … を付ける', () => {
  assert.equal(selectedExcerpt(at(3)), '')
  assert.equal(selectedExcerpt(at(2, 8)), 'bb ccc')
  assert.equal(excerptOf('## 見出し'), '見出し')
  assert.equal(excerptOf('- [ ] やること\n- 次'), 'やること 次')
  assert.equal(excerptOf('> 1. 引用の番号'), '引用の番号')
  assert.equal(excerptOf('   \n  '), '')
  const long = 'Obsidian などで .md のノートを開いて、そのまま書けます'
  assert.equal(excerptOf(long), 'Obsidian などで .md のノートを開い…')
  assert.equal([...excerptOf(long)].length, EXCERPT_MAX + 1)
  // 絵文字のような2つの符号で書く文字も、途中で切らない。
  assert.equal(excerptOf('😀'.repeat(30)), '😀'.repeat(EXCERPT_MAX) + '…')
  assert.equal(excerptFrom(5), '')
  assert.equal(excerptFrom('a\n b'), 'a b')
})
