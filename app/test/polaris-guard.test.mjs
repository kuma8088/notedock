// 「Polaris Planner と連動」で、付けたチェックを失わず、変えてはいけないノートを変えないこと。
// どれも実際の API の道で流し、最後に本物の Polaris Planner の sync を流す。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { mock, test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { t } from '../src/i18n/index.mjs'
import { convertLine } from '../src/polaris/convert.mjs'
import { propsOf } from '../src/polaris/read.mjs'
import { taskFromLine } from '../src/task-line.mjs'
import { core, openPolaris, readPolaris } from './polaris-obsidian.mjs'
import { NOW, POLARIS_MAIN_JS, TODAY, polarisNotePath, readTree, writePolarisVault } from './polaris-vault.mjs'
import { AT_ONCE } from './settle-timing.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

const yaml = createRequire(import.meta.url)('./fixtures/polaris/js-yaml.cjs')
const DAY = polarisNotePath('daily')
const WEEK = polarisNotePath('weekly')
const NAME = '動画の構成を書く'
const WRITE = `03_タスク/${NAME}.md`
const MAIN = 'plugins/polaris-planner/main.js'
const task = (more = '') => `---\n状態: これから\n予定日: 2027-01-15\n案件:\n  - "[[動画づくり]]"\n${more}tags:\n  - task\n---\n`
const TIMER = task('timeEntries:\n  - startTime: 2027-01-14T01:00:00.000Z\n    endTime: 2027-01-14T01:30:00.000Z\n')

let duringWrite = null
mock.method(fs, 'fsyncSync', () => { duringWrite?.() })
const once = (fn) => { let left = 1; return () => { if (left-- > 0) fn() } }

async function serve({ on = true, polarisOptions, ...options } = {}) {
  const root = fs.realpathSync(makeTempDir('polaris-guard-'))
  writePolarisVault(root, options)
  const stateDir = makeTempDir('polaris-guard-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true, polarisOptions, settleTiming: AT_ONCE })
  const link = (value) => fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify(value ? { polaris: { link: true } } : {}))
  link(on)
  const server = closeOnExit(await app.listen(0))
  const request = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text) }
  const store = {}
  return {
    root, read, write, request, link,
    edit: (rel, change) => write(rel, change(read(rel))),
    view: async (date = TODAY) => (await request('GET', `/api/polaris?date=${date}`)).body,
    press: (id, done = true) => request('POST', '/api/polaris/done', { id, done, date: TODAY }),
    add: (body) => request('POST', '/api/polaris/task', { title: '新しい仕事', project: '', date: TODAY, today: TODAY, now: NOW, ...body }),
    make: (name) => request('POST', '/api/polaris/note', { name, today: TODAY, now: NOW }),
    settings: async () => (await request('GET', '/api/settings')).body,
    async save(change) {
      const url = `/api/note?path=${encodeURIComponent(DAY)}`
      const note = (await request('GET', url)).body
      return request('PUT', url, { text: change(note.text), baseHash: note.hash, today: TODAY })
    },
    async sync(date = TODAY, rel = polarisNotePath('daily', date)) {
      const plugin = openPolaris(root, date, store)
      await plugin.sync(rel)
      return plugin.writes
    },
    state: (rel = WRITE) => propsOf(read(rel)).状態,
    marks: (name = NAME) => read(DAY).split('\n').filter((line) => line.includes(`[[${name}]]`)).map((line) => line.match(/^\s*- \[(.)\]/)[1].replace(' ', '_')).join(''),
  }
}
const check = (done, name = NAME) => (text) => text.split('\n').map((line) => (line.includes(`[[${name}]]`) ? line.replace(/\[.\]/, `[${done ? 'x' : ' '}]`) : line)).join('\n')
const typed = (text) => text.replace('- 構成がまだ白紙', '- あ構成がまだ白紙')
const rowNotices = (view) => view.notices.filter((notice) => notice.kind === 'rowOnly')

// ---- 行だけに付いたチェック ----

