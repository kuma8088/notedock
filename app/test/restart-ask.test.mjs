// 再起動の確認の画面（0.1.19）のうち、DOM を使わずに決めるところと、文の分け方。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { restartHolds, runRestart } from '../src/dialogs.mjs'
import { TABLES } from '../src/i18n/tables.mjs'
import { richBlocks } from '../src/rich-text.mjs'

function setup({ saved = 'saved', answer = 'quitting' } = {}) {
  const seen = []
  const timers = []
  const run = runRestart({
    save: async () => {
      seen.push('save')
      if (saved instanceof Error) throw saved
      return saved
    },
    restart: async () => {
      seen.push('restart')
      if (answer instanceof Error) throw answer
      return answer
    },
    show: (stage) => seen.push(stage),
    setTimer: (fn, ms) => timers.push({ fn, ms }),
  })
  return { seen, timers, run }
}

test('保存しきれないノートがあれば、サーバーに頼まない', async () => {
  for (const saved of ['conflict', 'failed', '', new Error('x')]) {
    const { seen, timers, run } = setup({ saved })
    await run
    assert.deepEqual(seen, ['save', 'saveFailed'], String(saved))
    assert.equal(timers.length, 0)
  }
})

test('保存してから頼み、5秒後にアプリの確認の選び方、2分後にまだ再起動していないことを出す', async () => {
  const { seen, timers, run } = setup()
  await run
  assert.deepEqual(seen, ['save', 'restart', 'quitting'])
  assert.deepEqual(timers.map((timer) => timer.ms), [5000, 120_000])
  for (const timer of timers) timer.fn()
  assert.deepEqual(seen.slice(3), ['asking', 'waiting'])
})

test('窓を閉じられないのは、終了を頼んでから5秒後に選び方が出るまでのあいだだけ', () => {
  assert.deepEqual(['saveFailed', 'quitting', 'asking', 'waiting', 'notFound', 'offline'].filter(restartHolds), ['quitting'])
})

test('頼めなかったときは、終了を待つ文を出さない', async () => {
  for (const [answer, stage] of [['notFound', 'notFound'], ['stale', 'stale'], [new Error('x'), 'offline']]) {
    const { seen, timers, run } = setup({ answer })
    await run
    assert.deepEqual([seen, timers.length], [['save', 'restart', stage], 0])
  }
})

test('文を、段落・注意・番号・箇条書きと太字に分ける', () => {
  assert.deepEqual(richBlocks('a <b>\n\n**x** y\n\n1. one\n2. two **z**\n\n- p\n- q'), [
    { kind: 'text', items: [[{ text: 'a <b>', bold: false }]] },
    { kind: 'warn', items: [[{ text: 'x', bold: true }, { text: ' y', bold: false }]] },
    { kind: 'ol', items: [[{ text: 'one', bold: false }], [{ text: 'two ', bold: false }, { text: 'z', bold: true }]] },
    { kind: 'ul', items: [[{ text: 'p', bold: false }], [{ text: 'q', bold: false }]] },
  ])
})

test('更新と再起動の文は、en と ja で同じ組み立てで、読まない印が残らない', () => {
  const keys = Object.keys(TABLES.ja).filter((key) => /^(main\.(update|restart)|dialogs\.restart|hotkey-settings\.update)\b/.test(key))
  assert.ok(keys.length > 25)
  const shape = (text) => richBlocks(text).map(({ kind, items }) => [kind, items.length])
  for (const key of keys) {
    assert.deepEqual(shape(TABLES.en[key]), shape(TABLES.ja[key]), key)
    for (const lang of ['en', 'ja']) for (const { items } of richBlocks(TABLES[lang][key])) for (const { text } of items.flat()) assert.doesNotMatch(text, /\*\*|^\d+\. |【|\n/, key)
  }
  assert.deepEqual(shape(TABLES.ja['main.update.manual']), [['text', 1], ['warn', 1], ['text', 1], ['text', 1], ['ol', 5]])
  assert.deepEqual(shape(TABLES.ja['dialogs.restart.body']), [['text', 1], ['warn', 1], ['ul', 4]])
})
