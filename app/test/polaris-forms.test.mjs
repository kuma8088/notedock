// 期間ごとのノートの形（自分の形、Polaris Planner の形、使わない）。場所、読むノート、作るノート、目標の枠を、本物の Polaris Planner と比べる。
// 前の版（0.1.2 まで）には形がないので、本物と比べる所は 0.2.0 のときだけ流し、NoteDock の答えはどの版でも同じ決まりになることを見る。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { scanVault } from '../server/paths.mjs'
import { createPolaris } from '../server/polaris.mjs'
import { t } from '../src/i18n/index.mjs'
import { formatDate, periodicNoteOf, periodicPlaceOf } from '../src/periodic.mjs'
import { core } from '../src/polaris/core.generated.mjs'
import { addTo, placesOf } from '../src/polaris/place.mjs'
import { offersBlock } from '../src/polaris/widget.mjs'
import { propsOf } from '../src/polaris/read.mjs'
import { FORMS, NEWER, makeDailyOf, moment, openPolaris, readPolaris, settleIn } from './polaris-obsidian.mjs'
import { NOW, TODAY, polarisNotePath, readTree, writePolarisVault } from './polaris-vault.mjs'
import { AT_ONCE } from './settle-timing.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

const PLANNER = 'plugins/polaris-planner/data.json'
const PERIODIC = 'plugins/periodic-notes/data.json'
const NEW = 'サムネの案を3つ出す'
const PLUGINS = ['tasknotes', 'polaris-planner']
// 上げたときに、前の版のまま作る期間（asBefore）に入るもの。
const KINDS_BEFORE = ['年', '四半期', '月', '週', '日']

// 配布の Vault の計画と型を外し、前からノートを書いてきた人の Vault にする。files と settings は足す分。
const planned = ['yearly', 'quarterly', 'monthly', 'weekly', 'daily'].map((period) => polarisNotePath(period))
const bare = { ...Object.fromEntries(planned.map((rel) => [rel, null])), ...Object.fromEntries(['デイリーノート', '年間', '四半期', '月間', '週間'].map((name) => [`08_テンプレート/${name}.md`, null])) }
const person = ({ files = {}, planner = {}, daily = {}, periodic = null } = {}) => ({
  files: { ...bare, ...files },
  settings: {
    'community-plugins.json': periodic ? [...PLUGINS, 'periodic-notes'] : PLUGINS,
    'daily-notes.json': JSON.stringify(daily),
    ...(periodic && { [PERIODIC]: JSON.stringify(periodic) }),
    [PLANNER]: planner,
  },
})

function vault(options) {
  const root = fs.realpathSync(makeTempDir('polaris-forms-'))
  writePolarisVault(root, options)
  return root
}

async function serve(options) {
  const root = vault(options)
  const stateDir = makeTempDir('polaris-forms-state-')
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
    view: async (date = TODAY) => (await request('GET', `/api/polaris?date=${date}&today=${TODAY}`)).body,
    month: async () => (await request('GET', '/api/periodic?month=2027-01')).body,
    make: (name) => request('POST', '/api/polaris/note', { name, today: TODAY, now: NOW }),
    open: (period, date) => request('POST', '/api/periodic/open', { period, date, now: `${date}T08:00` }),
    add: (more) => request('POST', '/api/polaris/task', { title: NEW, project: '', date: TODAY, today: TODAY, now: NOW, ...more }),
  }
}
const added = (before, after) => Object.keys(after).filter((rel) => before[rel] !== after[rel]).sort()

const OWN_DAY = '---\ndate: "[[{{date:YYYY-MM-DD}}]]"\ntags:\n---\n## ☀️Morning\n- \n\n#### Today\n- [ ] \n'
const OWN_MONTH = '- #### ターゲット\n\t- \n\n- #### リバースプランニング\n\tQ. 来月までに何をする？\n\n#### References\n- [[ホーム]]\n'
// 前からの形の月のノート。目標が1つある。
const MONTH = OWN_MONTH.replace('ターゲット\n\t- ', 'ターゲット\n\t- 例：動画を4本公開する')
const ownDays = Object.fromEntries(['2027-01-13', '2027-01-14'].map((date) => [`日記/${date}.md`, OWN_DAY.replaceAll('{{date:YYYY-MM-DD}}', date)]))
const JOURNAL = { folder: '日記', format: 'YYYY-MM-DD', template: '型/日記' }
const MONTHLY = { monthly: { enabled: true, folder: '月記', format: 'YYYY年M月', template: '型/月記' } }

// 4つの人。日のノートの場所と文は、決めた決まりどおりか。
const PEOPLE = {
  自分の型: [person({ daily: JOURNAL, files: { ...ownDays, '型/日記.md': OWN_DAY } }), '日記/2027-01-16.md', OWN_DAY.replace('{{date:YYYY-MM-DD}}', '2027-01-16')],
  白紙: [person({ daily: { folder: '日記', format: 'YYYY-MM-DD' }, files: { '日記/2027-01-14.md': 'きょうは晴れ。\n' } }), '日記/2027-01-16.md', ''],
  'Periodic Notes の別の場所。日の型は空で、標準のデイリーノートに型がある': [person({ daily: { template: '型/日記.md' }, periodic: { daily: { enabled: true, folder: '日々', format: 'YYYY/MM/YYYY-MM-DD', template: '' } }, files: { '型/日記.md': OWN_DAY, '日々/2027/01/2027-01-14.md': 'x' } }), '日々/2027/01/2027-01-16.md', OWN_DAY.replace('{{date:YYYY-MM-DD}}', '2027-01-16')],
  '年月日の書式': [person({ daily: { folder: '日記', format: 'YYYY年M月D日', template: '型/日記' }, files: { '型/日記.md': '# {{title}} {{date}} {{yesterday}} {{date+1d:M/D}}\n', '日記/2027年1月14日.md': 'x' } }), '日記/2027年1月16日.md', '# 2027年1月16日 2027-01-16 2027年1月15日 1/17\n'],
  '場所を Polaris Planner の設定で決めた人': [person({ planner: { dailyFolder: '日記', dailyFormat: 'YYYY-MM-DD' }, daily: JOURNAL, files: { ...ownDays, '型/日記.md': OWN_DAY } }), '日記/2027-01-16.md', OWN_DAY.replace('{{date:YYYY-MM-DD}}', '2027-01-16')],
}

