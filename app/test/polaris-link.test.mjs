// 「Polaris Planner と連動」の切り替えと、オンのあいだの日付のノートの場所と作り方。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { createPolaris } from '../server/polaris.mjs'
import { t } from '../src/i18n/index.mjs'
import { periodicNoteOf, periodicPlaceOf } from '../src/periodic.mjs'
import { dailyDateOf } from '../src/task-buckets.mjs'
import { periodicRootOf } from '../src/task-convert.mjs'
import { taskSourceOf } from '../src/task-line.mjs'
import { parseTimeline } from '../src/timeline.mjs'
import { NEWER, makeDailyOf, openPolaris } from './polaris-obsidian.mjs'
import { NOW, TODAY, polarisNotePath, polarisVaultFiles, readTree, writePolarisVault } from './polaris-vault.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

// own は NoteDock の settings.json の中身の文字。null ならファイルを置かない。ほかは polarisVaultFiles に渡す。
async function serve({ own = null, ...options } = {}) {
  const root = fs.realpathSync(makeTempDir('polaris-link-'))
  writePolarisVault(root, options)
  const stateDir = makeTempDir('polaris-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true })
  const file = path.join(vaultDir, 'settings.json')
  if (own !== null) fs.writeFileSync(file, own)
  const server = closeOnExit(await app.listen(0))
  const request = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  return {
    root,
    get: (url) => request('GET', url),
    post: (url, body) => request('POST', url, body),
    put: (body) => request('PUT', '/api/settings', body),
    saved: () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null),
  }
}
const text = (value) => `${JSON.stringify(value, null, 2)}\n`

test('連動をオンからオフに戻すと、settings.json が元の中身に戻る。なかった人は、なかった状態に戻る', async () => {
  const own = { periodic: { root: '90_日誌', templates: { daily: '08_テンプレート/デイリーノート.md' } }, tags: { colors: { 仕事: 'blue' } } }
  for (const before of [null, text(own), text({ polaris: { later: 1 }, unlisted: ['x'] })]) {
    const { put, saved } = await serve({ own: before })
    const on = await put({ polarisLink: true })
    assert.equal(on.status, 200)
    assert.deepEqual(JSON.parse(saved()), { ...JSON.parse(before ?? '{}'), polaris: { ...JSON.parse(before ?? '{}').polaris, link: true } })
    assert.deepEqual(on.body.settings, JSON.parse(saved()))
    assert.equal((await put({ polarisLink: false })).status, 200)
    assert.equal(saved(), before)
    // もう一度オフにしても、何も書かない。
    await put({ polarisLink: false })
    assert.equal(saved(), before)
  }
})

test('連動の値が true と false のほかなら 400 で、何も書かない。ほかの設定の変更は連動を消さない', async () => {
  const { put, saved } = await serve()
  for (const value of ['true', 1, null, {}]) {
    const { status, body } = await put({ polarisLink: value })
    assert.deepEqual([status, body.errors], [400, [t('server.polaris.linkInvalid', { value: String(value) })]])
    assert.equal(saved(), null)
  }
  await put({ polarisLink: true })
  await put({ periodicRoot: '90_日誌' })
  await put({ periodicRoot: null })
  assert.equal(saved(), text({ polaris: { link: true } }))
})

