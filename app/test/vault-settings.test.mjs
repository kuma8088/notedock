import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { checkVaultSettings, readVaultSettings } from '../server/vault-settings.mjs'
import { makeTempDir } from './tmp.mjs'

const NOW = '2026-11-08T07:30'
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47])

async function setup({ settings, files = {} } = {}) {
  const root = fs.realpathSync(makeTempDir('vs-root-'))
  const aux = makeTempDir('vs-aux-')
  const vaultDir = path.join(aux, 'vault')
  fs.mkdirSync(vaultDir, { recursive: true })
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), content)
  }
  const write = (value) => fs.writeFileSync(path.join(vaultDir, 'settings.json'), typeof value === 'string' ? value : JSON.stringify(value))
  if (settings !== undefined) write(settings)
  const app = createApp({ root, port: 0, backupDir: aux, stateDir: aux, vaultDir, noToken: true })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  const api = async (url, init = {}) => {
    const res = await fetch(base + url, { ...init, headers: { 'x-note-editor': '1' } })
    return { status: res.status, json: await res.json() }
  }
  const close = () => new Promise((r) => { server.closeAllConnections(); server.close(r) })
  return { root, vaultDir, stateDir: aux, write, api, close }
}

test('設定ファイルがなければ、すべて既定でエラーなし', () => {
  const dir = makeTempDir('vs-none-')
  const s = readVaultSettings(dir, dir)
  assert.deepEqual(s, { attachmentDir: null, periodic: null, unlisted: new Set(), taskSoonDays: 3, tagColors: new Map(), errors: [] })
})

test('すべての項目を読む。知らない項目は無視する', () => {
  const dir = makeTempDir('vs-full-')
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({
    attachmentDir: 'img', periodic: { root: 'Days/', templates: { daily: 'templates/daily.md' } }, unlisted: ['archives'], other: 1,
  }))
  const s = readVaultSettings(dir, dir)
  assert.equal(s.attachmentDir, 'img')
  assert.deepEqual(s.periodic, { root: 'Days', templates: { daily: 'templates/daily.md' }, dailyLayout: null })
  assert.deepEqual([...s.unlisted], ['archives'])
  assert.deepEqual(s.errors, [])
})

test('使えない項目は null になり、errors に1件ずつ入る', () => {
  const dir = makeTempDir('vs-bad-')
  const put = (v) => fs.writeFileSync(path.join(dir, 'settings.json'), typeof v === 'string' ? v : JSON.stringify(v))
  put({ attachmentDir: '../x' })
  let s = readVaultSettings(dir, dir)
  assert.equal(s.attachmentDir, null)
  assert.equal(s.errors.length, 1)
  put({ periodic: { root: '../x' } })
  s = readVaultSettings(dir, dir)
  assert.equal(s.periodic, null)
  assert.equal(s.errors.length, 1)
  put('{oops')
  s = readVaultSettings(dir, dir)
  assert.equal(s.attachmentDir, null)
  assert.equal(s.errors.length, 1)
})

test('設定がないVaultでは、今日のノートは使えず、画像はattachmentsに入る', async () => {
  const t = await setup({ files: { 'a.md': 'x' } })
  try {
    assert.deepEqual((await t.api('/api/periodic?month=2026-11')).json, { disabled: true })
    const open = await t.api('/api/periodic/open', { method: 'POST', body: JSON.stringify({ period: 'daily', date: '2026-11-08', now: NOW }) })
    assert.equal(open.status, 409)
    assert.deepEqual(open.json, { error: 'no-periodic-root' })
    assert.equal(fs.existsSync(path.join(t.root, 'attachments')), false)
    const up = await t.api('/api/attachment?name=a.png', { method: 'POST', body: PNG })
    assert.equal(up.status, 201)
    assert.match(up.json.path, /^attachments\/a-\d{14}\.png$/)
    assert.deepEqual(fs.readFileSync(path.join(t.root, up.json.path)), PNG)
    assert.deepEqual((await t.api('/api/health')).json.settingsErrors, [])
  } finally { await t.close() }
})

