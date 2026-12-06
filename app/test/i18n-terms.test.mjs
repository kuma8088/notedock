import test from 'node:test'
import assert from 'node:assert/strict'

import { TABLES } from '../src/i18n/tables.mjs'

// 0.1.8：受け持ちを分けて訳したので、同じ日本語に違う英語が付かないようにする。
// 数で形が変わる .one と .other、CodeMirror の言葉（main.cm.*。CodeMirror の英語に合わせて小文字のものがある）は除く。
test('同じ日本語の文には、どの表でも同じ英語を付ける', () => {
  const byJa = new Map()
  for (const [key, ja] of Object.entries(TABLES.ja)) {
    if (/\.(one|other)$/.test(key) || key.startsWith('main.cm.')) continue
    if (!byJa.has(ja)) byJa.set(ja, [])
    byJa.get(ja).push(key)
  }
  const split = []
  for (const [ja, keys] of byJa) {
    const ens = new Set(keys.map((key) => TABLES.en[key]))
    if (ens.size > 1) split.push(`${ja}: ${keys.map((key) => `${key}=${TABLES.en[key]}`).join(' / ')}`)
  }
  assert.deepEqual(split, [])
})
