import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { LAYOUT_RECHECK_MS, dailyLayoutOf } from '../server/periodic.mjs'
import { buildNote } from '../src/periodic.mjs'
import { makeTempDir } from './tmp.mjs'

const NOW = '2026-11-08T07:30'

async function setup({ settings, files = {} } = {}) {
  const root = fs.realpathSync(makeTempDir('periodic-root-'))
  const aux = makeTempDir('periodic-aux-')
  const put = (rel, content) => {
    const full = path.join(root, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }
  for (const [rel, content] of Object.entries(files)) put(rel, content)
  const vaultDir = path.join(aux, 'vault')
  fs.mkdirSync(vaultDir, { recursive: true })
  if (settings !== undefined) fs.writeFileSync(path.join(vaultDir, 'settings.json'), typeof settings === 'string' ? settings : JSON.stringify(settings))
  const app = createApp({ root, port: 0, backupDir: aux, stateDir: aux, vaultDir, noToken: true })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  const post = async (body) => {
    const res = await fetch(`${base}/api/periodic/open`, { method: 'POST', headers: { 'x-note-editor': '1' }, body: JSON.stringify(body) })
    return { status: res.status, json: await res.json() }
  }
  const get = async (month) => {
    const res = await fetch(`${base}/api/periodic?month=${month}`)
    return { status: res.status, json: await res.json() }
  }
  const close = () => new Promise((r) => { server.closeAllConnections(); server.close(r) })
  return { root, vaultDir, post, get, close, put, base }
}

function listAll(dir, prefix = '') {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) out.push(...listAll(path.join(dir, e.name), `${prefix}${e.name}/`))
    else out.push(`${prefix}${e.name}`)
  }
  return out.sort()
}

const daily = { period: 'daily', date: '2026-11-08', now: NOW }

const P = { periodic: { root: '90_Periodic' } }

test('置き場を決めたVaultでは、年のフォルダーごと作り、ひな形なしでノートを作る', async () => {
  const t = await setup({ settings: P, files: { 'a.md': 'x' } })
  try {
    const r = await t.post(daily)
    assert.equal(r.status, 201)
    assert.deepEqual(r.json, { path: '90_Periodic/2026/Daily/11/2026-11-08.md', created: true })
    assert.equal(fs.readFileSync(path.join(t.root, r.json.path), 'utf8'), buildNote({ ...daily, template: '' }))
    const again = await t.post(daily)
    assert.deepEqual(again.json, { path: '90_Periodic/2026/Daily/11/2026-11-08.md', created: false })
  } finally { await t.close() }
})

test('決まった名前のひな形が置いてあっても、設定に書かなければ使わない', async () => {
  const t = await setup({ settings: P, files: { 'templates/daily-note.md': '# {{title}}\nSECRET\n' } })
  try {
    const r = await t.post(daily)
    assert.equal(fs.readFileSync(path.join(t.root, r.json.path), 'utf8'), buildNote({ ...daily, template: '' }))
  } finally { await t.close() }
})

test('ノートを作るとき、その年のQuarterly・Monthly・Weekly・Dailyのフォルダーをまとめて作る', async () => {
  const t = await setup({ settings: P, files: { 'a.md': 'x' } })
  try {
    const probe = await t.post({ ...daily, dryRun: true })
    assert.deepEqual(probe.json, { path: null, exists: false })
    assert.equal(fs.existsSync(path.join(t.root, '90_Periodic')), false)
    await t.post(daily)
    for (const sub of ['Quarterly', 'Monthly', 'Weekly', 'Daily']) {
      assert.equal(fs.statSync(path.join(t.root, '90_Periodic/2026', sub)).isDirectory(), true, sub)
    }
    // 週は、その週が入る年（ISO）のフォルダーに作る。2027-01-01は2026-W53。
    await t.post({ period: 'weekly', date: '2027-01-01', now: NOW })
    assert.equal(fs.existsSync(path.join(t.root, '90_Periodic/2026/Weekly/2026-W53.md')), true)
    assert.equal(fs.existsSync(path.join(t.root, '90_Periodic/2027')), false)
    await t.post({ period: 'yearly', date: '2027-01-01', now: NOW })
    for (const sub of ['Quarterly', 'Monthly', 'Weekly', 'Daily']) {
      assert.equal(fs.statSync(path.join(t.root, '90_Periodic/2027', sub)).isDirectory(), true, sub)
    }
    // ノートがもうあっても、足りないフォルダーは作る。
    fs.rmSync(path.join(t.root, '90_Periodic/2026/Monthly'), { recursive: true })
    const again = await t.post(daily)
    assert.equal(again.json.created, false)
    assert.equal(fs.statSync(path.join(t.root, '90_Periodic/2026/Monthly')).isDirectory(), true)
  } finally { await t.close() }
})