test('設定があれば、画像・今日のノート・一覧に出さないフォルダーに効く', async () => {
  const t = await setup({
    settings: { attachmentDir: 'img', periodic: { root: 'Days' }, unlisted: ['archives'] },
    files: { 'a.md': 'x', 'Archives/old.md': 'o' },
  })
  try {
    const up = await t.api('/api/attachment?name=a.png', { method: 'POST', body: PNG })
    assert.match(up.json.path, /^img\/a-\d{14}\.png$/)
    assert.equal(fs.existsSync(path.join(t.root, 'attachments')), false)
    const open = await t.api('/api/periodic/open', { method: 'POST', body: JSON.stringify({ period: 'daily', date: '2026-11-08', now: NOW }) })
    assert.equal(open.status, 201)
    assert.equal(open.json.path, 'Days/2026/Daily/11/2026-11-08.md')
    const notes = (await t.api('/api/notes')).json
    assert.equal(notes.notes.some((n) => (n.path ?? n).toString().startsWith('Archives/')), false)
    assert.equal(notes.notes.length >= 2, true)
  } finally { await t.close() }
})

test('attachmentDirが使えなければ attachments に入り、health に出る', async () => {
  const t = await setup({ settings: { attachmentDir: '../x' } })
  try {
    const health = (await t.api('/api/health')).json
    assert.equal(health.settingsErrors.length, 1)
    const up = await t.api('/api/attachment?name=a.png', { method: 'POST', body: PNG })
    assert.match(up.json.path, /^attachments\//)
  } finally { await t.close() }
})

test('設定を書き換えると、再起動なしで次の問い合わせから効く', async () => {
  const t = await setup({ files: { 'a.md': 'x', 'Archives/old.md': 'o' } })
  try {
    const listed = async () => JSON.stringify((await t.api('/api/notes')).json.notes).includes('Archives/old.md')
    assert.equal(await listed(), true)
    t.write({ unlisted: ['archives'] })
    assert.equal(await listed(), false)
    t.write({ periodic: { root: 'Days' }, attachmentDir: 'pics' })
    assert.equal(await listed(), true)
    assert.equal((await t.api('/api/periodic?month=2026-11')).json.periodicRoot, 'Days')
    const up = await t.api('/api/attachment?name=a.png', { method: 'POST', body: PNG })
    assert.match(up.json.path, /^pics\//)
    fs.rmSync(path.join(t.vaultDir, 'settings.json'))
    assert.deepEqual((await t.api('/api/periodic?month=2026-11')).json, { disabled: true })
  } finally { await t.close() }
})

test('使えないunlistedの項目と、使えないひな形は、1件ずつエラーになる', () => {
  const dir = makeTempDir('vs-items-')
  const put = (v) => fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(v))
  put({ unlisted: ['ok', '.', '..', '.git2', 5, 'a/b'] })
  let s = readVaultSettings(dir, dir)
  assert.deepEqual([...s.unlisted], ['ok'])
  assert.equal(s.errors.length, 5)
  put({ periodic: { root: 'Days', templates: { daily: '../x.md', weekly: 'ok.md', monthly: '.hidden/t.md' } } })
  s = readVaultSettings(dir, dir)
  assert.deepEqual(s.periodic.templates, { daily: '../x.md', weekly: 'ok.md', monthly: '.hidden/t.md' })
  assert.equal(s.errors.length, 2)
})

test('ドットで始まるattachmentDirは使えない', () => {
  const dir = makeTempDir('vs-dot-')
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ attachmentDir: '.img' }))
  const s = readVaultSettings(dir, dir)
  assert.equal(s.attachmentDir, null)
  assert.equal(s.errors.length, 1)
})

test('ひな形の場所がVaultの外を指すと、ノートを作らない', async () => {
  const t = await setup({ settings: { periodic: { root: 'Days', templates: { daily: '../secret.md' } } } })
  try {
    assert.equal((await t.api('/api/health')).json.settingsErrors.length, 1)
    const open = await t.api('/api/periodic/open', { method: 'POST', body: JSON.stringify({ period: 'daily', date: '2026-11-08', now: NOW }) })
    assert.equal(open.status, 409)
    assert.equal(open.json.error, 'bad-settings')
    assert.equal(fs.existsSync(path.join(t.root, 'Days/2026/Daily/11/2026-11-08.md')), false)
    // ほかの種類のノートは作れる。
    const weekly = await t.api('/api/periodic/open', { method: 'POST', body: JSON.stringify({ period: 'weekly', date: '2026-11-08', now: NOW }) })
    assert.equal(weekly.status, 201)
  } finally { await t.close() }
})

