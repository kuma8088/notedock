// 「Polaris Planner と連動」の書き込み：仕事の完了（POST /api/polaris/done）と、今日のノートを保存したあとの行の比べ（PUT /api/note）。
// どれも実際の API の道で流し、本物の Polaris Planner の sync と比べる、または間に挟む。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { createApp } from '../server/app.mjs'
import { hashText } from '../server/notes.mjs'
import { t } from '../src/i18n/index.mjs'
import { createPolarisCheck, withDone } from '../src/polaris/check.mjs'
import { propsOf } from '../src/polaris/read.mjs'
import { openPolaris } from './polaris-obsidian.mjs'
import { LAYOUT, TODAY, polarisNotePath, readTree, writePolarisVault } from './polaris-vault.mjs'
import { AT_ONCE } from './settle-timing.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

const DAY = polarisNotePath('daily')
const WRITE = '03_タスク/動画の構成を書く.md'
const SOLVE = '03_タスク/問題集を8問解く.md'
const DRAFT = '03_タスク/記事の下書きを書く.md'
const THANKS = '文字：知人にお礼の連絡をする'
const OTHER = { sheetFolder: 'plan/期', dailyFolder: '日誌', taskFolder: 'todo', projectFolder: 'work', templateFolder: 'tpl', heading: 'Today', daily: 'YYYY/M月/YYYY-MM-DD', weekly: 'GGGG-[W]WW', monthly: 'YYYY/YYYY-MM', quarterly: '[Q]/YYYY-[Q]Q', yearly: 'YYYY' }
const RUN = fileURLToPath(new URL('./polaris-sync-run.mjs', import.meta.url))

// ディスクへの確定を待たない（速さのため）。書いている間（置き換える前の、最後の照らし合わせの直前）に、duringWrite を挟む。
let duringWrite = null
mock.method(fs, 'fsyncSync', () => { duringWrite?.() })
// ノートを置き換えた直後に挟む。
let afterReplace = null
const { renameSync } = fs
mock.method(fs, 'renameSync', (from, to) => {
  renameSync(from, to)
  afterReplace?.(to)
})
// 書いている間のほかのアプリ。1回の置き換えで fsync は2回（ファイルとフォルダー）来るので、count 回だけ動かす。
const once = (fn, count = 1) => () => { if (count > 0) { count -= 1; fn() } }

async function serve({ on = true, ...options } = {}) {
  const root = fs.realpathSync(makeTempDir('polaris-write-'))
  writePolarisVault(root, options)
  const stateDir = makeTempDir('polaris-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true, settleTiming: AT_ONCE })
  if (on) fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: true } }))
  const server = closeOnExit(await app.listen(0))
  const request = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
  const write = (rel, text) => fs.writeFileSync(path.join(root, rel), text)
  const store = {}
  return {
    root, read, write, store,
    edit: (rel, change) => write(rel, change(read(rel))),
    view: async (date = TODAY) => (await request('GET', `/api/polaris?date=${date}`)).body,
    press: (id, done, date = TODAY) => request('POST', '/api/polaris/done', { id, done, date }),
    post: (body) => request('POST', '/api/polaris/done', body),
    settings: (body) => request('PUT', '/api/settings', body),
    // 画面からの保存。前の文は、今のファイルから取る。
    async save(rel, change, extra = { today: TODAY }) {
      const url = `/api/note?path=${encodeURIComponent(rel)}`
      const note = (await request('GET', url)).body
      const text = change(note.text)
      return { ...(await request('PUT', url, { text, baseHash: note.hash, ...extra })), text }
    },
    // 本物の Polaris Planner が動く。書いたファイルの一覧を返す。覚え（store）は続けて使う。
    async sync(today = TODAY) {
      const plugin = openPolaris(root, today, store)
      await plugin.sync(plugin.dailyPath())
      return plugin.writes
    },
    // 同じことを別のプロセスで、終わるまで待つ（サーバーが書いている途中に挟むため）。
    syncNow() {
      const memory = path.join(stateDir, 'memory.json')
      fs.writeFileSync(memory, JSON.stringify(store))
      const { status, stdout, stderr } = spawnSync(process.execPath, [RUN, root, TODAY, memory], { encoding: 'utf8' })
      assert.equal(status, 0, stderr)
      Object.assign(store, JSON.parse(fs.readFileSync(memory, 'utf8')))
      return JSON.parse(stdout)
    },
    state: (rel) => propsOf(read(rel)).状態,
    // その名前のある行のチェック。選択、予定の順に「x」と「_」で。
    marks: (name, rel = DAY) => read(rel).split('\n').filter((line) => line.includes(name)).map((line) => line.match(/^\s*- \[(.)\]/)[1].replace(' ', '_')).join(''),
  }
}
const same = ({ status, body }) => assert.deepEqual([status, Object.keys(body)], [200, ['done']], JSON.stringify(body))
const refused = ({ status, body }, key) => assert.deepEqual([status, body.error, body.key], [409, 'polaris', key])
const tickLine = (name, done, nth = 0) => (text) => {
  let seen = -1
  return text.split('\n').map((line) => (line.includes(name) && (seen += 1) === nth ? line.replace(/\[.\]/, `[${done ? 'x' : ' '}]`) : line)).join('\n')
}
const changedLines = (before, after) => {
  const [a, b] = [before.split('\n'), after.split('\n')]
  return { gone: a.filter((line) => !b.includes(line)), added: b.filter((line) => !a.includes(line)) }
}

