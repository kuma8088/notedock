// 新しい版の確認とダウンロード（0.1.19）。GitHub には行かず、curl を代役（fixtures/fake-curl.mjs）に替えて動かす。
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { build } from 'esbuild'

import { createApp } from '../server/app.mjs'
import { canonicalRoot, vaultDirOf, vaultIdOf } from '../server/config.mjs'
import { RELEASE_URL, binFile, createUpdater, curlArgs, parseRelease, placeFile, placedStage, targetOf } from '../server/update.mjs'
import { closeOnExit, makeTempDir, stopOnExit } from './tmp.mjs'

const here = (rel) => fileURLToPath(new URL(rel, import.meta.url))
const V = '9.9.9'
const TARGETS = ['aarch64-apple-darwin', 'x86_64-apple-darwin', 'aarch64-pc-windows-msvc', 'x86_64-pc-windows-msvc']
const nameOf = (target) => `notedock-server-${target}${target.includes('windows') ? '.exe' : ''}`
const baseOf = (version) => `https://github.com/kuma8088/notedock/releases/download/server-v${version}/`
const MAC = { platform: 'darwin', arch: 'arm64' }
const BODY = 'x'.repeat(200_000)
const running = (startedAt) => async () => ({ count: 1, startedAt })

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function until(fn, label, ms = 15_000) {
  const end = Date.now() + ms
  for (;;) {
    const got = await fn()
    if (got) return got
    if (Date.now() > end) throw new Error(`待っても来ない: ${label}`)
    await wait(20)
  }
}

// 本物の write-release.mjs で、配布の一覧を作る。
function releaseText(version = V, body = BODY) {
  const dist = makeTempDir('upd-dist-')
  for (const target of TARGETS) fs.writeFileSync(path.join(dist, nameOf(target)), body)
  const out = path.join(dist, 'release.ts')
  const made = spawnSync(process.execPath, [here('../scripts/write-release.mjs'), '--version', version, '--base-url', baseOf(version), '--dist', dist, '--out', out], { encoding: 'utf8' })
  assert.equal(made.status, 0, made.stderr)
  return { dist, text: fs.readFileSync(out, 'utf8') }
}

// GitHub の代役。routes を書き換えると、次の curl から変わる。
function github({ version = V, body = BODY } = {}) {
  const dir = makeTempDir('upd-curl-')
  const { dist, text } = releaseText(version, body)
  const bins = Object.fromEntries(TARGETS.map((target) => [baseOf(version) + nameOf(target), { file: path.join(dist, nameOf(target)) }]))
  const hub = {
    dir,
    binUrl: baseOf(version) + nameOf(TARGETS[0]),
    routes: { [RELEASE_URL]: { text }, ...bins },
    save: () => fs.writeFileSync(path.join(dir, 'routes.json'), JSON.stringify(hub.routes)),
    set(url, route) {
      hub.routes[url] = { ...hub.routes[url], ...route }
      hub.save()
    },
    calls: () => (fs.existsSync(path.join(dir, 'calls.txt')) ? fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []),
    urls: () => hub.calls().map((call) => call.args.at(-1)),
    curl: [process.execPath, here('./fixtures/fake-curl.mjs'), dir],
  }
  hub.save()
  return hub
}

function setup(options = {}) {
  const hub = options.hub ?? github()
  const stateDir = options.stateDir ?? makeTempDir('upd-state-')
  const updater = createUpdater({ stateDir, ...MAC, curl: hub.curl, lookApp: running(1), ...options })
  const bin = binFile(stateDir, V, options.platform ?? 'darwin')
  const settled = async () => {
    await until(() => updater.status()?.stage !== 'downloading', 'ダウンロードの終わり')
    return updater.status()
  }
  return { hub, stateDir, updater, bin, settled }
}
const binNames = (stateDir) => (fs.existsSync(path.join(stateDir, 'bin')) ? fs.readdirSync(path.join(stateDir, 'bin')).sort() : [])

test('release.ts：write-release.mjs の出力を、4つの種類とも読める', () => {
  const { text } = releaseText()
  for (const target of TARGETS) {
    const got = parseRelease(text, target)
    assert.deepEqual({ ...got, sha256: got.sha256.length }, { version: V, url: baseOf(V) + nameOf(target), size: BODY.length, sha256: 64 })
  }
})

test('release.ts：今このリポジトリにあるものも読める（0.1.19 からは、この形を変えられない）', () => {
  const text = fs.readFileSync(here('../../mod/hooks/release.ts'), 'utf8')
  for (const target of TARGETS) assert.ok(parseRelease(text, target), target)
})

