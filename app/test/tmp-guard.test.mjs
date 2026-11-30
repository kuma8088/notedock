// テストが一時フォルダーを makeTempDir（tmp.mjs）を通さずに作っていないかを見張る（BL-026）。
// 通さずに作ると、テストの終わりに消えず、$TMPDIR にたまる。
// 許すのは tmp.mjs と、自分で消している durable.test.mjs・smoke/binary.mjs だけ。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url))
const ALLOWED = new Set(['tmp.mjs', 'durable.test.mjs', 'smoke/binary.mjs'])
// このファイル自身が見つからないように、探す言葉を分けて書く。
const PATTERN = new RegExp(['mkd' + 'temp', 'tmp' + 'dir\\('].join('|'))

function listFiles(dir, prefix = '') {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix + e.name
    if (e.isDirectory()) out.push(...listFiles(path.join(dir, e.name), rel + '/'))
    else if (/\.(mjs|cjs|js|ts)$/.test(e.name)) out.push(rel)
  }
  return out
}

test('テストは一時フォルダーを makeTempDir で作る（Node の一時フォルダーの関数を直接使わない）', () => {
  const found = []
  for (const rel of listFiles(TEST_DIR)) {
    if (ALLOWED.has(rel)) continue
    const lines = fs.readFileSync(path.join(TEST_DIR, rel), 'utf8').split('\n')
    lines.forEach((line, i) => {
      if (PATTERN.test(line)) found.push(`${rel}:${i + 1}: ${line.trim()}`)
    })
  }
  assert.deepEqual(found, [], 'makeTempDir（./tmp.mjs）を使ってください')
})
