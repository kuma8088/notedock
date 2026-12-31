// ほかのアプリで打っている途中でも残る書き方（server/settled-write.mjs）。時計を止めて、書く時刻と順番を決まったとおりに試す。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { mock, test } from 'node:test'

import { createSettledWriter } from '../server/settled-write.mjs'
import { makeTempDir } from './tmp.mjs'

const REL = '今日.md'
const TEXT = '選択\n- [ ] 仕事\n- [ ] 別\n予定\n- [ ] 9:00 仕事\n記録\n- '
const DONE = '選択\n- [x] 仕事\n- [ ] 別\n予定\n- [x] 9:00 仕事\n記録\n- '
const tick = (name, done = true) => (text) => text.split('\n').map((line) => (line.endsWith(name) && line.startsWith('- [') ? line.replace(/\[.\]/, done ? '[x]' : '[ ]') : line)).join('\n')
const { renameSync, writeFileSync } = fs

// files のノートを置いた Vault。at(ミリ秒) は、置いてからその時刻まで進める。writes は NoteDock の書き込み [{ t, text }]。
function setup(t, text = TEXT, { quiet = 60_000 } = {}) {
  const root = fs.realpathSync(makeTempDir('settled-'))
  const file = path.join(root, REL)
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_800_000_000_000 })
  const zero = Date.now()
  const stamp = (ms) => fs.utimesSync(file, ms / 1000, ms / 1000)
  writeFileSync(file, text)
  stamp(zero - quiet)
  const writes = []
  const renames = mock.method(fs, 'renameSync', (from, to) => {
    renameSync(from, to)
    writes.push({ t: Date.now() - zero, text: fs.readFileSync(to, 'utf8') })
    stamp(Date.now())
  })
  t.after(() => {
    renames.mock.restore()
    mock.timers.reset()
  })
  const none = () => {}
  const writer = createSettledWriter(root, { backups: { firstOfDay: none, save: none, snapshot: none } })
  const app = {
    root, writer, writes,
    read: () => fs.readFileSync(file, 'utf8'),
    // ほかのアプリの書き込み。change は、今の中身を受け取る（Obsidian は読み直さないので、文字をそのまま渡すこともある）。
    other(change) {
      writeFileSync(file, typeof change === 'function' ? change(app.read()) : change)
      stamp(Date.now())
    },
    // 1ミリ秒ずつ進め、約束の続きも動かす。
    async at(ms) {
      while (Date.now() - zero < ms) {
        mock.timers.tick(Math.min(10, ms - (Date.now() - zero)))
        await null
      }
    },
    write(change = tick('仕事'), options = { key: '仕事' }) {
      const got = {}
      const { written, settled } = writer.write(REL, change, options)
      written.then((result) => { got.written = [result, Date.now() - zero] })
      settled.then((result) => { got.settled = [result, Date.now() - zero] })
      return got
    },
  }
  return app
}
const lines = (before, after) => after.split('\n').filter((line, i) => line !== before.split('\n')[i])

test('だれも書いていないノート：1行目はすぐ書き、2行目は0.5秒あけて別に書く。1回で変わるのは1行だけ。最後に書いてから1秒見て終わる', async (t) => {
  const app = setup(t)
  const got = app.write()
  assert.deepEqual(app.writes.map(({ t: at }) => at), [0], '頼んだその場で書く')
  await app.at(3000)
  assert.deepEqual(app.writes.map(({ t: at }) => at), [0, 500])
  let before = TEXT
  for (const { text } of app.writes) {
    assert.equal(lines(before, text).length, 1)
    before = text
  }
  assert.equal(app.read(), DONE)
  assert.deepEqual([got.written[0], got.settled], ['ok', ['ok', 1500]])
  assert.equal(app.writer.has(REL), false)
})

test('もうその中身なら書かない。行が増える書き込みは1回で書く', async (t) => {
  const app = setup(t)
  const add = (text) => (text.includes('新しい') ? text : text.replace('- [ ] 別\n', '- [ ] 別\n- [ ] 新しい\n'))
  app.write(add, { key: '足す' })
  assert.equal(app.writes.length, 1)
  await app.at(2000)
  const got = app.write(add, { key: '足す' })
  await null
  assert.deepEqual([app.writes.length, got.settled], [1, ['ok', 2000]])
})