test('release.ts：ダウンロード元・ファイル名・形が決まったものと違えば使わない', () => {
  const { text } = releaseText()
  const target = TARGETS[0]
  const bad = {
    'ほかの場所': text.replace('github.com/kuma8088', 'github.com/someone'),
    '似た場所': text.replace('https://github.com/', 'https://github.com.example.com/'),
    'http': text.replace('https://', 'http://'),
    'file': text.replace(baseOf(V), 'file:///tmp/'),
    'ほかの版のフォルダー': text.replace('server-v9.9.9/', 'server-v9.9.8/'),
    '下のフォルダー': text.replace('server-v9.9.9/', 'server-v9.9.9/../x/'),
    'ほかの種類の名前': text.replace(`file: "${nameOf(target)}"`, `file: "${nameOf(TARGETS[1])}"`),
    '場所の入った名前': text.replace(`file: "${nameOf(target)}"`, 'file: "../evil"'),
    '版の形': text.replace('VERSION = "9.9.9"', 'VERSION = "9.9.9/../x"').replace('server-v9.9.9/', 'server-v9.9.9/../x/'),
    '版が2つ': `${text}export const VERSION = "9.9.9"\n`,
    'ハッシュ値が短い': text.replace(/sha256: "../, 'sha256: "'),
    '大きさがない': text.replace(/size: \d+, /, ''),
    '自分の種類がない': text.replace(`"${target}"`, '"other"'),
    HTML: '<!doctype html><title>Not Found</title>',
    '空': '',
  }
  for (const [name, changed] of Object.entries(bad)) {
    assert.notEqual(changed, text, name)
    assert.equal(parseRelease(changed, target), null, name)
  }
})

test('読めない一覧・使えない一覧では、何も取りに行かず、新しい版として知らせない', async () => {
  const { hub, updater, stateDir } = setup()
  for (const route of [{ text: hub.routes[RELEASE_URL].text.replace('github.com/kuma8088', 'github.com/someone') }, { text: '' }, { exit: 22 }]) {
    hub.set(RELEASE_URL, route)
    await updater.check()
    assert.equal(updater.result(), 'failed')
    assert.equal(updater.status(), null)
    assert.equal(updater.download(), false)
  }
  assert.deepEqual(new Set(hub.urls()), new Set([RELEASE_URL]))
  assert.deepEqual(binNames(stateDir), [])
})

test('同じ版・古い版なら知らせない', async () => {
  for (const version of [V, '10.0.0']) {
    const { updater } = setup({ version })
    await updater.check()
    assert.equal(updater.result(), 'ok')
    assert.equal(updater.status(), null, version)
    assert.equal(updater.download(), false)
  }
})

test('ダウンロード：決まった場所から取り、確かめてから、実行できる形で置く。途中のファイルは残さない', async () => {
  const { hub, updater, stateDir, bin, settled } = setup()
  assert.equal(updater.download(), false, '確認する前は始めない')
  await updater.check()
  assert.deepEqual(updater.status(), { version: V, stage: 'available', percent: null })
  const before = Date.now()
  assert.equal(updater.download(), true)
  assert.equal(updater.download(), true, '2回目も断らない')
  assert.equal(updater.status().stage, 'downloading')
  assert.deepEqual(await settled(), { version: V, stage: 'ready', percent: null })
  assert.equal(fs.readFileSync(bin, 'utf8'), BODY)
  if (process.platform !== 'win32') assert.equal(fs.statSync(bin).mode & 0o777, 0o755)
  assert.ok(fs.statSync(bin).mtimeMs >= before - 1000, '時刻は、ダウンロードした時刻')
  assert.deepEqual(binNames(stateDir), [V])
  assert.deepEqual(hub.urls(), [RELEASE_URL, RELEASE_URL, hub.binUrl], '読み直してから、1回だけ取る')
})

test('ダウンロードの途中：進み具合を出し、別の版が見つかっても1つのまま', async () => {
  const { hub, updater } = setup()
  hub.set(hub.binUrl, { cut: 50_000, hang: true })
  await updater.check()
  updater.download()
  await until(() => updater.status().percent === 25, '25%')
  assert.deepEqual(updater.status(), { version: V, stage: 'downloading', percent: 25 })
  updater.download()
  await updater.check()
  assert.equal(updater.status().stage, 'downloading')
  assert.equal(hub.urls().filter((url) => url === hub.binUrl).length, 1)
  updater.stop()
})

test('大きさが違う・中身が違う・途中で切れる・つながらないときは置かず、もう一度押すと取り直す', async () => {
  const other = path.join(makeTempDir('upd-bad-'), 'bin')
  fs.writeFileSync(other, 'y'.repeat(BODY.length))
  for (const [name, route] of Object.entries({ '大きさが違う': { cut: BODY.length - 1 }, '中身が違う': { file: other }, '途中で切れる': { cut: 1000, exit: 18 }, '全部書いてから失敗': { exit: 23 }, 'つながらない': { cut: 0, exit: 6 } })) {
    const { hub, updater, stateDir, settled } = setup()
    const good = { ...hub.routes[hub.binUrl] }
    hub.set(hub.binUrl, route)
    await updater.check()
    updater.download()
    assert.deepEqual(await settled(), { version: V, stage: 'failed', percent: null }, name)
    assert.deepEqual(binNames(stateDir), [], `${name}：途中のファイルも、空のフォルダーも残さない`)
    hub.routes[hub.binUrl] = good
    hub.save()
    updater.download()
    assert.equal((await settled()).stage, 'ready', name)
  }
})

test('ハッシュ値が合っていても、書いてある大きさと違えば置かない', async () => {
  const { hub, updater, stateDir, settled } = setup()
  hub.set(RELEASE_URL, { text: hub.routes[RELEASE_URL].text.replaceAll(`size: ${BODY.length}`, `size: ${BODY.length + 1}`) })
  await updater.check()
  updater.download()
  assert.equal((await settled()).stage, 'failed')
  assert.deepEqual(binNames(stateDir), [])
})

// Mod は、フォルダーがあるかで、新しい版が入っているかを見る（install.ts の onlyNewerInstalled と canAutoUpdate）。
test('置けなかったときは、自分が作った空のフォルダーを残さない', { skip: process.platform === 'win32' }, async () => {
  const locked = (part, bin) => {
    fs.chmodSync(path.dirname(bin), 0o500)
    throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' })
  }
  const { updater, stateDir, settled } = setup({ link: locked })
  await updater.check()
  updater.download()
  assert.equal((await settled()).stage, 'failed')
  assert.deepEqual(binNames(stateDir), [])
})

test('正しいファイルがもうあれば、取りに行かず、触らない', async () => {
  const { hub, updater, bin, settled } = setup()
  fs.mkdirSync(path.dirname(bin), { recursive: true })
  fs.writeFileSync(bin, BODY)
  const before = fs.statSync(bin)
  await updater.check()
  updater.download()
  assert.equal((await settled()).stage, 'ready')
  const after = fs.statSync(bin)
  assert.deepEqual([after.ino, after.mtimeMs], [before.ino, before.mtimeMs])
  assert.equal(hub.urls().includes(hub.binUrl), false)
})

test('違うファイルがあれば、触らずに失敗とする。大きさが同じでも「ダウンロード済み」に戻らない', async () => {
  for (const text of ['short', 'y'.repeat(BODY.length)]) {
    const { hub, updater, bin, settled } = setup()
    fs.mkdirSync(path.dirname(bin), { recursive: true })
    fs.writeFileSync(bin, text)
    await updater.check()
    updater.download()
    assert.equal((await settled()).stage, 'failed')
    assert.equal(fs.readFileSync(bin, 'utf8'), text)
    assert.equal(hub.urls().includes(hub.binUrl), false)
    // ほかが正しいファイルに置き直したら、失敗のままにしない。
    fs.rmSync(bin)
    await wait(20)
    fs.writeFileSync(bin, BODY)
    updater.status()
    assert.equal(updater.status().stage, 'ready')
  }
})

test('同時に2つのサーバーが取りに行っても、先に置いたほうを使い、どちらも成功する', async () => {
  const stateDir = makeTempDir('upd-state-')
  const two = [setup({ stateDir }), setup({ stateDir })]
  for (const one of two) await one.updater.check()
  for (const one of two) one.updater.download()
  for (const one of two) assert.equal((await one.settled()).stage, 'ready')
  assert.equal(fs.readFileSync(two[0].bin, 'utf8'), BODY)
  assert.deepEqual(binNames(stateDir), [V])
})

test('取っているあいだにほかが置いたファイルは、上書きしない。リンクを使えないディスクでも同じ', async () => {
  const noLink = () => {
    throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' })
  }
  for (const link of [undefined, noLink]) {
    for (const [text, stage] of [[BODY, 'ready'], ['y'.repeat(BODY.length), 'failed']]) {
      let ino = 0
      const placed = (part, bin) => {
        fs.writeFileSync(bin, text)
        ino = fs.statSync(bin).ino
        ;(link ?? fs.linkSync)(part, bin)
      }
      const { updater, bin, settled, stateDir } = setup({ link: placed })
      await updater.check()
      updater.download()
      assert.equal((await settled()).stage, stage)
      assert.equal(fs.readFileSync(bin, 'utf8'), text)
      assert.equal(fs.statSync(bin).ino, ino)
      assert.deepEqual(binNames(stateDir), [V])
    }
  }
})

// 写すと、書き終わる前から最終の名前で見え、ほかのサーバーや Mod が壊れたファイルとみなす。同じファイルのまま名前だけが変わることを見る。
test('リンクを使えないディスクでも、でき上がったファイルだけが最終の名前で現れる', async () => {
  const noLink = () => {
    throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' })
  }
  const dir = makeTempDir("upd place's $HOME 日本語-")
  const [part, bin] = [path.join(dir, 'part'), path.join(dir, 'bin')]
  fs.writeFileSync(part, BODY, { mode: 0o755 })
  const { ino } = fs.statSync(part)
  await placeFile(part, bin, noLink)
  assert.equal(fs.readFileSync(bin, 'utf8'), BODY)
  assert.equal(fs.existsSync(part), false)
  if (process.platform !== 'win32') assert.deepEqual([fs.statSync(bin).ino, fs.statSync(bin).mode & 0o777], [ino, 0o755])
})

test('リンクを使えないディスクで、置く直前にサーバーが止まったら、何も残さない。もう一度押すと取り直す', async () => {
  let stop
  const { hub, updater, stateDir, settled } = setup({ link: () => {
    stop?.()
    throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' })
  } })
  stop = () => updater.stop()
  await updater.check()
  updater.download()
  assert.equal((await settled()).stage, 'failed')
  assert.deepEqual(binNames(stateDir), [])
  const next = setup({ hub, stateDir, link: () => {
    throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' })
  } })
  await next.updater.check()
  next.updater.download()
  assert.equal((await next.settled()).stage, 'ready')
  assert.equal(fs.readFileSync(next.bin, 'utf8'), BODY)
  assert.deepEqual(binNames(stateDir), [V])
})

test('前の残りは、10分以上書き込まれていないものだけ消す。Mod のロックと途中のファイルには触らない', async () => {
  const { updater, stateDir, settled } = setup()
  const bin = path.join(stateDir, 'bin')
  fs.mkdirSync(path.join(bin, '.download-lock'), { recursive: true })
  for (const [name, minutes] of [['.update-old', 10.5], ['.update-new', 9.5], ['.part-old', 60]]) {
    fs.writeFileSync(path.join(bin, name), 'x')
    const at = new Date(Date.now() - minutes * 60_000)
    fs.utimesSync(path.join(bin, name), at, at)
  }
  await updater.check()
  updater.download()
  await settled()
  assert.deepEqual(binNames(stateDir), ['.download-lock', '.part-old', '.update-new', V])
})

test('サーバーの起動のときも、10分より古い途中のファイルを片づける。自動の確認を切っていても、bin がなくても同じ', async () => {
  for (const check of [true, false]) {
    const { updater, stateDir } = setup()
    updater.setAutomatic(check)
    updater.start() // まだ bin がない
    await updater.check()
    assert.equal(updater.status().stage, 'available')
    assert.deepEqual(fs.readdirSync(stateDir), ['update-settings.json'])
    updater.stop()
    const bin = path.join(stateDir, 'bin')
    fs.mkdirSync(path.join(bin, '.download-lock'), { recursive: true })
    fs.mkdirSync(path.join(bin, '0.1.18'))
    for (const [name, minutes] of [['.update-old', 10.5], ['.update-new', 9.5], ['.part-old', 60]]) {
      fs.writeFileSync(path.join(bin, name), 'x')
      const at = new Date(Date.now() - minutes * 60_000)
      fs.utimesSync(path.join(bin, name), at, at)
    }
    const next = setup({ stateDir })
    next.updater.start()
    next.updater.stop()
    assert.deepEqual(binNames(stateDir), ['.download-lock', '.part-old', '.update-new', '0.1.18'])
  }
})

test('自動の確認：起動したときと1時間おき。オフのあいだはせず、「今すぐ確認する」だけが動く', async (context) => {
  context.mock.timers.enable({ apis: ['setInterval'] })
  const HOUR = 60 * 60 * 1000
  const { hub, updater, stateDir } = setup()
  assert.equal(updater.automatic(), true)
  updater.start()
  await updater.check() // 起動したときの確認と同じものを待つ
  assert.equal(hub.calls().length, 1)
  context.mock.timers.tick(HOUR - 1)
  await wait(300)
  assert.equal(hub.calls().length, 1)
  context.mock.timers.tick(1)
  await until(() => hub.calls().length === 2, '1時間後の確認')
  updater.setAutomatic(false)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(stateDir, 'update-settings.json'), 'utf8')), { check: false })
  context.mock.timers.tick(3 * HOUR)
  await wait(500)
  assert.equal(hub.calls().length, 2)
  await updater.check()
  assert.equal(hub.calls().length, 3)
  updater.stop()

  // オフにしてから起動し直したとき（ほかのフォルダーのサーバーも、同じファイルを読む）。
  const next = setup({ stateDir })
  next.updater.start()
  await wait(500)
  assert.deepEqual(next.hub.calls(), [])
  next.updater.stop()
  fs.writeFileSync(path.join(stateDir, 'update-settings.json'), '{')
  assert.equal(next.updater.automatic(), true, '読めないときはオン')
})