test('ひな形を書いていない種類は、上の期間へのリンクだけのノートを作る', async () => {
  const t = await setup({ settings: P, files: { 'a.md': 'x' } })
  try {
    const r = await t.post({ period: 'weekly', date: '2026-11-04', now: NOW })
    assert.equal(r.status, 201)
    assert.equal(r.json.path, '90_Periodic/2026/Weekly/2026-W45.md')
    assert.equal(fs.readFileSync(path.join(t.root, r.json.path), 'utf8'), buildNote({ period: 'weekly', date: '2026-11-04', now: NOW, template: '' }))
  } finally { await t.close() }
})

test('設定がない・おかしいときは、置き場なしとして作らない', async () => {
  const cases = [
    ['ファイルなし', {}],
    ['JSON壊れ', { settings: '{oops' }],
    ['root: ..', { settings: { periodic: { root: '../out' } } }],
    ['root: 隠し', { settings: { periodic: { root: '.hidden' } } }],
    ['rootなし', { settings: { periodic: {} } }],
  ]
  for (const [label, opts] of cases) {
    const t = await setup({ files: { 'a.md': 'x' }, ...opts })
    try {
      const r = await t.post(daily)
      assert.equal(r.status, 409, label)
      assert.deepEqual(r.json, { error: 'no-periodic-root' }, label)
      assert.deepEqual((await t.get('2026-11')).json, { disabled: true }, label)
      assert.deepEqual(listAll(t.root), ['a.md'], label)
    } finally { await t.close() }
  }
})

test('Vaultの中の古い設定ファイル（.note-editor/periodic.json）は読まない', async () => {
  const t = await setup({ files: { '.note-editor/periodic.json': JSON.stringify({ root: 'Periodic' }) } })
  try {
    assert.deepEqual((await t.get('2026-11')).json, { disabled: true })
    assert.equal((await t.post(daily)).status, 409)
  } finally { await t.close() }
})

test('ひな形からデイリーノートを作り、もう一度押すと開くだけ', async () => {
  const template = '---\ntags: [daily]\n---\n# {{title}}\n{{date}} {{time}}\n'
  const t = await setup({ settings: { periodic: { root: 'Periodic/', templates: { daily: 'Templates/daily.md' } } }, files: { 'Templates/daily.md': template } })
  try {
    const first = await t.post(daily)
    assert.equal(first.status, 201)
    assert.equal(first.json.created, true)
    assert.equal(first.json.path, 'Periodic/2026/Daily/11/2026-11-08.md')
    const file = path.join(t.root, first.json.path)
    const text = fs.readFileSync(file, 'utf8')
    assert.equal(text, buildNote({ ...daily, template }))
    fs.appendFileSync(file, '追記\n')
    const second = await t.post(daily)
    assert.equal(second.status, 200)
    assert.equal(second.json.created, false)
    assert.equal(fs.readFileSync(file, 'utf8'), text + '追記\n')
  } finally { await t.close() }
})

test('同時に2回押しても1つしか作らない', async () => {
  const t = await setup({ settings: { periodic: { root: 'Periodic' } } })
  try {
    const [a, b] = await Promise.all([t.post(daily), t.post(daily)])
    assert.equal(a.json.path, b.json.path)
    assert.deepEqual([a.json.created, b.json.created].sort(), [false, true])
    assert.deepEqual(listAll(t.root).filter((f) => f.startsWith('Periodic')), ['Periodic/2026/Daily/11/2026-11-08.md'])
  } finally { await t.close() }
})

// ---- デイリーノートの置き方と、前の場所（0.1.14、A-004 log-048） ----

const FLAT = { periodic: { root: '90_Periodic', dailyLayout: 'flat' } }
const dayOf = (date) => ({ period: 'daily', date, now: NOW })