test('書いた 0.05 秒後と 0.3 秒後に、古い中身と打ちかけの文字で上書きされても、両方が残る', async (t) => {
  for (const [first, delay] of [[0, 50], [0, 300], [500, 50], [500, 300], [500, 900]]) {
    await t.test(`${first}ミリ秒の書き込みの${delay}ミリ秒後`, async (t) => {
      const app = setup(t)
      const got = app.write()
      await app.at(first + delay)
      app.other(`${TEXT}打ちかけ`) // Obsidian は、読み直さずに画面の中身で全部を書く
      await app.at(6000)
      assert.equal(app.read(), `${DONE}打ちかけ`)
      assert.equal(got.settled[0], 'ok')
      // 上書きの直後 0.3 秒は書かない。
      assert.ok(app.writes.every(({ t: at }) => at <= first + delay || at >= first + delay + 300), JSON.stringify(app.writes.map(({ t: at }) => at)))
    })
  }
})

test('ほかのアプリが2秒ごとに保存しているあいだは、保存の 0.3〜1 秒後にだけ書く', async (t) => {
  for (const pressed of [100, 700, 1100, 1500, 1990]) {
    await t.test(`保存の${pressed}ミリ秒後に押す`, async (t) => {
      const app = setup(t)
      const got = {}
      const typing = (async () => {
        for (let i = 1; i <= 6; i++) {
          await app.at(i * 2000)
          app.other((text) => `${text}字`)
          if (i === 1) {
            await app.at(2000 + pressed)
            Object.assign(got, { out: app.write() })
          }
        }
      })()
      await typing
      await app.at(14_000)
      assert.deepEqual([app.read(), got.out.settled[0]], [`${DONE}字字字字字字`, 'ok'])
      for (const { t: at } of app.writes) assert.ok(at % 2000 >= 300 && at % 2000 <= 1050, `${at}`)
    })
  }
})

test('打っている途中かもしれないとき、次の保存が来なければ、最後の保存から2.5秒で待つのをやめて書く', async (t) => {
  const app = setup(t, TEXT, { quiet: 1500 })
  app.write()
  await app.at(900)
  assert.equal(app.writes.length, 0)
  await app.at(1100)
  assert.equal(app.writes.length, 1)
})

// Obsidian は、画面を離れるとすぐ保存し、戻って打ち始めると、その2秒後に最初の自動の保存をする。NoteDock の書き込みに気づいて読むまでに
// 0.2秒ほどかかり、その間に自動の保存が始まると、読んだ古い中身が画面に入って、打った文字が欠けたり、順番が入れ替わったりする。
test('Obsidian で打つ → 離れて保存される → NoteDock で押す → 戻って打つ：打ち直して最初の自動の保存と、書き込みが重ならない', async (t) => {
  const hits = []
  for (const gap of [100, 500, 900, 1050, 1200, 1500, 1800, 2200, 2600, 2900, 3500]) {
    await t.test(`保存の${gap}ミリ秒後に押す`, async (t) => {
      for (let back = 400; back <= 2400; back += 100) {
        await t.test(`押した${back}ミリ秒後に打ち始める`, async (t) => {
          const app = setup(t, TEXT, { quiet: gap })
          app.write()
          const save = back + 2000
          await app.at(save)
          app.other((text) => `${text}打った`)
          await app.at(save + 4000)
          for (const { t: at } of app.writes) if (at <= save && save - at < 200) hits.push(`${gap}/${back}`)
          assert.equal(app.read(), `${DONE}打った`)
        })
      }
    })
  }
  assert.deepEqual(hits, [])
})

test('NoteDock の画面からの保存は、ほかのアプリの書き込みと取り違えない。続けて書くときの間はあける', async (t) => {
  const app = setup(t)
  app.other(`${TEXT}画面で打った`)
  app.writer.saved(REL, TEXT, `${TEXT}画面で打った`)
  app.write()
  assert.equal(app.writes.length, 0)
  await app.at(500)
  assert.equal(app.writes.length, 1)
  await app.at(3000)
  // 1〜3秒前に画面から保存していても、待たない。
  const before = app.read()
  app.other(`${before}続き`)
  app.writer.saved(REL, before, app.read())
  await app.at(4500)
  app.write(tick('仕事', false))
  assert.equal(app.writes.length, 3)
})

test('上書きが続いたら、3回書き直して止め、理由を返す', async (t) => {
  const app = setup(t, TEXT.replace('- [ ] 9:00 仕事\n', ''))
  const got = app.write()
  let seen = 0
  while (!got.settled) {
    await app.at((app.now = (app.now ?? 0) + 10))
    if (app.writes.length > seen) {
      seen = app.writes.length
      await app.at((app.now += 20))
      app.other(tick('仕事', false))
    }
    assert.ok(app.now < 20_000)
  }
  assert.deepEqual([app.writes.length, got.settled[0]], [4, 'busy'], '初めの1回と、書き直しの3回')
})

