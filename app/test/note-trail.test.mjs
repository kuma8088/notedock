import assert from 'node:assert/strict'
import test from 'node:test'

import { TRAIL_MAX, openReturn, pickReturnNote, pushTrail, returnCandidates, stillOnGone, trailAfterReturn } from '../src/note-trail.mjs'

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

test('trailAfterReturn：覚えた数がちょうど上限のときも、一番古いノートをなくさない（戻り先を開いて上限で古いものが押し出されても）', () => {
  const trail = Array.from({ length: TRAIL_MAX - 1 }, (_, i) => `n${i}.md`).concat('Tasks/t.md')
  assert.equal(trail.length, TRAIL_MAX)
  const pick = pickReturnNote(trail, { gone: ['Tasks/t.md'] })
  assert.equal(pick.path, `n${TRAIL_MAX - 2}.md`)
  // 戻り先を開くと順番の末尾に足され、上限を超えた一番古い n0.md が押し出される。戻ったあとの順番は、開く前の順番から作る。
  assert.equal(pushTrail(trail, pick.path)[0], 'n1.md')
  const next = trailAfterReturn(trail, pick.path)
  assert.equal(next.length, TRAIL_MAX - 1)
  assert.equal(next[0], 'n0.md')
  assert.equal(next.at(-1), pick.path)
})

test('trailAfterReturn：切る位置は戻り先のパスが最後に出る所。大文字小文字の違いもそろえ、見つからなければ末尾に足すだけ', () => {
  assert.deepEqual(trailAfterReturn(['a.md', 'b.md', 'a.md', 'Tasks/t.md'], 'A.md'), ['a.md', 'b.md', 'A.md'])
  assert.deepEqual(trailAfterReturn(['a.md', 'Tasks/t.md'], { path: 'c.md', index: null }), ['a.md', 'Tasks/t.md', 'c.md'])
})

// openNote の代わり。呼ぶとすぐ数が増え、opens[path] が true のノートだけ開ける。during(path) は開いている途中に起きること。
function fakePane({ current = 'Tasks/t.md', opens = {}, during = () => {} } = {}) {
  const pane = { count: 0, current, opened: [] }
  pane.open = async (target) => {
    pane.count += 1
    pane.opened.push(target.path)
    await during(target.path, pane)
    if (opens[target.path]) pane.current = target.path
  }
  pane.request = () => pane.count
  pane.now = () => pane.current
  return pane
}
const run = (tries, pane) => openReturn(tries, { fromPath: 'Tasks/t.md', open: pane.open, request: pane.request, current: pane.now })

test('openReturn：前のノートを開けたらそこで終える。開けなければ次（リンク元）を試す。どれも開けなければ opened: false', async () => {
  const a = { path: 'a.md', index: 0 }
  const src = { path: 'W48.md', index: null }
  let pane = fakePane({ opens: { 'a.md': true, 'W48.md': true } })
  assert.deepEqual(await run([a, src], pane), { opened: true, target: a })
  assert.deepEqual(pane.opened, ['a.md'])
  pane = fakePane({ opens: { 'W48.md': true } })
  assert.deepEqual(await run([a, src], pane), { opened: true, target: src })
  assert.deepEqual(pane.opened, ['a.md', 'W48.md'])
  pane = fakePane()
  assert.deepEqual(await run([a, src], pane), { opened: false, target: null })
  assert.deepEqual(await run([], fakePane()), { opened: false, target: null })
})

test('openReturn：開いている途中に本人が別のノートを開いたら、次の候補へ進まずにやめる（opened: true で、呼んだ側は画面を片付けない）', async () => {
  const a = { path: 'a.md', index: 0 }
  const src = { path: 'W48.md', index: null }
  // a.md を開いている途中に本人が b.md を押した（a.md は開けなかった）。W48.md は開きにいかない。
  const pane = fakePane({
    opens: { 'W48.md': true },
    during: (path, p) => {
      if (path === 'a.md') {
        p.count += 1
        p.current = 'b.md'
      }
    },
  })
  assert.deepEqual(await run([a, src], pane), { opened: true, target: null })
  assert.deepEqual(pane.opened, ['a.md'])
  assert.equal(pane.current, 'b.md')
  // ゴミ箱へ移している間（右の枠の askLeftToSave の待ちや trash の通信の間）に本人が別のノートを押していたら、何も開かない。
  // main.mjs の openAfterTrash は、trashTaskNotes を呼ぶ前に覚えた openRequest を start に渡す（ここでは、そのあと1つ増えた形を -1 で表す）。
  const early = fakePane({ opens: { 'a.md': true } })
  assert.deepEqual(await openReturn([a], { fromPath: 'Tasks/t.md', open: early.open, request: early.request, current: early.now, start: -1 }), { opened: true, target: null })
  assert.deepEqual(early.opened, [])
})

test('stillOnGone：打ち切ったあと、消したノートが開いたままか（大文字小文字・濁点の持ち方の違いも同じノート）', () => {
  assert.equal(stillOnGone('Tasks/t.md', ['Tasks/t.md', 'Tasks/c.md']), true)
  assert.equal(stillOnGone('tasks/T.md', ['Tasks/t.md']), true)
  assert.equal(stillOnGone('Tasks/ガ.md', ['Tasks/ガ.md']), true)
  assert.equal(stillOnGone('b.md', ['Tasks/t.md']), false)
  assert.equal(stillOnGone(null, ['Tasks/t.md']), false)
  assert.equal(stillOnGone('Tasks/t.md', null), false)
})