test('設定画面用の答え：オフは入っているかだけ。オンは日のノートのフォルダーと、作れない理由か、止まっている理由', async () => {
  const ask = async (options) => {
    const { get, put, root } = await serve(options)
    const before = readTree(root)
    const off = (await get(`/api/polaris?installed=1&today=${TODAY}`)).body
    await put({ polarisLink: true })
    const on = (await get(`/api/polaris?installed=1&today=${TODAY}`)).body
    assert.deepEqual(readTree(root), before)
    return [off, on]
  }
  assert.deepEqual(await ask({}), [{ installed: true }, { installed: true, on: true, folder: '01_計画/2027/04_日', problem: null }])
  const standard = { 'daily-notes.json': { folder: '日誌', format: 'YYYY-MM-DD' }, 'community-plugins.json': ['polaris-planner'] }
  const [, other] = await ask({ layout: { dailyFolder: '自分の日誌' }, settings: standard })
  assert.deepEqual([other.folder, other.problem.key, other.problem.params.theirs], ['自分の日誌/2027/04_日', 'polaris.place.standard', `日誌/${TODAY}.md`])
  // Polaris Planner の設定が初めの値のままの人は、Obsidian の設定の場所に作る。
  if (NEWER) assert.deepEqual(await ask({ settings: standard, files: { [polarisNotePath('daily')]: null } }), [{ installed: true }, { installed: true, on: true, folder: '日誌', problem: null }])
  // いちばん上に置く人と、NoteDock で計算できない書式の人。
  assert.equal((await ask({ layout: { dailyFolder: '/', daily: 'YYYY-MM-DD' } }))[1].folder, '')
  const [, odd] = await ask({ layout: { daily: 'MMMM/YYYY-MM-DD' } })
  assert.deepEqual([odd.folder, odd.problem.key], ['01_計画', 'polaris.place.format'])
  // オンのまま外した人。トグルを残すため、on は付く。
  assert.deepEqual(await ask({ polaris: false }), [{ installed: false }, { installed: false, on: true, stopped: { kind: 'gone', key: 'polaris.notice.gone', params: {} } }])
})

// ---- 日付のノートの場所と作り方 ----

// 名前も書式も全部違う設定。
const OTHER = { sheetFolder: 'plan/期', dailyFolder: '日誌', taskFolder: 'todo', projectFolder: 'work', templateFolder: 'tpl', heading: 'Today', daily: 'YYYY/M月/YYYY-MM-DD', weekly: 'GGGG-[W]WW', monthly: 'YYYY/YYYY-MM', quarterly: '[Q]/YYYY-[Q]Q', yearly: 'YYYY' }
const LINKED = text({ polaris: { link: true } })
const daily = (date, more) => ({ period: 'daily', date, now: `${date}T08:00`, ...more })
const datedNotes = (root, date) => Object.keys(readTree(root)).filter((rel) => rel.endsWith(`/${date}.md`) || rel === `${date}.md`)

test('今日のノートとカレンダー：Polaris Planner と同じ場所を開き、作り、印を付ける（配布の設定、全部違う設定。NoteDock の置き場は未設定）', async () => {
  for (const layout of [{}, OTHER]) {
    const { root, get, post } = await serve({ own: LINKED, layout })
    const at = (period, date) => polarisNotePath(period, date, layout)
    const month = (await get('/api/periodic?month=2027-01')).body
    assert.deepEqual([month.source, month.periodicRoot, month.days, month.weeks, month.month, month.quarter, month.year], ['polaris', layout.dailyFolder ?? '01_計画', [TODAY], ['2027-W02'], true, true, true])
    assert.deepEqual((await post('/api/periodic/open', daily(TODAY))).body, { path: at('daily', TODAY), created: false })
    assert.deepEqual((await post('/api/periodic/open', daily(TODAY, { dryRun: true }))).body, { path: at('daily', TODAY), exists: true, heading: layout.heading ?? '今日の予定' })
    assert.deepEqual((await post('/api/periodic/open', daily('2027-01-16', { dryRun: true }))).body, { path: null, exists: false, heading: layout.heading ?? '今日の予定' })
    assert.deepEqual(datedNotes(root, '2027-01-16'), [])
    assert.deepEqual(await post('/api/periodic/open', daily('2027-01-16')), { status: 201, body: { path: at('daily', '2027-01-16'), created: true } })
    assert.deepEqual((await get('/api/periodic?month=2027-01')).body.days, [TODAY, '2027-01-16'])
    // 週から年まで：あれば開く。ないときに作ることは polaris-add.test.mjs。
    for (const [period, name] of [['weekly', '2027-W02'], ['monthly', '2027-01'], ['quarterly', '2027-Q1'], ['yearly', '2027']]) {
      assert.deepEqual((await post('/api/periodic/open', { period, date: TODAY, now: NOW })).body, { path: at(period), created: false }, name)
    }
    const before = readTree(root)
    assert.equal((await post('/api/periodic/open', daily('2027-02-30'))).status, 400)
    assert.equal((await get('/api/periodic?month=x')).status, 400)
    assert.deepEqual(readTree(root), before)
  }
  // 計画のフォルダーの中なら、週のノートは決まった場所の外にあっても見つける。フォルダーの外のものは見ない。
  const moved = await serve({ own: LINKED, files: { [polarisNotePath('weekly')]: null, '01_計画/しまった/2027-W02.md': 'x', 'メモ/2027-W03.md': 'x' } })
  assert.equal((await moved.post('/api/periodic/open', { period: 'weekly', date: TODAY, now: NOW })).body.path, '01_計画/しまった/2027-W02.md')
  assert.deepEqual((await moved.get('/api/periodic?month=2027-01')).body.weeks, ['2027-W02'])
})