test('確認に失敗しても、前に見つけた版は残る', async () => {
  const { hub, updater } = setup()
  await updater.check()
  hub.set(RELEASE_URL, { exit: 6 })
  await updater.check()
  assert.equal(updater.result(), 'failed')
  assert.equal(updater.status().stage, 'available')
})

test('段階：ファイルの時刻と Claude アプリの起動の時刻を比べる', () => {
  const at = 1_800_000_000_000
  const stage = (fileTime, now, app = { count: 1, startedAt: at }, platform = 'darwin') => placedStage({ fileTime, app, now, platform })
  const MIN = 60_000
  assert.equal(stage(at + 1000, at + 5000), 'ready')
  assert.equal(stage(at - 1000, at + 2 * MIN - 1), 'settling')
  assert.equal(stage(at - 1000, at + 2 * MIN), 'notArrived')
  assert.equal(stage(at + 1000, at + 60 * MIN), 'ready')
  for (const app of [{ count: 0, startedAt: null }, { count: 2, startedAt: null }, { count: 1, startedAt: null }, null]) assert.equal(stage(at + 1000, at + 5000, app), 'manual')
  assert.equal(stage(at - 1000, at + 60 * MIN, { count: 1, startedAt: at }, 'win32'), 'manual')
})

test('段階：本物のダウンロードで置いたファイルでも、アプリを開き直すと settling、2分で notArrived に変わる', async () => {
  let app = { count: 1, startedAt: Date.now() - 60_000 }
  let shift = 0
  let looks = 0
  const { updater, settled } = setup({ now: () => Date.now() + shift, lookApp: async () => (looks++, app) })
  await updater.check()
  updater.status()
  assert.equal(looks, 0, 'ダウンロードする前は調べない')
  updater.download()
  assert.equal((await settled()).stage, 'ready')
  for (let i = 0; i < 20; i++) updater.status()
  assert.equal(looks, 1)
  // アプリを開き直した。60秒たつまでは調べ直さない。
  app = { count: 1, startedAt: Date.now() + 1000 }
  shift = 59_000
  updater.status()
  await wait(10)
  assert.equal(updater.status().stage, 'ready')
  shift = 61_000
  updater.status()
  await wait(10)
  assert.equal(updater.status().stage, 'settling')
  assert.equal(looks, 2)
  shift = 130_000
  updater.status()
  await wait(10)
  assert.equal(updater.status().stage, 'notArrived')
})