test('保存の途中で一瞬だけ空になったファイルを読んでも、直す所がないと取り違えない', async (t) => {
  const app = setup(t)
  await app.at(1000)
  app.other('')
  const got = app.write()
  await app.at(1004)
  app.other(`${TEXT}打った`)
  await app.at(5000)
  assert.deepEqual([app.read(), got.settled[0]], [`${DONE}打った`, 'ok'])
  // 見ている途中に空になったとき。
  app.write(tick('仕事', false))
  await app.at(5600)
  app.other('')
  await app.at(5650)
  app.other(`${TEXT}打った続き`)
  await app.at(9000)
  assert.equal(app.read(), `${TEXT}打った続き`)
})

test('1行目と2行目のあいだに、ほかの所が書き換わっても、両方が残る', async (t) => {
  const app = setup(t)
  app.write()
  await app.at(200)
  app.other((text) => text.replace('選択\n', '選択\n足した行\n'))
  await app.at(4000)
  assert.equal(app.read(), DONE.replace('選択\n', '選択\n足した行\n'))
})

test('途中で反対に押したら、前の分をやめて、あとの分だけを書く。別の仕事は、両方が書かれる', async (t) => {
  const app = setup(t)
  const first = app.write()
  await app.at(200)
  const second = app.write(tick('仕事', false))
  const other = app.write(tick('別'), { key: '別' })
  await app.at(4000)
  assert.equal(app.read(), TEXT.replace('- [ ] 別', '- [x] 別'))
  assert.deepEqual([first.settled[0], second.settled[0], other.settled[0]], ['dropped', 'ok', 'ok'])
})

test('画面で、書いた行を元に戻して保存したら、付け直さない。関係のない保存なら続ける', async (t) => {
  for (const undo of [true, false]) {
    await t.test(undo ? '元に戻した' : '関係のない保存', async (t) => {
      const app = setup(t)
      app.write()
      await app.at(200)
      const before = app.read()
      const after = undo ? tick('仕事', false)(before) : `${before}続き`
      app.other(after)
      const dropped = app.writer.saved(REL, before, after)
      await app.at(4000)
      assert.deepEqual([dropped.map(({ key }) => key), app.read()], undo ? [['仕事'], TEXT] : [[], `${DONE}続き`])
    })
  }
})

test('組で替えるプロパティは、行の数が同じでも、まとめて書く', async (t) => {
  // 1行目だけを替えると「もう完了」と読めて、2行目が残る。
  const app = setup(t, 'status: 進行中\nbefore: 保留\n')
  const got = app.write((text) => (text.startsWith('status: 完了') ? text : text.replace(/status: (.*)\nbefore: .*/, 'status: 完了\nbefore: $1')))
  await app.at(2000)
  assert.deepEqual([app.writes.length, app.read(), got.settled[0]], [1, 'status: 完了\nbefore: 進行中\n', 'ok'])
})

test('先に書くもの（after）が書き終わるまで待つ。書けなければ、こちらも書かない', async (t) => {
  for (const [problem, state, text] of [[() => null, 'ok', 'a\n次\n'], [() => 'だめ', 'skipped', 'a\n']]) {
    await t.test(state, async (t) => {
      const app = setup(t, 'a\n', { quiet: 1500 })
      fs.writeFileSync(path.join(app.root, '次.md'), 'a\n')
      const { job } = app.writer.write(REL, (text) => text.replace('a', 'b'), { key: 'k', problem })
      let result
      app.writer.write('次.md', (text) => (text.includes('次') ? text : `${text}次\n`), { key: 'k', after: job }).settled.then((value) => { result = value })
      await app.at(900)
      assert.equal(fs.readFileSync(path.join(app.root, '次.md'), 'utf8'), 'a\n', '1つ目は、最後の保存から2.5秒まで保存を待っている')
      await app.at(6000)
      assert.deepEqual([result, fs.readFileSync(path.join(app.root, '次.md'), 'utf8')], [state, text])
    })
  }
})

