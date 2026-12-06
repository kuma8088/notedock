// ノートに書く値（0.1.8。本人の決定 A-004 log-024）：タスクの状態と行のリンクの表示名は英語で書き、
// 0.1.7 までの日本語の値（未着手・進行中・完了・保留、→タスク）も同じものとして読む。今あるノートの値は、開いただけでは書き換えない。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkTaskInput } from '../server/tasks.mjs'
import { setLanguage } from '../src/i18n/index.mjs'
import { bucketTasks, statusView } from '../src/task-buckets.mjs'
import { optimisticStatus, statusChangeSource, taskDoneChange } from '../src/task-check.mjs'
import { TASK_LINK_LABEL, isTaskLinkLabel, taskLinkText } from '../src/task-convert.mjs'
import { statusOfCheckbox } from '../src/task-line.mjs'
import { TASK_STATUSES, canonicalStatus, isTaskDone, selectedStatus, statusKind, statusLabel, statusOptions } from '../src/tasks.mjs'

const LEGACY = { 未着手: 'Not started', 進行中: 'In progress', 完了: 'Done', 保留: 'On hold' }
const note = (lines) => '---\ntitle: "x"\n' + lines.join('\n') + '\n---\n本文\n'

test('書く値は英語の4つ。日本語の値は同じ状態の英語の値として読む', () => {
  assert.deepEqual(TASK_STATUSES, ['Not started', 'In progress', 'Done', 'On hold'])
  for (const [old, now] of Object.entries(LEGACY)) {
    assert.equal(canonicalStatus(old), now, old)
    assert.equal(canonicalStatus(` ${old} `), now, '前後の空白')
    assert.equal(statusKind(old), statusKind(now), old)
  }
  assert.deepEqual(TASK_STATUSES.map(statusKind), ['todo', 'doing', 'done', 'hold'])
  // 境目：大文字小文字の違う英語、コメント付き、似た日本語は知らない値。
  for (const unknown of ['done', 'DONE', 'not started', '完了 # メモ', '完了済み', '', 'x']) assert.equal(statusKind(unknown), null, unknown)
  assert.equal(canonicalStatus('done'), 'done')
  assert.equal(canonicalStatus(undefined), '')
})

test('isTaskDone：Done と 0.1.7 までの完了だけが終わっている', () => {
  assert.equal(isTaskDone('Done'), true)
  assert.equal(isTaskDone('完了'), true)
  for (const value of ['done', 'In progress', '進行中', '', undefined, '完了 # メモ']) assert.equal(isTaskDone(value), false, String(value))
})

test('statusLabel：画面に出す名前は表示の言語。知らない値はそのまま', () => {
  assert.equal(statusLabel('In progress'), '進行中')
  assert.equal(statusLabel('進行中'), '進行中')
  setLanguage('en')
  try {
    assert.equal(statusLabel('進行中'), 'In progress')
    assert.equal(statusLabel('On hold'), 'On hold')
    assert.equal(statusView('保留').label, 'On hold')
  } finally {
    setLanguage('ja')
  }
  assert.equal(statusLabel('done'), 'done')
})

test('プルダウン：日本語の値は4つのどれかとして選ばれ、選択肢を足さない。知らない値だけ先頭に足す', () => {
  for (const [old, now] of Object.entries(LEGACY)) {
    assert.deepEqual(statusOptions(old), TASK_STATUSES, old)
    assert.equal(selectedStatus(old), now, old)
  }
  assert.deepEqual(statusOptions('In progress'), TASK_STATUSES)
  assert.equal(selectedStatus('In progress'), 'In progress')
  assert.deepEqual(statusOptions('done'), ['done', ...TASK_STATUSES])
  assert.equal(selectedStatus('done'), 'done')
  assert.deepEqual(statusOptions(''), ['', ...TASK_STATUSES])
  assert.equal(selectedStatus(undefined), '')
})