// ---- 完了と、元に戻す ----

test('完了：タスクのノートは変わった項目の行だけ、今日のノートは選択と予定の行だけが変わる。中身は本物の完了と同じで、本物はそのあと何も書かない', async () => {
  for (const layout of [{}, OTHER]) {
    const at = { ...LAYOUT, ...layout }
    const daily = polarisNotePath('daily', TODAY, layout)
    const rel = `${at.taskFolder}/問題集を8問解く.md`
    const own = '---\n# 自分のメモ\n状態: 進行中\n優先度:   "高"\n予定日: 2027-01-15\n案件:\n    - "[[資格の勉強]]"\ntimeEstimate: 30\n目安の量: 8\nurl: "https://example.com/#a"\ntags: [task, 例]\n---\n本文は\n\n  そのまま  \n'
    const app = await serve({ layout, files: { [rel]: own } })
    const real = await serve({ layout, files: { [rel]: own } })
    await app.sync()
    const day = app.read(daily)
    const others = readTree(app.root)
    same(await app.press(rel, true))
    assert.deepEqual(changedLines(own, app.read(rel)), { gone: ['状態: 進行中'], added: ['状態: 完了', '前の状態: 進行中', '完了日: 2027-01-15', '自動で入れた量: 8', '進んだ量: 8'] })
    assert.equal(app.marks('問題集を8問解く', daily), 'xx')
    assert.equal(changedLines(day, app.read(daily)).added.length, 2)
    assert.deepEqual(await app.sync(), [])

    const plugin = openPolaris(real.root, TODAY)
    const file = plugin.app.vault.getFileByPath(rel)
    await plugin.write({ file }, (fm) => plugin.constructor.core.complete(fm, TODAY))
    assert.deepEqual(propsOf(app.read(rel)), propsOf(real.read(rel)))

    // 元に戻すと、2つのノートとも元の中身に戻る。ほかのファイルは一度も変わらない。
    same(await app.press(rel, false))
    assert.deepEqual(readTree(app.root), others)
    assert.deepEqual(await app.sync(), [])
  }
})

test('手で直した量は残る。自動で入れた量だけが、元に戻すと消える', async () => {
  const app = await serve()
  app.edit(SOLVE, (text) => text.replace('目安の量: 8', '目安の量: 8\n進んだ量: 5'))
  const before = app.read(SOLVE)
  same(await app.press(SOLVE, true))
  assert.equal(propsOf(app.read(SOLVE)).進んだ量, 5)
  same(await app.press(SOLVE, false))
  assert.equal(app.read(SOLVE), before)
  // 完了のあとで量を直した。
  same(await app.press(SOLVE, true))
  app.edit(SOLVE, (text) => text.replace('進んだ量: 5', '進んだ量: 6'))
  same(await app.press(SOLVE, false))
  assert.equal(propsOf(app.read(SOLVE)).進んだ量, 6)
})

test('改行の形（CRLF）は変わらない。名前の濁点の持ち方が違うノートも書ける', async () => {
  const app = await serve()
  for (const rel of [WRITE, DAY]) app.edit(rel, (text) => text.replace(/\n/g, '\r\n'))
  same(await app.press(WRITE, true))
  assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['完了', 'xx'])
  for (const rel of [WRITE, DAY]) assert.equal(app.read(rel).replace(/\r\n/g, '').includes('\n'), false, rel)
  assert.deepEqual(await app.sync(), [])

  const name = 'ガイドをデザインする'
  const nfd = await serve({ files: { [`03_タスク/${name.normalize('NFD')}.md`]: `---\n状態: これから\n予定日: ${TODAY}\n---\n` } })
  nfd.edit(DAY, (text) => text.replace('- [ ] 知人に', `- [ ] [[${name}]]\n- [ ] 知人に`))
  const task = (await nfd.view()).tasks.find((item) => item.title === name)
  same(await nfd.press(task.id, true))
  assert.deepEqual([nfd.state(task.path), nfd.marks(name)], ['完了', 'x'])
})

