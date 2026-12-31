// Polaris Planner 0.1.2 で変わった、ノートの読み書きの決まり：予定の見出しの選び方、前からのデイリーノートの場所、中に持っているテンプレート、目標の囲み。
// どの版の本物（POLARIS_MAIN_JS）で流しても、NoteDock の答えと書き込みが同じになること。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { scanVault } from '../server/paths.mjs'
import { createPolaris } from '../server/polaris.mjs'
import { formatDate, periodicNoteOf } from '../src/periodic.mjs'
import { isDayRow } from '../src/polaris/convert.mjs'
import { headingOf, parseSheet, plainText, rowsIn } from '../src/polaris/read.mjs'
import { NEWER, openPolaris, readPolaris } from './polaris-obsidian.mjs'
import { NOW, TODAY, polarisNotePath, readTree, writePolarisVault } from './polaris-vault.mjs'
import { AT_ONCE } from './settle-timing.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

const DAY = polarisNotePath('daily')
const TASK = '03_タスク/動画の構成を書く.md'
const PLANNER = 'plugins/polaris-planner/data.json'
const DAY_PLANNER = 'plugins/obsidian-day-planner/data.json'
const PLUGINS = ['periodic-notes', 'tasknotes', 'polaris-planner']

async function serve(options) {
  const root = fs.realpathSync(makeTempDir('polaris-rules-'))
  writePolarisVault(root, options)
  const stateDir = makeTempDir('polaris-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true, settleTiming: AT_ONCE })
  fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: true } }))
  const server = closeOnExit(await app.listen(0))
  const request = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  return {
    root,
    read: (rel) => fs.readFileSync(path.join(root, rel), 'utf8'),
    view: async () => (await request('GET', `/api/polaris?date=${TODAY}`)).body,
    done: (id, done = true) => request('POST', '/api/polaris/done', { id, done, date: TODAY }),
    add: (title, date = TODAY) => request('POST', '/api/polaris/task', { title, project: '', date, today: TODAY, now: NOW }),
    make: (name) => request('POST', '/api/polaris/note', { name, today: TODAY, now: NOW }),
    open: (date, more) => request('POST', '/api/periodic/open', { period: 'daily', date, now: NOW, ...more }),
    places: async () => (await request('GET', '/api/periodic?month=2027-01')).body.places,
  }
}
// 本物を動かしても、NoteDock が書いたあとに直す所がないこと。
async function settledFor(app) {
  const plugin = openPolaris(app.root, TODAY)
  await plugin.sync(plugin.dailyPath())
  assert.deepEqual(plugin.writes, [])
}

// 決まった種の乱数。
function random(seed) {
  return (list) => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return list[Math.floor((seed / 2147483648) * list.length)]
  }
}
const HEADS = ['# Today', '## 今日の予定', '#### Today', '### 📌 Today', '## Today（リモート）', '## Day planner', '## 明日', '#### Tomorrow', '## 先の予定', '### デイリータスクの選択', '## メモ']
const ROWS = [
  '- [ ] 9:00 - 10:00 [[動画の構成を書く]]', '- [x] 10:00 [[問題集を8問解く]]', '- 11:00 会議', '- [ ] 牛乳を買う', '- [ ] [[動画の構成を書く]]', '- [x] [[問題集を8問解く]]', '- [ ] ', '- メモだけの行', '- 見積もり [→Task](../../../03_タスク/動画の構成を書く.md)',
  '- [[動画の構成を書く]] の続き', '- [→](/03_タスク/問題集を8問解く.md)', '- [[2027-01-14]] を見る', '- ![[動画の構成を書く]]',
  '\t- [ ] 13:00 - 14:00 [[問題集を8問解く]]', '> - [ ] 15:00 囲みの中', '- [-] 16:00 やめた', '```', '%% 隠した', '- [ ] 12/30 の件を 17:00 までに', '- [ ] 1/20 18:00 先の日の用事', '先の予定', '', '- [ ] **19:00** 飾りのある時刻', '- [ ] 2:00 pm 英語の時刻', '1. [ ] 20:00 番号の行', '* [ ] 21:00 - 22:00 別の印',
]