test('日のノート：自分の型、白紙、Periodic Notes の別の場所、年月日の書式の人のノートは、その人の場所と形で作る。本物が作るものと1バイトも違わない', async () => {
  for (const [name, [options, rel, text]] of Object.entries(PEOPLE)) {
    const app = await serve(options)
    const before = readTree(app.root)
    const made = await app.open('daily', '2027-01-16')
    if (!NEWER && !name.startsWith('場所を')) {
      assert.equal(made.body.refuse?.[0].key.startsWith('polaris.place.'), true, name) // 0.1.1 は、その場所のノートを読まない
      continue
    }
    assert.deepEqual(made.body, { path: rel, created: true }, name)
    assert.equal(app.read(rel), text, name)
    assert.deepEqual(added(before, readTree(app.root)), [rel], name)
    assert.equal(periodicNoteOf(periodicPlaceOf(await app.month()), rel)?.name, '2027-01-16', name)
    assert.ok((await app.month()).days.includes('2027-01-16'), name)
    if (!FORMS) continue
    const theirs = vault(options)
    const real = openPolaris(theirs, TODAY)
    const file = await makeDailyOf(real, '2027-01-16')
    assert.deepEqual([file.path, fs.readFileSync(path.join(theirs, rel), 'utf8')], [rel, text], name)
  }
})

test('今日のノートがない日に仕事を足す：その人の場所と型で作り、書くのはそのノートと、新しい仕事だけ。見出しは増えない', { skip: !NEWER }, async () => {
  const today = (rel) => rel.replace('16', '15')
  for (const [name, [options, rel, text]] of Object.entries(PEOPLE)) {
    const app = await serve(options)
    const before = readTree(app.root)
    assert.equal((await app.view()).readOnly, null, name)
    assert.deepEqual(await app.add(), { status: 201, body: { path: `03_タスク/${NEW}.md` } }, name)
    const task = `03_タスク/${NEW}.md`
    const touched = added(before, readTree(app.root))
    assert.ok(touched.includes(today(rel)) && touched.includes(task) && touched.every((at) => at === today(rel) || at.startsWith('03_タスク/')), `${name} ${touched}`)
    if (!name.startsWith('年月日')) assert.equal(app.read(today(rel)), text.replaceAll('2027-01-16', TODAY), name)
    assert.equal(propsOf(app.read(task)).今日, TODAY)
    assert.ok((await app.view()).tasks.some(({ title }) => title === NEW), name)
  }
})

test('同じ日の名前のノートがほかの場所にあれば：前の版のまま作る人は、2枚目を作らず、場所を知らせる。自分の形の人と、選び直した人は、止められずに作る。本物と同じ', { skip: !NEWER }, async () => {
  const [mine] = PEOPLE.自分の型
  const [dated] = PEOPLE.年月日の書式
  const blank = { files: { [polarisNotePath('daily')]: null } }
  const chosen = (asBefore) => ({ ...blank, settings: { [PLANNER]: { setup: 'chosen', forms: { 年: 'planner', 四半期: 'planner', 月: 'planner', 週: 'planner', 日: 'planner' }, asBefore } } })
  for (const [options, rel, stops] of [[mine, `メモ/${TODAY}.md`, !FORMS], [dated, `メモ/${TODAY}.md`, !FORMS], [dated, 'メモ/2027年1月15日.md', !FORMS], [blank, `メモ/${TODAY}.md`, true], [chosen(['日']), `メモ/${TODAY}.md`, true], [chosen(['週']), `メモ/${TODAY}.md`, !FORMS]]) {
    const all = { ...options, files: { ...options.files, [rel]: 'x' } }
    const app = await serve(all)
    const before = readTree(app.root)
    if (FORMS) {
      const real = await settleIn(openPolaris(vault(all), TODAY))
      assert.equal(real.noteOf(TODAY, real.app.vault.getMarkdownFiles())?.path ?? null, stops ? rel : null, rel)
    }
    const { status, body } = await app.add()
    if (!stops) { assert.equal(status, 201, rel); continue }
    assert.deepEqual([status, body.refuse[0].key, body.refuse[0].params.path], [409, 'polaris.add.elsewhere', rel])
    assert.equal((await app.open('daily', TODAY)).body.elsewhere.path, rel)
    assert.deepEqual(readTree(app.root), before)
  }
})

test('週から年：自分の形の期間は、その人の場所と型のままで作り、リンクも目標も足さない。Polaris Planner の形の期間には、その人の書式の名前でリンクを入れる', async () => {
  const forms = { 年: 'planner', 四半期: 'planner', 月: 'own', 週: 'planner', 日: 'own' }
  const year = '```polaris-planner\nシート\n```\n\n## ターゲット\n\n### 発信\n\n- [ ] 例：続ける\n\n## リバースプランニング\n\n- [[2027-Q1]]\n\t- 発信：例：12本\n'
  const quarter = year.replace('例：続ける', '例：12本').replace('- [[2027-Q1]]\n\t- 発信：例：12本', '- [[2027年2月]]\n\t- 発信：例：4本')
  for (const autoMake of [true, false]) {
    const options = person({ planner: { forms, setup: 'kept', autoMake, autoCopy: true }, daily: JOURNAL, periodic: MONTHLY, files: { ...ownDays, '型/日記.md': OWN_DAY, '型/月記.md': OWN_MONTH, '月記/2027年1月.md': MONTH, [polarisNotePath('yearly')]: year, [polarisNotePath('quarterly')]: quarter, ...Object.fromEntries(['四半期', '週間'].map((name) => [`08_テンプレート/${name}.md`, core.TEMPLATES[`08_テンプレート/${name}.md`]])) } })
    const app = await serve(options)
    assert.deepEqual((await app.make('2027-02')).body, { path: '月記/2027年2月.md', created: true })
    assert.equal(app.read('月記/2027年2月.md'), OWN_MONTH, '自分の形のノートには何も足さない')
    for (const name of ['2027-Q2', '2027-W03']) {
      const made = (await app.make(name)).body
      if (name === '2027-Q2') assert.equal(/- \[\[2027年6月\]\]\n/.test(app.read(made.path)), FORMS || autoMake, '0.1.x は、ノートを先に作る人にだけリンクを入れる')
      assert.equal(app.read(made.path).includes('### 発信'), autoMake, '上の見出しを写すのは、ノートを先に作る人だけ')
      if (!FORMS) continue
      const theirs = vault(options)
      const real = openPolaris(theirs, TODAY)
      await real.loadSheets()
      const file = await real.makeNote(name)
      await real.grow(name)
      assert.deepEqual([made.path, app.read(made.path)], [file.path, fs.readFileSync(path.join(theirs, file.path), 'utf8')], `${name} ${autoMake}`)
    }
  }
})

