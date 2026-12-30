// 「Polaris Planner と連動」しているときの「タスクにする」（src/polaris/convert.mjs と POST /api/polaris/task の line）。
// 画面と同じ順（行を読む → 作る → 行を書き換える → 取り消す）で流し、できたノートと行を本物の Polaris Planner に読ませる。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { mock, test } from 'node:test'

import { Text } from '@codemirror/state'

import { createApp } from '../server/app.mjs'
import { scanVault } from '../server/paths.mjs'
import { convertChanges, convertLine, convertUndo, isDayRow, linkCount } from '../src/polaris/convert.mjs'
import { propsOf } from '../src/polaris/read.mjs'
import { historyLinkChange, movedBody, planAfterCreate, taskForDocLine } from '../src/task-convert.mjs'
import { core as real, openPolaris, readPolaris } from './polaris-obsidian.mjs'
import { NOW, TODAY, polarisNotePath, polarisVaultFiles, readTree, writePolarisVault } from './polaris-vault.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

const DAY = polarisNotePath('daily')
const WEEK = polarisNotePath('weekly')
const PLACES = { dailyFolder: '01_計画', dailyFormat: 'YYYY/[04_日]/YYYY-MM-DD', sheetFolder: '01_計画' }
mock.method(fs, 'fsyncSync', () => {})

async function serve(files) {
  const root = fs.realpathSync(makeTempDir('polaris-convert-'))
  writePolarisVault(root, { files })
  const stateDir = makeTempDir('polaris-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true })
  fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: true } }))
  const server = closeOnExit(await app.listen(0))
  const post = async (body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/polaris/task`, { method: 'POST', headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  return { root, post, read: (rel) => fs.readFileSync(path.join(root, rel), 'utf8'), write: (rel, text) => fs.writeFileSync(path.join(root, rel), text) }
}
const apply = (text, changes) => [...changes].sort((a, b) => b.from - a.from).reduce((out, { from, to, insert }) => out.slice(0, from) + insert + out.slice(to), text)
const lineOf = (text, part) => text.split('\n').findIndex((line) => line.includes(part)) + 1

// rel のノートの、part のある行をタスクにする。画面の makePolarisTask と同じ順。
async function convert(app, rel, part, date = TODAY) {
  const text = app.read(rel)
  const doc = Text.of(text.split('\n'))
  const known = new Set(scanVault(app.root).known)
  const found = taskForDocLine(doc, lineOf(text, part), { path: rel, periodicRoot: PLACES, known, taskFolder: '03_タスク' })
  if (!found.ok) return found
  const row = rel === DAY && isDayRow(text, found.line - 1, convertLine(found, true), { place: DAY, settings: { heading: '今日の予定', headings: null } })
  const made = convertLine(found, row)
  const body = movedBody({ children: { lines: made.lines } }, { notePath: rel, taskPath: `03_タスク/${made.name}.md`, known })
  const answer = await app.post({ title: made.name, line: { due: found.due, date: row ? date : '', done: /^x$/i.test(found.checkbox?.symbol ?? ''), body }, today: TODAY, now: NOW })
  if (answer.status !== 201) return answer
  const plan = planAfterCreate({ sameNote: true, canWrite: true, doc, found })
  const next = apply(text, convertChanges(plan.at, made, plan.children))
  app.write(rel, next)
  return { made, before: text, after: next, task: answer.body.path, removed: plan.children?.text ?? null, line: next.split('\n')[found.line - 1] }
}

const ROWS = `### デイリータスクの選択

- [ ] 知人にお礼の連絡をする
- 資料を集める
- [x] 朝の片づけ
- [ ] 記事を書く
\t- 見出しを決める
\t- [参考](../../../メモ.md)

## 今日の予定

- [ ] 9:00 - 10:00 買い物へ行く
- 11:30 電話をかける

## 今日の記録

- あとで本を読む
ただの文の行
> - [ ] 引用の中の仕事
`

test('選択の行、時刻つきの行、外の行：行の形、予定日、本文。本物の Polaris Planner が仕事として読み、行とつながり、そのあと何も書かない', async () => {
  const cases = [
    // [行, 書き換えたあとの行, 今日の仕事に出るか]
    ['知人に', '- [ ] [[知人にお礼の連絡をする]]', true], ['資料を', '- [ ] [[資料を集める]]', true], ['朝の片づけ', '- [x] [[朝の片づけ]]', true], ['記事を', '- [ ] [[記事を書く]]', true],
    ['買い物', '- [ ] 9:00 - 10:00 [[買い物へ行く]]', true], ['電話', '- [ ] 11:30 [[電話をかける]]', true],
    ['あとで', '- [[あとで本を読む]]', false], ['ただの文', '[[ただの文の行]]', false], ['引用の', '> - [ ] [[引用の中の仕事]]', false],
  ]
  const app = await serve({ [DAY]: ROWS, 'メモ.md': 'メモ' })
  for (const [part, line, chosen] of cases) {
    const before = readTree(app.root)
    const done = await convert(app, DAY, part)
    assert.equal(done.line, line)
    assert.equal(done.after.split('\n').length, done.before.split('\n').length - (part === '記事を' ? 2 : 0))
    const after = readTree(app.root)
    assert.deepEqual(Object.keys(after).filter((rel) => before[rel] !== after[rel]).sort(), [DAY, done.task].sort())
    const props = propsOf(app.read(done.task))
    assert.deepEqual([props.状態, props.予定日, props.期限, props.案件, props.goal, props.parent], [part === '朝の片づけ' ? '完了' : 'これから', chosen ? TODAY : undefined, undefined, undefined, undefined, undefined], part)
    const plugin = await readPolaris(app.root, TODAY)
    const { tasks, projects } = plugin.read()
    const task = tasks.find((item) => item.id === done.task)
    assert.equal(task.name, done.made.name)
    if (part !== '朝の片づけ') assert.equal(real.pickToday(tasks, projects, TODAY, 3).includes(task), chosen, part)
    const writer = openPolaris(app.root, TODAY)
    await writer.sync(DAY)
    assert.deepEqual(writer.writes, [], part)
  }
  assert.equal(propsOf(app.read('03_タスク/朝の片づけ.md')).完了日, TODAY)
  // 下の行は本文へ。リンクは、新しい場所から直す。
  assert.ok(app.read('03_タスク/記事を書く.md').endsWith('---\n- 見出しを決める\n- [参考](../メモ.md)\n'))
  const { tasks } = (await readPolaris(app.root, TODAY)).read()
  const shop = tasks.find((item) => item.name === '買い物へ行く')
  assert.deepEqual([shop.時刻, shop.timeEstimate], ['9:00', 60])
  // もうタスクの行は、選べない。
  assert.equal((await convert(app, DAY, '買い物')).reason, 'has-task-link')
  assert.equal((await convert(app, DAY, '引用の中')).reason, 'has-task-link')
})

test('週のノートの行：週の終わりを「期限」に書き、予定日は書かない', async () => {
  const app = await serve({ [WEEK]: `${polarisVaultFiles()[WEEK]}\n- 週のうちにする\n` })
  const { task, line } = await convert(app, WEEK, '週のうちに')
  assert.equal(line, '- [[週のうちにする]]')
  assert.equal(app.read(task), '---\n状態: これから\n優先度: 通常\n期限: 2027-01-17\ntags:\n  - task\n---\n')
})

test('名前に使えない字とリンクは外し、元の文は本文に残す。長すぎれば切る。同じ名前があれば作らず、行も変えない', async () => {
  const long = `${'あ'.repeat(79)}👩‍👩‍👧と続く文`
  const app = await serve({ 'メモ.md': `- [ ] [案内](https://example.com/a?b=1) を読む #急ぎ\n- [[新しい企画]]を **3つ** 考える：10:30\n- ${long}\n- 動画の構成を書く\n- [/] 途中のもの\n- [-] やめたもの\n- ${'word '.repeat(30).trim()}\n` })
  const link = await convert(app, 'メモ.md', '案内')
  assert.equal(link.line, '- [ ] [[案内 を読む 急ぎ]]')
  assert.ok(app.read(link.task).endsWith('---\n[案内](https://example.com/a?b=1) を読む #急ぎ\n'))
  assert.equal((await convert(app, 'メモ.md', '新しい企画')).line, '- [[新しい企画を 3つ 考える：10-30]]')
  const cut = await convert(app, 'メモ.md', 'と続く')
  assert.ok(real.nameError(cut.made.name, []) === '' && cut.made.name.startsWith('あ'.repeat(70)) && app.read(cut.task).endsWith(`---\n${long}\n`))
  assert.equal((await convert(app, 'メモ.md', 'word')).line, `- [[${'word '.repeat(16).trim()}]]`)
  const before = readTree(app.root)
  const taken = await convert(app, 'メモ.md', '動画の構成')
  assert.deepEqual([taken.status, taken.body.refuse[0].key], [409, 'polaris.name.taken'])
  assert.deepEqual(readTree(app.root), before)
  // 途中とやめた印は、そのまま残す。
  assert.deepEqual([(await convert(app, 'メモ.md', '途中')).line, (await convert(app, 'メモ.md', 'やめた')).line], ['- [/] [[途中のもの]]', '- [-] [[やめたもの]]'])
})

