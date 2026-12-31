// 途中で待つ書き込み（server/settled-write.mjs）を、本物のサーバーの口から、本物の待ち時間で試す。
// 書いている途中にふつうの操作（もう一度押す、別の画面で押す、別のノートを保存する、画面で元に戻す、閉じる）をしても、最後の状態がそろうこと。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { mock, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { createApp } from '../server/app.mjs'
import { createPolaris } from '../server/polaris.mjs'
import { scanVault } from '../server/paths.mjs'
import { SETTLE_TIMING } from '../server/settled-write.mjs'
import { propsOf } from '../src/polaris/read.mjs'
import { taskDoneChange } from '../src/task-check.mjs'
import { applyTaskDoneInEditor, writeClosedTask } from '../src/task-write.mjs'
import { openPolaris } from './polaris-obsidian.mjs'
import { TODAY, polarisNotePath, writePolarisVault } from './polaris-vault.mjs'
import { closeOnExit, makeTempDir, stopOnExit } from './tmp.mjs'

const DAY = polarisNotePath('daily')
const WRITE = '03_タスク/動画の構成を書く.md'
const SOLVE = '03_タスク/問題集を8問解く.md'
const THANKS = '文字：知人にお礼の連絡をする'
const TASK = 'Tasks/見積もり.md'
// 小さい試験を同時に流し、全部を待つ（1つずつが数秒待つため）。
const together = (t, cases) => Promise.all(cases.map(([name, fn]) => t.test(name, fn)))
const nap = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// 決まった時間を待つ代わりに、そうなるまで待つ（混んだ機械でも落ちないように）。
async function until(what, ms = 10_000) {
  const end = Date.now() + ms
  while (!what()) {
    assert.ok(Date.now() < end, `${ms}ミリ秒待っても、そうならない：${what}`)
    await nap(5)
  }
}
// rel を、ms ミリ秒前にほかのアプリが保存したことにする。1500 なら、打っている途中とみなして、次の保存を2.5秒まで待つ。
const savedAgo = (app, rel, ms = 1500) => fs.utimesSync(path.join(app.root, rel), (Date.now() - ms) / 1000, (Date.now() - ms) / 1000)

function vault() {
  const root = fs.realpathSync(makeTempDir('polaris-settle-'))
  writePolarisVault(root)
  fs.mkdirSync(path.join(root, 'Tasks'), { recursive: true })
  fs.writeFileSync(path.join(root, TASK), '---\ntitle: 見積もり\ntype: task\nstatus: In progress\n---\n本文\n')
  // 今の時刻に作ったノートは、ほかのアプリが書いたばかりに見える。ふだんと同じ、しばらく触っていないノートにする。
  for (const rel of [DAY, WRITE, SOLVE, TASK]) fs.utimesSync(path.join(root, rel), 1_700_000_000, 1_700_000_000)
  const stateDir = makeTempDir('polaris-settle-state-')
  const vaultDir = path.join(stateDir, 'vault')
  return { root, stateDir, vaultDir }
}
function client(root, base) {
  const request = async (method, url, body) => {
    const res = await fetch(`${base}${url}`, { method, headers: { 'x-note-editor': '1', 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
  const url = (rel) => `/api/note?path=${encodeURIComponent(rel)}`
  const store = {}
  return {
    root, request, read,
    write: (rel, text) => fs.writeFileSync(path.join(root, rel), text),
    press: (id, done, more = {}) => request('POST', '/api/polaris/done', { id, done, date: TODAY, ...more }),
    async save(rel, change) {
      const note = (await request('GET', url(rel))).body
      return request('PUT', url(rel), { text: change(note.text), baseHash: note.hash, today: TODAY })
    },
    server: {
      read: async (rel) => (await request('GET', url(rel))).body,
      write: async (rel, _text, baseHash, done) => (await request('POST', '/api/task-done', { path: rel, done, baseHash })).body,
    },
    async sync() {
      const plugin = openPolaris(root, TODAY, store)
      await plugin.sync(plugin.dailyPath())
      return plugin.writes
    },
    state: (rel) => propsOf(read(rel)).状態,
    marks: (name) => read(DAY).split('\n').filter((line) => line.includes(name)).map((line) => line.match(/^\s*- \[(.)\]/)[1].replace(' ', '_')).join(''),
  }
}
// settleTiming を渡すと、書き込みの待ち時間を途中で替えられる。
async function serve(settleTiming = null) {
  const { root, stateDir, vaultDir } = vault()
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true, settleTiming })
  fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: true } }))
  const server = closeOnExit(await app.listen(0))
  return { ...client(root, `http://127.0.0.1:${server.address().port}`), vaultDir }
}
const untick = (name) => (text) => text.split('\n').map((line) => (line.includes(name) ? line.replace(/\[.\]/, '[ ]') : line)).join('\n')

