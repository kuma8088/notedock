import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildTaskTable,
  createLatestLoader,
  createTaskView,
  optimisticStatus,
  overlayTaskStatus,
  mayBeAmong,
  noteRelation,
  sameTaskNote,
  taskOfList,
  sameTaskTable,
  statusChangeSource,
  taskDoneChange,
  taskInTable,
  taskOfLink,
  withTaskStatus,
  TASK_DONE_STATUS,
} from '../src/task-check.mjs'
import { readTaskProps } from '../src/tasks.mjs'

const note = (lines, body = '本文\n') => `---\n${lines.join('\n')}\n---\n${body}`
const apply = (text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to)

test('完了にすると、今の状態を status_before に覚え、status のすぐ下に書く', () => {
  const text = note(['title: "a"', 'type: task', 'status: In progress', 'start:', 'due: 2026-11-30'])
  const result = taskDoneChange(text, true)
  assert.equal(result.ok, true)
  assert.equal(result.status, TASK_DONE_STATUS)
  assert.equal(result.text, note(['title: "a"', 'type: task', 'status: Done', 'status_before: In progress', 'start:', 'due: 2026-11-30']))
  // 変更は1つで、入れると text と同じになる。本文には触らない
  assert.equal(apply(text, result.change), result.text)
  assert.ok(result.change.to <= text.indexOf('本文'))
  assert.equal(readTaskProps(result.text).status_before, 'In progress')
})

test('完了から外すと、覚えた状態に戻し、覚えを消す', () => {
  const text = note(['title: "a"', 'type: task', 'status: Done', 'status_before: On hold', 'due:'])
  const result = taskDoneChange(text, false)
  assert.equal(result.status, 'On hold')
  assert.equal(result.text, note(['title: "a"', 'type: task', 'status: On hold', 'due:']))
  assert.equal(apply(text, result.change), result.text)
})

test('覚えがない・覚えが空・覚えが完了のときに外すと、未着手に戻す', () => {
  for (const lines of [
    ['type: task', 'status: Done'],
    ['type: task', 'status: Done', 'status_before:'],
    ['type: task', 'status: Done', 'status_before: Done'],
  ]) {
    const result = taskDoneChange(note(lines), false)
    assert.equal(result.status, 'Not started', lines.join(' / '))
    assert.equal(result.text, note(['type: task', 'status: Not started']), lines.join(' / '))
  }
})

test('知らない値も、そのまま覚えて戻す', () => {
  const done = taskDoneChange(note(['type: task', 'status: doing']), true)
  assert.equal(done.text, note(['type: task', 'status: Done', 'status_before: doing']))
  const back = taskDoneChange(done.text, false)
  assert.equal(back.status, 'doing')
  assert.equal(back.text, note(['type: task', 'status: doing']))
})

test('status が空・ないときに完了にすると、前の状態は覚えない（古い覚えがあれば消す）', () => {
  assert.equal(taskDoneChange(note(['type: task', 'status:']), true).text, note(['type: task', 'status: Done']))
  assert.equal(taskDoneChange(note(['type: task']), true).text, note(['type: task', 'status: Done']))
  assert.equal(taskDoneChange(note(['type: task', 'status:', 'status_before: In progress']), true).text, note(['type: task', 'status: Done']))
})

test('前の状態の行がもうあれば、その行の値を入れ替える', () => {
  const result = taskDoneChange(note(['type: task', 'status_before: On hold', 'status: In progress']), true)
  assert.equal(result.text, note(['type: task', 'status_before: In progress', 'status: Done']))
})

test('もう目当ての状態なら何もしない（完了から完了、未完了から外す）', () => {
  const done = note(['type: task', 'status: 完了', 'status_before: 進行中'])
  assert.deepEqual(taskDoneChange(done, true), { ok: true, change: null, status: '完了' })
  assert.deepEqual(taskDoneChange(note(['type: task', 'status: 進行中']), false), { ok: true, change: null, status: '進行中' })
  assert.deepEqual(taskDoneChange(note(['type: task', 'status: doing']), false), { ok: true, change: null, status: 'doing' })
  // 引用符で囲んだ完了も完了
  assert.equal(taskDoneChange(note(['type: task', 'status: "完了"']), true).change, null)
})