test('段階：ほかのサーバーが置いたファイルは、大きさが合えばダウンロード済みとする。調べ終わるまでは settling', async () => {
  const { updater, bin } = setup()
  await updater.check()
  fs.mkdirSync(path.dirname(bin), { recursive: true })
  fs.writeFileSync(bin, 'short')
  assert.equal(updater.status().stage, 'available')
  fs.writeFileSync(bin, BODY)
  assert.equal(updater.status().stage, 'settling')
  await wait(10)
  assert.equal(updater.status().stage, 'ready')
})

test('段階：Windows では、アプリを調べずに manual', { skip: process.platform !== 'win32' }, async () => {
  let looks = 0
  const { updater, settled } = setup({ platform: 'win32', arch: 'x64', lookApp: async () => looks++ })
  await updater.check()
  updater.download()
  assert.equal((await settled()).stage, 'manual')
  assert.equal(looks, 0)
})

test('置き場・ファイル名・curl の引数が、Mod（install.ts と platform.ts）と同じ', async () => {
  const out = path.join(makeTempDir('upd-mod-'), 'mod.mjs')
  await build({
    stdin: { contents: "export { binDir } from './install'; export { binaryName, downloadCmd, joinPath } from './platform'", resolveDir: here('../../mod/hooks'), loader: 'ts' },
    bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'silent',
  })
  const mod = await import(pathToFileURL(out).href)
  for (const [target, platform, arch, stateDir] of [
    ['aarch64-apple-darwin', 'darwin', 'arm64', '/Users/yamada/Library/Application Support/NoteDock'],
    ['x86_64-apple-darwin', 'darwin', 'x64', '/Users/yamada/Library/Application Support/NoteDock'],
    ['aarch64-pc-windows-msvc', 'win32', 'arm64', 'C:\\Users\\yamada\\AppData\\Local\\NoteDock'],
    ['x86_64-pc-windows-msvc', 'win32', 'x64', 'C:\\Users\\yamada\\AppData\\Local\\NoteDock'],
  ]) {
    const host = { os: platform, stateDir, target, systemRoot: 'C:\\Windows' }
    assert.equal(targetOf(platform, arch), target)
    assert.equal(binFile(stateDir, V, platform), mod.joinPath(platform, mod.binDir(host, V), mod.binaryName(target)))
    assert.deepEqual(curlArgs('https://example.com/x', 'OUT'), mod.downloadCmd(host, 'https://example.com/x', 'OUT').argv.slice(1))
  }
})

