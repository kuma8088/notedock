// Claude アプリの開き直し（0.1.19）の受け口と、プログラムの起動のしかた。アプリは調べず、起動は必ず代役にする。
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { LOOK_SCRIPT, RESTART_SCRIPT, WINDOW_TEXT, quote } from '../server/restart.mjs'
import { binFile, targetOf } from '../server/update.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

const V = '9.9.9'
const BODY = 'new server'
const APP = { count: 1, pid: 4242, path: '/Applications/Practice App.app', startedAt: 1 }

// 起動の代役を必ず入れる。launched に、渡された相手と言語が残る。
async function serve({ app = APP, look = app, noToken = false, onLaunch = () => {}, onLook = () => {} } = {}) {
  const root = makeTempDir('restart-root-')
  const stateDir = makeTempDir('restart-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const release = path.join(makeTempDir('restart-curl-'), 'release.ts')
  const publish = (version) => fs.writeFileSync(release, releaseText(version))
  publish(V)
  const launched = []
  let looks = 0
  const server = createApp({
    root,
    stateDir,
    vaultDir,
    noToken,
    backupDir: path.join(stateDir, 'backups'),
    updateOptions: { platform: 'darwin', arch: 'arm64', curl: [process.execPath, '-e', 'process.stdout.write(require("fs").readFileSync(process.argv[1]))', release], lookApp: async () => app },
    restartOptions: { look: async () => (looks++, await onLook(), look), launch: (...args) => { onLaunch(); launched.push(args) } },
  })
  const http = closeOnExit(await server.listen(0))
  const base = `http://127.0.0.1:${http.address().port}`
  const token = noToken ? null : JSON.parse(fs.readFileSync(path.join(vaultDir, 'server.json'), 'utf8')).token
  const restart = async ({ body = { language: 'ja', version: V }, headers = {}, auth = true } = {}) => {
    const res = await fetch(`${base}/api/restart-app`, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'x-note-editor': '1', ...(auth && token ? { 'x-note-token': token } : {}), ...headers } })
    return [res.status, (await res.json()).error]
  }
  // ほかのサーバーが置いたことにする。大きさが合えば、ダウンロード済みになる。
  const place = async (time) => {
    await server.updater.check()
    const bin = binFile(stateDir, V, 'darwin')
    fs.mkdirSync(path.dirname(bin), { recursive: true })
    fs.writeFileSync(bin, BODY)
    if (time) fs.utimesSync(bin, time, time)
    server.updater.status()
    await new Promise((resolve) => setTimeout(resolve, 20))
    return server.updater.status().stage
  }
  return { server, http, launched, restart, place, publish, bin: binFile(stateDir, V, 'darwin'), looks: () => looks, record: path.join(stateDir, 'update-restart.json') }
}

// curl の代役が返す一覧。
function releaseText(version) {
  const target = targetOf('darwin', 'arm64')
  return `export const VERSION = "${version}"\nexport const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v${version}/"\nexport const ASSETS = {\n  "${target}": { file: "notedock-server-${target}", size: ${BODY.length}, sha256: "${'0'.repeat(64)}" },\n}\n`
}

test('受け口：ダウンロード済みの新しい版があれば、調べ直した相手で1回だけ起動する。画面の文字は渡らない', async () => {
  const { http, launched, restart, place } = await serve({ look: { ...APP, pid: 5555 } })
  assert.equal(await place(), 'ready')
  assert.deepEqual(await restart({ body: { language: 'ja', version: V, pid: 1, path: '/evil', id: 'x' } }), [202, undefined])
  assert.deepEqual(launched, [[{ ...APP, pid: 5555 }, 'ja']])
  for (const language of ['en', '; rm', undefined]) await restart({ body: { language, version: V } })
  assert.deepEqual(launched.slice(1).map((args) => args[1]), ['en', 'en', 'en'])
  http.close()
})

