import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'

import { CHAT_HEADER, CHAT_LIVE_MS, chatHashOf, createApp } from '../server/app.mjs'
import { createBackups } from '../server/backups.mjs'
import { vaultIdOf } from '../server/config.mjs'
import { hashText, readNote, writeNote } from '../server/notes.mjs'
import { listNotes, resolveNotePath } from '../server/paths.mjs'
import { checkRequest } from '../server/security.mjs'
import { watchFile } from '../server/watch.mjs'
import { makeTempDir } from './tmp.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let root
let outside
let backupDir
let server
let base

function put(rel, content) {
  const full = path.join(root, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}

before(async () => {
  root = fs.realpathSync(makeTempDir('editor-root-'))
  outside = fs.realpathSync(makeTempDir('editor-out-'))
  backupDir = makeTempDir('editor-bak-')
  put('a.md', '# A\n本文\n')
  put('folder/b.md', 'no final newline')
  put('mixed.md', 'a\r\nb\n')
  put('crlf.md', 'a\r\nb\r\n')
  put('bom.md', '﻿a\n')
  put('excal.md', '---\nexcalidraw-plugin: parsed\n---\n# x\n')
  put('.obsidian/x.md', 'x')
  put('.git/x.md', 'x')
  put('node_modules/x.md', 'x')
  put('img.png', 'png')
  fs.writeFileSync(path.join(root, 'latin.md'), Buffer.from([0x61, 0xff, 0xfe, 0x0a]))
  fs.writeFileSync(path.join(outside, 'secret.md'), 'secret')
  fs.symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'link.md'))
  fs.symlinkSync(outside, path.join(root, 'linkdir'))
  const app = createApp({ root, port: 0, backupDir, stateDir: backupDir, vaultDir: path.join(backupDir, 'vault'), noToken: true })
  server = await app.listen(0)
  base = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((r) => {
    server.closeAllConnections()
    server.close(r)
  })
})

test('パスの判定はVaultの外と隠しフォルダーを断る', () => {
  assert.equal(resolveNotePath(root, 'a.md'), path.join(root, 'a.md'))
  assert.equal(resolveNotePath(root, 'folder/b.md'), path.join(root, 'folder/b.md'))
  for (const bad of ['../x.md', '/etc/passwd.md', 'a/../../x.md', '.git/x.md', '.obsidian/x.md',
    '.claude/x.md', '.agents/x.md', 'node_modules/x.md', 'img.png', 'link.md', 'linkdir/secret.md', '']) {
    assert.throws(() => resolveNotePath(root, bad), /not allowed/, bad)
  }
})

test('一覧は隠しフォルダーとシンボリックリンクを含めない', () => {
  const notes = listNotes(root)
  assert.ok(notes.includes('a.md'))
  assert.ok(notes.includes('folder/b.md'))
  assert.ok(!notes.some((n) => n.startsWith('.') || n.startsWith('node_modules') || n === 'link.md'))
})

test('編集できないファイルを判定する', () => {
  assert.equal(readNote(root, 'a.md').editable, true)
  assert.equal(readNote(root, 'folder/b.md').text, 'no final newline')
  for (const [name, reason] of [['mixed.md', 'mixed-eol'], ['bom.md', 'bom'],
    ['latin.md', 'not-utf8'], ['excal.md', 'excalidraw']]) {
    const note = readNote(root, name)
    assert.equal(note.editable, false, name)
    assert.equal(note.reason, reason, name)
  }
  assert.equal(readNote(root, 'crlf.md').editable, true)
})

test('1MBを超えるファイルはソース表示にする', () => {
  put('big.md', 'x'.repeat(1_000_001))
  assert.equal(readNote(root, 'big.md').sourceOnly, true)
  assert.equal(readNote(root, 'a.md').sourceOnly, false)
})

test('保存は最後に読んだ内容と比べ、違えば書かない', () => {
  const backups = createBackups(backupDir, { vaultId: '0123456789abcdef' })
  put('w.md', 'one\n')
  fs.chmodSync(path.join(root, 'w.md'), 0o640)
  const first = readNote(root, 'w.md')
  const saved = writeNote(root, 'w.md', 'two\n', first.hash, backups)
  assert.equal(saved.conflict, false)
  assert.equal(fs.readFileSync(path.join(root, 'w.md'), 'utf8'), 'two\n')
  assert.equal(fs.statSync(path.join(root, 'w.md')).mode & 0o777, 0o640)
  assert.equal(saved.hash, hashText('two\n'))
  const stale = writeNote(root, 'w.md', 'three\n', first.hash, backups)
  assert.equal(stale.conflict, true)
  assert.equal(stale.current, 'two\n')
  assert.equal(fs.readFileSync(path.join(root, 'w.md'), 'utf8'), 'two\n')
  assert.ok(backups.list('w.md').some((b) => b.kind === 'previous' && backups.read('w.md', b.id) === 'one\n'))
})

test('編集できないファイルには書かない', () => {
  const backups = createBackups(backupDir, { vaultId: '0123456789abcdef' })
  const note = readNote(root, 'mixed.md')
  assert.throws(() => writeNote(root, 'mixed.md', 'x', note.hash, backups), /not editable/)
  assert.equal(fs.readFileSync(path.join(root, 'mixed.md'), 'utf8'), 'a\r\nb\n')
})

test('バックアップは3種類を分けて保管し、期限で消す', () => {
  const dir = makeTempDir('editor-bak2-')
  let now = 1_000_000_000_000
  const backups = createBackups(dir, { vaultId: '0123456789abcdef', now: () => now })
  backups.save('n.md', 'p', 'previous')
  backups.save('n.md', 'c', 'conflict')
  assert.equal(backups.snapshot('n.md', 's1'), true)
  assert.equal(backups.snapshot('n.md', 's2'), false, '5分以内は残さない')
  now += 5 * 60 * 1000 + 1
  assert.equal(backups.snapshot('n.md', 's3'), true)
  assert.equal(backups.list('n.md').length, 4)
  now += 2 * 24 * 60 * 60 * 1000
  backups.prune()
  assert.ok(!backups.list('n.md').some((b) => b.kind === 'previous'), '直前の内容は1日で消える')
  assert.ok(backups.list('n.md').some((b) => b.kind === 'conflict'))
  now += 6 * 24 * 60 * 60 * 1000
  backups.prune()
  assert.equal(backups.list('n.md').length, 0, '7日で消える')
})