test('2つの画面で、書いている途中に反対に押す：あとに押したほうにそろう', { concurrency: true }, async (t) => {
  await together(t, [30, 200, 600, 1200].map((wait) => [`${wait}ミリ秒後`, async () => {
    for (const done of [true, false]) {
      const timing = { ...SETTLE_TIMING }
      const app = await serve(timing)
      const answerOf = async (sent) => {
        let answer = sent
        while (answer.status === 202) { await nap(50); answer = await app.request('GET', `/api/wrote?id=${sent.body.id}`) }
        return answer
      }
      if (!done) assert.equal((await app.press(WRITE, true)).status, 200)
      // 混んだ機械では、2つ目が届く前に1つ目が書き終わることがある。2つ目が届くまで、1つ目の見届けを終わらせない。
      timing.watch = Infinity
      // 1つ目が届いてから、2つ目を押す（番号は、書き始めたあとに返る）。
      const first = await app.press(WRITE, done, { later: true })
      assert.equal(first.status, 202)
      await nap(wait)
      const second = await app.press(WRITE, !done, { later: true })
      timing.watch = SETTLE_TIMING.watch
      const answer = await answerOf(first)
      // 1つ目の画面は、答えを受けたらすぐ読み直す。そのとき、もう最後の状態になっていること。
      assert.deepEqual([answer.status, answer.body.done], [200, !done])
      assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], done ? ['これから', '__'] : ['完了', 'xx'])
      assert.deepEqual((await answerOf(second)).body, { done: !done })
      assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], done ? ['これから', '__'] : ['完了', 'xx'])
      assert.deepEqual(await app.sync(), [], '本物も、何も直さない')
    }
  }]))
})

test('途中で反対に押したあと、タスクのノートをすぐ書けなくても、前の分の残りの行は書かない', async (t) => {
  const app = await serve()
  const first = app.press(WRITE, true)
  await nap(100)
  // Obsidian が、タスクのノートに続けて書いている。
  const timer = setInterval(() => app.write(WRITE, `${app.read(WRITE)}字`), 100)
  t.after(() => clearInterval(timer))
  await nap(120)
  const second = app.press(WRITE, false)
  await nap(800)
  assert.equal(app.marks('動画の構成'), 'x_')
  clearInterval(timer)
  assert.deepEqual([(await first).status, (await second).status], [200, 200])
  assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '__'])
})

test('1行目と2行目のあいだに本物の Polaris Planner が動いても、最後はそろう', { concurrency: true }, async (t) => {
  await together(t, [[true, true], [true, false], [false, true], [false, false]].map(([seen, done]) => [`${seen ? '見たことがある' : '初めて見る'}、${done ? '完了' : '外す'}`, async () => {
    const app = await serve()
    if (!done) await app.press(WRITE, true)
    if (seen) await app.sync()
    const pressed = app.press(WRITE, done)
    await nap(250)
    await app.sync()
    assert.equal((await pressed).status, 200)
    await app.sync()
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], done ? ['完了', 'xx'] : ['これから', '__'])
    assert.deepEqual(await app.sync(), [])
  }]))
})

test('書いている途中に、今日のノートや別のノートを画面から保存しても、どちらも残る', async () => {
  const app = await serve()
  await app.press(WRITE, true)
  const undo = app.press(WRITE, false)
  await until(() => app.marks('動画の構成') !== 'xx')
  assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '_x'])
  const { notices } = (await app.request('GET', `/api/polaris?date=${TODAY}`)).body
  assert.deepEqual(notices.filter(({ kind }) => kind === 'rowOnly'), [], '書いている途中の行を、知らせない')
  await undo
  const pressed = app.press(WRITE, true)
  await until(() => app.marks('動画の構成') === 'x_')
  const [day, other] = [await app.save(DAY, (text) => `${text}画面で書いた\n`), await app.save(SOLVE, (text) => `${text}別のノート\n`)]
  assert.deepEqual([day.status, other.status, (await pressed).status], [200, 200, 200])
  assert.deepEqual([app.state(WRITE), app.marks('動画の構成'), app.read(DAY).endsWith('画面で書いた\n'), app.read(SOLVE).endsWith('別のノート\n')], ['完了', 'xx', true, true])
})

test('書いている途中に、画面でその行を元に戻して保存したら、仕事も元に戻る', { concurrency: true }, async (t) => {
  // 混んだ機械では、画面が読んでから保存するまでに次の行が書かれ、保存が断られることがある。hold の待ちを延ばし、保存が済むまで先へ進ませない。
  await together(t, [['1行目を書いたあと', 'gap', 'x_'], ['全部書いて、見届けているあいだ', 'watch', 'xx']].map(([name, hold, marks]) => [name, async () => {
    const timing = { ...SETTLE_TIMING, [hold]: 60_000 }
    const app = await serve(timing)
    const pressed = app.press(WRITE, true)
    await until(() => app.marks('動画の構成') === marks)
    assert.equal((await app.save(DAY, untick('動画の構成'))).status, 200)
    timing[hold] = SETTLE_TIMING[hold]
    await pressed
    await until(() => app.state(WRITE) === 'これから')
    await nap(1800) // そのあとも、前の分が書き直さない
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '__'])
    assert.deepEqual(await app.sync(), [])
  }]))
})

