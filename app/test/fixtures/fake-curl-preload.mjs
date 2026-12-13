// サーバー（main.mjs）を本物のまま起動し、curl だけを代役（fake-curl.mjs）に替える。node --import で読み込む。
// 置き換えの口を main.mjs に作らないため、node:child_process のほうを替える。FAKE_CURL_DIR は代役のフォルダー。
import cp from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { fileURLToPath } from 'node:url'

const fake = fileURLToPath(new URL('./fake-curl.mjs', import.meta.url))
for (const name of ['execFile', 'spawn']) {
  const real = cp[name]
  cp[name] = (cmd, args, ...rest) => (/curl(\.exe)?$/.test(cmd) ? real(process.execPath, [fake, process.env.FAKE_CURL_DIR, ...args], ...rest) : real(cmd, args, ...rest))
}
syncBuiltinESMExports()