test('受け口：起動する前に、頼んだ版を記録する。断ったときは記録しない。記録できなくても起動する', async () => {
  const seen = []
  const x = await serve({ onLaunch: () => seen.push(JSON.parse(fs.readFileSync(x.record, 'utf8'))) })
  await x.restart()
  assert.equal(await x.place(), 'ready')
  await x.restart({ auth: false })
  assert.equal(fs.existsSync(x.record), false)
  assert.equal((await x.restart())[0], 202)
  assert.deepEqual(seen, [{ version: V, size: BODY.length }])
  x.http.close()
  const none = await serve({ look: { count: 2, startedAt: null } })
  assert.equal(await none.place(), 'ready')
  assert.deepEqual(await none.restart(), [409, 'app'])
  assert.equal(fs.existsSync(none.record), false)
  none.http.close()
  const stuck = await serve()
  assert.equal(await stuck.place(), 'ready')
  fs.mkdirSync(path.join(stuck.record, 'x'), { recursive: true })
  assert.equal((await stuck.restart())[0], 202)
  assert.equal(stuck.launched.length, 1)
  stuck.http.close()
})

test('受け口：開き直しても入らなかったとき（notArrived）は動き、開き直した直後（settling）は断る', async () => {
  const startedAt = Date.now() - 200_000
  const old = await serve({ app: { ...APP, startedAt } })
  assert.equal(await old.place(new Date(startedAt - 1000)), 'notArrived')
  assert.deepEqual(await old.restart(), [202, undefined])
  assert.equal(old.launched.length, 1)
  old.http.close()
  const fresh = await serve({ app: { ...APP, startedAt: Date.now() + 60_000 } })
  assert.equal(await fresh.place(), 'settling')
  assert.deepEqual(await fresh.restart(), [409, 'no update'])
  assert.deepEqual(fresh.launched, [])
  fresh.http.close()
})

test('受け口：新しい版がない、まだダウンロードしていない、アプリが1つに決まらないときは断る', async () => {
  const none = await serve()
  assert.deepEqual(await none.restart(), [409, 'no update'])
  await none.server.updater.check()
  assert.equal(none.server.updater.status().stage, 'available')
  assert.deepEqual(await none.restart(), [409, 'no update'])
  assert.equal(none.looks(), 0)
  none.http.close()
  for (const look of [{ count: 0, startedAt: null }, { count: 2, startedAt: null }, null]) {
    const x = await serve({ look })
    assert.equal(await x.place(), 'ready')
    assert.deepEqual(await x.restart(), [409, 'app'], JSON.stringify(look))
    assert.deepEqual(x.launched, [])
    x.http.close()
  }
  assert.deepEqual(none.launched, [])
})

test('受け口：画面が確認した版と違えば断り、アプリを調べない', async () => {
  const x = await serve()
  assert.equal(await x.place(), 'ready')
  for (const body of [{ version: '9.9.8' }, { version: [V] }, { language: 'ja' }, {}, null, 'not json']) assert.deepEqual(await x.restart({ body }), [409, 'no update'], JSON.stringify(body))
  assert.deepEqual([x.launched, x.looks(), fs.existsSync(x.record)], [[], 0, false])
  x.http.close()
})

test('受け口：アプリを調べているあいだに、次の版が見つかるか、置いたファイルがなくなったら、記録も起動もしない', async () => {
  const next = await serve({ onLook: async () => {
    next.publish('9.9.10')
    await next.server.updater.check()
  } })
  assert.equal(await next.place(), 'ready')
  assert.deepEqual(await next.restart(), [409, 'no update'])
  assert.deepEqual([next.launched, next.looks(), fs.existsSync(next.record)], [[], 1, false])
  next.http.close()
  // 同じ版を確認し直しただけなら続ける。次の版もダウンロード済みなら、確認した版ではないので断る。
  const same = await serve({ onLook: () => same.server.updater.check() })
  assert.equal(await same.place(), 'ready')
  assert.equal((await same.restart())[0], 202)
  same.http.close()
  const both = await serve({ onLook: async () => {
    both.publish('9.9.10')
    const bin = both.bin.replace(V, '9.9.10')
    fs.mkdirSync(path.dirname(bin), { recursive: true })
    fs.writeFileSync(bin, BODY)
    await both.server.updater.check()
  } })
  assert.equal(await both.place(), 'ready')
  assert.deepEqual(await both.restart(), [409, 'no update'])
  assert.deepEqual(both.launched, [])
  both.http.close()
  const gone = await serve({ onLook: () => fs.rmSync(gone.bin) })
  assert.equal(await gone.place(), 'ready')
  assert.deepEqual(await gone.restart(), [409, 'no update'])
  assert.deepEqual(gone.launched, [])
  gone.http.close()
})

