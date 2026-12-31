// 「Polaris Planner と連動」の書き込み：仕事を足す（POST /api/polaris/task）と、期間のノートを1枚作る（POST /api/polaris/note）。
// どれも実際の API の道で流し、できたノートを本物の Polaris Planner に読ませて比べる。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { mock, test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { t } from '../src/i18n/index.mjs'
import { propsOf } from '../src/polaris/read.mjs'
import { nameProblem } from '../src/polaris/view.mjs'
import { FORMS, core as real, openPolaris, readPolaris } from './polaris-obsidian.mjs'
import { LAYOUT, NOW, TODAY, polarisNotePath, polarisVaultFiles, readTree, writePolarisVault } from './polaris-vault.mjs'
import { AT_ONCE } from './settle-timing.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

const DAY = polarisNotePath('daily')
const DAY_TEXT = polarisVaultFiles()[DAY]
const OTHER = { sheetFolder: 'plan/期', dailyFolder: '日誌', taskFolder: 'todo', projectFolder: 'work', templateFolder: 'tpl', heading: 'Today', daily: 'YYYY/M月/YYYY-MM-DD', weekly: 'GGGG-[W]WW', monthly: 'YYYY/YYYY-MM', quarterly: '[Q]/YYYY-[Q]Q', yearly: 'YYYY' }
const NEW = 'サムネの案を3つ出す'
const MAKING = '02_プロジェクト/動画づくり.md'
const HOW = 'plugins/tasknotes/data.json'
const PLANNER = 'plugins/polaris-planner/data.json'

mock.method(fs, 'fsyncSync', () => {})
// タスクのノートを作った直後に挟む。
let afterCreate = null
let afterDaily = null // 今日のノートを作った直後
const { writeFileSync } = fs
mock.method(fs, 'writeFileSync', (file, text, options) => {
  writeFileSync(file, text, options)
  if (options?.flag === 'wx' && String(file).endsWith(`${NEW}.md`)) afterCreate?.()
  if (options?.flag === 'wx' && String(file).endsWith(`${TODAY}.md`)) afterDaily?.()
})

