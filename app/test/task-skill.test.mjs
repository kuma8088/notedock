// Mod のスキルの文（mod/skills/tasks/SKILL.md。AI がチャットでタスクを作る・完了にする・外すときの決まり）の例が、
// 今のコードの書く形と同じかを確かめる。コードを変えたら、スキルの文も直す。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { encodePathPart } from '../src/links.mjs'
import { TASK_LINK_LABEL, taskLinkText } from '../src/task-convert.mjs'
import { taskDoneChange } from '../src/task-check.mjs'
import { statusOfCheckbox, taskFileName, taskSourceOf } from '../src/task-line.mjs'
import { TASK_FOLDER, TASK_STATUSES, TASK_STATUS_BEFORE, buildTaskFrontmatter, buildTaskNote } from '../src/tasks.mjs'

// 公開用のリポジトリの並び（app と mod が兄弟）では、スキルの文は必ずある。なければ skip せずに落とす
// （スキルの文を動かしたり消したりしても、テストが黙って通らないように）。
const skillPath = fileURLToPath(new URL('../../mod/skills/tasks/SKILL.md', import.meta.url))
const skill = fs.readFileSync(skillPath, 'utf8')
// 公開の段階1（app/ は 0.1.8、mod/ は main の 0.1.7）の木では、スキルの文はまだ 0.1.7 の日本語の版なので、
// 0.1.8 のコード（英語の値を書く）と合わずに落ち、段階1の PR の CI が通らない。日本語の版のときだけ、理由を出して全部を飛ばす。
// 日本語の版かどうかは、0.1.7 の版だけにある見出し「# NoteDock のタスク」で見分ける（英語の版が壊れたときは飛ばさずに落とす）。
// 段階2（mod/ の 0.1.8 を main に入れる）のあとで、oldSkill・skip・skillTest を外し、skillTest を test に戻す。
const oldSkill = skill.includes('\n# NoteDock のタスク\n')
const skip = oldSkill ? 'mod/skills/tasks/SKILL.md が 0.1.7 の日本語の版（公開の段階1の木）なので飛ばす。段階2のあとでこの条件を外す' : false
const skillTest = (name, fn) => test(name, { skip }, fn)
const has = (text) => assert.ok(skill.includes(text), 'スキルの文にありません: ' + text)
// スキルの文の中で、head で始まる行（1つだけ）。
const lineOf = (head) => {
  const lines = skill.split('\n').filter((line) => line.includes(head))
  assert.equal(lines.length, 1, 'スキルの文に「' + head + '」の行が1つだけありません')
  return lines[0]
}
const ticked = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1])
const printable = Array.from({ length: 0x7f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i))
const ZENKAKU_SPACE = String.fromCodePoint(0x3000)

