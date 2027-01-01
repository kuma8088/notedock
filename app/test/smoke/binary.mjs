// 実行ファイルの確認（スモークテスト）。Node.jsでも、Denoで作った実行ファイルでも動く。
// 使い方：binary.mjs <サーバーを起動するコマンド> [その引数…]
//   例：node test/smoke/binary.mjs node server/main.mjs
//       dist/notedock-smoke-aarch64-apple-darwin dist/notedock-server-aarch64-apple-darwin
// 項目ごとに「PASS 名前」「FAIL 名前: 理由」「SKIP 名前: 理由」を1行ずつ出す。FAILが1つでもあれば終了コード1。
// 一時フォルダーの中だけを使い、起動したサーバーと一時フォルダーは、失敗したときも片づける。
// 内部用：--launcher <コマンド> [引数…] で、サーバーを起動するだけの「起動役」として動く（Mac）。Windowsの起動役はcmd.exe。
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { WINDOW_TEXT, launchRestart } from '../../server/restart.mjs'
import { RELEASE_URL, binFile, createUpdater, placeFile, targetOf } from '../../server/update.mjs'
import { NOW, TODAY, polarisNotePath, writePolarisVault } from '../polaris-vault.mjs'

const ARGS = globalThis.Deno ? [...globalThis.Deno.args] : process.argv.slice(2)
const WIN = process.platform === 'win32'
const ALREADY_RUNNING = 75
const START_TIMEOUT_MS = 40000
const PARENT_WAIT_MS = 10000
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

if (ARGS[0] === '--launcher') {
  runLauncher(ARGS.slice(1))
} else if (ARGS[0] === '--curl') {
  runCurl(ARGS.slice(1))
} else {
  main(ARGS).then(
    (code) => process.exit(code),
    (error) => {
      console.log(`FAIL smoke: ${error?.stack ?? error}`)
      process.exit(1)
    },
  )
}

// 起動役：サーバーを起動して、そのまま待つだけ。強制終了されるのを待つ。
function runLauncher([cmd, ...args]) {
  const child = spawn(cmd, args, { stdio: 'ignore' })
  child.on('exit', () => process.exit(0))
  child.on('error', () => process.exit(1))
  setInterval(() => {}, 1000)
}

// curl の代役（update の項目）：<フォルダー> の release.ts か body を、-o の先に出す。hang があれば、出したあとも動き続ける。
function runCurl([dir, ...args]) {
  const out = args[args.indexOf('-o') + 1]
  if (args.at(-1) === RELEASE_URL) fs.writeSync(1, fs.readFileSync(path.join(dir, 'release.ts')))
  else {
    fs.writeFileSync(path.join(dir, 'pid'), String(process.pid))
    fs.copyFileSync(path.join(dir, 'body'), out)
    if (fs.existsSync(path.join(dir, 'hang'))) return setInterval(() => {}, 1000)
  }
  process.exit(0)
}

// 自分自身をもう一度起動するためのコマンド。Nodeとdeno run、作った実行ファイルで違う。
function selfCommand() {
  if (globalThis.Deno) {
    const exe = globalThis.Deno.execPath()
    if (path.basename(exe).toLowerCase().replace(/\.exe$/, '') === 'deno') return [exe, ['run', '-A', fileURLToPath(import.meta.url)]]
    return [exe, []]
  }
  return [process.execPath, [fileURLToPath(import.meta.url)]]
}

function request(port, method, pathname, { token, body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8')
    const all = { 'x-note-editor': '1', ...headers }
    if (token) all['x-note-token'] = token
    if (data) {
      all['content-type'] = 'application/json'
      all['content-length'] = String(data.length)
    }
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers: all, agent: false }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try {
          json = JSON.parse(text)
        } catch {
          json = null
        }
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
      res.on('error', reject)
    })
    req.setTimeout(15000, () => req.destroy(new Error(`timeout ${method} ${pathname}`)))
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}

// ポートで何かが接続を受け付けているか。
// Windowsでは、誰もいないポートへの接続が断られるまでに約2秒かかるので、待つ時間はそれより長くする。
function portBusy(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port })
    const done = (value) => {
      socket.removeAllListeners()
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(6000, () => done(true))
    socket.once('connect', () => done(true))
    socket.once('error', () => done(false))
  })
}

const q = (rel) => encodeURIComponent(rel)

function check(condition, message) {
  if (!condition) throw new Error(message)
}