// ---- 再起動を頼んだ版の記録（自動の確認を切っている人の、開き直したあとの知らせ） ----

// 確認を切って再起動を頼んだあとのデータフォルダー。アプリは、ファイルを置いたあとに開き直して3分たっている。
async function afterRestart({ check = false } = {}) {
  const first = setup()
  first.updater.setAutomatic(check)
  await first.updater.check()
  first.updater.download()
  assert.equal((await first.settled()).stage, 'ready')
  first.updater.rememberRestart()
  const file = path.join(first.stateDir, 'update-restart.json')
  const old = new Date(Date.now() - 600_000)
  fs.utimesSync(first.bin, old, old)
  const next = async (options = {}) => {
    const hub = github()
    const { updater } = setup({ hub, stateDir: first.stateDir, lookApp: running(Date.now() - 180_000), ...options })
    updater.start()
    updater.status()
    await wait(20)
    updater.stop()
    return { hub, updater, status: updater.status() }
  }
  return { ...first, file, next }
}

test('確認を切って再起動を頼んだら、次に起動したサーバーは GitHub に行かずに notArrived を出す', async () => {
  const { file, next } = await afterRestart()
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { version: V, size: BODY.length })
  const { hub, updater, status } = await next()
  assert.deepEqual(status, { version: V, stage: 'notArrived', percent: null })
  assert.equal(updater.result(), null)
  assert.deepEqual(hub.calls(), [])
  // もう一度頼んでも、その次の起動まで続く。
  updater.rememberRestart()
  assert.equal((await next()).status.stage, 'notArrived')
})