test('checkVaultSettings はファイルを読まずに同じ確認をする', () => {
  const dir = makeTempDir('vs-check-')
  const ok = checkVaultSettings({ attachmentDir: 'img', unlisted: ['archives'], periodic: { root: 'Days' } }, dir)
  assert.equal(ok.attachmentDir, 'img')
  assert.deepEqual(ok.periodic, { root: 'Days', templates: {}, dailyLayout: null })
  // デイリーノートの置き方（0.1.14）。値がない・知らない値は null（サーバーが置き場の中を見て決める）。知らない値はエラー1件。
  assert.equal(checkVaultSettings({ periodic: { root: 'Days', dailyLayout: 'flat' } }, dir).periodic.dailyLayout, 'flat')
  assert.equal(checkVaultSettings({ periodic: { root: 'Days', dailyLayout: 'nested' } }, dir).periodic.dailyLayout, 'nested')
  const odd = checkVaultSettings({ periodic: { root: 'Days', dailyLayout: 'monthly' } }, dir)
  assert.equal(odd.periodic.dailyLayout, null)
  assert.deepEqual(odd.errors, ['periodic.dailyLayoutはnestedかflatにしてください：monthly'])
  assert.deepEqual([...ok.unlisted], ['archives'])
  assert.deepEqual(ok.errors, [])
  assert.equal(checkVaultSettings({ attachmentDir: '../x' }, dir).errors.length, 1)
  assert.equal(checkVaultSettings([], dir).errors.length, 1)
  assert.equal(checkVaultSettings(null, dir).errors.length, 1)
})

// ---- サイドバーのタスクの「直近」の日数（tasks.soonDays。段階1-F） ----

test('tasks.soonDays：0から31までの整数を読む。ない・使えないときは3で、使えないときはエラー1件', () => {
  const dir = makeTempDir('vs-soon-')
  assert.equal(checkVaultSettings({}, dir).taskSoonDays, 3)
  assert.deepEqual(checkVaultSettings({ tasks: {} }, dir).errors, [])
  assert.equal(checkVaultSettings({ tasks: {} }, dir).taskSoonDays, 3)
  for (const ok of [0, 1, 7, 31]) {
    const s = checkVaultSettings({ tasks: { soonDays: ok } }, dir)
    assert.equal(s.taskSoonDays, ok)
    assert.deepEqual(s.errors, [])
  }
  for (const bad of [-1, 32, 2.5, '5', null, true, [3], { n: 3 }]) {
    const s = checkVaultSettings({ tasks: { soonDays: bad } }, dir)
    assert.equal(s.taskSoonDays, 3, JSON.stringify(bad))
    assert.equal(s.errors.length, 1, JSON.stringify(bad))
  }
  for (const bad of ['x', 3, [], null]) {
    const s = checkVaultSettings({ tasks: bad }, dir)
    assert.equal(s.taskSoonDays, 3, JSON.stringify(bad))
    assert.deepEqual(s.errors, ['tasksがオブジェクトではありません'])
  }
  // ほかの項目と一緒でも、ほかの項目の読み方は変わらない。
  const all = checkVaultSettings({ attachmentDir: 'img', periodic: { root: 'Days' }, unlisted: ['a'], tasks: { soonDays: 5 } }, dir)
  assert.equal(all.attachmentDir, 'img')
  assert.equal(all.periodic.root, 'Days')
  assert.deepEqual([...all.unlisted], ['a'])
  assert.equal(all.taskSoonDays, 5)
  assert.deepEqual(all.errors, [])
})

const putJson = (t, body) => t.api('/api/settings', { method: 'PUT', body: JSON.stringify(body) })
const readSettings = (t) => JSON.parse(fs.readFileSync(path.join(t.vaultDir, 'settings.json'), 'utf8'))
const FULL = { attachmentDir: 'img', periodic: { root: 'Days', templates: { daily: 'templates/daily.md' } }, unlisted: ['archives'], other: 1 }

test('日数を PUT しても、periodic・attachmentDir・unlisted・知らない項目は残る', async () => {
  const t = await setup({ settings: FULL })
  try {
    const res = await putJson(t, { taskSoonDays: 5 })
    assert.equal(res.status, 200)
    assert.deepEqual(readSettings(t), { ...FULL, tasks: { soonDays: 5 } })
    assert.deepEqual(res.json, { settings: { ...FULL, tasks: { soonDays: 5 } }, errors: [], dailyLayoutInUse: 'nested' })
    // tasks の中のほかの項目も残る。
    t.write({ ...FULL, tasks: { soonDays: 2, later: 'x' } })
    assert.equal((await putJson(t, { taskSoonDays: 0 })).status, 200)
    assert.deepEqual(readSettings(t).tasks, { soonDays: 0, later: 'x' })
  } finally { await t.close() }
})

