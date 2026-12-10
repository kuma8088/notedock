// 最近開いたノート（0.1.11。A-004 log-038 の3、log-039 の8と9）。サーバーの記録と、何も開いていないときの画面に並べる中身。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { RECENT_MAX, addRecent, readRecent } from '../server/recent.mjs'
import { startItems } from '../src/start.mjs'
import { makeTempDir } from './tmp.mjs'

test('記録：開いたノートを先頭に置き、同じパスは1つにまとめ、20件までにする', () => {
  const dir = makeTempDir('recent-')
  assert.deepEqual(readRecent(dir), [])
  addRecent(dir, 'a.md')
  addRecent(dir, 'b/c.md')
  assert.deepEqual(addRecent(dir, 'a.md'), ['a.md', 'b/c.md'])
  for (let i = 0; i < RECENT_MAX + 5; i += 1) addRecent(dir, `n${i}.md`)
  const notes = readRecent(dir)
  assert.equal(notes.length, RECENT_MAX)
  assert.equal(notes[0], `n${RECENT_MAX + 4}.md`)
  // ファイルにも20件しか残さない（開くたびに伸び続けないように）。
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'recent.json'), 'utf8')).notes.length, RECENT_MAX)
})

test('記録：ファイルが壊れている・形が違うときは空として読み、次に開いたときに書き直す', () => {
  const dir = makeTempDir('recent-')
  fs.writeFileSync(path.join(dir, 'recent.json'), '{broken')
  assert.deepEqual(readRecent(dir), [])
  fs.writeFileSync(path.join(dir, 'recent.json'), JSON.stringify({ notes: ['a.md', 3, null, 'b.md'] }))
  assert.deepEqual(readRecent(dir), ['a.md', 'b.md'])
  fs.writeFileSync(path.join(dir, 'recent.json'), JSON.stringify({ notes: 'a.md' }))
  assert.deepEqual(readRecent(dir), [])
  assert.deepEqual(addRecent(dir, 'c.md'), ['c.md'])
})

async function start(root, vaultDir) {
  const stateDir = path.dirname(vaultDir)
  const app = createApp({ root, port: 0, backupDir: path.join(stateDir, 'backups'), stateDir, vaultDir, noToken: true })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  const call = (method, body) => fetch(`${base}/api/recent`, {
    method,
    headers: { 'x-note-editor': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  }).then(async (res) => ({ status: res.status, json: await res.json() }))
  const stop = () => new Promise((resolve) => {
    server.closeAllConnections()
    server.close(resolve)
  })
  return { call, stop, port: server.address().port }
}

test('API：POST で覚え、サーバーを止めて作り直しても GET で同じ並びが返る', async () => {
  const root = fs.realpathSync(makeTempDir('recent-root-'))
  fs.mkdirSync(path.join(root, '日記'))
  fs.writeFileSync(path.join(root, 'a.md'), 'a')
  fs.writeFileSync(path.join(root, '日記', 'b.md'), 'b')
  const vaultDir = path.join(makeTempDir('recent-state-'), 'vaults', 'v1')
  const first = await start(root, vaultDir)
  try {
    assert.deepEqual((await first.call('GET')).json, { notes: [] })
    assert.deepEqual((await first.call('POST', { path: 'a.md' })).json, { notes: ['a.md'] })
    assert.deepEqual((await first.call('POST', { path: '日記/b.md' })).json, { notes: ['日記/b.md', 'a.md'] })
  } finally {
    await first.stop()
  }
  const second = await start(root, vaultDir)
  try {
    assert.deepEqual((await second.call('GET')).json, { notes: ['日記/b.md', 'a.md'] })
  } finally {
    await second.stop()
  }
})

test('API：Vault の外・.md でないパス・JSON でない中身は断り、記録を変えない。まだないノートのパスは覚える', async () => {
  const root = fs.realpathSync(makeTempDir('recent-root-'))
  fs.writeFileSync(path.join(root, 'a.md'), 'a')
  const vaultDir = path.join(makeTempDir('recent-state-'), 'vaults', 'v1')
  const server = await start(root, vaultDir)
  try {
    await server.call('POST', { path: 'a.md' })
    for (const bad of [{ path: '../x.md' }, { path: '/etc/x.md' }, { path: 'a.txt' }, { path: '.obsidian/x.md' }, { path: 3 }, {}, null]) {
      assert.equal((await server.call('POST', bad)).status, 400, JSON.stringify(bad))
    }
    assert.equal((await server.call('POST', '{broken')).status, 400)
    assert.deepEqual((await server.call('GET')).json, { notes: ['a.md'] })
    // 画面は読めたノートのあとにだけ送る。ないノートは、並べるときに画面が今の一覧と照らして外す。
    assert.deepEqual((await server.call('POST', { path: 'gone.md' })).json, { notes: ['gone.md', 'a.md'] })
  } finally {
    await server.stop()
  }
})

test('画面：最近開いたノートは localStorage でなくサーバーに覚え、探す画面も同じ記録から並べる', () => {
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  assert.ok(!/storage\.(get|set)\(`recent:/.test(main))
  assert.ok(main.includes("request('/api/recent', { method: 'POST', body: JSON.stringify({ path }) })"))
  assert.ok(main.includes(': startItems(recentNotes, notes).map((item) => item.path).concat(notes.slice(0, 30))'))
})

test('並べる中身：今の一覧にないノートを外し、文字の形（NFC と NFD）の違いはそろえて一覧のパスで出す', () => {
  const nfc = '日記/がっこう.md'
  const nfd = nfc.normalize('NFD')
  assert.notEqual(nfc, nfd)
  const notes = ['a.md', nfc, 'top.md']
  const items = startItems(['gone.md', nfd, 'a.md', nfc, 'top.md'], notes)
  assert.deepEqual(items, [
    { path: nfc, name: 'がっこう', dir: '日記' },
    { path: 'a.md', name: 'a', dir: '' },
    { path: 'top.md', name: 'top', dir: '' },
  ])
  assert.deepEqual(startItems([], notes), [])
  assert.deepEqual(startItems(['x/Y.MD'], ['x/Y.MD']), [{ path: 'x/Y.MD', name: 'Y', dir: 'x' }])
})

test('記録：濁点の形（NFC と NFD）だけが違う同じノートは、1つにまとめる', () => {
  const dir = makeTempDir('recent-')
  const nfc = 'メモ/ガイド.md'.normalize('NFC')
  const nfd = nfc.normalize('NFD')
  assert.notEqual(nfc, nfd)
  addRecent(dir, nfc)
  addRecent(dir, 'a.md')
  assert.deepEqual(addRecent(dir, nfd), [nfd, 'a.md'])
  assert.deepEqual(readRecent(dir), [nfd, 'a.md'])
})