test('予定が2行に分かれた仕事を外すときも、1行ずつ書く', async () => {
  const app = await serve()
  app.write(DAY, app.read(DAY).replace(/(- \[ \] )20:00( - 20:45 .*\n)/, '$119:00 - 19:30 [[動画の構成を書く]]\n$120:00$2'))
  await app.press(WRITE, true)
  assert.equal(app.marks('動画の構成'), 'xxx')
  const pressed = app.press(WRITE, false)
  const seen = []
  while (seen.at(-1) !== '___' && seen.length < 9) { await until(() => app.marks('動画の構成') !== seen.at(-1)); seen.push(app.marks('動画の構成')) }
  assert.deepEqual(seen.filter((marks) => marks !== 'xxx'), ['_xx', '__x', '___'])
  await pressed
})

test('続けて押しても、ほかの保存と読み込みは待たされない。答えは番号で受け取る', async () => {
  const app = await serve()
  const presses = [[WRITE, true], [SOLVE, true], [THANKS, true]]
  const started = await Promise.all(presses.map(([id, done]) => app.press(id, done, { later: true })))
  assert.deepEqual(started.map(({ status }) => status), [202, 202, 202])
  for (let i = 0; i < 5; i++) {
    const at = performance.now()
    assert.equal((await app.save('ホーム.md', (text) => `${text}字\n`)).status, 200)
    assert.ok(performance.now() - at < 500)
  }
  for (const { body } of started) {
    let got
    do {
      await nap(50)
      got = await app.request('GET', `/api/wrote?id=${body.id}`)
    } while (got.status === 202)
    assert.deepEqual([got.status, got.body], [200, { done: true }])
    assert.equal((await app.request('GET', `/api/wrote?id=${body.id}`)).status, 404, '答えは1回だけ')
  }
  assert.deepEqual([app.marks('動画の構成'), app.marks('問題集'), app.marks('知人に')], ['xx', 'xx', 'x'])
  // すぐ断る理由は、番号にせずに返す。
  assert.equal((await app.press('03_タスク/ない.md', true, { later: true })).status, 409)
})

test('連動していないタスクのチェック：上書きされても残り、消され続けたら知らせる。中身は前からの書き方と同じ', { concurrency: true }, async (t) => {
  await together(t, [['古い中身と打ちかけの文字で上書き', async () => {
    const app = await serve()
    const old = app.read(TASK)
    const checked = writeClosedTask(TASK, true, app.server)
    await nap(300)
    assert.match(app.read(TASK), /^status: Done$/m, 'すぐ書く')
    app.write(TASK, `${old}打ちかけ`)
    assert.deepEqual(await checked, { ok: true, status: 'Done' })
    assert.equal(app.read(TASK), '---\ntitle: 見積もり\ntype: task\nstatus: Done\nstatus_before: In progress\n---\n本文\n打ちかけ')
  }], ['2つの画面で反対に押す', async () => {
    const app = await serve()
    const first = writeClosedTask(TASK, true, app.server)
    await nap(300)
    assert.equal((await writeClosedTask(TASK, false, app.server)).ok, true)
    assert.deepEqual([(await first).status, /^status: In progress$/m.test(app.read(TASK))], ['In progress', true])
  }], ['消され続ける', async () => {
    const app = await serve()
    const old = app.read(TASK)
    let wiped = 0
    const timer = setInterval(() => { if (app.read(TASK) !== old) { app.write(TASK, old); wiped += 1 } }, 40)
    const result = await writeClosedTask(TASK, true, app.server)
    clearInterval(timer)
    assert.equal(result.ok, false)
    assert.ok(result.message.includes('書き換えられた'), result.message)
    assert.equal(wiped, 4, '書き直しは3回まで。画面からも頼み直さない')
  }]])
})

// Obsidian の保存の途中では、ノートが一瞬だけ空になる。そのとき押しても、断らずに見直してから書く。
test('ノートが空になった瞬間に押しても、中身が戻ってから書く', { concurrency: true }, async (t) => {
  const blink = (app, rel) => {
    const old = app.read(rel)
    app.write(rel, '')
    setTimeout(() => app.write(rel, old), 60)
  }
  await together(t, [DAY, WRITE].map((rel) => [`仕事のチェック：${path.basename(rel)}`, async () => {
    const app = await serve()
    blink(app, rel)
    assert.deepEqual((await app.press(WRITE, true)).body, { done: true })
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['完了', 'xx'])
  }]).concat([['押し直し：見直しを待っているあいだに反対に押したら、あとのほうにそろう', async () => {
    const app = await serve()
    blink(app, WRITE)
    const first = app.press(WRITE, true)
    await nap(200)
    assert.deepEqual((await app.press(WRITE, false)).body, { done: false })
    assert.deepEqual((await first).body, { done: false })
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '__'])
  }], ['仕事を足す', async () => {
    const app = await serve()
    blink(app, DAY)
    assert.equal((await app.request('POST', '/api/polaris/task', { title: '新しい仕事', project: '', date: TODAY, today: TODAY, now: `${TODAY}T09:00` })).status, 201)
    assert.equal(app.marks('新しい仕事'), '_')
  }], ['タスクのチェック', async () => {
    const app = await serve()
    blink(app, TASK)
    assert.equal((await writeClosedTask(TASK, true, app.server)).ok, true)
    assert.match(app.read(TASK), /^status: Done$/m)
  }], ['ずっと空のノートは、これまでどおり断る', async () => {
    const app = await serve()
    app.write(TASK, '')
    const result = await writeClosedTask(TASK, true, app.server)
    assert.deepEqual([result.ok, app.read(TASK)], [false, ''])
  }]]))
})

