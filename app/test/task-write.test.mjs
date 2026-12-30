import assert from 'node:assert/strict'
import test from 'node:test'

import { createReplyWaiters } from '../src/pane.mjs'
import { buildTaskTable, TASK_DONE_STATUS } from '../src/task-check.mjs'
import {
  TASK_APPLY_MS,
  TASK_SAVE_MS,
  answerApplyRequest,
  answerCheckRequest,
  applyTaskDoneInEditor,
  chooseTaskWrite,
  createRightAsker,
  movedUnknown,
  rightUnknown,
  writeClosedTask,
} from '../src/task-write.mjs'

const note = (status) => `---\ntitle: "a"\ntype: task\nstatus: ${status}\n---\n本文\n`
const OPEN = note('進行中')
const DONE = `---\ntitle: "a"\ntype: task\nstatus: ${TASK_DONE_STATUS}\nstatus_before: In progress\n---\n本文\n`
const apply = (text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to)

// エディターの受け口のにせもの。onFlush(state) で保存の結果（state.clean）や、保存の間の本人の操作を決める。
function fakeEditor({ path = 'Tasks/a.md', text = OPEN, busy = false, table = null, clean = true, blocked = false, onFlush = (state) => (state.clean = true), server = null } = {}) {
  const state = { path, doc: text, clean, view: 1, inserts: [], reverts: 0, flushes: 0 }
  const editor = {
    read: (target) => (server ? server.read(target) : Promise.reject(new Error('no server'))),
    confirm: async (target, done) => { state.confirms = [...(state.confirms ?? []), [target, done]]; return { ok: true, status: done ? TASK_DONE_STATUS : 'In progress' } },
    path: () => state.path,
    table: () => table,
    busy: () => busy,
    text: () => state.doc,
    session: () => ({ view: state.view, path: state.path }),
    same: (session) => session.view === state.view && session.path === state.path,
    insert(change) {
      if (blocked) return null
      state.inserts.push(change)
      const before = state.doc
      state.doc = apply(before, change)
      state.clean = false
      const after = state.doc
      const session = editor.session()
      return {
        revert() {
          if (!editor.same(session) || state.doc !== after) return false
          state.doc = before
          state.reverts += 1
          return true
        },
      }
    },
    async flush() {
      state.flushes += 1
      await onFlush(state)
    },
    savedClean: () => state.clean,
  }
  return { editor, state }
}

// サーバーのにせもの。files：パス → 文字。writes に書いた順を残す。conflicts 回だけ衝突を返す。
function fakeServer(files, { conflicts = 0, editable = true, writeResult = null } = {}) {
  const store = new Map(Object.entries(files))
  const log = { reads: [], writes: [] }
  let left = conflicts
  return {
    log,
    store,
    async read(path) {
      log.reads.push(path)
      if (!store.has(path)) throw new Error('not found')
      return { text: store.get(path), hash: 'h' + store.get(path).length + ':' + log.writes.length, editable }
    },
    async write(path, text, baseHash) {
      log.writes.push({ path, text, baseHash })
      if (left > 0) {
        left -= 1
        return { conflict: true, current: store.get(path), hash: 'other' }
      }
      if (writeResult) return writeResult
      store.set(path, text)
      return { conflict: false, hash: 'new' }
    },
  }
}

// 道を選ぶ処理の受け口。left・right はエディターのにせもの（なければ開いていない）。
function route({ left = null, rightPath = null, askRight = async () => ({ result: 'timeout' }), server, table = null }) {
  const calls = { applyLeft: 0, askRight: 0 }
  return {
    calls,
    route: {
      table: () => table,
      leftPath: () => left?.editor.path() ?? null,
      rightPath: () => rightPath,
      applyLeft: (path, done) => {
        calls.applyLeft += 1
        return applyTaskDoneInEditor(path, done, left.editor)
      },
      askRight: (path, done) => {
        calls.askRight += 1
        return askRight(path, done)
      },
      read: (path) => server.read(path),
      write: (path, text, hash) => server.write(path, text, hash),
    },
  }
}