test('終わる前の flush は、待っている1つ目と、その続きも書く', async (t) => {
  const app = setup(t, 'a\n', { quiet: 1500 })
  fs.writeFileSync(path.join(app.root, '次.md'), 'a\n')
  const { job } = app.writer.write(REL, (text) => text.replace('a', 'b'), { key: 'k' })
  app.writer.write('次.md', (text) => text.replace('a', 'c'), { key: 'k', after: job })
  await app.at(300)
  assert.equal(app.read(), 'a\n')
  app.writer.flush()
  assert.deepEqual([app.read(), fs.readFileSync(path.join(app.root, '次.md'), 'utf8')], ['b\n', 'c\n'])
})

test('ほかのアプリが休まず書き続けて、読むことも書くこともできなければ、10秒であきらめて知らせる', async (t) => {
  const app = setup(t)
  app.other((text) => text)
  const got = app.write()
  for (let at = 200; at <= 12_000; at += 200) {
    await app.at(at)
    app.other((text) => `${text}字`)
  }
  assert.equal(got.settled[0], 'busy')
  assert.ok(got.settled[1] >= 10_000 && got.settled[1] <= 10_500, String(got.settled[1]))
  assert.deepEqual([app.writes.length, app.writer.has(REL)], [0, false])
})

test('書き換える文を作るときに投げても、サーバーを止めず、理由を返す', async (t) => {
  const app = setup(t)
  let broken = false
  const got = app.write((text) => { if (broken) throw new TypeError('見出しがない'); return tick('仕事')(text) })
  broken = true
  await app.at(1000)
  assert.equal(got.settled[0], 'failed')
})

test('終わる前の flush は、待たずに残りを全部書く', async (t) => {
  const app = setup(t)
  const got = app.write()
  app.writer.flush()
  await null
  assert.deepEqual([app.read(), got.settled[0], app.writer.has(REL)], [DONE, 'ok', false])
  await app.at(3000)
  assert.equal(app.writes.length, 2)
})

test('書けないとき：書き換えられない、理由がある、ノートがない', async (t) => {
  const app = setup(t)
  const locked = app.write(() => null, { key: 'a' })
  const wrong = app.write(tick('仕事'), { key: 'b', problem: () => 'recurring' })
  await null
  assert.deepEqual([locked.settled[0], wrong.settled[0], app.writes.length], ['locked', 'recurring', 0])
  const gone = app.write()
  await app.at(100)
  fs.rmSync(path.join(app.root, REL))
  await app.at(1000)
  assert.equal(gone.settled[0], 'gone')
})

test('書いたあと、ほかのアプリに元の文で上書きされ続けて10秒たったら、書けたとは答えない。残っていれば、書けたと答える', async (t) => {
  for (const [text, want] of [[TEXT, 'busy'], [DONE, 'ok']]) {
    await t.test(want, async (inner) => {
      const app = setup(inner)
      const got = app.write()
      await app.at(600)
      assert.equal(app.writes.length, 2)
      for (let ms = 700; ms < 13_000 && !got.settled; ms += 200) {
        app.other(text)
        await app.at(ms)
      }
      assert.equal(got.settled[0], want)
    })
  }
})

test('組で替えるもの（whole）は、1行ずつでも書ける並びでも、1回で全部書く', async (t) => {
  const app = setup(t)
  app.write(tick('仕事'), { key: '仕事', whole: true })
  await app.at(3000)
  assert.deepEqual(app.writes, [{ t: 0, text: DONE }])
})

test('10秒であきらめるとき、ノートが空に見えるか、書いた行がなければ、できたとは答えない', async (t) => {
  for (const [name, end, want] of [['空', '', 'busy'], ['仕事の行ごと消えた', '選択\n- [ ] 別\n記録\n- ', 'busy'], ['残っている', null, 'ok']]) {
    await t.test(name, async (t) => {
      const app = setup(t)
      const got = app.write()
      await app.at(600)
      assert.equal(app.read(), DONE)
      for (let ms = 700; ms <= 11_500; ms += 100) {
        await app.at(ms)
        app.other(end ?? ((text) => `${text}字`))
      }
      assert.equal(got.settled[0], want)
    })
  }
})

// ほかのアプリの保存は、ファイルを一度空にしてから書く。その間に読んだ空の中身で「書く行はない」と決めないこと。
// blink(app) を呼ぶと、次に NoteDock がファイルの印を見た直後に保存が始まって空になり、5ミリ秒後に、空になる前の中身と打った文字が入る。
// half を渡すと、空の代わりに、途中まで書かれた中身になる。
function blinker(t, app, half = '') {
  const { statSync } = fs
  let armed = false
  const stat = mock.method(fs, 'statSync', (file, ...rest) => {
    const result = statSync(file, ...rest)
    if (armed && String(file).endsWith(REL)) {
      armed = false
      const text = app.read()
      app.other(half)
      setTimeout(() => app.other(`${text}打った`), 5)
    }
    return result
  })
  t.after(() => stat.mock.restore())
  return () => { armed = true }
}