test('文字だけの仕事は、今日のノートの行だけが変わる。今日のノートに行のない仕事は、タスクだけが変わる', async () => {
  const app = await serve()
  app.edit(DAY, (text) => text.replace('- [ ] 21:00', '- [ ] 19:00 - 19:10 知人にお礼の連絡をする\n- [ ] 21:00'))
  const before = readTree(app.root)
  same(await app.press(THANKS, true))
  assert.equal(app.marks('知人に'), 'xx')
  assert.deepEqual({ ...readTree(app.root), [DAY]: before[DAY] }, before)
  assert.deepEqual(await app.sync(), [])
  same(await app.press(THANKS, false))
  assert.deepEqual(readTree(app.root), before)

  same(await app.press(DRAFT, true))
  assert.equal(app.state(DRAFT), '完了')
  assert.equal(app.read(DAY), before[DAY])
  // 今日のノートがまだない日でも、作らずにタスクだけ完了にする。
  fs.rmSync(path.join(app.root, DAY))
  same(await app.press(WRITE, true))
  assert.deepEqual([app.state(WRITE), fs.existsSync(path.join(app.root, DAY))], ['完了', false])
})

test('二度押し、続けて別の仕事、保存と同時に押したとき、どれも失われない', async () => {
  const app = await serve()
  await app.sync()
  for (const answer of await Promise.all([app.press(WRITE, true), app.press(WRITE, true), app.press(SOLVE, true), app.press(THANKS, true)])) same(answer)
  assert.deepEqual([app.state(WRITE), app.state(SOLVE), app.marks('動画の構成'), app.marks('問題集'), app.marks('知人に')], ['完了', '完了', 'xx', 'xx', 'x'])
  const settled = readTree(app.root)
  same(await app.press(WRITE, true))
  assert.deepEqual(readTree(app.root), settled)
  assert.deepEqual(await app.sync(), [])
  // 今日のノートの保存と同時に押した。保存が負けたら、画面が今の合わせ方で合わせてやり直す（409 と今の文が返る）。
  const [pressed, saved] = await Promise.all([app.press(SOLVE, false), app.save(DAY, (text) => `${text}続き\n`)])
  same(pressed)
  if (saved.status === 409) assert.equal(saved.body.current, app.read(DAY))
  else assert.ok(app.read(DAY).endsWith('続き\n'))
  assert.deepEqual([app.state(SOLVE), app.marks('問題集')], ['これから', '__'])
})

test('断るとき：何も書かず、理由を返す', async () => {
  const cases = [
    ['オフ', { on: false }, WRITE, 'polaris.done.off'],
    ['外した', { polaris: false }, WRITE, 'polaris.notice.gone'],
    ['知らない版', { settings: { 'plugins/polaris-planner/main.js': 'x' } }, WRITE, 'polaris.readonly.version'],
    ['見るだけ', { settings: { 'plugins/tasknotes/data.json': { fieldMapping: {} } } }, WRITE, 'polaris.readonly.tasknotes'],
    ['Vault の外', {}, '../外.md', 'polaris.done.gone'],
    ['道の途中に ..', {}, '03_タスク/../03_タスク/動画の構成を書く.md', 'polaris.done.gone'],
    ['仕事ではないノート', {}, 'AGENTS.md', 'polaris.done.gone'],
    ['NoteDock のタスク', {}, 'Tasks/請求書を送る.md', 'polaris.done.gone'],
    ['繰り返し', { files: { [WRITE]: `---\n状態: これから\n予定日: ${TODAY}\nrecurrence: "FREQ=DAILY"\n---\n` } }, WRITE, 'polaris.done.recurring'],
    ['入れ子のプロパティ', { files: { [WRITE]: `---\n状態: これから\n予定日: ${TODAY}\nreminders:\n  - id: a\n    type: b\n---\n` } }, WRITE, 'polaris.done.obsidian'],
    ['直す行のコメント', { files: { [WRITE]: `---\n状態: これから # 例\n予定日: ${TODAY}\n---\n` } }, WRITE, 'polaris.done.obsidian'],
    ['タスクに BOM', { files: { [WRITE]: `\ufeff---\n状態: これから\n予定日: ${TODAY}\n---\n` } }, WRITE, 'polaris.done.obsidian'],
  ]
  for (const [name, options, id, key] of cases) {
    const app = await serve(options)
    const before = readTree(app.root)
    const answer = await app.press(id, true)
    refused(answer, key)
    assert.notEqual(t(key, answer.body.params), key, name)
    assert.doesNotMatch(t(key, answer.body.params), /\{\w+\}/, name)
    assert.deepEqual(readTree(app.root), before, name)
  }
  // もうその状態なら、直せない書き方のタスクでも断らない（書くものがない）。
  const nested = `---\n状態: 完了\n完了日: ${TODAY}\nreminders:\n  - id: a\n    type: b\n---\n`
  const done = await serve({ files: { [WRITE]: nested } })
  same(await done.press(WRITE, true))
  assert.deepEqual([done.read(WRITE), done.marks('動画の構成')], [nested, 'xx'])
  const app = await serve()
  for (const body of [{}, { id: WRITE, done: 'true', date: TODAY }, { id: 1, done: true, date: TODAY }, { id: WRITE, done: true, date: '2027-02-30' }, { id: WRITE, done: true }]) assert.equal((await app.post(body)).status, 400)
  // 今日のノートのほうが書き換えられない（BOM、混ざった改行）ときも、タスクだけを先に書かない。
  for (const change of [(text) => `\ufeff${text}`, (text) => text.replace('\n', '\r\n')]) {
    const odd = await serve()
    odd.edit(DAY, change)
    const before = readTree(odd.root)
    const answer = await odd.press(WRITE, true)
    refused(answer, 'polaris.done.obsidian')
    assert.equal(answer.body.params.note, TODAY)
    assert.deepEqual(readTree(odd.root), before)
  }
})

