import assert from 'node:assert/strict'
import test from 'node:test'

import { buildTaskTable, sameTaskTable, taskDoneChange, taskInTable, taskOfLink, withTaskStatus, TASK_DONE_STATUS } from '../src/task-check.mjs'
import { readTaskProps } from '../src/tasks.mjs'

const note = (lines, body = '本文\n') => `---\n${lines.join('\n')}\n---\n${body}`
const apply = (text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to)

test('完了にすると、今の状態を status_before に覚え、status のすぐ下に書く', () => {
  const text = note(['title: "a"', 'type: task', 'status: 進行中', 'start:', 'due: 2026-11-30'])
  const result = taskDoneChange(text, true)
  assert.equal(result.ok, true)
  assert.equal(result.status, TASK_DONE_STATUS)
  assert.equal(result.text, note(['title: "a"', 'type: task', 'status: 完了', 'status_before: 進行中', 'start:', 'due: 2026-11-30']))
  // 変更は1つで、入れると text と同じになる。本文には触らない
  assert.equal(apply(text, result.change), result.text)
  assert.ok(result.change.to <= text.indexOf('本文'))
  assert.equal(readTaskProps(result.text).status_before, '進行中')
})

test('完了から外すと、覚えた状態に戻し、覚えを消す', () => {
  const text = note(['title: "a"', 'type: task', 'status: 完了', 'status_before: 保留', 'due:'])
  const result = taskDoneChange(text, false)
  assert.equal(result.status, '保留')
  assert.equal(result.text, note(['title: "a"', 'type: task', 'status: 保留', 'due:']))
  assert.equal(apply(text, result.change), result.text)
})

test('覚えがない・覚えが空・覚えが完了のときに外すと、未着手に戻す', () => {
  for (const lines of [
    ['type: task', 'status: 完了'],
    ['type: task', 'status: 完了', 'status_before:'],
    ['type: task', 'status: 完了', 'status_before: 完了'],
  ]) {
    const result = taskDoneChange(note(lines), false)
    assert.equal(result.status, '未着手', lines.join(' / '))
    assert.equal(result.text, note(['type: task', 'status: 未着手']), lines.join(' / '))
  }
})

test('知らない値も、そのまま覚えて戻す', () => {
  const done = taskDoneChange(note(['type: task', 'status: doing']), true)
  assert.equal(done.text, note(['type: task', 'status: 完了', 'status_before: doing']))
  const back = taskDoneChange(done.text, false)
  assert.equal(back.status, 'doing')
  assert.equal(back.text, note(['type: task', 'status: doing']))
})

test('status が空・ないときに完了にすると、前の状態は覚えない（古い覚えがあれば消す）', () => {
  assert.equal(taskDoneChange(note(['type: task', 'status:']), true).text, note(['type: task', 'status: 完了']))
  assert.equal(taskDoneChange(note(['type: task']), true).text, note(['type: task', 'status: 完了']))
  assert.equal(taskDoneChange(note(['type: task', 'status:', 'status_before: 進行中']), true).text, note(['type: task', 'status: 完了']))
})

test('前の状態の行がもうあれば、その行の値を入れ替える', () => {
  const result = taskDoneChange(note(['type: task', 'status_before: 保留', 'status: 進行中']), true)
  assert.equal(result.text, note(['type: task', 'status_before: 進行中', 'status: 完了']))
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
  const text = note(['title: "題名: x"', 'type: task', 'status: 進行中', 'due: 2026-12-01', 'goal: "[[Notes/a]]"'], '- 子\n')
  const done = taskDoneChange(text, true)
  assert.equal(taskDoneChange(done.text, false).text, text)
})

const ACUTE = String.fromCharCode(0x301)
const tasks = [
  { path: 'Tasks/a.md', title: 'A', status: '進行中' },
  { path: 'Tasks/sub/b.md', title: 'B', status: '完了' },
  { path: 'Tasks/Café.md'.normalize('NFC'), title: 'C', status: '未着手' },
]
const known = new Set(['Tasks/a.md', 'Tasks/sub/b.md', 'Tasks/Café.md'.normalize('NFC'), 'Notes/x.md', 'Notes/a.md'])

test('照合の表は、一覧のタスクの状態を持つ。一覧がなければ null', () => {
  const table = buildTaskTable(tasks)
  assert.equal(table.size, 3)
  assert.deepEqual(taskInTable(table, 'Tasks/a.md'), { path: 'Tasks/a.md', title: 'A', status: '進行中', done: false })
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