test('左で開いているタスク：左のエディターに1回だけ入れ、保存を待つ。サーバーには書かない', async () => {
  const left = fakeEditor()
  const server = fakeServer({ 'Tasks/a.md': OPEN })
  const { route: r, calls } = route({ left, server })
  const result = await chooseTaskWrite('Tasks/a.md', true, r)
  assert.deepEqual(result, { ok: true, status: TASK_DONE_STATUS })
  assert.equal(left.state.inserts.length, 1)
  assert.equal(left.state.flushes, 1)
  assert.equal(left.state.doc, DONE)
  assert.equal(calls.askRight, 0)
  assert.equal(server.log.writes.length, 0)
})

test('中1：A.md を開いたまま a.md を押すと、エディターには入れず、a.md だけをサーバーで書く', async () => {
  const table = buildTaskTable([
    { path: 'Tasks/A.md', status: '進行中' },
    { path: 'Tasks/a.md', status: '進行中' },
  ])
  const left = fakeEditor({ path: 'Tasks/A.md', table })
  const server = fakeServer({ 'Tasks/A.md': OPEN, 'Tasks/a.md': OPEN })
  const { route: r, calls } = route({ left, server, table, rightPath: 'Tasks/A.md' })
  const result = await chooseTaskWrite('Tasks/a.md', true, r)
  assert.equal(result.ok, true)
  assert.equal(left.state.inserts.length, 0)
  assert.equal(calls.applyLeft, 0)
  assert.equal(calls.askRight, 0)
  assert.deepEqual(server.log.writes.map((w) => w.path), ['Tasks/a.md'])
  assert.equal(server.store.get('Tasks/A.md'), OPEN)
  // エディター側でも、開いているノートと違えば入れない
  assert.deepEqual(await applyTaskDoneInEditor('Tasks/a.md', true, left.editor), { result: 'not-open' })
  assert.equal(left.state.inserts.length, 0)
})

test('タスクが1つだけなら、大文字小文字だけ違う綴りでも開いているノートとして左のエディターに入れる', async () => {
  const table = buildTaskTable([{ path: 'Tasks/A.md', status: '進行中' }])
  const left = fakeEditor({ path: 'tasks/a.md', table })
  const server = fakeServer({ 'Tasks/A.md': OPEN })
  const { route: r } = route({ left, server, table })
  assert.equal((await chooseTaskWrite('Tasks/A.md', true, r)).ok, true)
  assert.equal(left.state.inserts.length, 1)
  assert.equal(server.log.writes.length, 0)
})

test('右で開いているタスク：右に頼み、サーバーには書かない。右がもう開いていなければ、開いていないノートとして書く', async () => {
  const server = fakeServer({ 'Tasks/a.md': OPEN })
  const ok = route({ rightPath: 'Tasks/a.md', server, askRight: async () => ({ result: 'ok', status: TASK_DONE_STATUS }) })
  assert.deepEqual(await chooseTaskWrite('Tasks/a.md', true, ok.route), { ok: true, status: TASK_DONE_STATUS })
  assert.equal(ok.calls.askRight, 1)
  assert.equal(server.log.writes.length, 0)

  const failed = route({ rightPath: 'Tasks/a.md', server, askRight: async () => ({ result: 'failed', message: 'だめ' }) })
  assert.deepEqual(await chooseTaskWrite('Tasks/a.md', true, failed.route), { ok: false, message: 'だめ' })
  assert.equal(server.log.writes.length, 0)

  const gone = route({ rightPath: 'Tasks/a.md', server, askRight: async () => ({ result: 'not-open' }) })
  assert.equal((await chooseTaskWrite('Tasks/a.md', true, gone.route)).ok, true)
  assert.equal(server.log.writes.length, 1)
})