test('同じ仕事を違う日付で送る。日付が変わった夜中に、開いたままの画面から押す', async () => {
  const app = await serve()
  await app.sync()
  same(await app.press(WRITE, true, TODAY))
  const after = readTree(app.root)
  // 前の日に終えた仕事は、次の日の一覧にない。完了日も、前の日のノートも変えない。
  refused(await app.press(WRITE, true, '2027-01-16'), 'polaris.done.gone')
  refused(await app.press(WRITE, false, '2027-01-16'), 'polaris.done.gone')
  assert.deepEqual(readTree(app.root), after)
  // まだの仕事は、押したときの日付（次の日）で完了になり、前の日のノートの行はそのまま。本物の「完了」のボタンと同じ。
  same(await app.press(SOLVE, true, '2027-01-16'))
  assert.equal(propsOf(app.read(SOLVE)).完了日, '2027-01-16')
  assert.equal(app.read(DAY), after[DAY])
  // 文字だけの仕事は、その日のノートにしかない。
  refused(await app.press(THANKS, true, '2027-01-16'), 'polaris.done.gone')
})

// ---- Obsidian と NoteDock が同じノートを書いたとき（設計の9の表） ----

test('設計の9の表：押して書く、途中で Polaris Planner が動く、予定の片方だけ、外す、一度も見ていない Polaris Planner', async () => {
  const taskWritten = (fn) => { afterReplace = (to) => { if (to.endsWith('動画の構成を書く.md')) { afterReplace = null; fn() } } }
  const end = async (app, done, name) => {
    await app.sync()
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], done ? ['完了', 'xx'] : ['これから', '__'], name)
    assert.deepEqual(await app.sync(), [], `${name}：落ち着く`)
  }
  let app = await serve()
  await app.sync()
  same(await app.press(WRITE, true))
  assert.deepEqual(await app.sync(), [], '両方を書いたあと、本物は何も書かない')
  await end(app, true, '完了')
  same(await app.press(WRITE, false))
  assert.deepEqual(await app.sync(), [], '両方を外したあと、本物は何も書かない')
  await end(app, false, '外す')

  let wrote
  taskWritten(() => { wrote = app.syncNow() })
  same(await app.press(WRITE, true))
  assert.deepEqual(wrote, [`変更 ${DAY}`], '途中で動いた本物が、同じ行に同じ印を付ける')
  await end(app, true, '完了の途中')
  taskWritten(() => { wrote = app.syncNow() })
  same(await app.press(WRITE, false))
  assert.deepEqual(wrote, [`変更 ${DAY}`])
  await end(app, false, '外す途中')

  // この仕事を一度も見ていない Polaris Planner は、いったん完了に戻し、行が外れたあとで直す。
  app = await serve()
  same(await app.press(WRITE, true))
  taskWritten(() => { wrote = app.syncNow() })
  same(await app.press(WRITE, false))
  assert.deepEqual(wrote, [`変更 ${WRITE}`])
  await end(app, false, '見ていない Polaris Planner')

  // 予定を2つに分けた仕事の片方だけを、本文で終える。
  app = await serve()
  app.edit(DAY, (text) => text.replace('- [ ] 21:00', '- [ ] 20:50 - 20:55 [[動画の構成を書く]]\n- [ ] 21:00'))
  await app.sync()
  const saved = await app.save(DAY, tickLine('動画の構成', true, 1))
  assert.equal(app.read(DAY), saved.text)
  assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '_x_'])
  assert.deepEqual(await app.sync(), [])
  // 押せば、分けた予定の全部に付く。
  same(await app.press(WRITE, true))
  assert.equal(app.marks('動画の構成'), 'xxx')
  assert.deepEqual(await app.sync(), [])
})