test('既定の形では、月のフォルダー（2けたの月）に作る。月の境目と月末も', async () => {
  const t = await setup({ settings: P, files: { 'a.md': 'x' } })
  try {
    for (const [date, want] of [
      ['2027-01-01', '90_Periodic/2027/Daily/01/2027-01-01.md'],
      ['2026-12-31', '90_Periodic/2026/Daily/12/2026-12-31.md'],
      ['2026-11-30', '90_Periodic/2026/Daily/11/2026-11-30.md'],
      ['2024-02-29', '90_Periodic/2024/Daily/02/2024-02-29.md'],
    ]) {
      const r = await t.post(dayOf(date))
      assert.deepEqual(r.json, { path: want, created: true }, date)
    }
    // 年のフォルダー（Quarterly・Monthly・Weekly）は年の直下にでき、Daily の中にはできない。
    for (const sub of ['Quarterly', 'Monthly', 'Weekly']) assert.equal(fs.existsSync(path.join(t.root, '90_Periodic/2027/Daily', sub)), false, sub)
    assert.equal(fs.statSync(path.join(t.root, '90_Periodic/2027/Quarterly')).isDirectory(), true)
  } finally { await t.close() }
})

test('既定の形で、月のフォルダーになく前の場所（年/Daily/）にあれば、前の場所のノートを開き、新しく作らない', async () => {
  const old = '90_Periodic/2026/Daily/2026-12-01.md'
  const t = await setup({ settings: P, files: { [old]: '前の場所\n', '90_Periodic/2026/Daily/12/2026-12-02.md': '月のフォルダー\n', '90_Periodic/2026-12-03.md': '直下\n' } })
  try {
    const probe = await t.post({ ...dayOf('2026-12-01'), dryRun: true })
    assert.deepEqual(probe.json, { path: old, exists: true })
    const r = await t.post(dayOf('2026-12-01'))
    assert.deepEqual(r.json, { path: old, created: false })
    assert.equal(fs.existsSync(path.join(t.root, '90_Periodic/2026/Daily/12/2026-12-01.md')), false)
    assert.equal(fs.readFileSync(path.join(t.root, old), 'utf8'), '前の場所\n')
    // 直下に置いたノートも見つける。
    assert.deepEqual((await t.post(dayOf('2026-12-03'))).json, { path: '90_Periodic/2026-12-03.md', created: false })
    // カレンダーの「ノートがある日」の印は、3つの場所のどれにあっても付く。
    const month = await t.get('2026-12')
    assert.deepEqual(month.json.days, ['2026-12-01', '2026-12-02', '2026-12-03'])
    // 置き方も返す（設定画面の説明が使う）。
    assert.equal(month.json.dailyLayout, 'nested')
  } finally { await t.close() }
})

test('同じ日のノートが2か所にあれば、選んでいる形の場所を開く', async () => {
  const files = { '90_Periodic/2026/Daily/12/2026-12-10.md': 'm', '90_Periodic/2026/Daily/2026-12-10.md': 'o', '90_Periodic/2026-12-10.md': 'f' }
  const a = await setup({ settings: P, files })
  try {
    assert.equal((await a.post(dayOf('2026-12-10'))).json.path, '90_Periodic/2026/Daily/12/2026-12-10.md')
  } finally { await a.close() }
  const b = await setup({ settings: FLAT, files })
  try {
    assert.equal((await b.post(dayOf('2026-12-10'))).json.path, '90_Periodic/2026-12-10.md')
  } finally { await b.close() }
  // 月のフォルダーがなければ、前の場所を直下より先に見る。
  const c = await setup({ settings: P, files: { '90_Periodic/2026/Daily/2026-12-10.md': 'o', '90_Periodic/2026-12-10.md': 'f' } })
  try {
    assert.equal((await c.post(dayOf('2026-12-10'))).json.path, '90_Periodic/2026/Daily/2026-12-10.md')
  } finally { await c.close() }
})