test('Mod の set_vault_settings と同じ PUT（3項目だけ）で書いても、日数は消えない', async () => {
  const t = await setup({ settings: { ...FULL, tasks: { soonDays: 6 } } })
  try {
    for (const body of [{ attachmentDir: 'pics' }, { periodicRoot: 'Logs' }, { unlisted: ['old'] }, { attachmentDir: null }]) {
      assert.equal((await putJson(t, body)).status, 200, JSON.stringify(body))
      assert.deepEqual(readSettings(t).tasks, { soonDays: 6 }, JSON.stringify(body))
    }
    assert.deepEqual(readSettings(t), { periodic: { root: 'Logs', templates: { daily: 'templates/daily.md' } }, unlisted: ['old'], other: 1, tasks: { soonDays: 6 } })
    // 何も指定しない GET（Mod が今の設定を見るとき）にも出る。
    assert.deepEqual((await t.api('/api/settings')).json.settings.tasks, { soonDays: 6 })
  } finally { await t.close() }
})

test('日数の PUT：整数でない・範囲の外は400で、書かない。null で消す', async () => {
  const t = await setup({ settings: { periodic: { root: 'Days' }, tasks: { soonDays: 4 } } })
  try {
    for (const bad of ['5', 2.5, true, [3], { n: 3 }]) {
      const res = await putJson(t, { taskSoonDays: bad })
      assert.equal(res.status, 400, JSON.stringify(bad))
      assert.deepEqual(res.json.errors, ['taskSoonDaysが整数ではありません'])
    }
    for (const bad of [-1, 32, 1000]) {
      const res = await putJson(t, { taskSoonDays: bad })
      assert.equal(res.status, 400, String(bad))
      assert.equal(res.json.errors.length, 1)
    }
    assert.deepEqual(readSettings(t), { periodic: { root: 'Days' }, tasks: { soonDays: 4 } })
    // null で日数だけを消す。tasks がほかに何も持たなければ、tasks ごと消す。
    assert.equal((await putJson(t, { taskSoonDays: null })).status, 200)
    assert.deepEqual(readSettings(t), { periodic: { root: 'Days' } })
    t.write({ tasks: { soonDays: 4, later: 'x' } })
    await putJson(t, { taskSoonDays: null })
    assert.deepEqual(readSettings(t), { tasks: { later: 'x' } })
    // tasks がオブジェクトでなければ、新しく作り直す。
    t.write({ tasks: 'x' })
    assert.equal((await putJson(t, { taskSoonDays: 2 })).status, 200)
    assert.deepEqual(readSettings(t), { tasks: { soonDays: 2 } })
  } finally { await t.close() }
})

test('GET /api/tasks は日数を添える。ない・使えない・settings.json が壊れているときは3', async () => {
  const t = await setup()
  try {
    const soon = async () => (await t.api('/api/tasks')).json.soonDays
    assert.equal(await soon(), 3)
    t.write({ tasks: { soonDays: 9 } })
    assert.equal(await soon(), 9)
    t.write({ tasks: { soonDays: 99 } })
    assert.equal(await soon(), 3)
    t.write('{oops')
    assert.equal(await soon(), 3)
    t.write({ tasks: { soonDays: 0 } })
    assert.equal(await soon(), 0)
    assert.ok(Array.isArray((await t.api('/api/tasks')).json.tasks))
  } finally { await t.close() }
})

// ---- タグの色（tags.colors。0.1.5 M4） ----

