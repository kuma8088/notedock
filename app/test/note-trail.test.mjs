import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

import {
  TRAIL_MAX,
  backCandidates,
  openReturn,
  pickReturnNote,
  pushTrail,
  returnCandidates,
  runBack,
  stillOnGone,
  trailAfterPop,
  trailAfterReturn,
} from '../src/note-trail.mjs'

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

// ---- 0.1.5 N3 「戻る」ボタン ----

test('backCandidates：新しいほうからさかのぼり、今のノート（途中に出てきても）と、ないノートを飛ばし、重ならないよう並べる', () => {
  const trail = ['a.md', 'T.md', 'b.md', 'T.md', 'gone.md', 'a.md', 'T.md']
  const exists = (path) => path !== 'gone.md'
  assert.deepEqual(backCandidates(trail, { current: 'T.md', exists }), [
    { path: 'a.md', index: 5 },
    { path: 'b.md', index: 2 },
  ])
  // 今のノートは大文字小文字・濁点・.md の違いもそろえて飛ばす。
  assert.deepEqual(backCandidates(['Tasks/ガ.md', 'Tasks/t.md'], { current: 'tasks/T' }), [{ path: 'Tasks/ガ.md', index: 0 }])
  assert.deepEqual(backCandidates(['Tasks/ガ.md', 'x.md'], { current: 'x.md' }), [{ path: 'Tasks/ガ.md', index: 0 }])
  assert.deepEqual(backCandidates(['Tasks/ガ.md'.normalize('NFD'), 'x.md'], { current: 'Tasks/ガ.md' }), [{ path: 'x.md', index: 1 }])
})

test('backCandidates：空・今のノートだけ・どれもないときは空。current がなくても動く', () => {
  assert.deepEqual(backCandidates([], { current: 'a.md' }), [])
  assert.deepEqual(backCandidates(null), [])
  assert.deepEqual(backCandidates(['a.md'], { current: 'a.md' }), [])
  assert.deepEqual(backCandidates(['a.md', 'b.md'], { current: 'c.md', exists: () => false }), [])
  assert.deepEqual(backCandidates(['a.md', '', null, 'b.md']), [
    { path: 'b.md', index: 3 },
    { path: 'a.md', index: 0 },
  ])
})

test('backCandidates：新しい所の書き方ではないノートでも、古い所の書き方であれば、そちらを使う', () => {
  const trail = ['Notes/A.md', 'x.md', 'notes/a.md', 'T.md']
  assert.deepEqual(backCandidates(trail, { current: 'T.md', exists: (path) => path !== 'notes/a.md' }), [
    { path: 'x.md', index: 1 },
    { path: 'Notes/A.md', index: 0 },
  ])
})

test('trailAfterPop：開いたノートが1つ前と同じなら末尾を外す。違えば末尾に足す。大文字小文字だけの違いは同じとみなす', () => {
  assert.deepEqual(trailAfterPop(['a.md', 'b.md', 'T.md'], 'b.md'), ['a.md', 'b.md'])
  assert.deepEqual(trailAfterPop(['a.md', 'b.md', 'T.md'], 'c.md'), ['a.md', 'b.md', 'T.md', 'c.md'])
  // 書き方は新しいものにする（pushTrail と同じ）。
  assert.deepEqual(trailAfterPop(['a.md', 'Notes/B.md', 'T.md'], 'notes/b.md'), ['a.md', 'notes/b.md'])
  // 末尾と同じ（「戻る」ボタンで置き換えた履歴を、ブラウザーの「戻る」で開き直したとき）は、足さない。
  assert.deepEqual(trailAfterPop(['a.md'], 'a.md'), ['a.md'])
  assert.deepEqual(trailAfterPop([], 'a.md'), ['a.md'])
  assert.deepEqual(trailAfterPop(['a.md', 'b.md'], ''), ['a.md', 'b.md'])
  // もとの配列は変えない。
  const before = ['a.md', 'b.md', 'c.md']
  trailAfterPop(before, 'b.md')
  assert.deepEqual(before, ['a.md', 'b.md', 'c.md'])
})

