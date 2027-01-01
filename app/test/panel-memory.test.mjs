// 右の列を隠したかと、パネルのボタンのオンとオフを、サーバーに覚える（A-004 log-098）。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { readPanels, writePanels } from '../server/panels.mjs'
import { PANEL_KEYS, checkPanels, createPanelMemory, savedPanels } from '../src/panel-memory.mjs'
import { panelKey } from '../src/periodic.mjs'
import { makeTempDir } from './tmp.mjs'

const ALL = Object.fromEntries(PANEL_KEYS.map((key, i) => [key, [i % 2 === 0, 1_800_000_000_000 + i]]))

test('記録：変えた項目だけを差し替え、ほかの項目は残す。null（消した）も覚える', () => {
  const dir = path.join(makeTempDir('panels-'), 'vaults', 'v1')
  assert.deepEqual(readPanels(dir), {})
  writePanels(dir, { 'side-off': [true, 1] })
  writePanels(dir, { 'tasks-shown': [false, 2] })
  assert.deepEqual(readPanels(dir), { 'side-off': [true, 1], 'tasks-shown': [false, 2] })
  writePanels(dir, { 'side-off': [null, 3] })
  assert.deepEqual(readPanels(dir), { 'side-off': [null, 3], 'tasks-shown': [false, 2] })
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(dir, 'panels.json')).mode & 0o777, 0o600)
})

test('記録：遅れて届いた古い操作と、引き継ぐ値（時刻0）は、覚えている項目を変えない。まだない項目は足す', () => {
  const dir = makeTempDir('panels-')
  writePanels(dir, { 'tasks-shown': [false, 5], 'calendar-shown:no-root': [null, 5] })
  writePanels(dir, { 'tasks-shown': [true, 4], 'calendar-shown:no-root': [true, 0], 'files-shown': [false, 0] })
  assert.deepEqual(readPanels(dir), { 'tasks-shown': [false, 5], 'calendar-shown:no-root': [null, 5], 'files-shown': [false, 0] })
  writePanels(dir, { 'tasks-shown': [true, 6], 'files-shown': [true, 1] })
  assert.deepEqual(readPanels(dir), { 'tasks-shown': [true, 6], 'calendar-shown:no-root': [null, 5], 'files-shown': [true, 1] })
})

test('記録：ファイルが壊れている・形が違うときは空として読み、次に変えたときに書き直す', () => {
  const dir = makeTempDir('panels-')
  const file = path.join(dir, 'panels.json')
  for (const text of ['{broken', 'null', '[]', '{"panels":3}', '{"panels":{"side-off":["<script>",1],"tags-shown":true,"other":[true,1]}}']) {
    fs.writeFileSync(file, text)
    assert.deepEqual(readPanels(dir), {}, text)
  }
  writePanels(dir, { 'tags-shown': [true, 1] })
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { panels: { 'tags-shown': [true, 1] } })
})

test('記録：読めないときは、画面には空を返し、書き直しはしない', { skip: process.platform === 'win32' || process.getuid() === 0 }, () => {
  const dir = makeTempDir('panels-')
  const file = path.join(dir, 'panels.json')
  writePanels(dir, { 'tasks-shown': [false, 1] })
  fs.chmodSync(file, 0)
  assert.deepEqual(readPanels(dir), {})
  assert.throws(() => writePanels(dir, { 'side-off': [true, 2] }), { code: 'EACCES' })
  fs.chmodSync(file, 0o600)
  assert.deepEqual(readPanels(dir), { 'tasks-shown': [false, 1] })
})