test('受け口：合言葉なし・ほかのサイト・印のない要求を断る', async () => {
  const { http, launched, restart, place, looks } = await serve()
  assert.equal(await place(), 'ready')
  assert.equal((await restart({ auth: false }))[0], 401)
  assert.equal((await restart({ headers: { origin: 'https://example.com' } }))[0], 403)
  assert.equal((await restart({ headers: { 'sec-fetch-site': 'cross-site' } }))[0], 403)
  assert.equal((await restart({ headers: { 'x-note-editor': '0' } }))[0], 403)
  assert.deepEqual([launched, looks()], [[], 0])
  http.close()
})

test('受け口：合言葉なしのサーバー（--no-token）は断る', async () => {
  const { http, launched, restart, place } = await serve({ noToken: true })
  assert.equal(await place(), 'ready')
  assert.deepEqual(await restart(), [403, 'no-token'])
  assert.deepEqual(launched, [])
  http.close()
})

test('quote：空白・一重引用符・$ の入った場所を、シェルがそのまま1つの引数として読む', { skip: process.platform === 'win32' }, async () => {
  const { execFileSync } = await import('node:child_process')
  for (const text of ["/A b/It's $HOME `id` \"x\" \\ ; & |.app", "''", '日本語 のアプリ.app']) assert.equal(execFileSync('/bin/sh', ['-c', `printf %s ${quote(text)}`], { encoding: 'utf8' }), text)
  assert.ok(RESTART_SCRIPT.includes(`const quote = ${quote}`))
})

test('プログラム：相手は書いてある Claude アプリだけで、目印はプログラムの1行目に1回だけ書いてある', () => {
  for (const script of [LOOK_SCRIPT, RESTART_SCRIPT]) assert.deepEqual(script.match(/com\.[\w.]+/g), ['com.anthropic.claudefordesktop'])
  assert.ok(RESTART_SCRIPT.startsWith('// notedock-restart\n'))
  assert.equal(RESTART_SCRIPT.split('notedock-restart').length, 2, '途中にもあると、pgrep を動かすシェルまで数えてしまう')
  assert.deepEqual(Object.values(WINDOW_TEXT).map((texts) => texts.length), [4, 4])
})

test('起動：シェルに切り離して渡し、環境変数を絞る。文とパスは引数で渡す', async (t) => {
  const calls = []
  const cp = (await import('node:module')).createRequire(import.meta.url)('node:child_process')
  t.mock.method(cp, 'spawn', (...args) => {
    calls.push(args)
    return Object.assign(new EventEmitter(), { unref() {} })
  })
  const { syncBuiltinESMExports } = await import('node:module')
  syncBuiltinESMExports()
  try {
    process.env.CLAUDECODE = '1'
    const { launchRestart } = await import('../server/restart.mjs')
    launchRestart({ pid: 7, path: "/A b/It's.app" }, 'ja')
    launchRestart({ pid: 7, path: '/x.app' }, 'en')
  } finally {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
  const [[cmd, args, options], [, english]] = calls
  assert.equal(cmd, '/bin/sh')
  assert.deepEqual(args, ['-c', '/usr/bin/osascript -l JavaScript "$@" </dev/null >/dev/null 2>&1 &', 'sh', '-e', RESTART_SCRIPT, '7', "/A b/It's.app", ...WINDOW_TEXT.ja])
  assert.deepEqual(english.slice(-4), WINDOW_TEXT.en)
  assert.deepEqual([options.detached, options.stdio, options.env.PATH], [true, 'ignore', '/usr/bin:/bin:/usr/sbin:/sbin'])
  const allowed = new Set(['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'SSH_AUTH_SOCK'])
  assert.deepEqual(Object.keys(options.env).filter((name) => !allowed.has(name)), [])
})