// 「戻る」ボタン1回分を、main.mjs と同じ組み合わせで計算する（開けたら trailAfterReturn で切る）。
function pressBack(trail, current, exists = () => true) {
  const [first] = backCandidates(trail, { current, exists })
  if (!first) return { trail, current }
  return { trail: trailAfterReturn(trail, first.path), current: first.path }
}

test('続けた操作：A→B→T で「戻る」を2回押すと B、A の順に戻り、A と T を行き来しない。そのあとは戻れない', () => {
  let state = { trail: ['A.md', 'B.md', 'Tasks/T.md'], current: 'Tasks/T.md' }
  state = pressBack(state.trail, state.current)
  assert.deepEqual(state, { trail: ['A.md', 'B.md'], current: 'B.md' })
  state = pressBack(state.trail, state.current)
  assert.deepEqual(state, { trail: ['A.md'], current: 'A.md' })
  assert.deepEqual(backCandidates(state.trail, { current: state.current }), [])
})

test('続けた操作：タスクを削除して前のノートへ戻ったあとの「戻る」は、そのさらに前のノートへ行く', () => {
  const before = ['A.md', 'B.md', 'Tasks/T.md']
  // openAfterTrash と同じ：消した T を飛ばして B へ戻り、B の所で切る。
  const pick = pickReturnNote(before, { gone: ['Tasks/T.md'] })
  const trail = trailAfterReturn(before, pick.path)
  assert.deepEqual(trail, ['A.md', 'B.md'])
  const exists = (path) => path !== 'Tasks/T.md'
  assert.deepEqual(pressBack(trail, 'B.md', exists), { trail: ['A.md'], current: 'A.md' })
})

test('続けた操作：ブラウザーの「戻る」と「戻る」ボタンを混ぜても、どちらも前へさかのぼる', () => {
  let trail = []
  for (const path of ['A.md', 'B.md', 'C.md', 'D.md']) trail = pushTrail(trail, path)
  // ブラウザーの「戻る」で C。
  trail = trailAfterPop(trail, 'C.md')
  assert.deepEqual(trail, ['A.md', 'B.md', 'C.md'])
  // 「戻る」ボタンで B。
  let state = pressBack(trail, 'C.md')
  assert.deepEqual(state, { trail: ['A.md', 'B.md'], current: 'B.md' })
  // ブラウザーの「戻る」：「戻る」ボタンが C の履歴を B で置き換えたので、最初は同じ B を開き直すだけ（順番は変わらない）。
  trail = trailAfterPop(state.trail, 'B.md')
  assert.deepEqual(trail, ['A.md', 'B.md'])
  // 「戻る」ボタンで A。
  state = pressBack(trail, 'B.md')
  assert.deepEqual(state, { trail: ['A.md'], current: 'A.md' })
})

test('続けた操作：50件の上限を超えても、「戻る」は新しいほうから1つずつさかのぼる', () => {
  let trail = []
  for (let i = 0; i < TRAIL_MAX + 5; i++) trail = pushTrail(trail, `n${i}.md`)
  let state = { trail, current: `n${TRAIL_MAX + 4}.md` }
  state = pressBack(state.trail, state.current)
  assert.equal(state.current, `n${TRAIL_MAX + 3}.md`)
  assert.equal(state.trail.length, TRAIL_MAX - 1)
  // いちばん古く残っているノートまで戻れる。
  for (let i = 0; i < TRAIL_MAX - 2; i++) state = pressBack(state.trail, state.current)
  assert.equal(state.current, 'n5.md')
  assert.deepEqual(backCandidates(state.trail, { current: state.current }), [])
})