test('通信の出どころを判定する', () => {
  const req = (headers, method = 'GET', url = '/api/note') => ({ headers, method, url })
  const host = { host: '127.0.0.1:8795' }
  assert.equal(checkRequest(req(host), 8795).ok, true)
  assert.equal(checkRequest(req({ host: 'localhost:8795' }), 8795).ok, true)
  assert.equal(checkRequest(req({ host: 'evil.example:8795' }), 8795).ok, false)
  assert.equal(checkRequest(req({ ...host, origin: 'https://evil.example' }), 8795).ok, false)
  assert.equal(checkRequest(req({ ...host, origin: 'http://127.0.0.1:8795' }), 8795).ok, true)
  assert.equal(checkRequest(req({ ...host, 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors' }), 8795).ok, false)
  assert.equal(checkRequest(req({ ...host, 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }, 'GET', '/'), 8795).ok, true)
  assert.equal(checkRequest(req({ ...host, 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' }, 'GET', '/api/note'), 8795).ok, false, 'APIは画面の移動でも開かない')
  assert.equal(checkRequest(req(host, 'PUT'), 8795).ok, false, '書き込みは専用の印が必要')
  assert.equal(checkRequest(req({ ...host, 'x-note-editor': '1' }, 'PUT'), 8795).ok, true)
})

test('HTTPで読み書きできる', async () => {
  put('h.md', 'hello\n')
  const page = await fetch(`${base}/`)
  assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'self'/)
  assert.doesNotMatch(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
  const read = await (await fetch(`${base}/api/note?path=h.md`)).json()
  assert.equal(read.text, 'hello\n')
  const noHeader = await fetch(`${base}/api/note?path=h.md`, { method: 'PUT', body: '{}' })
  assert.equal(noHeader.status, 403)
  const put1 = await fetch(`${base}/api/note?path=h.md`, {
    method: 'PUT',
    headers: { 'x-note-editor': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'bye\n', baseHash: read.hash }),
  })
  assert.equal((await put1.json()).conflict, false)
  assert.equal(fs.readFileSync(path.join(root, 'h.md'), 'utf8'), 'bye\n')
  const conflict = await fetch(`${base}/api/note?path=h.md`, {
    method: 'PUT',
    headers: { 'x-note-editor': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'again\n', baseHash: read.hash }),
  })
  assert.equal(conflict.status, 409)
  assert.equal((await fetch(`${base}/api/note?path=../x.md`)).status, 400)
  assert.equal((await fetch(`${base}/api/note?path=none.md`)).status, 404)
})

test('開いただけでは書き込まない', async () => {
  put('open.md', 'keep\n')
  const before = fs.statSync(path.join(root, 'open.md')).mtimeMs
  await fetch(`${base}/api/note?path=open.md`)
  await sleep(30)
  assert.equal(fs.statSync(path.join(root, 'open.md')).mtimeMs, before)
})

test('変更の見張りは書き込みが止まるまで待つ', async () => {
  const file = path.join(root, 'watched.md')
  fs.writeFileSync(file, 'start\n')
  const seen = []
  const stop = watchFile(file, (info) => seen.push(info), { settleMs: 300, pollMs: 50 })
  await sleep(120)
  for (let i = 0; i < 6; i++) {
    fs.appendFileSync(file, `line ${i}\n`)
    await sleep(100)
    assert.equal(seen.length, 0, '書き込み中は知らせない')
  }
  await sleep(600)
  stop()
  assert.equal(seen.length, 1)
  assert.equal(seen[0].exists, true)
})

test('見張りはファイルが消えたことも知らせる', async () => {
  const file = path.join(root, 'gone.md')
  fs.writeFileSync(file, 'x')
  const seen = []
  const stop = watchFile(file, (info) => seen.push(info), { settleMs: 100, pollMs: 30 })
  await sleep(60)
  fs.unlinkSync(file)
  await sleep(300)
  stop()
  assert.equal(seen.at(-1).exists, false)
})

test('別のVault用に開いたタブからの操作は、書く前に断る', async () => {
  put('guard.md', 'keep\n')
  const health = await (await fetch(`${base}/api/health`)).json()
  assert.match(health.rootId, /^[0-9a-f]{16}$/)
  const hash = hashText('keep\n')
  const write = (rootId) =>
    fetch(`${base}/api/note?path=guard.md`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-note-editor': '1', 'x-note-root': rootId },
      body: JSON.stringify({ text: 'changed\n', baseHash: hash }),
    })
  assert.equal((await write('0000000000000000')).status, 412)
  assert.equal(fs.readFileSync(path.join(root, 'guard.md'), 'utf8'), 'keep\n')
  assert.equal((await fetch(`${base}/api/events?path=guard.md&root=0000000000000000`)).status, 412)
  assert.equal((await write(health.rootId)).status, 200)
  assert.equal(fs.readFileSync(path.join(root, 'guard.md'), 'utf8'), 'changed\n')
})

test('状態のファイルにVaultの場所を入れ、チャットへ送る文字を消さない', async () => {
  // Modが結び付けの印を書いたチャットのフォルダーと、開くリンクの合図（テスト用の固定の43文字）。合図を鍵と引き換えて使う。
  const code = 'T'.repeat(43)
  const dir = path.join(backupDir, 'vault', 'chats', 'f'.repeat(64))
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'link.json'), JSON.stringify({ at: Date.now(), binds: [{ h: chatHashOf(code), until: Date.now() + 60_000 }] }))
  const { cred: link } = await (await fetch(`${base}/api/chat-bind`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-note-editor': '1' },
    body: JSON.stringify({ bind: code }),
  })).json()
  const send = (body) =>
    fetch(`${base}/api/state`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'x-note-editor': '1', [CHAT_HEADER]: link },
      body: JSON.stringify(body),
    })
  await send({ path: 'a.md', askChat: { text: '質問', at: 5 } })
  await send({ path: 'a.md' })
  const state = await (await fetch(`${base}/api/state`, { headers: { [CHAT_HEADER]: link } })).json()
  assert.equal(state.root, root)
  assert.deepEqual(state.askChat, { text: '質問', at: 5 })
})

test('index.html を返すときに、全体の表示の言語（language.json）を <html data-language-setting> に書く。毎回読み直す', async () => {
  const file = path.join(backupDir, 'language.json')
  const shown = async (url = '/') => (await (await fetch(`${base}${url}`)).text()).match(/<html[^>]*>/)[0]
  try {
    fs.rmSync(file, { force: true })
    assert.equal(await shown(), '<html data-language-setting="auto" lang="en">')
    fs.writeFileSync(file, JSON.stringify({ language: 'ja' }))
    assert.equal(await shown('/?pane=right'), '<html data-language-setting="ja" lang="en">')
    fs.writeFileSync(file, JSON.stringify({ language: 'en' }))
    assert.equal(await shown('/index.html'), '<html data-language-setting="en" lang="en">')
    fs.writeFileSync(file, JSON.stringify({ language: '"><script>' }))
    assert.equal(await shown(), '<html data-language-setting="auto" lang="en">', '知らない値は auto')
  } finally {
    fs.rmSync(file, { force: true })
  }
})

test('状態のファイルに、選んでいる文字（selection）を書かない。0.1.7 の画面から送られても', async () => {
  const code = 'S'.repeat(43)
  const dir = path.join(backupDir, 'vault', 'chats', 'e'.repeat(64))
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'link.json'), JSON.stringify({ at: Date.now(), binds: [{ h: chatHashOf(code), until: Date.now() + 60_000 }] }))
  const { cred: link } = await (await fetch(`${base}/api/chat-bind`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-note-editor': '1' },
    body: JSON.stringify({ bind: code }),
  })).json()
  const res = await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-note-editor': '1', [CHAT_HEADER]: link },
    body: JSON.stringify({ path: 'a.md', selection: '秘密の文', dirty: false }),
  })
  assert.equal(res.status, 200)
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))
  assert.equal(saved.path, 'a.md')
  assert.equal(Object.hasOwn(saved, 'selection'), false)
  assert.ok(!fs.readFileSync(path.join(dir, 'state.json'), 'utf8').includes('秘密の文'))
  // 選んでいる文の最初の部分（excerpt）も書かない（0.1.18 で一度書いたが、log-076 で 0.1.8 の決まりに戻した）。
  await fetch(`${base}/api/state`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-note-editor': '1', [CHAT_HEADER]: link },
    body: JSON.stringify({ path: 'a.md', lines: { from: 1, to: 1 }, excerpt: '見積もりの前提', dirty: false }),
  })
  const again = fs.readFileSync(path.join(dir, 'state.json'), 'utf8')
  assert.equal(Object.hasOwn(JSON.parse(again), 'excerpt'), false)
  assert.ok(!again.includes('見積もりの前提'))
})

test('履歴の一覧には本文を入れず、選んだものだけ読む', async () => {
  put('hist.md', 'first\n')
  writeNote(root, 'hist.md', 'second\n', hashText('first\n'), createBackups(backupDir, { vaultId: vaultIdOf(root) }))
  const { backups: items } = await (await fetch(`${base}/api/backups?path=hist.md`)).json()
  assert.ok(items.length > 0)
  assert.equal(items[0].text, undefined)
  const one = await (await fetch(`${base}/api/backup?path=hist.md&id=${encodeURIComponent(items[0].id)}`)).json()
  assert.equal(one.text, 'first\n')
  assert.equal((await fetch(`${base}/api/backup?path=hist.md&id=${encodeURIComponent('../../etc/passwd')}`)).status, 404)
})

