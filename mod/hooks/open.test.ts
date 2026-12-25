import { expect, test } from 'claude-code/testing'

import { editorUrl, openPrompt, retryPrompt, SHOW_PANEL } from './open'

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
    'Open NoteDock. In the browser panel, call preview_start with http://localhost:8801 and then navigate to http://localhost:8801/?lang=en#c=K1 without doing anything else on the page. ' + SHOW_PANEL + ' Do nothing else. (Sent from the "Open note" button above the message box.)',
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
    'NoteDock did not open. Navigate to http://localhost:8801/?lang=en#c=K2 without doing anything else on the page. ' + SHOW_PANEL + ' Do nothing else.',
  )
  expect(retryPrompt({ port: 8801, ticket: 'K2', today: false, lang: 'ja' })).toBe(
    'NoteDock did not open. Navigate to http://localhost:8801/?lang=ja#c=K2 without doing anything else on the page. ' + SHOW_PANEL + ' Do nothing else.',
  )
})

// アプリは、ページを開いてもパネルを前に出さないことがあり、そのことを Claude に知らせないこともある（A-004、2026-12-25）。
test('頼む文：結果の文に頼らず、いつもパネルを出す道具を呼び、出なかったときに押す「開く」も案内するよう頼む', () => {
  expect(SHOW_PANEL).toContain('mcp__ccd_view__show_pane with pane "preview" if you have that tool')
  // NoteDock の言語とアプリの言語が違うことがあるので、ボタンの名前は両方を書かせる（Windows の実機で、英語のアプリに「開く」とだけ案内した。2026-12-25）。
  expect(SHOW_PANEL).toContain('press the "Open" / 「開く」 button')
  expect(SHOW_PANEL).toContain('Write both labels')
  expect(SHOW_PANEL).not.toContain('tool result')
  const o = { port: 8801, ticket: 'K1', today: false, lang: 'ja' as const }
  for (const ask of [openPrompt(o), openPrompt({ ...o, today: true }), retryPrompt(o)]) {
    expect(ask).toContain(SHOW_PANEL)
    // 「ほかに何もするな」は、パネルを出す頼みより後ろに書く（先に書くと、出さずに終わる）。
    expect(ask.indexOf('Do nothing else.')).toBeGreaterThan(ask.indexOf(SHOW_PANEL))
  }
})
