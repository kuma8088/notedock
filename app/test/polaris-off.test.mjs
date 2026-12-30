// 「Polaris Planner と連動」がオフの人が、0.1.20 と何も変わっていないことを確かめる。
// 0.1.20 で採った控え（fixtures/polaris/off-golden.json）と、今のコードで同じ操作をした結果を比べる。操作は polaris-off-run.mjs。
// 0.1.20 の写しに流すとき：NOTEDOCK_APP_DIR=<写しの app のフォルダー> node --test --import ./test/lang-ja.mjs test/polaris-off.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { GOLDEN, PRELOAD, VAULTS, runOff } from './polaris-off-run.mjs'
import { LAYOUT, TODAY, polarisNotePath, polarisVaultFiles } from './polaris-vault.mjs'
import { makeTempDir } from './tmp.mjs'

const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'))

test('控えが空でない（2種の Vault に、調べる答えとファイルが入っている）', () => {
  assert.equal(golden.source, 'a0d4d72d33bc3e5d82da1e4161ae9ae349b12fdb', '0.1.20 のコミットから採った控え')
  assert.deepEqual(Object.keys(golden.vaults), Object.keys(VAULTS))
  for (const [name, vault] of Object.entries(golden.vaults)) {
    assert.equal(Object.keys(vault.answers).length, 50, name)
    assert.equal(Object.keys(vault.changed).length, 8, name)
    assert.deepEqual(vault.obsidianOpens, [], name)
    for (const when of ['置き場なし', '操作の前', '操作のあと']) {
      const { notes, tasks, periodic, settings } = Object.fromEntries(['notes', 'tasks', 'periodic', 'settings'].map((key) => [key, vault.answers[`${when} ${key}`].body]))
      assert.ok(notes.notes.length >= 20 && tasks.tasks.length >= 1 && settings.settings, `${name} ${when}`)
      assert.equal(when === '置き場なし' ? periodic.disabled : periodic.periodicRoot, when === '置き場なし' ? true : '01_計画', `${name} ${when}`)
    }
    // Polaris Planner の今日のノートとは別の場所に作る（0.1.20 の動き。連動の置き場が混ざると、ここが変わる）。
    assert.deepEqual(vault.answers['今日のノートを作る'].body, { path: '01_計画/2027/Daily/01/2027-01-15.md', created: true }, name)
    assert.ok(Object.keys(vault.changed).some((rel) => rel.startsWith('Tasks/')) && vault.settings.includes('"periodic"'), name)
  }
})

for (const [name, options] of Object.entries(VAULTS)) {
  test(`${name}：API の答え、操作のあとのファイル、settings.json が 0.1.20 と同じで、.obsidian を開かない`, async (t) => {
    const want = golden.vaults[name]
    const got = await runOff(options)
    await t.test('API の答え', () => {
      assert.deepEqual(Object.keys(got.answers), Object.keys(want.answers))
      for (const [label, answer] of Object.entries(want.answers)) assert.deepEqual(got.answers[label], answer, label)
    })
    await t.test('操作のあとの全ファイル', () => {
      assert.deepEqual(Object.keys(got.changed), Object.keys(want.changed))
      for (const [rel, text] of Object.entries(want.changed)) assert.equal(got.changed[rel], text, rel)
      assert.deepEqual(got.deleted, want.deleted)
    })
    await t.test('settings.json とデータフォルダー', () => {
      assert.equal(got.settings, want.settings)
      assert.deepEqual(got.stateFiles, want.stateFiles)
    })
    await t.test('起動から保存まで、.obsidian を1回も開かない', () => {
      assert.ok(got.opens.calls > 500, `数える仕掛けが動いていない（${got.opens.calls}回）`)
      assert.deepEqual(got.opens.hits, want.obsidianOpens)
    })
  })
}