test('tags.colors：色の名前だけを読む。オブジェクトでない・知らない色の名前はエラー', () => {
  const dir = makeTempDir('vs-tagcolor-')
  const ok = checkVaultSettings({ tags: { colors: { 仕事: 'red', Reading: 'blue' } }, tasks: { soonDays: 5 } }, dir)
  assert.deepEqual(ok.errors, [])
  assert.deepEqual([...ok.tagColors], [['仕事', 'red'], ['reading', 'blue']])
  assert.equal(ok.taskSoonDays, 5)
  assert.equal(checkVaultSettings({}, dir).tagColors.size, 0)
  assert.deepEqual(checkVaultSettings({ tags: {} }, dir).errors, [])
  assert.deepEqual(checkVaultSettings({ tags: { other: 1 } }, dir).errors, [])
  for (const bad of ['x', 3, [], null]) {
    assert.deepEqual(checkVaultSettings({ tags: bad }, dir).errors, ['tagsがオブジェクトではありません'], JSON.stringify(bad))
  }
  for (const bad of ['red', [], null, ['red']]) {
    assert.deepEqual(checkVaultSettings({ tags: { colors: bad } }, dir).errors, ['tags.colorsがオブジェクトではありません'], JSON.stringify(bad))
  }
  // 知らない色の名前はエラー1件で、その項目だけを捨てる。
  const unknown = checkVaultSettings({ tags: { colors: { 仕事: 'pink', 読書: 'green' } } }, dir)
  assert.equal(unknown.errors.length, 1)
  assert.match(unknown.errors[0], /仕事/)
  assert.deepEqual([...unknown.tagColors], [['読書', 'green']])
  for (const bad of ['Red', '#ff0000', null, 1, true]) {
    assert.equal(checkVaultSettings({ tags: { colors: { a: bad } } }, dir).errors.length, 1, JSON.stringify(bad))
  }
})

test('Mod の set_vault_settings と同じ PUT（3項目だけ）で書いても、タグの色は消えない', async () => {
  const t = await setup({ settings: { ...FULL, tags: { colors: { 仕事: 'red' } } } })
  try {
    for (const body of [{ attachmentDir: 'pics' }, { periodicRoot: 'Logs' }, { unlisted: ['old'] }, { attachmentDir: null, unlisted: null, periodicRoot: null }]) {
      assert.equal((await putJson(t, body)).status, 200, JSON.stringify(body))
      assert.deepEqual(readSettings(t).tags, { colors: { 仕事: 'red' } }, JSON.stringify(body))
    }
    assert.deepEqual((await t.api('/api/settings')).json.settings.tags, { colors: { 仕事: 'red' } })
  } finally { await t.close() }
})

// ---- キーの割り当て（hotkeys。0.1.8 BL-044） ----

test('キーの PUT：1つのコマンドだけを書き、ほかの項目とほかのコマンドのキーは残す。null と既定と同じキーで消す', async () => {
  const start = { tasks: { soonDays: 5 }, tags: { colors: { 仕事: 'red' } }, hotkeys: { bold: 'Mod-i', italic: 'Mod-b' }, other: 1 }
  const t = await setup({ settings: start })
  try {
    const read = () => JSON.parse(fs.readFileSync(path.join(t.vaultDir, 'settings.json'), 'utf8'))
    let res = await putJson(t, { hotkey: { command: 'checklist', key: 'Mod-Shift-J' } })
    assert.equal(res.status, 200)
    let want = { ...start, hotkeys: { bold: 'Mod-i', italic: 'Mod-b', checklist: 'Mod-Shift-j' } }
    assert.deepEqual(res.json, { settings: want, errors: [] })
    assert.deepEqual(read(), want)
    res = await putJson(t, { hotkey: { command: 'bold', key: null } })
    assert.equal(res.status, 200)
    assert.deepEqual(read().hotkeys, { italic: 'Mod-b', checklist: 'Mod-Shift-j' })
    res = await putJson(t, { hotkey: { command: 'italic', key: 'Mod-i' } })
    assert.deepEqual(read().hotkeys, { checklist: 'Mod-Shift-j' }, '既定と同じキーは書かない')
    await putJson(t, { hotkey: { command: 'checklist', key: null } })
    assert.equal('hotkeys' in read(), false, '空になれば hotkeys ごと消す')
    assert.deepEqual(read().tasks, { soonDays: 5 })
    assert.deepEqual(read().tags, { colors: { 仕事: 'red' } })
    // 全部を既定に戻す。
    await putJson(t, { hotkey: { command: 'checklist', key: 'Mod-j' } })
    res = await putJson(t, { hotkeys: null })
    assert.equal(res.status, 200)
    assert.equal('hotkeys' in read(), false)
    assert.equal(read().other, 1)
  } finally { await t.close() }
})

