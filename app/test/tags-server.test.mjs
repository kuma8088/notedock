import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { createNoteMemo } from '../server/note-memo.mjs'
import { scanVault } from '../server/paths.mjs'
import { createTagIndex } from '../server/tags.mjs'
import { makeTempDir } from './tmp.mjs'

function makeRoot() {
  return fs.realpathSync(makeTempDir('tags-root-'))
}
function put(root, rel, content) {
  const full = path.join(root, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
  return full
}
// 試験用の索引。notes() はそのつどたどり直す。待ちは終わるまで（Infinity）、前の答えは使わない（freshMs: 0）。
// 時間で区切る順番の譲り方（sliceMs）は、遅いパソコンで止まる所が変わらないよう、ここでは使わない。
function indexOf(root, options = {}) {
  const scan = options.scan ?? {}
  return createTagIndex(root, { notes: () => scanVault(root, scan), waitMs: Infinity, freshMs: 0, sliceMs: null, ...options })
}
const names = async (index) => (await index.tags()).tags

test('タグの名前と件数（そのタグを書いたノートの数）を、件数の多い順、同じなら名前の順で返す', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#仕事 #読書 #仕事\n')
  put(root, 'b.md', '---\ntags: [仕事]\n---\n#旅行\n')
  put(root, 'c.md', '本文だけ\n')
  const index = indexOf(root)
  assert.deepEqual(await index.tags(), {
    tags: [
      { name: '仕事', count: 2 },
      { name: '旅行', count: 1 },
      { name: '読書', count: 1 },
    ],
    aliases: [],
    truncated: false,
    loading: false,
  })
})

test('?name= の一覧：そのタグを書いたノートをパスの順で返す。大文字小文字・頭の #・濁点の持ち方の違いは同じタグ', async () => {
  const root = makeRoot()
  put(root, 'z.md', '#Work\n')
  put(root, 'a/b.md', '#work\n')
  put(root, 'c.md', '#WORK #work\n')
  put(root, 'd.md', '#other\n')
  const index = indexOf(root)
  const got = await index.notesOf('#WoRk')
  // 出す名前は、いちばん多く使われた書き方（work は2つのノート）。
  assert.deepEqual(got, { name: 'work', notes: ['a/b.md', 'c.md', 'z.md'], truncated: false, loading: false })
  assert.deepEqual(await names(index), [
    { name: 'work', count: 3 },
    { name: 'other', count: 1 },
  ])
  const nfd = 'バグ'.normalize('NFD')
  put(root, 'e.md', `#${nfd}\n`)
  put(root, 'f.md', '#バグ\n')
  assert.deepEqual((await index.notesOf('バグ'.normalize('NFD'))).notes, ['e.md', 'f.md'])
  assert.equal((await index.notesOf('バグ')).name, 'バグ')
})

test('同じ数の書き方があるときは、文字の順で先のものを名前にする（返事のたびに変わらない）', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#work\n')
  put(root, 'b.md', '#Work\n')
  const index = indexOf(root)
  assert.deepEqual(await names(index), [{ name: 'Work', count: 2 }])
})

test('知らないタグは空の一覧。入れ子のタグは親のタグの件数に足さない', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#仕事/会議\n')
  put(root, 'b.md', '#仕事\n')
  const index = indexOf(root)
  assert.deepEqual(await index.notesOf('ない'), { name: 'ない', notes: [], truncated: false, loading: false })
  assert.deepEqual((await index.notesOf('仕事')).notes, ['b.md'])
  assert.deepEqual((await index.notesOf('仕事/会議')).notes, ['a.md'])
})

test('変わったノートだけ読み直す。消したノートは外す', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#a\n')
  put(root, 'b.md', '#b\n')
  put(root, 'c.md', '#c\n')
  const index = indexOf(root)
  assert.deepEqual((await names(index)).map((t) => t.name), ['a', 'b', 'c'])
  assert.equal(index.reads(), 3)
  await index.tags()
  assert.equal(index.reads(), 3)
  put(root, 'b.md', '#b2 と長くした\n')
  assert.deepEqual((await names(index)).map((t) => t.name), ['a', 'b2', 'c'])
  assert.equal(index.reads(), 4)
  fs.rmSync(path.join(root, 'c.md'))
  assert.deepEqual((await names(index)).map((t) => t.name), ['a', 'b2'])
  assert.deepEqual((await index.notesOf('c')).notes, [])
})

