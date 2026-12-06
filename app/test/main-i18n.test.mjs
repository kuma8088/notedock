// main.mjs の文字（0.1.8 英語化。A-004 log-023・log-024）。main.mjs は DOM と結び付いていて読み込めないので、ソースから確かめる。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import table from '../src/i18n/main.mjs'

const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')

// チャットの画像の案内の定数と splitChatImages を取り出して動かす。
function loadSplit() {
  const start = main.indexOf("const CHAT_IMAGE_NOTE = ")
  const fnAt = main.indexOf('export function splitChatImages(')
  const end = main.indexOf('\n}\n', fnAt) + 3
  assert.ok(start > 0 && fnAt > start && end > fnAt)
  const code = main.slice(start, end).replace('export function', 'function')
  return new Function(`${code}\nreturn { splitChatImages, CHAT_IMAGE_NOTE, CHAT_IMAGE_ONLY, CHAT_IMAGE_ONLY_BODIES }`)()
}

test('チャットの画像の案内：Claude に送る文は表示の言語に関わらず英語で、表から引かない', () => {
  const { CHAT_IMAGE_NOTE, CHAT_IMAGE_ONLY } = loadSplit()
  assert.equal(CHAT_IMAGE_NOTE, 'Attached images (open them with Read):')
  assert.equal(CHAT_IMAGE_ONLY, 'Please look at the attached images.')
  assert.ok(main.includes('text = `${text || CHAT_IMAGE_ONLY}\\n\\n${CHAT_IMAGE_NOTE}\\n${images.map'))
})

test('チャットの画像の案内：0.1.7 までの日本語の案内も、0.1.8 の英語の案内も、本文と画像に分ける', () => {
  const { splitChatImages, CHAT_IMAGE_ONLY_BODIES } = loadSplit()
  const en = 'hello\n\nAttached images (open them with Read):\n- /tmp/x/chat/a.png\n- /tmp/x/chat/b.jpg'
  const ja = 'こんにちは\n\n添付した画像（Readで開いて見てください）:\n- /tmp/x/chat/c.png'
  assert.deepEqual(splitChatImages(en), { body: 'hello', images: ['a.png', 'b.jpg'] })
  assert.deepEqual(splitChatImages(ja), { body: 'こんにちは', images: ['c.png'] })
  assert.deepEqual(splitChatImages('no images'), { body: 'no images', images: [] })
  // 本文に案内の文字を書いていても、先に出てきた案内で分ける。
  assert.deepEqual(splitChatImages('a\n\n添付した画像（Readで開いて見てください）:\n- /p/d.png\nAttached images (open them with Read):'), { body: 'a', images: ['d.png', 'Attached images (open them with Read):'] })
  // 画像だけ送ったときの本文は、古い文も新しい文も吹き出しに出さない。
  assert.deepEqual(CHAT_IMAGE_ONLY_BODIES, ['Please look at the attached images.', '添付した画像を見てください。'])
  assert.ok(main.includes('if (body && !CHAT_IMAGE_ONLY_BODIES.includes(body)) row.append(body)'))
})

// main.mjs に書いたキー（'main.…'）。数で文を変えるキーは .one と .other が表にある。
const usedKeys = [...new Set([...main.matchAll(/'(main\.[\w.]+)'/g)].map((m) => m[1]))]

test('main.mjs が使うキーは、en と ja の表にある（数で変えるキーは one と other）', () => {
  assert.ok(usedKeys.length > 150, String(usedKeys.length))
  for (const lang of ['en', 'ja']) {
    for (const key of usedKeys) {
      const has = key in table[lang] || (`${key}.one` in table[lang] && `${key}.other` in table[lang])
      assert.ok(has, `${lang} ${key}`)
    }
  }
})

test('表の main のキーは、どれも main.mjs で使っている', () => {
  const used = new Set(usedKeys)
  for (const key of Object.keys(table.en)) {
    assert.ok(used.has(key) || used.has(key.replace(/\.(one|other)$/, '')), key)
  }
})

test('数で文を変えるキーは tn で引く（t で引くと .one・.other のない名前が出てしまう）', () => {
  const counted = new Set(Object.keys(table.en).filter((key) => /\.(one|other)$/.test(key)).map((key) => key.replace(/\.(one|other)$/, '')))
  assert.ok(counted.size >= 9, String(counted.size))
  for (const key of counted) {
    assert.ok(main.split('\n').some((line) => line.includes('tn(') && line.includes(`'${key}'`)), key)
    assert.equal(main.includes(`t('${key}'`), false, key)
  }
})