test('行末のコメント・入れ子・タスクでないノートは書き換えない', () => {
  assert.deepEqual(taskDoneChange(note(['type: task', 'status: 進行中 # メモ']), true), { ok: false, reason: 'comment' })
  assert.deepEqual(taskDoneChange(note(['type: task', 'status: 完了', 'status_before: 進行中 # 前']), false), { ok: false, reason: 'comment' })
  assert.deepEqual(taskDoneChange(note(['type: task', 'status: 進行中', 'extra:', '  nested: 1']), true), { ok: false, reason: 'complex' })
  assert.equal(taskDoneChange(note(['type: task', 'status:', '  - a']), true).ok, false)
  assert.deepEqual(taskDoneChange(note(['type: note', 'status: 進行中']), true), { ok: false, reason: 'not-task' })
  assert.deepEqual(taskDoneChange('本文だけ\n', true), { ok: false, reason: 'not-task' })
  assert.deepEqual(taskDoneChange('---\ntype: task\n', true), { ok: false, reason: 'not-task' })
})

test('完了にして外すと、もとの文字に戻る', () => {
  const text = note(['title: "題名: x"', 'type: task', 'status: In progress', 'due: 2026-12-01', 'goal: "[[Notes/a]]"'], '- 子\n')
  const done = taskDoneChange(text, true)
  assert.equal(taskDoneChange(done.text, false).text, text)
})

const ACUTE = String.fromCharCode(0x301)
const tasks = [
  { path: 'Tasks/a.md', title: 'A', status: 'In progress' },
  { path: 'Tasks/sub/b.md', title: 'B', status: 'Done' },
  { path: 'Tasks/Café.md'.normalize('NFC'), title: 'C', status: 'Not started' },
]
const known = new Set(['Tasks/a.md', 'Tasks/sub/b.md', 'Tasks/Café.md'.normalize('NFC'), 'Notes/x.md', 'Notes/a.md'])

test('照合の表は、一覧のタスクの状態を持つ。一覧がなければ null', () => {
  const table = buildTaskTable(tasks)
  assert.equal(table.size, 3)
  assert.deepEqual(taskInTable(table, 'Tasks/a.md'), { path: 'Tasks/a.md', title: 'A', status: 'In progress', done: false })
  assert.equal(taskInTable(table, 'Tasks/sub/b').done, true)
  assert.equal(taskInTable(table, 'Notes/x.md'), null)
  assert.equal(buildTaskTable(null), null)
  assert.equal(buildTaskTable(undefined), null)
  assert.equal(buildTaskTable([]).size, 0)
})

test('[[Tasks/a|→タスク]]・[[a]]・[x](../Tasks/a.md) のどれからでも同じタスクになる', () => {
  const table = buildTaskTable(tasks)
  const want = taskInTable(table, 'Tasks/a.md')
  assert.equal(taskOfLink(table, 'Notes/x.md', { wiki: 'Tasks/a' }, known), want)
  assert.equal(taskOfLink(table, 'Daily/2026-11-27.md', { wiki: 'a' }, new Set(['Tasks/a.md', 'Notes/x.md'])), want)
  assert.equal(taskOfLink(table, 'Notes/x.md', { href: '../Tasks/a.md' }), want)
  assert.equal(taskOfLink(table, 'Notes/x.md', { href: '../Tasks/a.md#見出し' }), want)
  assert.equal(taskOfLink(table, 'Notes/x.md', { href: '/Tasks/a.md' }), want)
  assert.equal(taskOfLink(table, 'Notes/x.md', { wiki: 'Tasks/sub/b' }, known).done, true)
})