test('作ったノートは、一覧の控えを待たずにすぐ一覧に出る', async () => {
  const before = await (await fetch(`${base}/api/notes`)).json()
  assert.ok(!before.notes.includes('new-folder/x.md'))
  const created = await fetch(`${base}/api/note?path=${encodeURIComponent('new-folder/x.md')}`, {
    method: 'POST',
    headers: { 'x-note-editor': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ text: '' }),
  })
  assert.equal(created.status, 201)
  const after = await (await fetch(`${base}/api/notes`)).json()
  assert.ok(after.notes.includes('new-folder/x.md'))
  assert.equal(after.newNoteDir, undefined, '新しいノートの場所はサーバーでは決めない')
})

test('保存の差し替えが失敗したら500を返し、ノートは元のまま', async (t) => {
  put('rename-fail.md', 'before\n')
  const read = await (await fetch(`${base}/api/note?path=rename-fail.md`)).json()
  t.mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }) })
  const res = await fetch(`${base}/api/note?path=rename-fail.md`, {
    method: 'PUT',
    headers: { 'x-note-editor': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'after\n', baseHash: read.hash }),
  })
  t.mock.restoreAll()
  assert.equal(res.status, 500)
  assert.equal(fs.readFileSync(path.join(root, 'rename-fail.md'), 'utf8'), 'before\n')
  assert.deepEqual(fs.readdirSync(root).filter((n) => n.endsWith('.tmp')), [])
})

test('たどりきれないVaultでは、/api/notes に truncated が付き、移動の計画は409', async () => {
  const small = fs.realpathSync(makeTempDir('editor-small-'))
  for (const name of ['a', 'b', 'c', 'd']) fs.writeFileSync(path.join(small, `${name}.md`), 'x')
  const aux = makeTempDir('editor-small-aux-')
  const srv = await createApp({ root: small, port: 0, backupDir: aux, stateDir: aux, vaultDir: path.join(aux, 'vault'), noToken: true, scanLimits: { maxEntries: 3 } }).listen(0)
  const url = `http://127.0.0.1:${srv.address().port}`
  try {
    const list = await (await fetch(`${url}/api/notes`)).json()
    assert.equal(list.truncated, true)
    const plan = await fetch(`${url}/api/move/plan`, { method: 'POST', headers: { 'x-note-editor': '1' }, body: JSON.stringify({ from: 'a.md', to: 'z.md' }) })
    assert.equal(plan.status, 409)
    assert.deepEqual(await plan.json(), { error: 'list-truncated' })
    const whole = await (await fetch(`${base}/api/notes`)).json()
    assert.equal(whole.truncated, false)
  } finally {
    await new Promise((resolve) => srv.close(resolve))
  }
})

test('移動の計画は、書き換えずに残すリンク（kept）と goal・parent（keptProps）も、パスと数だけで返す', async () => {
  const small = fs.realpathSync(makeTempDir('editor-kept-'))
  fs.mkdirSync(path.join(small, 'B'))
  fs.mkdirSync(path.join(small, 'Tasks'))
  fs.writeFileSync(path.join(small, 'x.md'), '# x\n')
  fs.writeFileSync(path.join(small, 'B/y.md'), '# y\n')
  fs.writeFileSync(path.join(small, 'B/link.md'), '[[x]]\n')
  fs.writeFileSync(path.join(small, 'Tasks/t.md'), '---\ntype: task\ngoal: "x.md"\ngoal: "x.md"\n---\n')
  const aux = makeTempDir('editor-kept-aux-')
  const srv = await createApp({ root: small, port: 0, backupDir: aux, stateDir: aux, vaultDir: path.join(aux, 'vault'), noToken: true }).listen(0)
  const url = `http://127.0.0.1:${srv.address().port}`
  try {
    const plan = await fetch(`${url}/api/move/plan`, { method: 'POST', headers: { 'x-note-editor': '1' }, body: JSON.stringify({ from: 'x.md', to: 'y.md' }) })
    assert.equal(plan.status, 200)
    assert.deepEqual(await plan.json(), { changes: [], blocked: [], unreadable: [], kept: [{ path: 'B/link.md', count: 1 }], keptProps: [{ path: 'Tasks/t.md', count: 2 }], keptLocked: [] })
  } finally {
    await new Promise((resolve) => srv.close(resolve))
  }
})

test('画面は、どの読み込みにも参照元を付けない（Mermaidの<image>なども含む）', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
  assert.match(html, /<meta name="referrer" content="no-referrer">/)
})


test('起動したとき、7日より古い結び付けのフォルダーと、そこを指すタブの鍵の目録、前の版のチャット欄のファイルを片付ける。残す結び付けのフォルダーからも 0.1.7 の share.json を消す', async () => {
  const vdir = fs.realpathSync(makeTempDir('prune-vault-'))
  const oldDir = path.join(vdir, 'chats', '1'.repeat(64))
  const newDir = path.join(vdir, 'chats', '2'.repeat(64))
  for (const d of [oldDir, newDir]) {
    fs.mkdirSync(d, { recursive: true })
    fs.writeFileSync(path.join(d, 'link.json'), '{}')
  }
  const past = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000)
  fs.utimesSync(path.join(oldDir, 'link.json'), past, past)
  // 0.1.7 の Mod は、開いたままのチャットで share.json を読み続ける（0.1.8 の画面には切り替えがもう無い）。
  fs.writeFileSync(path.join(newDir, 'share.json'), JSON.stringify({ on: true }))
  fs.mkdirSync(path.join(vdir, 'chat-tabs'), { recursive: true })
  fs.writeFileSync(path.join(vdir, 'chat-tabs', 'old.json'), JSON.stringify({ chat: '1'.repeat(64) }))
  fs.writeFileSync(path.join(vdir, 'chat-tabs', 'new.json'), JSON.stringify({ chat: '2'.repeat(64) }))
  for (const name of ['chat-owner.json', 'current-note.json', 'chat-reply.json', 'chat-log.json', 'share-note.json']) fs.writeFileSync(path.join(vdir, name), '{}')
  const s = await createApp({ root, backupDir: vdir, stateDir: vdir, vaultDir: vdir, noToken: true }).listen(0)
  try {
    assert.equal(fs.existsSync(oldDir), false)
    assert.equal(fs.existsSync(newDir), true)
    assert.deepEqual(fs.readdirSync(newDir), ['link.json'])
    assert.deepEqual(fs.readdirSync(path.join(vdir, 'chat-tabs')), ['new.json'])
    for (const name of ['chat-owner.json', 'current-note.json', 'chat-reply.json', 'chat-log.json', 'share-note.json']) assert.equal(fs.existsSync(path.join(vdir, name)), false, name)
  } finally {
    await new Promise((r) => { s.closeAllConnections(); s.close(r) })
  }
})