test('目標：前からの形の月のノートを、自分の場所から読む。問いの文と、資料のリンクは混ざらない。目標の見出しを選んだ人は、その見出しから読む', async () => {
  const files = { ...ownDays, '型/日記.md': OWN_DAY, '型/月記.md': OWN_MONTH, '月記/2027年1月.md': MONTH }
  const goals = async (options) => {
    const root = vault(options)
    const { groups, notices, daily } = await createPolaris(root, { notes: () => scanVault(root) }).view({ date: TODAY, today: TODAY })
    if (FORMS) {
      const real = openPolaris(root, TODAY)
      await real.loadSheets()
      assert.deepEqual(groups.map(({ name }) => name), [...new Set(Object.values(real.read().plan ?? {}).flatMap((sheet) => sheet?.data.groups.map(({ name }) => name) ?? []))])
      assert.equal(daily.frame, daily.path !== null && core.frameWord({ kind: '日', name: TODAY }, '', real.sheetList()) !== '')
    }
    return [groups.flatMap(({ steps }) => steps.flatMap(({ period, goals: list }) => list.map(({ text }) => [period, text]))), notices.map(({ kind }) => kind)]
  }
  assert.deepEqual(await goals(person({ daily: JOURNAL, periodic: MONTHLY, files })), [[['month', '例：動画を4本公開する']], ['noYear']])
  if (!FORMS) return // 見出しは 0.2.0 からの設定
  const chosen = person({ planner: { setup: 'kept', forms: { 年: 'off', 四半期: 'off', 月: 'own', 週: 'off', 日: 'own' }, goalHeadings: { 月: '今月すること' } }, daily: JOURNAL, periodic: MONTHLY, files: { ...files, '月記/2027年1月.md': '## 今月すること\n\n- 例：片づける\n' } })
  assert.deepEqual(await goals(chosen), [[['month', '例：片づける']], []], '使わない期間のことは言わない')
})