test('「仕事を足す」：足した行が上書きで消えても、もう一度足す', async () => {
  const app = await serve()
  const old = app.read(DAY)
  const added = app.request('POST', '/api/polaris/task', { title: '新しい仕事', project: '', date: TODAY, today: TODAY, now: `${TODAY}T09:00` })
  await nap(400)
  assert.equal(app.marks('新しい仕事'), '_')
  app.write(DAY, `${old}打ちかけ`)
  assert.equal((await added).status, 201)
  assert.deepEqual([app.marks('新しい仕事'), app.read(DAY).endsWith('打ちかけ')], ['_', true])
})

test('書いている途中に NoteDock を閉じても、残りの行を書いてから終わる', { concurrency: true }, async (t) => {
  await together(t, [['1行目を書いたあと', null], ['タスクのノートの保存を待っているあいだ', WRITE], ['今日のノートの保存を待っているあいだ', null, DAY]].map(([name, rel, day]) => [name, async () => {
  const { root, stateDir } = vault()
  const child = stopOnExit(spawn(process.execPath, [fileURLToPath(new URL('../server/main.mjs', import.meta.url)), '--root', root, '--state-dir', stateDir, '--port', '0', '--no-token'], { stdio: ['ignore', 'pipe', 'inherit'] }))
  const base = await new Promise((resolve) => {
    let out = ''
    child.stdout.on('data', (chunk) => { const found = /http:\/\/127\.0\.0\.1:\d+/.exec((out += chunk)); if (found) resolve(found[0]) })
  })
  const app = client(root, base)
  assert.equal((await app.request('PUT', '/api/settings', { polarisLink: true })).status, 200)
  if (rel ?? day) savedAgo(app, rel ?? day)
  assert.equal((await app.press(WRITE, true, { later: true })).status, 202)
  if (day) await until(() => app.state(WRITE) === '完了')
  else if (rel) assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '__'], 'まだ書いていないところ')
  else await until(() => app.marks('動画の構成') === 'x_')
  child.kill('SIGTERM')
  await new Promise((resolve) => child.once('exit', resolve))
  assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['完了', 'xx'])
  }]))
})

// 書き始めるのを待っているあいだ（タスクのノートが、1.5秒前に保存されている）の操作。
test('保存を待って書き始める前に、ほかの操作をしても、最後の状態がそろう', { concurrency: true }, async (t) => {
  const before = (app) => assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '__'], 'まだ書いていない')
  await together(t, [...['', '（予定の行がない仕事）'].map((only) => [`今日のノートで付けて保存し、外してもう一度保存する${only}`, async () => {
    const app = await serve()
    if (only) app.write(DAY, app.read(DAY).replace(/- \[ \] 20:00.*\n/, ''))
    savedAgo(app, DAY, 60_000)
    savedAgo(app, WRITE)
    await app.save(DAY, (text) => text.replace('- [ ] [[動画の構成を書く]]', '- [x] [[動画の構成を書く]]'))
    await nap(300)
    assert.equal(app.state(WRITE), 'これから')
    await app.save(DAY, untick('動画の構成'))
    await nap(4500)
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', only ? '_' : '__'])
  }]), ['2つの画面で、ほぼ同時に反対に押す', async () => {
    // 届く順番を決めるため、サーバーの処理を直接呼ぶ。2つとも、ノートを読んでいる途中になる。
    const app = await serve()
    savedAgo(app, WRITE)
    const none = () => {}
    const polaris = createPolaris(app.root, { notes: () => scanVault(app.root), backups: { firstOfDay: none, save: none, snapshot: none } })
    const first = polaris.finish({ id: WRITE, done: false, date: TODAY })
    const second = polaris.finish({ id: WRITE, done: true, date: TODAY })
    assert.deepEqual(await first, { done: true })
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['完了', 'xx'], '先に押した画面に答えたときには、あとの分がもう書けている')
    assert.deepEqual(await second, { done: true })
  }], ['連動をオフにする', async () => {
    const app = await serve()
    savedAgo(app, WRITE)
    const pressed = app.press(WRITE, true)
    await nap(300)
    before(app)
    await app.request('PUT', '/api/settings', { polarisLink: false })
    assert.deepEqual([(await pressed).body.key, app.state(WRITE), app.marks('動画の構成')], ['polaris.done.off', 'これから', '__'])
  }], ['連動していないタスクを、別の画面で反対に押す', async () => {
    const app = await serve()
    savedAgo(app, TASK)
    const first = writeClosedTask(TASK, true, app.server)
    await nap(300)
    assert.deepEqual(await writeClosedTask(TASK, false, app.server), { ok: true, status: 'In progress' })
    assert.equal((await first).status, 'In progress')
    await nap(3000)
    assert.match(app.read(TASK), /^status: In progress$/m)
  }], ['「仕事を足す」の途中で、選択の見出しが消える', async () => {
    const app = await serve()
    const added = app.request('POST', '/api/polaris/task', { title: '新しい仕事', project: '', date: TODAY, today: TODAY, now: `${TODAY}T09:00` })
    await until(() => app.marks('新しい仕事') === '_')
    app.write(DAY, app.read(DAY).replace('### デイリータスクの選択', '### 別の見出し').replace('- [ ] [[新しい仕事]]\n', ''))
    assert.deepEqual([(await added).body.refuse[0].key, (await app.request('GET', '/api/health')).status], ['polaris.add.rowLeft', 200])
  }]])
})