test('予定の行：見出しと行をでたらめに並べた400通りで、本物が読む行と、選ぶ見出しに同じ。候補の見出しから選ぶ版でも、選ばない版でも', async () => {
  const pick = random(20271230)
  let moved = 0
  for (let n = 0; n < 40; n++) {
    const heading = pick(['今日の予定', 'Today', '*', 'ない見出し'])
    const day = pick([null, {}, { plannerHeading: null }, { plannerHeading: 'Today' }, { plannerHeading: '' }, { plannerHeading: 'Day planner' }])
    const root = fs.realpathSync(makeTempDir('polaris-rules-'))
    writePolarisVault(root, { settings: { [PLANNER]: { heading }, 'community-plugins.json': day ? [...PLUGINS, 'obsidian-day-planner'] : PLUGINS, ...(day ? { [DAY_PLANNER]: day } : {}) } })
    const polaris = createPolaris(root, { notes: () => scanVault(root) })
    const known = new Set(scanVault(root).known.map((rel) => rel.normalize('NFC')))
    for (let i = 0; i < 10; i++) {
      const text = Array.from({ length: 14 }, () => pick([pick(HEADS), pick(ROWS), pick(ROWS)])).join('\n')
      fs.writeFileSync(path.join(root, DAY), text)
      const want = (await readPolaris(root, TODAY))
      const got = rowsIn(plainText(text), DAY, { settings: polaris.config().settings, known })
      const brief = (rows) => rows.map(({ line, key, done, box, start }) => [line, key, done, box, start])
      assert.deepEqual(brief(got), brief(want.rows), `見出し ${heading}、Day Planner ${JSON.stringify(day)}\n${text}`)
      assert.equal(headingOf(plainText(text), DAY, polaris.config().settings), want.heading ?? heading, `見出し ${heading}、Day Planner ${JSON.stringify(day)}\n${text}`)
      if (want.heading && want.heading !== heading && got.some((row) => row.start !== null)) moved++
    }
  }
  assert.ok(NEWER ? moved > 20 : moved === 0, `設定と違う見出しを読んだ回 ${moved}`)
})

test('予定の見出しが設定と違う日も、押した仕事の予定と選択の両方が変わる。本物はそのあと何も書かない（0.1.1 までは、設定の見出しだけ）', async () => {
  const text = '### デイリータスクの選択\n\n- [ ] [[動画の構成を書く]]\n\n## 今日の予定\n\n#### Today\n\n- [ ] 9:00 - 10:00 [[動画の構成を書く]]\n\n#### Tomorrow\n\n- [ ] 9:00 明日の用事\n'
  const app = await serve({ files: { [DAY]: text }, settings: { [PLANNER]: { heading: '時間割' }, 'community-plugins.json': [...PLUGINS, 'obsidian-day-planner'], [DAY_PLANNER]: { plannerHeading: 'Today' } } })
  const { daily } = await app.view()
  assert.equal(daily.heading, NEWER ? 'Today' : '時間割')
  assert.equal((await app.open(TODAY, { dryRun: true })).body.heading, daily.heading, '時間割の見出しも同じ')
  const made = { after: { lead: '- [ ] 9:30 ', body: '[[別の仕事]]' } }
  assert.deepEqual([isDayRow(text, 8, made, daily), isDayRow(text, 12, made, daily)], [NEWER, false])
  for (const done of [true, false]) {
    assert.deepEqual((await app.done(TASK, done)).body, { done })
    const box = (on) => (on ? '[x]' : '[ ]')
    assert.equal(app.read(DAY), text.replace('[ ] [[動画', `${box(done)} [[動画`).replace('[ ] 9:00 - 10:00', `${box(done && NEWER)} 9:00 - 10:00`))
    await settledFor(app)
  }
})

test('Day Planner の設定が読めないときは止める。Day Planner が無効なら見ない', async () => {
  const broken = async (plugins) => (await serve({ settings: { 'community-plugins.json': plugins, [DAY_PLANNER]: '{' } })).view()
  const view = await broken([...PLUGINS, 'obsidian-day-planner'])
  if (NEWER) assert.deepEqual([view.active, view.notices[0].key, view.notices[0].params.file], [false, 'polaris.notice.unreadable', `.obsidian/${DAY_PLANNER}`])
  else assert.equal(view.readOnly, null)
  assert.equal((await broken(PLUGINS)).readOnly, null)
})