async function main(argv) {
  if (argv.length === 0) {
    console.log('使い方：binary.mjs <サーバーを起動するコマンド> [その引数…]')
    return 2
  }
  const [serverCmd, ...serverArgs] = argv
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'notedock-smoke-')))
  const vault = path.join(tmp, '山田 My Notes')
  const stateDir = path.join(tmp, 'state')
  const outside = path.join(tmp, 'outside')
  const children = new Set()
  // server.json で見たサーバーのプロセス番号と、そのポート。止まったと確かめたら消す。
  const serverPids = new Map()
  const trashLeft = []
  let failed = 0

  const killPid = (pid, signal = 'SIGKILL') => {
    try {
      process.kill(pid, WIN ? 'SIGKILL' : signal)
    } catch {
      // もう終わっている。
    }
  }
  // 急に終わるときは、まだ動いている直接の子だけを止める（番号だけのプロセスは、別のプログラムかもしれないので止めない）。
  const lastResort = () => {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) killPid(child.pid)
  }
  process.on('exit', lastResort)
  for (const signal of ['SIGINT', 'SIGTERM']) {
    try {
      process.on(signal, () => {
        lastResort()
        try {
          fs.rmSync(tmp, { recursive: true, force: true })
        } catch {
          // 残れば最後に場所を出す。
        }
        process.exit(130)
      })
    } catch {
      // 受け取れないOSでは、終わるときの片づけに任せる。
    }
  }

  function track(child) {
    children.add(child)
    child.exited = new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }))
      child.once('error', (error) => resolve({ code: null, signal: null, error }))
    })
    return child
  }
  const baseArgs = (extra = []) => [...serverArgs, '--root', vault, '--state-dir', stateDir, ...extra]
  const startServer = (extra = []) => track(spawn(serverCmd, baseArgs(extra), { stdio: 'ignore' }))
  const startLauncher = (extra = []) => {
    // Windowsでは、Denoで作ったプログラムを強制終了すると、それが起動したプログラムも一緒に終わる
    // （起動役なしでも同じになり、見張りを確かめられない）。そのためcmd.exeを起動役にする。
    if (WIN) {
      const line = `/d /s /c "${[serverCmd, ...baseArgs(extra)].map((arg) => `"${arg}"`).join(' ')}"`
      return track(spawn('cmd.exe', [line], { stdio: 'ignore', windowsVerbatimArguments: true }))
    }
    const [self, selfArgs] = selfCommand()
    return track(spawn(self, [...selfArgs, '--launcher', serverCmd, ...baseArgs(extra)], { stdio: 'ignore' }))
  }
  const waitExit = async (child, ms) => {
    const timer = sleep(ms).then(() => null)
    return Promise.race([child.exited, timer])
  }

  // ---- 準備：Vault、保存フォルダー、settings.json ----
  // 準備で失敗したときは、下の try/finally に入る前なので、ここで一時フォルダーを消してから投げ直す。
  let vaultId, vaultDir, serverJson
  try {
    fs.mkdirSync(vault, { recursive: true })
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 })
    fs.mkdirSync(outside, { recursive: true })
    fs.writeFileSync(path.join(vault, 'home.md'), '# ホーム\n')
    fs.mkdirSync(path.join(vault, 'Archive'))
    fs.writeFileSync(path.join(vault, 'Archive', 'old.md'), 'old\n')
    fs.writeFileSync(path.join(outside, 'secret.md'), 'outside\n')
    vaultId = execFileSync(serverCmd, [...serverArgs, '--print-vault-id', '--root', vault], { encoding: 'utf8', timeout: 30000 }).trim()
    check(/^[0-9a-f]{16}$/.test(vaultId), `vaultId: ${vaultId}`)
    vaultDir = path.join(stateDir, 'vaults', vaultId)
    serverJson = path.join(vaultDir, 'server.json')
    fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify({ unlisted: ['Archive'] }), { mode: 0o600 })
    console.log(`INFO platform=${process.platform} runtime=${globalThis.Deno ? `deno ${globalThis.Deno.version.deno}` : `node ${process.version}`} vaultId=${vaultId}`)
  } catch (error) {
    try {
      fs.rmSync(tmp, { recursive: true, force: true })
    } catch {
      console.log(`INFO cleanup: could not remove ${tmp}`)
    }
    throw error
  }

  const readJson = () => {
    try {
      return JSON.parse(fs.readFileSync(serverJson, 'utf8'))
    } catch {
      return null
    }
  }
  // server.json に、条件に合うサーバーが書かれ、そのポートがこのVaultの印を付けて答えるまで待つ。
  async function waitServing(accept, { child = null, ms = START_TIMEOUT_MS } = {}) {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      if (child && (child.exitCode !== null || child.signalCode !== null)) throw new Error(`server exited early: code=${child.exitCode} signal=${child.signalCode}`)
      const info = readJson()
      if (info && Number.isInteger(info.port) && accept(info)) {
        try {
          const res = await request(info.port, 'GET', '/api/health')
          if (res.headers['x-notedock-vault'] === vaultId) {
            serverPids.set(info.pid, info.port)
            return { ...info, health: res }
          }
        } catch {
          // まだ受け付けていない。
        }
      }
      await sleep(150)
    }
    throw new Error('server.json / health did not become ready in time')
  }
  async function claimToken(info) {
    const res = await request(info.port, 'POST', '/api/claim', { body: { ticket: info.ticket } })
    check(res.status === 200 && typeof res.json?.token === 'string', `claim: ${res.status} ${res.text}`)
    return res.json.token
  }
  async function stopGracefully(child) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM')
      if (!(await waitExit(child, 10000))) {
        child.kill('SIGKILL')
        if (!(await waitExit(child, 10000))) return
      }
    }
    serverPids.delete(child.pid)
  }
  // ポートで、このVaultのサーバーが答えるか。
  async function serving(port) {
    try {
      const res = await request(port, 'GET', '/api/health')
      return res.headers['x-notedock-vault'] === vaultId
    } catch {
      return false
    }
  }
  // その番号が、まだ自分の起動したサーバーか。動いている直接の子か、server.json の番号で、そのポートがこのVaultの印を返すときだけ。
  async function isOurServer(pid) {
    for (const child of children) if (child.pid === pid && child.exitCode === null && child.signalCode === null) return true
    const info = readJson()
    return Boolean(info && info.pid === pid && Number.isInteger(info.port) && (await serving(info.port)))
  }
  async function stopOurServer(pid, signal = 'SIGKILL') {
    if (await isOurServer(pid)) killPid(pid, signal)
  }
  async function waitPortFree(port, ms) {
    const deadline = Date.now() + ms
    while (Date.now() < deadline) {
      if (!(await portBusy(port))) return true
      await sleep(250)
    }
    return !(await portBusy(port))
  }

  let current = null // { child, info, token }
  async function ensureServer() {
    if (current && current.child.exitCode === null && current.child.signalCode === null) return current
    const child = startServer()
    const info = await waitServing((i) => i.pid === child.pid, { child })
    current = { child, info, token: await claimToken(info) }
    return current
  }
  const api = (method, pathname, options = {}) => request(current.info.port, method, pathname, { token: current.token, ...options })

  async function item(name, fn) {
    try {
      const result = await fn()
      if (typeof result === 'string' && result.startsWith('SKIP')) console.log(`SKIP ${name}: ${result.slice(5)}`)
      else console.log(`PASS ${name}`)
    } catch (error) {
      failed += 1
      console.log(`FAIL ${name}: ${error?.message ?? error}`)
    }
  }
  const winOnly = (fn) => (WIN ? fn : async () => 'SKIP windows only')

  try {
    await item('start', async () => {
      const child = startServer()
      const info = await waitServing((i) => i.pid === child.pid, { child })
      check(info.health.status === 401, `health without token: ${info.health.status}`)
      check(typeof info.ticket === 'string' && typeof info.token === 'string', 'server.json has no ticket/token')
      current = { child, info, token: null }
    })

    await item('claim', async () => {
      check(current, 'no server')
      const token = await claimToken(current.info)
      check(token === current.info.token, 'claimed token differs from server.json')
      current.token = token
      const again = await request(current.info.port, 'POST', '/api/claim', { body: { ticket: current.info.ticket } })
      check(again.status === 401, `ticket reused: ${again.status}`)
      const health = await api('GET', '/api/health')
      check(health.status === 200, `health with token: ${health.status}`)
      check(health.json.rootId === vaultId, `rootId: ${health.json.rootId}`)
      check(Array.isArray(health.json.settingsErrors) && health.json.settingsErrors.length === 0, `settingsErrors: ${JSON.stringify(health.json.settingsErrors)}`)
    })

    await item('save', async () => {
      await ensureServer()
      const rel = '日本語 フォルダー/ノート 1.md'
      const first = '# 見出し\n本文です。\n'
      const created = await api('POST', `/api/note?path=${q(rel)}`, { body: { text: first } })
      check(created.status === 201, `create: ${created.status} ${created.text}`)
      let read = await api('GET', `/api/note?path=${q(rel)}`)
      check(read.status === 200 && read.json.text === first, `read after create: ${read.status}`)
      const second = `${first}追記した行。\n`
      const put = await api('PUT', `/api/note?path=${q(rel)}`, { body: { text: second, baseHash: read.json.hash } })
      check(put.status === 200 && put.json.conflict === false, `save: ${put.status} ${put.text}`)
      read = await api('GET', `/api/note?path=${q(rel)}`)
      check(read.status === 200 && read.json.text === second, 'read after save differs')
      check(fs.readFileSync(path.join(vault, rel), 'utf8') === second, 'disk differs')

      fs.writeFileSync(path.join(vault, 'crlf.md'), 'a\r\nb\r\n')
      read = await api('GET', '/api/note?path=crlf.md')
      check(read.status === 200 && read.json.eol === 'crlf' && read.json.text === 'a\nb\n' && read.json.editable, `crlf read: ${read.text}`)
      const crlfPut = await api('PUT', '/api/note?path=crlf.md', { body: { text: 'a\nb\nc\n', baseHash: read.json.hash } })
      check(crlfPut.status === 200, `crlf save: ${crlfPut.status} ${crlfPut.text}`)
      const disk = fs.readFileSync(path.join(vault, 'crlf.md'), 'utf8')
      check(disk === 'a\r\nb\r\nc\r\n', `crlf on disk after save: ${JSON.stringify(disk)}`)
    })

    await item('refuse', async () => {
      await ensureServer()
      for (const rel of ['a\\..\\..\\x.md', '.git/x.md']) {
        const read = await api('GET', `/api/note?path=${q(rel)}`)
        check(read.status === 400, `GET ${rel}: ${read.status}`)
        const write = await api('POST', `/api/note?path=${q(rel)}`, { body: { text: 'x' } })
        check(write.status === 400, `POST ${rel}: ${write.status}`)
      }
      check(!fs.existsSync(path.join(tmp, 'x.md')) && !fs.existsSync(path.join(vault, '.git')), 'a file was written')
    })

    await item('refuse-win', winOnly(async () => {
      await ensureServer()
      for (const rel of ['CON.md', 'a:b.md']) {
        const read = await api('GET', `/api/note?path=${q(rel)}`)
        check(read.status === 400, `GET ${rel}: ${read.status}`)
        const write = await api('POST', `/api/note?path=${q(rel)}`, { body: { text: 'x' } })
        check(write.status === 400, `POST ${rel}: ${write.status}`)
      }
      const long = 'Long Folder Name'
      fs.mkdirSync(path.join(vault, long), { recursive: true })
      fs.writeFileSync(path.join(vault, long, 'x.md'), 'long\n')
      const control = await api('GET', `/api/note?path=${q(`${long}/x.md`)}`)
      check(control.status === 200, `GET ${long}/x.md: ${control.status}`)
      const out = spawnSync('cmd.exe', ['/d', '/c', 'for /d %I in (Long?Folder?Name) do @echo %~snxI'], { cwd: vault, encoding: 'utf8' })
      check(out.status === 0, `short name lookup failed: ${out.status} ${out.stderr}`)
      const short = out.stdout.trim().split(/\r?\n/).pop()?.trim() ?? ''
      if (!short || short.toLowerCase() === long.toLowerCase()) return 'SKIP short names (8.3) are not created on this volume'
      const viaShort = await api('GET', `/api/note?path=${q(`${short}/x.md`)}`)
      check(viaShort.status === 400, `GET ${short}/x.md (short name of "${long}"): ${viaShort.status}`)
      console.log(`INFO refuse-win: short name of "${long}" is ${short}`)
    }))

    await item('hidden', winOnly(async () => {
      await ensureServer()
      const hidden = '隠し フォルダー'
      const shown = '見える フォルダー'
      for (const dir of [hidden, shown]) {
        fs.mkdirSync(path.join(vault, dir), { recursive: true })
        fs.writeFileSync(path.join(vault, dir, 'n.md'), 'n\n')
      }
      const attrib = spawnSync('attrib', ['+h', path.join(vault, hidden)], { encoding: 'utf8' })
      check(attrib.status === 0, `attrib +h failed: ${attrib.status} ${attrib.stdout} ${attrib.stderr}`)
      // 一覧の控えを消すため、ノートを1つ作る（作ると控えが消える）。
      const refresh = await api('POST', `/api/note?path=${q('hidden-refresh.md')}`, { body: { text: '' } })
      check(refresh.status === 201, `cache-busting note: ${refresh.status}`)
      const list = await api('GET', '/api/notes')
      check(list.status === 200, `notes: ${list.status}`)
      check(list.json.folders.includes(shown), `control folder "${shown}" is not listed`)
      check(!list.json.folders.includes(hidden), `hidden folder is listed`)
      check(!list.json.notes.some((n) => n.startsWith(`${hidden}/`)), 'note in hidden folder is listed')
    }))

    await item('junction', winOnly(async () => {
      await ensureServer()
      const link = spawnSync('cmd.exe', ['/d', '/c', 'mklink /J junc ..\\outside'], { cwd: vault, encoding: 'utf8' })
      check(link.status === 0, `mklink /J failed: ${link.status} ${link.stdout} ${link.stderr}`)
      check(fs.existsSync(path.join(vault, 'junc', 'secret.md')), 'junction does not reach the outside folder')
      const read = await api('GET', `/api/note?path=${q('junc/secret.md')}`)
      check(read.status === 400, `GET junc/secret.md: ${read.status}`)
      const write = await api('POST', `/api/note?path=${q('junc/new.md')}`, { body: { text: 'x' } })
      check(write.status === 400, `POST junc/new.md: ${write.status}`)
      const put = await api('PUT', `/api/note?path=${q('junc/secret.md')}`, { body: { text: 'x', baseHash: 'x' } })
      check(put.status === 400, `PUT junc/secret.md: ${put.status}`)
      check(!fs.existsSync(path.join(outside, 'new.md')), 'a note was written outside the vault')
      check(fs.readFileSync(path.join(outside, 'secret.md'), 'utf8') === 'outside\n', 'outside note changed')
      // 一覧の控えを消し、比べるための普通のフォルダーも作る（作ると控えが消える）。
      const control = await api('POST', `/api/note?path=${q('junction-control/n.md')}`, { body: { text: 'n\n' } })
      check(control.status === 201, `control note: ${control.status}`)
      const list = await api('GET', '/api/notes')
      check(list.status === 200, `notes: ${list.status}`)
      check(list.json.folders.includes('junction-control') && list.json.notes.includes('junction-control/n.md'), 'control folder is not listed (list may be stale)')
      check(!list.json.folders.includes('junc') && !list.json.notes.some((n) => n.startsWith('junc/')), 'junction is listed')
    }))

    await item('move-exists', async () => {
      await ensureServer()
      for (const [rel, text] of [['m/a.md', 'A\n'], ['m/b.md', 'B\n'], ['m/case.md', 'C\n']]) {
        const res = await api('POST', `/api/note?path=${q(rel)}`, { body: { text } })
        check(res.status === 201, `create ${rel}: ${res.status}`)
      }
      const move = await api('POST', '/api/move', { body: { from: 'm/a.md', to: 'm/b.md' } })
      check(move.status === 409, `move onto existing note: ${move.status} ${move.text}`)
      check(fs.readFileSync(path.join(vault, 'm', 'a.md'), 'utf8') === 'A\n', 'm/a.md changed')
      check(fs.readFileSync(path.join(vault, 'm', 'b.md'), 'utf8') === 'B\n', 'm/b.md changed')
      // 大文字と小文字だけの変更は、結果を記録するだけ（FAILにしない）。
      let note
      try {
        const caseMove = await api('POST', '/api/move', { body: { from: 'm/case.md', to: 'm/Case.md' } })
        const names = fs.readdirSync(path.join(vault, 'm')).filter((n) => n.toLowerCase() === 'case.md')
        const content = names.length === 1 ? fs.readFileSync(path.join(vault, 'm', names[0]), 'utf8') : null
        note = `status ${caseMove.status}${caseMove.json?.error ? ` (${caseMove.json.error})` : ''}, on disk: ${JSON.stringify(names)}, content kept: ${content === 'C\n'}`
      } catch (error) {
        note = `error ${error.message}`
      }
      console.log(`INFO move-exists case-only rename m/case.md -> m/Case.md: ${note}`)
    })

    await item('trash', async () => {
      await ensureServer()
      const name = `notedock-smoke-${crypto.randomBytes(6).toString('hex')}.md`
      const created = await api('POST', `/api/note?path=${q(name)}`, { body: { text: 'trash me\n' } })
      check(created.status === 201, `create: ${created.status}`)
      const trashed = await api('POST', '/api/trash', { body: { path: name } })
      const gone = !fs.existsSync(path.join(vault, name))
      try {
        check(trashed.status === 200, `trash: ${trashed.status} ${trashed.text}`)
        check(gone, 'note is still in the vault')
        const list = await api('GET', '/api/notes')
        check(list.status === 200 && !list.json.notes.includes(name), 'note is still listed')
        if (WIN) check(fs.existsSync(path.join(vault, '.trash', name)), `not found under <vault>\\.trash\\${name}`)
      } finally {
        if (!WIN && gone) {
          // サーバーは /usr/bin/trash を使う。入れた1つだけを、正確な名前で消す（ゴミ箱の中は一覧しない）。
          const inTrash = path.join(os.homedir(), '.Trash', name)
          const rm = spawnSync('/bin/rm', [inTrash], { encoding: 'utf8' })
          if (rm.status === 0) console.log(`INFO trash cleanup: removed ~/.Trash/${name}`)
          else {
            trashLeft.push(inTrash)
            console.log(`INFO trash cleanup: could not remove ~/.Trash/${name} (left in Trash): ${rm.stderr.trim()}`)
          }
        }
      }
    })

    await item('token-reuse', async () => {
      const before = await ensureServer()
      const { token, port } = { token: before.token, port: before.info.port }
      await stopGracefully(before.child)
      check(await waitPortFree(port, 10000), 'old server did not release its port')
      const child = startServer()
      const info = await waitServing((i) => i.pid === child.pid, { child })
      current = { child, info, token: info.token }
      check(info.port === port, `port changed: ${port} -> ${info.port}`)
      const health = await request(info.port, 'GET', '/api/health', { token })
      check(health.status === 200, `health with the previous token: ${health.status} (new server.json token ${info.token === token ? 'same' : 'differs'})`)
    })

    // 右の列とパネルの覚えた値（0.1.23）。止めて立て直しても、index.html の <body data-panels> に入っているか。遅れて届いた古い操作では変わらないか。
    await item('panels', async () => {
      const before = await ensureServer()
      const { token, port } = { token: before.token, port: before.info.port }
      for (const panels of [{ 'side-off': [true, 5], 'files-shown': [true, 5] }, { 'files-shown': [false, 7] }, { 'files-shown': [true, 6] }]) {
        const put = await request(port, 'PUT', '/api/panels', { token, body: { panels } })
        check(put.status === 200, `save: ${put.status} ${put.text}`)
      }
      const refused = await request(port, 'PUT', '/api/panels', { body: { panels: { 'side-off': [false, 9] } } })
      check(refused.status === 401, `save without token: ${refused.status}`)
      await stopGracefully(before.child)
      check(await waitPortFree(port, 10000), 'old server did not release its port')
      const child = startServer()
      const info = await waitServing((i) => i.pid === child.pid, { child })
      current = { child, info, token: info.token }
      const page = await request(info.port, 'GET', '/', {})
      check(page.text.includes(`data-panels='{"side-off":[true,5],"files-shown":[false,7]}'`), `page after restart: ${page.text.match(/<body[^>]*>/)?.[0]}`)
    })

    // リンクの索引（GET /api/backlinks）を初めて作っている途中にも、ほかの問い合わせが先に返るか。
    // 実行ファイル（Deno）と Node で、順番の譲り方が違ったことがあるので、作った実行ファイルで確かめる。
    // 時間の長さそのものでは判定しない（遅いパソコンで揺れるため）。ノートの読み込みが、索引より先に、索引にかかった時間の半分より短く返るかを見る。
    await item('backlinks-yield', async () => {
      const many = path.join(vault, 'many-notes')
      const count = 3000
      fs.mkdirSync(path.join(vault, 'Tasks'), { recursive: true })
      fs.writeFileSync(path.join(vault, 'Tasks', 'smoke-task.md'), '---\ntitle: smoke\ntype: task\nstatus: 未着手\n---\n')
      const line = '本文の行です。[[ほか]] と [x](../Tasks/other.md)\n'.repeat(20)
      for (let i = 0; i < count; i++) {
        const dir = path.join(many, String(i % 30))
        if (i < 30) fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, `n${i}.md`), `# ${i}\n${line}${i % 100 === 0 ? '- [ ] [→タスク](../../Tasks/smoke-task.md)\n' : ''}`)
      }
      try {
        // ノートの一覧は10秒覚えるので、書いたノートが一覧に入るように、サーバーを起動し直す。
        const before = await ensureServer()
        const port = before.info.port
        await stopGracefully(before.child)
        check(await waitPortFree(port, 10000), 'old server did not release its port')
        const child = startServer()
        const info = await waitServing((i) => i.pid === child.pid, { child })
        current = { child, info, token: info.token }
        const started = Date.now()
        let indexDone = null
        const index = api('GET', `/api/backlinks?path=${q('Tasks/smoke-task.md')}`).then((res) => {
          indexDone = Date.now() - started
          return res
        })
        await sleep(20)
        if (indexDone !== null) {
          await index
          return `SKIP the index was built before the probe was sent (${indexDone} ms)`
        }
        const sent = Date.now() - started
        const note = await api('GET', '/api/note?path=home.md')
        const noteMs = Date.now() - started - sent
        const pendingAtNote = indexDone === null
        const res = await index
        console.log(`INFO backlinks-yield: note took ${noteMs} ms (sent at ${sent} ms), index of ${count} notes took ${indexDone} ms`)
        check(note.status === 200, `note: ${note.status}`)
        check(res.status === 200 && Array.isArray(res.json?.notes), `backlinks: ${res.status} ${res.text.slice(0, 200)}`)
        check(res.json.notes.length === count / 100, `backlinks found ${res.json.notes.length}, expected ${count / 100}`)
        check(pendingAtNote, `the note waited until the index was built (note ${noteMs} ms, index ${indexDone} ms)`)
        check(noteMs * 2 < indexDone, `the note waited more than half of the index time (note ${noteMs} ms, index ${indexDone} ms)`)
      } finally {
        fs.rmSync(many, { recursive: true, force: true })
        fs.rmSync(path.join(vault, 'Tasks', 'smoke-task.md'), { force: true })
      }
    })

    // タグの索引（GET /api/tags）を初めて作っている途中にも、ほかの問い合わせが待たされないか。
    // /api/tags は読み終わる前でも、読めた分だけで loading: true を付けてすぐ返るので、索引より先に返ったかでは比べられない。
    // そこで、loading が消えるまで /api/tags を聞き続ける間に /api/note を何度か送り、いちばん長い待ちを、決まった上限と、索引にかかった時間と比べる。
    // ノートの大きさを混ぜる。ふつうのノート3000件、Markdown の読み取りで1件10ミリ秒を超える中くらいのノート50件（同じフォルダーに並べ、
    // 件数だけで区切ると1回に止まる長さが延びるようにする）、軽い読み方になる長い段落と行（リンクが並ぶ 3MB の段落と 1MB の引用、
    // $ の金額が並ぶ6万文字ほどの1行）。
    // 上限は、いちばん長い待ちを、索引にかかった時間と比べて決める（索引の時間の0.2倍。ただし100ミリ秒より短くはしない）。
    // 前は決まった長さ（Apple シリコンの Mac で150ミリ秒、ほかは500ミリ秒）にしていたが、遅い実行機で1回目に落ちた
    // （0.1.5〜0.1.10 の release-server.yml で、実行機の種類ごとのジョブに数えて6回。どれも流し直すと通った）。
    // いちばん長い待ちは、3MB のノートを軽く読む所の区切れない1手で、その長さは実行機の速さで変わる（Deno 2.9.8 の Apple シリコンで
    // 約28ミリ秒、優先度を下げて効率コアで動かすと160〜280ミリ秒）。遅い実行機では索引の時間も延びるので、比で見る。
    // 4500行にしたあとは、中くらいのノート1件を区切らずに読む所が最長になることもある（計測では切り分けていない）。
    // いちばん長い待ちを索引の時間で割った値は、今の中身（中くらいのノート4500行）では、手元の Apple シリコンで0.02〜0.04、
    // ほかの作業が同時に動いていたときに0.08〜0.093、効率コアで0.03〜0.04だった。0.2倍の上限は、その最大の約2倍になる。
    // Actions の記録の最大0.15は、中くらいのノートが1500行だったころの値（4種類の実行機で、落ちた回も含む）で、4500行では
    // まだ測っていない。
    // 止まる処理を足したときは、次の長さ待たせるので分かる（手元の Apple シリコンでの値）。順番を譲らない（setTimeout を
    // Promise.resolve や setImmediate にした）と、索引のほぼ全部（0.96倍）。時間で区切る処理（sliceMs）を外すと、中くらいのノート
    // 50件を続けて読むので0.47〜0.49倍（効率コアでは0.31〜0.62倍）。軽い読み方（LONG_LINE と LONG_BLOCK）を両方外すと、3MB の
    // ノートで約7.8秒（0.48〜0.49倍）。中くらいのノートは、sliceMs を外したときの差が出るように4500行にした。
    // 外した版のいちばん小さい値（sliceMs を外して効率コアで動かした0.31倍）は、上限の約1.5倍になる。
    const TAGS_WAIT_SHARE = 0.2
    const TAGS_WAIT_FLOOR_MS = 100
    await item('tags-yield', async () => {
      const many = path.join(vault, 'many-tags')
      const count = 3000
      const line = '本文の行です。 #仕事 と [[ほか]] と `#コード` と [#リンク](a.md)。\n'.repeat(20)
      for (let i = 0; i < count; i++) {
        const dir = path.join(many, String(i % 30))
        if (i < 30) fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, `n${i}.md`), `---\ntags: [t${i % 50}]\n---\n# ${i}\n${line}`)
      }
      const heavy = path.join(many, 'heavy')
      fs.mkdirSync(heavy)
      const medium = '本文の行です。 #中くらい と **太字** と [x](y.md) と `code`。\n'.repeat(4500)
      for (let i = 0; i < 50; i++) fs.writeFileSync(path.join(heavy, `h${String(i).padStart(2, '0')}.md`), medium)
      const repeat = (unit, bytes) => unit.repeat(Math.ceil(bytes / Buffer.byteLength(unit)))
      fs.writeFileSync(path.join(many, 'big-para.md'), repeat('[文字](https://example.com/a) ', 3_000_000) + ' #大きい段落\n')
      fs.writeFileSync(path.join(many, 'big-quote.md'), '> ' + repeat('[文字](https://example.com/a) #大きい引用 ', 1_000_000) + '\n')
      // $ の金額が並ぶ長い1行（Markdown の読み取りだけで読むと、4万文字で0.5秒ほど止まった）。
      fs.writeFileSync(path.join(many, 'long-dollar.md'), '$100 と '.repeat(8000) + ' #長い行\n')
      try {
        // ノートの一覧は10秒覚えるので、書いたノートが一覧に入るように、サーバーを起動し直す。
        const before = await ensureServer()
        const port = before.info.port
        await stopGracefully(before.child)
        check(await waitPortFree(port, 10000), 'old server did not release its port')
        const child = startServer()
        const info = await waitServing((i) => i.pid === child.pid, { child })
        current = { child, info, token: info.token }
        const started = Date.now()
        let indexMs = null
        let first = null
        let last = null
        const poll = (async () => {
          for (;;) {
            const res = await api('GET', '/api/tags')
            if (!first) first = res
            last = res
            if (res.status !== 200 || res.json?.loading !== true) break
            if (Date.now() - started > 120000) break
            await sleep(20)
          }
          indexMs = Date.now() - started
        })()
        await sleep(20)
        const waits = []
        while (indexMs === null && waits.length < 200) {
          const sent = Date.now()
          const note = await api('GET', '/api/note?path=home.md')
          check(note.status === 200, `note: ${note.status}`)
          waits.push(Date.now() - sent)
          await sleep(30)
        }
        await poll
        const longest = waits.length ? Math.max(...waits) : null
        const limit = Math.max(TAGS_WAIT_FLOOR_MS, Math.round(indexMs * TAGS_WAIT_SHARE))
        console.log(`INFO tags-yield: ${process.platform}-${process.arch} index of ${count} notes took ${indexMs} ms; ${waits.length} note requests while loading, longest ${longest} ms (limit ${limit} ms); first answer loading=${first?.json?.loading}`)
        check(last.status === 200 && Array.isArray(last.json?.tags), `tags: ${last.status} ${last.text.slice(0, 200)}`)
        check(last.json.loading === false, 'tags still loading after 120 s')
        const work = last.json.tags.find((t) => t.name === '仕事')
        check(work?.count === count, `#仕事 count ${work?.count}, expected ${count}`)
        for (const [name, want] of [['中くらい', 50], ['大きい段落', 1], ['大きい引用', 1], ['長い行', 1]]) {
          const tag = last.json.tags.find((t) => t.name === name)
          check(tag?.count === want, `#${name} count ${tag?.count}, expected ${want}`)
        }
        const props = last.json.tags.filter((t) => /^t\d+$/.test(t.name))
        check(props.length === 50 && props.every((t) => t.count === count / 50), `property tags: ${JSON.stringify(props.slice(0, 5))} (${props.length})`)
        check(!last.json.tags.some((t) => t.name === 'コード' || t.name === 'リンク'), 'counted a tag inside code or link text')
        if (!waits.length) return `SKIP the index was built before the probe was sent (${indexMs} ms)`
        check(first.json?.loading === true, 'the first answer was not marked as loading')
        check(longest < limit, `a note request waited ${longest} ms (limit ${limit} ms = ${TAGS_WAIT_SHARE} of the index time ${indexMs} ms, at least ${TAGS_WAIT_FLOOR_MS} ms)`)
      } finally {
        fs.rmSync(many, { recursive: true, force: true })
      }
    })

    // 本文の検索（GET /api/search。0.1.13）で、写しを初めて作る間と、作ったあとに全部のノートを探す間にも、ほかの問い合わせが
    // 待たされないか。ノートの中身は tags-yield と同じ混ぜ方（ふつうのノート3000件、中くらいのノート50件、3MB の段落）。
    // 当たらない語で探す（上限で途中で止まらず、全部のノートを読んで探すため）。上限の決め方は tags-yield と同じ（かかった時間の0.2倍、
    // ただし100ミリ秒より短くはしない）。作ったあとの検索は速く終わり、間に問い合わせを送れないことがあるので、そのときは数字だけ出す。
    await item('search-yield', async () => {
      const many = path.join(vault, 'many-search')
      const count = 3000
      const line = '本文の行です。 #仕事 と [[ほか]] と **太字** の Search Smoke の行。\n'.repeat(20)
      for (let i = 0; i < count; i++) {
        const dir = path.join(many, String(i % 30))
        if (i < 30) fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, `n${i}.md`), `---\naliases: [別名${i}]\n---\n# ${i}\n${line}`)
      }
      const heavy = path.join(many, 'heavy')
      fs.mkdirSync(heavy)
      const medium = '本文の行です。 #中くらい と **太字** と [x](y.md) と \`code\`。\n'.repeat(4500)
      for (let i = 0; i < 50; i++) fs.writeFileSync(path.join(heavy, `h${String(i).padStart(2, '0')}.md`), medium)
      const repeat = (unit, bytes) => unit.repeat(Math.ceil(bytes / Buffer.byteLength(unit)))
      fs.writeFileSync(path.join(many, 'big-para.md'), repeat('[文字](https://example.com/a) ', 3_000_000) + ' 大きい段落の終わり\n')
      try {
        const before = await ensureServer()
        const port = before.info.port
        await stopGracefully(before.child)
        check(await waitPortFree(port, 10000), 'old server did not release its port')
        const child = startServer()
        const info = await waitServing((i) => i.pid === child.pid, { child })
        current = { child, info, token: info.token }
        // search を送ってから終わるまでの間、/api/note を送り続け、待った長さを集める。
        const probe = async (q) => {
          const started = Date.now()
          let doneMs = null
          const searching = api('GET', `/api/search?q=${encodeURIComponent(q)}`).then((res) => {
            doneMs = Date.now() - started
            return res
          })
          await sleep(20)
          const waits = []
          while (doneMs === null && waits.length < 200) {
            const sent = Date.now()
            const note = await api('GET', '/api/note?path=home.md')
            check(note.status === 200, `note: ${note.status}`)
            waits.push(Date.now() - sent)
            await sleep(30)
          }
          const res = await searching
          check(res.status === 200 && Array.isArray(res.json?.notes), `search: ${res.status} ${res.text.slice(0, 200)}`)
          return { res, doneMs, waits, longest: waits.length ? Math.max(...waits) : null, limit: Math.max(TAGS_WAIT_FLOOR_MS, Math.round(doneMs * TAGS_WAIT_SHARE)) }
        }
        const build = await probe('どこにもない語')
        const again = await probe('どこにもない語その2')
        console.log(`INFO search-yield: ${process.platform}-${process.arch} first search (builds the copy of ${count + 51} notes) took ${build.doneMs} ms; ${build.waits.length} note requests, longest ${build.longest} ms (limit ${build.limit} ms). second search took ${again.doneMs} ms; ${again.waits.length} note requests, longest ${again.longest} ms`)
        check(build.res.json.notes.length === 0 && again.res.json.notes.length === 0, 'found a note for a word that is in no note')
        const hit = await api('GET', `/api/search?q=${encodeURIComponent('search smoke')}`)
        check(hit.status === 200 && hit.json.notes.length === 50 && hit.json.more === true, `hits: ${hit.json?.notes?.length} more=${hit.json?.more}`)
        const end = await api('GET', `/api/search?q=${encodeURIComponent('大きい段落の終わり')}`)
        check(end.status === 200 && end.json.notes.length === 1 && end.json.notes[0].path.endsWith('big-para.md'), `big note: ${end.text.slice(0, 200)}`)
        if (!build.waits.length) return `SKIP the copy was built before the probe was sent (${build.doneMs} ms)`
        check(build.longest < build.limit, `a note request waited ${build.longest} ms while building (limit ${build.limit} ms)`)
        if (again.waits.length) check(again.longest < again.limit, `a note request waited ${again.longest} ms while searching (limit ${again.limit} ms)`)
      } finally {
        fs.rmSync(many, { recursive: true, force: true })
      }
    })

    // Polaris Planner と連動：オンの読み、仕事を足す、完了。試験用のノートと .obsidian を今の Vault に足し、終わったら消してオフに戻す。
    await item('polaris', async () => {
      const had = fs.readdirSync(vault)
      const settingsFile = path.join(vaultDir, 'settings.json')
      const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
      try {
        writePolarisVault(vault)
        // ノートの一覧は10秒覚えるので、書いたノートが一覧に入るように、サーバーを起動し直す。
        const before = await ensureServer()
        await stopGracefully(before.child)
        check(await waitPortFree(before.info.port, 10000), 'old server did not release its port')
        const child = startServer()
        const info = await waitServing((i) => i.pid === child.pid, { child })
        current = { child, info, token: info.token }
        const read = async () => (await api('GET', `/api/polaris?date=${TODAY}`)).json
        check((await read())?.on === false, 'linked before it was turned on')
        const on = await api('PUT', '/api/settings', { body: { polarisLink: true } })
        check(on.status === 200, `turn on: ${on.status} ${on.text}`)
        const view = await read()
        check(view?.active === true && view.readOnly === null, `view: ${JSON.stringify(view).slice(0, 300)}`)
        check(view.groups.map((g) => `${g.name}${g.steps.length}`).join() === '仕事4,勉強4' && view.tasks.length === 4, `goals and tasks: ${JSON.stringify(view.groups).slice(0, 300)}`)
        const title = 'サムネの案を3つ出す'
        const id = `03_タスク/${title}.md`
        const text = (rel) => fs.readFileSync(path.join(vault, rel), 'utf8')
        const daily = polarisNotePath('daily')
        const added = await api('POST', '/api/polaris/task', { body: { title, project: '02_プロジェクト/動画づくり.md', date: TODAY, today: TODAY, now: NOW } })
        check(added.status === 201 && added.json.path === id, `add: ${added.status} ${added.text}`)
        check(text(id).includes('状態: これから') && text(daily).includes(`- [ ] [[${title}]]\n`), `after add: ${text(daily)}`)
        check((await read()).tasks.some((task) => task.id === id && !task.done), 'the added task is not in the tasks of today')
        const done = await api('POST', '/api/polaris/done', { body: { id, done: true, date: TODAY } })
        check(done.status === 200 && done.json.done === true, `done: ${done.status} ${done.text}`)
        check(text(id).includes('状態: 完了') && text(daily).includes(`- [x] [[${title}]]\n`), `after done: ${text(id)}`)
        check((await read()).tasks.some((task) => task.id === id && task.done), 'the task is not shown as done')
      } finally {
        const off = await api('PUT', '/api/settings', { body: { polarisLink: false } }).catch(() => null)
        for (const name of fs.readdirSync(vault)) if (!had.includes(name)) fs.rmSync(path.join(vault, name), { recursive: true, force: true })
        check(off?.status === 200 && fs.readFileSync(settingsFile, 'utf8') === `${JSON.stringify(settings, null, 2)}\n`, 'settings.json did not go back after turning it off')
      }
    })

    // Claude アプリを開き直すプログラムの起動（0.1.19。Macだけ）。中身は、受け取った引数と親の番号を書くだけの代役に替える。アプリには触らない。
    if (process.platform === 'darwin') {
      await item('restart', async () => {
        const out = path.join(tmp, "restart it's $HOME.json")
        const script = `ObjC.import('Foundation')
function run(args) {
  $.NSThread.sleepForTimeInterval(1)
  const me = Application.currentApplication(); me.includeStandardAdditions = true
  const parent = me.doShellScript('/bin/ps -o ppid= -p ' + Number($.NSProcessInfo.processInfo.processIdentifier)).trim()
  $(JSON.stringify({ args, parent })).writeToFileAtomicallyEncodingError(args[1], true, 4, null)
}`
        launchRestart({ pid: 4242, path: out }, 'ja', script)
        const deadline = Date.now() + 20000
        while (!fs.existsSync(out) && Date.now() < deadline) await sleep(50)
        check(fs.existsSync(out), 'the program did not run')
        const got = JSON.parse(fs.readFileSync(out, 'utf8'))
        check(JSON.stringify(got.args) === JSON.stringify(['4242', out, ...WINDOW_TEXT.ja]), `arguments: ${JSON.stringify(got.args)}`)
        check(got.parent === '1', `the program is still a child of ${got.parent}`)
      })
    }

    // 新しい版のダウンロード（0.1.19）。サーバーと同じ部品を、この実行環境で動かす。GitHub には行かず、curl は自分自身を代役にする。
    await item('update', async () => {
      const dir = path.join(tmp, 'curl')
      const updateState = path.join(tmp, 'update state')
      fs.mkdirSync(dir)
      fs.mkdirSync(updateState)
      const body = crypto.randomBytes(1024 * 1024)
      const bodyFd = fs.openSync(path.join(dir, 'body'), 'w')
      const hash = crypto.createHash('sha256')
      for (let i = 0; i < 80; i++) {
        fs.writeSync(bodyFd, body)
        hash.update(body)
      }
      fs.closeSync(bodyFd)
      const size = 80 * body.length
      const target = targetOf()
      const name = `notedock-server-${target}${WIN ? '.exe' : ''}`
      fs.writeFileSync(
        path.join(dir, 'release.ts'),
        `export const VERSION = "9.9.9"\nexport const BASE_URL = "https://github.com/kuma8088/notedock/releases/download/server-v9.9.9/"\nexport const ASSETS = {\n  "${target}": { file: "${name}", size: ${size}, sha256: "${hash.digest('hex')}" },\n}\n`,
      )
      // 作った実行ファイルのときは、写しを起動する（Deno 2.7.5 では、自分自身を起動すると引数が書き換わるため）。
      let [self, selfArgs] = selfCommand()
      if (globalThis.Deno && !selfArgs.length) {
        fs.copyFileSync(self, path.join(tmp, WIN ? 'curl-fake.exe' : 'curl-fake'))
        self = path.join(tmp, WIN ? 'curl-fake.exe' : 'curl-fake')
      }
      const make = () => createUpdater({ stateDir: updateState, curl: [self, ...selfArgs, '--curl', dir], lookApp: async () => ({ count: 1, startedAt: 1 }) })
      const bin = binFile(updateState, '9.9.9')
      const names = () => fs.readdirSync(path.join(updateState, 'bin')).sort().join()
      const ended = async (updater) => {
        const deadline = Date.now() + 60000
        while (updater.status()?.stage === 'downloading' && Date.now() < deadline) await sleep(20)
        return updater.status()?.stage
      }
      const done = WIN ? 'manual' : 'ready'

      // 途中で止めると、curl も止まり、途中のファイルが残らない。
      fs.writeFileSync(path.join(dir, 'hang'), '')
      const stopping = make()
      await stopping.check()
      check(stopping.status()?.stage === 'available', `after the check: ${JSON.stringify(stopping.status())} result=${stopping.result()}`)
      stopping.download()
      const deadline = Date.now() + 30000
      while (stopping.status().percent !== 100 && Date.now() < deadline) await sleep(20)
      check(stopping.status().percent === 100, `percent: ${JSON.stringify(stopping.status())}`)
      const curlPid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'))
      stopping.stop()
      await ended(stopping)
      await sleep(500)
      let curlAlive = true
      try {
        process.kill(curlPid, 0)
      } catch {
        curlAlive = false
      }
      check(!curlAlive, 'curl is still running after stop()')
      check(names() === '', `files left after stop(): ${names()}`)
      fs.rmSync(path.join(dir, 'hang'))

      // 2つ同時に取りに行っても、どちらも成功し、先に置いたほうを使う。
      let gap = 0
      let last = Date.now()
      const ticker = setInterval(() => {
        gap = Math.max(gap, Date.now() - last)
        last = Date.now()
      }, 5)
      const two = [make(), make()]
      for (const one of two) await one.check()
      for (const one of two) one.download()
      for (const one of two) check((await ended(one)) === done, `stage: ${JSON.stringify(one.status())}`)
      clearInterval(ticker)
      console.log(`INFO update: longest pause while downloading and checking 2 x 80MB: ${gap}ms`)
      check(names() === '9.9.9', `files: ${names()}`)
      const first = fs.statSync(bin)
      check(first.size === size && (WIN || (first.mode & 0o777) === 0o755), `size ${first.size} mode ${first.mode.toString(8)}`)

      // もうあるファイルは、リンクでも、リンクを使えないときの置き方でも変えない。
      const part = path.join(dir, 'part')
      const noLink = () => {
        throw new Error('not supported')
      }
      fs.writeFileSync(part, 'other')
      await placeFile(part, bin)
      await placeFile(part, bin, noLink)
      check(fs.statSync(bin).size === size && fs.statSync(bin).mtimeMs === first.mtimeMs, 'the existing file was replaced')
      await placeFile(part, path.join(dir, 'placed'), noLink)
      check(fs.readFileSync(path.join(dir, 'placed'), 'utf8') === 'other', 'could not place without a link')
      check(!fs.existsSync(part), 'copied instead of moving: an unfinished file can appear under the final name')

      // 自動の確認を切って再起動を頼むと、次に起動したサーバーは、確認しなくてもその版の段階を知らせる。
      two[0].setAutomatic(false)
      two[0].rememberRestart()
      const next = make()
      next.status()
      await sleep(50)
      check(next.result() === null && next.status()?.version === '9.9.9' && next.status().stage === done, `after the restart: ${JSON.stringify(next.status())}`)
    })

    await item('single', async () => {
      await ensureServer()
      const second = startServer()
      const result = await waitExit(second, 60000)
      if (!result) {
        second.kill('SIGKILL')
        throw new Error('second server did not exit within 60s')
      }
      check(result.code === ALREADY_RUNNING, `second server exit code: ${result.code} signal: ${result.signal}`)
      const health = await api('GET', '/api/health')
      check(health.status === 200, `first server stopped answering: ${health.status}`)
    })

    await item('stale', async () => {
      const old = await ensureServer()
      old.child.kill('SIGKILL')
      check(await waitExit(old.child, 10000), 'first server did not die')
      serverPids.delete(old.child.pid)
      check(fs.existsSync(path.join(vaultDir, 'server.lock')), 'no lock left after the forced kill (cannot test)')
      const child = startServer()
      const info = await waitServing((i) => i.pid === child.pid, { child })
      current = { child, info, token: info.token }
      const health = await api('GET', '/api/health')
      check(health.status === 200, `new server health: ${health.status}`)
    })

    // 起動役ごとサーバーを起動し、起動役を強制終了したあとのポートを見る。
    async function launcherRun(watch) {
      const previousToken = current?.token
      if (current) {
        const port = current.info.port
        await stopGracefully(current.child)
        await waitPortFree(port, 10000)
        current = null
      }
      const previous = readJson()?.pid
      // --watch-parent のサーバーが GitHub へ新しい版を確認しに行かないように、自動の確認を切っておく（0.1.19）。
      fs.writeFileSync(path.join(stateDir, 'update-settings.json'), '{"check":false}')
      const launcher = startLauncher(watch ? ['--watch-parent'] : [])
      const info = await waitServing((i) => i.pid !== previous && i.pid !== launcher.pid, { child: launcher })
      if (previousToken) {
        // 普通に止めて起動し直しても、前の合言葉が使える。
        const health = await request(info.port, 'GET', '/api/health', { token: previousToken })
        if (health.status !== 200) {
          launcher.kill('SIGKILL')
          await stopOurServer(info.pid)
          throw new Error(`health with the token from before the restart: ${health.status}`)
        }
      }
      launcher.kill('SIGKILL')
      check(await waitExit(launcher, 10000), 'launcher did not die')
      return info
    }

    await item('parent', async () => {
      const info = await launcherRun(true)
      const started = Date.now()
      const free = await waitPortFree(info.port, PARENT_WAIT_MS)
      if (free) serverPids.delete(info.pid)
      else await stopOurServer(info.pid)
      check(free, `port ${info.port} still in use ${PARENT_WAIT_MS / 1000}s after the launcher was killed`)
      console.log(`INFO parent: port released ${((Date.now() - started) / 1000).toFixed(1)}s after the launcher was killed`)
    })

    await item('parent-control', async () => {
      const info = await launcherRun(false)
      const deadline = Date.now() + PARENT_WAIT_MS
      // 生きているかは、ポートが開いているかではなく、このVaultの印を付けて答えるかで見る。
      let freed = false
      while (Date.now() < deadline) {
        if (!(await serving(info.port))) {
          freed = true
          break
        }
        await sleep(500)
      }
      await stopOurServer(info.pid, 'SIGTERM')
      let stopped = await waitPortFree(info.port, 10000)
      if (!stopped) {
        await stopOurServer(info.pid)
        stopped = await waitPortFree(info.port, 5000)
      }
      if (stopped) serverPids.delete(info.pid)
      check(!freed, 'server stopped answering without --watch-parent')
      check(stopped, 'could not stop the server afterwards')
    })
  } finally {
    // 片づけ：起動したものを止め、一時フォルダーを消す。
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL')
        await waitExit(child, 5000)
      }
    }
    // 番号だけが残っているものは、まだ自分のサーバーだと確かめられたときだけ止める。
    let leftover = 0
    for (const pid of serverPids.keys()) {
      if (await isOurServer(pid)) {
        killPid(pid)
        leftover += 1
      }
    }
    if (leftover) console.log(`INFO cleanup: stopped ${leftover} leftover server(s) confirmed by pid + vault header`)
    await sleep(300)
    let removed = false
    for (let i = 0; i < 10 && !removed; i++) {
      try {
        fs.rmSync(tmp, { recursive: true, force: true })
        removed = !fs.existsSync(tmp)
      } catch {
        await sleep(500)
      }
    }
    console.log(removed ? 'INFO cleanup: servers stopped, temp folder removed' : `INFO cleanup: could not remove ${tmp}`)
    if (trashLeft.length) console.log(`INFO cleanup: left in Trash: ${trashLeft.join(', ')}`)
  }
  console.log(failed ? `RESULT ${failed} FAIL` : 'RESULT no FAIL')
  return failed ? 1 : 0
}
