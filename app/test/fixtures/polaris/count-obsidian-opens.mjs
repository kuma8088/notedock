// サーバーを起動するときに --import で先に読み、fs の関数でパスを受け取ったものを全部見て、.obsidian とその中に触った回数を数える。
// 終わるときに、環境変数 COUNT_OPENS_OUT のファイルへ { calls, hits } を書く。calls はパスを受け取った全部の回数（数える仕掛けが動いた印）。
// 上のフォルダーの一覧（readdir）で .obsidian の名前が見えるだけのときは、受け取ったパスに .obsidian がないので数えない。
// 同期・コールバック・promises のどれも、名前つきの import も数える。中で別の fs の関数を呼ぶ関数は2回以上に数えることがある（0かどうかを見るため）。
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'

const { writeFileSync } = fs
const INSIDE = /(?:^|[\\/])\.obsidian(?:[\\/]|$)/i
const TWO_PATHS = /^(?:rename|copyFile|cp|link|symlink)/
let calls = 0
const hits = []

function see(name, args) {
  for (const arg of args.slice(0, TWO_PATHS.test(name) ? 2 : 1)) {
    if (typeof arg !== 'string' && !(arg instanceof URL) && !Buffer.isBuffer(arg)) continue
    const target = arg instanceof URL ? decodeURIComponent(arg.pathname) : String(arg)
    calls++
    if (INSIDE.test(target)) hits.push(`${name} ${target.slice(target.search(INSIDE)).replace(/^[\\/]/, '')}`)
  }
}

function wrap(owner, name, label) {
  const original = owner[name]
  const counted = function (...args) {
    see(label, args)
    return Reflect.apply(original, this, args)
  }
  // realpath.native や、util.promisify の印も引き継ぐ。
  for (const key of Reflect.ownKeys(original)) {
    if (!['length', 'name', 'prototype'].includes(key)) Object.defineProperty(counted, key, Object.getOwnPropertyDescriptor(original, key))
  }
  if (typeof original.native === 'function') wrap(counted, 'native', `${label}.native`)
  owner[name] = counted
}

for (const [owner, prefix] of [[fs, ''], [fs.promises, 'promises.']]) {
  // 大文字で始まるもの（Stats、ReadStream など）はクラスなので包まない。
  for (const name of Object.keys(owner)) if (typeof owner[name] === 'function' && /^[a-z]/.test(name)) wrap(owner, name, prefix + name)
}
syncBuiltinESMExports()
// 数える仕掛けの試験が、1行ごとに数を見るため。
globalThis.countedOpens = () => hits.length

process.on('exit', () => writeFileSync(process.env.COUNT_OPENS_OUT, JSON.stringify({ calls, hits })))