test('statusView と区分け：英語の値も日本語の値も同じに見せ、同じ区分に入れる', () => {
  for (const [old, now] of Object.entries(LEGACY)) assert.deepEqual(statusView(old), statusView(now), old)
  assert.deepEqual(statusView('Done'), { kind: 'done', label: '完了' })
  assert.deepEqual(statusView('Not started'), { kind: 'todo', label: '' })
  assert.deepEqual(statusView('done'), { kind: 'other', label: 'done' })
  const task = (title, status) => ({ path: `Tasks/${title}.md`, title, status, start: '', due: '2026-11-25' })
  const b = bucketTasks([task('a', 'Done'), task('b', '完了'), task('c', 'In progress'), task('d', '進行中'), task('e', 'done')], '2026-11-24')
  assert.deepEqual(b.done.map((x) => x.title), ['a', 'b'])
  assert.deepEqual(b.soon.map((x) => x.title), ['c', 'd', 'e'])
})

test('完了にする・外す：日本語の今の値と前の状態は、英語にそろえて書く。知らない値はそのまま', () => {
  const done = taskDoneChange(note(['type: task', 'status: 進行中']), true)
  assert.equal(done.status, 'Done')
  assert.ok(done.text.includes('status: Done\nstatus_before: In progress\n'), done.text)
  const back = taskDoneChange(note(['type: task', 'status: 完了', 'status_before: 保留']), false)
  assert.equal(back.status, 'On hold')
  assert.ok(back.text.includes('status: On hold\n---'), back.text)
  assert.equal(taskDoneChange(note(['type: task', 'status: 完了']), true).change, null, '日本語の完了はもう完了。書き換えない')
  assert.equal(taskDoneChange(note(['type: task', 'status: 完了', 'status_before: 完了']), false).status, 'Not started')
  assert.equal(taskDoneChange(note(['type: task', 'status: Done', 'status_before: 待ち']), false).status, '待ち', '知らない値は戻すだけ')
  const custom = taskDoneChange(note(['type: task', 'status: 待ち']), true)
  assert.ok(custom.text.includes('status_before: 待ち\n'), '知らない値は覚えるだけ')
})

test('プルダウンで完了にしたとき、日本語の今の値は英語にして覚える。押した直後の見た目も英語', () => {
  const front = '---\ntype: task\nstatus: 進行中\n---'
  assert.equal(statusChangeSource(front, 'Done'), '---\ntype: task\nstatus: Done\nstatus_before: In progress\n---')
  assert.equal(optimisticStatus({ status_before: '保留' }, false), 'On hold')
  assert.equal(optimisticStatus({ status_before: '完了' }, false), 'Not started')
  assert.equal(optimisticStatus({}, true), 'Done')
})

test('チェックボックスの記号から決める status は英語', () => {
  assert.deepEqual([' ', 'x', 'X', '/', '-', '?'].map(statusOfCheckbox), ['Not started', 'Done', 'Done', 'In progress', 'On hold', ''])
})

test('サーバーでタスクを作るとき：日本語の status で頼まれても英語で書く。知らない値は断る', () => {
  const input = (status) => ({ title: 'a', created: '2026-12-06', ...(status === undefined ? {} : { status }) })
  assert.equal(checkTaskInput(input()).status, 'Not started')
  assert.equal(checkTaskInput(input('進行中')).status, 'In progress')
  assert.equal(checkTaskInput(input('On hold')).status, 'On hold')
  for (const bad of ['done', '完了 # x', '', 1, null]) assert.throws(() => checkTaskInput(input(bad)), JSON.stringify(bad))
})

test('行のリンクの表示名：書くのは →Task。読むときは →タスク も同じ', () => {
  assert.equal(TASK_LINK_LABEL, '→Task')
  assert.equal(taskLinkText('Tasks/a.md', 'Notes/x.md'), '[→Task](../Tasks/a.md)')
  for (const label of ['→Task', '→タスク', ' →Task ']) assert.equal(isTaskLinkLabel(label), true, label)
  for (const label of ['→task', 'タスク', '→ Task', '→Tasks', '', undefined]) assert.equal(isTaskLinkLabel(label), false, String(label))
})