test('タスクでないノート・表にない行き先・自分自身へのリンクは null', () => {
  const table = buildTaskTable(tasks)
  assert.equal(taskOfLink(table, 'Notes/x.md', { wiki: 'Notes/a' }, known), null)
  assert.equal(taskOfLink(table, 'Notes/x.md', { wiki: 'Tasks/gone' }, known), null)
  assert.equal(taskOfLink(table, 'Tasks/a.md', { wiki: 'Tasks/a' }, known), null)
  assert.equal(taskOfLink(table, 'Tasks/a.md', { href: '#見出し' }), null)
  assert.equal(taskOfLink(table, 'Tasks/a.md', { href: '' }), null)
  assert.equal(taskOfLink(table, 'Tasks/a.md', { wiki: '' }, known), null)
  assert.equal(taskOfLink(null, 'Notes/x.md', { wiki: 'Tasks/a' }, known), null)
  assert.equal(taskOfLink(table, 'Notes/x.md', { href: '../../../a.md' }), null)
})

test('大文字小文字と濁点などの持ち方の違いは、同じタスクとして照らす', () => {
  const table = buildTaskTable(tasks)
  assert.equal(taskOfLink(table, 'Notes/x.md', { wiki: 'tasks/A' }, known)?.path, 'Tasks/a.md')
  assert.equal(taskOfLink(table, 'Notes/x.md', { href: '../TASKS/A.md' })?.path, 'Tasks/a.md')
  const nfd = 'Tasks/Cafe' + ACUTE
  assert.equal(taskOfLink(table, 'Notes/x.md', { wiki: nfd }, known)?.title, 'C')
  assert.equal(taskOfLink(table, 'Notes/x.md', { href: '../' + encodeURI(nfd + '.md') })?.title, 'C')
  // 濁点を分けて持つ（NFD）の「が」も、まとめて持つ（NFC）「が」と同じ
  const ga = 'Tasks/か' + String.fromCharCode(0x3099) + '.md'
  const table2 = buildTaskTable([{ path: 'Tasks/が.md', title: 'G', status: '' }])
  assert.equal(taskInTable(table2, ga)?.title, 'G')
})

test('大文字小文字だけが違う2つのタスクは、ちょうど同じ書き方のときだけ決める', () => {
  const table = buildTaskTable([{ path: 'Tasks/a.md', status: '完了' }, { path: 'Tasks/A.md', status: '未着手' }])
  assert.equal(taskInTable(table, 'Tasks/a.md').done, true)
  assert.equal(taskInTable(table, 'Tasks/A.md').done, false)
  assert.equal(taskInTable(table, 'TASKS/a.md'), null)
})

test('1つのタスクの状態だけを変えた表を作れる。見た目の比べ方', () => {
  const table = buildTaskTable(tasks)
  const next = withTaskStatus(table, 'Tasks/a.md', '完了')
  assert.equal(taskInTable(next, 'Tasks/a.md').done, true)
  assert.equal(taskInTable(table, 'Tasks/a.md').done, false, 'もとの表は変えない')
  assert.equal(withTaskStatus(table, 'Tasks/none.md', '完了'), table)
  assert.equal(sameTaskTable(table, buildTaskTable(tasks)), true)
  assert.equal(sameTaskTable(table, next), false)
  assert.equal(sameTaskTable(null, null), true)
  assert.equal(sameTaskTable(table, null), false)
  assert.equal(sameTaskTable(buildTaskTable([{ path: 'Tasks/a.md', status: '進行中' }]), buildTaskTable([{ path: 'Tasks/a.md', status: '保留' }])), true)
})

// ---- K3：一覧の読み込みと、押してすぐ変えた見た目 ----

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((ok, ng) => {
    resolve = ok
    reject = ng
  })
  return { promise, resolve, reject }
}