test('開いていないタスク：読んだときのハッシュで1回だけ書く', async () => {
  const server = fakeServer({ 'Tasks/a.md': OPEN })
  const { route: r, calls } = route({ server })
  assert.deepEqual(await chooseTaskWrite('Tasks/a.md', true, r), { ok: true, status: TASK_DONE_STATUS })
  assert.equal(calls.applyLeft + calls.askRight, 0)
  assert.equal(server.log.writes.length, 1)
  assert.equal(server.log.writes[0].baseHash, 'h' + OPEN.length + ':0')
  assert.equal(server.store.get('Tasks/a.md'), DONE)
  // もう目当ての状態なら、同じ中身で頼む（別の画面で押した分が、書き始めるのを待っているかもしれない。書くかはサーバーが決める）
  assert.deepEqual(await chooseTaskWrite('Tasks/a.md', true, r), { ok: true, status: TASK_DONE_STATUS })
  assert.deepEqual([server.log.writes.length, server.store.get('Tasks/a.md')], [2, DONE])
})

test('右への頼みの期限切れ：サーバーを読み直し、入っていれば成功、入っていなければ分からないと知らせる（書かない）', async () => {
  const done = fakeServer({ 'Tasks/a.md': DONE })
  const a = route({ rightPath: 'Tasks/a.md', server: done })
  assert.deepEqual(await chooseTaskWrite('Tasks/a.md', true, a.route), { ok: true, status: TASK_DONE_STATUS })
  assert.equal(done.log.writes.length, 0)

  const open = fakeServer({ 'Tasks/a.md': OPEN })
  const b = route({ rightPath: 'Tasks/a.md', server: open })
  assert.deepEqual(await chooseTaskWrite('Tasks/a.md', true, b.route), { ok: false, message: rightUnknown() })
  assert.equal(open.log.writes.length, 0)
  assert.deepEqual(open.log.reads, ['Tasks/a.md'])
})

test('右への頼み：返事が来なければ期限切れ。遅れて届いた返事は使わない。頼みには期限を付ける', async () => {
  const timers = []
  const waiters = createReplyWaiters({ setTimer: (fn, ms) => timers.push({ fn, ms }) && timers.length, clearTimer: () => {} })
  const posted = []
  const ask = createRightAsker({ waiters, post: (message) => posted.push(message), now: () => 1000, type: 'apply' })
  const promise = ask('Tasks/a.md', true)
  assert.equal(posted.length, 1)
  assert.deepEqual({ ...posted[0], id: null }, { type: 'apply', id: null, path: 'Tasks/a.md', done: true, deadline: 1000 + TASK_APPLY_MS })
  assert.equal(timers[0].ms, TASK_APPLY_MS + TASK_SAVE_MS)
  timers[0].fn()
  assert.deepEqual(await promise, { result: 'timeout' })
  // 期限が切れたあとに届いた返事は、待ちがないので使われない
  assert.equal(waiters.answer(posted[0].id, { result: 'ok', status: TASK_DONE_STATUS }), false)

  // 期限の前に届いた返事は使う
  const second = ask('Tasks/a.md', false)
  assert.equal(waiters.answer(posted[1].id, { result: 'ok', status: '進行中' }), true)
  assert.deepEqual(await second, { result: 'ok', status: '進行中' })
})

test('右の枠：期限を過ぎて届いた頼みは入れずに捨て、返事もしない。期限内なら入れて id を付けて返す', async () => {
  const right = fakeEditor()
  const replies = []
  const late = await answerApplyRequest(
    { id: 'x', path: 'Tasks/a.md', done: true, deadline: 999 },
    { now: () => 1000, apply: (path, done) => applyTaskDoneInEditor(path, done, right.editor), reply: (a) => replies.push(a) },
  )
  assert.equal(late, false)
  assert.equal(right.state.inserts.length, 0)
  assert.equal(replies.length, 0)
  await answerApplyRequest(
    { id: 'y', path: 'Tasks/a.md', done: true, deadline: 1000 },
    { now: () => 1000, apply: (path, done) => applyTaskDoneInEditor(path, done, right.editor), reply: (a) => replies.push(a) },
  )
  assert.deepEqual(replies, [{ id: 'y', result: 'ok', status: TASK_DONE_STATUS }])
  assert.equal(right.state.inserts.length, 1)
})