test('直下に並べる形では、デイリーノートを直下に作り、年のフォルダーを作らない。週のノートはそのフォルダーだけ作る', async () => {
  const t = await setup({ settings: FLAT, files: { 'a.md': 'x' } })
  try {
    const r = await t.post(dayOf('2026-12-31'))
    assert.deepEqual(r.json, { path: '90_Periodic/2026-12-31.md', created: true })
    assert.deepEqual(listAll(path.join(t.root, '90_Periodic')), ['2026-12-31.md'])
    const w = await t.post({ period: 'weekly', date: '2026-12-10', now: NOW })
    assert.deepEqual(w.json, { path: '90_Periodic/2026/Weekly/2026-W50.md', created: true })
    assert.deepEqual(fs.readdirSync(path.join(t.root, '90_Periodic/2026')), ['Weekly'])
    // 先頭の行の上の期間へのリンクは、置き方に関係なく今のとおり入る。
    assert.equal(fs.readFileSync(path.join(t.root, r.json.path), 'utf8'), buildNote({ ...dayOf('2026-12-31'), template: '' }))
    assert.ok(fs.readFileSync(path.join(t.root, r.json.path), 'utf8').startsWith('[[2026-W53]] [[2026-12]] [[2026-Q4]] [[2026]]'))
    // 年と月のフォルダーにあるノートは、直下の形でも見つけて開き、直下に作らない。年のフォルダーも足さない。
    const u = await setup({ settings: FLAT, files: { '90_Periodic/2026/Daily/12/2026-12-01.md': 'm', '90_Periodic/2026/Daily/2026-12-02.md': 'o' } })
    try {
      assert.deepEqual((await u.post(dayOf('2026-12-01'))).json, { path: '90_Periodic/2026/Daily/12/2026-12-01.md', created: false })
      assert.deepEqual((await u.post(dayOf('2026-12-02'))).json, { path: '90_Periodic/2026/Daily/2026-12-02.md', created: false })
      assert.deepEqual(fs.readdirSync(path.join(u.root, '90_Periodic/2026')), ['Daily'])
      assert.deepEqual((await u.get('2026-12')).json.days, ['2026-12-01', '2026-12-02'])
      assert.equal((await u.get('2026-12')).json.dailyLayout, 'flat')
    } finally { await u.close() }
  } finally { await t.close() }
})

// ---- 置き方が決まっていないときは、置き場の中を見て決める（0.1.14、A-004 log-048 の6回目） ----

const D = { periodic: { root: 'Daily' } }
const layoutOf = async (t) => (await t.get('2026-12')).json.dailyLayout

test('置き方の値がなく、置き場のすぐ中に日付のノートがあり <年>/Daily がなければ、直下の形にする（Obsidian の並び）', async () => {
  const t = await setup({ settings: D, files: { 'Daily/2026-12-09.md': 'obsidian' } })
  try {
    assert.equal(await layoutOf(t), 'flat')
    const r = await t.post(dayOf('2026-12-10'))
    assert.deepEqual(r.json, { path: 'Daily/2026-12-10.md', created: true })
    assert.deepEqual(listAll(path.join(t.root, 'Daily')), ['2026-12-09.md', '2026-12-10.md'])
    // 設定の口も、実際に使う置き方を添える。settings.json には書かない。
    const s = await fetch(t.base + '/api/settings', { headers: { 'x-note-editor': '1' } }).then((x) => x.json())
    assert.equal(s.dailyLayoutInUse, 'flat')
    assert.deepEqual(s.settings, D)
    const put = await fetch(t.base + '/api/settings', { method: 'PUT', headers: { 'x-note-editor': '1' }, body: JSON.stringify({ attachmentDir: 'img' }) }).then((x) => x.json())
    assert.equal(put.dailyLayoutInUse, 'flat')
    assert.equal(put.settings.periodic.dailyLayout, undefined)
  } finally { await t.close() }
})

test('置き方の値がなく、すぐ中に日付のノートが0件なら、年と月の形にする', async () => {
  for (const files of [{ 'a.md': 'x' }, { 'Daily/memo.md': 'x' }, { 'Daily/2026-02-30.md': 'ありえない日' }, { 'Daily/sub/2026-12-09.md': '下のフォルダー' }]) {
    const t = await setup({ settings: D, files })
    try {
      assert.equal(await layoutOf(t), 'nested', JSON.stringify(files))
      assert.equal((await t.post(dayOf('2026-12-10'))).json.path, 'Daily/2026/Daily/12/2026-12-10.md', JSON.stringify(files))
    } finally { await t.close() }
  }
})

test('置き方の値がなく、すぐ中に日付のノートがあっても、どこかの年に <年>/Daily があれば、年と月の形にする', async () => {
  const t = await setup({ settings: D, files: { 'Daily/2026-12-09.md': 'x', 'Daily/2025/Daily/2025-12-31.md': 'y' } })
  try {
    assert.equal(await layoutOf(t), 'nested')
    assert.equal((await t.post(dayOf('2026-12-10'))).json.path, 'Daily/2026/Daily/12/2026-12-10.md')
  } finally { await t.close() }
  // 年のフォルダーがあっても、Daily がなければ（週のノートだけ）直下の形のまま。
  const u = await setup({ settings: D, files: { 'Daily/2026-12-09.md': 'x', 'Daily/2026/Weekly/2026-W50.md': 'w' } })
  try {
    assert.equal(await layoutOf(u), 'flat')
  } finally { await u.close() }
})