skillTest('スキルの文の先頭に name と description がある', () => {
  assert.match(skill, /^---\nname: tasks\ndescription: .+\n---\n/)
  // 引用符で囲まない YAML の値なので、「: 」と「 #」を入れない（きびしい読み方の YAML で読めなくなり、スキルが届かない）
  const description = skill.split('\n')[2].slice('description: '.length)
  assert.doesNotMatch(description, /: | #/)
})

skillTest('スキルの文の行のリンクの例は、taskLinkText の書く形と同じ', () => {
  has(taskLinkText('Tasks/2026-11-29-買い物.md', '90_Periodic/2026/Daily/2026-11-29.md'))
  has(taskLinkText('Tasks/2026-11-29-買い物.md', 'メモ.md'))
  has(taskLinkText('Tasks/2026-11-29-子.md', 'Tasks/2026-11-28-親.md'))
  has(taskLinkText('Tasks/2026-11-29-会議 (A) の準備.md', '90_Periodic/2026/Weekly/2026-W48.md'))
  has('[' + TASK_LINK_LABEL + '](')
})

skillTest('スキルの文のファイル名・置き場所・項目の名前・status の値は、コードと同じ', () => {
  has(TASK_FOLDER + '/' + taskFileName('買い物', '2026-11-29'))
  has(taskFileName('買い物', '2026-11-29', 2))
  has(taskFileName('6/4 19:00 に連絡', '2026-11-29'))
  for (const status of TASK_STATUSES) has(status)
  has(TASK_STATUS_BEFORE)
})

skillTest('スキルの文の、作ったばかりのタスクのノートの例は、デイリーノートから作ったときの buildTaskNote と同じ', () => {
  const source = taskSourceOf({ path: '90_Periodic/2026/Daily/2026-11-29.md', text: '', periodicRoot: '90_Periodic' })
  assert.deepEqual(source, { kind: 'note', goal: '90_Periodic/2026/Daily/2026-11-29.md', parent: '', due: '' })
  has(buildTaskNote({ title: '買い物', goal: source.goal }))
})

skillTest('スキルの文の、完了にする・外すときの書き方は、taskDoneChange の計算と同じ', () => {
  const note = (lines) => '---\ntitle: "x"\ntype: task\n' + lines + 'start:\ndue:\n---\n'
  const done = taskDoneChange(note('status: In progress\n'), true)
  assert.ok(done.text.includes('status: Done\nstatus_before: In progress\n'))
  has('status: Done\nstatus_before: In progress\n')
  assert.ok(taskDoneChange(note('status: Not started\n'), true).text.includes('status_before: Not started'))
  has('status_before: Not started')
  // 0.1.7 までの日本語の値は、英語にそろえて書く（スキルの文の「write the matching English value」）
  has('If the previous value is a Japanese value, write the matching English value instead.')
  assert.ok(taskDoneChange(note('status: 進行中\n'), true).text.includes('status: Done\nstatus_before: In progress\n'))
  // 外すとき：覚えた値に戻して消す。覚えがない・覚えも完了なら未着手
  assert.equal(taskDoneChange(done.text, false).text, note('status: In progress\n'))
  assert.equal(taskDoneChange(note('status: Done\n'), false).text, note('status: Not started\n'))
  assert.equal(taskDoneChange(note('status: Done\nstatus_before: Done\n'), false).text, note('status: Not started\n'))
  assert.equal(taskDoneChange(note('status: 完了\nstatus_before: 完了\n'), false).text, note('status: Not started\n'))
  assert.equal(taskDoneChange(note('status: 完了\nstatus_before: 保留\n'), false).text, note('status: On hold\n'))
  // もう完了なら何もしない。行末のコメントがあると書き換えない
  assert.equal(taskDoneChange(note('status: 完了\nstatus_before: 進行中\n'), true).change, null)
  assert.equal(taskDoneChange(note('status: 進行中 # メモ\n'), true).reason, 'comment')
})

skillTest('スキルの文の、題名の空白をまとめる例は、taskFileName と taskLinkText の書く形と同じ（全角の空白やタブも半角の空白1つ）', () => {
  const name = taskFileName('週次' + ZENKAKU_SPACE + 'レビュー', '2026-11-29')
  assert.equal(name, '2026-11-29-週次 レビュー.md')
  assert.equal(taskFileName('週次\t' + ZENKAKU_SPACE + ' レビュー', '2026-11-29'), name)
  has('`' + name + '`')
  const link = taskLinkText(TASK_FOLDER + '/' + name, '90_Periodic/2026/Daily/2026-11-29.md')
  assert.ok(link.includes('週次%20レビュー.md'), link)
  has('`' + link + '`')
  assert.ok(!skill.includes(ZENKAKU_SPACE), 'スキルの文に全角の空白を書かない（例を写した AI がそのまま使わないように）')
})

skillTest('スキルの文の、Tasks の下のフォルダーのタスクのノートの行のリンクは、taskLinkText の書く形と同じ', () => {
  has(taskLinkText('Tasks/2026-11-29-子.md', 'Tasks/sub/2026-11-28-親.md'))
})

skillTest('スキルの文のとおり、サブタスクは親の goal を [[ ]] の形でもそのまま写す（taskSourceOf）', () => {
  const parent = '---\ntitle: "親"\ntype: task\nstatus: 未着手\nstart:\ndue: 2026-11-30\ngoal: "[[2026-W48]]"\n---\n'
  const source = taskSourceOf({ path: 'Tasks/2026-11-28-親.md', text: parent, periodicRoot: '90_Periodic' })
  assert.deepEqual(source, { kind: 'task', goal: '[[2026-W48]]', parent: 'Tasks/2026-11-28-親.md', due: '2026-11-30' })
  has("If the parent's `goal` is in the `[[2026-W48]]` form, copy it as is without turning it into a path.")
})

skillTest('スキルの文の、チェックボックスの記号と status の対応は、statusOfCheckbox と同じ', () => {
  const line = lineOf('The character inside `[ ]` sets the')
  const pairs = [...line.matchAll(/(a space|`(.)`) means `([^`]+)`/g)].map((m) => [m[1] === 'a space' ? ' ' : m[2], m[3]])
  assert.ok(pairs.length >= 4, line)
  for (const [symbol, status] of pairs) assert.equal(statusOfCheckbox(symbol), status, '記号 ' + JSON.stringify(symbol))
  // コードが status を決める記号は、どれもスキルの文にある（大文字の X は x と同じ扱い）
  const written = new Set(pairs.map(([symbol]) => symbol))
  for (const ch of printable) {
    if (statusOfCheckbox(ch) === '') continue
    assert.ok(written.has(ch) || (written.has(ch.toLowerCase()) && statusOfCheckbox(ch) === statusOfCheckbox(ch.toLowerCase())), 'スキルの文にない記号: ' + JSON.stringify(ch))
  }
})

skillTest('スキルの文の項目の並びは、buildTaskFrontmatter が書く並びと同じ', () => {
  const keys = ticked(lineOf('- Put the properties in this order'))
  const written = buildTaskFrontmatter({ title: 'a', status: '完了', [TASK_STATUS_BEFORE]: '進行中', start: '2026-01-01', due: '2026-01-02', goal: 'g.md', parent: 'p.md' })
    .split('\n').filter((row) => row !== '---').map((row) => row.split(':')[0])
  assert.deepEqual(keys, written)
})

skillTest('スキルの文の、リンクの中で % の形にする文字は、encodePathPart が包む文字と同じ', () => {
  const line = lineOf('In the link, ')
  const head = line.slice(0, line.indexOf(' are percent-encoded'))
  const listed = new Set(ticked(head))
  if (head.includes('spaces')) listed.add(' ')
  if (head.includes('parentheses')) { listed.add('('); listed.add(')') }
  const encoded = new Set(printable.filter((ch) => encodePathPart(ch) !== ch))
  assert.deepEqual([...listed].sort(), [...encoded].sort())
  assert.equal(encodePathPart('会議の準備'), '会議の準備')
})

skillTest('スキルの文の、goal や parent に書けない文字は、taskSourceOf が書かないとする文字と同じ', () => {
  const line = lineOf("that note can't be linked")
  const listed = ticked(line.slice(line.indexOf('name contains'))) [0].split(' ')
  const unlinkable = printable.filter((ch) => ch !== '/' && taskSourceOf({ path: 'メモ' + ch + 'x.md', text: '', periodicRoot: '90_Periodic' }).goal === '')
  assert.deepEqual([...listed].sort(), unlinkable.sort())
})
