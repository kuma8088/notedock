import assert from 'node:assert/strict'
import { test } from 'node:test'

import { aliasHits, bodyHits, lineParts } from '../src/switcher-search.mjs'

const ALIASES = [
  { path: 'p/Project Alpha.md', aliases: ['アルファ', 'PA'] },
  { path: 'b.md', aliases: ['ベータ'] },
  { path: 'hidden.md', aliases: ['アルファ2'] },
]
const NOTES = ['p/Project Alpha.md', 'b.md', 'c.md']

test('別名に打った文字を含むノートを返す。名前で出したノートと、一覧にないノートは除く', () => {
  assert.deepEqual(aliasHits(ALIASES, 'アルファ', NOTES, new Set()), [{ path: 'p/Project Alpha.md', alias: 'アルファ' }])
  assert.deepEqual(aliasHits(ALIASES, 'pa', NOTES, new Set()), [{ path: 'p/Project Alpha.md', alias: 'PA' }], '大文字小文字は区別しない')
  assert.deepEqual(aliasHits(ALIASES, 'アルファ', NOTES, new Set(['p/Project Alpha.md'])), [])
  assert.deepEqual(aliasHits(ALIASES, '', NOTES, new Set()), [])
  assert.deepEqual(aliasHits(ALIASES, 'ない', NOTES, new Set()), [])
})

test('本文の結果は、パスのあるものを全部返す（上に出したノートも除かない）', () => {
  const result = { notes: [{ path: 'a.md', line: 'x' }, { line: 'パスなし' }, { path: 'b.md', line: 'y' }] }
  assert.deepEqual(bodyHits(result).map((hit) => hit.path), ['a.md', 'b.md'])
  assert.deepEqual(bodyHits(null), [])
})

test('結果の行を、語の前・語・語のあとに分ける。切った行には … を添える', () => {
  assert.deepEqual(lineParts({ line: '今日は Alpha の会議', at: 4, length: 5 }), { before: '今日は ', word: 'Alpha', after: ' の会議' })
  assert.deepEqual(lineParts({ line: 'ab語cd', at: 2, length: 1, cutStart: true, cutEnd: true }), { before: '…ab', word: '語', after: 'cd…' })
  // 行の頭の字下げは落とす。
  assert.deepEqual(lineParts({ line: '    - 語', at: 6, length: 1 }), { before: '- ', word: '語', after: '' })
  // 位置が行の外を指していても、行の中に収める。
  assert.deepEqual(lineParts({ line: 'abc', at: 10, length: 5 }), { before: 'abc', word: '', after: '' })
})