test('タスクのノートだけが消され続けたら、行にだけ印が残ったことを知らせる', async (t) => {
  const app = await serve()
  const old = app.read(WRITE)
  const timer = setInterval(() => { if (app.read(WRITE) !== old) app.write(WRITE, old) }, 60)
  t.after(() => clearInterval(timer))
  const { status, body } = await app.press(WRITE, true)
  assert.deepEqual([status, app.state(WRITE)], [409, 'これから'])
  assert.equal(body.key, app.marks('動画の構成').includes('x') ? 'polaris.notice.rowOnly' : 'polaris.done.busy')
})

// 0.1.20 は、読んだ文を taskDoneChange で直して、1回で書いていた。
test('連動していないタスク：前からの覚えの行があるノートも、0.1.20 と同じ中身になる', { concurrency: true }, async (t) => {
  await together(t, ['status: In progress\nstatus_before: On hold', 'status: Waiting\nstatus_before:', 'status: Done\nstatus_before: On hold', 'status_before: a\nstatus: b'].map((props) => [props, async () => {
    const app = await serve()
    for (const done of [true, false]) {
      const old = `---\ntype: task\n${props}\n---\n本文\n`
      app.write(TASK, old)
      savedAgo(app, TASK, 60_000)
      assert.equal((await writeClosedTask(TASK, done, app.server)).ok, true)
      assert.equal(app.read(TASK), taskDoneChange(old, done).text ?? old)
    }
  }]))
})

test('連動していないタスク：覚えの行が status より上にあるノートを、完了にしてすぐ戻しても、元の中身に戻る', async () => {
  const app = await serve()
  app.write(TASK, '---\ntype: task\nstatus_before: On hold\nstatus: In progress\n---\n本文\n')
  savedAgo(app, TASK, 60_000)
  const first = writeClosedTask(TASK, true, app.server)
  await nap(150)
  assert.equal((await writeClosedTask(TASK, false, app.server)).ok, true)
  await first
  assert.equal(app.read(TASK), '---\ntype: task\nstatus: In progress\n---\n本文\n')
})

test('予定が2行に分かれた仕事を、行を書いている途中で外すと、付けかけた印も外れる。初めから付いていた印は残る', { concurrency: true }, async (t) => {
  await together(t, [[' ', '___', 'xx_'], ['x', '_x_', 'xx_']].map(([box, end, half]) => [`初めの印「${box}」`, async () => {
    const app = await serve()
    app.write(DAY, app.read(DAY).replace(/(- \[ \] )20:00( - 20:45 .*\n)/, `- [${box}] 19:00 - 19:30 [[動画の構成を書く]]\n$120:00$2`))
    savedAgo(app, DAY, 60_000)
    const first = app.press(WRITE, true)
    await until(() => app.marks('動画の構成') === half)
    const last = await app.press(WRITE, false)
    assert.deepEqual([last.body.done, (await first).body.done], [false, false])
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', end])
  }]))
})

test('待っているあいだに Polaris Planner が知らない中身に変わったら、書かずに理由を返す', async () => {
  const app = await serve()
  savedAgo(app, WRITE)
  const [task, day] = [app.read(WRITE), app.read(DAY)]
  const pressed = app.press(WRITE, true)
  await nap(500)
  app.write('.obsidian/plugins/polaris-planner/main.js', '// 新しいバージョン')
  const { status, body } = await pressed
  assert.deepEqual([status, body.key], [409, 'polaris.readonly.version'])
  assert.deepEqual([app.read(WRITE), app.read(DAY)], [task, day])
})