test('隠しファイルと、一覧に出さないフォルダー（unlisted）の中のノートのタグは入れない', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#見える\n')
  put(root, 'secret.md', '#隠し\n')
  put(root, 'Archive/old.md', '#しまった\n')
  put(root, 'archive2/x.md', '#別のフォルダー\n')
  put(root, '.obsidian/x.md', '#ドットの中\n')
  const scan = { isHidden: (full) => path.basename(full) === 'secret.md', unlisted: new Set(['archive']) }
  const index = indexOf(root, { scan })
  assert.deepEqual((await names(index)).map((t) => t.name), ['別のフォルダー', '見える'])
  assert.deepEqual((await index.notesOf('隠し')).notes, [])
  assert.deepEqual((await index.notesOf('しまった')).notes, [])
})

test('ノートが多すぎて一覧が途中まで（scanVault の上限）のときは truncated: true', async () => {
  const root = makeRoot()
  for (let i = 0; i < 5; i++) put(root, `n${i}.md`, '#t\n')
  const index = indexOf(root, { scan: { maxEntries: 3 } })
  const got = await index.tags()
  assert.equal(got.truncated, true)
  assert.deepEqual(got.tags, [{ name: 't', count: 3 }])
  assert.equal((await index.notesOf('t')).truncated, true)
})

test('読み終わる前は、読めた分だけで答えて loading: true を付ける。読み終わったら loading: false', async () => {
  const root = makeRoot()
  for (let i = 0; i < 6; i++) put(root, `n${i}.md`, `#t${i}\n`)
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let pauses = 0
  const index = indexOf(root, { batch: 2, waitMs: 0, pause: async () => { pauses++; await gate } })
  const first = await index.tags()
  assert.equal(first.loading, true)
  // 一度に2件ずつ読むので、最初に止まったところまでの2件だけ。
  assert.deepEqual(first.tags.map((t) => t.name), ['t0', 't1'])
  const one = await index.notesOf('t5')
  assert.deepEqual(one, { name: 't5', notes: [], truncated: false, loading: true })
  release()
  // 読み直しが終わるのを待ってから、もう一度聞く。
  while (index.busy()) await new Promise((resolve) => setTimeout(resolve, 5))
  const done = await index.tags()
  assert.equal(done.loading, false)
  assert.equal(done.tags.length, 6)
  assert.ok(pauses >= 2)
})

test('読み直しの途中の答えには、一覧から外れたノート（ほかのアプリで消した）のタグを入れない', async () => {
  const root = makeRoot()
  for (let i = 0; i < 4; i++) put(root, `n${i}.md`, `#t${i}\n`)
  let gate = null
  const index = indexOf(root, { batch: 1, waitMs: 0, pause: async () => { if (gate) await gate.promise } })
  await new Promise((resolve) => setTimeout(resolve, 0))
  while (index.busy() || (await index.tags()).loading) await new Promise((resolve) => setTimeout(resolve, 2))
  assert.equal((await index.tags()).tags.length, 4)
  fs.rmSync(path.join(root, 'n3.md'))
  // 読み直しで1件読んだところで止めるため、先頭のノートも書き換える。
  put(root, 'n0.md', '#t0b と書き換えた\n')
  let release
  gate = { promise: new Promise((resolve) => { release = resolve }) }
  const partial = await index.tags()
  assert.equal(partial.loading, true)
  assert.deepEqual(partial.tags.map((t) => t.name), ['t0b', 't1', 't2'])
  gate = null
  release()
})

test('読み直しが終わってから freshMs の間は前の答えを使う。invalidate() のあとは読み直す', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#a\n')
  let clock = 1000
  const index = indexOf(root, { freshMs: 3000, now: () => clock })
  assert.deepEqual((await names(index)).map((t) => t.name), ['a'])
  put(root, 'b.md', '#b\n')
  clock += 1000
  assert.deepEqual((await names(index)).map((t) => t.name), ['a'])
  index.invalidate()
  assert.deepEqual((await names(index)).map((t) => t.name), ['a', 'b'])
  put(root, 'c.md', '#c\n')
  clock += 3001
  assert.deepEqual((await names(index)).map((t) => t.name), ['a', 'b', 'c'])
})