test('書いている間にほかのアプリが同じノートを書いても、どちらの文も失われない', async () => {
  for (const rel of [WRITE, DAY]) {
    const app = await serve()
    await app.sync()
    const other = once(() => app.edit(rel, (text) => `${text}Obsidian で書いた行\n`))
    afterReplace = rel === DAY ? () => { duringWrite = other; afterReplace = null } : null
    if (rel === WRITE) duringWrite = other
    same(await app.press(WRITE, true))
    duringWrite = null
    assert.ok(app.read(rel).endsWith('Obsidian で書いた行\n'), rel)
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['完了', 'xx'], rel)
  }
  // 画面からの保存のあと、行とタスクをそろえている間。
  const app = await serve()
  await app.sync()
  afterReplace = () => { afterReplace = null; duringWrite = once(() => { app.edit(WRITE, (text) => `${text}Obsidian で書いた行\n`); app.edit(DAY, (text) => `${text}Obsidian の行\n`) }) }
  const saved = await app.save(DAY, tickLine('動画の構成', true))
  duringWrite = null
  assert.deepEqual([saved.status, app.state(WRITE), app.marks('動画の構成')], [200, '完了', 'xx'])
  assert.ok(app.read(WRITE).endsWith('Obsidian で書いた行\n') && app.read(DAY).endsWith('Obsidian の行\n'))
})

test('3回続けて先に変えられたら止める。行だけ書けなかったときはタスクが残り、次の保存か Polaris Planner が行をそろえる', async () => {
  let n = 0
  const app = await serve()
  await app.sync()
  duringWrite = () => app.edit(WRITE, (text) => `${text}${(n += 1)}\n`)
  refused(await app.press(WRITE, true), 'polaris.done.busy')
  duringWrite = null
  assert.deepEqual([n, app.state(WRITE), app.marks('動画の構成')], [3, 'これから', '__'])

  for (const done of [true, false]) for (const heal of ['保存', '行を直す', 'Polaris Planner']) {
    const left = await serve()
    if (!done) same(await left.press(WRITE, true))
    await left.sync()
    const row = done ? '__' : 'xx'
    afterReplace = () => { afterReplace = null; duringWrite = () => left.edit(DAY, (text) => `${text}.\n`) }
    const answer = await left.press(WRITE, done)
    duringWrite = null
    refused(answer, done ? 'polaris.done.rowsLeft' : 'polaris.done.rowsLeftUndone')
    assert.deepEqual(answer.body.params, { name: '動画の構成を書く', note: TODAY })
    assert.deepEqual([left.state(WRITE), left.marks('動画の構成')], [done ? '完了' : 'これから', row])
    assert.equal((await left.view()).tasks.find((task) => task.id === WRITE).done, done, '画面の部品には、タスクの状態が出る')
    if (heal === 'Polaris Planner') await left.sync()
    else await left.save(DAY, heal === '保存' ? (text) => `${text}続き\n` : tickLine('動画の構成', done))
    assert.deepEqual([left.state(WRITE), left.marks('動画の構成')], done ? ['完了', 'xx'] : ['これから', '__'], heal)
    assert.deepEqual(await left.sync(), [], heal)
  }
})

test('書き込みの途中で落ちても、元のノートは壊れない（置き換えられなければ、何も変わらず、一時ファイルも残らない）', async () => {
  const app = await serve()
  const before = readTree(app.root)
  const stop = mock.method(fs, 'renameSync', () => { throw Object.assign(new Error('stopped'), { code: 'EIO' }) })
  refused(await app.press(WRITE, true), 'polaris.done.failed')
  stop.mock.restore()
  assert.deepEqual(readTree(app.root), before)
})

// ---- 今日のノートを保存したとき ----