test('前からのデイリーノートの場所：足す、完了にする、外すが、そこの今日のノートに書かれる。まだない日は、そこに作る（0.1.1 までは読まない）', async () => {
  const theirs = `日誌/${TODAY}.md`
  const settings = { 'community-plugins.json': ['tasknotes', 'polaris-planner'], 'daily-notes.json': { folder: '日誌', format: 'YYYY-MM-DD' } }
  const text = '### デイリータスクの選択\n\n- [ ] [[動画の構成を書く]]\n\n## 今日の予定\n\n- [ ] 9:00 [[動画の構成を書く]]\n'
  const app = await serve({ files: { [DAY]: null, [theirs]: text }, settings })
  const { daily, readOnly } = await app.view()
  assert.equal(readOnly, null)
  assert.equal((await readPolaris(app.root, TODAY)).dailyPath(), NEWER ? theirs : DAY)
  if (!NEWER) return assert.deepEqual([daily.path, daily.problem.key], [null, 'polaris.place.standard'])
  assert.deepEqual([daily.path, daily.place, daily.problem], [theirs, theirs, null])
  const places = await app.places()
  for (const [rel, date] of [[theirs, TODAY], [DAY, TODAY], [`ほか/${TODAY}.md`, undefined]]) assert.equal(periodicNoteOf(places, rel)?.name, date, rel)
  for (const [done, box] of [[true, '[x]'], [false, '[ ]']]) {
    assert.deepEqual((await app.done(TASK, done)).body, { done })
    assert.equal(app.read(theirs), text.replaceAll('[ ]', box))
    await settledFor(app)
  }
  assert.equal((await app.add('新しい仕事')).status, 201)
  assert.ok(app.read(theirs).includes('- [ ] [[新しい仕事]]'))
  await settledFor(app)
  assert.equal(fs.existsSync(path.join(app.root, DAY)), false)
  // 明日の分は、同じ場所に作る。Polaris Planner の場所にもノートがあれば、そちらを使う。
  assert.deepEqual((await app.open('2027-01-16')).body, { path: '日誌/2027-01-16.md', created: true })
  fs.mkdirSync(path.dirname(path.join(app.root, DAY)), { recursive: true })
  fs.writeFileSync(path.join(app.root, DAY), text)
  const both = await app.view()
  assert.deepEqual([both.daily.path, (await readPolaris(app.root, TODAY)).dailyPath()], [DAY, DAY])
  // 計算できない書式の場所は読まない。何も書かない。
  const format = 'YYYY/MMMM/YYYY-MM-DD'
  const odd = await serve({ files: { [DAY]: null, [`日誌/${formatDate(TODAY, '00:00', format)}.md`]: text }, settings: { ...settings, 'daily-notes.json': { folder: '日誌', format } } })
  assert.deepEqual([(await odd.view()).daily.path, (await odd.add('新しい仕事')).body.refuse[0].key], [null, 'polaris.readonly.format'])
  // 曜日の書式も同じ。読めないまま「できた」と答えない。
  const blind = await serve({ files: { [DAY]: null, '日誌/2027-01-15 Friday.md': text }, settings: { ...settings, 'daily-notes.json': { folder: '日誌', format: 'YYYY-MM-DD dddd' } } })
  const before = readTree(blind.root)
  for (const done of [true, false]) assert.deepEqual([(await blind.done(TASK, done)).status, (await blind.done(TASK, done)).body.key], [409, 'polaris.readonly.format'])
  assert.deepEqual(readTree(blind.root), before)
  // 年月日の書式は、場所から日付が分かるので、読み書きする。
  const dated = await serve({ files: { [DAY]: null, '日誌/2027年01月15日.md': text }, settings: { ...settings, 'daily-notes.json': { folder: '日誌', format: 'YYYY年MM月DD日' } } })
  assert.deepEqual([(await dated.view()).daily.path, (await dated.view()).readOnly], ['日誌/2027年01月15日.md', null])
  assert.deepEqual((await dated.done(TASK, true)).body, { done: true })
  assert.equal(dated.read('日誌/2027年01月15日.md'), text.replaceAll('[ ]', '[x]'))
  // 日のノートの場所を自分で決めた人のノートは、ほかの場所から読まない。
  const own = await serve({ layout: { dailyFolder: '日々' }, files: { [polarisNotePath('daily', TODAY, { dailyFolder: '日々' })]: null, [theirs]: text }, settings })
  assert.equal((await own.view()).daily.path, null)
})

