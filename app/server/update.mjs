// 新しいバージョンの確認とダウンロード（0.1.19）。
// 取るのは、決まった GitHub の場所だけ。大きさと指紋（SHA-256）が合ったファイルを置くだけで、実行はしない（起動するのは、届いた Mod）。
import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'

import { replaceFile } from './durable.mjs'
import { lookUpApp } from './restart.mjs'
import { SERVER_VERSION, VERSION_RE, compareVersions } from './version.mjs'

// 配布の一覧。scripts/write-release.mjs が作る。プログラムとして実行せず、文字として読む。
export const RELEASE_URL = 'https://raw.githubusercontent.com/kuma8088/notedock/main/mod/hooks/release.ts'
const baseUrlOf = (version) => `https://github.com/kuma8088/notedock/releases/download/server-v${version}/`

const CHECK_EVERY_MS = 60 * 60 * 1000 // 自動で確認する間隔（AIの判断。Claude アプリが取り込む最長80分より短くする）
const CHECK_TIMEOUT_MS = 60_000 // 一覧を読むのを待つ上限（AIの判断）
const LEFTOVER_MS = 10 * 60 * 1000 // これだけ書き込まれていない途中のファイルは、前の残りとみなして消す
const LOOK_EVERY_MS = 60_000 // Claude アプリを調べ直す間隔
const SETTLE_MS = 2 * 60 * 1000 // Claude アプリの起動から、届くのを待つ長さ（AIの判断）
const PART_MARK = '.update-'

// 自分の種類（mod/hooks/target.ts の Target と同じ名前）。配る実行ファイルでは、process.arch は作ったときの種類になる。
export function targetOf(platform = process.platform, arch = process.arch) {
  const cpu = arch === 'arm64' ? 'aarch64' : 'x86_64'
  return platform === 'win32' ? `${cpu}-pc-windows-msvc` : `${cpu}-apple-darwin`
}

// 置く場所。mod/hooks/install.ts の binPath と同じにする。
export function binFile(stateDir, version, platform = process.platform) {
  const p = platform === 'win32' ? path.win32 : path.posix
  return p.join(stateDir, 'bin', version, platform === 'win32' ? 'notedock-server.exe' : 'notedock-server')
}

// curl の引数。mod/hooks/platform.ts の downloadCmd と同じにする（-R を足さない。置いたファイルの時刻を、ダウンロードした時刻にするため）。
export function curlArgs(url, out) {
  return ['-fsSL', '--proto', '=https', '--proto-redir', '=https', '--speed-limit', '1024', '--speed-time', '60', '-o', out, url]
}

const windowsTool = (...parts) => path.win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...parts)

function curlPath() {
  return process.platform === 'win32' ? windowsTool('curl.exe') : '/usr/bin/curl'
}

// release.ts から、バージョンと自分の種類のファイルを読む。決まった形と1文字でも違えば null。
export function parseRelease(text, target) {
  const only = (re) => {
    const found = [...String(text).matchAll(re)]
    return found.length === 1 ? found[0].slice(1) : null
  }
  const version = only(/^export const VERSION = "([^"]*)"$/gm)?.[0]
  const baseUrl = only(/^export const BASE_URL = "([^"]*)"$/gm)?.[0]
  const asset = only(new RegExp(`^  "${target}": \\{ file: "([^"]*)", size: (\\d+), sha256: "([0-9a-f]{64})" \\},$`, 'gm'))
  if (!version || !VERSION_RE.test(version) || !asset) return null
  const [file, size, sha256] = asset
  if (baseUrl !== baseUrlOf(version)) return null
  if (file !== `notedock-server-${target}${target.includes('windows') ? '.exe' : ''}`) return null
  return { version, url: baseUrl + file, size: Number(size), sha256 }
}

// 置いてあるファイルの時刻と、Claude アプリの起動の時刻を比べる。app は { count, startedAt }（読めなければ null）。
export function placedStage({ fileTime, app, now, platform }) {
  if (platform === 'win32' || app?.count !== 1 || !Number.isFinite(app.startedAt)) return 'manual'
  if (fileTime > app.startedAt) return 'ready'
  return now - app.startedAt < SETTLE_MS ? 'settling' : 'notArrived'
}

// 大きさ、指紋の順に確かめる。約80MBを一度に読むとノートの保存が止まるので、少しずつ読む。
async function matches(file, { size, sha256 }) {
  if (fs.statSync(file).size !== size) return false
  const hash = crypto.createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex') === sha256
}