// ここから：Modとのやり取り用の入口（合言葉あり）。Vault別フォルダーは一時フォルダーだけを使う。
describe('Modとのやり取り', () => {
  let mroot
  let mdir
  let mserver
  let mbase
  let headers
  const readJson = (name) => JSON.parse(fs.readFileSync(path.join(mdir, name), 'utf8'))
  const call = (method, url, body, extra = headers) =>
    fetch(mbase + url, { method, headers: { 'content-type': 'application/json', ...extra }, body: body === undefined ? undefined : JSON.stringify(body) })

  before(async () => {
    mroot = fs.realpathSync(makeTempDir('mod-root-'))
    mdir = fs.realpathSync(makeTempDir('mod-vault-'))
    const app = createApp({ root: mroot, backupDir: mdir, stateDir: mdir, vaultDir: mdir })
    mserver = await app.listen(0)
    mbase = `http://127.0.0.1:${mserver.address().port}`
    const { token } = JSON.parse(fs.readFileSync(path.join(mdir, 'server.json'), 'utf8'))
    headers = { 'x-note-token': token, 'x-note-editor': '1' }
  })

  after(async () => {
    await new Promise((r) => {
      mserver.closeAllConnections()
      mserver.close(r)
    })
  })

  test('need-ticket は合言葉なしで受け付け、時刻だけを書く', async () => {
    const before = Date.now()
    const res = await call('POST', '/api/need-ticket', undefined, { 'x-note-editor': '1' })
    assert.equal(res.status, 200)
    const saved = readJson('need-ticket.json')
    assert.deepEqual(Object.keys(saved), ['at'])
    assert.ok(saved.at >= before && saved.at <= Date.now())
  })

  test('need-ticket は2秒に1回しか書かない', async () => {
    fs.writeFileSync(path.join(mdir, 'need-ticket.json'), JSON.stringify({ at: 1 }))
    // 直前に書いてから2秒たっていれば書き直す。
    assert.equal((await call('POST', '/api/need-ticket', undefined, { 'x-note-editor': '1' })).status, 200)
    const first = readJson('need-ticket.json').at
    assert.ok(first > 1)
    await sleep(50)
    assert.equal((await call('POST', '/api/need-ticket', undefined, { 'x-note-editor': '1' })).status, 200)
    assert.equal(readJson('need-ticket.json').at, first)
  })

  // 画面は「アドレスに鍵が無かった（hadKey=0）」と「鍵を断られた（hadKey=1）」を分けて知らせる。Modは hadKey: true のときだけ頼み直す。
  test('need-ticket は hadKey=1 と hadKey=0 を、時刻と一緒に書く。鍵や合言葉は書かない', async () => {
    const file = path.join(mdir, 'need-ticket.json')
    fs.rmSync(file, { force: true })
    assert.equal((await call('POST', '/api/need-ticket?hadKey=1', undefined, { 'x-note-editor': '1' })).status, 200)
    const yes = readJson('need-ticket.json')
    assert.deepEqual(Object.keys(yes).sort(), ['at', 'hadKey'])
    assert.equal(yes.hadKey, true)
    fs.rmSync(file, { force: true })
    assert.equal((await call('POST', '/api/need-ticket?hadKey=0', undefined, { 'x-note-editor': '1' })).status, 200)
    const no = readJson('need-ticket.json')
    assert.equal(no.hadKey, false)
    const { token, ticket } = JSON.parse(fs.readFileSync(path.join(mdir, 'server.json'), 'utf8'))
    const text = fs.readFileSync(file, 'utf8')
    assert.ok(!text.includes(token))
    if (ticket) assert.ok(!text.includes(ticket))
    // 知らない値は、書かない（古い画面と同じく、時刻だけ）。
    fs.rmSync(file, { force: true })
    assert.equal((await call('POST', '/api/need-ticket?hadKey=yes', undefined, { 'x-note-editor': '1' })).status, 200)
    assert.deepEqual(Object.keys(readJson('need-ticket.json')), ['at'])
    fs.rmSync(file, { force: true })
  })

  test('need-ticket は2秒以内でも、hadKey: false のあとの hadKey: true は書き直す。逆は書き直さない', async () => {
    const file = path.join(mdir, 'need-ticket.json')
    fs.rmSync(file, { force: true })
    // 鍵の無い場所を読んだすぐあとに、鍵付きの場所で鍵を断られた場合。
    await call('POST', '/api/need-ticket?hadKey=0', undefined, { 'x-note-editor': '1' })
    const first = readJson('need-ticket.json')
    await sleep(20)
    await call('POST', '/api/need-ticket?hadKey=1', undefined, { 'x-note-editor': '1' })
    const second = readJson('need-ticket.json')
    assert.equal(second.hadKey, true)
    assert.ok(second.at > first.at)
    // 断られた知らせを、2秒以内の「鍵が無かった」で上書きしない。
    await sleep(20)
    await call('POST', '/api/need-ticket?hadKey=0', undefined, { 'x-note-editor': '1' })
    assert.deepEqual(readJson('need-ticket.json'), second)
    fs.rmSync(file, { force: true })
  })

  test('need-ticket も x-note-editor が無ければ403、よそのサイトからは断る', async () => {
    fs.rmSync(path.join(mdir, 'need-ticket.json'), { force: true })
    assert.equal((await call('POST', '/api/need-ticket', undefined, {})).status, 403)
    assert.equal((await call('POST', '/api/need-ticket', undefined, { 'x-note-editor': '1', origin: 'https://evil.example' })).status, 403)
    assert.equal(fs.existsSync(path.join(mdir, 'need-ticket.json')), false)
  })

  // ---- チャット欄の結び付け ----
  // Modの代わりに、結び付けのフォルダー（chats/<名前>）と印（link.json）を書く。画面は合図を鍵と引き換えてから使う。
  const FOLDER_A = 'a'.repeat(64)
  const FOLDER_B = 'b'.repeat(64)
  const chatDir = (folder) => path.join(mdir, 'chats', folder)
  const linkInfo = (folder) => JSON.parse(fs.readFileSync(path.join(chatDir(folder), 'link.json'), 'utf8'))
  const register = (folder, info = {}) => {
    fs.mkdirSync(chatDir(folder), { recursive: true })
    fs.writeFileSync(path.join(chatDir(folder), 'link.json'), JSON.stringify({ at: Date.now(), title: 'notes ·「表を足して」', binds: [], ...info }))
  }
  let codeSeq = 0
  const newCode = () => `C${++codeSeq}`.padEnd(43, 'c')
  // Modが開くリンクに付ける合図を、link.json に足す（ハッシュと期限だけ）。
  const addCode = (folder, code, until = Date.now() + 60_000) => {
    const info = linkInfo(folder)
    fs.writeFileSync(path.join(chatDir(folder), 'link.json'), JSON.stringify({ ...info, binds: [...info.binds, { h: chatHashOf(code), until }] }))
  }
  const bind = (code, extra = headers) => call('POST', '/api/chat-bind', { bind: code }, extra)
  const credFor = async (folder) => {
    const code = newCode()
    addCode(folder, code)
    const res = await bind(code)
    assert.equal(res.status, 200)
    return (await res.json()).cred
  }
  const withLink = (cred) => ({ ...headers, [CHAT_HEADER]: cred })
  const inChat = (folder, name) => JSON.parse(fs.readFileSync(path.join(chatDir(folder), name), 'utf8'))

  test('結び付けの合図は、合言葉があり、Modが書いた期限内のものを1回だけ、このタブだけの鍵と引き換える', async () => {
    register(FOLDER_A)
    const code = newCode()
    addCode(FOLDER_A, code)
    assert.equal((await bind(code, { 'x-note-editor': '1' })).status, 401)
    assert.equal((await bind(code, { ...headers, 'x-note-editor': undefined })).status, 403)
    const res = await bind(code)
    assert.equal(res.status, 200)
    const { cred } = await res.json()
    assert.match(cred, /^[A-Za-z0-9_-]{43}$/)
    // 2回目は使えない。
    assert.equal((await bind(code)).status, 404)
    // 期限切れ・知らない合図・形の違う合図・終わったチャットの合図は使えない。
    const late = newCode()
    addCode(FOLDER_A, late, Date.now() - 1)
    assert.equal((await bind(late)).status, 404)
    assert.equal((await bind(newCode())).status, 404)
    assert.equal((await bind('../../x')).status, 400)
    const closed = newCode()
    register(FOLDER_B, { at: 0, closed: true, binds: [{ h: chatHashOf(closed), until: Date.now() + 60_000 }] })
    assert.equal((await bind(closed)).status, 404)
    // 鍵そのものも合図そのものも、ファイルには書かない。
    const all = []
    const walk = (dir) => { for (const n of fs.readdirSync(dir)) { const p = path.join(dir, n); if (fs.statSync(p).isDirectory()) walk(p); else all.push(fs.readFileSync(p, 'utf8')) } }
    walk(mdir)
    for (const text of all) {
      assert.ok(!text.includes(cred))
      assert.ok(!text.includes(code))
    }
  })

  test('開いているノートを Claude に伝える設定（/api/share）は 0.1.8 で外した。読み書きとも 404 で、share.json を書かない', async () => {
    register(FOLDER_A)
    const a = await credFor(FOLDER_A)
    assert.equal((await call('GET', '/api/share', undefined, withLink(a))).status, 404)
    assert.equal((await call('PUT', '/api/share', { on: true }, withLink(a))).status, 404)
    assert.equal(fs.existsSync(path.join(chatDir(FOLDER_A), 'share.json')), false)
  })

  test('送る文と引用は、結び付いたチャットのフォルダーにだけ書く。結び付いていない画面からは409で断り、どこにも書かない', async () => {
    fs.rmSync(path.join(mdir, 'chats'), { recursive: true, force: true })
    register(FOLDER_A)
    register(FOLDER_B)
    const a = await credFor(FOLDER_A)
    const b = await credFor(FOLDER_B)
    const at = Date.now()
    assert.equal((await call('PUT', '/api/state', { path: 'a.md', sendChat: { text: 'Aへ', at } }, withLink(a))).status, 200)
    assert.equal((await call('PUT', '/api/state', { path: 'b.md', askChat: { text: 'B引用', at } }, withLink(b))).status, 200)
    assert.deepEqual(inChat(FOLDER_A, 'state.json').sendChat, { text: 'Aへ', at })
    assert.equal(inChat(FOLDER_A, 'state.json').askChat, undefined)
    assert.equal(inChat(FOLDER_A, 'state.json').path, 'a.md')
    assert.deepEqual(inChat(FOLDER_B, 'state.json').askChat, { text: 'B引用', at })
    assert.equal(inChat(FOLDER_B, 'state.json').sendChat, undefined)
    // 鍵なし・引き換えていない鍵・形の違う鍵・フォルダーの名前・まだ使っていない合図では、送れない。
    const unused = newCode()
    addCode(FOLDER_A, unused)
    for (const extra of [headers, withLink('Z'.repeat(43)), withLink('../../x'), withLink(FOLDER_A), withLink(unused)]) {
      const res = await call('PUT', '/api/state', { sendChat: { text: '外から', at: at + 1 } }, extra)
      assert.equal(res.status, 409)
      assert.deepEqual(await res.json(), { error: 'no-chat' })
    }
    // 送る文の無い状態は受け付けるが、どのチャットにも渡さない。
    const plain = await call('PUT', '/api/state', { path: 'c.md' })
    assert.equal(plain.status, 200)
    assert.deepEqual(await plain.json(), { ok: true, linked: false })
    assert.equal(fs.existsSync(path.join(mdir, 'current-note.json')), false)
    assert.equal(inChat(FOLDER_A, 'state.json').sendChat.text, 'Aへ')
  })

  test('結び付いたチャットがもう無い（印が古い・終わった）ときは、送る文を409で断る', async () => {
    register(FOLDER_A)
    const a = await credFor(FOLDER_A)
    register(FOLDER_A, { at: Date.now() - CHAT_LIVE_MS - 1000 })
    const res = await call('PUT', '/api/state', { sendChat: { text: '遅い', at: Date.now() } }, withLink(a))
    assert.equal(res.status, 409)
    assert.deepEqual(await res.json(), { error: 'chat-gone' })
    register(FOLDER_A, { at: 0, closed: true })
    assert.equal((await call('PUT', '/api/state', { askChat: { text: '終わった', at: Date.now() } }, withLink(a))).status, 409)
    const got = await (await call('GET', '/api/chat-reply', undefined, withLink(a))).json()
    assert.equal(got.partner, 'gone')
  })

  test('chat-reply と chat-log は、結び付いたチャットのものだけを返す。相手の様子と名前も返す', async () => {
    register(FOLDER_A)
    register(FOLDER_B, { title: 'Bの会話' })
    const a = await credFor(FOLDER_A)
    const b = await credFor(FOLDER_B)
    fs.writeFileSync(path.join(chatDir(FOLDER_A), 'reply.json'), JSON.stringify({ for: 5, text: 'Aの返事' }))
    fs.writeFileSync(path.join(chatDir(FOLDER_A), 'log.json'), JSON.stringify({ items: [{ kind: 'user', text: 'A' }], at: 1 }))
    fs.rmSync(path.join(chatDir(FOLDER_B), 'log.json'), { force: true })
    fs.rmSync(path.join(chatDir(FOLDER_B), 'reply.json'), { force: true })
    const ra = await (await call('GET', '/api/chat-reply', undefined, withLink(a))).json()
    assert.equal(ra.text, 'Aの返事')
    assert.equal(ra.partner, 'live')
    assert.equal(ra.title, 'notes ·「表を足して」')
    const rb = await (await call('GET', '/api/chat-reply', undefined, withLink(b))).json()
    assert.equal(rb.text, undefined)
    assert.equal(rb.partner, 'live')
    assert.equal(rb.title, 'Bの会話')
    assert.deepEqual(await (await call('GET', '/api/chat-reply')).json(), { partner: 'none', sent: 0 })
    assert.deepEqual((await (await call('GET', '/api/chat-log', undefined, withLink(a))).json()).items, [{ kind: 'user', text: 'A' }])
    assert.deepEqual(await (await call('GET', '/api/chat-log', undefined, withLink(b))).json(), {})
    assert.deepEqual(await (await call('GET', '/api/chat-log')).json(), {})
    assert.deepEqual(await (await call('GET', '/api/state')).json(), {})
    // 鍵があっても、合言葉が無ければ読めない。
    assert.equal((await call('GET', '/api/chat-log', undefined, { 'x-note-editor': '1', [CHAT_HEADER]: a })).status, 401)
  })

  test('settings を読むと、今の中身と errors を返す', async () => {
    fs.rmSync(path.join(mdir, 'settings.json'), { force: true })
    assert.deepEqual(await (await call('GET', '/api/settings')).json(), { settings: {}, errors: [] })
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify({ attachmentDir: '../x' }))
    assert.deepEqual(await (await call('GET', '/api/settings')).json(), {
      settings: { attachmentDir: '../x' },
      errors: ['attachmentDirの場所が使えません：../x'],
    })
    assert.equal((await call('GET', '/api/settings', undefined, { 'x-note-editor': '1' })).status, 401)
  })

  test('GET /api/backlinks は合言葉がなければ401。Vault の外・.md でないパス・パスなしは400', async () => {
    fs.mkdirSync(path.join(mroot, 'Tasks'), { recursive: true })
    fs.writeFileSync(path.join(mroot, 'Tasks/a.md'), '---\ntype: task\n---\n')
    fs.writeFileSync(path.join(mroot, 'from.md'), '[[Tasks/a]]\n')
    const q = (p) => `/api/backlinks?path=${encodeURIComponent(p)}`
    assert.equal((await call('GET', q('Tasks/a.md'), undefined, { 'x-note-editor': '1' })).status, 401)
    const ok = await call('GET', q('Tasks/a.md'))
    assert.equal(ok.status, 200)
    assert.deepEqual(await ok.json(), { notes: ['from.md'], truncated: false })
    for (const bad of ['../x.md', '/etc/passwd.md', 'a/../../x.md', '.obsidian/x.md', 'Tasks/a.txt', 'Tasks']) {
      assert.equal((await call('GET', q(bad))).status, 400, bad)
    }
    assert.equal((await call('GET', '/api/backlinks')).status, 400)
  })

  test('settings を重ねて書き、ほかの項目は残す', async () => {
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify({ attachmentDir: 'img' }))
    const res = await call('PUT', '/api/settings', { unlisted: ['archives'] })
    assert.equal(res.status, 200)
    const want = { attachmentDir: 'img', unlisted: ['archives'] }
    assert.deepEqual(await res.json(), { settings: want, errors: [] })
    assert.deepEqual(readJson('settings.json'), want)
  })

  test('periodicRoot を変えても periodic.templates は残る', async () => {
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify({ periodic: { root: 'Days', templates: { daily: 'templates/daily.md' } } }))
    assert.equal((await call('PUT', '/api/settings', { periodicRoot: 'Logs' })).status, 200)
    assert.deepEqual(readJson('settings.json'), { periodic: { root: 'Logs', templates: { daily: 'templates/daily.md' } } })
    // 何もなかったところへ足すと、rootだけの periodic ができる。
    fs.writeFileSync(path.join(mdir, 'settings.json'), '{}')
    await call('PUT', '/api/settings', { periodicRoot: 'Logs' })
    assert.deepEqual(readJson('settings.json'), { periodic: { root: 'Logs' } })
  })

  test('null を渡すとその項目を消す', async () => {
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify({
      attachmentDir: 'img', unlisted: ['a'], periodic: { root: 'Days', templates: { daily: 'x.md' } },
    }))
    const res = await call('PUT', '/api/settings', { attachmentDir: null, unlisted: null, periodicRoot: null })
    assert.equal(res.status, 200)
    assert.deepEqual(readJson('settings.json'), {})
    assert.deepEqual(await res.json(), { settings: {}, errors: [] })
  })

  // デイリーノートの置き方（dailyLayout）とひな形（periodicTemplates）。0.1.14、A-004 log-048。
  test('dailyLayout と periodicTemplates：ほかの項目を変えても残り、periodicRoot: null で一緒に消える', async () => {
    const start = { attachmentDir: 'img', periodic: { root: 'Days', templates: { weekly: 'T/w.md' } } }
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify(start))
    let res = await call('PUT', '/api/settings', { dailyLayout: 'flat', periodicTemplates: { daily: 'T/d.md' } })
    assert.equal(res.status, 200)
    // ひな形は種類ごとに混ぜる（weekly は残る）。
    const set = { attachmentDir: 'img', periodic: { root: 'Days', templates: { weekly: 'T/w.md', daily: 'T/d.md' }, dailyLayout: 'flat' } }
    assert.deepEqual(readJson('settings.json'), set)
    // ほかの項目を変えても、置き方とひな形は残る。置き場を別のフォルダーにしても残る。
    for (const body of [{ attachmentDir: 'pics' }, { unlisted: ['old'] }, { taskSoonDays: 5 }, { periodicRoot: 'Logs' }]) {
      assert.equal((await call('PUT', '/api/settings', body)).status, 200, JSON.stringify(body))
    }
    const after = readJson('settings.json')
    assert.deepEqual(after.periodic, { root: 'Logs', templates: { weekly: 'T/w.md', daily: 'T/d.md' }, dailyLayout: 'flat' })
    // 種類の値を null にすると、その種類だけ消える。dailyLayout: null は既定の形に戻す（項目を消す）。
    res = await call('PUT', '/api/settings', { dailyLayout: null, periodicTemplates: { weekly: null } })
    assert.equal(res.status, 200)
    assert.deepEqual(readJson('settings.json').periodic, { root: 'Logs', templates: { daily: 'T/d.md' } })
    // periodicTemplates: null は全部消す。全部の種類を null にしたときも templates の項目ごと消す。
    await call('PUT', '/api/settings', { periodicTemplates: null })
    assert.deepEqual(readJson('settings.json').periodic, { root: 'Logs' })
    await call('PUT', '/api/settings', { periodicTemplates: { daily: 'T/d.md' } })
    await call('PUT', '/api/settings', { periodicTemplates: { daily: null } })
    assert.deepEqual(readJson('settings.json').periodic, { root: 'Logs' })
    // デイリーノートを使わない（periodicRoot: null）と、置き方とひな形も一緒に消える。
    await call('PUT', '/api/settings', { dailyLayout: 'flat', periodicTemplates: { daily: 'T/d.md' } })
    res = await call('PUT', '/api/settings', { periodicRoot: null })
    assert.equal(res.status, 200)
    assert.equal(readJson('settings.json').periodic, undefined)
  })

  test('dailyLayout と periodicTemplates：置き場がないときは断り、何も書かない', async () => {
    const start = { attachmentDir: 'img' }
    for (const body of [
      { dailyLayout: 'flat' },
      { periodicTemplates: { daily: 'T/d.md' } },
      { attachmentDir: 'pics', dailyLayout: 'nested' },
    ]) {
      fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify(start))
      const res = await call('PUT', '/api/settings', body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.deepEqual((await res.json()).errors, ['dailyLayoutとperiodicTemplatesを決めるには、デイリーノートの置き場が要ります。先に、または同じ頼みでperiodicRootを決めてください'])
      assert.deepEqual(readJson('settings.json'), start, JSON.stringify(body))
    }
    // 置き場を消すのと同じ頼みで置き方を決めようとしたときも断る。
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify({ periodic: { root: 'Days' } }))
    assert.equal((await call('PUT', '/api/settings', { periodicRoot: null, dailyLayout: 'flat' })).status, 400)
    assert.deepEqual(readJson('settings.json'), { periodic: { root: 'Days' } })
    // null（消す）だけなら、消すものがないので何もせず受け付ける。
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify(start))
    assert.equal((await call('PUT', '/api/settings', { dailyLayout: null, periodicTemplates: null })).status, 200)
    assert.deepEqual(readJson('settings.json'), start)
    // 同じ頼みで置き場も決めれば受け付ける。
    assert.equal((await call('PUT', '/api/settings', { periodicRoot: 'Days', dailyLayout: 'flat' })).status, 200)
    assert.deepEqual(readJson('settings.json'), { attachmentDir: 'img', periodic: { root: 'Days', dailyLayout: 'flat' } })
  })

  test('dailyLayout と periodicTemplates：使えない値は断り、何も書かない', async () => {
    const start = { periodic: { root: 'Days', templates: { daily: 'T/d.md' } } }
    const cases = [
      [{ dailyLayout: 'monthly' }, 'periodic.dailyLayoutはnestedかflatにしてください：monthly'],
      [{ dailyLayout: 1 }, 'periodic.dailyLayoutはnestedかflatにしてください：1'],
      [{ periodicTemplates: 'T/d.md' }, 'periodicTemplatesはオブジェクトかnullにしてください'],
      [{ periodicTemplates: { hourly: 'T/h.md' } }, 'periodicTemplatesのhourlyは、daily・weekly・monthly・quarterly・yearlyのどれでもありません'],
      [{ periodicTemplates: { daily: '' } }, 'periodicTemplatesのdailyは、ノートの場所かnullにしてください'],
      [{ periodicTemplates: { daily: '../x.md' } }, 'periodic.templatesのdailyの場所が使えません：../x.md'],
    ]
    for (const [body, error] of cases) {
      fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify(start))
      const res = await call('PUT', '/api/settings', body)
      assert.equal(res.status, 400, JSON.stringify(body))
      assert.ok((await res.json()).errors.includes(error), JSON.stringify(body))
      assert.deepEqual(readJson('settings.json'), start, JSON.stringify(body))
    }
  })

  test('タグの色（tagColor）は1つのタグだけを変え、tasks.soonDays・tags のほかの項目・ほかのタグの色は残す', async () => {
    const start = { attachmentDir: 'img', tasks: { soonDays: 5 }, tags: { colors: { 読書: 'blue', Work: 'green' }, later: 'x' }, other: 1 }
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify(start))
    let res = await call('PUT', '/api/settings', { tagColor: { name: '#仕事', color: 'red' } })
    assert.equal(res.status, 200)
    let want = { ...start, tags: { later: 'x', colors: { 読書: 'blue', Work: 'green', 仕事: 'red' } } }
    assert.deepEqual(readJson('settings.json'), want)
    assert.deepEqual(await res.json(), { settings: want, errors: [] })
    // 同じタグ（大文字と小文字の違い）は、前の書き方を消して入れ直す。
    res = await call('PUT', '/api/settings', { tagColor: { name: 'work', color: 'purple' } })
    assert.equal(res.status, 200)
    assert.deepEqual(readJson('settings.json').tags.colors, { 読書: 'blue', 仕事: 'red', work: 'purple' })
    assert.deepEqual(readJson('settings.json').tasks, { soonDays: 5 })
    // 入れ子のタグは別のタグ。
    await call('PUT', '/api/settings', { tagColor: { name: '仕事/会議', color: 'yellow' } })
    assert.deepEqual(readJson('settings.json').tags.colors, { 読書: 'blue', 仕事: 'red', work: 'purple', '仕事/会議': 'yellow' })
    // 日数と一緒に送っても、両方とも入る。
    await call('PUT', '/api/settings', { taskSoonDays: 7, tagColor: { name: '読書', color: 'orange' } })
    assert.deepEqual(readJson('settings.json').tasks, { soonDays: 7 })
    assert.equal(readJson('settings.json').tags.colors.読書, 'orange')
    assert.equal(readJson('settings.json').attachmentDir, 'img')
    assert.equal(readJson('settings.json').other, 1)
  })

  test('タグの色を null で消す。色がなくなれば tags.colors を、tags が空なら tags ごと消す', async () => {
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify({ tasks: { soonDays: 2 }, tags: { colors: { a: 'red', B: 'blue' } } }))
    let res = await call('PUT', '/api/settings', { tagColor: { name: 'a', color: null } })
    assert.equal(res.status, 200)
    assert.deepEqual(readJson('settings.json'), { tasks: { soonDays: 2 }, tags: { colors: { B: 'blue' } } })
    // 書き方の違う名前（b と B）でも消える。
    res = await call('PUT', '/api/settings', { tagColor: { name: '#b', color: null } })
    assert.equal(res.status, 200)
    assert.deepEqual(readJson('settings.json'), { tasks: { soonDays: 2 } })
    assert.deepEqual((await res.json()).settings, { tasks: { soonDays: 2 } })
    // 色のないタグを消しても 200 で、何も変わらない。
    assert.equal((await call('PUT', '/api/settings', { tagColor: { name: 'none', color: null } })).status, 200)
    assert.deepEqual(readJson('settings.json'), { tasks: { soonDays: 2 } })
    // tags のほかの項目があれば、colors だけを消す。
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify({ tags: { colors: { a: 'red' }, later: 1 } }))
    await call('PUT', '/api/settings', { tagColor: { name: 'a', color: null } })
    assert.deepEqual(readJson('settings.json'), { tags: { later: 1 } })
  })

  test('タグの色：知らない色・名前のない頼みは400で書かない', async () => {
    const start = { tags: { colors: { a: 'red' } } }
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify(start))
    for (const bad of [{ name: 'a', color: 'pink' }, { name: 'a', color: 'Red' }, { name: 'a' }, { name: '', color: 'red' }, { name: '#', color: 'red' }, { color: 'red' }, 'a', ['a', 'red'], null]) {
      const res = await call('PUT', '/api/settings', { tagColor: bad })
      assert.equal(res.status, 400, JSON.stringify(bad))
      assert.equal((await res.json()).errors.length, 1, JSON.stringify(bad))
    }
    assert.deepEqual(readJson('settings.json'), start)
  })

  test('タグの色：settings.json のほかの項目に誤りがあると、色も変えずに400で理由を返す', async () => {
    for (const start of [
      { attachmentDir: '../x', tags: { colors: { a: 'red' } } },
      { tasks: { soonDays: 99 } },
      { tags: { colors: { a: 'pink' } } },
      { tags: { colors: ['red'] } },
      { tags: 'x' },
    ]) {
      fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify(start))
      const res = await call('PUT', '/api/settings', { tagColor: { name: 'b', color: 'blue' } })
      assert.equal(res.status, 400, JSON.stringify(start))
      const { errors } = await res.json()
      assert.ok(errors.length >= 1 && errors.every((e) => typeof e === 'string' && e), JSON.stringify(start))
      assert.deepEqual(readJson('settings.json'), start, JSON.stringify(start))
    }
    // 壊れた JSON なら409（今までどおり）。
    fs.writeFileSync(path.join(mdir, 'settings.json'), '{oops')
    assert.equal((await call('PUT', '/api/settings', { tagColor: { name: 'b', color: 'blue' } })).status, 409)
    fs.rmSync(path.join(mdir, 'settings.json'), { force: true })
    // ファイルがなければ作る。
    assert.equal((await call('PUT', '/api/settings', { tagColor: { name: 'b', color: 'blue' } })).status, 200)
    assert.deepEqual(readJson('settings.json'), { tags: { colors: { b: 'blue' } } })
  })

  test('settings に使えない場所があれば、書かずに400で理由を返す', async () => {
    fs.writeFileSync(path.join(mdir, 'settings.json'), JSON.stringify({ attachmentDir: 'img' }))
    const res = await call('PUT', '/api/settings', { attachmentDir: '../x' })
    assert.equal(res.status, 400)
    assert.equal((await res.json()).errors.length, 1)
    assert.deepEqual(readJson('settings.json'), { attachmentDir: 'img' })
    assert.equal((await call('PUT', '/api/settings', { unlisted: 'abc' })).status, 400)
  })

  test('今の settings.json が壊れていれば、書かずに409を返す', async () => {
    for (const broken of ['{oops', '[1]']) {
      fs.writeFileSync(path.join(mdir, 'settings.json'), broken)
      const res = await call('PUT', '/api/settings', { attachmentDir: 'img' })
      assert.equal(res.status, 409)
      assert.ok((await res.json()).errors.length >= 1)
      assert.equal(fs.readFileSync(path.join(mdir, 'settings.json'), 'utf8'), broken)
    }
  })

  test('settings は壊れたJSONや配列を400で断る', async () => {
    const raw = (url, body) => fetch(mbase + url, { method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body })
    for (const url of ['/api/settings']) {
      assert.equal((await raw(url, '{oops')).status, 400, url)
      assert.equal((await raw(url, '[1]')).status, 400, url)
      assert.equal((await raw(url, 'null')).status, 400, url)
    }
  })

  test('need-ticket は中身を付けて送られたら413で、書かない', async () => {
    fs.rmSync(path.join(mdir, 'need-ticket.json'), { force: true })
    const res = await fetch(mbase + '/api/need-ticket', { method: 'POST', headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: '{"a":1}' })
    assert.equal(res.status, 413)
    assert.equal(fs.existsSync(path.join(mdir, 'need-ticket.json')), false)
  })

  test('need-ticket は未来の時刻が残っていても書き直す', async () => {
    fs.writeFileSync(path.join(mdir, 'need-ticket.json'), JSON.stringify({ at: Date.now() + 3_600_000 }))
    assert.equal((await call('POST', '/api/need-ticket', undefined, { 'x-note-editor': '1' })).status, 200)
    assert.ok(readJson('need-ticket.json').at <= Date.now())
  })

  test('need-ticket は open-pending.json の期限の前なら pending: true を返す', async () => {
    fs.writeFileSync(path.join(mdir, 'open-pending.json'), JSON.stringify({ until: Date.now() + 60_000 }))
    const res = await call('POST', '/api/need-ticket', undefined, { 'x-note-editor': '1' })
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { pending: true })
  })

  test('need-ticket は open-pending.json が無い、期限が過ぎた、読めないときは pending: false を返す', async () => {
    const file = path.join(mdir, 'open-pending.json')
    const ask = async () => (await call('POST', '/api/need-ticket', undefined, { 'x-note-editor': '1' })).json()
    fs.rmSync(file, { force: true })
    assert.deepEqual(await ask(), { pending: false })
    fs.writeFileSync(file, JSON.stringify({ until: Date.now() - 1 }))
    assert.deepEqual(await ask(), { pending: false })
    for (const broken of ['{oops', '[1]', JSON.stringify({ until: 'soon' }), 'null']) {
      fs.writeFileSync(file, broken)
      assert.deepEqual(await ask(), { pending: false }, broken)
    }
    fs.rmSync(file, { force: true })
  })

  test('need-ticket の返事に、合言葉も鍵も入らない', async () => {
    const { token } = JSON.parse(fs.readFileSync(path.join(mdir, 'server.json'), 'utf8'))
    fs.writeFileSync(path.join(mdir, 'open-pending.json'), JSON.stringify({ until: Date.now() + 60_000 }))
    const res = await call('POST', '/api/need-ticket', undefined, { 'x-note-editor': '1' })
    const text = await res.text()
    assert.deepEqual(Object.keys(JSON.parse(text)), ['pending'])
    assert.ok(!text.includes(token))
    assert.ok(![...res.headers.values()].some((v) => v.includes(token)))
    fs.rmSync(path.join(mdir, 'open-pending.json'), { force: true })
  })
})