test('保存の答えは今と同じ（画面が送った文の hash）。行も直したときは、ファイルのほうが新しい', async () => {
  const app = await serve()
  const { status, body, text } = await app.save(DAY, tickLine('動画の構成', true))
  assert.deepEqual([status, body], [200, { conflict: false, hash: hashText(text) }])
  assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['完了', 'xx'])
  assert.notEqual(hashText(app.read(DAY)), body.hash)
  // 新しい行に [x] と打った。
  await app.save(DAY, (now) => now.replace('- [ ] 知人に', '- [x] [[記事の下書きを書く]]\n- [ ] 知人に'))
  assert.equal(propsOf(app.read(DRAFT)).完了日, TODAY)
  assert.deepEqual(await app.sync(), [])
})

test('行を比べないとき：ノートもタスクも、送った文のほかは変わらない', async () => {
  const tick = tickLine('動画の構成', true)
  const cases = [
    ['オフ', { on: false }, DAY, { today: TODAY }],
    ['today がない', {}, DAY, {}],
    ['today が日付でない', {}, DAY, { today: ['x'] }],
    ['ほかの日', {}, DAY, { today: '2027-01-16' }],
    ['知らない版', { settings: { 'plugins/polaris-planner/main.js': 'x' } }, DAY, { today: TODAY }],
    ['外した', { polaris: false }, DAY, { today: TODAY }],
    ['ほかのノート', { files: { 'メモ.md': '### デイリータスクの選択\n\n- [ ] [[動画の構成を書く]]\n' } }, 'メモ.md', { today: TODAY }],
    ['繰り返しの仕事', { files: { [WRITE]: '---\n状態: これから\nrecurrence: "FREQ=DAILY"\n---\n' } }, DAY, { today: TODAY }],
    ['状態のないノート', { files: { [WRITE]: '---\ntags: [task]\n---\n' } }, DAY, { today: TODAY }],
    ['直せない書き方のタスク', { files: { [WRITE]: '---\n状態: これから\nreminders:\n  - id: a\n    type: b\n---\n' } }, DAY, { today: TODAY }],
  ]
  const errors = mock.method(console, 'error', () => {})
  for (const [name, options, rel, extra] of cases) {
    const app = await serve(options)
    const before = readTree(app.root)
    const { status, body, text } = await app.save(rel, tick, extra)
    assert.deepEqual([status, body], [200, { conflict: false, hash: hashText(text) }], name)
    assert.notEqual(text, before[rel], name)
    assert.deepEqual(readTree(app.root), { ...before, [rel]: text }, name)
  }
  assert.equal(errors.mock.callCount(), 0)
  errors.mock.restore()
  // 今日のノートの行がまだそろっていなくても、ほかのノートの保存と、負けた保存（409）では動かない。
  const uneven = await serve({ files: { 'メモ.md': '- [ ] [[動画の構成を書く]]\n' } })
  uneven.edit(DAY, (text) => tickLine('動画の構成', true, 1)(tickLine('動画の構成', true)(text)))
  const before = readTree(uneven.root)
  await uneven.save('メモ.md', (text) => `${text}続き\n`)
  assert.equal((await uneven.save(DAY, tick, { today: TODAY, baseHash: 'x' })).status, 409)
  assert.deepEqual({ ...readTree(uneven.root), 'メモ.md': before['メモ.md'] }, before)
  // チェックのない行は、終わったかどうかに数えない（本物も触らない）。
  const bare = await serve()
  bare.edit(DAY, (text) => text.replace('- [x] [[動画の題', '- [[動画の題').replace(/- \[x\] 7:30.*\n/, ''))
  const { text } = await bare.save(DAY, (now) => `${now}続き\n`)
  assert.deepEqual([await bare.sync(), bare.read(DAY), bare.state('03_タスク/動画の題を3つ書く.md')], [[], text, '完了'])
  // そろえられなくても、保存は失敗にしない。
  const app = await serve()
  fs.rmSync(path.join(app.root, WRITE))
  assert.equal((await app.save(DAY, tick)).status, 200)
})

test('タスクだけが外で変わったあとに、関係のない所を保存しても、完了を取り消さない。行をタスクにそろえる', async () => {
  for (const done of [true, false]) {
    const app = await serve()
    if (!done) same(await app.press(WRITE, true))
    await app.sync()
    app.edit(WRITE, (text) => (done ? text.replace('これから', '完了') : text.replace('完了', 'これから')))
    await app.save(DAY, (text) => `${text}続き\n`)
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], done ? ['完了', 'xx'] : ['これから', '__'])
    assert.deepEqual(await app.sync(), [])
  }
})

