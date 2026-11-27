import assert from 'node:assert/strict'
import test from 'node:test'

import { TRAIL_MAX, pickReturnNote, pushTrail, returnCandidates, trailAfterReturn } from '../src/note-trail.mjs'

test('pushTrail：開いた順に末尾へ足す。直前と同じノートは足さずに書き方だけ新しくする。上限を超えたら古いものから捨てる', () => {
  let trail = []
  for (const path of ['a.md', 'Tasks/t.md', 'Tasks/T.md', 'b.md', 'a.md']) trail = pushTrail(trail, path)
  assert.deepEqual(trail, ['a.md', 'Tasks/T.md', 'b.md', 'a.md'])
  // もとの配列は変えない。
  const before = ['x.md']
  pushTrail(before, 'y.md')
  assert.deepEqual(before, ['x.md'])
  // 空・文字でないものは足さない。
  assert.deepEqual(pushTrail(['x.md'], ''), ['x.md'])
  assert.deepEqual(pushTrail(null, 'x.md'), ['x.md'])
  let long = []
  for (let i = 0; i < TRAIL_MAX + 5; i++) long = pushTrail(long, `n${i}.md`)
  assert.equal(long.length, TRAIL_MAX)
  assert.equal(long[0], 'n5.md')
  assert.equal(long.at(-1), `n${TRAIL_MAX + 4}.md`)
})

test('pickReturnNote：覚えた順を新しいほうからさかのぼり、今消したノートの前に開いていたノートを返す', () => {
  const trail = ['Daily/2026-11-27.md', 'Weekly/2026-W48.md', 'Tasks/買い物.md']
  assert.deepEqual(pickReturnNote(trail, { gone: ['Tasks/買い物.md'] }), { path: 'Weekly/2026-W48.md', index: 1 })
})

test('pickReturnNote：今消したノートと、一緒に移した子は飛ばす（大文字小文字・濁点・.md の違いもそろえる）', () => {
  const trail = ['memo.md', 'Tasks/親.md', 'Tasks/子.md', 'Tasks/孫.md', 'Tasks/親.md']
  const gone = ['tasks/親', 'Tasks/子.md', 'Tasks/孫.md'.normalize('NFD')]
  assert.deepEqual(pickReturnNote(trail, { gone }), { path: 'memo.md', index: 0 })
})

test('pickReturnNote：もうないノート（名前を変えた・ゴミ箱へ移した）は飛ばす', () => {
  const trail = ['a.md', 'old-name.md', 'Tasks/t.md']
  const has = new Set(['a.md', 'Tasks/t.md'])
  assert.deepEqual(pickReturnNote(trail, { gone: ['Tasks/t.md'], exists: (path) => has.has(path) }), { path: 'a.md', index: 0 })
})

test('pickReturnNote：自分自身が続いているとき・あいだに挟まっているときも、自分は飛ばす', () => {
  const trail = ['a.md', 'Tasks/t.md', 'Tasks/t.md', 'b.md', 'Tasks/T.md']
  assert.deepEqual(pickReturnNote(trail, { gone: ['Tasks/t.md'] }), { path: 'b.md', index: 3 })
  assert.deepEqual(pickReturnNote(['Tasks/t.md', 'Tasks/t.md'], { gone: ['Tasks/t.md'] }), null)
})

test('pickReturnNote：戻れるノートがなければ null（覚えがない・全部消した・全部もうない）', () => {
  assert.equal(pickReturnNote([], { gone: ['Tasks/t.md'] }), null)
  assert.equal(pickReturnNote(null), null)
  assert.equal(pickReturnNote(['Tasks/t.md'], { gone: ['Tasks/t.md'] }), null)
  assert.equal(pickReturnNote(['a.md', 'Tasks/t.md'], { gone: ['Tasks/t.md'], exists: () => false }), null)
})

test('returnCandidates：前のノートを先に、リンク元のノートをその次に試す。前のノートがなければリンク元だけ', () => {
  const trail = ['a.md', 'Tasks/t.md']
  assert.deepEqual(returnCandidates(trail, { gone: ['Tasks/t.md'], fallback: 'Weekly/W48.md' }), [
    { path: 'a.md', index: 0 },
    { path: 'Weekly/W48.md', index: null },
  ])
  assert.deepEqual(returnCandidates(['Tasks/t.md'], { gone: ['Tasks/t.md'], fallback: 'Weekly/W48.md' }), [{ path: 'Weekly/W48.md', index: null }])
})

test('returnCandidates：リンク元が前のノートと同じなら1回だけ。リンク元も一緒に移した（親のタスクごと消した）なら入れない。どちらもなければ空', () => {
  assert.deepEqual(returnCandidates(['Weekly/W48.md', 'Tasks/t.md'], { gone: ['Tasks/t.md'], fallback: 'weekly/w48' }), [{ path: 'Weekly/W48.md', index: 0 }])
  assert.deepEqual(returnCandidates(['Tasks/t.md'], { gone: ['Tasks/t.md', 'Tasks/親.md'], fallback: 'Tasks/親.md' }), [])
  assert.deepEqual(returnCandidates([], { gone: ['Tasks/t.md'] }), [])
  assert.deepEqual(returnCandidates(['a.md', 'Tasks/t.md'], { gone: ['Tasks/t.md'], exists: () => false, fallback: '' }), [])
})

test('trailAfterReturn：戻り先より後ろを捨て、戻り先を末尾にする（続けて削除したときに、その前のノートへ戻れるように）', () => {
  const trail = ['x.md', 'a.md', 'Tasks/t.md']
  const pick = pickReturnNote(trail, { gone: ['Tasks/t.md'] })
  const next = trailAfterReturn(trail, pick)
  assert.deepEqual(next, ['x.md', 'a.md'])
  // 続けて a.md を消すと x.md へ戻る。
  assert.deepEqual(pickReturnNote(next, { gone: ['a.md'] }), { path: 'x.md', index: 0 })
})