test('形：知らない項目と、[true・false・null, 時刻] でない値は通さない', () => {
  assert.equal(checkPanels(ALL), true)
  assert.equal(checkPanels({ 'side-off': [null, 0] }), true)
  for (const bad of [undefined, null, 3, [], {}, { other: [true, 1] }, { 'side-off': [true, 1], x: [true, 1] }]) assert.equal(checkPanels(bad), false, JSON.stringify(bad))
  for (const bad of [true, null, 'ab', [], [true], ['true', 1], [1, 1], [true, '1'], [true, -1], [true, 1.5], [true, null], [true, 1, 2], { 0: true, 1: 1 }]) {
    assert.equal(checkPanels({ 'side-off': bad }), false, JSON.stringify(bad))
  }
  // 置き場が決まっていないあいだの分も、別の項目として覚えられる。
  for (const key of ['calendar-shown', 'timeline-shown']) for (const noRoot of [false, true]) assert.ok(PANEL_KEYS.includes(panelKey(key, noRoot)))
  assert.deepEqual(savedPanels(JSON.stringify(ALL)), ALL)
  for (const bad of [undefined, '', '{broken', 'null', '{"other":[true,1]}']) assert.deepEqual(savedPanels(bad), {})
})

async function start(vaultDir, { noToken = true } = {}) {
  const stateDir = path.dirname(path.dirname(vaultDir))
  const root = fs.realpathSync(makeTempDir('panels-root-'))
  const app = createApp({ root, port: 0, backupDir: path.join(stateDir, 'backups'), stateDir, vaultDir, noToken })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  const put = (body, headers = {}) => fetch(`${base}/api/panels`, {
    method: 'PUT',
    headers: { 'x-note-editor': '1', 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  }).then((res) => res.status)
  const html = async (url = '/') => (await (await fetch(`${base}${url}`)).text()).match(/<body[^>]*>/)[0]
  const stop = () => new Promise((resolve) => {
    server.closeAllConnections()
    server.close(resolve)
  })
  return { base, put, html, stop }
}

test('API：PUT で覚え、サーバーを作り直しても、index.html の <body data-panels> で返す', async () => {
  const vaultDir = path.join(makeTempDir('panels-state-'), 'vaults', 'v1')
  const first = await start(vaultDir)
  try {
    assert.match(await first.html(), /^<body data-vault="[0-9a-f]{16}" data-panels='\{\}'>$/)
    assert.equal(await first.put({ panels: ALL }), 200)
    assert.equal(await first.put({ panels: { 'side-off': [false, ALL['side-off'][1] + 1] } }), 200)
    assert.equal(await first.put({ panels: ALL }), 200)
  } finally {
    await first.stop()
  }
  const second = await start(vaultDir)
  try {
    // 「戻る」で開いたときに古い値が使われないように、index.html だけはブラウザーに残さない。
    const cacheOf = async (url) => (await fetch(`${second.base}${url}`)).headers.get('cache-control')
    assert.deepEqual(await Promise.all(['/', '/index.html', '/assets/main.js'].map(cacheOf)), ['no-store', 'no-store', 'no-cache'])
    const text = (await second.html('/?note=a.md')).match(/ data-panels='([^']*)'/)[1]
    assert.deepEqual(savedPanels(text), { ...ALL, 'side-off': [false, ALL['side-off'][1] + 1] })
    // 手で書き換えた中身は、決まった項目と値のほかは画面に出さない。
    fs.writeFileSync(path.join(vaultDir, 'panels.json'), JSON.stringify({ panels: { 'side-off': ["'><script>", 1], "x'>": [true, 1] } }))
    assert.match(await second.html(), / data-panels='\{\}'>$/)
  } finally {
    await second.stop()
  }
})