// 仕事の行：sel は選択の行、sch は予定の行のチェック。
const boxes = (rows, name, time) => rows.map((done, i) => `- [${done ? 'x' : ' '}] ${time ? `${9 + i * 4}:${time} - ${10 + i * 4}:${time} ` : ''}${name}`)
const dayNote = (jobs) => `### デイリータスクの選択\n\n${jobs.flatMap(({ name, sel }) => boxes(sel, name)).join('\n')}\n\n## 今日の予定\n\n${jobs.flatMap(({ name, sch }, i) => boxes(sch, name, String(10 + i * 10))).join('\n')}\n`
const taskNote = (done) => `---\n状態: ${done ? '完了' : 'これから'}\n${done ? `完了日: ${TODAY}\n` : ''}tags:\n  - task\n---\n`
const patterns = (n) => Array.from({ length: 2 ** n }, (_, bits) => Array.from({ length: n }, (__, i) => Boolean((bits >> i) & 1)))

// 前の状態から後の文に変えたとき、NoteDock の保存と、本物の sync が同じノートとタスクになるか。
async function compareSaves() {
  const [app, real] = [await serve(), await serve()]
  const files = ['仕事', '別の仕事'].map((name) => `03_タスク/${name}.md`)
  return async (tasks, before, after) => {
    files.forEach((rel, i) => real.write(rel, taskNote(tasks[i])))
    real.write(DAY, before)
    real.store['polaris-planner'] = {}
    await real.sync() // 前の状態を、本物にそろえさせる（はじめて見る組み合わせ）
    for (const rel of [...files, DAY]) app.write(rel, real.read(rel))
    app.store['polaris-planner'] = structuredClone(real.store['polaris-planner'])
    real.write(DAY, after)
    await real.sync()
    const { status } = await app.save(DAY, () => after)
    const result = (vault) => [vault.read(DAY), ...files.map((rel) => propsOf(vault.read(rel)))]
    const label = JSON.stringify({ tasks, before, after })
    assert.equal(status, 200)
    assert.deepEqual(result(app), result(real), label)
    assert.deepEqual(await app.sync(), [], `本物は何も書かない ${label}`)
  }
}

test('行のチェックを変えた保存は、本物の sync と同じ結果になる：選択0〜1行と予定0〜3行の、前と後のあらゆる組み合わせ', async () => {
  const compare = await compareSaves()
  let count = 0
  let split = 0
  for (const [S, C] of [[1, 0], [0, 1], [1, 1], [0, 2], [1, 2], [0, 3], [1, 3]]) {
    for (const done of [true, false]) for (const a of patterns(S + C)) for (const b of patterns(S + C)) {
      const job = (marks) => dayNote([{ name: '[[仕事]]', sel: marks.slice(0, S), sch: marks.slice(S) }])
      await compare([done, false], job(a), job(b))
      count += 1
      const now = b.slice(S)
      if (now.some(Boolean) && !now.every(Boolean)) split += 1
    }
  }
  assert.deepEqual([count, split > 300], [848, true])
})

test('行を足す、消す、仕事が2つと文字だけの仕事がある日の保存も、本物の sync と同じ結果になる（決まった種の乱数）', async () => {
  const compare = await compareSaves()
  let seed = 20270115
  const random = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    return (seed >>> 16) % n
  }
  const marks = (n) => Array.from({ length: n }, () => random(2) === 1)
  for (let i = 0; i < 400; i++) {
    const jobs = () => ['[[仕事]]', '[[別の仕事]]'].map((name) => ({ name, sel: marks(random(2)), sch: marks(random(4)) }))
    // 文字だけの仕事は、前は選択と予定がそろっている（そろっていない行は、書いている途中かもしれないので、本物も覚えるまで触らない）。
    const [n, all] = [1 + random(2), random(2) === 1]
    const thanks = { name: 'お礼の連絡', sel: [all], sch: Array(n).fill(all) }
    await compare([random(2) === 1, random(2) === 1], dayNote([...jobs(), thanks]), dayNote([...jobs(), { ...thanks, sel: marks(1), sch: marks(n) }]))
  }
})

test('文字だけの仕事：選択か予定の片方にしかない行と、前から食い違う行には触らない', async () => {
  const app = await serve()
  const note = (sel, sch) => dayNote([{ name: 'お礼の連絡', sel, sch }])
  for (const [before, after] of [[note([false], []), note([true], [])], [note([false], []), note([false], [true])], [note([true], [false]), note([true], [false]) + '続き\n']]) {
    app.write(DAY, before)
    await app.save(DAY, () => after)
    assert.equal(app.read(DAY), after)
  }
})