test('使わない期間：作らず、段にも出さない。日を使わない人が仕事を足しても、日のノートを作らない', { skip: !FORMS }, async () => {
  const forms = { 年: 'planner', 四半期: 'off', 月: 'planner', 週: 'planner', 日: 'off' }
  const app = await serve({ settings: { [PLANNER]: { forms, setup: 'chosen' } }, files: { [polarisNotePath('daily')]: null, [polarisNotePath('quarterly')]: null } })
  const before = readTree(app.root)
  for (const answer of [await app.make('2027-Q2'), await app.make('2027-01-16'), await app.open('quarterly', TODAY)]) {
    assert.deepEqual([answer.status, answer.body.refuse[0].key], [409, 'polaris.place.off'])
    assert.doesNotMatch(t(answer.body.refuse[0].key, answer.body.refuse[0].params), /^polaris\.|\{/)
  }
  assert.deepEqual(readTree(app.root), before)
  const view = await app.view()
  assert.deepEqual([view.groups[0].steps.map(({ period }) => period), view.notices, view.daily.frame], [['year', 'month', 'week'], [], false])
  assert.equal((await app.add()).status, 201)
  assert.equal(fs.existsSync(path.join(app.root, polarisNotePath('daily'))), false)
  assert.ok((await app.view()).tasks.some(({ title }) => title === NEW))
})

test('Polaris Planner が 0.1.x の人には、設定に何が書いてあっても枠を出さない（枠を消す設定がないため）', { skip: FORMS }, async () => {
  for (const planner of [{}, null, { frame: true }, { setup: 'chosen', frame: true }]) {
    const root = vault({ settings: { [PLANNER]: planner } })
    const { active, groups, daily } = await createPolaris(root, { notes: () => scanVault(root) }).view({ date: TODAY, today: TODAY })
    assert.deepEqual([active, groups.length > 0, daily.path, daily.frame], [true, true, polarisNotePath('daily'), false], JSON.stringify(planner))
  }
})

test('枠：目標があり、日のノートがあり、オフにしていない人にだけ出す。初めて入れて、まだホームを開いていない人には出さない', { skip: !FORMS }, async () => {
  const frame = async (options, date = TODAY) => {
    const root = vault(options)
    return (await createPolaris(root, { notes: () => scanVault(root) }).view({ date, today: TODAY })).daily.frame
  }
  const on = { [PLANNER]: { setup: 'kept', frame: true } }
  assert.equal(await frame({ settings: on }), true)
  assert.equal(await frame({ settings: { ...on, 'plugins/polaris-planner/main.js': 'x' } }), false, '知らない版では出さない')
  assert.equal(await frame({ settings: { [PLANNER]: { setup: 'kept', frame: false } } }), false)
  assert.equal(await frame({ settings: on, files: { [polarisNotePath('daily')]: null } }), false)
  assert.equal(await frame({ settings: on }, '2027-01-14'), false, 'その日のノートがない')
  assert.equal(await frame({ settings: on, files: { [polarisNotePath('daily', '2027-01-14')]: '' } }, '2027-01-14'), true, '前の日のノートにも出す')
  assert.equal(await frame(person({ planner: on[PLANNER], daily: JOURNAL, files: { ...ownDays, [`日記/${TODAY}.md`]: '' } })), false, '目標が1つもない')
  assert.equal(await frame({ settings: { [PLANNER]: { setup: 'new' } } }), false)
  // 前の版から上げて、まだ何も選んでいない人は、オフから始まる。
  for (const planner of [null, {}, { count: 3 }]) assert.equal(await frame({ settings: { [PLANNER]: planner } }), false, '上げただけでは出さない')
  const month = person({ daily: JOURNAL, periodic: MONTHLY, files: { [`日記/${TODAY}.md`]: 'x', '月記/2027年1月.md': MONTH, 'ホーム.md': null } })
  assert.equal(await frame({ ...month, settings: { ...month.settings, [PLANNER]: null } }), false)
})

test('右の列の「入れる」を出さない人：0.2.0 で、日が自分の形の人だけ。枠のオンとオフ、選び終えたかには関係しない。0.1.x の人と Polaris Planner の形の人には、今までどおり出す', async () => {
  const offers = async (options) => {
    const root = vault(options)
    const { daily } = await createPolaris(root, { notes: () => scanVault(root) }).view({ date: TODAY, today: TODAY })
    return [daily.own, daily.path !== null, offersBlock({ ...daily, frame: false })]
  }
  const mine = { ...ownDays, [`日記/${TODAY}.md`]: '自分の形\n' }
  for (const planner of [{ setup: 'kept', frame: true }, { setup: 'kept', frame: false }, { setup: 'chosen', frame: false, forms: { 日: 'own' } }, { setup: 'new' }, null]) {
    // 0.1.1 までは、自分の場所の日のノートを読まない。
    assert.deepEqual(await offers(person({ planner, daily: JOURNAL, files: mine })), [FORMS, NEWER, NEWER && !FORMS], JSON.stringify(planner))
  }
  assert.deepEqual(await offers({ settings: { [PLANNER]: { setup: 'kept', frame: false } } }), [false, true, true], 'Polaris Planner の形')
})

test('書式から期間が読めない人：週の gggg-[W]ww や、違う週が同じ名前になる書式では、理由を返して作らない', async () => {
  for (const format of ['', 'gggg-[W]ww', '[W]WW', 'YYYY-[W]WW']) {
    const app = await serve(person({ planner: { setup: 'kept', forms: { 年: 'own', 四半期: 'own', 月: 'own', 週: 'own', 日: 'own' } }, daily: JOURNAL, periodic: { weekly: { enabled: true, folder: '週記', format } } }))
    const before = readTree(app.root)
    const { status, body } = await app.make('2027-W03')
    assert.equal(status, 409, format)
    if (FORMS) assert.deepEqual([body.refuse[0].key, body.refuse[0].params.format], ['polaris.place.format', format || 'gggg-[W]ww'])
    assert.deepEqual(readTree(app.root), before)
  }
})

// Polaris Planner の形の期間で、Periodic Notes の場所が計画のフォルダーの外の人。
const PLANNED = { 年: 'planner', 四半期: 'planner', 月: 'planner', 週: 'planner', 日: 'planner' }
const GOALS = '```polaris-planner\nシート\n```\n\n## ターゲット\n\n### 発信\n\n- [ ] 例：続ける\n\n## リバースプランニング\n\n- [[2027-Q1]]\n\t- 発信：例：12本\n- [[2027-02]]\n\t- 発信：例：4本\n- [[2027-W06]]\n\t- 発信：例：1本\n'
const THEIRS = { monthly: { enabled: true, folder: '月記', format: 'YYYY年M月' }, weekly: { enabled: true, folder: '週記', format: 'GGGG[年]W[週]' } }
const types = Object.fromEntries(['四半期', '月間', '週間'].map((name) => [`08_テンプレート/${name}.md`, core.TEMPLATES[`08_テンプレート/${name}.md`]]))
const outside = (planner, more = {}) => person({ planner: { forms: PLANNED, ...planner }, daily: JOURNAL, periodic: more.periodic ?? THEIRS, files: { ...types, [polarisNotePath('yearly')]: GOALS, [polarisNotePath('quarterly')]: GOALS, ...more.files } })
// 同じ Vault で、本物が作るノート。先に作る（autoMake）人では、本物は上の期間のノートも作り、写す元が変わるので、上の期間のノートがある Vault で比べる。
async function realNote(options, name) {
  const root = vault(options)
  const real = await settleIn(openPolaris(root, TODAY))
  await real.loadSheets()
  const file = await real.makeNote(name)
  await real.grow(name)
  return [file.path, fs.readFileSync(path.join(root, file.path), 'utf8')]
}

test('Polaris Planner の形の期間も、Periodic Notes が有効なら、その場所と名前で作り、読み、つなぐ。本物と同じ', async () => {
  const every = KINDS_BEFORE.filter((kind) => kind !== '週')
  for (const planner of [{ setup: 'chosen' }, { setup: 'chosen', autoMake: true, autoCopy: true }, { setup: 'kept', asBefore: every, autoMake: true, autoCopy: true }, { setup: 'kept', asBefore: KINDS_BEFORE, autoMake: true, autoCopy: true }]) {
    const label = JSON.stringify(planner)
    for (const [name, rel, period, date] of [['2027-02', '月記/2027年2月.md', 'monthly', '2027-02-10'], ['2027-W06', '週記/2027年6週.md', 'weekly', '2027-02-10']]) {
      const options = outside(planner, { files: name === '2027-02' ? {} : { '月記/2027年2月.md': GOALS } })
      const app = await serve(options)
      const before = readTree(app.root)
      const { status, body } = await app.make(name)
      if (!FORMS) { // 前の版は、フォルダーの外のノートを読まない
        assert.deepEqual([status, body.refuse?.[0].key], [409, 'polaris.place.period'], label)
        assert.deepEqual(readTree(app.root), before)
        continue
      }
      assert.deepEqual(body, { path: rel, created: true }, label)
      assert.deepEqual(await realNote(options, name), [rel, app.read(rel)], label)
      assert.deepEqual((await app.make(name)).body, { path: rel, created: false }, 'もうあれば、それを開く')
      assert.deepEqual((await app.open(period, date)).body.path, rel)
      assert.equal(periodicNoteOf(periodicPlaceOf(await app.month()), rel)?.name, name)
    }
  }
})

test('Periodic Notes の場所に自分の型があれば、Polaris Planner の形の期間でも、その型で作る。本物と同じ', { skip: !FORMS }, async () => {
  const periodic = { monthly: { ...THEIRS.monthly, template: '型/月記' } }
  const text = '# {{title}} {{date}} {{date+1d:M/D}} [[2027-W06]]\n\n## リバースプランニング\n\n- [[ ]]\n'
  const options = outside({ setup: 'chosen', autoMake: true, autoCopy: true }, { periodic, files: { '型/月記.md': text } })
  const app = await serve(options)
  assert.equal((await app.make('2027-02')).body.path, '月記/2027年2月.md')
  assert.match(app.read('月記/2027年2月.md'), /^# 2027年2月 2027年2月 2\/2 /)
  assert.deepEqual(await realNote(options, '2027-02'), ['月記/2027年2月.md', app.read('月記/2027年2月.md')])
})

test('Periodic Notes の場所のノートを読む：計画のフォルダーに同じ期間のノートがあれば、そちらが先。なくなれば、開いたままでも読み直す', { skip: !FORMS }, async () => {
  const inFolder = polarisNotePath('monthly')
  const options = outside({ setup: 'chosen' }, { files: { [inFolder]: GOALS.replace('例：続ける', '例：中の目標'), '月記/2027年1月.md': GOALS.replace('例：続ける', '例：外の目標') } })
  const app = await serve(options)
  const month = async () => (await app.view()).groups[0].steps.find(({ period }) => period === 'month')
  const real = async () => {
    const plugin = openPolaris(app.root, TODAY)
    await plugin.loadSheets()
    return plugin.sheetList().filter((x) => x.kind === '月').map((x) => [x.file.path, x.data.groups[0].items[0].text])
  }
  assert.deepEqual([(await month()).goals[0].text, (await month()).path], ['例：中の目標', inFolder])
  assert.deepEqual(await real(), [[inFolder, '例：中の目標']])
  fs.rmSync(path.join(app.root, inFolder))
  await app.make('2027-01')
  assert.deepEqual([(await month()).goals[0]?.text, (await month()).path], ['例：外の目標', '月記/2027年1月.md'])
  assert.deepEqual(await real(), [['月記/2027年1月.md', '例：外の目標']])
  // 自分の型で作ったノートに、見出しがないとは言わない。
  fs.writeFileSync(path.join(app.root, '月記/2027年1月.md'), '## 自分の見出し\n')
  assert.deepEqual((await app.view()).notices.filter(({ path: at }) => at === '月記/2027年1月.md'), [])
})

test('Periodic Notes が無効なら、計画のフォルダーに作る。期間が読めない書式なら、理由を返して作らない。本物と同じ', { skip: !FORMS }, async () => {
  const off = outside({ setup: 'chosen' }, { periodic: { monthly: { ...THEIRS.monthly, enabled: false } } })
  const app = await serve(off)
  const { path: rel } = (await app.make('2027-02')).body
  assert.equal(rel, polarisNotePath('monthly', '2027-02-01'))
  assert.deepEqual(await realNote(off, '2027-02'), [rel, app.read(rel)])
  // 決まった場所の型を自分のものに替えた人。選び直した人では、埋めるだけで、何も足さない。前の版のまま作る人では、リンクも足す。
  for (const asBefore of [[], ['月']]) {
    const mine = outside({ setup: 'chosen', autoMake: true, asBefore }, { periodic: {}, files: { '08_テンプレート/月間.md': '# {{title}}\n\n## ターゲット\n\n- [ ] \n\n## リバースプランニング\n\n' } })
    const own = await serve(mine)
    await own.make('2027-02')
    assert.equal(own.read(rel).includes('[[2027-W06]]'), asBefore.length > 0)
    assert.deepEqual(await realNote(mine, '2027-02'), [rel, own.read(rel)])
  }
  const bad = outside({ setup: 'chosen' }, { periodic: { monthly: { ...THEIRS.monthly, format: '[月]' } } })
  const stuck = await serve(bad)
  assert.equal((await stuck.make('2027-02')).body.refuse[0].key, 'polaris.place.format')
  await assert.rejects(() => realNote(bad, '2027-02'))
  // 上げた人の、名前がほかの期間に見える書式（四半期の 2027-01 は1月に見える）は、取り違えるので作らない。
  const mixed = outside({ setup: 'kept', asBefore: KINDS_BEFORE }, { periodic: { quarterly: { enabled: true, folder: '01_計画/期', format: 'YYYY-[0]Q' } } })
  assert.equal((await (await serve(mixed)).make('2027-Q2')).body.refuse[0].key, 'polaris.place.period')
  await assert.rejects(() => realNote(mixed, '2027-Q2'))
})

test('上の期間から写す目標：書式の名前（2027年2月）のリンクでも見つける。1年のノートが自分の形の人には写さない。自分の型には、欄があっても何も足さない。本物と同じ', { skip: !FORMS }, async () => {
  const COPY = { setup: 'chosen', autoMake: true, autoCopy: true }
  const named = GOALS.replace('[[2027-02]]', '[[2027年2月]]')
  const files = { [polarisNotePath('yearly')]: named, [polarisNotePath('quarterly')]: named, '型/月.md': '## ターゲット\n\n- [ ] \n\n## リバースプランニング\n\n' }
  const cases = [
    [outside(COPY, { files }), /- \[ \] 例：4本/],
    [outside({ ...COPY, forms: { ...PLANNED, 年: 'own' } }, { files }), /- \[ \] \n/],
    [outside({ ...COPY, forms: { ...PLANNED, 月: 'own' } }, { periodic: { monthly: { ...THEIRS.monthly, template: '型/月' } }, files }), /^## ターゲット\n\n- \[ \] \n\n## リバースプランニング\n\n$/],
  ]
  for (const [options, want] of cases) {
    const app = await serve(options)
    const { path: rel } = (await app.make('2027-02')).body
    assert.equal(rel, '月記/2027年2月.md')
    assert.match(app.read(rel), want)
    assert.deepEqual(await realNote(options, '2027-02'), [rel, app.read(rel)])
  }
})

test('Periodic Notes の場所に作る期間：計画のフォルダーに同じ期間のノートがあれば、作らずにそれを開く。ほかの場所の同じ名前のノートには止められない。0.1.2 までは、外のノートを読まない', async () => {
  const inFolder = polarisNotePath('monthly', '2027-02-01')
  const theirs = await serve(outside({ setup: 'chosen' }, { files: { 'メモ/2027年2月.md': 'x', 'メモ/2027-02.md': 'x', '月記/2027年1月.md': GOALS.replace('例：続ける', '例：外の目標'), [polarisNotePath('monthly')]: null } }))
  const goal = (await theirs.view()).groups[0].steps.find(({ period }) => period === 'month').goals[0]?.text
  assert.equal(goal, FORMS ? '例：外の目標' : undefined)
  if (!FORMS) return
  assert.deepEqual((await theirs.make('2027-02')).body, { path: '月記/2027年2月.md', created: true })
  const app = await serve(outside({ setup: 'chosen' }, { files: { [inFolder]: GOALS } }))
  const before = readTree(app.root)
  assert.deepEqual((await app.make('2027-02')).body, { path: inFolder, created: false })
  assert.deepEqual(readTree(app.root), before)
})

test('Periodic Notes の場所の総当たり：作る場所、どの期間のノートとして読むか、リンクの名前が、本物と同じ', { skip: !FORMS }, async () => {
  const places = {
    週: [['週記', 'GGGG-[W]WW'], ['週記', 'GGGG[年]W[週]'], ['01_計画/週', 'GGGG-[W]WW'], ['01_計画/週', 'GGGG[年]W[週]'], ['', ''], ['週記', '[W]WW']],
    四半期: [['期', 'YYYY-[Q]Q'], ['期', 'YYYY-[0]Q'], ['01_計画/期', 'YYYY-[0]Q'], ['', 'YYYY/[期]Q'], ['01_計画', '']],
  }
  const names = { 週: ['2027-W02', '2027-W03'], 四半期: ['2027-Q1', '2027-Q2'] }
  let count = 0
  for (const [kind, list] of Object.entries(places)) {
    const [key, usual] = core.PLACES[kind]
    for (const [folder, format] of list) for (const enabled of [true, false]) for (const asBefore of [[], [kind]]) for (const form of ['planner', 'own', 'off']) for (const inside of [false, true]) {
      if (!format && enabled && kind === '週') continue // Periodic Notes の初めの書式（gggg-[W]ww）は、NoteDock では計算できない
      const at = (name) => `${folder ? `${folder}/` : ''}${formatDate(core.firstDay(name), '00:00', format || core.PLACES[kind][3])}.md`
      const usually = (name) => `01_計画/${formatDate(core.firstDay(name), '00:00', usual)}.md`
      const settings = { ...core.DEFAULTS, setup: 'chosen', forms: { ...PLANNED, [kind]: form }, asBefore }
      const periodic = { [key]: { enabled, folder, format } }
      const options = person({ planner: { setup: 'chosen', forms: settings.forms, asBefore }, periodic, files: { [at(names[kind][0])]: GOALS, ...(inside && { [usually(names[kind][0])]: GOALS }) } })
      const root = vault(options)
      const real = openPolaris(root, TODAY)
      await real.loadSheets()
      const known = new Set(Object.keys(readTree(root)).filter((rel) => rel.endsWith('.md')))
      const mine = placesOf({ settings, periodicNotes: periodic, dailyNotes: null, forms: settings.forms, newer: true, source: 'now' }, known, TODAY)
      const label = JSON.stringify({ kind, folder, format, enabled, asBefore, form, inside })
      for (const name of names[kind]) {
        let wanted = null
        try { wanted = real.place(name).path } catch { /* 作れない */ }
        assert.equal(form === 'off' ? wanted : mine.place(name).path ?? null, wanted, `${label} ${name}`)
        if (form !== 'off') assert.equal(mine.linkName(name), real.linkName(name), `${label} ${name}`)
        const shown = createPolaris(root, { notes: () => scanVault(root) }).linked().answer
        for (const rel of new Set([at(name), usually(name)])) {
          const as = real.sheetAs(rel)
          assert.deepEqual(mine.sheetAs(rel), as, `${label} ${rel}`)
          // 画面の見分けは、読むほうの1枚に選ばれなかったノートと「使わない」期間も、場所だけで見分ける。
          if (as?.kind) assert.equal(periodicNoteOf(shown.places, rel)?.name, as.期間, `画面 ${label} ${rel}`)
        }
        count++
      }
    }
  }
  assert.ok(count > 200, `比べた数 ${count}`)
})

test('年や月のフォルダーごとに同じ名前になる書式（2027/W02、2027/01/16）：ほかの年や月のノートに止められずに作る。本物と同じ', { skip: !NEWER }, async () => {
  const forms = { 年: 'planner', 四半期: 'planner', 月: 'planner', 週: 'own', 日: 'own' }
  const options = person({ planner: { setup: 'chosen', forms }, periodic: { weekly: { enabled: true, folder: '週記', format: 'GGGG/[W]WW', template: '型/週' }, daily: { enabled: true, folder: '日記', format: 'YYYY/MM/DD', template: '型/週' } }, files: { '型/週.md': '# {{title}}\n', '週記/2026/W02.md': 'x', '日記/2026/12/16.md': 'x', 'メモ/2027-W02.md': 'x', '01_計画/2027/03_週/2027-W02.md': null } })
  const app = await serve(options)
  assert.deepEqual((await app.make('2027-W02')).body, { path: '週記/2027/W02.md', created: true })
  assert.deepEqual((await app.open('daily', '2027-01-16')).body, { path: '日記/2027/01/16.md', created: true })
  assert.equal(app.read('日記/2027/01/16.md'), '# 16\n')
  if (!FORMS) return
  assert.deepEqual(await realNote(options, '2027-W02'), ['週記/2027/W02.md', app.read('週記/2027/W02.md')])
  const theirs = vault(options)
  assert.equal((await makeDailyOf(openPolaris(theirs, TODAY), '2027-01-16')).path, '日記/2027/01/16.md')
})

test('初めて入れて、まだ何も選んでいない人：設定の保存がなくても、「new」と保存してある人と同じに、作らずに案内する', { skip: !FORMS }, async () => {
  const answers = []
  for (const planner of [null, { setup: 'new' }]) {
    const app = await serve({ files: { ...bare, ...types, 'ホーム.md': null, [polarisNotePath('yearly')]: GOALS.replace(/^```[^]*?```\n\n/, '') }, settings: { [PLANNER]: planner } })
    answers.push((await app.make('2027-Q1')).body)
  }
  assert.deepEqual(answers[0], answers[1])
  assert.equal(answers[0].refuse[0].key, 'polaris.place.undecided')
})

test('上の期間とのつながり：同じ名前（2027/W06）のノートがほかの年にもある書式では、フォルダーつきのリンクか、上の期間のリンクだけを読む。本物と同じ', { skip: !FORMS }, async () => {
  const weekly = { weekly: { enabled: true, folder: '週記', format: 'GGGG/[W]WW' } }
  const month = (link) => GOALS.replace('[[2027-W06]]', `[[${link}]]`)
  const seen = []
  for (const [link, more] of [['週記/2027/W06', {}], ['W06', {}], ['W06', { '週記/2026/W06.md': GOALS }], ['週記/2026/W06', { '週記/2026/W06.md': GOALS }]]) {
    const plain = GOALS.replace(/- \[\[2027-W06\]\]\n\t- 発信：例：1本\n/, '')
    const options = outside({ setup: 'chosen', autoMake: true, autoCopy: true }, { periodic: weekly, files: { [polarisNotePath('yearly')]: plain, [polarisNotePath('quarterly')]: plain, [polarisNotePath('monthly', '2027-02-01')]: month(link), ...more } })
    const app = await serve(options)
    assert.equal((await app.make('2027-W06')).body.path, '週記/2027/W06.md')
    const text = app.read('週記/2027/W06.md')
    assert.deepEqual(await realNote(options, '2027-W06'), ['週記/2027/W06.md', text], link)
    seen.push(text.includes('例：1本'))
  }
  assert.deepEqual(seen, [true, true, false, false])
})

test('1年のノートを Periodic Notes の場所に置く、上げた人：前の版が読んでいなかったので、目標を写さない。本物と同じ', { skip: !FORMS }, async () => {
  const yearly = { yearly: { enabled: true, folder: '年記', format: 'YYYY年' } }
  const seen = []
  for (const asBefore of [[], ['年']]) {
    const options = outside({ setup: 'chosen', autoMake: true, autoCopy: true, asBefore }, { periodic: yearly, files: { [polarisNotePath('yearly')]: null, '年記/2027年.md': GOALS } })
    const app = await serve(options)
    const { path: rel } = (await app.make('2027-02')).body
    assert.deepEqual(await realNote(options, '2027-02'), [rel, app.read(rel)])
    seen.push(app.read(rel).includes('例：4本'))
  }
  assert.deepEqual(seen, [true, false])
})

test('初めの形：10年前のノートしかない人も、自分の形で書いてきた人と数える。形のちがう設定の値は捨てる。本物と同じ', { skip: !FORMS }, async () => {
  const bad = { setup: 'chosen', forms: { 日: 'x', 週: 'own', ほか: 'own' }, asBefore: '日', goalHeadings: { 週: 3, 月: '', 年: null, 四半期: 'Goals' } }
  for (const [options, forms] of [[person({ daily: { folder: '日記', format: 'YYYY-MM-DD' }, files: { '日記/2017-03-01.md': 'x' } }), { 日: 'own' }], [person({ daily: { folder: '日記', format: 'YYYY-MM-DD' } }), { 日: 'planner' }], [person({ planner: bad }), { 週: 'own', 日: 'planner' }]]) {
    const root = vault(options)
    const conf = createPolaris(root, { notes: () => scanVault(root) }).config(TODAY)
    const real = await settleIn(openPolaris(root, TODAY))
    for (const kind of KINDS_BEFORE) assert.equal(conf.places.formOf(kind), real.formOf(kind), kind)
    for (const [kind, form] of Object.entries(forms)) assert.equal(conf.places.formOf(kind), form, kind)
    for (const key of ['goalHeadings', 'asBefore', 'frame', 'autoMake', 'autoCopy']) assert.deepEqual(conf.settings[key], real.settings[key], key)
  }
})

test('日を使わない人と、まだ何も選んでいない初めての人：日のノートの保存では、タスクのノートを書かない。ボタンを押せば書く', async () => {
  const task = '03_タスク/動画の構成を書く.md'
  const day = polarisNotePath('daily')
  const unread = { 'community-plugins.json': [...PLUGINS, 'periodic-notes'], [PERIODIC]: JSON.stringify({ daily: { enabled: true, folder: '日記', format: 'MM-DD' } }) }
  const cases = [[{ setup: 'chosen', forms: { ...PLANNED, 日: 'off' } }, !FORMS], [{ setup: 'new' }, !FORMS], [{ setup: 'chosen', forms: PLANNED }, true], ...(NEWER ? [[{ setup: 'chosen', forms: { ...PLANNED, 日: 'own' } }, false, unread]] : [])]
  for (const [planner, want, more = {}] of cases) {
    const root = vault({ settings: { [PLANNER]: planner, ...more } })
    if (FORMS) {
      // 日付が読めない書式の人は、Polaris Planner の場所に今日のノートがなければ同じ。あるとき、本物は書くが、NoteDock は見るだけにする。
      const real = openPolaris(planner.forms?.日 === 'own' ? vault({ settings: { [PLANNER]: planner, ...more }, files: { [day]: null } }) : root, TODAY)
      await real.decide()
      assert.equal(real.dayClosed(), !want, `本物の dayClosed ${JSON.stringify(planner)}`)
    }
    const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
    for (const rel of [task, day]) fs.utimesSync(path.join(root, rel), 1_700_000_000, 1_700_000_000)
    const polaris = createPolaris(root, { notes: () => scanVault(root), backups: { firstOfDay() {}, save() {}, snapshot() {} } })
    const before = read(day)
    const after = before.replace(/- \[ \](.*動画の構成)/g, '- [x]$1')
    assert.notEqual(after, before)
    fs.writeFileSync(path.join(root, day), after)
    polaris.settle(day, before, after, TODAY)
    for (let i = 0; i < 100 && propsOf(read(task)).状態 !== '完了' && (want || i < 20); i++) await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(propsOf(read(task)).状態, want ? '完了' : 'これから', JSON.stringify(planner))
    const { notices, readOnly, tasks } = await polaris.view({ date: TODAY })
    if (!readOnly) assert.equal(tasks.some(({ plain }) => plain), want, '文字だけの仕事は、日のノートの行を読む人にだけ出る')
    if (want || readOnly) continue // 見るだけのときは、Obsidian で完了にするように知らせる
    assert.deepEqual(notices.filter(({ kind }) => kind === 'rowOnly'), [], '消えない知らせを残さない')
    // ボタンは、仕事のノートだけを書く。日のノートの行は読まず、書かない。
    fs.writeFileSync(path.join(root, day), before)
    fs.utimesSync(path.join(root, day), 1_700_000_000, 1_700_000_000)
    assert.deepEqual(await polaris.finish({ id: task, done: true, date: TODAY }), { done: true })
    assert.equal(propsOf(read(task)).状態, '完了')
    assert.deepEqual(await polaris.add({ title: NEW, project: '', date: TODAY, today: TODAY, now: NOW }), { path: `03_タスク/${NEW}.md` })
    assert.equal(propsOf(read(`03_タスク/${NEW}.md`)).今日, TODAY)
    assert.equal(read(day), before, '日のノートは変わらない')
  }
})

test('日の型のファイルがない人：上げた人は前の版の内蔵の型のまま、日の形を選び直した人と、新しく入れた人は新しい型。本物と同じ', async () => {
  const old = (text) => text.includes('障害コントラスト')
  const none = { '08_テンプレート/デイリーノート.md': null }
  const cases = [[{}, true], [{ count: 3 }, true], [{ setup: 'kept', forms: PLANNED, asBefore: ['日'], practiceSheet: true }, true], [{ setup: 'kept', forms: PLANNED, asBefore: ['日'], practiceSheet: false }, false], [{ setup: 'chosen', forms: PLANNED, asBefore: ['週'] }, false], [{ setup: 'closed', forms: PLANNED }, false]]
  for (const [planner, want] of cases) {
    const options = { files: none, settings: { [PLANNER]: planner } }
    const app = await serve(options)
    const answer = await app.open('daily', '2027-01-16')
    if (!NEWER) { assert.equal(answer.body.refuse[0].key, 'polaris.make.template'); continue }
    const text = app.read(answer.body.path)
    assert.equal(old(text), FORMS ? want : true, JSON.stringify(planner))
    if (FORMS) assert.equal(text, (await realNote(options, '2027-01-16'))[1], JSON.stringify(planner))
  }
  if (!FORMS) return
  // 初めて入れて、まだ何も選んでいない人。Polaris Planner は案内を出す。NoteDock のボタンからは作らず、ホームで選ぶように知らせる。
  const app = await serve({ files: { ...bare, 'ホーム.md': null }, settings: { [PLANNER]: null } })
  assert.equal((await app.open('daily', '2027-01-16')).body.refuse[0].key, 'polaris.place.undecided')
})

test('まだ選んでいない人：期間が読めない週の書式でも、そこにノートがあれば、Polaris Planner の形のノートを混ぜない', async () => {
  const app = await serve(person({ daily: JOURNAL, periodic: { weekly: { enabled: true, folder: '週記', format: '' } }, files: { '週記/2027-W02.md': '今週\n' } }))
  assert.equal((await app.make('2027-W03')).body.refuse[0].key, 'polaris.place.format')
  assert.equal(createPolaris(app.root, { notes: () => scanVault(app.root) }).config(TODAY).forms.週, 'own')
})

test('質問型アクションの文：実践設定シートがオンの人だけ。日のノートに欄がなければ、別のノートから読む。本物と同じ', { skip: !FORMS }, async () => {
  const rel = polarisNotePath('daily')
  const inside = '### 質問型アクション\n\n- 夜に問題集を8問解くか？\n'
  const other = { [`01_計画/実践設定シート/${TODAY} 実践設定シート.md`]: '## 質問型アクション\n\n- 夜に、問題集を8問解く、と決めるか？\n' }
  const seen = []
  for (const planner of [{}, { setup: 'chosen', practiceSheet: false }, { setup: 'chosen', practiceSheet: true }]) {
    for (const files of [{ [rel]: inside, ...other }, { [rel]: '## 朝\n', ...other }]) {
      const root = vault({ files, settings: { [PLANNER]: planner } })
      const plugin = await readPolaris(root, TODAY)
      const { tasks } = await createPolaris(root, { notes: () => scanVault(root) }).view({ date: TODAY, today: TODAY })
      const said = tasks.find(({ title }) => title === '問題集を8問解く').text
      const real = plugin.practice.質問型アクション[0]
      assert.equal(real === undefined ? said.startsWith('私は、') : said === real, true, `${JSON.stringify(planner)} ${said} ${real}`)
      seen.push(real === undefined ? 0 : real.includes('決める') ? 2 : 1)
    }
  }
  assert.deepEqual(seen.slice(2), [0, 0, 1, 2])
})

test('場所から期間の名前を読む：書式で作った場所なら戻り、ほかの場所なら当たらない', () => {
  const formats = { daily: ['YYYY/MM/YYYY-MM-DD', 'YYYY年M月D日', '[日記.]YYYYMMDD'], weekly: ['GGGG-[W]WW', 'GGGG年[第]W[週]'], monthly: ['YYYY/M月', 'YYYY-MM'], quarterly: ['YYYY/[Q]Q'], yearly: ['YYYY年'] }
  for (const [period, list] of Object.entries(formats)) {
    for (const format of list) {
      const own = [{ period, folder: '記', format }]
      const place = period === 'daily' ? { dailyFolder: '記', dailyFormat: format, sheetFolder: '計画' } : { dailyFolder: '日', dailyFormat: 'YYYY-MM-DD', sheetFolder: '計画', own }
      const kind = Object.keys(core.PLACES).find((key) => core.PLACES[key][0] === period)
      for (const name of core.namesAround(kind, 2027)) {
        const rel = `記/${formatDate(core.firstDay(name), '00:00', format)}.md`
        assert.deepEqual([periodicNoteOf(place, rel)?.period, periodicNoteOf(place, rel)?.name], [period, name], rel)
        assert.equal(periodicNoteOf(place, `x${rel}`), null)
      }
    }
  }
  assert.equal(periodicNoteOf({ dailyFolder: '', dailyFormat: 'YYYY/MM/YYYY-MM-DD', sheetFolder: '計画' }, '2027/02/2027-01-15.md'), null)
})

test('日付の足し算は moment と同じ', () => {
  for (const date of ['2027-01-31', '2028-02-29', '2026-12-31']) for (const unit of 'yYqQmMwWdDhHsS') for (const n of [-13, -1, 1, 4, 30]) assert.equal(addTo(date, n, unit), moment.utc(date).add(n, unit).format('YYYY-MM-DD'), `${date} ${n}${unit}`)
})