test('API：形の違う中身と大きすぎる中身は断り、覚えを変えない。鍵のない要求と、ほかのサイトからの要求も断る', async () => {
  const vaultDir = path.join(makeTempDir('panels-state-'), 'vaults', 'v1')
  const first = { 'side-off': [true, 1] }
  const next = { panels: { 'side-off': [false, 2] } }
  const open = await start(vaultDir)
  try {
    await open.put({ panels: first })
    for (const bad of ['{broken', null, {}, { panels: { other: [true, 2] } }, { panels: { 'side-off': false } }]) assert.equal(await open.put(bad), 400, JSON.stringify(bad))
    assert.notEqual(await open.put({ ...next, pad: 'x'.repeat(2000) }).catch(() => 413), 200)
    assert.equal(await open.put(next, { 'x-note-root': 'other' }), 412)
    assert.equal(await open.put(next, { origin: 'http://example.com' }), 403)
    assert.equal(await open.put(next, { 'x-note-editor': '0' }), 403)
    assert.deepEqual(readPanels(vaultDir), first)
  } finally {
    await open.stop()
  }
  const locked = await start(vaultDir, { noToken: false })
  try {
    assert.equal(await locked.put(next), 401)
    assert.deepEqual(readPanels(vaultDir), first)
  } finally {
    await locked.stop()
  }
})

// 画面の側。map（localStorage）を渡すと、同じ保存領域の別の窓・読み込み直しになる。send の答えは、試験が順に返す。
function fake({ map = new Map(), saved = {}, vault = 'v1', at = 100 } = {}) {
  const storage = { get: (key, fallback = null) => map.get(key) ?? fallback, set: (key, value) => map.set(key, value), remove: (key) => map.delete(key) }
  const sent = []
  const timers = new Map()
  const waits = []
  const clock = { at }
  let ids = 0
  const memory = createPanelMemory({
    storage,
    saved,
    vault,
    send: (body) => new Promise((resolve, reject) => sent.push({ body, ok: (status = 200) => resolve({ status }), fail: () => reject(new Error('offline')) })),
    now: () => clock.at,
    later: (run, ms) => { timers.set(++ids, run); waits.push(ms); return ids },
    cancel: (id) => timers.delete(id),
  })
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  const bodies = () => sent.map((item) => item.body.panels)
  // 読む側が見る値（localStorage の項目の名前）だけ。
  const shown = () => Object.fromEntries(PANEL_KEYS.filter((key) => map.has(key)).map((key) => [key, map.get(key)]))
  return { map, memory, sent, bodies, timers, waits, clock, settle, shown }
}

test('画面：起動したときに、サーバーの値を、時刻のない古い localStorage より先に使い、消した項目は消す', () => {
  const map = new Map(Object.entries({ 'side-off': false, 'calendar-shown:no-root': true }))
  const { memory, shown, sent } = fake({ map, saved: { 'side-off': [true, 5], 'calendar-shown:no-root': [null, 5], 'tasks-shown': [false, 5] } })
  assert.deepEqual(shown(), { 'side-off': true, 'tasks-shown': false })
  memory.start()
  assert.equal(sent.length, 0)
})

test('画面：サーバーに覚えがなく localStorage にだけある項目を、start のあとに時刻0で引き継ぐ。失敗したら送り直す', async () => {
  const map = new Map(Object.entries({ 'side-off': true, 'tasks-shown': false, 'chat-folded': true }))
  const { memory, sent, bodies, timers, settle, shown } = fake({ map, saved: { 'tasks-shown': [true, 5] } })
  assert.equal(sent.length, 0)
  memory.start()
  assert.deepEqual(bodies(), [{ 'side-off': [true, 0] }])
  assert.deepEqual(shown(), { 'side-off': true, 'tasks-shown': true })
  sent[0].fail()
  await settle()
  ;[...timers.values()][0]()
  assert.deepEqual(bodies()[1], { 'side-off': [true, 0] })
  const none = fake()
  none.memory.start()
  assert.equal(none.sent.length, 0)
  assert.equal(none.map.size, 0)
})

test('画面：start の前に変えた項目は、localStorage にはすぐ書き、サーバーへは start のあとに送る。start を呼ばなければ送らない', async () => {
  const { memory, bodies, shown, settle } = fake({ saved: { 'side-off': [true, 5] } })
  memory.set('side-off', false)
  memory.remove('calendar-shown:no-root')
  await settle()
  memory.flush()
  assert.deepEqual(shown(), { 'side-off': false })
  assert.deepEqual(bodies(), [])
  memory.start()
  assert.deepEqual(bodies(), [{ 'side-off': [false, 100], 'calendar-shown:no-root': [null, 100] }])
})

