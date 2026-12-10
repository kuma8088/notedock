import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { scanVault } from '../server/paths.mjs'
import { createSearchIndex, snippetAt } from '../server/search.mjs'
import { createTagIndex } from '../server/tags.mjs'
import { aliasesIn } from '../src/aliases.mjs'
import { makeTempDir } from './tmp.mjs'

function makeRoot() {
  return fs.realpathSync(makeTempDir('search-root-'))
}
function put(root, rel, content) {
  const full = path.join(root, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
  return full
}
function indexOf(root, options = {}) {
  const scan = options.scan ?? {}
  return createSearchIndex(root, { notes: () => scanVault(root, scan), sliceMs: null, ...options })
}
const paths = (result) => result.notes.map((note) => note.path)

test('打った文字をそのまま含むノートを返す。英字の大文字と小文字は区別しない', async () => {
  const root = makeRoot()
  put(root, 'a.md', '# 見出し\n今日は Project Alpha の会議\n')
  put(root, 'b.md', 'project alphabet\n')
  put(root, 'c.md', 'project と alpha は別の行\nalpha\n')
  const index = indexOf(root)
  assert.deepEqual(paths(await index.search('PROJECT ALPHA')), ['a.md', 'b.md'])
  assert.deepEqual(paths(await index.search('の会議')), ['a.md'])
  // スペースで区切った AND にはしない（並びのまま含むものだけ）。
  assert.deepEqual(paths(await index.search('alpha project')), [])
  // 正規表現にはしない（. や * は文字として探す）。
  put(root, 'd.md', 'a.b と a*b\n')
  assert.deepEqual(paths(await index.search('a.b')), ['d.md'])
  assert.deepEqual(paths(await index.search('a*b')), ['d.md'])
  assert.deepEqual(paths(await index.search('ject.al')), [])
})

test('結果の行は、語を含む1行。語の位置と長さを返す', async () => {
  const root = makeRoot()
  put(root, 'a.md', '1行目\r\n2行目に Keyword がある\r\n3行目\r\n')
  const index = indexOf(root)
  const [hit] = (await index.search('keyword')).notes
  assert.equal(hit.line, '2行目に Keyword がある')
  assert.equal(hit.line.slice(hit.at, hit.at + hit.length), 'Keyword')
  assert.equal(hit.cutStart, false)
  assert.equal(hit.cutEnd, false)
})

test('長い行は語のまわりで切る（語は切らない）', () => {
  const text = 'x'.repeat(500) + '語' + 'y'.repeat(500)
  const got = snippetAt(text, 500, 1)
  assert.equal(got.line.slice(got.at, got.at + 1), '語')
  assert.equal(got.line.length, 160)
  assert.equal(got.at, 16)
  assert.equal(got.cutStart, true)
  assert.equal(got.cutEnd, true)
  // 語が上限より長くても、語の終わりまで入れる。
  const long = snippetAt('a'.repeat(1000), 0, 300)
  assert.equal(long.line.length, 300)
  // 上限ちょうどの行は切らない。
  const just = snippetAt('z'.repeat(160), 10, 1)
  assert.equal(just.line.length, 160)
  assert.equal(just.cutStart, false)
  assert.equal(just.cutEnd, false)
  const over = snippetAt('z'.repeat(161), 10, 1)
  assert.equal(over.cutEnd, true)
})

test('濁点の持ち方（NFD と NFC）が違っても見つける', async () => {
  const root = makeRoot()
  put(root, 'a.md', 'バグを直す'.normalize('NFD') + '\n')
  const index = indexOf(root)
  assert.deepEqual(paths(await index.search('バグ')), ['a.md'])
})

test('返すノートの数に上限を置き、超えたら more: true', async () => {
  const root = makeRoot()
  for (let i = 0; i < 4; i++) put(root, `n${i}.md`, '共通の語\n')
  const index = indexOf(root, { limit: 3 })
  const over = await index.search('共通')
  assert.equal(over.notes.length, 3)
  assert.equal(over.more, true)
  const exact = await indexOf(root, { limit: 4 }).search('共通')
  assert.equal(exact.notes.length, 4)
  assert.equal(exact.more, false)
})

test('隠しファイルと、一覧に出さないフォルダー（unlisted）の中のノートは探さない', async () => {
  const root = makeRoot()
  put(root, 'a.md', '秘密の語\n')
  put(root, 'secret.md', '秘密の語\n')
  put(root, 'Archive/old.md', '秘密の語\n')
  put(root, '.obsidian/x.md', '秘密の語\n')
  const scan = { isHidden: (full) => path.basename(full) === 'secret.md', unlisted: new Set(['archive']) }
  const index = indexOf(root, { scan })
  assert.deepEqual(paths(await index.search('秘密')), ['a.md'])
})

test('変わったノートだけ読み直し、消したノートは外す', async () => {
  const root = makeRoot()
  put(root, 'a.md', '前の語\n')
  put(root, 'b.md', 'ほか\n')
  const index = indexOf(root)
  assert.deepEqual(paths(await index.search('前の語')), ['a.md'])
  assert.equal(index.reads(), 2)
  await index.search('ほか')
  assert.equal(index.reads(), 2)
  put(root, 'a.md', '新しい語にした\n')
  assert.deepEqual(paths(await index.search('前の語')), [])
  assert.deepEqual(paths(await index.search('新しい語')), ['a.md'])
  assert.equal(index.reads(), 3)
  fs.rmSync(path.join(root, 'b.md'))
  assert.deepEqual(paths(await index.search('ほか')), [])
})

test('探す間も順番を譲る（ノートの数で区切ったとき）', async () => {
  const root = makeRoot()
  for (let i = 0; i < 6; i++) put(root, `n${i}.md`, 'ない語\n')
  let pauses = 0
  const index = indexOf(root, { batch: 2, statBatch: 1000, pause: async () => { pauses++ } })
  await index.search('見つからない')
  const afterBuild = pauses
  assert.ok(afterBuild > 0)
  await index.search('見つからない')
  assert.ok(pauses > afterBuild, '読み直しのない2回目でも、探す間に譲る')
})

test('別名：文字列1つ、[a, b]、リストの3つの書き方を読む。項目の名前の大文字小文字は区別しない', () => {
  assert.deepEqual(aliasesIn('---\naliases: アルファ\n---\n本文\n'), ['アルファ'])
  assert.deepEqual(aliasesIn('---\naliases: [α, "Alpha Project"]\n---\n'), ['α', 'Alpha Project'])
  assert.deepEqual(aliasesIn('---\ntitle: x\nAliases:\n  - 一つ目\n  - 二つ目\n---\n'), ['一つ目', '二つ目'])
  assert.deepEqual(aliasesIn('---\r\naliases: CRLF\r\n---\r\n'), ['CRLF'])
  assert.deepEqual(aliasesIn('本文\n---\naliases: 本文の中\n---\n'), [])
  assert.deepEqual(aliasesIn('---\naliases:\n---\n'), [])
  assert.deepEqual(aliasesIn('---\naliases: 閉じていない\n'), [])
  assert.deepEqual(aliasesIn('---\naliases: 後ろに空白 \n---  \n本文\n'), ['後ろに空白'])
  assert.deepEqual(aliasesIn('---\naliases: 長い線\n----\n'), [], '---- は閉じの行ではない')
  assert.deepEqual(aliasesIn('---'), [])
  assert.deepEqual(aliasesIn('---\naliases: ["Alpha, Inc", \'B, C\', D, "引用\\"符"]\n---\n'), ['Alpha, Inc', 'B, C', 'D', '引用"符'], '引用符の中のカンマで分けない')
  assert.deepEqual(aliasesIn("---\naliases: ['It''s']\n---\n"), ["It's"])
  assert.deepEqual(aliasesIn('\uFEFF---\naliases: BOM付き\n---\n'), ['BOM付き'], '先頭の BOM を外す')
  assert.deepEqual(aliasesIn('---\ntags: [a]\n---\naliases: 外\n'), [])
})

test('読み直しの途中の答えには、一覧から外れたノート（ほかのアプリで消した）の別名を入れない', async () => {
  const root = makeRoot()
  for (let i = 0; i < 4; i++) put(root, `n${i}.md`, `---\naliases: 別名${i}\n---\n`)
  let gate = null
  const index = createTagIndex(root, { notes: () => scanVault(root), waitMs: 0, freshMs: 0, sliceMs: null, batch: 1, pause: async () => { if (gate) await gate.promise } })
  while (index.busy() || (await index.tags()).loading) await new Promise((resolve) => setTimeout(resolve, 2))
  assert.equal((await index.tags()).aliases.length, 4)
  fs.rmSync(path.join(root, 'n3.md'))
  put(root, 'n0.md', '---\naliases: 書き換えた\n---\n')
  let release
  gate = { promise: new Promise((resolve) => { release = resolve }) }
  const partial = await index.tags()
  assert.equal(partial.loading, true)
  assert.deepEqual(partial.aliases.map((entry) => entry.aliases[0]), ['書き換えた', '別名1', '別名2'])
  gate = null
  release()
})

test('GET /api/tags の一覧に、別名を書いたノートと別名を付ける（隠しと unlisted は入れない）', async () => {
  const root = makeRoot()
  put(root, 'b.md', '---\naliases: [ベータ]\n---\n#t\n')
  put(root, 'a.md', '---\naliases: アルファ\ntags: [x]\n---\n')
  put(root, 'c.md', '別名なし\n')
  put(root, 'Archive/z.md', '---\naliases: しまった\n---\n')
  const scan = { unlisted: new Set(['archive']) }
  const index = createTagIndex(root, { notes: () => scanVault(root, scan), waitMs: Infinity, freshMs: 0, sliceMs: null })
  const got = await index.tags()
  assert.deepEqual(got.aliases, [
    { path: 'a.md', aliases: ['アルファ'] },
    { path: 'b.md', aliases: ['ベータ'] },
  ])
  assert.deepEqual(got.tags.map((t) => t.name).sort(), ['t', 'x'])
})

test('GET /api/search：q を含むノート。q が空・空白だけ・長すぎ・改行入りなら 400', async () => {
  const root = makeRoot()
  put(root, 'a.md', '探す語がある\n')
  put(root, 'b.md', 'ない\n')
  const stateDir = makeTempDir('search-state-')
  const app = createApp({ root, backupDir: stateDir, stateDir, vaultDir: path.join(stateDir, 'vault'), noToken: true })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname) => {
    const res = await fetch(base + pathname, { headers: { 'x-note-editor': '1' } })
    return { status: res.status, json: await res.json().catch(() => null) }
  }
  try {
    const got = await call(`/api/search?q=${encodeURIComponent('探す語')}`)
    assert.equal(got.status, 200)
    assert.deepEqual(got.json, { notes: [{ path: 'a.md', line: '探す語がある', at: 0, length: 3, cutStart: false, cutEnd: false }], more: false, truncated: false })
    assert.equal((await call('/api/search')).status, 400)
    assert.equal((await call('/api/search?q=%20')).status, 400)
    assert.equal((await call(`/api/search?q=${'a'.repeat(201)}`)).status, 400)
    assert.equal((await call(`/api/search?q=${'a'.repeat(200)}`)).status, 200)
    assert.equal((await call('/api/search?q=a%0Ab')).status, 400)
  } finally {
    await new Promise((resolve) => {
      server.closeAllConnections()
      server.close(resolve)
    })
  }
})
