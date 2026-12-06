import assert from 'node:assert/strict'
import test from 'node:test'

import { applyMention } from '../src/mention.mjs'
import { slashCandidates, slashQuery } from '../src/slash.mjs'

const COMMANDS = [
  { name: 'backlog', description: '改善のバックログを記録する' },
  { name: 'memo', description: '小さな直しをメモにためる' },
  { name: 'notedock:tasks', description: 'タスクの決まり' },
  { name: 'align', description: '作業の前に質問で認識を合わせる' },
]

test('/ の語は、文の先頭で、カーソルが最初の語の中にあるときだけ。置き換えるのは最初の語の全体', () => {
  assert.deepEqual(slashQuery('/', 1), { from: 0, to: 1, query: '' })
  assert.deepEqual(slashQuery('/bac', 4), { from: 0, to: 4, query: 'bac' })
  assert.deepEqual(slashQuery('/backlog 直す', 3), { from: 0, to: 8, query: 'ba' })
  assert.equal(slashQuery('/backlog 直す', 10), null)
  assert.equal(slashQuery('見て /memo', 8), null)
  assert.equal(slashQuery('memo', 2), null)
  assert.equal(slashQuery('/memo', 0), null)
})

test('打った文字で絞る。名前の頭（プラグインのあとの頭も）が先、名前か説明のどこかに合うものがあと', () => {
  assert.deepEqual(slashCandidates('', COMMANDS).map((c) => c.label), ['/backlog', '/memo', '/notedock:tasks', '/align'])
  assert.deepEqual(slashCandidates('ta', COMMANDS).map((c) => c.label), ['/notedock:tasks'])
  assert.deepEqual(slashCandidates('a', COMMANDS).map((c) => c.label), ['/align', '/backlog', '/notedock:tasks'])
  assert.deepEqual(slashCandidates('認識', COMMANDS).map((c) => c.label), ['/align'])
  assert.deepEqual(slashCandidates('zzz', COMMANDS), [])
  assert.deepEqual(slashCandidates('ta', [{ name: 'zeta' }, { name: 'p:tasks' }]).map((c) => c.label), ['/p:tasks', '/zeta'])
  assert.deepEqual(slashCandidates('MEMO', COMMANDS)[0], { kind: 'command', label: '/memo', detail: '小さな直しをメモにためる', insert: '/memo' })
})

test('一覧が無い（古い Mod）・形の違う項目は出さない', () => {
  assert.deepEqual(slashCandidates('', undefined), [])
  assert.deepEqual(slashCandidates('', [null, { name: 3 }, { name: '' }, { name: 'ok' }]).map((c) => c.label), ['/ok'])
})

test('選ぶと、最初の語をコマンドに替えて空白を1つ置く。後ろの文は残す', () => {
  assert.deepEqual(applyMention('/ba', slashQuery('/ba', 3), '/backlog'), { value: '/backlog ', caret: 9 })
  assert.deepEqual(applyMention('/ba 直す', slashQuery('/ba 直す', 2), '/backlog'), { value: '/backlog 直す', caret: 9 })
})