test('今日のノートの保存のあと、行だけをそろえるのを待っているあいだにオフにしたら、行には書かない', async () => {
  const app = await serve()
  assert.equal((await app.press(WRITE, true)).status, 200)
  app.write(DAY, untick('動画の構成')(app.read(DAY)))
  savedAgo(app, DAY)
  assert.equal((await app.save(DAY, (text) => `${text}\n追記\n`)).status, 200)
  fs.writeFileSync(path.join(app.vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: false } }))
  await nap(4000)
  assert.equal(app.marks('動画の構成'), '__')
})

test('文字だけの仕事：待っているあいだに名前が変わったら、できたと答えずに知らせる', async () => {
  const app = await serve()
  savedAgo(app, DAY)
  const pressed = app.press(THANKS, true)
  await nap(500)
  app.write(DAY, app.read(DAY).replaceAll('知人にお礼の連絡をする', '知人にお礼の連絡をする。'))
  const { status, body } = await pressed
  assert.deepEqual([status, body.key], [409, 'polaris.done.gone'])
})

test('待っている途中のタスクのノートを開いて外す：もう外れて見えていても、前の分をやめる', async () => {
  const app = await serve()
  savedAgo(app, TASK)
  const first = writeClosedTask(TASK, true, app.server)
  await nap(300)
  const text = app.read(TASK)
  const editor = { path: () => TASK, table: () => null, busy: () => false, text: () => text, session: () => ({ path: TASK }), same: () => true, insert: () => assert.fail('変えるものはない'), flush: async () => {}, savedClean: () => true, read: app.server.read, confirm: (rel, done) => writeClosedTask(rel, done, app.server) }
  assert.deepEqual(await applyTaskDoneInEditor(TASK, false, editor), { result: 'ok', status: 'In progress' })
  await first
  await nap(2500)
  assert.equal(app.read(TASK), text)
})

test('連動の仕事：完了日の行が状態より上にあるノートも、状態と完了日を1回で書く', { concurrency: true }, async (t) => {
  await together(t, [
    ['仕事のチェックを押す', (app) => app.press(WRITE, true)],
    ['今日のノートの行に付けて保存する', (app) => app.save(DAY, (text) => text.replaceAll('[ ] [[動画の構成', '[x] [[動画の構成').replace(/\[ \] (20:00 .*動画の構成)/, '[x] $1'))],
  ].map(([name, act]) => [name, async () => {
    const app = await serve()
    app.write(WRITE, app.read(WRITE).replace('状態: これから', '完了日:\n状態: これから'))
    savedAgo(app, WRITE, 60_000)
    const old = app.read(WRITE)
    const acted = act(app)
    await until(() => app.read(WRITE) !== old)
    const props = propsOf(app.read(WRITE))
    assert.deepEqual([props.状態, props.完了日], ['完了', TODAY])
    await acted
  }]))
})

test('行を書く前に、本人が同じ行に付けたチェックは、すぐあとに外しても残る。NoteDock が付けた印だけを外す', async () => {
  const app = await serve()
  // 予定が2行：上の行は本人がすでに付けている。
  app.write(DAY, app.read(DAY).replace(/(- \[ \] )20:00( - 20:45 .*\n)/, '- [ ] 19:00 - 19:30 [[動画の構成を書く]]\n$120:00$2'))
  savedAgo(app, DAY)
  const first = app.press(WRITE, true)
  await until(() => app.state(WRITE) === '完了')
  assert.equal(app.marks('動画の構成'), '___')
  app.write(DAY, app.read(DAY).replace('- [ ] 19:00', '- [x] 19:00'))
  const last = await app.press(WRITE, false)
  assert.deepEqual([last.body.done, (await first).body.done], [false, false])
  assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '_x_'])
})

test('文字だけの仕事：チェックボックスのない行も、完了にできる', async () => {
  const app = await serve()
  const line = app.read(DAY).split('\n').find((text) => text.includes('知人にお礼の連絡をする'))
  app.write(DAY, app.read(DAY).replace(line, '- 知人にお礼の連絡をする'))
  savedAgo(app, DAY, 60_000)
  assert.deepEqual((await app.press(THANKS, true)).body, { done: true })
  assert.ok(app.read(DAY).includes('- [x] 知人にお礼の連絡をする'))
  assert.deepEqual(await app.sync(), [])
})

test('タスクがもう完了で、行だけをそろえるのを待っているあいだに、オフか見るだけになったら、行に書かず理由を返す', { concurrency: true }, async (t) => {
  await together(t, [
    ['オフ', (app) => fs.writeFileSync(path.join(app.vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: false } })), 'polaris.done.off'],
    ['見るだけ', (app) => app.write('.obsidian/plugins/polaris-planner/main.js', '// 新しいバージョン'), 'polaris.readonly.version'],
  ].map(([name, change, want]) => [name, async () => {
    const app = await serve()
    assert.equal((await app.press(WRITE, true)).status, 200)
    app.write(DAY, untick('動画の構成')(app.read(DAY)))
    savedAgo(app, DAY)
    const pressed = app.press(WRITE, true)
    await nap(500)
    assert.equal(app.marks('動画の構成'), '__')
    change(app)
    const { status, body } = await pressed
    assert.deepEqual([status, body.key, app.marks('動画の構成')], [409, want, '__'])
  }]))
})