test('一覧を作れないとき（notes() が投げる）は失敗を返し、次の問い合わせでやり直す', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#a\n')
  let broken = true
  const index = createTagIndex(root, {
    notes: () => {
      if (broken) throw new Error('一覧が作れない')
      return scanVault(root)
    },
    waitMs: Infinity,
    freshMs: 0,
  })
  await assert.rejects(index.tags(), /一覧が作れない/)
  broken = false
  assert.deepEqual((await names(index)).map((t) => t.name), ['a'])
})

test('待たずに返したあとで読み直しが失敗しても、処理されない失敗にならない', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#a\n')
  put(root, 'b.md', '#b\n')
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let calls = 0
  const listed = scanVault(root)
  const index = createTagIndex(root, {
    notes: () => {
      calls++
      if (calls === 2) throw new Error('2回目は失敗')
      return listed
    },
    batch: 1,
    waitMs: 0,
    freshMs: 0,
    pause: () => gate,
  })
  const unhandled = []
  const onUnhandled = (reason) => unhandled.push(reason)
  process.on('unhandledRejection', onUnhandled)
  try {
    assert.equal((await index.tags()).loading, true)
    index.invalidate()
    // 読み直しの途中に来た問い合わせ：今の読み直しのあとにもう1回読み直す（その2回目が失敗する）。待たずに返る。
    assert.equal((await index.tags()).loading, true)
    release()
    while (index.busy()) await new Promise((resolve) => setTimeout(resolve, 2))
    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(unhandled, [])
    assert.equal(calls, 2)
  } finally {
    process.off('unhandledRejection', onUnhandled)
  }
})

test('既定の待ち（setTimeout）で、読んでいる途中にほかの処理へ順番を譲る', async () => {
  const root = makeRoot()
  for (let i = 0; i < 10; i++) put(root, `n${i}.md`, '#t\n')
  const index = indexOf(root, { batch: 2 })
  const order = []
  const done = index.tags().then(() => order.push('done'))
  setTimeout(() => order.push('other'), 0)
  await done
  assert.deepEqual(order, ['other', 'done'])
})

test('note-memo の peek()：読み直しの途中でも、待たずに読めた分を返す', async () => {
  const root = makeRoot()
  for (let i = 0; i < 4; i++) put(root, `n${i}.md`, `本文${i}\n`)
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const memo = createNoteMemo(root, { list: () => scanVault(root), extract: (text) => text.trim(), batch: 2, pause: () => gate })
  assert.deepEqual(memo.peek(), { entries: new Map(), listed: null, version: 0, completed: 0 })
  const run = memo.refresh()
  await new Promise((resolve) => setTimeout(resolve, 0))
  const mid = memo.peek()
  assert.deepEqual([...mid.entries.keys()], ['n0.md', 'n1.md'])
  assert.equal(mid.completed, 0)
  assert.equal(mid.version, 2)
  release()
  await run
  const end = memo.peek()
  assert.equal(end.entries.size, 4)
  assert.equal(end.completed, 1)
  // 変わっていなければ version は増えない。
  await memo.refresh()
  assert.equal(memo.peek().version, end.version)
  fs.rmSync(path.join(root, 'n0.md'))
  await memo.refresh()
  assert.equal(memo.peek().version, end.version + 1)
})

test('大きいノート（1つの段落にリンクが並ぶ 1MB、引用の 1MB）も読み、ほかのノートと同じく数える', async () => {
  const root = makeRoot()
  const repeat = (unit, bytes) => unit.repeat(Math.ceil(bytes / Buffer.byteLength(unit)))
  put(root, 'big/para.md', '---\ntags: [大きい]\n---\n' + repeat('[文字](https://example.com/a) ', 1_000_000) + ' #段落の最後\n')
  put(root, 'big/quote.md', '> ' + repeat('[文字](https://example.com/a) #引用 ', 1_000_000) + '\n')
  put(root, 'small.md', '#段落の最後 #小さい\n')
  const index = indexOf(root)
  const started = performance.now()
  assert.deepEqual(await names(index), [
    { name: '段落の最後', count: 2 },
    { name: '大きい', count: 1 },
    { name: '小さい', count: 1 },
    { name: '引用', count: 1 },
  ])
  // Markdown の読み取りのままだと、1MB の段落だけで1秒ほどかかった。遅いパソコンでも通るよう、上限は2秒にする。
  assert.ok(performance.now() - started < 2000)
})