test('キーの PUT：知らないコマンド・読めないキー・形の違う頼みは400で書かない', async () => {
  const start = { hotkeys: { bold: 'Mod-i' } }
  const t = await setup({ settings: start })
  try {
    for (const bad of [
      { hotkey: { command: 'nope', key: 'Mod-j' } },
      { hotkey: { command: 'checklist', key: 'j' } },
      { hotkey: { command: 'checklist', key: 'Cmd-j' } },
      { hotkey: { command: 'checklist' } },
      { hotkey: { command: '', key: null } },
      { hotkey: { key: 'Mod-j' } },
      { hotkey: 'checklist' },
      { hotkey: null },
      { hotkeys: {} },
      { hotkeys: { bold: 'Mod-j' } },
    ]) {
      const res = await putJson(t, bad)
      assert.equal(res.status, 400, JSON.stringify(bad))
      assert.equal(res.json.errors.length, 1, JSON.stringify(bad))
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(t.vaultDir, 'settings.json'), 'utf8')), start, JSON.stringify(bad))
    }
  } finally { await t.close() }
})

test('手で書いた hotkeys に誤りがあると、ほかの PUT は400で理由を返す。消す頼み（1つずつ・全部）で直せる', async () => {
  const t = await setup({ settings: { hotkeys: { nope: 'Mod-j', checklist: 'l' } } })
  try {
    const read = () => JSON.parse(fs.readFileSync(path.join(t.vaultDir, 'settings.json'), 'utf8'))
    let res = await putJson(t, { tagColor: { name: 'a', color: 'red' } })
    assert.equal(res.status, 400)
    assert.equal(res.json.errors.length, 2)
    assert.equal((await t.api('/api/health')).json.settingsErrors.length, 2)
    // 知らないコマンドの名前でも、消す頼みは受け付ける。
    res = await putJson(t, { hotkey: { command: 'nope', key: null } })
    assert.equal(res.status, 400, 'checklist の誤りが残る')
    res = await putJson(t, { hotkey: { command: 'checklist', key: null }, tagColor: { name: 'a', color: 'red' } })
    assert.equal(res.status, 400, 'nope の誤りが残る（1つずつでは書かない）')
    assert.deepEqual(read(), { hotkeys: { nope: 'Mod-j', checklist: 'l' } })
    res = await putJson(t, { hotkeys: null, tagColor: { name: 'a', color: 'red' } })
    assert.equal(res.status, 200)
    assert.deepEqual(read(), { tags: { colors: { a: 'red' } } })
    // hotkeys がオブジェクトでないときは、1つずつの変更では書き換えずに理由を返し、全部を戻す頼みで直る。
    t.write({ hotkeys: 'x' })
    res = await putJson(t, { hotkey: { command: 'checklist', key: 'Mod-j' } })
    assert.equal(res.status, 400)
    assert.deepEqual(read(), { hotkeys: 'x' })
    assert.equal((await putJson(t, { hotkeys: null })).status, 200)
    assert.deepEqual(read(), {})
    // command の名前は100文字まで（消す頼みでも）。
    assert.equal((await putJson(t, { hotkey: { command: 'n'.repeat(101), key: null } })).status, 400)
    assert.equal((await putJson(t, { hotkey: { command: 'n'.repeat(100), key: null } })).status, 200)
    // 誤りが知らないコマンドの名前だけなら、その名前を消す頼みで直る。
    t.write({ hotkeys: { nope: 'Mod-j', bold: 'Mod-Shift-b' } })
    res = await putJson(t, { hotkey: { command: 'nope', key: null } })
    assert.equal(res.status, 200)
    assert.deepEqual(read(), { hotkeys: { bold: 'Mod-Shift-b' } })
  } finally { await t.close() }
})

test('GET /api/settings：hotkeys をそのまま返し、誤りは errors に入れる。読めない settings.json には broken を付ける', async () => {
  const t = await setup({ settings: { hotkeys: { checklist: 'Mod-Shift-j', bold: 'Mod-i' } } })
  try {
    let res = await t.api('/api/settings')
    assert.deepEqual(res.json, { settings: { hotkeys: { checklist: 'Mod-Shift-j', bold: 'Mod-i' } }, errors: [] })
    t.write({ hotkeys: { checklist: 'l' } })
    res = await t.api('/api/settings')
    assert.equal(res.json.errors.length, 1)
    assert.equal(res.json.broken, undefined)
    t.write('{oops')
    res = await t.api('/api/settings')
    assert.deepEqual(res.json, { settings: {}, errors: ['settings.jsonのJSONが壊れています'], broken: true })
  } finally { await t.close() }
})

