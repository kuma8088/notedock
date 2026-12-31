// 見直しで見つかった、書く場所と書いてよいときの間違い。もうあるノートの2枚目、初めての人のノート、設定が消えたとき、待っているあいだに設定を変えたとき。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { scanVault } from '../server/paths.mjs'
import { createPolaris } from '../server/polaris.mjs'
import { t } from '../src/i18n/index.mjs'
import { propsOf } from '../src/polaris/read.mjs'
import { FORMS, openPolaris, settleIn } from './polaris-obsidian.mjs'
import { NOW, TODAY, polarisNotePath, readTree, writePolarisVault } from './polaris-vault.mjs'
import { AT_ONCE } from './settle-timing.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

const PLANNER = 'plugins/polaris-planner/data.json'
const PERIODIC = 'plugins/periodic-notes/data.json'
const PLUGINS = ['tasknotes', 'polaris-planner', 'periodic-notes']
const PLANNED = { 年: 'planner', 四半期: 'planner', 月: 'planner', 週: 'planner', 日: 'planner' }
const DAY = polarisNotePath('daily')
const TASK = '03_タスク/動画の構成を書く.md'
const NEW = 'サムネの案を3つ出す'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const data = (planner) => ({ settings: { [PLANNER]: planner } })

function vault(options) {
  const root = fs.realpathSync(makeTempDir('polaris-review-'))
  writePolarisVault(root, options)
  return root
}
async function serve(options, polarisOptions = {}) {
  const root = vault(options)
  const stateDir = makeTempDir('polaris-review-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true, settleTiming: AT_ONCE, polarisOptions })
  const link = (on) => fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: on } }))
  link(true)
  const server = closeOnExit(await app.listen(0))
  const request = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  return {
    root,
    link,
    at: (rel) => path.join(root, rel),
    read: (rel) => fs.readFileSync(path.join(root, rel), 'utf8'),
    set: (planner) => fs.writeFileSync(path.join(root, '.obsidian', PLANNER), JSON.stringify(planner)),
    view: async () => (await request('GET', `/api/polaris?date=${TODAY}&today=${TODAY}`)).body,
    make: (name) => request('POST', '/api/polaris/note', { name, today: TODAY, now: NOW }),
    makeLink: (link, more = {}) => request('POST', '/api/polaris/note', { link, today: TODAY, now: NOW, ...more }),
    open: (period, date) => request('POST', '/api/periodic/open', { period, date, now: `${date}T08:00` }),
    add: (more) => request('POST', '/api/polaris/task', { title: NEW, project: '', date: TODAY, today: TODAY, now: NOW, ...more }),
    done: (id, done = true) => request('POST', '/api/polaris/done', { id, done, date: TODAY }),
  }
}
const bare = (tree) => Object.keys(tree).filter((rel) => !rel.startsWith('.obsidian')).sort()
const refusedFor = (answer) => {
  const { key, params } = answer.body.refuse[0]
  assert.doesNotMatch(t(key, params), /^polaris\.|\{/)
  return key
}
// 週を自分の形で書いている人。置き場の設定は「週記」で、計画のフォルダーにも週のノートがある。
const WEEKLY = { 'community-plugins.json': PLUGINS, [PERIODIC]: JSON.stringify({ weekly: { enabled: true, folder: '週記', format: 'GGGG-[W]WW', template: '型/週' } }) }
const OWN_WEEK = '# 自分の週\n'
const people = {
  上げただけの人: {},
  選び直した人: { setup: 'chosen', forms: { ...PLANNED, 週: 'own' } },
}
const weekPerson = (planner, files = {}) => ({ files: { '型/週.md': OWN_WEEK, '週記/2027-W04.md': OWN_WEEK, ...files }, settings: { ...WEEKLY, [PLANNER]: planner } })
const weekOf = async (app) => (await app.view()).groups.flatMap(({ steps }) => steps).find(({ period }) => period === 'week')

test('自分の形の期間で、計画のフォルダーに同じ期間のノートがもうあれば、2枚目を作らずにそれを開く。読むのも同じノート', async () => {
  const have = polarisNotePath('weekly')
  for (const [who, planner] of Object.entries(people)) {
    const app = await serve(weekPerson(planner))
    assert.equal(createPolaris(app.root, { notes: () => scanVault(app.root) }).config(TODAY).forms.週, 'own', who)
    const before = readTree(app.root)
    assert.equal((await weekOf(app)).path, have, who)
    assert.deepEqual((await app.make('2027-W02')).body, { path: have, created: false }, who)
    assert.equal((await app.open('weekly', TODAY)).body.path, have, who)
    assert.deepEqual(readTree(app.root), before, who)
    // どちらにもない週は、自分の場所と型で作る。
    assert.deepEqual((await app.make('2027-W03')).body, { path: '週記/2027-W03.md', created: true }, who)
    assert.equal(app.read('週記/2027-W03.md'), OWN_WEEK)
  }
})

test('自分の場所と計画のフォルダーの両方に同じ期間のノートがある人：0.1.x では計画のフォルダー、0.2.0 では自分の場所のノートを、読み、開く。本物と同じ', async () => {
  const have = polarisNotePath('weekly')
  const mine = '週記/2027-W02.md'
  for (const [who, planner] of Object.entries(people)) {
    const options = weekPerson(planner, { [mine]: '## ターゲット\n\n- 例：自分の場所の目標\n' })
    const app = await serve(options)
    const want = FORMS ? mine : have
    assert.equal((await weekOf(app))?.path ?? mine, want, who)
    const { places } = createPolaris(app.root, { notes: () => scanVault(app.root) }).config(TODAY)
    assert.deepEqual([mine, have].filter((rel) => places.sheetAs(rel)), [want], `${who}：読むのは1枚だけ`)
    assert.deepEqual((await app.make('2027-W02')).body, { path: want, created: false }, who)
    assert.equal((await app.open('weekly', TODAY)).body.path, want, who)
    const real = openPolaris(vault(options), TODAY)
    if (FORMS) await settleIn(real)
    await real.loadSheets()
    assert.deepEqual(real.sheetList().filter((x) => (x.期間 ?? x.file.basename) === '2027-W02').map((x) => x.file.path), [want], who)
  }
})

test('初めて入れて、まだ形を選んでいない人：Polaris Planner の形のノートは作らず、ホームで選ぶように知らせる。自分の形の期間は作る。作ったあとも、初めての人のまま', { skip: !FORMS }, async () => {
  const none = Object.fromEntries([...['yearly', 'quarterly', 'monthly', 'weekly', 'daily'].map((period) => polarisNotePath(period)), 'ホーム.md', ...['デイリーノート', '年間', '四半期', '月間', '週間'].map((name) => `08_テンプレート/${name}.md`)].map((rel) => [rel, null]))
  for (const planner of [null, '{}', { setup: 'new' }]) {
    const app = await serve({ files: { ...none, '型/週.md': OWN_WEEK, '週記/2027-W01.md': OWN_WEEK }, settings: { ...WEEKLY, [PLANNER]: planner } })
    const before = readTree(app.root)
    for (const answer of [await app.open('daily', TODAY), await app.make('2027-01-16'), await app.make('2027'), await app.open('monthly', TODAY)]) {
      assert.deepEqual([answer.status, refusedFor(answer)], [409, 'polaris.place.undecided'], JSON.stringify(planner))
    }
    assert.deepEqual(readTree(app.root), before)
    const { settings } = createPolaris(app.root, { notes: () => scanVault(app.root) }).config(TODAY)
    assert.deepEqual([settings.setup, settings.autoMake, settings.autoCopy], ['new', false, false])
    assert.deepEqual((await app.make('2027-W02')).body, { path: '週記/2027-W02.md', created: true })
    assert.equal(refusedFor(await app.open('daily', TODAY)), 'polaris.place.undecided', 'NoteDock が作ったノートで、前からの人に変わらない')
  }
})

test('実践設定シートの初めの値：日の型か、この7日の日のノートに見出しがある人だけオン。本物と同じ', { skip: !FORMS }, async () => {
  const heads = '## 障害コントラスト\n\n- 例\n'
  const wide = Object.fromEntries(['08_テンプレート/デイリーノート.md', DAY].map((rel) => [rel, '## 朝\n']))
  const cases = [[{ files: wide }, false], [{ files: { ...wide, [polarisNotePath('daily', '2027-01-09')]: heads } }, true], [{ files: { ...wide, [polarisNotePath('daily', '2027-01-08')]: heads } }, false], [{ files: { ...wide, '08_テンプレート/デイリーノート.md': heads } }, true]]
  for (const [i, [options, want]] of cases.entries()) {
    const all = { ...options, settings: { [PLANNER]: { count: 3 } } }
    const root = vault(all)
    assert.equal(createPolaris(root, { notes: () => scanVault(root) }).config(TODAY).settings.practiceSheet, want, String(i))
    const real = await settleIn(openPolaris(vault(all), TODAY))
    assert.equal(await real.practiceUsed(), want, `本物 ${i}`)
  }
})

test('動いているあいだに Polaris Planner の設定のファイルが消えるか空になったら、最後に読めた設定のまま。自動では書かない', async () => {
  const off = { setup: 'chosen', forms: { ...PLANNED, 日: 'off' }, count: 2 }
  const starts = FORMS ? [off, { ...off, forms: PLANNED }] : [{ count: 2 }]
  for (const start of starts) for (const [how, lose] of Object.entries({ 消えた: (file) => fs.rmSync(file), 空: (file) => fs.writeFileSync(file, '{}'), null: (file) => fs.writeFileSync(file, 'null') })) {
    const root = vault(data(start))
    const polaris = createPolaris(root, { notes: () => scanVault(root), backups: { firstOfDay() {}, save() {}, snapshot() {} } })
    const file = path.join(root, '.obsidian', PLANNER)
    assert.equal(polaris.config(TODAY).settings.count, 2)
    lose(file)
    const conf = polaris.config(TODAY)
    assert.equal(conf.settings.count, 2, how)
    if (FORMS) assert.equal(conf.places.formOf('日'), start.forms.日, how)
    // 日のノートの行を変えても、仕事のノートには書かない。読めるようになったら、また書く。
    const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
    for (const rel of [TASK, DAY]) fs.utimesSync(path.join(root, rel), 1_700_000_000, 1_700_000_000)
    const before = read(DAY)
    const after = before.replace(/- \[ \](.*動画の構成)/g, '- [x]$1')
    fs.writeFileSync(path.join(root, DAY), after)
    polaris.settle(DAY, before, after, TODAY)
    await sleep(700)
    assert.equal(propsOf(read(TASK)).状態, 'これから', how)
    fs.writeFileSync(file, JSON.stringify({ count: 5, ...(FORMS && { setup: 'chosen', forms: PLANNED }) }))
    assert.equal(polaris.config(TODAY).settings.count, 5, how)
    polaris.settle(DAY, before, after, TODAY)
    for (let i = 0; i < 50 && propsOf(read(TASK)).状態 !== '完了'; i++) await sleep(100)
    assert.equal(propsOf(read(TASK)).状態, '完了', how)
  }
})

test('Polaris Planner が 0.1.x なら、設定に残った 0.2.0 の値を使わない', { skip: FORMS }, async () => {
  const root = vault(data({ setup: 'new', forms: { ...PLANNED, 日: 'off', 週: 'own' }, frame: true, goalHeadings: { 週: '今週' }, asBefore: ['週'], practiceSheet: false, count: 3 }))
  const plain = vault(data({ count: 3 }))
  const [left, want] = [root, plain].map((at) => createPolaris(at, { notes: () => scanVault(at) }).config(TODAY))
  assert.deepEqual(left.forms, want.forms)
  assert.deepEqual(JSON.parse(JSON.stringify(left.settings)), JSON.parse(JSON.stringify(want.settings)))
  assert.equal(left.settings.count, 3)
})

// 待っているあいだに変えるもの。
const CHANGES = FORMS ? {
  日を使わない: [{ setup: 'chosen', forms: { ...PLANNED, 日: 'off' } }],
  日を自分の形に: [{ setup: 'chosen', forms: { ...PLANNED, 日: 'own' } }],
  日の場所を変える: [{ setup: 'chosen', forms: PLANNED, dailyFolder: '日記' }],
} : { 日の場所を変える: [{ dailyFolder: '日記' }] }
const START = FORMS ? { setup: 'chosen', forms: PLANNED } : {}

test('書き込みを待っているあいだに設定を変えたら：仕事の完了は、書かずに理由を返す', async () => {
  for (const [how, [next]] of Object.entries(CHANGES)) {
    const root = vault(data(START))
    const polaris = createPolaris(root, { notes: () => scanVault(root), backups: { firstOfDay() {}, save() {}, snapshot() {} } })
    // 今書かれたばかりのノートなので、書き始めるまで待つ。
    for (const rel of [TASK, DAY]) fs.utimesSync(path.join(root, rel), new Date(), new Date())
    const before = readTree(root)
    const press = polaris.finish({ id: TASK, done: true, date: TODAY })
    await sleep(150)
    fs.writeFileSync(path.join(root, '.obsidian', PLANNER), JSON.stringify(next))
    const { refuse } = await press
    assert.equal(refuse?.key, 'polaris.done.changed', how)
    assert.doesNotMatch(t(refuse.key, refuse.params), /^polaris\.|\{/)
    const after = readTree(root)
    assert.deepEqual([after[TASK], after[DAY]], [before[TASK], before[DAY]], how)
  }
})

test('書き込みを待っているあいだに設定を変えたら：足した仕事の行は、日のノートに書かずに理由を返す', async () => {
  for (const [how, next] of [...Object.entries(CHANGES).map(([name, [planner]]) => [name, (root) => fs.writeFileSync(path.join(root, '.obsidian', PLANNER), JSON.stringify(planner))]), ['連動をオフ', null]]) {
    const root = vault(data(START))
    let on = true
    const polaris = createPolaris(root, { notes: () => scanVault(root), isOn: () => on, backups: { firstOfDay() {}, save() {}, snapshot() {} } })
    fs.utimesSync(path.join(root, DAY), new Date(), new Date())
    const before = fs.readFileSync(path.join(root, DAY), 'utf8')
    const press = polaris.add({ title: NEW, project: '', date: TODAY, today: TODAY, now: NOW })
    for (let i = 0; i < 100 && !fs.existsSync(path.join(root, `03_タスク/${NEW}.md`)); i++) await sleep(5)
    if (next) next(root)
    else on = false
    const answer = await press
    assert.deepEqual([answer.path, answer.refuse?.[0].key], [`03_タスク/${NEW}.md`, 'polaris.add.changed'], how)
    assert.doesNotMatch(t(answer.refuse[0].key, answer.refuse[0].params), /^polaris\.|\{/)
    assert.equal(fs.readFileSync(path.join(root, DAY), 'utf8'), before, how)
  }
})

test('ノートを読んでいるあいだに設定を変えたら：仕事を足す、完了にする、期間のノートを作る、のどれも落ちず、変わったあとの設定に合わない所には書かない', async () => {
  // 読むのを1枚ずつに区切り、間で設定を変える。
  const during = async (planner, job, options = data(START)) => {
    const root = vault(options)
    let first = true
    const polaris = createPolaris(root, {
      notes: () => scanVault(root), backups: { firstOfDay() {}, save() {}, snapshot() {} }, batch: 1, statBatch: 1, sliceMs: 0,
      pause: async () => {
        if (first) fs.writeFileSync(path.join(root, '.obsidian', PLANNER), JSON.stringify(planner))
        first = false
      },
    })
    const before = readTree(root)
    const answer = await job(polaris)
    assert.equal(first, false)
    const after = readTree(root)
    return { answer, wrote: bare(after).filter((rel) => after[rel] !== before[rel]) }
  }
  const add = (polaris) => polaris.add({ title: NEW, project: '', date: TODAY, today: TODAY, now: NOW })
  for (const [how, [planner]] of Object.entries(CHANGES)) {
    const { wrote } = await during(planner, add)
    if (how !== '日を自分の形に') assert.equal(wrote.includes(DAY), false, `${how} ${wrote}`) // 同じ場所のままなら、読み直した設定で書く
    if (how === '日を自分の形に') continue
    const plain = await during(planner, (polaris) => polaris.finish({ id: '文字：知人にお礼の連絡をする', done: true, date: TODAY }))
    assert.deepEqual([plain.wrote, Boolean(plain.answer.refuse)], [[], true], how)
  }
  const moved = FORMS ? { setup: 'chosen', forms: { ...PLANNED, 週: 'off' } } : { sheetFolder: '計画' }
  const { answer, wrote } = await during(moved, (polaris) => polaris.make({ name: '2027-W03', now: NOW }))
  assert.deepEqual([answer.path, wrote], [null, []])
  assert.equal(answer.refuse[0].key, FORMS ? 'polaris.place.off' : 'polaris.place.period')
})

test('本文の期間リンクから作る：カレンダーから作るのと同じ場所、型、断る理由。期間でない名前なら null', async () => {
  const app = await serve(weekPerson(FORMS ? people.選び直した人 : {}))
  const want = await serve(weekPerson(FORMS ? people.選び直した人 : {}))
  for (const name of ['2027-W03', '2027-02', '2027-Q2']) {
    const made = await want.make(name)
    // 先に、あるかと、作れるかだけを聞く。書かない。
    const before = readTree(app.root)
    const seen = await app.makeLink(name, { dryRun: true })
    assert.deepEqual([seen.status, seen.body.name, seen.body.path], [200, name, null])
    assert.deepEqual(readTree(app.root), before)
    assert.deepEqual((await app.makeLink(name)).body, { ...made.body, name })
    assert.equal(app.read(made.body.path), want.read(made.body.path))
  }
  for (const link of ['買い物', '2027年の計画', '']) assert.deepEqual((await app.makeLink(link)).body, { name: null }, link)
  if (!FORMS) return
  // その人の書式の名前と、使わない期間。
  const settings = { 'community-plugins.json': PLUGINS, [PERIODIC]: JSON.stringify({ monthly: { enabled: true, folder: '月記', format: 'YYYY年M月' } }), [PLANNER]: { setup: 'chosen', forms: { ...PLANNED, 月: 'own', 週: 'off' } } }
  const mine = await serve({ settings })
  assert.deepEqual((await mine.makeLink('2027年3月')).body, { path: '月記/2027年3月.md', created: true, name: '2027-03' })
  assert.deepEqual((await mine.makeLink('月記/2027年4月')).body, { path: '月記/2027年4月.md', created: true, name: '2027-04' })
  assert.equal(refusedFor(await mine.makeLink('2027-W05')), 'polaris.place.off')
  const real = await settleIn(openPolaris(mine.root, TODAY))
  for (const link of ['2027年3月', '月記/2027年4月', '2027-W05', '2027-02', '買い物', '2027年の計画', '2027-01-20']) {
    const conf = createPolaris(mine.root, { notes: () => scanVault(mine.root) }).config(TODAY)
    assert.equal(conf.places.periodOf(link), real.periodOf(link), link)
  }
})