test('置き方を settings.json に決めてあれば、置き場の中に関係なくその値に従う', async () => {
  const a = await setup({ settings: { periodic: { root: 'Daily', dailyLayout: 'nested' } }, files: { 'Daily/2026-12-09.md': 'x' } })
  try {
    assert.equal(await layoutOf(a), 'nested')
    assert.equal((await a.post(dayOf('2026-12-10'))).json.path, 'Daily/2026/Daily/12/2026-12-10.md')
  } finally { await a.close() }
  const b = await setup({ settings: { periodic: { root: 'Daily', dailyLayout: 'flat' } }, files: { 'Daily/2026/Daily/12/2026-12-01.md': 'x' } })
  try {
    assert.equal(await layoutOf(b), 'flat')
    assert.equal((await b.post(dayOf('2026-12-10'))).json.path, 'Daily/2026-12-10.md')
  } finally { await b.close() }
})

test('更新時刻が同じでも、覚えてから LAYOUT_RECHECK_MS たったら置き場を読み直す（時刻を秒の単位でしか記録しないファイルシステムのため）', () => {
  const root = fs.realpathSync(makeTempDir('periodic-recheck-'))
  const dir = path.join(root, 'Daily')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'memo.md'), 'x')
  // 置き場の更新時刻を決まった値にそろえる（中が変わっても、同じ時刻に戻せるように）。
  const fixed = new Date('2026-12-10T00:00:00Z')
  fs.utimesSync(dir, fixed, fixed)
  const settings = { root: 'Daily', dailyLayout: null }
  const t0 = 1_000_000
  assert.equal(dailyLayoutOf(root, settings, t0), 'nested')
  // 同じ秒のうちに日付のノートが増えた：更新時刻は前と同じ。
  fs.writeFileSync(path.join(dir, '2026-12-09.md'), 'x')
  fs.utimesSync(dir, fixed, fixed)
  assert.equal(dailyLayoutOf(root, settings, t0 + 1000), 'nested')
  assert.equal(dailyLayoutOf(root, settings, t0 + LAYOUT_RECHECK_MS - 1), 'nested')
  assert.equal(dailyLayoutOf(root, settings, t0 + LAYOUT_RECHECK_MS), 'flat')
  assert.equal(LAYOUT_RECHECK_MS, 60_000)
})

test('時計が過去へ戻ったときも、覚えていた置き方を読み直す。読み直したあとは、その時刻からまた覚える', () => {
  const root = fs.realpathSync(makeTempDir('periodic-clock-'))
  const dir = path.join(root, 'Daily')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'memo.md'), 'x')
  const fixed = new Date('2026-12-10T00:00:00Z')
  fs.utimesSync(dir, fixed, fixed)
  const settings = { root: 'Daily', dailyLayout: null }
  const t0 = 10_000_000
  assert.equal(dailyLayoutOf(root, settings, t0), 'nested')
  // 更新時刻を変えずに日付のノートを足し、時計を 1ms 戻す。
  fs.writeFileSync(path.join(dir, '2026-12-09.md'), 'x')
  fs.utimesSync(dir, fixed, fixed)
  assert.equal(dailyLayoutOf(root, settings, t0 - 1), 'flat')
  // 読み直したあとは、その時刻から覚える（毎回は読み直さない）。
  fs.mkdirSync(path.join(dir, '2026'))
  fs.mkdirSync(path.join(dir, '2026', 'Daily'))
  fs.utimesSync(dir, fixed, fixed)
  assert.equal(dailyLayoutOf(root, settings, t0 - 1), 'flat')
  assert.equal(dailyLayoutOf(root, settings, t0 + 1000), 'flat')
  // 1時間戻したときも読み直す。
  assert.equal(dailyLayoutOf(root, settings, t0 - 3_600_000), 'nested')
})

test('置き場の中が変わったら、覚えていた置き方を読み直す', async () => {
  const t = await setup({ settings: D, files: { 'Daily/memo.md': 'x' } })
  try {
    assert.equal(await layoutOf(t), 'nested')
    // すぐ中に日付のノートが増えた（置き場のフォルダーの更新時刻が変わる）。
    t.put('Daily/2026-12-09.md', 'x')
    assert.equal(await layoutOf(t), 'flat')
    // 年のフォルダーの中に Daily ができた（年のフォルダーの更新時刻が変わる）。先に年のフォルダーだけを作って覚えさせる。
    fs.mkdirSync(path.join(t.root, 'Daily/2026/Weekly'), { recursive: true })
    assert.equal(await layoutOf(t), 'flat')
    fs.mkdirSync(path.join(t.root, 'Daily/2026/Daily'))
    assert.equal(await layoutOf(t), 'nested')
  } finally { await t.close() }
})