test('数える仕掛けは、fs のどの呼び方でも .obsidian に触った分を数え、上のフォルダーの一覧は数えない', () => {
  const root = makeTempDir('polaris-count-')
  fs.mkdirSync(path.join(root, '.obsidian'))
  fs.writeFileSync(path.join(root, '.obsidian/a.json'), '{}')
  const lines = {
    'fs.readdirSync(root)': 0,
    'fs.readFileSync(root + "/a.md", { flag: "a+" })': 0,
    'fs.readFileSync(file)': 1,
    'fs.openSync(file)': 1,
    'fs.statSync(file)': 1,
    'fs.lstatSync(dir)': 1,
    'fs.existsSync(file)': 1,
    'fs.accessSync(file)': 1,
    'fs.readdirSync(dir)': 1,
    'fs.opendirSync(dir).closeSync()': 1,
    'fs.realpathSync(file)': 1,
    'fs.realpathSync.native(file)': 1,
    'fs.readFileSync(new URL("file://" + file))': 1,
    'fs.copyFileSync(root + "/a.md", dir + "/b.md")': 1,
    'await new Promise((r) => fs.readFile(file, r))': 1,
    'await new Promise((r) => fs.stat(file, r))': 1,
    'await new Promise((r) => fs.realpath(file, r))': 1,
    'await new Promise((r) => fs.createReadStream(file).on("close", r).resume())': 1,
    'await fs.promises.readFile(file)': 1,
    'await fs.promises.stat(file)': 1,
    'await fs.promises.readdir(dir)': 1,
    'await promises.realpath(file)': 1,
    'await readFile(file)': 1,
    'readFileSync(file)': 1,
  }
  const script = path.join(root, 'touch.mjs')
  const out = path.join(root, 'opens.json')
  const seen = path.join(root, 'seen.json')
  fs.writeFileSync(script, `import fs, { promises, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
const [root, seen] = process.argv.slice(2), dir = root + '/.obsidian', file = dir + '/a.json', marks = []
${Object.keys(lines).map((line) => `${line}; marks.push(globalThis.countedOpens())`).join('\n')}
fs.writeFileSync(seen, JSON.stringify(marks))
`)
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(PRELOAD).href, script, root, seen], { encoding: 'utf8', env: { ...process.env, COUNT_OPENS_OUT: out } })
  assert.equal(run.status, 0, run.stderr)
  const marks = JSON.parse(fs.readFileSync(seen, 'utf8'))
  Object.entries(lines).forEach(([line, want], i) => assert.equal(marks[i] > (marks[i - 1] ?? 0), want === 1, line))
  assert.equal(JSON.parse(fs.readFileSync(out, 'utf8')).hits.length, marks.at(-1))
})

test('試験用の Vault は、フォルダー名・書式・見出し・設定を変えて組み立てられる', () => {
  const files = polarisVaultFiles()
  assert.equal(polarisNotePath('daily'), `01_計画/2027/04_日/${TODAY}.md`)
  assert.match(files[polarisNotePath('daily')], /## 今日の予定\n/)
  assert.ok(files['.obsidian/plugins/polaris-planner/main.js'].length > 100_000)
  // 本体を入れるのは Polaris Planner だけ。
  assert.deepEqual(Object.keys(files).filter((rel) => rel.endsWith('/main.js')), ['.obsidian/plugins/polaris-planner/main.js'])
  assert.equal('dailyFolder' in JSON.parse(files['.obsidian/plugins/polaris-planner/data.json']), false, '配布のままの項目は書かない')

  const layout = { sheetFolder: 'plan', dailyFolder: '日誌', taskFolder: 'todo', projectFolder: 'work', templateFolder: 'tpl', heading: 'Today', daily: 'YYYY-MM-DD', weekly: 'GGGG-[W]WW' }
  assert.deepEqual(Object.keys(layout).filter((key) => !Object.hasOwn(LAYOUT, key)), [])
  const other = polarisVaultFiles({
    layout,
    settings: { 'daily-notes.json': null, 'plugins/periodic-notes/data.json': { daily: { enabled: false } }, 'app.json': '{こわれた' },
    files: { 'ホーム.md': null, 'メモ.md': 'x' },
  })
  const read = (rel) => JSON.parse(other[`.obsidian/${rel}`])
  assert.match(other[`日誌/${TODAY}.md`], /## Today\n/)
  assert.match(other['tpl/デイリーノート.md'], /## Today\n/)
  for (const rel of ['plan/2027-W02.md', 'todo/動画の構成を書く.md', 'work/動画づくり.md', 'メモ.md']) assert.ok(other[rel], rel)
  assert.deepEqual(read('plugins/polaris-planner/data.json'), { taskFolder: 'todo', projectFolder: 'work', count: 3, sheetFolder: 'plan', isoWeek: true, dailyFolder: '日誌', dailyFormat: 'YYYY-MM-DD', heading: 'Today', dailyTemplate: 'tpl/デイリーノート.md', projectTemplate: 'tpl/プロジェクト.md' })
  assert.equal(read('plugins/tasknotes/data.json').tasksFolder, 'todo')
  assert.deepEqual(read('plugins/periodic-notes/data.json').daily, { enabled: false })
  assert.equal(read('plugins/periodic-notes/data.json').weekly.folder, 'plan')
  assert.equal(other['.obsidian/app.json'], '{こわれた')
  for (const rel of ['.obsidian/daily-notes.json', 'ホーム.md']) assert.equal(rel in other, false, rel)
  assert.doesNotMatch(Object.keys(other).join('\n'), /01_計画|02_プロジェクト|03_タスク|08_テンプレート/)

  assert.deepEqual(Object.keys(polarisVaultFiles({ polaris: false })).filter((rel) => rel.includes('polaris')), [])
  assert.deepEqual(Object.keys(polarisVaultFiles({ obsidian: false })).filter((rel) => rel.startsWith('.')), [])
})