test('左の枠：右から頼まれたチェックの結果を返す。投げても失敗として返す', async () => {
  const replies = []
  await answerCheckRequest({ id: 'a', path: 'Tasks/a.md', done: true }, { setTaskDone: async () => ({ ok: true, status: TASK_DONE_STATUS }), reply: (r) => replies.push(r) })
  await answerCheckRequest({ id: 'b', path: 'Tasks/a.md', done: true }, { setTaskDone: async () => { throw new Error('x') }, reply: (r) => replies.push(r) })
  await answerCheckRequest({ id: 'c', path: 7, done: true }, { setTaskDone: async () => assert.fail('呼ばない'), reply: (r) => replies.push(r) })
  assert.equal(replies[0].ok, true)
  assert.equal(replies[1].ok, false)
  assert.equal(replies[2].ok, false)
})

test('ハッシュが合わなかったときは、1回だけ読み直してやり直す。2回とも合わなければ失敗', async () => {
  const once = fakeServer({ 'Tasks/a.md': OPEN }, { conflicts: 1 })
  assert.equal((await writeClosedTask('Tasks/a.md', true, once)).ok, true)
  assert.equal(once.log.reads.length, 2)
  assert.equal(once.log.writes.length, 2)

  const twice = fakeServer({ 'Tasks/a.md': OPEN }, { conflicts: 2 })
  const result = await writeClosedTask('Tasks/a.md', true, twice)
  assert.equal(result.ok, false)
  assert.equal(twice.log.writes.length, 2)
  assert.equal(twice.store.get('Tasks/a.md'), OPEN)
})

test('開いていないタスク：頼んだあとの答えを受け取れなかったら、もう一度は頼まず、今のノートで決める', async () => {
  for (const [text, ok] of [[DONE, true], [OPEN, false]]) {
    const server = fakeServer({ 'Tasks/a.md': OPEN })
    let asked = 0
    const result = await writeClosedTask('Tasks/a.md', true, { read: server.read, write: async () => { asked += 1; server.store.set('Tasks/a.md', text); return { unknown: true } } })
    assert.deepEqual([result.ok, asked], [ok, 1])
  }
})

test('開いていないタスク：読んでいるあいだに、もっとあとの分が押されたら、前の分は頼まない。衝突で読み直したあとも同じ', async () => {
  for (const conflicts of [0, 1]) {
    const server = fakeServer({ 'Tasks/a.md': OPEN }, { conflicts })
    let looks = 0
    const last = () => (looks += 1) <= conflicts
    const { route: left } = route({ server })
    const result = await chooseTaskWrite('Tasks/a.md', true, { ...left, last })
    assert.deepEqual([result.ok, server.log.writes.length, server.store.get('Tasks/a.md')], [true, conflicts, OPEN])
  }
})

test('開いていないタスク：読めない・編集できない・タスクでないときは書かない', async () => {
  const none = fakeServer({})
  assert.equal((await writeClosedTask('Tasks/a.md', true, none)).ok, false)
  const ro = fakeServer({ 'Tasks/a.md': OPEN }, { editable: false })
  assert.equal((await writeClosedTask('Tasks/a.md', true, ro)).ok, false)
  assert.equal(ro.log.writes.length, 0)
  const plain = fakeServer({ 'Tasks/a.md': '本文だけ\n' })
  assert.equal((await writeClosedTask('Tasks/a.md', true, plain)).ok, false)
  assert.equal(plain.log.writes.length, 0)
})

test('保存できなかった：文書が入れた直後のままなら戻して失敗。本人が続けて打っていればエディターに残す', async () => {
  const back = fakeEditor({ onFlush: (state) => (state.clean = false) })
  const result = await applyTaskDoneInEditor('Tasks/a.md', true, back.editor)
  assert.equal(result.result, 'failed')
  assert.match(result.message, /保存できませんでした/)
  assert.equal(back.state.doc, OPEN)
  assert.equal(back.state.reverts, 1)

  const typed = fakeEditor({
    onFlush: (state) => {
      state.doc += 'もじ'
      state.clean = false
    },
  })
  const kept = await applyTaskDoneInEditor('Tasks/a.md', true, typed.editor)
  assert.equal(kept.result, 'kept')
  assert.equal(typed.state.reverts, 0)
  assert.equal(typed.state.doc, DONE + 'もじ')
})