test('再起動を頼んだ版の記録は、その版に切り替わったら使わない。今より古い版も勧めない', async () => {
  const { next } = await afterRestart()
  for (const version of [V, '9.9.10', '10.0.0']) assert.equal((await next({ version })).status, null, version)
  assert.equal((await next({ version: '9.9.8' })).status.stage, 'notArrived')
})

test('再起動を頼んだ版の記録は、確認に成功したら使わない', async () => {
  const { next } = await afterRestart()
  const same = (await next()).updater
  await same.check()
  assert.equal(same.status().version, V)
  const hub = github({ version: '9.9.10' })
  const newer = (await next({ hub })).updater
  await newer.check()
  assert.deepEqual([newer.status().version, newer.status().stage], ['9.9.10', 'available'])
  const pulled = (await next({ version: '9.9.8', hub: github({ version: '9.9.8' }) })).updater
  await pulled.check()
  assert.equal(pulled.status(), null, '取り下げられた版は勧めない')
})

test('自動の確認がオンでも、開き直したあとに通信できなければ、再起動を頼んだ版の記録で次の手順を出す。通信できたら、読めた一覧に替える', async () => {
  const { next } = await afterRestart({ check: true })
  for (const route of [{ exit: 6, text: '' }, { text: 'x' }]) {
    const hub = github()
    const good = hub.routes[RELEASE_URL]
    hub.set(RELEASE_URL, route)
    const { updater } = await next({ hub, version: '9.9.8' })
    await updater.check()
    assert.deepEqual([updater.result(), updater.status()], ['failed', { version: V, stage: 'notArrived', percent: null }])
    // 失敗が続いても消えない。一度でも読めたら、そのあとの失敗では記録に戻らない。
    await updater.check()
    assert.equal(updater.status().stage, 'notArrived')
    hub.routes[RELEASE_URL] = { text: releaseText('9.9.8').text }
    hub.save()
    await updater.check()
    assert.deepEqual([updater.result(), updater.status()], ['ok', null])
    hub.routes[RELEASE_URL] = { ...good, ...route }
    hub.save()
    await updater.check()
    assert.deepEqual([updater.result(), updater.status()], ['failed', null])
  }
})

test('自動の確認がオンで、開き直して2分たっていなければ、記録があっても次の手順を出さない。再起動を頼んでいなければ、通信できないあいだは何も出さない', async () => {
  const { next, file } = await afterRestart({ check: true })
  const hub = github()
  hub.set(RELEASE_URL, { exit: 6 })
  assert.equal((await next({ hub, lookApp: running(Date.now() - 30_000) })).status.stage, 'settling')
  fs.renameSync(file, `${file}.moved`)
  assert.equal((await next({ hub })).status, null)
})