test('Obsidian の保存でノートが一瞬空になった所に当たっても、できたと答えたら、今日のノートの2行にも印がある', { concurrency: true }, async (t) => {
  await together(t, [['1行目を書く前', '__'], ['2行目を書く前', 'x_']].map(([name, marks]) => [name, async () => {
    const app = await serve()
    if (marks === 'x_') savedAgo(app, DAY, 700) // 1行目はすぐ書き、2行目は次の保存まで1秒より長く待つ
    const pressed = marks === '__' ? null : app.press(WRITE, true)
    if (pressed) {
      await until(() => app.marks('動画の構成') === marks)
      await nap(1200)
      assert.equal(app.marks('動画の構成'), marks)
    }
    const day = path.join(app.root, DAY)
    const { statSync } = fs
    let armed = true
    const stat = mock.method(fs, 'statSync', (file, ...rest) => {
      const result = statSync(file, ...rest)
      if (armed && file === day && new Error().stack.includes('settled-write')) {
        armed = false
        const text = fs.readFileSync(day, 'utf8')
        fs.writeFileSync(day, '')
        setTimeout(() => fs.writeFileSync(day, `${text}打った`), 5)
      }
      return result
    })
    t.after(() => stat.mock.restore())
    assert.deepEqual((await (pressed ?? app.press(WRITE, true))).body, { done: true })
    assert.equal(armed, false)
    assert.deepEqual([app.marks('動画の構成'), app.read(DAY).endsWith('打った')], ['xx', true])
  }]))
})

// 今日のノートを、次に1回だけ空で読ませる。from は、数え始めるきっかけ：'read'（すぐ次）か 'rename'（次に NoteDock が書いたあと）。
function blankOnce(t, app, from) {
  const day = path.join(app.root, DAY)
  const { readFileSync, renameSync } = fs
  let armed = from === 'read'
  const read = mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (!armed || file !== day) return readFileSync(file, ...rest)
    armed = false
    return Buffer.alloc(0)
  })
  const rename = mock.method(fs, 'renameSync', (a, b) => {
    renameSync(a, b)
    if (from === 'rename' && b === day) {
      from = ''
      armed = true
    }
  })
  t.after(() => {
    read.mock.restore()
    rename.mock.restore()
  })
}

test('画面の保存が、ノートの一瞬空になった所に当たっても、付けた・外したチェックと、待っている書き込みは失われない', async (t) => {
  const tickAll = (text) => text.replaceAll('[ ] [[動画の構成', '[x] [[動画の構成').replace(/\[ \] (20:00 .*動画の構成)/, '[x] $1')
  const put = async (app, change) => {
    const url = `/api/note?path=${encodeURIComponent(DAY)}`
    const note = (await app.request('GET', url)).body
    return () => app.request('PUT', url, { text: change(note.text), baseHash: note.hash, today: TODAY })
  }
  for (const [name, before, change, want] of [['付ける', false, tickAll, ['完了', 'xx']], ['外す', true, untick('動画の構成'), ['これから', '__']]]) {
    await t.test(name, async (t) => {
      const app = await serve()
      if (before) assert.equal((await app.press(WRITE, true)).status, 200)
      const send = await put(app, change)
      blankOnce(t, app, 'read')
      // 空の中身を読んだら、保存できたとは答えない。画面は読み直して、もう一度保存する。
      const first = await send()
      if (first.status === 409) assert.equal((await send()).status, 200)
      await until(() => app.state(WRITE) === want[0])
      await nap(1800)
      assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], want)
    })
    await t.test(`${name}：保存したすぐあとに空になる`, async (t) => {
      const app = await serve()
      if (before) assert.equal((await app.press(WRITE, true)).status, 200)
      const send = await put(app, change)
      blankOnce(t, app, 'rename')
      assert.equal((await send()).status, 200)
      await until(() => app.state(WRITE) === want[0])
    })
  }
  await t.test('仕事の書き込みを待っているあいだに、ほかの所を書いて保存する', async (t) => {
    const app = await serve()
    const pressed = app.press(WRITE, true)
    await until(() => app.marks('動画の構成') === 'x_')
    const send = await put(app, (text) => `${text}追記`)
    blankOnce(t, app, 'read')
    await send()
    assert.deepEqual((await pressed).body, { done: true })
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['完了', 'xx'])
  })
})