async function serve({ on = true, ...options } = {}) {
  const root = fs.realpathSync(makeTempDir('polaris-add-'))
  writePolarisVault(root, options)
  const stateDir = makeTempDir('polaris-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true, settleTiming: AT_ONCE })
  if (on) fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: true } }))
  const server = closeOnExit(await app.listen(0))
  const request = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
  return {
    root, read,
    write: (rel, text) => writeFileSync(path.join(root, rel), text),
    view: async (date = TODAY) => (await request('GET', `/api/polaris?date=${date}`)).body,
    add: (more) => request('POST', '/api/polaris/task', { title: NEW, project: MAKING, date: TODAY, today: TODAY, now: NOW, ...more }),
    line: (title, line, more) => request('POST', '/api/polaris/task', { title, line: { due: '', date: '', done: false, body: '', ...line }, today: TODAY, now: NOW, ...more }),
    make: (name, today = TODAY) => request('POST', '/api/polaris/note', { name, today, now: `${today}T08:00` }),
    open: (body) => request('POST', '/api/periodic/open', { now: NOW, ...body }),
    done: (id) => request('POST', '/api/polaris/done', { id, done: true, date: TODAY }),
    selection: (rel = DAY) => read(rel).split('### デイリータスクの選択')[1]?.split(/\n#/)[0].trim().split('\n'),
  }
}
// 本物の Polaris Planner が選ぶ、今日の仕事（まだ終わっていないもの）。
async function realToday(root) {
  const { settings, ...plugin } = await readPolaris(root, TODAY).then((x) => ({ settings: x.settings, ...x.read() }))
  return real.pickToday(plugin.tasks, plugin.projects, TODAY, settings.count).map((task) => task.name)
}
const names = async (app) => (await app.view()).tasks.filter((task) => !task.done).map((task) => task.title)
const changed = (before, after) => Object.keys({ ...before, ...after }).filter((rel) => before[rel] !== after[rel]).sort()
const refused = ({ status, body }, ...keys) => {
  assert.deepEqual([status, body.error, body.refuse?.map(({ key }) => key)], [409, 'polaris', keys])
  for (const { key, params } of body.refuse) assert.ok(!/^polaris\.|\{/.test(t(key, params)), t(key, params))
}
const task = (scheduled, extra = '') => `---\n状態: これから\n予定日: ${scheduled}\n案件: "[[資格の勉強]]"\n${extra}---\n`
const selection = (rows) => DAY_TEXT.replace(/(### デイリータスクの選択\n\n)[\s\S]*?(\n\n## )/, `$1${rows}$2`)

// ---- 仕事を足す ----

test('足す：ノートの形は決まりのとおりで、選択に1行だけ足す。ほかのファイルは変わらない（配布の設定、全部違う設定）', async () => {
  for (const layout of [{}, OTHER]) {
    const at = { ...LAYOUT, ...layout }
    const daily = polarisNotePath('daily', TODAY, layout)
    const app = await serve({ layout })
    const before = readTree(app.root)
    const rel = `${at.taskFolder}/${NEW}.md`
    assert.deepEqual(await app.add({ project: `${at.projectFolder}/動画づくり.md`, title: `  ${NEW} ` }), { status: 201, body: { path: rel } })
    const after = readTree(app.root)
    assert.deepEqual(changed(before, after), [daily, rel].sort())
    assert.equal(after[rel], `---\n状態: これから\n優先度: 通常\n予定日: ${TODAY}\n案件:\n  - "[[動画づくり]]"\ntags:\n  - task\n---\n`)
    assert.equal(after[daily], before[daily].replace('- [ ] 知人にお礼の連絡をする\n', `- [ ] 知人にお礼の連絡をする\n- [ ] [[${NEW}]]\n`))
    const made = (await app.view()).tasks.find((item) => item.title === NEW)
    assert.deepEqual([made.group, made.project, made.done], ['仕事', `${at.projectFolder}/動画づくり.md`, false])
    // 足した仕事は、そのまま完了にできる。本物はそのあと何も書かない。
    assert.equal((await app.done(rel)).status, 200)
    const plugin = openPolaris(app.root, TODAY)
    await plugin.sync(plugin.dailyPath())
    assert.deepEqual(plugin.writes, [])
  }
})

test('足したあとの今日の仕事は、さっきまでの仕事と足した1つ。本物の答えとも同じ（選んだ日、予定だけの日、選んでいない日、見出しのない日、今日のノートがまだない日）', async () => {
  const more = { '03_タスク/A.md': task('2027-01-14', '期限: 2027-01-16\n'), '02_プロジェクト/英語.md': '---\nカテゴリー: 勉強\n状態: 進行中\n---\n', '03_タスク/B.md': task(TODAY).replace('資格の勉強', '英語') }
  const noHeading = DAY_TEXT.replace(/## 実践設定シート[\s\S]*?(?=## 今日の予定)/, '')
  const noPlans = (text) => text.replace(/(## 今日の予定\n)[\s\S]*?(?=\n## )/, '$1\n- [ ] \n')
  const cases = {
    選んである日: [DAY_TEXT, null],
    予定の行だけの日: [selection('- [ ] '), ['- [ ] [[サムネの案を3つ出す]]']],
    選んでいない日: [noPlans(selection('- [ ] ')), ['- [ ] [[A]]', '- [ ] [[B]]', '- [ ] [[サムネの案を3つ出す]]']],
    見出しのない日: [noPlans(noHeading), undefined],
    予定だけで見出しのない日: [noHeading, undefined],
    まだない日: [null, ['- [ ] [[A]]', '- [ ] [[B]]', '- [ ] [[サムネの案を3つ出す]]']],
  }
  for (const [name, [daily, rows]] of Object.entries(cases)) {
    const app = await serve({ files: { ...more, [DAY]: daily } })
    const [before, tree] = [await names(app), readTree(app.root)]
    assert.deepEqual([...before].sort(), (await realToday(app.root)).sort(), name)
    assert.equal((await app.add()).status, 201, name)
    const now = await names(app)
    assert.deepEqual([...now].sort(), [...before, NEW].sort(), name)
    assert.deepEqual([...now].sort(), (await realToday(app.root)).sort(), name)
    if (rows) assert.deepEqual(app.selection().sort(), [...rows].sort(), name)
    const touched = changed(tree, readTree(app.root)).filter((rel) => rel !== `03_タスク/${NEW}.md`)
    if (rows !== undefined) assert.deepEqual(touched, [DAY], name)
    // 見出しがなければ、タスクの「今日」に書く。選んでいない日は、出ていた仕事にも。
    else {
      assert.equal(propsOf(app.read(`03_タスク/${NEW}.md`)).今日, TODAY)
      assert.equal(touched.length, name === '見出しのない日' ? before.length : 0, name)
      for (const rel of touched) assert.equal(app.read(rel).replace(`今日: ${TODAY}\n`, ''), tree[rel])
    }
    // 2つ目は、もう選んである日なので、1行だけ足す。
    assert.equal((await app.add({ title: 'もう1つ', project: '' })).status, 201)
    assert.deepEqual((await names(app)).sort(), [...now, 'もう1つ'].sort(), name)
    assert.deepEqual((await names(app)).sort(), (await realToday(app.root)).sort(), name)
  }
})

test('選択の行：空の「- [ ]」に入れる。なければ最後の行の下。もう同じ名前のリンクを書いてあれば足さない', async () => {
  const row = `- [ ] [[${NEW}]]`
  const cases = [
    ['- [ ] [[問題集を8問解く]]\n- [ ] \n- [ ] ', ['- [ ] [[問題集を8問解く]]', row, '- [ ]']],
    ['- [ ] [[問題集を8問解く]]\n\t- メモ\n\t- [ ] ', ['- [ ] [[問題集を8問解く]]', '\t- メモ', '\t- [ ] ', row]],
    ['* [ ]\n* [ ] [[問題集を8問解く]]', [`* [ ] [[${NEW}]]`, '* [ ] [[問題集を8問解く]]']],
    [`- [ ] [[問題集を8問解く]]\n${row}`, ['- [ ] [[問題集を8問解く]]', row]],
    ['- [ ] [[問題集を8問解く]]\n```\n- [ ] \n```', ['- [ ] [[問題集を8問解く]]', '```', '- [ ] ', '```', row]],
  ]
  for (const [rows, want] of cases) {
    const app = await serve({ files: { [DAY]: selection(rows) } })
    assert.equal((await app.add()).status, 201)
    assert.deepEqual(app.selection(), want)
    assert.deepEqual((await names(app)).sort(), (await realToday(app.root)).sort())
  }
  // 見出しだけで行がないとき、CRLF のノート。
  const bare = await serve({ files: { [DAY]: '### デイリータスクの選択\n## つぎ\n' } })
  await bare.add({ project: '' })
  assert.match(bare.read(DAY), /^### デイリータスクの選択\n\n- \[ \] \[\[[\s\S]*\]\]\n\n## つぎ\n$/)
  const crlf = await serve({ files: { [DAY]: DAY_TEXT.replace(/\n/g, '\r\n') } })
  await crlf.add()
  assert.equal(crlf.read(DAY), DAY_TEXT.replace('連絡をする\n', `連絡をする\n${row}\n`).replace(/\n/g, '\r\n'))
})

test('濁点の持ち方が違う（NFD の）名前は、そろえてから書く', async () => {
  const app = await serve()
  assert.deepEqual((await app.add({ title: 'ガイドを読む'.normalize('NFD') })).body, { path: '03_タスク/ガイドを読む.md' })
  assert.ok(app.selection().includes('- [ ] [[ガイドを読む]]'))
})

test('する日が明日なら、タスクのノートだけを作る。プロジェクトを決めないと、案件を書かない', async () => {
  const app = await serve()
  const before = readTree(app.root)
  assert.equal((await app.add({ date: '2027-01-16', project: '' })).status, 201)
  const after = readTree(app.root)
  assert.deepEqual(changed(before, after), [`03_タスク/${NEW}.md`])
  assert.equal(after[`03_タスク/${NEW}.md`], '---\n状態: これから\n優先度: 通常\n予定日: 2027-01-16\ntags:\n  - task\n---\n')
  assert.deepEqual((await app.view()).upcoming.map((item) => [item.title, item.date])[0], [NEW, '2027-01-16'])
})

test('優先度とタスクの見分け方は、TaskNotes の設定から読む。同じ名前のプロジェクトが2つあれば、フォルダーまで書く', async () => {
  const mapping = JSON.parse(polarisVaultFiles()[`.obsidian/${HOW}`]).fieldMapping
  const own = { fieldMapping: { ...mapping, priority: '大事さ' }, defaultTaskPriority: '低', taskIdentificationMethod: 'property', taskPropertyName: '種類', taskPropertyValue: '仕事' }
  const app = await serve({ settings: { [HOW]: own }, files: { '02_プロジェクト/しまった/動画づくり.md': '---\n状態: 進行中\nカテゴリー: 勉強\n---\n' } })
  for (const [title, project, group] of [['ひとつ', MAKING, '仕事'], ['ふたつ', '02_プロジェクト/しまった/動画づくり.md', '勉強']]) {
    assert.equal((await app.add({ title, project })).status, 201)
    assert.equal(app.read(`03_タスク/${title}.md`), `---\n状態: これから\n大事さ: 低\n予定日: ${TODAY}\n案件:\n  - "[[${project.replace('.md', '')}]]"\n種類: 仕事\n---\n`)
    assert.equal((await app.view()).tasks.find((item) => item.title === title).group, group)
    const { tasks } = (await readPolaris(app.root, TODAY)).read()
    assert.equal(tasks.find((item) => item.name === title).project, project)
  }
  const tagged = await serve({ settings: { [HOW]: { taskTag: '#やること' } } })
  await tagged.add()
  assert.deepEqual(propsOf(tagged.read(`03_タスク/${NEW}.md`)).tags, ['やること'])
})

test('足さない：名前、同じ名前、プロジェクト、日付、今日のノートを作れない・ほかの場所にある・直せない。何も書かない', async () => {
  const locked = { [DAY]: `\ufeff${DAY_TEXT}` }
  const cases = [
    [{}, { title: ' ' }, 'polaris.name.empty'], [{}, { title: 'a/b' }, 'polaris.name.characters'], [{}, { title: '../外' }, 'polaris.name.characters'],
    [{}, { title: 'あ'.repeat(81) }, 'polaris.name.long'], [{}, { title: 'con' }, 'polaris.name.reserved'],
    [{}, { title: '動画の構成を書く' }, 'polaris.name.taken'], [{}, { title: '動画づくり' }, 'polaris.name.taken'], [{}, { title: '動画づくり'.normalize('NFD') }, 'polaris.name.taken'],
    [{}, { project: '02_プロジェクト/ない.md' }, 'polaris.add.project'], [{}, { project: '../外.md' }, 'polaris.add.project'], [{}, { project: '03_タスク/動画の構成を書く.md' }, 'polaris.add.project'],
    [{ files: { [DAY]: null }, settings: { 'plugins/periodic-notes/data.json': { daily: { enabled: true, folder: '01_計画', format: 'YYYY/[04_日]/YYYY-MM-DD', template: 'ない' } } } }, {}, 'polaris.make.template', 'polaris.add.none'],
    [{ layout: { dailyFolder: '自分の日誌' }, files: { [polarisNotePath('daily', TODAY, { dailyFolder: '自分の日誌' })]: null }, settings: { 'plugins/periodic-notes/data.json': { daily: { enabled: true, folder: '日誌', format: 'YYYY-MM-DD' } } } }, {}, 'polaris.place.periodic', 'polaris.add.none'],
    [{ files: { [DAY]: null, [`90_日誌/${TODAY}.md`]: 'x' } }, {}, 'polaris.add.elsewhere'],
    [{ files: locked }, {}, 'polaris.add.locked'],
    [{ files: { [DAY]: '### デイリータスクの選択\n\n```\n- [ ] \n' } }, {}, 'polaris.add.locked'],
    [{ files: { [DAY]: 'メモ', '03_タスク/問題集を8問解く.md': '---\n状態: これから\n予定日: 2027-01-15\nもの:\n  a: 1\n---\n' } }, {}, 'polaris.add.locked'],
    [{ settings: { 'plugins/polaris-planner/main.js': 'x' } }, {}, 'polaris.readonly.version'],
    [{ settings: { [HOW]: { fieldMapping: {} } } }, {}, 'polaris.readonly.tasknotes'],
    [{ settings: { [PLANNER]: '{' } }, {}, 'polaris.notice.unreadable'],
    [{ polaris: false }, {}, 'polaris.notice.gone'],
    [{ on: false }, {}, 'polaris.add.off'],
  ]
  for (const [options, body, ...keys] of cases) {
    const app = await serve(options)
    const before = readTree(app.root)
    refused(await app.add(body), ...keys)
    assert.deepEqual(readTree(app.root), before, keys[0])
  }
  const app = await serve()
  const before = readTree(app.root)
  const bad = [{ title: 1 }, { title: 'a\nb' }, { project: null }, { date: '2027-02-30' }, { today: 'x' }, { now: '2027-01-16T08:00' }, { now: `${TODAY}T25:00` }, { line: 'x' }, { line: { due: 'x', date: '', done: false, body: '' } }]
  for (const body of bad) assert.equal((await app.add(body)).status, 400, JSON.stringify(body))
  assert.deepEqual(readTree(app.root), before)
})

test('名前の知らせ：Polaris Planner の nameError の文が、全部こちらの表のキーになる', () => {
  for (const name of ['', 'a/b', '.a', 'あ'.repeat(81), 'NUL', 'ある']) assert.match(nameProblem(real.nameError(name, ['ある'])).key, /^polaris\.name\./, name)
})

test('タスクは作れて、今日のノートの行だけが書けなかったとき：タスクは残し、書き足す行を知らせる。続けて足せば、また書ける', async () => {
  const app = await serve()
  // タスクを作った直後に、ほかのアプリが今日のノートを直せない書き方に変えた。
  afterCreate = () => app.write(DAY, `\ufeff${DAY_TEXT}`)
  const left = await app.add()
  afterCreate = null
  refused(left, 'polaris.add.rowLeft')
  assert.deepEqual([left.body.path, left.body.refuse[0].params.row], [`03_タスク/${NEW}.md`, `- [ ] [[${NEW}]]`])
  assert.equal(app.read(DAY), `\ufeff${DAY_TEXT}`)
  // これからの仕事に出る。知らせのとおりに書くと、今日の仕事に出る。
  assert.ok((await app.view()).upcoming.some((item) => item.title === NEW))
  app.write(DAY, DAY_TEXT.replace('連絡をする\n', `連絡をする\n${left.body.refuse[0].params.row}\n`))
  assert.ok((await names(app)).includes(NEW))

  // 行を書く前に、ほかのアプリが別の行を足した：両方残る。
  const raced = await serve()
  afterCreate = () => raced.write(DAY, `${DAY_TEXT}\n足した文\n`)
  assert.equal((await raced.add()).status, 201)
  afterCreate = null
  assert.ok(raced.read(DAY).endsWith('\n足した文\n') && raced.selection().includes(`- [ ] [[${NEW}]]`))

  // 見出しのない日に、ほかの仕事の「今日」が書けなかった。
  const plain = await serve({ files: { [DAY]: 'メモ\n' } })
  const other = '03_タスク/問題集を8問解く.md'
  afterCreate = () => plain.write(other, '---\n状態: これから\n予定日: 2027-01-15\nもの:\n  a: 1\n---\n')
  const some = await plain.add()
  afterCreate = null
  refused(some, 'polaris.add.othersLeft')
  assert.deepEqual([some.body.path, some.body.refuse[0].params.names], [`03_タスク/${NEW}.md`, '問題集を8問解く'])
})

test('同時に2回足しても、ノートも行も1つだけ', async () => {
  const app = await serve()
  const answers = await Promise.all([app.add(), app.add()])
  assert.deepEqual(answers.map(({ status }) => status).sort(), [201, 409])
  refused(answers.find(({ status }) => status === 409), 'polaris.name.taken')
  assert.equal(app.selection().filter((row) => row.includes(NEW)).length, 1)
  // 足している途中に、ほかのアプリが同じ名前のノートを作った：上書きしない。
  const raced = await serve({ files: { [DAY]: null } })
  afterDaily = () => raced.write(`03_タスク/${NEW}.md`, 'ほかのアプリの文')
  const late = await raced.add()
  afterDaily = null
  refused(late, 'polaris.name.taken')
  assert.equal(raced.read(`03_タスク/${NEW}.md`), 'ほかのアプリの文')
})

// ---- 期間のノートを1枚作る ----

test('作る：週、月、四半期、年は、本物の Polaris Planner が作って開いたものと1バイトも違わない。増えるのはその1枚だけ', async () => {
  const names4 = ['2027-W03', '2027-02', '2027-Q2', '2028', '2027-W01', '2027-W53', '2026-W52']
  const gone = (layout) => Object.fromEntries(['weekly', 'monthly', 'quarterly'].map((period) => [polarisNotePath(period, TODAY, layout), null]))
  const goals = (text) => text.replace('## 重要度チェック', '### 家\n\n- [ ] 例：家を整える\n\n## 重要度チェック').replace('- [[2027-Q1]]', '- [[2027-Q2]]\n\t- 例：見出しのない目標\n\t- 家：例：片づける\n- [[2027-Q1]]')
  const year = (layout) => { const at = polarisNotePath('yearly', TODAY, layout); return { [at]: goals(polarisVaultFiles({ layout })[at]) } }
  const cases = [
    [{}, names4], [{ layout: OTHER, files: year(OTHER) }, names4],
    [{ files: { ...gone(), ...year() } }, ['2027-Q1', '2027-01', '2027-W02', '2027-Q2']],
    [{ settings: { [PLANNER]: { autoMake: false } }, files: { ...gone(), ...year() } }, ['2027-Q1', '2027-01', '2027-Q2']],
    [{ settings: { [PLANNER]: { autoCopy: false } }, files: { ...gone(), ...year() } }, ['2027-Q1', '2027-01', '2027-Q2']],
    [{ settings: { [PLANNER]: { autoMake: false, autoCopy: false } }, files: year() }, ['2027-Q2', '2027-W03']],
    // 1年のノートがない Vault、テンプレートが CRLF、見出しが違う。
    [{ files: { [polarisNotePath('yearly')]: null } }, ['2027', '2027-W03', '2027-02']],
    [{ files: { '08_テンプレート/四半期.md': `{{date}} {{title}} {{monday:M/D}}\r\n${polarisVaultFiles()['08_テンプレート/四半期.md'].replace(/\n/g, '\r\n')}`, ...year() } }, ['2027-Q2']],
  ]
  for (const [i, [options, list]] of cases.entries()) {
    for (const name of list.filter((item) => item !== '2027-W53')) {
      const app = await serve(options)
      const theirs = fs.realpathSync(makeTempDir('polaris-real-'))
      writePolarisVault(theirs, options)
      const before = readTree(app.root)
      const plugin = openPolaris(theirs, TODAY)
      await plugin.loadSheets()
      const file = await plugin.makeNote(name)
      await plugin.grow(name)
      const made = await app.make(name)
      assert.deepEqual(made, { status: 201, body: { path: file.path, created: true } }, `${i} ${name}`)
      assert.equal(app.read(file.path), fs.readFileSync(path.join(theirs, file.path), 'utf8'), `${i} ${name}`)
      assert.deepEqual(changed(before, readTree(app.root)), [file.path])
      // もう一度押しても、書き換えずに開く。
      app.write(file.path, `${app.read(file.path)}x`)
      assert.deepEqual((await app.make(name)).body, { path: file.path, created: false })
      assert.ok(app.read(file.path).endsWith('x'))
    }
  }
  // 上の目標が写っていることも見る（全部空のまま同じ、ではないこと）。
  const app = await serve({ files: { ...gone(), ...year() } })
  await app.make('2027-Q2')
  assert.match(app.read('01_計画/2027/01_四半期/2027-Q2.md'), /### 家\n\n- \[ \] 例：片づける/)
  await app.make('2027-Q1')
  assert.match(app.read(polarisNotePath('quarterly')), /### 仕事\n\n- \[ \] 例：動画を12本公開する\n[\s\S]*- \[\[2027-03\]\]\n\t- 仕事：/)
  // 作ると、知らせが次の期間に進む。
  const step = async () => (await app.view()).notices.find((notice) => notice.make)?.make
  assert.equal(await step(), '2027-01')
  await app.make('2027-01')
  assert.equal(await step(), '2027-W02')
  await app.make('2027-W02')
  assert.equal(await step(), undefined)
  // 日のノートも、名前で作れる。
  assert.deepEqual((await app.make('2027-01-16')).body, { path: polarisNotePath('daily', '2027-01-16'), created: true })
})

test('カレンダーから：週のノートがなければ、聞くための答えでは書かず、作ると API の「作る」と同じ中身になる', async () => {
  const [app, other] = [await serve(), await serve()]
  const before = readTree(app.root)
  const week = { period: 'weekly', date: '2027-01-20' }
  const rel = polarisNotePath('weekly', '2027-01-20')
  assert.deepEqual((await app.open({ ...week, dryRun: true })).body, { path: null, exists: false, heading: '今日の予定' })
  assert.deepEqual(readTree(app.root), before)
  assert.deepEqual(await app.open(week), { status: 201, body: { path: rel, created: true } })
  await other.make('2027-W03')
  assert.deepEqual(readTree(app.root), readTree(other.root))
})

test('作らない：ほかの場所にだけ同じ名前、許していない書式、名前や場所の食い違い、テンプレートがない、見るだけ、オフ。何も書かない', async () => {
  const weekly = (value) => ({ settings: { 'plugins/periodic-notes/data.json': { weekly: { enabled: true, folder: '01_計画', format: 'GGGG/[03_週]/GGGG-[W]WW', ...value } } } })
  const cases = [
    [weekly({ format: 'GGGG/MMMM/GGGG-[W]WW' }), 'polaris.place.format'],
    // 0.2.0 からは、Periodic Notes の場所と名前で作る（test/polaris-forms.test.mjs が本物と比べる）。
    ...(FORMS ? [] : [[weekly({ format: 'GGGG-[w]WW' }), 'polaris.place.period'], [weekly({ folder: '週' }), 'polaris.place.period']]),
    [weekly({ template: 'ない' }), 'polaris.make.template'], [{ files: { '08_テンプレート/週間.md': '{{monday:dddd}}' } }, 'polaris.place.format'],
    [{ settings: { 'plugins/polaris-planner/main.js': 'x' } }, 'polaris.make.obsidian', 'polaris.readonly.version'],
    [{ settings: { [HOW]: { fieldMapping: {} } } }, 'polaris.make.obsidian', 'polaris.readonly.tasknotes'],
    [{ polaris: false }, 'polaris.notice.gone'], [{ on: false }, 'polaris.add.off'],
  ]
  for (const [options, ...keys] of cases) {
    const app = await serve(options)
    const before = readTree(app.root)
    refused(await app.make('2027-W03'), ...keys)
    assert.deepEqual(readTree(app.root), before, keys[0])
  }
  const app = await serve({ files: { 'メモ/2027-W03.md': 'x' } })
  const before = readTree(app.root)
  const elsewhere = { path: 'メモ/2027-W03.md', place: null }
  assert.deepEqual(await app.make('2027-W03'), { status: 409, body: { error: 'polaris', path: null, elsewhere } })
  assert.deepEqual((await app.open({ period: 'weekly', date: '2027-01-20', dryRun: true })).body, { path: null, elsewhere, exists: false, heading: '今日の予定' })
  for (const name of ['../2027', '2027-W54', '2027-W53', '2027-13', '2027-Q5', '2027-02-30', '2027-W3', '', null, 'メモ']) assert.equal((await app.make(name)).status, 400, String(name))
  assert.deepEqual(readTree(app.root), before)
})