test('書き合いにならない：10回続けて付けて外しても、本物は1回も書かず、止まりもしない', async () => {
  const app = await serve()
  const plugin = openPolaris(app.root, TODAY, app.store)
  await plugin.sync(DAY)
  plugin.writes.length = 0
  for (let i = 0; i < 10; i++) {
    if (i % 4 < 2) same(await app.press(WRITE, i % 2 === 0))
    else await app.save(DAY, tickLine('動画の構成', i % 2 === 0))
    await plugin.sync(DAY)
  }
  assert.deepEqual([plugin.writes, plugin.paused, app.state(WRITE), app.marks('動画の構成')], [[], undefined, 'これから', '__'])
})

// ---- 画面で押したときの流れ（src/polaris/check.mjs） ----

const VIEW = { tasks: [{ id: 'a', done: false }, { id: 'b', done: true }], upcoming: [{ id: 'c', done: false }], other: 1 }
function screen({ save = async () => true, send = async () => ({ ok: true, data: {} }) } = {}) {
  const log = []
  let view = VIEW
  const check = createPolarisCheck({
    save: async (id) => { log.push(`save ${id}`); return save(id) },
    send: async (id, done) => { log.push(`send ${id} ${done}`); return send(id, done) },
    accept: (marks) => { view = withDone(view, marks) },
    show: () => log.push(`show ${[...check.shown(view).tasks, ...check.shown(view).upcoming].filter((task) => task.done).map((task) => task.id).join('')}`),
    refresh: () => log.push('refresh'),
    tell: (key, params) => log.push(params ? [key, params] : key),
  })
  return { check, log }
}

test('押すと、先に見た目を変え、書きかけを保存してから頼む。書けたら、読み直しを待たずにそのままの見た目が残る', async () => {
  const { check, log } = screen()
  await check.press('c', true)
  assert.deepEqual(log, ['show bc', 'save c', 'send c true', 'show bc', 'refresh'])
})

test('書いている途中に同じ向きで二度押しても何もしない。別の仕事は、待たずに押せる', async () => {
  let release
  const { check, log } = screen({ send: (id) => (id === 'a' ? new Promise((resolve) => { release = () => resolve({ ok: true }) }) : Promise.resolve({ ok: true })) })
  const first = check.press('a', true)
  await check.press('a', true)
  await check.press('c', true)
  assert.deepEqual(log.filter((line) => line.startsWith('send')), ['send a true', 'send c true'])
  assert.equal(log.at(-2), 'show abc', '先に押した仕事の見た目は、書き終わるまでそのまま')
  release()
  await first
  assert.equal(log.at(-2), 'show abc')
  const again = check.press('a', false)
  await new Promise((resolve) => setImmediate(resolve))
  release()
  await again
  assert.equal(log.at(-2), 'show bc')
})

test('書いている途中に反対に押したら、あとの見た目が残る。先の分の答えが、あとから届いても変わらない', async () => {
  const answers = []
  const { check, log } = screen({ send: () => new Promise((resolve) => answers.push(resolve)) })
  const turn = () => new Promise((resolve) => setImmediate(resolve))
  const first = check.press('a', true)
  await turn()
  const second = check.press('a', false)
  await turn()
  assert.deepEqual(log.filter((line) => /^(send|show)/.test(line)), ['show ab', 'send a true', 'show b', 'send a false'])
  answers[1]({ ok: true, data: { done: false } })
  await second
  answers[0]({ ok: false, data: { key: 'polaris.done.busy', params: {} } })
  await first
  assert.deepEqual(log.slice(-3), ['send a false', 'show b', 'refresh'], '先の分は、描き直しも知らせもしない')
  // 保存を待っているあいだに反対に押したら、先の分は頼まない。
  let saved
  const slow = screen({ save: () => (saved ? true : new Promise((resolve) => { saved = resolve })) })
  const one = slow.check.press('a', true)
  await turn()
  await slow.check.press('a', false)
  saved(true)
  await one
  assert.deepEqual(slow.log.filter((line) => line.startsWith('send')), ['send a false'])
})

test('できなかったとき：元の見た目に戻し、読み直して、理由を知らせる。保存しきれなければ頼まない', async () => {
  const why = { key: 'polaris.done.recurring', params: { name: '例' } }
  for (const [options, said, sent] of [
    [{ save: async () => false }, 'polaris.done.unsaved', false],
    [{ send: async () => ({ ok: false, data: { error: 'polaris', ...why } }) }, [why.key, why.params], true],
    [{ send: async () => ({ ok: false, data: null }) }, 'polaris.done.unreached', true],
    [{ send: async () => { throw new TypeError('offline') } }, 'polaris.done.unreached', true],
  ]) {
    const { check, log } = screen(options)
    await check.press('a', true)
    assert.deepEqual(log.slice(-3), ['show b', 'refresh', said])
    assert.equal(log.includes('send a true'), sent)
  }
})