// 途中のファイルを、上書きせずに置く。既にあれば触らない。置けたか、先にほかが置いたかは、呼ぶ側が中身で確かめる。
export async function placeFile(part, bin, link = fs.linkSync) {
  try {
    link(part, bin)
    return
  } catch (error) {
    if (error.code === 'EEXIST') return
  }
  // リンクを使えないディスク（exFAT など）。写すと、途中のファイルが最終の名前で見えるので、同じディスクの中で名前だけを移す。
  // コマンドは mod/hooks/platform.ts の moveNoReplaceCmd（Mac）と placeCmd（Windows）と同じ。fs の rename は上書きするので使わない。
  const [cmd, args, env] =
    process.platform === 'win32'
      ? [windowsTool('WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', "$ErrorActionPreference = 'Stop'; Move-Item -LiteralPath $env:ND_FROM -Destination $env:ND_TO"], { ...process.env, ND_FROM: part, ND_TO: bin }]
      : ['/bin/mv', ['-n', part, bin], process.env]
  await new Promise((resolve) => execFile(cmd, args, { env, windowsHide: true }, () => resolve()))
}

// curl・lookApp・now・platform・arch・version はテストで替えるため。取る場所は替えられない。
export function createUpdater({ stateDir, version = SERVER_VERSION, platform = process.platform, arch = process.arch, curl = [curlPath()], lookApp = lookUpApp, now = Date.now, link }) {
  const target = targetOf(platform, arch)
  const binRoot = path.join(stateDir, 'bin')
  const settingsFile = path.join(stateDir, 'update-settings.json')
  const restartFile = path.join(stateDir, 'update-restart.json')
  const children = new Set()
  let latest = null // 最後に読めた一覧
  let result = null // 最後の確認。null（まだ）・'ok'・'failed'
  let checking = null
  let job = null // ダウンロードの途中。{ version, size, part, done }
  let failed = null // 失敗したダウンロード。{ version, fileTime }。fileTime は、置き場にあった違うファイルの時刻
  let app = null // { at, info }
  let looking = null
  let timer = null
  let stopped = false

  // 前に「再起動する」で取り込もうとした版（{ version, size }）。自動の確認を切っているか、通信できないと、開き直したあと、届かなかったことが分からないため、起動したときに読む。
  const asked = readAsked()
  function readAsked() {
    try {
      const { version: v, size } = JSON.parse(fs.readFileSync(restartFile, 'utf8'))
      return VERSION_RE.test(v) && Number.isSafeInteger(size) && size > 0 ? { version: v, size } : null
    } catch {
      return null
    }
  }

  // 一度でも一覧を読めたら、記録は使わない。置いたファイルがなくなっていれば、勧めない。
  function newest() {
    const asset = latest ?? (asked && placedTime(asked) !== null ? asked : null)
    return asset && compareVersions(asset.version, version) > 0 ? asset : null
  }

  function track(child) {
    children.add(child)
    child.once('close', () => children.delete(child))
    return child
  }

  async function readLatest() {
    const text = await new Promise((resolve, reject) => {
      const [cmd, ...first] = curl
      track(execFile(cmd, [...first, ...curlArgs(RELEASE_URL, '-')], { timeout: CHECK_TIMEOUT_MS, windowsHide: true }, (error, stdout) => (error ? reject(error) : resolve(stdout))))
    })
    const found = parseRelease(text, target)
    if (!found) throw new Error('release.ts')
    latest = found
    result = 'ok'
  }

  // 確認に失敗しても、前に見つけた版は残す。
  function check() {
    checking ??= readLatest()
      .catch(() => {
        result = 'failed'
      })
      .finally(() => {
        checking = null
      })
    return checking
  }

  // ファイルがない・読めないときはオン。
  function automatic() {
    try {
      return JSON.parse(fs.readFileSync(settingsFile, 'utf8'))?.check !== false
    } catch {
      return true
    }
  }

  function look() {
    looking ??= lookApp().then((info) => {
      app = { at: now(), info }
      looking = null
    })
    return looking
  }

  // 大きさの合うファイルが置いてあれば、その時刻。中身は Mod が使う前に確かめる。
  function placedTime(asset) {
    try {
      const stat = fs.statSync(binFile(stateDir, asset.version, platform))
      return stat.size === asset.size ? stat.mtimeMs : null
    } catch {
      return null
    }
  }

  function removeLeftovers() {
    let names = []
    try {
      names = fs.readdirSync(binRoot)
    } catch {
      // まだ何も置いていない。
    }
    for (const name of names) {
      if (!name.startsWith(PART_MARK)) continue
      const file = path.join(binRoot, name)
      try {
        if (now() - fs.statSync(file).mtimeMs > LEFTOVER_MS) fs.rmSync(file)
      } catch {
        // 消せなければ次の機会に。
      }
    }
  }

  async function download(run) {
    await readLatest()
    const asset = newest()
    if (!asset) return
    Object.assign(run, { version: asset.version, size: asset.size })
    const bin = binFile(stateDir, asset.version, platform)
    const same = async () => {
      if (await matches(bin, asset)) return
      run.fileTime = fs.statSync(bin).mtimeMs
      throw new Error('another file is there')
    }
    if (fs.existsSync(bin)) return await same()
    fs.mkdirSync(binRoot, { recursive: true })
    removeLeftovers()
    run.part = path.join(binRoot, `${PART_MARK}${crypto.randomBytes(8).toString('hex')}`)
    let made
    try {
      const [cmd, ...first] = curl
      const [code] = await once(track(spawn(cmd, [...first, ...curlArgs(asset.url, run.part)], { stdio: 'ignore', windowsHide: true })), 'close')
      if (code !== 0 || stopped) throw new Error('curl')
      if (!(await matches(run.part, asset))) throw new Error('mismatch')
      if (platform !== 'win32') fs.chmodSync(run.part, 0o755)
      // 版のフォルダーは、置く直前に作る（Mod は、フォルダーがあるかで、新しい版が入っているかを見る）。
      made = fs.mkdirSync(path.dirname(bin), { recursive: true })
      await placeFile(run.part, bin, link)
      await same()
    } catch (error) {
      // 自分が作った空のフォルダーは残さない。中身があれば消えない。
      if (made) {
        try {
          fs.rmdirSync(path.dirname(bin))
        } catch {
          // ほかが使い始めている。
        }
      }
      throw error
    } finally {
      fs.rmSync(run.part, { force: true })
    }
  }

  return {
    check,
    automatic,
    result: () => result,
    setAutomatic(on) {
      replaceFile(settingsFile, `${JSON.stringify({ check: on })}\n`, { mode: 0o600 })
    },
    // 起動したときと、そのあと1時間おきに確認する。設定がオフのあいだは確認しない。前に強制的に止められたときの途中のファイルも、起動したときに片づける。
    start() {
      removeLeftovers()
      const tick = () => {
        if (automatic()) check()
      }
      tick()
      timer = setInterval(tick, CHECK_EVERY_MS)
      timer.unref?.()
    },
    // サーバーが終わるとき（止める指示を受けたときと、process の exit）に呼ぶ。動いている curl と、途中のファイルを残さない。
    stop() {
      stopped = true
      clearInterval(timer)
      for (const child of children) child.kill('SIGKILL')
      // Windows では、止めた直後はまだ消せないことがある。ここで投げると、止まる処理とロックを外す処理が続かない。残りは次のダウンロードで消す。
      try {
        if (job?.part) fs.rmSync(job.part, { force: true })
      } catch {
        // 残してよい。
      }
    },
    // ダウンロードを始める。始めたか、もう動いていれば true。新しい版を知らなければ false。
    download() {
      if (job) return true
      const asset = newest()
      if (!asset) return false
      const run = { version: asset.version, size: asset.size, part: null }
      job = run
      failed = null
      run.done = download(run)
        .catch(() => {
          failed = { version: run.version, fileTime: run.fileTime }
        })
        .then(() => (platform === 'win32' ? null : look()))
        .finally(() => {
          job = null
        })
      return true
    },
    // Claude アプリを開き直す前に呼ぶ。書けなくても、開き直しは続ける。
    rememberRestart() {
      const asset = newest()
      try {
        replaceFile(restartFile, `${JSON.stringify({ version: asset.version, size: asset.size })}\n`, { mode: 0o600 })
      } catch (error) {
        console.error(error.message)
      }
    },
    // 画面に知らせる今の段階。新しい版がなければ null。percent はダウンロードの途中だけ。
    status() {
      if (job) {
        let size = 0
        try {
          size = fs.statSync(job.part).size
        } catch {
          // まだ書き始めていない。
        }
        return { version: job.version, stage: 'downloading', percent: Math.min(100, Math.floor((size / job.size) * 100)) }
      }
      const asset = newest()
      if (!asset) return null
      const of = (stage) => ({ version: asset.version, stage, percent: null })
      const fileTime = placedTime(asset)
      if (failed?.version === asset.version && (fileTime === null || fileTime === failed.fileTime)) return of('failed')
      if (fileTime === null) return of('available')
      if (platform !== 'win32') {
        if (!app || now() - app.at >= LOOK_EVERY_MS) look()
        if (!app) return of('settling') // 調べ終わるまでは、画面に何も出さない
      }
      return of(placedStage({ fileTime, app: app?.info, now: now(), platform }))
    },
  }
}