test('note-memo の sliceMs：件数に届かなくても、続けて読んだ時間が上限を超えたら順番を譲る', async () => {
  const root = makeRoot()
  for (let i = 0; i < 4; i++) put(root, `n${i}.md`, `本文${i}\n`)
  const slow = (text) => {
    const until = performance.now() + 6
    while (performance.now() < until) {}
    return text.trim()
  }
  let pauses = 0
  const timed = createNoteMemo(root, { list: () => scanVault(root), extract: slow, batch: 100, sliceMs: 5, pause: async () => { pauses++ } })
  await timed.refresh()
  // 1件読むたびに5ミリ秒を超えるので、2件目から先の前で毎回譲る。
  assert.equal(pauses, 3)
  pauses = 0
  const counted = createNoteMemo(root, { list: () => scanVault(root), extract: slow, batch: 100, pause: async () => { pauses++ } })
  await counted.refresh()
  assert.equal(pauses, 0)
})

// ---- サーバー ----

async function startApp(root, tagOptions) {
  const stateDir = makeTempDir('tags-state-')
  const app = createApp({ root, backupDir: stateDir, stateDir, vaultDir: path.join(stateDir, 'vault'), noToken: true, tagOptions })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (method, pathname, body) => {
    const res = await fetch(base + pathname, {
      method,
      headers: { 'x-note-editor': '1', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
  const close = () =>
    new Promise((resolve) => {
      server.closeAllConnections()
      server.close(resolve)
    })
  return { call, close }
}

test('GET /api/tags と GET /api/tags?name=…', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#仕事 #読書\n')
  put(root, 'Daily/b.md', '---\ntags:\n  - 仕事\n---\n')
  const { call, close } = await startApp(root, { waitMs: Infinity })
  try {
    const list = await call('GET', '/api/tags')
    assert.equal(list.status, 200)
    assert.deepEqual(list.json, { tags: [{ name: '仕事', count: 2 }, { name: '読書', count: 1 }], aliases: [], truncated: false, loading: false })
    const one = await call('GET', `/api/tags?name=${encodeURIComponent('#仕事')}`)
    assert.equal(one.status, 200)
    assert.deepEqual(one.json, { name: '仕事', notes: ['Daily/b.md', 'a.md'], truncated: false, loading: false })
    assert.equal((await call('GET', '/api/tags?name=')).status, 400)
    assert.equal((await call('GET', '/api/tags?name=%20')).status, 400)
    assert.equal((await call('GET', `/api/tags?name=${'a'.repeat(1001)}`)).status, 400)
  } finally {
    await close()
  }
})

test('NoteDock がノートを保存・作成したら、前の答えを使わずに読み直す。一覧に出さないフォルダーを変えたときも', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#前\n')
  put(root, 'Old/x.md', '#古い\n')
  // 前の答えを使う長さを長くしても、NoteDock が書いたあとは読み直す。
  const { call, close } = await startApp(root, { waitMs: Infinity, freshMs: 60_000 })
  try {
    const tagNames = async () => (await call('GET', '/api/tags')).json.tags.map((t) => t.name).sort()
    assert.deepEqual(await tagNames(), ['前', '古い'])
    const note = (await call('GET', '/api/note?path=a.md')).json
    const saved = await call('PUT', '/api/note?path=a.md', { text: '#後\n', baseHash: note.hash })
    assert.equal(saved.status, 200)
    assert.deepEqual(await tagNames(), ['古い', '後'])
    assert.equal((await call('POST', '/api/note?path=new.md', { text: '#新しい\n' })).status, 201)
    assert.deepEqual(await tagNames(), ['古い', '後', '新しい'])
    assert.equal((await call('PUT', '/api/settings', { unlisted: ['Old'] })).status, 200)
    assert.deepEqual(await tagNames(), ['後', '新しい'])
    // ほかのアプリが書いたものは、前の答えを使う間は出ない。
    put(root, 'outside.md', '#外から\n')
    assert.deepEqual(await tagNames(), ['後', '新しい'])
    // タグの色だけを変えても読み直さない（色はタグに入れるノートを変えないため。0.1.5 M4）。ほかのアプリが書き換えたノートで見る。
    put(root, 'a.md', '#後 #書き換え\n')
    assert.equal((await call('PUT', '/api/settings', { tagColor: { name: '後', color: 'red' } })).status, 200)
    assert.deepEqual(await tagNames(), ['後', '新しい'])
    // 日数などほかの項目を変えたときは、今までどおり読み直す。
    assert.equal((await call('PUT', '/api/settings', { taskSoonDays: 4 })).status, 200)
    assert.deepEqual(await tagNames(), ['後', '新しい', '書き換え'])
  } finally {
    await close()
  }
})

test('NoteDock がノートを移動・ゴミ箱へ移動したとき、タスクを作ったとき、日々のノートを作ったときも読み直す', async () => {
  const root = makeRoot()
  put(root, 'a.md', '#移す\n')
  put(root, 'b.md', '#消す\n')
  put(root, 'Templates/daily.md', '---\ntags: [日記]\n---\n# {{title}}\n')
  fs.mkdirSync(path.join(root, 'Moved'))
  const stateDir = makeTempDir('tags-state-')
  const vaultDir = path.join(stateDir, 'vault')
  fs.mkdirSync(vaultDir, { recursive: true })
  fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify({ periodic: { root: 'Periodic', templates: { daily: 'Templates/daily.md' } } }))
  // Mac のごみ箱の代わりに、Vault の外の一時フォルダーへ移す（Windows はもともと Vault の .trash へ移すので使われない）。
  const trashDir = makeTempDir('tags-trash-')
  const trashRun = (_cmd, [file]) => fs.renameSync(file, path.join(trashDir, path.basename(file)))
  const app = createApp({ root, backupDir: stateDir, stateDir, vaultDir, noToken: true, trashRun, tagOptions: { waitMs: Infinity, freshMs: 60_000 } })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (method, pathname, body) => {
    const res = await fetch(base + pathname, { method, headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
  const tagNames = async () => (await call('GET', '/api/tags')).json.tags.map((t) => t.name).sort()
  const notesOf = async (name) => (await call('GET', `/api/tags?name=${encodeURIComponent(name)}`)).json.notes
  try {
    assert.deepEqual(await tagNames(), ['日記', '消す', '移す'])
    // 移動：同じタグが新しい場所のノートとして出る。
    assert.equal((await call('POST', '/api/move', { from: 'a.md', to: 'Moved/a.md' })).status, 200)
    assert.deepEqual(await notesOf('移す'), ['Moved/a.md'])
    // ゴミ箱：そのノートのタグが消える。
    assert.equal((await call('POST', '/api/trash', { path: 'b.md' })).status, 200)
    assert.deepEqual(await tagNames(), ['日記', '移す'])
    // タスクの作成：本文に移した行のタグが出る。
    const task = await call('POST', '/api/tasks', { title: '買い物', created: '2026-11-29', body: '- 牛乳 #買い物\n' })
    assert.equal(task.status, 201)
    assert.deepEqual(await notesOf('買い物'), [task.json.path])
    // 日々のノートの作成：ひな形のプロパティの tags が出る。
    const daily = await call('POST', '/api/periodic/open', { period: 'daily', date: '2026-11-29', now: '2026-11-29T08:00' })
    assert.equal(daily.status, 201)
    assert.deepEqual(await notesOf('日記'), ['Templates/daily.md', daily.json.path].sort())
    // 比べるため：ほかのアプリが書いたものは、前の答えを使う間は出ない。
    put(root, 'outside.md', '#外から\n')
    assert.ok(!(await tagNames()).includes('外から'))
  } finally {
    await new Promise((resolve) => {
      server.closeAllConnections()
      server.close(resolve)
    })
  }
})

test('GET /api/tags：初めての読み込みの途中にも、ほかの問い合わせが返る', { timeout: 10_000 }, async () => {
  const root = makeRoot()
  for (let i = 0; i < 20; i++) put(root, `Notes/n${String(i).padStart(2, '0')}.md`, `#t${i % 4}\n`)
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let arrive
  const arrived = new Promise((resolve) => { arrive = resolve })
  const pause = async () => {
    arrive()
    await gate
  }
  const { call, close } = await startApp(root, { batch: 3, pause, waitMs: Infinity })
  try {
    let settled = false
    const pending = call('GET', '/api/tags').then((res) => {
      settled = true
      return res
    })
    await arrived
    assert.equal((await call('GET', `/api/note?path=${encodeURIComponent('Notes/n00.md')}`)).status, 200)
    assert.equal((await call('GET', '/api/tasks')).status, 200)
    assert.equal(settled, false)
    release()
    const done = await pending
    assert.equal(done.status, 200)
    assert.deepEqual(done.json.tags, [0, 1, 2, 3].map((i) => ({ name: `t${i}`, count: 5 })))
    assert.equal(done.json.loading, false)
  } finally {
    release()
    await close()
  }
})