test('作る日のノートは、本物の Polaris Planner が作るものと1バイトも違わない', async () => {
  const words = '{{date}} {{ title }} {{date:YYYY年M月D日}} {{monday:YYYY-MM-DD}} {{thursday:YYYY-MM}} {{sunday:GGGG-[W]WW}} {{date:[Q]Q W}} {{monday}} {{tags}}\n'
  const cases = [
    {}, { layout: OTHER },
    { files: { '08_テンプレート/デイリーノート.md': `\ufeff---\r\n日付: {{date}}\r\n---\r\n${words.trimEnd()}\r\n時刻 {{time}}\r\n` } },
    // 相手の設定にテンプレートがあれば、それを使う。なければ dailyTemplate。
    { files: { '自分の.md': words }, settings: { 'plugins/periodic-notes/data.json': { daily: { enabled: true, folder: '01_計画', format: 'YYYY/[04_日]/YYYY-MM-DD', template: '自分の' } } } },
    { files: { '自分の.md': words.replace('\n', '\r\n') }, settings: { 'plugins/periodic-notes/data.json': { daily: { enabled: false } }, 'daily-notes.json': { template: '自分の.md' } } },
    { settings: { 'plugins/periodic-notes/data.json': { daily: { enabled: true, folder: '01_計画', format: 'YYYY/[04_日]/YYYY-MM-DD' } } } },
    { settings: { 'core-plugins.json': { 'daily-notes': false }, 'community-plugins.json': ['polaris-planner'] } },
  ]
  for (const [i, options] of cases.entries()) {
    const { root: mine, post } = await serve({ own: LINKED, ...options })
    const theirs = fs.realpathSync(makeTempDir('polaris-real-'))
    writePolarisVault(theirs, options)
    // 形は、動いているあいだ決め直さない。
    const real = openPolaris(theirs, TODAY)
    for (const date of ['2027-01-16', '2026-12-31', '2027-01-01', '2028-02-29']) {
      // {{time}} は今の時刻。分が変わる境目に当たったら、作った側の時刻に合わせられないので、前と後で同じ分になるまで待つ。
      while (new Date().getSeconds() > 57) await new Promise((resolve) => setTimeout(resolve, 200))
      const clock = new Date()
      const now = `${date}T${String(clock.getHours()).padStart(2, '0')}:${String(clock.getMinutes()).padStart(2, '0')}`
      const file = await makeDailyOf(real, date)
      const made = await post('/api/periodic/open', { ...daily(date), now })
      assert.deepEqual([made.status, made.body.path], [201, file.path], `${i} ${date}`)
    }
    assert.deepEqual(readTree(mine), readTree(theirs), String(i))
  }
})

