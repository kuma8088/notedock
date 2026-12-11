import { expect, test } from 'claude-code/testing'

import { editorUrl, openPrompt, retryPrompt } from './open'

test('editorUrl：何もなければ一番上のページ。表示の言語は en のときも付ける', () => {
  expect(editorUrl({ port: 8801, today: false, lang: 'en' })).toBe('http://localhost:8801/?lang=en')
  expect(editorUrl({ port: 8801, today: false, lang: 'ja' })).toBe('http://localhost:8801/?lang=ja')
})

test('editorUrl：今日のノート、ノートの場所、鍵の付け方', () => {
  expect(editorUrl({ port: 8801, today: true, ticket: 'K1', lang: 'en' })).toBe('http://localhost:8801/?today=1&lang=en#c=K1')
  expect(editorUrl({ port: 8801, today: false, note: '日記/2026 11.md', ticket: 'K1', lang: 'ja' })).toBe(
    `http://localhost:8801/?note=${encodeURIComponent('日記/2026 11.md')}&lang=ja#c=K1`,
  )
  expect(editorUrl({ port: 8801, today: false, note: 'a&lang=ja.md', lang: 'en' })).toBe(`http://localhost:8801/?note=${encodeURIComponent('a&lang=ja.md')}&lang=en`)
  expect(editorUrl({ port: 8801, today: false, ticket: null, lang: 'en' })).toBe('http://localhost:8801/?lang=en')
  // 見出しは # ではなく anchor= で渡す（# のあとは鍵とチャットの番号だけにする。エディターは t・c・s 以外があると鍵を読まない。0.1.16）。
  expect(editorUrl({ port: 8801, today: false, note: '会議メモ.md', anchor: '決めたこと', ticket: 'K1', link: 'L1', lang: 'ja' })).toBe(
    `http://localhost:8801/?note=${encodeURIComponent('会議メモ.md')}&anchor=${encodeURIComponent('決めたこと')}&lang=ja#c=K1&s=L1`,
  )
  expect(editorUrl({ port: 8801, today: false, note: 'a.md', anchor: '', lang: 'en' })).toBe('http://localhost:8801/?note=a.md&lang=en')
})

test('openPrompt：決めた文のとおりに、鍵付きのURLを入れる。Claude に読ませる文なので、表示の言語が ja でも英語', () => {
  expect(openPrompt({ port: 8801, ticket: 'K1', today: false, lang: 'en' })).toBe(
    'Open NoteDock. In the browser panel, call preview_start with http://localhost:8801 and then navigate to http://localhost:8801/?lang=en#c=K1 without doing anything else. (Sent from the "Open note" button above the message box.)',
  )
  const today = openPrompt({ port: 8801, ticket: 'K1', today: true, lang: 'ja' })
  expect(today).toContain('navigate to http://localhost:8801/?today=1&lang=ja#c=K1 without')
  expect(today).toContain(`(Sent from the "Today's note" button above the message box.)`)
})

test('openPrompt：鍵が無いときは #c= を付けない', () => {
  expect(openPrompt({ port: 8801, ticket: null, today: false, lang: 'en' })).not.toContain('#c=')
})

test('retryPrompt：決めた文のとおりに、鍵付きのURLを入れる', () => {
  expect(retryPrompt({ port: 8801, ticket: 'K2', today: false, lang: 'en' })).toBe(
    'NoteDock did not open. Navigate to http://localhost:8801/?lang=en#c=K2 and do not do anything else.',
  )
  expect(retryPrompt({ port: 8801, ticket: 'K2', today: false, lang: 'ja' })).toBe(
    'NoteDock did not open. Navigate to http://localhost:8801/?lang=ja#c=K2 and do not do anything else.',
  )
})