test('一覧の読み込み：遅れて届いた古い返事は latest: false。頼んだ人には自分の返事を返す', async () => {
  const waits = []
  const loader = createLatestLoader(() => {
    const d = deferred()
    waits.push(d)
    return d.promise
  })
  const first = loader.load()
  const second = loader.load()
  // 新しいほうが先に届き、古いほうがあとから届く。
  waits[1].resolve({ tasks: [{ path: 'Tasks/a.md', status: '完了' }] })
  waits[0].resolve({ tasks: [{ path: 'Tasks/a.md', status: '未着手' }] })
  const [a, b] = await Promise.all([first, second])
  assert.equal(a.latest, false)
  assert.equal(a.data.tasks[0].status, '未着手')
  assert.equal(b.latest, true)
  assert.equal(b.data.tasks[0].status, '完了')
})

test('一覧の読み込み：読めなかったとき（投げた・tasks がない・null）は data: null。前の一覧を残すのは呼んだ側（createTaskView は null で上書きしない）', async () => {
  const answers = [Promise.reject(new Error('net')), Promise.resolve({ error: 'x' }), Promise.resolve(null)]
  const loader = createLatestLoader(() => answers.shift())
  for (let i = 0; i < 3; i += 1) assert.deepEqual(await loader.load(), { data: null, latest: true })
  const view = createTaskView()
  view.setServer({ tasks: [{ path: 'Tasks/a.md', status: '進行中' }] })
  view.setServer(null)
  assert.equal(view.shown().tasks[0].status, '進行中')
})

test('一覧の読み込み：accept を渡すと、その確かめ方で使える返事かを決める（N2b の GET /api/backlinks）。渡さなければ tasks の配列', async () => {
  const accept = (data) => Array.isArray(data?.notes)
  const answers = [{ notes: ['a.md'], truncated: false }, { tasks: [] }, Promise.reject(new Error('net'))]
  const loader = createLatestLoader(() => answers.shift(), { accept })
  assert.deepEqual(await loader.load(), { data: { notes: ['a.md'], truncated: false }, latest: true })
  assert.deepEqual(await loader.load(), { data: null, latest: true })
  assert.deepEqual(await loader.load(), { data: null, latest: true })
  // 渡さないときは今までどおり（notes だけの返事は読めなかったことになる）
  const plain = createLatestLoader(() => ({ notes: [] }))
  assert.deepEqual(await plain.load(), { data: null, latest: true })
  const list = createLatestLoader(() => ({ tasks: [] }))
  assert.deepEqual(await list.load(), { data: { tasks: [] }, latest: true })
})

test('押してすぐ変えた見た目：重ねて見せ、書けなければ一覧の状態に戻る。書けたら新しい状態を残す', () => {
  const view = createTaskView()
  assert.equal(view.shown(), null)
  view.setServer({ tasks: [{ path: 'Tasks/a.md', status: '進行中' }, { path: 'Tasks/b.md', status: '未着手' }], truncated: false })
  const first = view.begin('Tasks/a.md', '完了', true)
  assert.equal(view.isLast('Tasks/a.md', first), true)
  // 書いている途中に同じ向きでもう一度押しても、受け付けない（大文字小文字の違いも同じタスク）。
  assert.equal(view.begin('tasks/A.md', '完了', true), false)
  // 反対に押したら、あとの分だけを見せる。
  const second = view.begin('tasks/A.md', '進行中', false)
  assert.deepEqual([view.isLast('Tasks/a.md', first), view.isLast('tasks/A.md', second), view.shown().tasks[0].status], [false, true, '進行中'])
  const third = view.begin('Tasks/a.md', '完了', true)
  assert.equal(view.isLast('Tasks/a.md', third), true)
  assert.deepEqual(view.shown().tasks.map((t) => t.status), ['完了', '未着手'])
  // 押している間に読み直しが届いても（まだ書く前の一覧）、押した見た目のまま。
  view.setServer({ tasks: [{ path: 'Tasks/a.md', status: '進行中' }, { path: 'Tasks/b.md', status: '未着手' }] })
  assert.equal(view.shown().tasks[0].status, '完了')
  view.fail('Tasks/a.md')
  assert.equal(view.shown().tasks[0].status, '進行中')
  assert.equal(view.isPending('Tasks/a.md'), false)
  // 書けたとき：読み直しが遅れても、新しい状態で見せる。
  view.begin('Tasks/b.md', '完了')
  view.succeed('Tasks/b.md', '完了')
  assert.equal(view.shown().tasks[1].status, '完了')
  assert.equal(view.isPending('Tasks/b.md'), false)
})

