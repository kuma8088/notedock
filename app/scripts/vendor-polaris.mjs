// 公開した Polaris Planner の main.js から、計算の部分を src/polaris/core.generated.mjs に取り込む。
//   node scripts/vendor-polaris.mjs <main.js>          切り出して書く（2つの sha256 も一緒に入る）
//   node scripts/vendor-polaris.mjs --check <main.js>  何も書かず、取り込んだものか 0.1.2 までのものと、2つの sha256 が同じかを見る。違えば 1 で終わる
// 引数の誤りや、main.js が読めないときは 2 で終わる。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { HELPERS, USED, coreOf, knownAs, sourceHashes } from '../server/polaris-source.mjs'

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'polaris', 'core.generated.mjs')

function fail(message, code = 2) {
  console.error(`vendor-polaris: ${message}`)
  process.exit(code)
}

// 取り込む中身。NoteDock の画面とサーバーで動くので、Obsidian やブラウザーに触る行があれば止める。
export function generate(text) {
  const body = coreOf(text)
  const missing = [...USED, ...HELPERS].filter((name) => !new RegExp(`^(?:const|function) ${name}\\b|, ${name} = `, 'm').test(body))
  if (missing.length) throw new Error(`計算の部分に、NoteDock が使う名前がありません：${missing.join(', ')}`)
  if (/\b(moment|require|window|document|vault)\b\s*[.(]/.test(body)) throw new Error('計算の部分に、Obsidian に触る行があります')
  const hashes = sourceHashes(text)
  return `// scripts/vendor-polaris.mjs が作る。手で直さない。Polaris Planner（MIT、Copyright (c) 2026 EdgeShift）の計算のうち、NoteDock が使う部分。
export const CORE_SHA256 = '${hashes.core}'
export const COPIED_SHA256 = '${hashes.copied}'

${body}
const core = { ${USED.join(', ')} }
export { core, ${HELPERS.join(', ')} }
`
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const check = args[0] === '--check'
  const [file, ...rest] = check ? args.slice(1) : args
  if (!file || file.startsWith('--') || rest.length) fail('使い方: node scripts/vendor-polaris.mjs [--check] <main.js>')
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    fail(`${file} が読めません: ${error.message}`)
  }
  if (check) {
    const { CORE_SHA256, COPIED_SHA256 } = await import('../src/polaris/core.generated.mjs')
    let hashes
    let known
    try {
      known = knownAs(text, { core: CORE_SHA256, copied: COPIED_SHA256 })
      hashes = sourceHashes(text)
    } catch (error) {
      fail(`切り出せません。作りが変わっています: ${error.message}`, 1)
    }
    if (known === 'older' || known === 'previous') {
      console.log(`vendor-polaris: 2つの sha256 は、${known === 'older' ? '0.1.1 まで' : '0.1.2'}のものと同じです`)
      process.exit()
    }
    const wrong = [['計算の部分', hashes.core, CORE_SHA256], ['書き写した関数', hashes.copied, COPIED_SHA256]].filter(([, now, own]) => now !== own)
    for (const [name, now, own] of wrong) console.error(`vendor-polaris: ${name}が違います（渡した main.js ${now}、取り込んだもの ${own}）`)
    if (wrong.length) process.exit(1)
    console.log('vendor-polaris: 2つの sha256 は、取り込んだものと同じです')
  } else {
    let out
    try {
      out = generate(text)
    } catch (error) {
      fail(error.message, 1)
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true })
    fs.writeFileSync(OUT, out)
    console.log(`vendor-polaris: ${OUT} に書きました（${out.split('\n').length}行）`)
  }
}