test('印を見てから読むまでに、ノートが一瞬空になっても、全部の行を書いてから「できた」と答える', async (t) => {
  for (const half of ['', '選択\n']) {
    await t.test(half ? '途中まで書かれた中身' : '空', async (t) => {
      const app = setup(t)
      blinker(t, app, half)()
      const got = app.write()
      await app.at(6000)
      assert.deepEqual([app.read(), got.settled[0]], [`${DONE}打った`, 'ok'])
    })
  }
})

// ほかのアプリの保存の0.7秒後に押すと、1行目はすぐ書き、2行目は次の保存まで1秒より長く待つ。
async function waitingForSecond(t) {
  const app = setup(t)
  app.other(`${TEXT}字`)
  await app.at(700)
  const got = app.write()
  await app.at(1900)
  assert.equal(app.read(), `${TEXT.replace('- [ ] 仕事', '- [x] 仕事')}字`, '1行目だけ')
  return { app, got }
}

test('2行目を待っているあいだに、印を見てから読むまでに空になっても、2行目を書いてから「できた」と答える', async (t) => {
  const { app, got } = await waitingForSecond(t)
  blinker(t, app)()
  await app.at(9000)
  assert.deepEqual([app.read(), got.settled[0]], [`${DONE}字打った`, 'ok'])
})

test('2行目を待っているあいだに画面から保存し、すぐあとにほかのアプリの保存で空になっても、2行目を書いてから「できた」と答える', async (t) => {
  const { app, got } = await waitingForSecond(t)
  const before = app.read()
  // 画面の保存が印を取る前に、ほかのアプリの保存が始まる。続けて3回。
  for (const at of [1900, 2120, 2240]) {
    await app.at(at)
    app.other('')
    app.writer.saved(REL, before, before)
    await app.at(at + 80)
    app.other(before)
  }
  await app.at(9000)
  assert.deepEqual([app.read(), got.settled[0]], [`${DONE}字`, 'ok'])
})

test('NoteDock を閉じるときに、ノートが一瞬空に見えても、書けたことにしない', async (t) => {
  const app = setup(t, TEXT, { quiet: 1500 })
  const got = app.write()
  app.other('')
  app.writer.flush()
  await null
  assert.equal(got.settled[0], 'busy')
})

test('もともと空のノートは、更新日時が先の日付でも、0.3秒見てから決める。更新日時が前にずれていても、一瞬空になっただけなら書く', async (t) => {
  const file = (app) => path.join(app.root, REL)
  await t.test('空のまま', async (t) => {
    const app = setup(t, '')
    fs.utimesSync(file(app), Date.now() / 1000 + 3600, Date.now() / 1000 + 3600)
    const got = app.write()
    await app.at(1000)
    assert.deepEqual([got.settled[0], app.writes.length], ['ok', 0])
  })
  await t.test('一瞬空', async (t) => {
    const app = setup(t, '')
    fs.utimesSync(file(app), Date.now() / 1000 - 60, Date.now() / 1000 - 60)
    const got = app.write()
    await app.at(100)
    app.other(TEXT)
    await app.at(6000)
    assert.deepEqual([app.read(), got.settled[0]], [DONE, 'ok'])
  })
})

test('NoteDock を閉じるときに、1回目だけ空に見えても、外す行を取り違えない', async (t) => {
  const app = setup(t, DONE, { quiet: 1500 })
  // rowTicker と同じく、初めに渡された文で、外す行を決める。
  let rows = null
  const got = app.write((text) => {
    rows ??= text.split('\n').flatMap((line, i) => (/^- \[x\].*仕事$/.test(line) ? [i] : []))
    return text.split('\n').map((line, i) => (rows.includes(i) ? line.replace('[x]', '[ ]') : line)).join('\n')
  })
  rows = null
  const { readFileSync } = fs
  let armed = true
  const read = mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (!armed || !String(file).endsWith(REL)) return readFileSync(file, ...rest)
    armed = false
    return Buffer.alloc(0)
  })
  t.after(() => read.mock.restore())
  app.writer.flush()
  await null
  assert.deepEqual([app.read(), got.settled[0]], [TEXT, 'ok'])
})