// あるかどうかは決まった場所だけで見る。ほかの場所の同じ名前は探さない（2026-11-08、本人の指定）。
test('ほかの場所に同じ名前のノートがあっても、決まった場所だけを見て作る', async () => {
  const files = { 'archives/a/2026-W23.md': 'a', 'archives/b/2026-W23.md': 'b', 'notes/2026-W23.md': 'c', 'test-copies/x/2026-W23.md': 'copy' }
  const t = await setup({ settings: { periodic: { root: 'Periodic' } }, files })
  try {
    const r = await t.post({ period: 'weekly', date: '2026-06-03', now: NOW })
    assert.equal(r.status, 201)
    assert.deepEqual(r.json, { path: 'Periodic/2026/Weekly/2026-W23.md', created: true })
    for (const [rel, text] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(t.root, rel), 'utf8'), text)
  } finally { await t.close() }
})

test('ひな形が見つからなければ作らない', async () => {
  const t = await setup({ settings: { periodic: { root: 'Periodic', templates: { daily: 'Templates/none.md' } } } })
  try {
    const r = await t.post(daily)
    assert.equal(r.status, 409)
    assert.equal(r.json.error, 'bad-settings')
    assert.deepEqual(listAll(t.root).filter((f) => f.startsWith('Periodic')), [])
  } finally { await t.close() }
})

test('書き方がおかしい依頼は受け付けない', async () => {
  const t = await setup({ settings: { periodic: { root: 'Periodic' } } })
  try {
    for (const body of [
      { ...daily, period: 'daily2' },
      { ...daily, date: '2026-02-30' },
      { ...daily, now: '2026-11-08 07:30' },
      { ...daily, now: '2026-11-08T25:30' },
    ]) {
      assert.equal((await t.post(body)).status, 400, JSON.stringify(body))
    }
    assert.equal((await t.get('2026-1')).status, 400)
    assert.equal((await t.get('2026-13')).status, 400)
    assert.deepEqual(listAll(t.root).filter((f) => f.startsWith('Periodic')), [])
  } finally { await t.close() }
})

test('月のカレンダーにノートの有無を知らせ、何も書き込まない', async () => {
  const t = await setup({ settings: { periodic: { root: 'Periodic' } }, files: { 'archives/2026-11-03.md': 'other' } })
  try {
    await t.post(daily)
    await t.post({ period: 'weekly', date: '2026-11-04', now: NOW })
    await t.post({ period: 'monthly', date: '2026-11-01', now: NOW })
    const before = listAll(t.root)
    const r = await t.get('2026-11')
    assert.equal(r.status, 200)
    assert.deepEqual(r.json, { periodicRoot: 'Periodic', dailyLayout: 'nested', days: ['2026-11-08'], weeks: ['2026-W45'], month: true, quarter: false, year: false })
    assert.deepEqual(listAll(t.root), before)
  } finally { await t.close() }
})

test('dryRunは何も書かずに、あるかどうかだけ答える', async () => {
  const t = await setup({ settings: { periodic: { root: 'Periodic' } }, files: { 'Periodic/2026/Daily/2026-11-08.md': 'x', 'archives/2026-W23.md': 'old' } })
  try {
    const before = listAll(t.root)
    const own = await t.post({ ...daily, dryRun: true })
    assert.equal(own.status, 200)
    assert.deepEqual(own.json, { path: 'Periodic/2026/Daily/2026-11-08.md', exists: true })
    const same = await t.post({ period: 'weekly', date: '2026-06-03', now: NOW, dryRun: true })
    assert.equal(same.status, 200)
    assert.deepEqual(same.json, { path: null, exists: false })
    const none = await t.post({ period: 'daily', date: '2026-11-09', now: NOW, dryRun: true })
    assert.equal(none.status, 200)
    assert.deepEqual(none.json, { path: null, exists: false })
    assert.deepEqual(listAll(t.root), before)
  } finally { await t.close() }
})

test('置き場だけ決めたVaultでもdryRunは何も書かずに答える', async () => {
  const t = await setup({ settings: P, files: { 'a.md': 'x' } })
  try {
    const r = await t.post({ ...daily, dryRun: true })
    assert.equal(r.status, 200)
    assert.deepEqual(r.json, { path: null, exists: false })
    assert.deepEqual(listAll(t.root), ['a.md'])
  } finally { await t.close() }
})