test('同じ名前のノートがほかの場所にだけあれば、黙って作らず、場所を返す。anyway を付けたときだけ作る', async () => {
  const theirs = polarisNotePath('daily')
  const { root, post, get } = await serve({ own: LINKED, files: { [theirs]: null, '90_日誌/2027-01-15.md': 'x' } })
  const elsewhere = { path: '90_日誌/2027-01-15.md', place: theirs }
  assert.deepEqual((await get('/api/periodic?month=2027-01')).body.days, [])
  assert.deepEqual((await post('/api/periodic/open', daily(TODAY, { dryRun: true }))).body, { path: null, elsewhere, exists: false, heading: '今日の予定' })
  assert.deepEqual(await post('/api/periodic/open', daily(TODAY)), { status: 409, body: { error: 'polaris', path: null, elsewhere } })
  assert.deepEqual(datedNotes(root, TODAY), ['90_日誌/2027-01-15.md'])
  assert.equal((await post('/api/periodic/open', daily(TODAY, { anyway: true }))).status, 201)
  assert.deepEqual(datedNotes(root, TODAY).sort(), [theirs, '90_日誌/2027-01-15.md'].sort())
  // 一覧を読んだすぐあとに、ほかのアプリが作ったノートも見つける。
  await get('/api/notes')
  fs.writeFileSync(path.join(root, '90_日誌/2027-01-20.md'), 'x')
  assert.equal((await post('/api/periodic/open', daily('2027-01-20'))).body.elsewhere?.path, '90_日誌/2027-01-20.md')
  // 作れないときは place が null（画面は「開く」だけを出す）。
  const odd = await serve({ own: LINKED, layout: { daily: 'MMMM/YYYY-MM-DD' }, files: { '90_日誌/2027-01-20.md': 'x' } })
  assert.deepEqual((await odd.post('/api/periodic/open', daily('2027-01-20'))).body.elsewhere, { path: '90_日誌/2027-01-20.md', place: null })
})

