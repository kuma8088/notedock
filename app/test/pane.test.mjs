import assert from 'node:assert/strict'
import test from 'node:test'

import { MSG, createReplyWaiters, draftKey, isPaneMessage, pickDraft, rightPaneUrl, strandedDrafts, targetPane } from '../src/pane.mjs'

test('右の枠は、左と同じ言語をリンクの lang で渡して開く（開いたあとに全体の設定が変わっても左右で割れない）', () => {
  assert.equal(rightPaneUrl('ja'), '/?pane=right&lang=ja')
  assert.equal(rightPaneUrl('en'), '/?pane=right&lang=en')
})

test('同じアドレスから来た pane: の連絡だけを受け付ける', () => {
  const ok = { origin: 'http://localhost:8795', data: { type: 'pane:open', path: 'a.md' }, source: 'R' }
  assert.equal(isPaneMessage(ok, { origin: 'http://localhost:8795' }), true)
  assert.equal(isPaneMessage(ok, { origin: 'http://localhost:8795', source: 'R' }), true)
  assert.equal(isPaneMessage(ok, { origin: 'http://localhost:8795', source: 'X' }), false)
  assert.equal(isPaneMessage({ ...ok, origin: 'http://evil.test' }, { origin: 'http://localhost:8795' }), false)
  assert.equal(isPaneMessage({ ...ok, data: { type: 'other' } }, { origin: 'http://localhost:8795' }), false)
  assert.equal(isPaneMessage({ ...ok, data: 'pane:open' }, { origin: 'http://localhost:8795' }), false)
  assert.equal(isPaneMessage({ ...ok, data: null }, { origin: 'http://localhost:8795' }), false)
})

test('連絡の種類の名前は重ならない', () => {
  assert.equal(MSG.OPEN, 'pane:open')
  assert.equal(MSG.STATE, 'pane:state')
  assert.equal(MSG.CLOSE, 'pane:close')
  assert.equal(new Set(Object.values(MSG)).size, Object.values(MSG).length)
})

test('ふつうのクリックは操作中の枠、Cmd+クリックは反対側', () => {
  assert.equal(targetPane({ meta: false, from: 'sidebar', active: 'left' }), 'left')
  assert.equal(targetPane({ meta: false, from: 'sidebar', active: 'right' }), 'right')
  assert.equal(targetPane({ meta: true, from: 'sidebar', active: 'left' }), 'right')
  assert.equal(targetPane({ meta: true, from: 'sidebar', active: 'right' }), 'left')
  assert.equal(targetPane({ meta: false, from: 'right', active: 'left' }), 'right')
  assert.equal(targetPane({ meta: true, from: 'left', active: 'right' }), 'right')
  assert.equal(targetPane({ meta: true, from: 'right', active: 'right' }), 'left')
})

test('右の枠の一時保存は別のキー', () => {
  assert.equal(draftKey('v1', 'a/b.md', 'left'), 'draft:v1:a/b.md')
  assert.equal(draftKey('v1', 'a/b.md', 'right'), 'draft:v1:a/b.md:right')
})

test('どの一時保存を戻すかの選び方', () => {
  const L = { text: 'L' }
  const R = { text: 'R' }
  assert.deepEqual(pickDraft({ pane: 'right', left: L, right: R, rightOpen: true }), { draft: R, removeRight: false })
  assert.deepEqual(pickDraft({ pane: 'right', left: L, right: null, rightOpen: true }), { draft: null, removeRight: false })
  assert.deepEqual(pickDraft({ pane: 'left', left: L, right: R, rightOpen: false }), { draft: L, removeRight: false })
  assert.deepEqual(pickDraft({ pane: 'left', left: null, right: R, rightOpen: false }), { draft: R, removeRight: true })
  assert.deepEqual(pickDraft({ pane: 'left', left: null, right: R, rightOpen: true }), { draft: null, removeRight: false })
})

test('取り残された一時保存：今その枠で開いていて保存できるノートの分だけを除く', () => {
  const keys = ['access-token', draftKey('v1', 'a.md', 'left'), draftKey('v1', 'a.md', 'right'), draftKey('v1', 'b:c/左 **x**.md', 'right'), draftKey('v10', 'other.md', 'left'), 'folds:v1:a.md']
  const all = [{ path: 'a.md', pane: 'left' }, { path: 'a.md', pane: 'right' }, { path: 'b:c/左 **x**.md', pane: 'right' }]
  assert.deepEqual(strandedDrafts(keys, 'v1', { left: null, right: null }), all)
  // 同じノートでも、別の枠の一時保存は戻らないので残る
  assert.deepEqual(strandedDrafts(keys, 'v1', { left: 'a.md', right: null }), [all[1], all[2]])
  assert.deepEqual(strandedDrafts(keys, 'v1', { left: null, right: 'a.md' }), [all[0], all[2]])
  assert.deepEqual(strandedDrafts(keys, 'v1', { left: 'a.md', right: 'b:c/左 **x**.md' }), [all[1]])
  assert.deepEqual(strandedDrafts([], 'v1', { left: 'a.md', right: null }), [])
})

test('返事の待ち：同じ id の返事だけで解ける。切れたあとに遅れて来た返事で、次の待ちを解かない', async () => {
  const timers = []
  const waiters = createReplyWaiters({ setTimer: (fn) => timers.push(fn) - 1, clearTimer: (index) => (timers[index] = null) })
  const first = waiters.wait(5000, { dirty: true })
  // 5秒たって切れる
  timers[0]()
  assert.deepEqual(await first.promise, { dirty: true })
  const second = waiters.wait(5000, { dirty: true })
  assert.notEqual(second.id, first.id)
  // 前の頼みごとへの遅れた返事・id のない返事では解けない
  assert.equal(waiters.answer(first.id, { dirty: false }), false)
  assert.equal(waiters.answer(undefined, { dirty: false }), false)
  assert.equal(waiters.size, 1)
  // 同じ id の返事で解ける。2度目は何もしない
  assert.equal(waiters.answer(second.id, { dirty: false }), true)
  assert.deepEqual(await second.promise, { dirty: false })
  assert.equal(waiters.answer(second.id, { dirty: true }), false)
  assert.equal(timers[1], null)
  // 読み込み直した枠（別に作った控え）の id とも重ならない
  assert.notEqual(createReplyWaiters({ setTimer: () => 0, clearTimer: () => {} }).wait(1, null).id, second.id)
})

test('返事の待ち：answerAll は、待っているものを全部同じ結果で解く（枠を閉じて、もう返事が来ないとき）', async () => {
  const timers = []
  const waiters = createReplyWaiters({ setTimer: (fn) => timers.push(fn) - 1, clearTimer: (index) => (timers[index] = null) })
  const a = waiters.wait(5000, { dirty: true })
  const b = waiters.wait(5000, { dirty: true })
  waiters.answerAll({ dirty: true, closed: true })
  assert.deepEqual(await a.promise, { dirty: true, closed: true })
  assert.deepEqual(await b.promise, { dirty: true, closed: true })
  assert.equal(waiters.size, 0)
  assert.deepEqual(timers, [null, null])
  // 解いたあとの返事は何もしない
  assert.equal(waiters.answer(a.id, { dirty: false }), false)
})
