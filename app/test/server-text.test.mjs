// サーバーの知らせの文字（0.1.8。A-004 log-023・log-024）。文は i18n/server.mjs の表にあり、サーバーは en で動く（テストは ja）。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { setLanguage } from '../src/i18n/index.mjs'
import server from '../src/i18n/server.mjs'
import { checkRequestShape } from '../server/periodic.mjs'
import { checkVaultSettings } from '../server/vault-settings.mjs'
import { makeTempDir } from './tmp.mjs'

const serverDir = fileURLToPath(new URL('../server/', import.meta.url))

function inEnglish(fn) {
  setLanguage('en')
  try {
    return fn()
  } finally {
    setLanguage('ja')
  }
}

test('サーバーで使う server. のキーは全部表にあり、表のキーは全部サーバーで使う', () => {
  const used = new Set()
  for (const name of fs.readdirSync(serverDir).filter((n) => n.endsWith('.mjs'))) {
    const src = fs.readFileSync(path.join(serverDir, name), 'utf8')
    for (const m of src.matchAll(/\b(?:t|say)\('(server\.[\w.]+)'/g)) used.add(m[1])
  }
  assert.ok(used.size >= 40, String(used.size))
  for (const key of used) assert.ok(Object.hasOwn(server.en, key), key)
  assert.deepEqual([...used].sort(), Object.keys(server.en).sort())
})

test('設定の確かめの理由は、英語の表示では英語、日本語の表示では日本語', () => {
  const dir = makeTempDir('server-text-')
  const bad = { attachmentDir: '../x', unlisted: ['ok', 'a/b'], tasks: { soonDays: 99 }, tags: 1, periodic: { root: 'Days', templates: { daily: '../t.md', yearly: 3 } } }
  assert.deepEqual(inEnglish(() => checkVaultSettings(bad, dir).errors), [
    "attachmentDir can't be used: ../x",
    "periodic.templates.daily can't be used: ../t.md",
    'periodic.templates.yearly is not valid',
    "unlisted has a name that can't be used: a/b",
    'tasks.soonDays must be a whole number from 0 to 31: 99',
    'tags must be an object',
  ])
  assert.deepEqual(checkVaultSettings({ tasks: 1 }, dir).errors, ['tasksがオブジェクトではありません'])
  assert.throws(() => inEnglish(() => checkRequestShape({ period: 'x' })), { message: 'period is not valid' })
})

test('サーバーを起動したときの知らせは英語（ブラウザーの外なので en）', () => {
  const run = (args) => {
    try {
      execFileSync(process.execPath, [path.join(serverDir, 'main.mjs'), ...args], { encoding: 'utf8', stdio: 'pipe' })
      return null
    } catch (error) {
      return { code: error.status, err: error.stderr }
    }
  }
  assert.deepEqual(run([]), { code: 2, err: 'Specify --root\n' })
  const missing = path.join(makeTempDir('server-text-'), 'none')
  assert.deepEqual(run(['--root', missing]), { code: 2, err: `The vault folder doesn't exist or can't be read: ${missing}\n` })
})