test('overlayTaskStatus：押したタスクだけ状態を入れ替え、ほかはそのまま（同じ物）', () => {
  const tasks = [{ path: 'Tasks/a.md', status: '未着手' }, { path: 'Tasks/b.md', status: '未着手' }]
  assert.equal(overlayTaskStatus(tasks, new Map()), tasks)
  const next = overlayTaskStatus(tasks, new Map([['tasks/a', { path: 'Tasks/a.md', status: '完了' }]]))
  assert.equal(next[0].status, '完了')
  assert.equal(next[1], tasks[1])
})

test('optimisticStatus：完了にするなら完了、外すなら一覧の前の状態（完了でなければ）か未着手', () => {
  assert.equal(optimisticStatus({ status: 'In progress' }, true), 'Done')
  assert.equal(optimisticStatus({ status: 'Done', status_before: 'In progress' }, false), 'In progress')
  assert.equal(optimisticStatus({ status: 'Done', status_before: 'Done' }, false), 'Not started')
  assert.equal(optimisticStatus({ status: 'Done' }, false), 'Not started')
  assert.equal(optimisticStatus(undefined, false), 'Not started')
})

test('statusChangeSource：プルダウンで完了にしたら前の状態を status のすぐ下に書き、外したら消す', () => {
  const front = '---\ntitle: "a"\ntype: task\nstatus: On hold\ndue: 2026-12-01\n---'
  const done = statusChangeSource(front, 'Done')
  assert.equal(done, '---\ntitle: "a"\ntype: task\nstatus: Done\nstatus_before: On hold\ndue: 2026-12-01\n---')
  // チェックボックスで外したときと同じ答えになる（前の状態に戻り、覚えを消す）。
  const back = taskDoneChange(done + '\n本文\n', false)
  assert.equal(back.text, front + '\n本文\n')
  // プルダウンで完了から別の値へ：選んだ値にして、覚えを消す。
  assert.equal(statusChangeSource(done, 'In progress'), '---\ntitle: "a"\ntype: task\nstatus: In progress\ndue: 2026-12-01\n---')
})

test('中1：大文字小文字だけ違う2つのタスクは、別のノートとみる（開いているかの判定）', () => {
  const both = buildTaskTable([
    { path: 'Tasks/A.md', status: '未着手' },
    { path: 'Tasks/a.md', status: '未着手' },
  ])
  // A.md を開いたまま a.md を押した：同じノートとしない
  assert.equal(sameTaskNote('Tasks/A.md', 'Tasks/a.md', both), false)
  assert.equal(sameTaskNote('Tasks/a.md', 'Tasks/A.md', both), false)
  // パスそのものが同じなら同じ（NFC だけそろえる・.md の有無は問わない）
  assert.equal(sameTaskNote('Tasks/A.md', 'Tasks/A.md', both), true)
  assert.equal(sameTaskNote('Tasks/A', 'Tasks/A.md', both), true)
  assert.equal(sameTaskNote('Tasks/が.md'.normalize('NFD'), 'Tasks/が.md', both), true)
  // 1つしかないときは、大文字小文字だけ違う綴りでも同じノート
  const one = buildTaskTable([{ path: 'Tasks/A.md', status: '未着手' }])
  assert.equal(sameTaskNote('tasks/a.md', 'Tasks/A.md', one), true)
  // 表がないときは、大文字小文字だけ違う綴りを同じとしない。別のパスはもちろん別
  assert.equal(sameTaskNote('tasks/a.md', 'Tasks/A.md', null), false)
  assert.equal(sameTaskNote('Tasks/b.md', 'Tasks/A.md', one), false)
  assert.equal(sameTaskNote(null, 'Tasks/A.md', one), false)
})