// runBack の試験用の枠。open は、開けるノートなら current を変え、開けないノート（404 で聞かずに戻る・読めない）なら変えない。
function fakeBackPane({ current, openable = () => true, onRefresh = () => {} }) {
  const pane = { current, requests: 0, opened: [] }
  pane.request = () => pane.requests
  pane.currentOf = () => pane.current
  pane.open = async (target) => {
    pane.requests += 1
    pane.opened.push(target.path)
    if (openable(target.path)) pane.current = target.path
  }
  pane.refresh = async () => onRefresh(pane)
  return pane
}

test('runBack：読み直しで消えたと分かったノートを候補にしない（一覧は読み直したあとのものを使う）', async () => {
  let known = new Set(['A.md', 'B.md', 'T.md'])
  const trail = ['A.md', 'B.md', 'T.md']
  const pane = fakeBackPane({ current: 'T.md', onRefresh: () => (known = new Set(['A.md', 'T.md'])) })
  const result = await runBack({
    refresh: pane.refresh,
    candidates: () => backCandidates(trail, { current: pane.current, exists: (path) => known.has(path) }),
    open: pane.open,
    request: pane.request,
    current: pane.currentOf,
  })
  assert.deepEqual(result, { opened: true, target: { path: 'A.md', index: 0 } })
  assert.deepEqual(pane.opened, ['A.md'])
})

test('runBack：開けなかった候補（404 で聞かずに戻った）は飛ばして次へ進む。どれも開けなければ opened: false', async () => {
  const trail = ['A.md', 'B.md', 'T.md']
  const pane = fakeBackPane({ current: 'T.md', openable: (path) => path !== 'B.md' })
  const args = {
    refresh: pane.refresh,
    candidates: () => backCandidates(trail, { current: pane.current }),
    open: pane.open,
    request: pane.request,
    current: pane.currentOf,
  }
  assert.deepEqual(await runBack(args), { opened: true, target: { path: 'A.md', index: 0 } })
  assert.deepEqual(pane.opened, ['B.md', 'A.md'])
  const stuck = fakeBackPane({ current: 'T.md', openable: () => false })
  const none = await runBack({
    refresh: stuck.refresh,
    candidates: () => backCandidates(trail, { current: stuck.current }),
    open: stuck.open,
    request: stuck.request,
    current: stuck.currentOf,
  })
  assert.deepEqual(none, { opened: false, target: null })
  assert.deepEqual(stuck.opened, ['B.md', 'A.md'])
})

test('runBack：候補がなければ何も開かずに opened: false。読み直しが失敗しても今の一覧で選ぶ', async () => {
  const pane = fakeBackPane({ current: 'A.md' })
  const empty = await runBack({ refresh: pane.refresh, candidates: () => [], open: pane.open, request: pane.request, current: pane.currentOf })
  assert.deepEqual(empty, { opened: false, target: null })
  assert.deepEqual(pane.opened, [])
  const result = await runBack({
    refresh: async () => {
      throw new Error('fetch failed')
    },
    candidates: () => backCandidates(['B.md', 'A.md'], { current: pane.current }),
    open: pane.open,
    request: pane.request,
    current: pane.currentOf,
  })
  assert.deepEqual(result, { opened: true, target: { path: 'B.md', index: 0 } })
})

test('runBack：読み直しの間に本人が別のノートを開いたら、戻らない（押した時の start を控えて渡す）', async () => {
  const pane = fakeBackPane({ current: 'T.md' })
  const start = pane.request()
  const from = pane.currentOf()
  const result = await runBack({
    refresh: async () => {
      // 読み直しの間に本人がサイドバーで C を開いた。
      await pane.open({ path: 'C.md' })
    },
    candidates: () => backCandidates(['A.md', 'T.md', 'C.md'], { current: pane.current }),
    open: pane.open,
    request: pane.request,
    current: pane.currentOf,
    start,
    from,
  })
  assert.deepEqual(result, { opened: true, target: null })
  assert.deepEqual(pane.opened, ['C.md'])
  assert.equal(pane.current, 'C.md')
})