test('health は、update.json の版がこのサーバー（0.0.0-dev）より新しいときだけ newer を返す', async () => {
  const file = path.join(backupDir, 'vault', 'update.json')
  const newer = async () => (await (await fetch(`${base}/api/health`)).json()).newer
  try {
    fs.rmSync(file, { force: true })
    assert.equal(await newer(), undefined)
    for (const [version, want] of [
      ['0.0.1', '0.0.1'],
      ['0.0.0', '0.0.0'], // 境目のすぐ外：-dev の付かない同じ番号は新しい
      ['0.0.0-dev', undefined], // 境目：同じ版
      ['0.0.0-alpha', undefined],
      ['0.1.9x', undefined],
      [9, undefined],
      [null, undefined],
    ]) {
      fs.writeFileSync(file, JSON.stringify({ version, at: 1 }))
      assert.equal(await newer(), want, String(version))
    }
    fs.writeFileSync(file, '{壊れている')
    assert.equal(await newer(), undefined)
  } finally {
    fs.rmSync(file, { force: true })
  }
})

test('つながっていないタブのつなぎ直し（0.1.18、log-076）：動いているチャットを番号とフォルダーの名前で返し、選んだチャットにつなぐ', async () => {
  const top = path.join(backupDir, 'vault', 'chats')
  const mk = (ch, info) => {
    const dir = path.join(top, ch.repeat(64))
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'link.json'), JSON.stringify(info))
    return dir
  }
  for (const name of fs.existsSync(top) ? fs.readdirSync(top) : []) fs.rmSync(path.join(top, name), { recursive: true, force: true })
  const now = Date.now()
  const a1 = mk('1', { at: now, project: 'my-project', started: 1000, title: 'my-project ·「最初の文」', binds: [] })
  mk('2', { at: now, project: 'my-project', started: 2000, binds: [] })
  mk('3', { at: now, title: 'old-mod ·「古い Mod」', binds: [] })
  mk('4', { at: now - 60_000, project: 'stale', binds: [] })
  mk('5', { at: now, closed: true, project: 'closed' })
  const H = { 'content-type': 'application/json', 'x-note-editor': '1' }
  const raw = await (await fetch(`${base}/api/chat-candidates`, { headers: H })).text()
  const { chats } = JSON.parse(raw)
  assert.deepEqual(chats.map((c) => [c.name, c.started ?? null]), [['my-project', 1000], ['my-project', 2000], ['old-mod', null]])
  for (const c of chats) assert.match(c.id, /^[0-9a-f]{32}$/)
  // 結び付けのフォルダーの名前と、最初に送った文は返さない。
  for (const ch of '12345') assert.ok(!raw.includes(ch.repeat(64)))
  assert.ok(!raw.includes('最初の文') && !raw.includes('古い Mod'))
  // 押していないチャット（合図のない link.json。0.1.18 の Mod が自分で書く、log-077）も一覧に出る。合図がないので chat-bind では引き換えられず、
  // 鍵のない画面は、そのチャットがあっても live にならない（送れるのは、選んでつないだ画面だけ）。
  mk('6', { at: now, project: 'unpressed', binds: [] })
  const withSix = JSON.parse(await (await fetch(`${base}/api/chat-candidates`, { headers: H })).text()).chats
  assert.ok(withSix.some((c) => c.name === 'unpressed'))
  assert.equal((await fetch(`${base}/api/chat-bind`, { method: 'POST', headers: H, body: JSON.stringify({ bind: 'S'.repeat(43) }) })).status, 404)
  assert.equal((await (await fetch(`${base}/api/chat-reply`, { headers: H })).json()).partner, 'none')
  const send6 = (cred) => fetch(`${base}/api/state`, { method: 'PUT', headers: { ...H, ...(cred ? { [CHAT_HEADER]: cred } : {}) }, body: JSON.stringify({ sendChat: { text: '送る', at: Date.now() } }) })
  assert.equal((await send6(null)).status, 409)
  const picked6 = await (await fetch(`${base}/api/chat-pick`, { method: 'POST', headers: H, body: JSON.stringify({ id: withSix.find((c) => c.name === 'unpressed').id }) })).json()
  assert.equal((await send6(picked6.cred)).status, 200)
  fs.rmSync(path.join(top, '6'.repeat(64)), { recursive: true, force: true })
  // 形の違う番号は 400、知らない番号は 404。
  const pick = (id, extra = {}) => fetch(`${base}/api/chat-pick`, { method: 'POST', headers: { ...H, ...extra }, body: JSON.stringify({ id }) })
  assert.equal((await pick('x')).status, 400)
  assert.equal((await pick('0'.repeat(32))).status, 404)
  const res = await pick(chats[0].id)
  assert.equal(res.status, 200)
  const { cred } = await res.json()
  assert.match(cred, /^[A-Za-z0-9_-]{43}$/)
  assert.ok(JSON.parse(fs.readFileSync(path.join(a1, 'picked.json'), 'utf8')).at >= now)
  // つないだタブは、そのチャットに送れる。見出しに出すのはフォルダーの名前（project）。
  const reply = await (await fetch(`${base}/api/chat-reply`, { headers: { ...H, [CHAT_HEADER]: cred } })).json()
  assert.equal(reply.partner, 'live')
  assert.equal(reply.project, 'my-project')
  // つながっているタブには一覧を返さず、選び直しも断る。
  assert.deepEqual((await (await fetch(`${base}/api/chat-candidates`, { headers: { ...H, [CHAT_HEADER]: cred } })).json()).chats, [])
  assert.equal((await pick(chats[1].id, { [CHAT_HEADER]: cred })).status, 409)
  // 印が古いだけなら gone で closed は false、Mod が終わりの印を書いたら closed が true（画面は closed のときだけ押さずにつなぎ直す）。
  const replyOf = async () => (await fetch(`${base}/api/chat-reply`, { headers: { ...H, [CHAT_HEADER]: cred } })).json()
  fs.writeFileSync(path.join(a1, 'link.json'), JSON.stringify({ at: now - 60_000, project: 'my-project', binds: [] }))
  assert.deepEqual([(await replyOf()).partner, (await replyOf()).closed], ['gone', false])
  // gone になってからの時間は、最後の印の時刻から数える（印が60秒前なら、40秒を引いて20秒ほど）。
  const { goneMs } = await replyOf()
  assert.ok(goneMs >= 20_000 && goneMs < 30_000, String(goneMs))
  // 印が戻れば、同じチャットにつながったまま（つなぎ替えていない）。
  fs.writeFileSync(path.join(a1, 'link.json'), JSON.stringify({ at: Date.now(), project: 'my-project', binds: [] }))
  assert.deepEqual([(await replyOf()).partner, (await replyOf()).project], ['live', 'my-project'])
  fs.writeFileSync(path.join(a1, 'link.json'), JSON.stringify({ at: 0, closed: true }))
  assert.deepEqual([(await replyOf()).partner, (await replyOf()).closed], ['gone', true])
  for (const name of fs.readdirSync(top)) fs.rmSync(path.join(top, name), { recursive: true, force: true })
})