const LONELY = {
  書き換えられないタスク: async () => {
    const app = await serve({ files: { [WRITE]: TIMER } })
    await app.save(check(true))
    return app
  },
  ファイルの行だけ外でチェック: async () => {
    const app = await serve()
    app.edit(DAY, check(true))
    return app
  },
  オフの間にチェック: async () => {
    const app = await serve({ on: false })
    await app.save(check(true))
    await app.request('PUT', '/api/settings', { polarisLink: true })
    return app
  },
  見るだけの間にチェック: async () => {
    const app = await serve({ settings: { [MAIN]: 'x' } })
    await app.save(check(true))
    app.write(`.obsidian/${MAIN}`, fs.readFileSync(POLARIS_MAIN_JS, 'utf8'))
    return app
  },
}
for (const [name, start] of Object.entries(LONELY)) {
  test(`行だけに付いたチェックは、別の行を何度保存しても外れない。食い違うあいだは知らせ、本物が動くと完了にそろう：${name}`, async () => {
    const app = await start()
    for (const change of [typed, typed, (text) => text.replace('20:00 - 20:45', '20:15 - 21:00')]) {
      assert.equal((await app.save(change)).status, 200)
      assert.deepEqual([app.state(), app.marks()], ['これから', 'xx'])
      const [notice, ...more] = rowNotices(await app.view())
      assert.deepEqual([notice, more], [{ kind: 'rowOnly', key: 'polaris.notice.rowOnly', params: { name: NAME }, name: NAME, path: WRITE }, []])
    }
    assert.match(t('polaris.notice.rowOnly', { name: NAME }), /Obsidian で完了にしてください/)
    await app.sync()
    assert.deepEqual([app.state(), app.marks()], ['完了', 'xx'])
    assert.deepEqual(rowNotices(await app.view()), [])
  })
}

test('書き換えられないタスクの、選択の行だけに付けたチェックも、別の行の保存で外れない', async () => {
  const app = await serve({ files: { [WRITE]: TIMER } })
  await app.save((text) => text.replace(`- [ ] [[${NAME}]]`, `- [x] [[${NAME}]]`))
  for (let i = 0; i < 2; i++) await app.save(typed)
  assert.deepEqual([app.state(), app.marks(), rowNotices(await app.view()).length], ['これから', 'x_', 1])
})

test('行だけに付いたチェックは、別の行を何度保存しても外れない：ノートの一覧が古い間に付けた', async () => {
  const app = await serve()
  await app.view()
  const [name, rel] = ['いま作った仕事', '03_タスク/いま作った仕事.md']
  app.write(rel, task())
  app.edit(DAY, (text) => text.replace(`- [ ] [[${NAME}]]`, `- [ ] [[${name}]]\n- [ ] [[${NAME}]]`))
  await app.save(check(true, name))
  const { now } = Date
  const later = mock.method(Date, 'now', () => now() + 60_000)
  try {
    for (let i = 0; i < 2; i++) {
      await app.save(typed)
      assert.deepEqual([app.state(rel), app.marks(name)], ['これから', 'x'])
    }
    assert.deepEqual(rowNotices(await app.view()).map((notice) => notice.path), [rel])
  } finally {
    later.mock.restore()
  }
  await app.sync()
  assert.deepEqual([app.state(rel), app.marks(name)], ['完了', 'x'])
})

test('行だけに付いたチェックでも、行を変えた保存と、部品のチェックは今までどおり。両方が終わっていたのを見たあとで、タスクだけが戻されたら、行を外す', async () => {
  const app = await serve()
  app.edit(DAY, check(true))
  await app.save(typed)
  await app.save(check(false))
  assert.deepEqual([app.state(), app.marks(), rowNotices(await app.view())], ['これから', '__', []])
  app.edit(DAY, check(true))
  assert.equal((await app.press(WRITE)).status, 200)
  assert.deepEqual([app.state(), app.marks()], ['完了', 'xx'])

  // 完了にしたのは Obsidian でも、両方が終わっているのを画面が読んでいれば分かる。
  const seen = await serve()
  await seen.sync()
  seen.edit(DAY, check(true))
  await seen.sync()
  await seen.view()
  seen.edit(WRITE, (text) => text.replace('完了\n', 'これから\n'))
  await seen.save(typed)
  assert.deepEqual([seen.state(), seen.marks()], ['これから', '__'])
  // そのあと行だけに付けたものは、また残す。
  await seen.view()
  seen.edit(DAY, check(true))
  await seen.save(typed)
  assert.deepEqual([seen.state(), seen.marks()], ['これから', 'xx'])
})

