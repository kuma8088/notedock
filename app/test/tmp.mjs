// テストが作った一時フォルダーを覚えておき、プロセスの終わりに消す（BL-026）。
// node --test はテストのファイルを1つずつ別のプロセスで動かすので、ファイルが終わったところで消える。
// テストが失敗したときも、Ctrl+C（SIGINT）や SIGTERM・SIGHUP で止めたときも消す。
// 消すのは、makeTempDir で作ったフォルダーだけ。$TMPDIR の中を名前で探して消すことはしない。
// テストの中で読むものは、テストの間は消さない（消すのはプロセスの終わりだけ）。
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after } from 'node:test'

// テストが fs の関数を mock.method で差し替えても、消すときは本物を使う。
const { mkdtempSync, rmSync, chmodSync, readdirSync, lstatSync } = fs

const made = new Set()
const children = new Set()
const servers = new Set()

// os.tmpdir() の下に「prefix + 6文字」のフォルダーを作り、終わりに消すものとして覚える。
export function makeTempDir(prefix) {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix))
  made.add(dir)
  return dir
}

// 子のプロセス（サーバーなど）を覚えておき、フォルダーを消す前に、まだ動いていれば止める。
// テストが途中で失敗して止め損ねても、子が一時フォルダーに書き続けないようにする。
export function stopOnExit(child) {
  children.add(child)
  child.once?.('exit', () => children.delete(child))
  return child
}

// 同じプロセスの中で待ち受けるサーバー（http・net）を覚えておき、ファイルの全部のテストが終わったとき、
// まだ待ち受けていれば閉じる。失敗したテストが閉じ損ねると、プロセスが終わらず、exit まで届かないため。
export function closeOnExit(server) {
  servers.add(server)
  server.once?.('close', () => servers.delete(server))
  return server
}

function closeServers() {
  for (const server of servers) {
    try {
      server.closeAllConnections?.()
      if (server.listening) server.close()
    } catch {
      // もう閉じている。
    }
  }
  servers.clear()
}

// 権限を 000 にしたまま失敗したテストの分。持ち主の自分には戻せるので、戻してからもう一度消す。
function unlock(p) {
  try {
    const st = lstatSync(p)
    if (st.isSymbolicLink()) return
    chmodSync(p, st.isDirectory() ? 0o700 : 0o600)
    if (st.isDirectory()) for (const name of readdirSync(p)) unlock(path.join(p, name))
  } catch {
    // 戻せないものは、そのまま。
  }
}

function stopChildren() {
  for (const child of children) {
    try {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    } catch {
      // もう終わっている。
    }
  }
  children.clear()
}

let removing = false
export function removeTempDirs() {
  if (removing) return
  removing = true
  stopChildren()
  for (const dir of made) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      unlock(dir)
      try {
        rmSync(dir, { recursive: true, force: true })
      } catch {
        // 消せなくても、テストの結果は変えない。
      }
    }
  }
  made.clear()
  removing = false
}

// ファイルの全部のテストが終わったら、残っている子を止め、残っているサーバーを閉じる。失敗したテストが
// 止め損ねた子が標準出力のパイプを開いたままだったり、サーバーが待ち受けたままだったりすると、
// プロセスが終わらず、exit まで届かないため。
// テストの外で使うスクリプト（corpus.mjs）では、node:test を動かさないように登録しない。
if (process.env.NODE_TEST_CONTEXT || /\.test\.mjs$/.test(process.argv[1] ?? '')) {
  after(() => {
    stopChildren()
    closeServers()
  })
}

process.on('exit', removeTempDirs)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, () => {
    removeTempDirs()
    // ほかに受け手がいなければ、同じシグナルで終わり直す（いつもどおりの終わり方にする）。
    if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
  })
}