test('書き換えられないとき（編集中など・変更が止められた）は、入れずに失敗', async () => {
  const busy = fakeEditor({ busy: true })
  assert.equal((await applyTaskDoneInEditor('Tasks/a.md', true, busy.editor)).result, 'failed')
  assert.equal(busy.state.inserts.length, 0)
  const blocked = fakeEditor({ blocked: true })
  assert.equal((await applyTaskDoneInEditor('Tasks/a.md', true, blocked.editor)).result, 'failed')
  assert.equal(blocked.state.flushes, 0)
  const comment = fakeEditor({ text: note('進行中 # メモ') })
  assert.equal((await applyTaskDoneInEditor('Tasks/a.md', true, comment.editor)).result, 'failed')
  assert.equal(comment.state.inserts.length, 0)
})

test('小2：保存の途中で別のノートに移ったら、サーバーを読み直して決める（書けていれば成功、エディターには触らない）', async () => {
  const server = fakeServer({ 'Tasks/a.md': DONE })
  const moved = fakeEditor({
    server,
    onFlush: (state) => {
      state.view += 1
      state.path = 'Notes/b.md'
      state.doc = 'べつのノート\n'
      state.clean = true
    },
  })
  assert.deepEqual(await applyTaskDoneInEditor('Tasks/a.md', true, moved.editor), { result: 'ok', status: TASK_DONE_STATUS })
  assert.equal(moved.state.reverts, 0)
  assert.equal(moved.state.doc, 'べつのノート\n')
  assert.deepEqual(server.log.reads, ['Tasks/a.md'])

  // 書けていなければ、分からないと知らせる（戻す・残すとは言わない）
  const stale = fakeServer({ 'Tasks/a.md': OPEN })
  const lost = fakeEditor({
    server: stale,
    onFlush: (state) => {
      state.view += 1
      state.path = 'Notes/b.md'
    },
  })
  assert.deepEqual(await applyTaskDoneInEditor('Tasks/a.md', true, lost.editor), { result: 'failed', message: movedUnknown() })
  assert.equal(lost.state.reverts, 0)
  assert.equal(stale.log.writes.length, 0)
})

test('小3：もう目当ての状態でも、保存が済んでいなければ保存を待ってから決める', async () => {
  // 保存できた
  const saved = fakeEditor({ text: DONE, clean: false })
  assert.deepEqual(await applyTaskDoneInEditor('Tasks/a.md', true, saved.editor), { result: 'ok', status: TASK_DONE_STATUS })
  assert.equal(saved.state.flushes, 1)
  assert.equal(saved.state.inserts.length, 0)
  assert.deepEqual(saved.state.confirms, [['Tasks/a.md', true]], '待っている反対向きの分をやめるよう、サーバーにも頼む')
  // 保存できなかった：書けたとしない。入れた変更はないので戻さない
  const stuck = fakeEditor({ text: DONE, clean: false, onFlush: () => {} })
  const result = await applyTaskDoneInEditor('Tasks/a.md', true, stuck.editor)
  assert.equal(result.result, 'kept')
  assert.equal(stuck.state.reverts, 0)
  assert.equal(stuck.state.doc, DONE)
  // 保存の間に本人が status を変えた：もう目当ての状態でないので失敗
  const changed = fakeEditor({
    text: DONE,
    clean: false,
    onFlush: (state) => {
      state.doc = OPEN
      state.clean = true
    },
  })
  assert.equal((await applyTaskDoneInEditor('Tasks/a.md', true, changed.editor)).result, 'failed')
  // 保存の間に別のノートへ移った：サーバーで決める
  const server = fakeServer({ 'Tasks/a.md': DONE })
  const moved = fakeEditor({
    text: DONE,
    clean: false,
    server,
    onFlush: (state) => {
      state.view += 1
      state.path = 'Notes/b.md'
    },
  })
  assert.equal((await applyTaskDoneInEditor('Tasks/a.md', true, moved.editor)).result, 'ok')
  assert.deepEqual(server.log.reads, ['Tasks/a.md'])
})

