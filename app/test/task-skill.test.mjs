// Mod のスキルの文（mod/skills/tasks/SKILL.md。AI がチャットでタスクを作る・完了にする・外すときの決まり）の例が、
// 今のコードの書く形と同じかを確かめる。コードを変えたら、スキルの文も直す。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { TASK_LINK_LABEL, taskLinkText } from '../src/task-convert.mjs'
import { taskDoneChange } from '../src/task-check.mjs'
import { taskFileName, taskSourceOf } from '../src/task-line.mjs'
import { TASK_FOLDER, TASK_STATUSES, TASK_STATUS_BEFORE, buildTaskNote } from '../src/tasks.mjs'

const skillPath = fileURLToPath(new URL('../../mod/skills/tasks/SKILL.md', import.meta.url))
const skill = fs.existsSync(skillPath) ? fs.readFileSync(skillPath, 'utf8') : null
const has = (text) => assert.ok(skill.includes(text), 'スキルの文にありません: ' + text)

test('スキルの文の先頭に name と description がある', { skip: !skill }, () => {
  assert.match(skill, /^---\nname: tasks\ndescription: .+\n---\n/)
  // 引用符で囲まない YAML の値なので、「: 」と「 #」を入れない（きびしい読み方の YAML で読めなくなり、スキルが届かない）
  const description = skill.split('\n')[2].slice('description: '.length)
  assert.doesNotMatch(description, /: | #/)
})

test('スキルの文の行のリンクの例は、taskLinkText の書く形と同じ', { skip: !skill }, () => {
  has(taskLinkText('Tasks/2026-11-29-買い物.md', '90_Periodic/2026/Daily/2026-11-29.md'))
  has(taskLinkText('Tasks/2026-11-29-買い物.md', 'メモ.md'))
  has(taskLinkText('Tasks/2026-11-29-子.md', 'Tasks/2026-11-28-親.md'))
  has(taskLinkText('Tasks/2026-11-29-会議 (A) の準備.md', '90_Periodic/2026/Weekly/2026-W48.md'))
  has('[' + TASK_LINK_LABEL + '](')
})

test('スキルの文のファイル名・置き場所・項目の名前・status の値は、コードと同じ', { skip: !skill }, () => {
  has(TASK_FOLDER + '/' + taskFileName('買い物', '2026-11-29'))
  has(taskFileName('買い物', '2026-11-29', 2))
  has(taskFileName('6/4 19:00 に連絡', '2026-11-29'))
  for (const status of TASK_STATUSES) has(status)
  has(TASK_STATUS_BEFORE)
})

test('スキルの文の、作ったばかりのタスクのノートの例は、デイリーノートから作ったときの buildTaskNote と同じ', { skip: !skill }, () => {
  const source = taskSourceOf({ path: '90_Periodic/2026/Daily/2026-11-29.md', text: '', periodicRoot: '90_Periodic' })
  assert.deepEqual(source, { kind: 'note', goal: '90_Periodic/2026/Daily/2026-11-29.md', parent: '', due: '' })
  has(buildTaskNote({ title: '買い物', goal: source.goal }))
})

test('スキルの文の、完了にする・外すときの書き方は、taskDoneChange の計算と同じ', { skip: !skill }, () => {
  const note = (lines) => '---\ntitle: "x"\ntype: task\n' + lines + 'start:\ndue:\n---\n'
  const done = taskDoneChange(note('status: 進行中\n'), true)
  assert.ok(done.text.includes('status: 完了\nstatus_before: 進行中\n'))
  has('status: 完了\nstatus_before: 進行中\n')
  assert.ok(taskDoneChange(note('status: 未着手\n'), true).text.includes('status_before: 未着手'))
  has('status_before: 未着手')
  // 外すとき：覚えた値に戻して消す。覚えがない・覚えも完了なら未着手
  assert.equal(taskDoneChange(done.text, false).text, note('status: 進行中\n'))
  assert.equal(taskDoneChange(note('status: 完了\n'), false).text, note('status: 未着手\n'))
  assert.equal(taskDoneChange(note('status: 完了\nstatus_before: 完了\n'), false).text, note('status: 未着手\n'))
  // もう完了なら何もしない。行末のコメントがあると書き換えない
  assert.equal(taskDoneChange(note('status: 完了\nstatus_before: 進行中\n'), true).change, null)
  assert.equal(taskDoneChange(note('status: 進行中 # メモ\n'), true).reason, 'comment')
})