test('再起動を頼んだ版の記録が壊れている・ない・置いたファイルがないときも起動し、何も勧めない', async () => {
  const { file, bin, next, stateDir } = await afterRestart()
  // 版の形でなければ、その名前の場所にファイルがあっても使わない。
  const other = path.join(stateDir, 'bin', 'x', path.basename(bin))
  fs.mkdirSync(path.dirname(other))
  fs.copyFileSync(bin, other)
  for (const text of ['', '{', 'null', '[]', '3', '{}', JSON.stringify({ version: V }), JSON.stringify({ version: V, size: '1' }), JSON.stringify({ version: V, size: -1 }), JSON.stringify({ version: `${V}/../x`, size: BODY.length }), JSON.stringify({ version: null, size: BODY.length }), JSON.stringify({ version: [V], size: BODY.length }), JSON.stringify({ version: V, size: BODY.length + 1 })]) {
    fs.writeFileSync(file, text)
    assert.equal((await next()).status, null, text)
  }
  fs.writeFileSync(file, JSON.stringify({ version: V, size: BODY.length }))
  assert.equal((await next()).status.stage, 'notArrived')
  fs.renameSync(bin, `${bin}.moved`)
  assert.equal((await next()).status, null)
  fs.renameSync(`${bin}.moved`, bin)
  fs.renameSync(file, `${file}.moved`)
  assert.equal((await next()).status, null)
})

// ---- サーバーの受け口 ----

async function serve(options = {}) {
  const hub = github()
  const root = makeTempDir('upd-root-')
  const stateDir = makeTempDir('upd-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, stateDir, backupDir: path.join(stateDir, 'backups'), vaultDir, updateOptions: { ...MAC, curl: hub.curl, lookApp: running(1) }, ...options })
  const server = closeOnExit(await app.listen(0))
  const base = `http://127.0.0.1:${server.address().port}`
  const token = options.noToken ? null : JSON.parse(fs.readFileSync(path.join(vaultDir, 'server.json'), 'utf8')).token
  const call = async (method, url, { body, headers = {}, auth = true } = {}) => {
    const res = await fetch(base + url, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { 'x-note-editor': '1', ...(auth && token ? { 'x-note-token': token } : {}), ...headers } })
    const text = await res.text()
    return { status: res.status, data: text ? JSON.parse(text) : null }
  }
  return { hub, stateDir, vaultDir, app, server, call }
}

test('受け口：確認・ダウンロード・health の update', async () => {
  const { call, server, stateDir } = await serve()
  assert.equal((await call('GET', '/api/health')).data.update, undefined)
  assert.deepEqual((await call('GET', '/api/update-check')).data, { check: true, result: null })
  assert.equal((await call('POST', '/api/update')).status, 409, 'まだ新しい版を知らない')
  const update = { version: V, stage: 'available', percent: null }
  assert.deepEqual((await call('POST', '/api/update-check')).data, { check: true, result: 'ok', update })
  assert.deepEqual((await call('GET', '/api/health')).data.update, update)
  const started = await call('POST', '/api/update')
  assert.deepEqual([started.status, started.data], [202, { update: { version: V, stage: 'downloading', percent: 0 } }])
  await until(async () => (await call('GET', '/api/health')).data.update.stage === 'ready', 'ready')
  assert.equal(fs.readFileSync(binFile(stateDir, V, 'darwin'), 'utf8'), BODY)
  server.close()
})

test('受け口：自動の確認の設定は true と false だけを受け取り、全部の Vault で1つのファイルに書く', async () => {
  const { call, server, stateDir } = await serve()
  for (const body of [{}, { check: 'false' }, { check: 0 }, null, [false]]) assert.equal((await call('PUT', '/api/update-check', { body })).status, 400, JSON.stringify(body))
  assert.equal(fs.existsSync(path.join(stateDir, 'update-settings.json')), false)
  assert.deepEqual((await call('PUT', '/api/update-check', { body: { check: false } })).data, { check: false, result: null })
  assert.equal(fs.readFileSync(path.join(stateDir, 'update-settings.json'), 'utf8'), '{"check":false}\n')
  assert.equal((await call('GET', '/api/update-check')).data.check, false)
  assert.equal((await call('POST', '/api/update-check')).data.result, 'ok', 'オフでも、押せば確認する')
  assert.equal((await call('PUT', '/api/update-check', { body: { check: true } })).data.check, true)
  server.close()
})

test('受け口：合言葉なし・ほかのサイト・印のない要求を断り、確認もダウンロードもしない', async () => {
  const { call, server, hub } = await serve()
  const asks = [['POST', '/api/update'], ['POST', '/api/update-check'], ['PUT', '/api/update-check', { check: false }]]
  for (const [method, url, body] of [...asks, ['GET', '/api/update-check']]) assert.equal((await call(method, url, { body, auth: false })).status, 401, url)
  for (const [method, url, body] of asks) {
    assert.equal((await call(method, url, { body, headers: { origin: 'https://example.com' } })).status, 403, url)
    assert.equal((await call(method, url, { body, headers: { 'x-note-editor': '0' } })).status, 403, url)
  }
  assert.deepEqual(hub.calls(), [])
  server.close()
})

test('受け口：合言葉なしのサーバー（--no-token）は、POST を全部断る', async () => {
  const { call, server, app, hub } = await serve({ noToken: true })
  await app.updater.check()
  assert.equal((await call('POST', '/api/update')).status, 403)
  assert.equal((await call('POST', '/api/update-check')).status, 403)
  assert.equal(hub.calls().length, 1)
  server.close()
})