// ---- プロパティの書き方 ----

const FORMS = [
  '状態: これから\n"進んだ量": 5\n目安の量: 8', "状態: これから\n'進んだ量': 5\n目安の量: 8", '"状態": "これから"\n"目安の量": 8', '"状態": 進行中\n目安の量: 8\n"進んだ量":',
  '状態: これから\n"recurrence": FREQ=DAILY', '状態: これから\nrecurrence: "FREQ=DAILY" # 毎日', '状態: これから\nrecurrence: "" # なし',
  '状態: これから\ntags:\n  - task\n  - archived # 終わり', '状態: これから\ntags: # 印\n  - archived', '状態: これから\ntags:\n- "archived" # 終わり\n- task', '状態: これから\ntags:\n  - task\n  # メモ\n  - archived',
  '状態: これから\ntags: [task, archived] # 終わり', '状態: これから\ntags: [task,\n  archived]', '状態: これから\n"tags": [ "archived" , task ]', "状態: これから\ntags: ['a, b', task]", '状態: これから\ntags: archived # 終わり',
  '状態: これから\ntags:\n  - archived#終わり', '状態: これから\ntags:\n  - "a # b"', '状態: これから # いま\ntags:\n  - task # 印', '"状態": これから # いま', '状態: これから\n目安の量: 8\n"進んだ量": # まだ', '状態: これから\n案件:\n  - "[[動画づくり]]" # いま\n  - 例', "状態: 'これから'\nメモ: 'it''s'",
]
test('引用符で囲んだ項目の名前と、行末のコメントがあっても、本物と同じ仕事が出て、同じ中身に完了にできる。書けないなら1文字も変えない', async () => {
  let wrote = 0
  for (const front of FORMS) {
    const text = `---\n${front}\n予定日: 2027-01-15\n---\n本文\n`
    const rel = '03_タスク/新しい.md'
    const files = { [rel]: text, [DAY]: '## 今日の予定\n' }
    const app = await serve({ files })
    const real = (await readPolaris(app.root, TODAY)).read()
    const open = real.tasks.some((item) => item.id === rel)
    const seen = await app.view()
    assert.equal([...seen.tasks, ...seen.upcoming].some((item) => item.id === rel), open, front)
    const { status, body } = await app.press(rel)
    const own = real.tasks.find((item) => item.id === rel)
    if (status !== 200) {
      assert.equal(app.read(rel), text, front)
      assert.equal(body.key, !open ? 'polaris.done.gone' : own.recurrence ? 'polaris.done.recurring' : 'polaris.done.obsidian', front)
      continue
    }
    wrote += 1
    for (const comment of text.match(/ # \S+/g) ?? []) assert.ok(app.read(rel).includes(comment), `コメントが残る ${front}`)
    const load = (note) => yaml.load(note.match(/^---\n([\s\S]*?)\n---/)[1], { schema: yaml.JSON_SCHEMA })
    const want = load(text)
    core.complete(want, TODAY)
    assert.deepEqual(load(app.read(rel)), want, front)
    assert.equal((await app.press(rel, false)).status, 200)
    const back = load(text)
    core.complete(back, TODAY)
    core.reopen(back)
    assert.deepEqual(load(app.read(rel)), back, front)
  }
  assert.ok(wrote >= 8, String(wrote))
})

// ---- 違うノートを書き換えない ----

test('名前の終わりが .md の仕事は作らない（[[A.md]] は別のノート A.md を指す）。「タスクにする」では .md を外して作る', async () => {
  const app = await serve({ files: { '03_タスク/A.md': task() } })
  const before = readTree(app.root)
  for (const title of ['A.md', 'B.md', 'B.MD', ' B.md ']) for (const more of [{}, { date: '2027-01-20' }, { line: { due: '', date: '', done: false, body: '' } }]) {
    const { status, body } = await app.add({ title, ...more })
    assert.deepEqual([status, body.path, body.refuse], [409, null, [{ key: 'polaris.name.extension', params: {} }]])
  }
  assert.deepEqual(readTree(app.root), before)
  assert.equal((await app.add({ title: 'B.mdx' })).status, 201)
  assert.equal((await app.press('03_タスク/B.mdx.md')).status, 200)
  assert.deepEqual([app.state('03_タスク/B.mdx.md'), app.marks('B.mdx')], ['完了', 'x'])

  const made = (text) => (({ name, after, lines }) => [name, after.body, lines])(convertLine(taskFromLine({ path: 'a.md', text, line: 1, periodicRoot: null }), true))
  assert.deepEqual(made('- README.md'), ['README', '[[README]]', ['README.md']])
  assert.deepEqual(made('- a.md.MD'), ['a', '[[a]]', ['a.md.MD']])
  assert.deepEqual(made('- README.md を直す'), ['README.md を直す', '[[README.md を直す]]', []])
})

test('一覧にないプロジェクトの名前（constructor など）は断る', async () => {
  const app = await serve()
  const before = readTree(app.root)
  for (const project of ['constructor', '__proto__', 'toString']) assert.deepEqual((await app.add({ project })).body.refuse, [{ key: 'polaris.add.project', params: {} }])
  assert.deepEqual(readTree(app.root), before)
})

test('日のノートの場所を計算できない書式なら、見つけたノートを出すだけにして、何も書かない', async () => {
  const format = 'YYYY/MMMM/YYYY-MM-DD'
  const app = await serve({ settings: { 'plugins/polaris-planner/data.json': { dailyFormat: format } } })
  const view = await app.view()
  assert.deepEqual([view.readOnly, view.daily.path, view.tasks.length], [{ key: 'polaris.readonly.format', params: { format } }, DAY, 4])
  const before = readTree(app.root)
  for (const answer of [await app.press(WRITE), await app.add({}), await app.add({ date: '2027-01-20' }), await app.make('2028')]) assert.equal(answer.status, 409)
  assert.deepEqual(readTree(app.root), before)
  await app.save(check(true))
  assert.equal(app.state(), 'これから')
})

// ---- 書いている間に、相手が変わった ----

test('競合で読み直したら、仕事でなくなった、しまった、繰り返しになったノートは書き換えない。仕事のままなら、変わったところを残して完了にする', async () => {
  const cases = [
    ['ただのメモ\n', 'polaris.done.gone'],
    [task().replace('  - task\n', '  - task\n  - archived\n'), 'polaris.done.gone'],
    [task('recurrence: FREQ=DAILY\n'), 'polaris.done.recurring'],
    [task('"recurrence": FREQ=DAILY\n'), 'polaris.done.recurring'],
    [task('メモ: 足した\n'), null],
  ]
  for (const [text, key] of cases) {
    const app = await serve()
    const day = app.read(DAY)
    duringWrite = once(() => app.write(WRITE, text))
    const { status, body } = await app.press(WRITE)
    duringWrite = null
    if (key) assert.deepEqual([status, body.key, app.read(WRITE), app.read(DAY)], [409, key, text, day])
    else assert.deepEqual([status, app.state(), propsOf(app.read(WRITE)).メモ, app.marks()], [200, '完了', '足した', 'xx'])
  }
  // 今日のノートを保存したあとにそろえるときも同じ。1回目の書き込みは今日のノートなので、タスクの書き込みまで待つ。
  for (const [text] of cases.slice(0, 4)) {
    const app = await serve()
    let left = 3
    duringWrite = () => { if ((left -= 1) === 0) app.write(WRITE, text) }
    await app.save(check(true))
    duringWrite = null
    assert.ok(left <= 0)
    assert.deepEqual([app.read(WRITE), app.marks()], [text, 'xx'])
  }
})

test('ノートを読んでいる間に、オフにした、見るだけになった、設定が読めなくなったら、始めの判定で書かない', async () => {
  const changes = [
    [(app) => app.link(false), ['polaris.done.off', 'polaris.add.off']],
    [(app) => app.write(`.obsidian/${MAIN}`, 'x'), ['polaris.readonly.version', 'polaris.readonly.version']],
    [(app) => app.write('.obsidian/plugins/polaris-planner/data.json', '{'), ['polaris.notice.unreadable', 'polaris.notice.unreadable']],
  ]
  const run = {
    finish: (app) => app.press(WRITE),
    add: (app) => app.add({}),
    later: (app) => app.add({ date: '2027-01-20' }),
    convert: (app) => app.add({ line: { due: '', date: '', done: false, body: '' } }),
    makeSheet: (app) => app.make('2027-W03'),
    calendar: (app) => app.request('POST', '/api/periodic/open', { period: 'weekly', date: '2027-01-18', now: NOW }),
  }
  for (const [change, keys] of changes) for (const [name, act] of Object.entries(run)) {
    let hook = null
    const app = await serve({ polarisOptions: { batch: 1, pause: async () => hook?.() } })
    let before = null
    hook = once(() => { change(app); before = readTree(app.root) })
    const { status, body } = await act(app)
    assert.ok(before, `${name}：待っている間に変えた`)
    assert.deepEqual([status, body.key ?? body.refuse?.[0].key], [409, keys[name === 'finish' ? 0 : 1]], name)
    assert.deepEqual(readTree(app.root), before, name)
  }
  assert.ok(fs.existsSync(path.join((await serve()).root, WEEK)))
})

// ---- チャットの Claude に、見るだけだと知らせる ----

test('GET /api/settings：連動がオンで、見るだけか止まっているときだけ、理由を errors に入れる。オフの答えは変えない', async () => {
  const cases = [
    [{}, null],
    [{ settings: { [MAIN]: 'x' } }, 'polaris.readonly.version'],
    [{ settings: { 'plugins/tasknotes/data.json': { fieldMapping: {} } } }, 'polaris.readonly.tasknotes'],
    [{ settings: { 'plugins/polaris-planner/data.json': '{' } }, 'polaris.notice.unreadable'],
    [{ polaris: false }, 'polaris.notice.gone'],
  ]
  for (const [options, key] of cases) {
    const app = await serve(options)
    const { active, readOnly, notices } = await app.view()
    const why = active ? readOnly : notices[0]
    assert.equal(why?.key ?? null, key)
    assert.deepEqual(await app.settings(), { settings: { polaris: { link: true } }, errors: key ? [t(why.key, why.params)] : [] })
    app.link(false)
    assert.deepEqual(await app.settings(), { settings: {}, errors: [] })
  }
})

test('設定画面の答え：見るだけのときだけ、理由（readOnly）を足す', async () => {
  const ask = async (options) => (await (await serve(options)).request('GET', `/api/polaris?installed=1&today=${TODAY}`)).body
  assert.equal('readOnly' in await ask({}), false)
  assert.deepEqual((await ask({ settings: { [MAIN]: 'x' } })).readOnly, { key: 'polaris.readonly.version', params: { version: '0.1.1' } })
})

// ---- 0時を過ぎたあと ----

test('0時を過ぎて前の日のノートに付けたチェックは、NoteDock ではタスクに写らない。本物は、付ける前のノートを見ていれば完了にする', async () => {
  const next = '2027-01-16'
  for (const seen of [true, false]) {
    const app = await serve()
    if (seen) await app.sync()
    const url = `/api/note?path=${encodeURIComponent(DAY)}`
    const note = (await app.request('GET', url)).body
    await app.request('PUT', url, { text: check(true)(note.text), baseHash: note.hash, today: next })
    assert.deepEqual([app.state(), app.marks()], ['これから', 'xx'])
    await app.sync(next)
    assert.equal(app.state(), 'これから', '開いたときに見るのは、新しい日のノートだけ')
    await app.sync(next, DAY)
    assert.equal(app.state(), seen ? '完了' : 'これから')
  }
})
