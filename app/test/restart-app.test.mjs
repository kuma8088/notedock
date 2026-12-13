// Claude アプリの開き直し（0.1.19）を、画面のない練習用のアプリを相手に、終了から開き直しまで通す。Mac の手元でだけ流す。
// 相手の ID、目印、待つ長さ、小さな窓、更新の部品は、プログラムの写しの中で代役に替える。本物の Claude アプリには何も送らない。
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { RESTART_SCRIPT, WINDOW_TEXT, launchRestart } from '../server/restart.mjs'
import { makeTempDir } from './tmp.mjs'

const here = (rel) => fileURLToPath(new URL(rel, import.meta.url))
const skip = process.platform !== 'darwin' || process.env.CI || !fs.existsSync('/usr/bin/clang') ? 'Mac の手元でだけ流す' : false
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(fn, label, ms = 25_000) {
  const end = Date.now() + ms
  for (;;) {
    const got = await fn()
    if (got) return got
    if (Date.now() > end) throw new Error(`待っても来ない: ${label}`)
    await wait(50)
  }
}
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

let built
const binary = () => {
  if (!built) {
    built = path.join(makeTempDir('practice-build-'), 'Practice')
    execFileSync('/usr/bin/clang', ['-fobjc-arc', '-framework', 'Cocoa', '-o', built, here('./fixtures/practice-app.m')])
  }
  return built
}