test('中1：大文字小文字だけ違う2つのタスクで、押した分は押したほうにだけ重なる', () => {
  const view = createTaskView()
  view.setServer({ tasks: [
    { path: 'Tasks/A.md', status: '未着手' },
    { path: 'Tasks/a.md', status: '未着手' },
  ] })
  assert.ok(view.begin('Tasks/a.md', TASK_DONE_STATUS, true))
  // A.md は押していないので、まだ押せる・見た目も変わらない
  assert.equal(view.isPending('Tasks/A.md'), false)
  assert.deepEqual(view.shown().tasks.map((task) => task.status), ['未着手', TASK_DONE_STATUS])
  assert.ok(view.begin('Tasks/A.md', TASK_DONE_STATUS, true))
  view.fail('Tasks/A.md')
  assert.equal(view.isPending('Tasks/a.md'), true)
  view.succeed('Tasks/a.md', TASK_DONE_STATUS)
  assert.deepEqual(view.shown().tasks.map((task) => task.status), ['未着手', TASK_DONE_STATUS])
})

test('中1：1つしかないタスクは、押したときの綴りが大文字小文字だけ違っても重なる', () => {
  const view = createTaskView()
  view.setServer({ tasks: [{ path: 'Tasks/A.md', status: '未着手' }] })
  view.begin('tasks/a.md', TASK_DONE_STATUS)
  assert.equal(view.shown().tasks[0].status, TASK_DONE_STATUS)
  view.succeed('tasks/a.md', TASK_DONE_STATUS)
  assert.equal(view.shown().tasks[0].status, TASK_DONE_STATUS)
  assert.equal(view.isPending('tasks/a.md'), false)
})