test('画面：1回の操作で変わる項目はまとめて送り、前の答えを待たずに次を送る。変えていない項目は送らない', async () => {
  const { memory, bodies, settle, clock } = fake({ saved: { 'files-shown': [true, 5] } })
  memory.start()
  memory.set('side-off', false)
  memory.set('tags-shown', true)
  await settle()
  assert.deepEqual(bodies(), [{ 'side-off': [false, 100], 'tags-shown': [true, 100] }])
  clock.at = 101
  memory.set('tags-shown', false)
  await settle()
  assert.deepEqual(bodies()[1], { 'tags-shown': [false, 101] })
})

test('画面：同じ時刻に続けて変えても、時計が戻っても、あとの操作のほうが新しくなる', async () => {
  const { memory, bodies, settle, clock } = fake({ saved: { 'side-off': [true, 500] } })
  memory.start()
  memory.set('side-off', false)
  await settle()
  clock.at = 50
  memory.set('side-off', true)
  await settle()
  assert.deepEqual(bodies(), [{ 'side-off': [false, 501] }, { 'side-off': [true, 502] }])
})

test('画面：つながらない・500番台なら送り直す。間を倍に広げて60秒で止め、次に押したら3秒に戻す。新しい操作のほうを残す', async () => {
  const { memory, sent, bodies, timers, waits, clock, settle } = fake()
  memory.start()
  memory.set('side-off', true)
  await settle()
  clock.at = 200
  memory.set('side-off', false)
  memory.set('tags-shown', true)
  await settle()
  // あとの分が先に失敗しても、前の分で上書きしない。送り直しの予約は1つだけ。
  sent[1].ok(500)
  await settle()
  sent[0].fail()
  await settle()
  assert.equal(timers.size, 1)
  const run = () => { const [[id, call]] = timers; timers.delete(id); call() }
  run()
  assert.deepEqual(bodies()[2], { 'side-off': [false, 200], 'tags-shown': [true, 200] })
  for (let i = 2; i < 7; i += 1) {
    sent[i].ok(503)
    await settle()
    run()
  }
  assert.deepEqual(waits, [3000, 6000, 12000, 24000, 48000, 60000, 60000])
  memory.set('side-off', true)
  await settle()
  sent[7].ok()
  await settle()
  assert.equal(timers.size, 0)
  sent[8].fail()
  await settle()
  assert.equal(waits.at(-1), 3000)
  // 画面を閉じるときは、予約を待たずに送る（main.mjs の pagehide）。
  memory.flush()
  assert.equal(timers.size, 0)
  assert.deepEqual(bodies()[9], bodies()[8])
})

test('画面：断られた（400番台。古い版のサーバーの 404 など）項目は送り直さず、次に変えた項目だけを送る', async () => {
  for (const status of [400, 404]) {
    const { memory, sent, bodies, timers, settle } = fake()
    memory.start()
    memory.set('side-off', true)
    await settle()
    sent[0].ok(status)
    await settle()
    assert.equal(timers.size, 0)
    memory.set('files-shown', false)
    await settle()
    assert.deepEqual(Object.keys(bodies()[1]), ['files-shown'])
  }
})

test('画面：届く前に読み込み直しても、押した分を使って送る。あとからほかの所で変えた項目は、そちらを使って送らない', async () => {
  const first = fake({ saved: { 'side-off': [true, 5], 'tags-shown': [true, 5] } })
  first.memory.start()
  first.memory.set('side-off', false)
  first.memory.set('tags-shown', false)
  await first.settle()
  const again = fake({ map: first.map, saved: { 'side-off': [true, 5], 'tags-shown': [true, 300] } })
  assert.deepEqual(again.shown(), { 'side-off': false, 'tags-shown': true })
  again.memory.start()
  assert.deepEqual(again.bodies(), [{ 'side-off': [false, 100] }])
  // サーバーに届いていれば、もう送らない。
  const done = fake({ map: first.map, saved: { 'side-off': [false, 100], 'tags-shown': [true, 300] } })
  done.memory.start()
  assert.equal(done.sent.length, 0)
})