test('小4：衝突以外の理由の 409（ハッシュが返らない）は書けたとしない', async () => {
  const server = fakeServer({ 'Tasks/a.md': OPEN }, { writeResult: { error: 'exists' } })
  const result = await writeClosedTask('Tasks/a.md', true, server)
  assert.equal(result.ok, false)
  // 1回だけ読み直してやり直し、それでも書けなければ失敗
  assert.equal(server.log.writes.length, 2)
  const both = route({ server })
  assert.equal((await chooseTaskWrite('Tasks/a.md', true, both.route)).ok, false)
})

test('保存の途中で投げても、保存できなかった扱いにする（戻す・残すを決める）', async () => {
  const thrown = fakeEditor({
    onFlush: () => {
      throw new Error('save failed')
    },
  })
  const result = await applyTaskDoneInEditor('Tasks/a.md', true, thrown.editor)
  assert.equal(result.result, 'failed')
  assert.equal(thrown.state.reverts, 1)
  assert.equal(thrown.state.doc, OPEN)
})

test('小2：一覧が読めていないとき、大文字小文字だけ違う綴りで開いているノートを、サーバーで書かない', async () => {
  // 左で開いている
  const left = fakeEditor({ path: 'tasks/a.md' })
  const server = fakeServer({ 'Tasks/a.md': OPEN, 'tasks/a.md': OPEN })
  const { route: r, calls } = route({ left, server })
  const result = await chooseTaskWrite('Tasks/a.md', true, r)
  assert.equal(result.ok, false)
  assert.match(result.message, /今は書き換えられません/)
  assert.equal(calls.applyLeft, 0)
  assert.equal(left.state.inserts.length, 0)
  assert.deepEqual(server.log.reads, [])
  assert.equal(server.log.writes.length, 0)

  // 右で開いている
  const right = route({ rightPath: 'TASKS/A.md', server })
  assert.equal((await chooseTaskWrite('Tasks/a.md', true, right.route)).ok, false)
  assert.equal(right.calls.askRight, 0)
  assert.equal(server.log.writes.length, 0)

  // エディターの側でも（右の枠が頼まれたときなど）、開いていないとは言わず、書けなかったとする
  const own = fakeEditor({ path: 'tasks/a.md' })
  const answer = await applyTaskDoneInEditor('Tasks/a.md', true, own.editor)
  assert.equal(answer.result, 'failed')
  assert.equal(own.state.inserts.length, 0)

  // 表で別々のタスクと決まるなら、前と同じく開いていないノートとしてサーバーで書く
  const table = buildTaskTable([{ path: 'Tasks/A.md', status: '進行中' }, { path: 'Tasks/a.md', status: '進行中' }])
  const other = fakeEditor({ path: 'Tasks/A.md', table })
  const both = fakeServer({ 'Tasks/a.md': OPEN })
  assert.deepEqual(await chooseTaskWrite('Tasks/a.md', true, route({ left: other, server: both, table }).route), { ok: true, status: TASK_DONE_STATUS })
  assert.equal(other.state.inserts.length, 0)
  assert.equal(both.log.writes.length, 1)
})

test('小3：保存の途中で別のノートに移ったら、押したパスではなく、控えたノートのパスを読み直す', async () => {
  const table = buildTaskTable([{ path: 'tasks/a.md', status: '進行中' }])
  // 控えたパス（tasks/a.md）には書けていて、押したパス（Tasks/a.md）の綴りでは古いまま。読み違えれば結果が変わる
  const server = fakeServer({ 'tasks/a.md': DONE, 'Tasks/a.md': OPEN })
  const moved = fakeEditor({
    path: 'tasks/a.md',
    table,
    server,
    onFlush: (state) => {
      state.view += 1
      state.path = 'Notes/b.md'
    },
  })
  assert.deepEqual(await applyTaskDoneInEditor('Tasks/a.md', true, moved.editor), { result: 'ok', status: TASK_DONE_STATUS })
  assert.deepEqual(server.log.reads, ['tasks/a.md'])
  assert.equal(server.log.writes.length, 0)
})