test('小1：コメント付きの status をプルダウンで完了にすると、コメントを外した値を覚え、チェックで外せる', () => {
  const front = (status) => ['---', 'title: "a"', 'type: task', 'status: ' + status, '---'].join('\n')
  const cases = [
    ['In progress # メモ', 'In progress'],
    ['In progress\t# メモ', 'In progress'],
    ['Done # メモ', null],
    ['"a # b"', null],
    ['"In progress" # メモ', 'In progress'],
  ]
  for (const [status, remembered] of cases) {
    const next = statusChangeSource(front(status), TASK_DONE_STATUS)
    assert.equal(readTaskProps(next).status_before || null, remembered, status)
    assert.doesNotMatch(next, /status_before:.*#/, status)
    // 往復：完了にしたあとは、いつでもチェックで外せる
    const back = taskDoneChange(next + '\n本文\n', false)
    assert.equal(back.ok, true, status)
    assert.equal(back.status, remembered ?? 'Not started', status)
  }
})

test('中1：押した直後の見た目は、一覧の生の1件の status_before から決める（外すと前の状態に見える）', () => {
  const tasks = [
    { path: 'Tasks/A.md', status: 'Done', status_before: '待ち' },
    { path: 'Tasks/a.md', status: 'Done', status_before: 'In progress' },
  ]
  assert.equal(taskOfList(tasks, 'Tasks/a.md'), tasks[1])
  assert.equal(optimisticStatus(taskOfList(tasks, 'Tasks/a.md'), false), 'In progress')
  assert.equal(optimisticStatus(taskOfList(tasks, 'Tasks/A.md'), false), '待ち')
  // 1つしかなければ、大文字小文字だけ違う綴りでも引ける。2つあって綴りが合わなければ引かない
  assert.equal(taskOfList([tasks[0]], 'tasks/a.md'), tasks[0])
  assert.equal(taskOfList(tasks, 'tasks/A.MD'), null)
  assert.equal(taskOfList(null, 'Tasks/a.md'), null)
})

test('小1：引用符で囲んだ値に行末のコメントがあるとき、囲みが閉じた値にならなければ前の状態として覚えない', () => {
  const front = (status) => '---\ntype: task\nstatus: ' + status + '\n---'
  const remembered = (status) => parseBefore(statusChangeSource(front(status), TASK_DONE_STATUS))
  // 閉じた値にコメント：囲みを外して覚える
  assert.equal(remembered('"In progress" # メモ'), 'In progress')
  assert.equal(remembered("'In progress' # メモ"), 'In progress')
  assert.equal(remembered('"a\\\\" # メモ'), 'a\\')
  // 囲みの中に「 #」がある・囲みが閉じない・閉じたあとに文字が続く・\" で閉じたように見える：覚えない
  for (const broken of ['"In progress # x" # メモ', '"In progress # メモ', '"a" b # c', '"a\\" # c" # d', '"a\\" # c']) {
    assert.equal(remembered(broken), null, broken)
  }
})

const parseBefore = (front) => {
  const line = front.split('\n').find((l) => l.startsWith('status_before:'))
  return line === undefined ? null : line.slice('status_before:'.length).trim()
}

test('小2・小3：開いているノートが移したノートかは、移す前の一覧の表で決める（mayBeAmong・noteRelation）', () => {
  // 移す前の一覧に A.md と a.md の両方がある：a.md を移しても、開いている A.md は移したノートではない
  const twins = buildTaskTable([{ path: 'Tasks/A.md' }, { path: 'Tasks/a.md' }])
  assert.equal(noteRelation('Tasks/A.md', 'Tasks/a.md', twins), 'other')
  assert.equal(mayBeAmong('Tasks/A.md', ['Tasks/a.md'], twins), false)
  assert.equal(mayBeAmong('Tasks/a.md', ['Tasks/a.md'], twins), true)
  // 移したあとの一覧（a.md が消えた）で作ると、a.md が A.md に引かれて取り違える。だから移す前の表を渡す
  assert.equal(sameTaskNote('Tasks/A.md', 'Tasks/a.md', buildTaskTable([{ path: 'Tasks/A.md' }])), true)
  // ふつうの Mac で、開いたときの綴りが違うだけ（一覧には1件）：移したノートとみなす
  const one = buildTaskTable([{ path: 'Tasks/a.md' }])
  assert.equal(noteRelation('tasks/A.md', 'Tasks/a.md', one), 'same')
  assert.equal(mayBeAmong('tasks/A.md', ['Tasks/a.md'], one), true)
  // 移したあとの一覧（空）では決まらないが、そのときも同じノートとみなす側に倒す
  assert.equal(noteRelation('tasks/A.md', 'Tasks/a.md', buildTaskTable([])), 'maybe')
  assert.equal(mayBeAmong('tasks/A.md', ['Tasks/a.md'], buildTaskTable([])), true)
  // 表がない：大文字小文字だけ違うなら、前と同じく同じノートとみなす。パスがまるで違えば別
  assert.equal(mayBeAmong('Tasks/A.md', ['Tasks/a.md'], null), true)
  assert.equal(mayBeAmong('Tasks/A.md', ['Tasks/A'], null), true)
  assert.equal(mayBeAmong('Tasks/b.md', ['Tasks/a.md'], twins), false)
  assert.equal(mayBeAmong('Tasks/a.md', null, twins), false)
  assert.equal(mayBeAmong(null, ['Tasks/a.md'], twins), false)
})

test('中1：「リンクが外れたタスク」から開いているノートへ渡すかは、一覧の表で決める（noteRelation）', () => {
  // A.md を開いたまま a.md の「ゴミ箱へ」：開いている A.md へは渡さない
  const twins = buildTaskTable([{ path: 'Tasks/A.md' }, { path: 'Tasks/a.md' }])
  assert.equal(noteRelation('Tasks/A.md', 'Tasks/a.md', twins), 'other')
  assert.equal(noteRelation('Tasks/a.md', 'Tasks/a.md', twins), 'same')
  // 双子がいて、開いているノートの綴りがどちらとも違う：決まらないので、渡しも裏から移しもしない
  assert.equal(noteRelation('tasks/A.md', 'Tasks/a.md', twins), 'maybe')
  // 1件だけなら、綴りが違っても渡す
  assert.equal(noteRelation('tasks/a.md', 'Tasks/A.md', buildTaskTable([{ path: 'Tasks/A.md' }])), 'same')
})