test('テンプレートのファイルがなければ、Polaris Planner の中にあるもので作る。本物が作るノートと1バイトも違わない（0.1.1 までは作らない）', async () => {
  const none = Object.fromEntries(['年間', '四半期', '月間', '週間', 'デイリーノート'].map((name) => [`08_テンプレート/${name}.md`, null]))
  for (const name of ['2027-01-16', '2027-W03', '2027-02', '2027-Q2', '2028']) {
    const app = await serve({ files: none })
    const made = await app.make(name)
    if (!NEWER) {
      assert.deepEqual([made.status, made.body.refuse[0].key], [409, 'polaris.make.template'])
      continue
    }
    assert.equal(made.status, 201, JSON.stringify(made.body))
    const root = fs.realpathSync(makeTempDir('polaris-rules-'))
    writePolarisVault(root, { files: none })
    const plugin = openPolaris(root, TODAY)
    await plugin.loadSheets()
    const file = await plugin.makeNote(name)
    if (name !== '2027-01-16') await plugin.grow(name)
    assert.equal(made.body.path, file.path)
    assert.equal(app.read(file.path), readTree(root)[file.path], name)
  }
})

test('目標を囲み（> [!NOTE] 題）で書いたシートも、本物と同じ目標になる（0.1.1 までは、囲みの記号も残す）', async () => {
  const root = fs.realpathSync(makeTempDir('polaris-rules-'))
  writePolarisVault(root)
  const at = path.join(root, polarisNotePath('yearly'))
  fs.writeFileSync(at, fs.readFileSync(at, 'utf8').replace('- [ ] 例：動画の発信を仕事の柱にする', '> [!NOTE] 2027年の数字目標\n> - 年間収益：100万円\n- [ ] 例：動画の発信を仕事の柱にする'))
  const plugin = await readPolaris(root, TODAY)
  const polaris = createPolaris(root, { notes: () => scanVault(root) })
  const mine = JSON.stringify((await polaris.view({ date: TODAY })).groups)
  assert.equal(mine.includes('[!NOTE]'), !NEWER, mine)
  assert.ok(mine.includes('2027年の数字目標'), mine)
  // heads は、ホームで目標の見出しを選ぶためのもの（0.2.0 から）。NoteDock は使わない。
  const { heads, ...data } = plugin.sheetList().find((sheet) => sheet.期間 === '2027').data
  assert.deepEqual(parseSheet(fs.readFileSync(at, 'utf8'), !NEWER), data)
})

test('予定がどの見出しにもない日は、タスクへのリンクの行がある見出しを選ぶ。プロジェクト、しまったタスク、状態のないノートへのリンクでは選ばない', async () => {
  if (!NEWER) return
  const extra = {
    '03_タスク/しまった.md': '---\n状態: これから\ntags: [task, archived]\n---\n',
    '03_タスク/終えてしまった.md': '---\nstatus: done\ntags: [task, archived]\n---\n',
    '03_タスク/ただのメモ.md': 'メモ\n',
  }
  const root = fs.realpathSync(makeTempDir('polaris-rules-'))
  writePolarisVault(root, { files: extra, settings: { [PLANNER]: { heading: 'メモ' } } })
  const project = scanVault(root).known.find((rel) => rel.startsWith('02_プロジェクト/'))
  assert.ok(project)
  const polaris = createPolaris(root, { notes: () => scanVault(root) })
  for (const [link, heading] of [['動画の構成を書く', '今日の予定'], ['終えてしまった', '今日の予定'], ['しまった', 'メモ'], ['ただのメモ', 'メモ'], ['ないノート', 'メモ'], [path.basename(project, '.md'), 'メモ']]) {
    const text = `## メモ\n\n- 覚え書き\n\n## 今日の予定\n\n- [[${link}]]\n`
    fs.writeFileSync(path.join(root, DAY), text)
    assert.deepEqual([headingOf(text, DAY, polaris.config().settings), (await readPolaris(root, TODAY)).heading], [heading, heading], link)
  }
})