test('画面：同じ保存領域の2つの窓で同じ項目を変えたら、あとの操作の時刻が新しくなる', async () => {
  const a = fake()
  const b = fake({ map: a.map })
  a.memory.start()
  b.memory.start()
  a.memory.set('tags-shown', true)
  b.memory.set('tags-shown', false)
  a.memory.set('files-shown', false)
  await a.settle()
  assert.deepEqual(a.bodies(), [{ 'tags-shown': [true, 100], 'files-shown': [false, 100] }])
  assert.deepEqual(b.bodies(), [{ 'tags-shown': [false, 101] }])
  const next = fake({ map: a.map })
  assert.deepEqual(next.shown(), { 'tags-shown': false, 'files-shown': false })
})

test('画面：同じポートを前に使ったほかの Vault の控えで、この Vault の覚えを上書きしない', () => {
  const other = fake({ vault: 'v2', at: 900 })
  other.memory.set('side-off', true)
  const mine = fake({ map: other.map, saved: { 'side-off': [false, 5] } })
  assert.deepEqual(mine.shown(), { 'side-off': false })
  mine.memory.start()
  assert.equal(mine.sent.length, 0)
})

test('つなぎ：main.mjs は、パネルの値をどこでも panelMemory から書き、右の枠では読まず、始めない', () => {
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(main, /storage\.(set|remove)\((panelKey|'(side-off|[a-z]+-shown)')/)
  assert.match(main, /saved: PANE === 'right' \? \{\} : savedPanels\(document\.body\.dataset\.panels\),\n  vault: document\.body\.dataset\.vault,/)
  assert.match(main, /request\('\/api\/panels', \{ method: 'PUT', body: JSON\.stringify\(body\), keepalive: true \}\)/)
  assert.match(main, /keepalive: options\.keepalive === true \|\|/)
  assert.match(main, /if \(remember\) panelMemory\.set\(key, show\)/)
  assert.match(main, /\n  panelMemory\.set\('files-shown', show\)/)
  for (const key of ['calendar', 'timeline']) {
    assert.ok(main.includes(`if (remember) panelMemory.set(panelKey('${key}-shown', noPeriodicRoot === true), show)`))
    assert.ok(main.includes(`if (${key} && !${key}On()) panelMemory.set(panelKey('${key}-shown', noRoot), true)`))
    assert.ok(main.includes(`panelMemory.remove(panelKey('${key}-shown', true))`))
  }
  // 始めの画面では、覚えが1つもないときだけファイルの一覧を出す。
  assert.match(main, /if \(\$\('files'\)\.hidden && !narrow && storage\.get\('files-shown'\) === null\) showFiles\(true\)/)
  assert.match(main, /addEventListener\('pagehide', \(\) => \{\n    unloading = true\n    saver\?\.close\(\)\n    panelMemory\.flush\(\)/)
  // localStorage へ写すのは、右の列を作る（side-off を読む）より前。送り始めるのは、Vault を確かめ、右の枠が抜けたあと。
  assert.ok(main.indexOf('createPanelMemory({') < main.indexOf('createSideColumn($, {'))
  assert.equal(main.match(/panelMemory\.start\(\)/g).length, 1)
  const starting = main.slice(main.indexOf('async function start()'))
  assert.ok(starting.indexOf('panelMemory.start()') > starting.indexOf('await startRight()'))
  assert.ok(starting.indexOf('panelMemory.start()') > starting.indexOf('rootId = health.rootId'))
})