// ---- 表示の言語（0.1.8。NoteDock 全体で1つ。データフォルダーの language.json。本人の決定 A-004 log-026） ----

const putLanguage = (t, body) => t.api('/api/language', { method: 'PUT', body: typeof body === 'string' ? body : JSON.stringify(body) })

test('表示の言語：Vault の settings.json の language は見ない。どんな値でもエラーにしない', () => {
  const dir = makeTempDir('vs-lang-')
  for (const language of [undefined, 'auto', 'en', 'ja', 'fr', '', null, 1, ['ja']]) assert.deepEqual(checkVaultSettings({ language }, dir).errors, [], JSON.stringify(language))
})

test('表示の言語：GET・PUT /api/language はデータフォルダーの language.json を読み書きし、settings.json は読まず変えない', async () => {
  const start = { tasks: { soonDays: 5 }, language: 'ja' }
  const t = await setup({ settings: start })
  try {
    const file = path.join(t.stateDir, 'language.json')
    let res = await t.api('/api/language')
    assert.equal(res.status, 200)
    assert.deepEqual(res.json, { language: 'auto' }, 'settings.json の language は読まない')
    res = await putLanguage(t, { language: 'en' })
    assert.deepEqual([res.status, res.json], [200, { language: 'en' }])
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { language: 'en' })
    assert.deepEqual((await t.api('/api/language')).json, { language: 'en' })
    assert.deepEqual(readSettings(t), start, 'settings.json は変えない')
    for (const bad of [{ language: 'fr' }, { language: 'EN' }, { language: null }, {}, [1], 'null', '{oops']) {
      res = await putLanguage(t, bad)
      assert.equal(res.status, 400, JSON.stringify(bad))
      assert.ok(Array.isArray(res.json.errors) && res.json.errors.length === 1, JSON.stringify(bad))
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { language: 'en' }, '断ったら書かない')
    res = await putLanguage(t, { language: 'auto' })
    assert.deepEqual([res.status, res.json], [200, { language: 'auto' }])
    assert.deepEqual((await t.api('/api/language')).json, { language: 'auto' })
    // 壊れた・知らない値の language.json は auto として読む。
    fs.writeFileSync(file, '{壊れた')
    assert.deepEqual((await t.api('/api/language')).json, { language: 'auto' })
    fs.writeFileSync(file, JSON.stringify({ language: 'fr' }))
    assert.deepEqual((await t.api('/api/language')).json, { language: 'auto' })
    // PUT /api/settings に language を送っても、settings.json にも language.json にも書かない。
    fs.writeFileSync(file, JSON.stringify({ language: 'ja' }))
    res = await putJson(t, { language: 'en' })
    assert.equal(res.status, 200)
    assert.deepEqual(readSettings(t), start)
    assert.deepEqual((await t.api('/api/language')).json, { language: 'ja' })
  } finally { await t.close() }
})

test('表示の言語：同じデータフォルダーを使う別の Vault のサーバーでも、同じ値を読む', async () => {
  const stateDir = makeTempDir('vs-lang-state-')
  const apps = []
  try {
    for (const name of ['a', 'b']) {
      const root = fs.realpathSync(makeTempDir(`vs-lang-${name}-`))
      const vaultDir = path.join(stateDir, 'vaults', name)
      const app = createApp({ root, port: 0, backupDir: path.join(stateDir, 'backups'), stateDir, vaultDir, noToken: true })
      const server = await app.listen(0)
      apps.push(server)
    }
    const call = (server, init = {}) => fetch(`http://127.0.0.1:${server.address().port}/api/language`, { ...init, headers: { 'x-note-editor': '1' } }).then((r) => r.json())
    assert.deepEqual(await call(apps[0], { method: 'PUT', body: JSON.stringify({ language: 'ja' }) }), { language: 'ja' })
    assert.deepEqual(await call(apps[1]), { language: 'ja' })
    assert.deepEqual(await call(apps[1], { method: 'PUT', body: JSON.stringify({ language: 'en' }) }), { language: 'en' })
    assert.deepEqual(await call(apps[0]), { language: 'en' })
  } finally {
    for (const server of apps) await new Promise((r) => { server.closeAllConnections(); server.close(r) })
  }
})