let count = 0
// 練習用のアプリを1つ作って開く。ID と目印は1つずつ違うので、同時に流しても混ざらない。
async function practice(t, { mode = 'now', answer = WINDOW_TEXT.ja[1] } = {}) {
  const dir = makeTempDir("practice app's $HOME-")
  const id = `test.notedock.practice${process.pid}n${++count}`
  const app = path.join(dir, 'Practice.app')
  fs.mkdirSync(path.join(app, 'Contents/MacOS'), { recursive: true })
  fs.copyFileSync(binary(), path.join(app, 'Contents/MacOS/Practice'))
  fs.writeFileSync(path.join(app, 'Contents/Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleExecutable</key><string>Practice</string><key>CFBundlePackageType</key><string>APPL</string><key>LSUIElement</key><true/></dict></plist>`)
  const file = (name) => path.join(dir, name)
  const lines = (name) => (fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8').trim().split('\n').filter(Boolean) : [])
  fs.writeFileSync(file('mode.txt'), mode)
  const starts = () => lines('app.log').filter((line) => line.includes(' launched '))
  const open = () => execFileSync('/usr/bin/open', [app], { env: { PATH: process.env.PATH, HOME: process.env.HOME } })
  open()
  await until(() => starts().length === 1, '練習用のアプリの起動')
  const pid = Number(starts()[0].split(' ')[0])
  const helpers = () => execFileSync('/bin/ps', ['-axo', 'pid,command'], { encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter((line) => line.includes(`// ${id}-restart`)).length
  t.after(async () => {
    // 開き直す役が残っているうちにアプリを止めると、また開く。先に終わりを待つ。
    if (alive(pid)) process.kill(pid, 'SIGKILL')
    await until(() => helpers() === 0, '開き直す役の終わり', 30_000)
    for (const line of starts()) {
      const one = Number(line.split(' ')[0])
      if (alive(one) && execFileSync('/bin/ps', ['-p', String(one), '-o', 'command='], { encoding: 'utf8' }).includes(app)) process.kill(one, 'SIGKILL')
    }
  })
  // プログラムの写し。替える所が1つでも見つからなければ止まる。
  const script = (changes = []) => {
    let text = RESTART_SCRIPT
    for (const [from, to] of [
      ['com.anthropic.claudefordesktop', id],
      ['// notedock-restart', `// ${id}-restart`],
      ["'[n]otedock-restart'", `'[t]${id.slice(1)}-restart'`],
      ["'/bin/launchctl list ' + ID + '.ShipIt'", `'/bin/cat ' + quote(${JSON.stringify(file('ship.txt'))})`],
      ['me.displayDialog(askText,', 'dialog(askText,'],
      ['me.displayDialog(failText,', 'dialog(failText,'],
      ...changes,
    ]) {
      assert.equal(text.split(from).length, 2, from)
      text = text.replace(from, () => to)
    }
    text += `\nfunction dialog(text, options) {
  const me = Application.currentApplication(); me.includeStandardAdditions = true
  me.doShellScript('echo ' + quote(text + '|' + options.buttons.join('|')) + ' >> ' + quote(${JSON.stringify(file('dialogs.txt'))}))
  $.NSThread.sleepForTimeInterval(2) // 人が選ぶまでの時間。すぐ答えると、新しい役が先に終わり、古い役も自分がいちばん新しいと見る
  return { buttonReturned: ${JSON.stringify(answer)} }
}\n`
    assert.ok(!text.includes('anthropic') && !text.includes('displayDialog'))
    return text
  }
  return {
    dir, app, pid, file, open, starts, script, helpers,
    press: (text, target = app) => launchRestart({ pid, path: target }, 'ja', text),
    dialogs: () => lines('dialogs.txt'),
    ended: () => until(() => helpers() === 0, '開き直す役の終わり', 40_000),
  }
}
const LATE = (ms) => ['> 120_000', `> ${ms}`]
const GIVE_UP = (ms) => ['> 3 * 3600_000', `> ${ms}`]
const SHIP_LIMIT = (ms) => ['< 60_000', `< ${ms}`]

test('練習用のアプリで、終了と開き直しを通す', { skip, concurrency: 4 }, async (t) => {
  binary()
  await Promise.all([
    t.test('すぐ終わる：開き直し、聞かない。チャットの環境変数は入らない', async (t) => {
      const before = process.env.CLAUDECODE
      process.env.CLAUDECODE = '1'
      const x = await practice(t)
      x.press(x.script())
      if (before === undefined) delete process.env.CLAUDECODE
      else process.env.CLAUDECODE = before
      await until(() => x.starts().length === 2, '開き直し')
      assert.equal(alive(x.pid), false)
      assert.doesNotMatch(x.starts()[1], /CLAUDE|ANTHROPIC/)
      await x.ended()
      assert.equal(x.starts().length, 2, '開いたあとは、もう開く指示を出さない')
      assert.deepEqual(x.dialogs(), [])
    }),
    t.test('番号が別のアプリのものなら、何も送らない', async (t) => {
      const other = await practice(t)
      const x = await practice(t)
      launchRestart({ pid: other.pid, path: x.app }, 'ja', x.script())
      await wait(3000)
      assert.equal(x.helpers(), 0)
      assert.deepEqual([alive(other.pid), alive(x.pid), other.starts().length, x.starts().length], [true, true, 1, 1])
    }),
    t.test('断られたら、上限で何もせずに終わる。そのあと自分で終了しても開かない', async (t) => {
      const x = await practice(t, { mode: 'cancel' })
      x.press(x.script([GIVE_UP(2000)]))
      await wait(1000)
      assert.equal(x.helpers(), 1)
      await x.ended()
      assert.equal(alive(x.pid), true)
      process.kill(x.pid, 'SIGKILL')
      await wait(3000)
      assert.equal(x.starts().length, 1)
    }),
    t.test('断ったあと、決めた時間の中で自分で終了すると、聞かずに1回開く', async (t) => {
      const x = await practice(t, { mode: 'cancel' })
      x.press(x.script())
      await wait(1500)
      process.kill(x.pid, 'SIGTERM')
      await until(() => x.starts().length === 2, '開き直し')
      assert.deepEqual(x.dialogs(), [])
    }),
    t.test('5秒後に終わる：終わってから開き直す', async (t) => {
      const x = await practice(t, { mode: 'later' })
      x.press(x.script())
      await wait(3000)
      assert.deepEqual([alive(x.pid), x.starts().length], [true, 1])
      await until(() => x.starts().length === 2, '開き直し')
      assert.deepEqual(x.dialogs(), [])
    }),
    t.test('決めた時間を過ぎて終わったら、聞いてから開く', async (t) => {
      const x = await practice(t, { mode: 'later' })
      x.press(x.script([LATE(3000)]))
      await until(() => x.starts().length === 2, '開き直し')
      assert.deepEqual(x.dialogs(), [[WINDOW_TEXT.ja[0], WINDOW_TEXT.ja[2], WINDOW_TEXT.ja[1]].join('|')])
    }),
    t.test('聞いて「開かない」なら開かない', async (t) => {
      const x = await practice(t, { mode: 'later', answer: WINDOW_TEXT.ja[2] })
      x.press(x.script([LATE(3000)]))
      await until(() => x.dialogs().length === 1, '窓')
      await x.ended()
      assert.equal(x.starts().length, 1)
    }),
    t.test('場所で開けなければ、名前で開く', async (t) => {
      const x = await practice(t)
      // 一時フォルダーのアプリは macOS に名前で覚えられず、open -b では開けない。渡された引数を確かめてから開く代役にする。
      const id = x.script().match(/const ID = '(.+)'/)[1]
      fs.writeFileSync(x.file('open.sh'), '[ "$1 $2" = "-b $ID" ] && exec /usr/bin/open "$(dirname "$0")/Practice.app"\n'.replace('$ID', id))
      x.press(x.script([["'/usr/bin/open -b ' + ID", `'/bin/sh ' + quote(${JSON.stringify(x.file('open.sh'))}) + ' -b ' + ID`]]), '/nowhere/Practice.app')
      await until(() => x.starts().length === 2, '開き直し')
      await x.ended()
      assert.deepEqual(x.dialogs(), [])
    }),
    t.test('3回とも開けなければ、窓で知らせる', async (t) => {
      const x = await practice(t)
      x.press(x.script([["'/usr/bin/open -b ' + ID", "'/usr/bin/open -b test.notedock.nothing'"]]), '/nowhere/Practice.app')
      await until(() => x.dialogs().length === 1, '窓')
      assert.deepEqual(x.dialogs(), [`${WINDOW_TEXT.ja[3]}|OK`])
      assert.equal(x.starts().length, 1)
    }),
    t.test('アプリの更新の途中では開かず、終わってから開く', async (t) => {
      const x = await practice(t)
      fs.writeFileSync(x.file('ship.txt'), '{\n\t"PID" = 1;\n}')
      x.press(x.script())
      await until(() => !alive(x.pid), '終了')
      await wait(4000)
      assert.equal(x.starts().length, 1)
      fs.rmSync(x.file('ship.txt'))
      await until(() => x.starts().length === 2, '開き直し')
    }),
    t.test('更新の部品が先に開いたら、開く指示を出さない', async (t) => {
      const x = await practice(t)
      fs.writeFileSync(x.file('ship.txt'), '"PID" = 1;')
      // 開く指示を出したら分かるように、開く代わりに記録する。
      x.press(x.script([["'/usr/bin/open ' + quote(path)", `'/usr/bin/touch ' + quote(${JSON.stringify(x.file('opened'))})`]]))
      await until(() => !alive(x.pid), '終了')
      x.open()
      await until(() => x.starts().length === 2, '更新の部品の代わりに開く')
      fs.rmSync(x.file('ship.txt'))
      await x.ended()
      assert.equal(fs.existsSync(x.file('opened')), false)
    }),
    t.test('更新が終わらなくても、上限で先へ進む', async (t) => {
      const x = await practice(t)
      fs.writeFileSync(x.file('ship.txt'), '"PID" = 1;')
      x.press(x.script([SHIP_LIMIT(2500)]))
      await until(() => !alive(x.pid), '終了')
      await wait(1000)
      assert.equal(x.starts().length, 1)
      await until(() => x.starts().length === 2, '開き直し')
    }),
    t.test('2回押したら、新しいほうだけが続ける。窓も1つ', async (t) => {
      const x = await practice(t, { mode: 'later', answer: WINDOW_TEXT.ja[2] })
      x.press(x.script([LATE(1000)]))
      await wait(1500)
      x.press(x.script([LATE(1000)]))
      await wait(1000)
      assert.equal(x.helpers(), 2)
      await x.ended()
      assert.equal(x.dialogs().length, 1)
      assert.equal(x.starts().length, 1)
    }),
    t.test('いちばん新しい番号を読めなくても、止まらずに開く', async (t) => {
      const x = await practice(t)
      x.press(x.script([['/usr/bin/pgrep -a -n -f', '/usr/bin/false']]))
      await until(() => x.starts().length === 2, '開き直し')
    }),
    t.test('起動した側のまとまりを強制的に止めても、開き直す', async (t) => {
      const x = await practice(t, { mode: 'later' })
      fs.writeFileSync(x.file('script.js'), x.script())
      const code = `const [, url, file, pid, app] = process.argv; const { launchRestart } = await import(url); const fs = await import('node:fs'); launchRestart({ pid: Number(pid), path: app }, 'ja', fs.readFileSync(file, 'utf8')); setInterval(() => {}, 1000)`
      const server = spawn(process.execPath, ['--input-type=module', '-e', code, new URL('../server/restart.mjs', import.meta.url).href, x.file('script.js'), String(x.pid), x.app], { detached: true, stdio: ['ignore', 'ignore', 'inherit'] })
      await until(() => x.helpers() === 1, '開き直す役')
      process.kill(-server.pid, 'SIGKILL')
      await until(() => x.starts().length === 2, '開き直し')
    }),
  ])
})