test('runBack：ほかのノートを開いている途中に押したとき（start が -1）は、何も開かない', async () => {
  const pane = fakeBackPane({ current: 'T.md' })
  const result = await runBack({
    refresh: pane.refresh,
    candidates: () => backCandidates(['A.md', 'T.md'], { current: pane.current }),
    open: pane.open,
    request: pane.request,
    current: pane.currentOf,
    start: -1,
    from: 'T.md',
  })
  assert.deepEqual(result, { opened: true, target: null })
  assert.deepEqual(pane.opened, [])
})

test('runBack：開いている途中に本人が別のノートを開いたら、次の候補へ進まない（openReturn の決まりのまま）', async () => {
  const pane = fakeBackPane({ current: 'T.md' })
  pane.open = async (target) => {
    pane.requests += 1
    pane.opened.push(target.path)
    // 1つ目を開いている間に、本人が D を開いた（1つ目は開けなかった）。
    pane.requests += 1
    pane.current = 'D.md'
  }
  const result = await runBack({
    refresh: pane.refresh,
    candidates: () => backCandidates(['A.md', 'B.md', 'T.md'], { current: 'T.md' }),
    open: pane.open,
    request: pane.request,
    current: pane.currentOf,
  })
  assert.deepEqual(result, { opened: true, target: null })
  assert.deepEqual(pane.opened, ['B.md'])
})

test('main.mjs のつなぎ：「戻る」は順番を戻り先で切り、404 では聞かずに次へ進み、履歴を置き換える。ブラウザーの「戻る」は trailAfterPop。ボタンは左右の帯の先頭', () => {
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  const open = main.slice(main.indexOf('async function openNoteNow('), main.indexOf('function pushNoteUrl('))
  // 404 で 'skip' なら、「新しく作りますか」より前に戻る。
  assert.ok(open.indexOf("if (error.status === 404 && missing === 'skip') return") < open.indexOf('askConfirm('))
  // 順番の扱いは開けたあとの1か所だけで分ける。作り直したあとの開き直しにも trail を渡す。
  assert.match(open, /if \(trail === 'back'\) noteTrail = trailAfterReturn\(noteTrail, path\)\n\s*else if \(trail === 'pop'\) noteTrail = trailAfterPop\(noteTrail, path\)\n\s*else noteTrail = pushTrail\(noteTrail, path\)/)
  assert.match(open, /focus: true, trail \}\)/)
  const back = main.slice(main.indexOf('async function goBack('), main.indexOf('function lockGoneNote('))
  assert.match(back, /open: \(next\) => openNote\(next\.path, \{ push: 'replace', trail: 'back', missing: 'skip' \}\)/)
  assert.match(back, /if \(backRunning\) return\n\s*(\/\/.*\n\s*)?if \(openingCount > 0\) \{\n\s*hint\(t\('main\.opening'\)\)\n\s*return\n\s*\}/)
  // 0.1.6 から、左右どちらの枠でも同じアイコンのボタン。右の枠で中身を書き換えない。
  assert.equal(main.includes("$('go-back').textContent"), false)
  assert.match(back, /start: openingCount > 0 \? -1 : openRequest,\n\s*from: currentPath,/)
  assert.match(back, /if \(opened\) return\n\s*showMessage\(t\('main\.noBack'\)\)\n(\s*\/\/.*\n)*\s*if \(\$\('go-back'\)\) \$\('go-back'\)\.disabled = true/)
  assert.match(main, /openNote\(path, \{ push: false, trail: 'pop' \}\)/)
  assert.equal((main.match(/\$\('go-back'\)\.addEventListener\('click', \(\) => goBack\(\)\)/g) ?? []).length, 2)
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  assert.match(html, /<header id="bar">\n\s*<button id="go-back" type="button" data-icon="arrow-left" data-i18n="go-back" aria-label="Back"[^>]* disabled><\/button>\n\s*<button id="open-note"/)
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
  assert.match(css, /body\[data-pane='right'\] #bar > :not\(#go-back, /)
})