test('作らない：場所が食い違う、許していない書式、テンプレートがない、見るだけ、設定のファイルが読めない。開くだけならできる', async () => {
  const next = '2027-01-16'
  const MINE = { dailyFolder: '自分の日誌' } // Polaris Planner の設定で、場所を自分で決めた人
  const periodic = (value) => ({ settings: { 'plugins/periodic-notes/data.json': { daily: { enabled: true, folder: '01_計画', format: 'YYYY/[04_日]/YYYY-MM-DD', ...value } } } })
  const cases = [
    [{ ...periodic({ folder: '日誌', format: 'YYYY-MM-DD' }), layout: MINE }, ['polaris.place.periodic']],
    [{ settings: { 'community-plugins.json': ['polaris-planner'], 'daily-notes.json': null }, layout: MINE }, ['polaris.place.standard']],
    // 0.1.2 からは、その場所のノートも今日のノートになるので、場所が分からなければ見るだけにする。
    [periodic({ format: 'YYYY/MMMM/YYYY-MM-DD' }), NEWER ? ['polaris.make.obsidian', 'polaris.readonly.format'] : ['polaris.place.format']],
    [periodic({ template: 'ない' }), ['polaris.make.template']],
    [{ files: { '08_テンプレート/デイリーノート.md': '{{date:dddd}}' } }, ['polaris.place.format']],
    [{ settings: { 'plugins/polaris-planner/main.js': 'x' } }, ['polaris.make.obsidian', 'polaris.readonly.version']],
    [{ settings: { 'plugins/tasknotes/data.json': { fieldMapping: {} } } }, ['polaris.make.obsidian', 'polaris.readonly.tasknotes']],
  ]
  for (const [options, keys] of cases) {
    const { root, post } = await serve({ own: LINKED, ...options })
    const before = readTree(root)
    for (const more of [{}, { anyway: true }]) {
      const { status, body } = await post('/api/periodic/open', daily(next, more))
      assert.deepEqual([status, body.error, body.refuse.map(({ key }) => key)], [409, 'polaris', keys])
      for (const { key, params } of body.refuse) assert.ok(!/^polaris\.|\{/.test(t(key, params)), t(key, params))
    }
    assert.deepEqual((await post('/api/periodic/open', daily(next, { dryRun: true }))).body.refuse.map(({ key }) => key), keys)
    assert.equal((await post('/api/periodic/open', daily(TODAY))).body.path, polarisNotePath('daily', TODAY, options.layout))
    assert.deepEqual(readTree(root), before)
  }
  // 設定が読めないときは NoteDock の置き場に戻るが、そこに2枚目は作らない。前からあるノートは開く。外した人は、オフと同じに作る。
  const own = text({ periodic: { root: '90_日誌' }, polaris: { link: true } })
  const ours = (date) => `90_日誌/2027/Daily/01/${date}.md`
  const broken = await serve({ own, files: { [ours(TODAY)]: 'x' }, settings: { 'plugins/polaris-planner/data.json': '{' } })
  assert.deepEqual((await broken.get('/api/periodic?month=2027-01')).body.periodicRoot, '90_日誌')
  assert.equal((await broken.post('/api/periodic/open', daily(TODAY))).body.path, ours(TODAY))
  const { status, body } = await broken.post('/api/periodic/open', daily(next))
  assert.deepEqual([status, body.refuse.map(({ key }) => key), datedNotes(broken.root, next)], [409, ['polaris.notice.unreadable'], []])
  const gone = await serve({ own, polaris: false })
  assert.equal((await gone.post('/api/periodic/open', daily(next))).body.path, ours(next))
})

test('切り替え：置き場が未設定の人、場所が違う人、同じ人。オンとオフを行き来しても、同じ日のノートが2枚にならない', async () => {
  const theirs = polarisNotePath('daily')
  const none = { files: { [theirs]: null } }
  const left = async (server, to) => (await server.get(`/api/polaris?switch=${to}&today=${TODAY}`)).body.left
  const open = (server) => server.post('/api/periodic/open', daily(TODAY))

  // 未設定：オフでは「今日のノート」がない。オンで作り、オフに戻すと元の答えに戻る。
  const unset = await serve(none)
  assert.deepEqual((await unset.get('/api/periodic?month=2027-01')).body, { disabled: true })
  await unset.put({ polarisLink: true })
  assert.equal((await open(unset)).body.path, theirs)
  assert.equal(await left(unset, 'off'), null)
  await unset.put({ polarisLink: false })
  assert.deepEqual((await unset.get('/api/periodic?month=2027-01')).body, { disabled: true })
  assert.deepEqual(await open(unset), { status: 409, body: { error: 'no-periodic-root' } })
  await unset.put({ polarisLink: true })
  assert.equal((await open(unset)).body.created, false)
  assert.deepEqual(datedNotes(unset.root, TODAY), [theirs])

  // 場所が違う：オフで作ったあとオンにすると、黙って作らない。知らせのとおりに移せば、行き来しても1枚のまま。
  const own = text({ periodic: { root: '90_日誌' } })
  const differ = await serve({ own, ...none })
  const ours = `90_日誌/2027/Daily/01/${TODAY}.md`
  assert.equal((await open(differ)).body.path, ours)
  await differ.put({ polarisLink: true })
  assert.deepEqual(await left(differ, 'on'), { path: ours, to: theirs })
  assert.deepEqual((await open(differ)).body.elsewhere, { path: ours, place: theirs })
  assert.deepEqual(datedNotes(differ.root, TODAY), [ours])
  fs.mkdirSync(path.join(differ.root, path.dirname(theirs)), { recursive: true })
  fs.renameSync(path.join(differ.root, ours), path.join(differ.root, theirs))
  assert.equal((await open(differ)).body.path, theirs)
  assert.deepEqual(await left(differ, 'off'), { path: theirs, to: ours })
  await differ.put({ polarisLink: false })
  fs.renameSync(path.join(differ.root, theirs), path.join(differ.root, ours))
  assert.equal((await open(differ)).body.created, false)
  assert.deepEqual(datedNotes(differ.root, TODAY), [ours])
  assert.equal(differ.saved(), own)

  // 同じ場所：どちらで作っても、もう一方がそのまま開く。
  const same = { dailyFolder: '90_日誌', daily: 'YYYY/[Daily]/MM/YYYY-MM-DD' }
  const equal = await serve({ own, layout: same, files: { [polarisNotePath('daily', TODAY, same)]: null } })
  for (const [on, created] of [[true, true], [false, false], [true, false], [false, false]]) {
    await equal.put({ polarisLink: on })
    assert.equal(await left(equal, on ? 'on' : 'off') ?? null, null)
    const { body } = await open(equal)
    assert.deepEqual([body.path, body.created], [ours, created])
  }
  assert.deepEqual(datedNotes(equal.root, TODAY), [ours])
})

test('濁点の持ち方が違う名前（NFD）の日のノートも、同じノートとして開く', async () => {
  const folder = '01_計画/デイリー'
  const layout = { dailyFolder: folder, daily: 'YYYY-MM-DD' }
  const { root, post } = await serve({ own: LINKED, layout, files: { [`${folder}/${TODAY}.md`]: null, [`${folder.normalize('NFD')}/${TODAY}.md`]: 'x' } })
  const { body } = await post('/api/periodic/open', daily(TODAY))
  assert.deepEqual([body.path.normalize('NFC'), body.created, datedNotes(root, TODAY).length], [`${folder}/${TODAY}.md`, false, 1])
})

test('一覧が途中までの Vault では作らない（同じ名前のノートがないと言えないため）', () => {
  const root = fs.realpathSync(makeTempDir('polaris-link-'))
  const known = Object.keys(writePolarisVault(root, {})).filter((rel) => rel.endsWith('.md'))
  const { open } = createPolaris(root, { notes: () => ({ known, truncated: true }) }).linked()
  assert.deepEqual(open(daily('2027-01-16')).refuse.map(({ key }) => key), ['polaris.make.obsidian', 'polaris.readonly.truncated'])
})

test('画面の見分け方：連動しているときの日のノートと期間のノート（periodicNoteOf、dailyDateOf、タスクの元のノート）', async () => {
  for (const layout of [{}, OTHER, { dailyFolder: '/', sheetFolder: '/', daily: 'YYYY-MM-DD' }, { dailyFolder: 'デイリー' }]) {
    const { get } = await serve({ own: LINKED, layout })
    const answer = (await get('/api/periodic?month=2027-01')).body
    const place = periodicPlaceOf(answer)
    assert.deepEqual(periodicRootOf({ pane: 'left', left: answer }), { known: true, root: place })
    assert.deepEqual(periodicRootOf({ pane: 'right', right: place }), { known: true, root: place })
    const at = (period, date = TODAY) => polarisNotePath(period, date, layout).replace(/^\/+/, '')
    assert.equal(dailyDateOf(at('daily'), place), TODAY)
    assert.equal(dailyDateOf(at('daily').normalize('NFD'), place), TODAY)
    assert.equal(dailyDateOf(`x/${TODAY}.md`, place), null)
    assert.equal(dailyDateOf(at('weekly'), place), null)
    const kinds = { weekly: '2027-W02', monthly: '2027-01', quarterly: '2027-Q1', yearly: '2027' }
    for (const [period, name] of Object.entries(kinds)) assert.deepEqual([periodicNoteOf(place, at(period)).period, periodicNoteOf(place, at(period)).name], [period, name])
    assert.equal(taskSourceOf({ path: at('weekly'), text: '', periodicRoot: place }).period, 'weekly')
    if (layout.sheetFolder !== '/') assert.equal(periodicNoteOf(place, 'メモ/2027-W02.md'), null)
    assert.equal(periodicNoteOf(place, 'メモ/ふつう.md'), null)
  }
  // NoteDock で計算できない書式なら、日のノートのフォルダーの中の日付の名前。
  const odd = periodicPlaceOf((await (await serve({ own: LINKED, layout: { daily: 'MMMM/YYYY-MM-DD' } })).get('/api/periodic?month=2027-01')).body)
  assert.deepEqual([odd.dailyFormat, dailyDateOf(`01_計画/1月/${TODAY}.md`, odd), dailyDateOf(`x/${TODAY}.md`, odd)], [null, TODAY, null])
  assert.equal(periodicPlaceOf({ disabled: true }), null)
})

test('時間割は、渡した見出しの下だけを読む。渡さなければ Today', () => {
  const note = '## Today\n- 9:00 - 10:00 ひとつ\n## 今日の予定\n- 11:00 - 12:00 ふたつ\n'
  assert.deepEqual(parseTimeline(note).entries.map((entry) => entry.title), ['ひとつ'])
  assert.deepEqual(parseTimeline(note, '今日の予定').entries.map((entry) => entry.title), ['ふたつ'])
  assert.deepEqual(parseTimeline(polarisVaultFiles()[polarisNotePath('daily')], '今日の予定').entries.length, 3)
})