// ---- 本物の main.mjs ----

async function startMain(args, hub) {
  const root = makeTempDir('upd-root-')
  const stateDir = makeTempDir('upd-state-')
  const child = stopOnExit(spawn(process.execPath, ['--import', here('./fixtures/fake-curl-preload.mjs'), here('../server/main.mjs'), '--root', root, '--state-dir', stateDir, '--port', '0', ...args], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, FAKE_CURL_DIR: hub.dir } }))
  const file = path.join(vaultDirOf(stateDir, vaultIdOf(canonicalRoot(root))), 'server.json')
  const info = await until(() => {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      return data.pid === child.pid ? data : null
    } catch {
      return null
    }
  }, 'server.json')
  const post = (url, headers = {}) => fetch(`http://127.0.0.1:${info.port}${url}`, { method: 'POST', headers: { 'x-note-editor': '1', 'x-note-token': info.token, ...headers } })
  return { child, stateDir, post }
}
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('--watch-parent がなければ、起動しても確認しない。「今すぐ確認する」は動く', async () => {
  const hub = github()
  const { child, post } = await startMain([], hub)
  await wait(1000)
  assert.deepEqual(hub.calls(), [])
  assert.equal((await (await post('/api/update-check')).json()).result, 'ok')
  child.kill('SIGKILL')
})

test('--watch-parent があれば、起動したときに確認する', async () => {
  const hub = github()
  const { child } = await startMain(['--watch-parent'], hub)
  await until(() => hub.calls().length === 1, '起動したときの確認')
  assert.deepEqual(hub.urls(), [RELEASE_URL])
  child.kill('SIGKILL')
})

test('サーバーが終わるときは、動いている curl も止め、途中のファイルを残さない', { skip: process.platform === 'win32' }, async () => {
  for (const end of ['SIGTERM', 'shutdown', 'shutdown-while-checking']) {
    const hub = github()
    const { child, stateDir, post } = await startMain([], hub)
    await post('/api/update-check')
    if (end === 'shutdown-while-checking') {
      hub.set(RELEASE_URL, { hang: true })
      post('/api/update-check').catch(() => {})
      await until(() => hub.calls().length === 2, '確認の curl')
    } else {
      hub.set(hub.binUrl, { cut: 1000, hang: true })
      assert.equal((await post('/api/update')).status, 202)
      await until(() => binNames(stateDir).some((name) => name.startsWith('.update-')), '途中のファイル')
    }
    const { pid } = hub.calls().at(-1)
    assert.equal(alive(pid), true)
    const gone = new Promise((resolve) => child.once('exit', resolve))
    const from = Date.now()
    if (end === 'SIGTERM') child.kill('SIGTERM')
    else assert.equal((await post('/api/shutdown', { 'x-notedock-version': V })).status, 204)
    await gone
    assert.ok(Date.now() - from < 5000, `${end}：確認の答えを待って遅れない`)
    try {
      await until(() => !alive(pid), `${end}：curl が止まる`, 3000)
    } finally {
      if (alive(pid)) process.kill(pid, 'SIGKILL')
    }
    assert.deepEqual(binNames(stateDir), [], end)
  }
})

// Windows では、止めた直後の curl がまだファイルを開いていて消せないことがある。Mac では、フォルダーに書けなくして同じことを起こす。
test('途中のファイルを消せなくても、止める指示と SIGTERM で終わり、ロックを手放す', { skip: process.platform === 'win32' }, async () => {
  for (const end of ['shutdown', 'SIGTERM']) {
    const hub = github()
    const { child, stateDir, post } = await startMain([], hub)
    await post('/api/update-check')
    hub.set(hub.binUrl, { cut: 1000, hang: true })
    await post('/api/update')
    await until(() => binNames(stateDir).some((name) => name.startsWith('.update-')), '途中のファイル')
    const { pid } = hub.calls().at(-1)
    fs.chmodSync(path.join(stateDir, 'bin'), 0o500)
    try {
      const gone = new Promise((resolve) => child.once('exit', resolve))
      if (end === 'SIGTERM') child.kill('SIGTERM')
      else assert.equal((await post('/api/shutdown', { 'x-notedock-version': V })).status, 204)
      assert.equal(await Promise.race([gone, wait(5000).then(() => 'まだ動いている')]), end === 'SIGTERM' ? 143 : 0, end)
      assert.deepEqual(fs.readdirSync(path.join(stateDir, 'vaults')).filter((id) => fs.existsSync(path.join(stateDir, 'vaults', id, 'server.lock'))), [], 'ロックを手放す')
      await until(() => !alive(pid), 'curl が止まる', 3000)
    } finally {
      fs.chmodSync(path.join(stateDir, 'bin'), 0o700)
      if (alive(pid)) process.kill(pid, 'SIGKILL')
    }
  }
})