test('取り消す：続けて打った文を残して、行の文、記号、下の行を元に戻す。リンクが2つあるか、なければ何も変えない', async () => {
  for (const part of ['知人に', '資料を', '朝の片づけ', '記事を', '買い物', '電話', 'あとで', 'ただの文', '引用の']) {
    const app = await serve({ [DAY]: ROWS })
    const { made, before, after, removed } = await convert(app, DAY, part)
    const typed = `書き足し\n${after}続き\n`
    assert.equal(apply(typed, convertUndo(typed, made, removed)), `書き足し\n${before}続き\n`, part)
    assert.deepEqual([historyLinkChange('x', DAY, { undo: true, before: after, after: before, link: made.link }), historyLinkChange('x', DAY, { redo: true, before, after, link: made.link })], ['removed', 'restored'])
    assert.equal(historyLinkChange('x', DAY, { undo: true, before: after, after: `${after}x`, link: made.link }), null)
    for (const text of [before, after + made.link]) assert.deepEqual([convertUndo(text, made, removed), linkCount(text, made)], [null, text === before ? 0 : 2])
  }
  // チェックを付けたあとなら、印はそのままで、文だけを戻す。
  const app = await serve({ [DAY]: ROWS })
  const { made, after } = await convert(app, DAY, '資料を')
  const ticked = after.replace('- [ ] [[資料', '- [x] [[資料')
  assert.ok(apply(ticked, convertUndo(ticked, made, null)).includes('\n- [x] 資料を集める\n'))
})