// 今日のノートの行だけにチェックが残り、仕事が未完了のままにならないこと。half は、保存の途中に見える中身。
test('今日のノートを画面から保存したとき、仕事のノートがほかのアプリの保存の途中でも、仕事に写る', { concurrency: true }, async (t) => {
  const tickAll = (text) => text.replaceAll('[ ] [[動画の構成', '[x] [[動画の構成').replace(/\[ \] (20:00 .*動画の構成)/, '[x] $1')
  const blink = (app, half, ms) => {
    const old = app.read(WRITE)
    app.write(WRITE, half)
    setTimeout(() => app.write(WRITE, `${old}打った`), ms)
  }
  const cases = []
  for (const [name, half] of [['空', ''], ['途中まで', '---\n作成日: 2027-01-01\n']]) {
    for (const ms of name === '空' ? [5, 60, 250, 500] : [5, 60, 250]) {
      for (const done of [true, false]) {
        cases.push([`${name}、${ms}ミリ秒、${done ? '付ける' : '外す'}`, async () => {
          const app = await serve()
          if (!done) assert.equal((await app.press(WRITE, true)).status, 200)
          const url = `/api/note?path=${encodeURIComponent(DAY)}`
          const note = (await app.request('GET', url)).body
          blink(app, half, ms)
          assert.equal((await app.request('PUT', url, { text: (done ? tickAll : untick('動画の構成'))(note.text), baseHash: note.hash, today: TODAY })).status, 200)
          await until(() => app.state(WRITE) === (done ? '完了' : 'これから'))
          await nap(1800)
          assert.deepEqual([app.state(WRITE), app.marks('動画の構成'), app.read(WRITE).endsWith('打った')], done ? ['完了', 'xx', true] : ['これから', '__', true])
          assert.deepEqual(await app.sync(), [])
        }])
      }
    }
  }
  await together(t, cases)
})

test('仕事のノートが、0.3秒より前から空のままでも、中身が戻れば仕事に写る', async () => {
  const app = await serve()
  const old = app.read(WRITE)
  app.write(WRITE, '')
  savedAgo(app, WRITE, 1000)
  assert.equal((await app.save(DAY, (text) => text.replaceAll('[ ] [[動画の構成', '[x] [[動画の構成').replace(/\[ \] (20:00 .*動画の構成)/, '[x] $1'))).status, 200)
  // 保存の答えは、中身が戻るのを待たずに返る。
  await nap(400)
  app.write(WRITE, old)
  await until(() => app.state(WRITE) === '完了')
  assert.equal(app.marks('動画の構成'), 'xx')
})

test('仕事のノートの保存が終わるのを待っているあいだに、行を外す・仕事を押すと、あとの操作にそろう', { concurrency: true }, async (t) => {
  const start = async () => {
    const app = await serve()
    const old = app.read(WRITE)
    const [url, tick] = [`/api/note?path=${encodeURIComponent(DAY)}`, (text) => text.replace('- [ ] [[動画の構成を書く]]', '- [x] [[動画の構成を書く]]')]
    const note = (await app.request('GET', url)).body
    app.write(WRITE, '')
    setTimeout(() => app.write(WRITE, old), 100)
    assert.equal((await app.request('PUT', url, { text: tick(note.text), baseHash: note.hash, today: TODAY })).status, 200)
    return app
  }
  await together(t, [['行を外して保存する', async () => {
    const app = await start()
    assert.equal((await app.save(DAY, untick('動画の構成'))).status, 200)
    await nap(3500)
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '__'])
  }], ['仕事を外す', async () => {
    const app = await start()
    await nap(150)
    assert.deepEqual((await app.press(WRITE, false)).body, { done: false })
    await nap(3500)
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成')], ['これから', '__'])
  }], ['チェックを外して保存し、続けてほかの所を保存する', async () => {
    const app = await serve()
    assert.equal((await app.press(WRITE, true)).status, 200)
    const old = app.read(WRITE)
    app.write(WRITE, '')
    assert.equal((await app.save(DAY, untick('動画の構成'))).status, 200)
    app.write(WRITE, old)
    assert.equal((await app.save(DAY, (text) => `${text}追記`)).status, 200)
    await nap(3000)
    assert.deepEqual([app.state(WRITE), app.marks('動画の構成'), app.read(DAY).endsWith('追記')], ['これから', '__', true])
  }], ['見直すときに、今日のノートも保存の途中', async () => {
    const app = await start()
    const day = app.read(DAY)
    await nap(200)
    app.write(DAY, '')
    setTimeout(() => app.write(DAY, day), 250)
    await until(() => app.state(WRITE) === '完了')
  }], ['連動をオフにする', async () => {
    const app = await start()
    fs.writeFileSync(path.join(app.vaultDir, 'settings.json'), JSON.stringify({ polaris: { link: false } }))
    await nap(3500)
    assert.equal(app.state(WRITE), 'これから')
  }]])
})

test('ずっと空のままの仕事のノートには、行を付けて保存しても書かない', async () => {
  const app = await serve()
  app.write(WRITE, '')
  savedAgo(app, WRITE, 60_000)
  assert.equal((await app.save(DAY, (text) => text.replace('- [ ] [[動画の構成を書く]]', '- [x] [[動画の構成を書く]]'))).status, 200)
  await nap(2500)
  assert.deepEqual([app.read(WRITE), app.marks('動画の構成')], ['', 'x_'])
})
