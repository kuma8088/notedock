import { expect, test } from 'claude-code/testing'

import { addNoteDockLinks, noteOfHref } from './links'

const MAC = { port: 8801, roots: ['/Users/u/notes'], os: 'darwin' as const, lang: 'ja' as const }
const WIN = { port: 8802, roots: ['C:\\Users\\u\\notes'], os: 'win32' as const, lang: 'en' as const }
const nd = (note: string, at: { port: number; lang: string } = MAC) => ` [NoteDock](http://localhost:${at.port}/?note=${encodeURIComponent(note)}&lang=${at.lang})`

test('返事のリンク：Vault の中の .md への Markdown のリンクの後ろに「NoteDock」を足す。元のリンクは残す', () => {
  const text = '計画は [plan](/Users/u/notes/10_Projects/plan.md) にあります。'
  expect(addNoteDockLinks(text, MAC)).toBe(`計画は [plan](/Users/u/notes/10_Projects/plan.md)${nd('10_Projects/plan.md')} にあります。`)
})

test('返事のリンク：足すリンクは鍵とチャットの番号のない editorUrl で、lang= を付ける', () => {
  const out = addNoteDockLinks('[a](/Users/u/notes/a.md)', MAC)
  expect(out).toContain('http://localhost:8801/?note=a.md&lang=ja)')
  expect(out).not.toContain('#')
  expect(addNoteDockLinks('[a](/Users/u/notes/a.md)', { ...MAC, lang: 'en' })).toContain('&lang=en)')
})

test('返事のリンク：空白・日本語・かっこの入った名前、< > で囲んだ場所、%20 の場所、題つきのリンク', () => {
  expect(addNoteDockLinks('[x](</Users/u/notes/会議 メモ.md>)', MAC)).toBe(`[x](</Users/u/notes/会議 メモ.md>)${nd('会議 メモ.md')}`)
  expect(addNoteDockLinks('[x](/Users/u/notes/a%20b.md)', MAC)).toBe(`[x](/Users/u/notes/a%20b.md)${nd('a b.md')}`)
  expect(addNoteDockLinks('[x](/Users/u/notes/a(1).md)', MAC)).toBe('[x](/Users/u/notes/a(1).md) [NoteDock](http://localhost:8801/?note=a%281%29.md&lang=ja)')
  expect(addNoteDockLinks('[x](/Users/u/notes/a.md "題")', MAC)).toBe(`[x](/Users/u/notes/a.md "題")${nd('a.md')}`)
})

test('返事のリンク：1行に2つあれば2つとも、表の中にも足す', () => {
  const text = '| [a](/Users/u/notes/a.md) | [b](/Users/u/notes/b.md) |'
  expect(addNoteDockLinks(text, MAC)).toBe(`| [a](/Users/u/notes/a.md)${nd('a.md')} | [b](/Users/u/notes/b.md)${nd('b.md')} |`)
})

test('返事のリンク：見出しや行の印（#）の付いたリンクは、ノートだけを開く', () => {
  expect(addNoteDockLinks('[a](/Users/u/notes/a.md#決めたこと)', MAC)).toBe(`[a](/Users/u/notes/a.md#決めたこと)${nd('a.md')}`)
  expect(addNoteDockLinks('[a](/Users/u/notes/a.md#L12)', MAC)).toBe(`[a](/Users/u/notes/a.md#L12)${nd('a.md')}`)
})

test('返事のリンク：Vault の外、..、.md でないもの、相対の場所、http、mailto、# だけには足さない', () => {
  for (const href of [
    '/Users/u/other/a.md',
    '/Users/u/notes/../other/a.md',
    '/Users/u/notes/a.txt',
    '/Users/u/notes/a.mdx',
    '/Users/u/notes',
    '10_Projects/a.md',
    './a.md',
    'https://example.com/a.md',
    'mailto:a@example.com',
    '#見出し',
    'file://server/share/a.md',
    '//server/share/a.md',
  ]) {
    const text = `[x](${href})`
    expect(addNoteDockLinks(text, MAC)).toBe(text)
  }
})

test('返事のリンク：灰色の枠（`…`）とコードのかたまりの中、ふつうの文字の場所、画像には足さない', () => {
  const text = [
    '`[a](/Users/u/notes/a.md)` と ``x ` [b](/Users/u/notes/b.md) ``',
    '場所は /Users/u/notes/a.md です',
    '![図](/Users/u/notes/a.md)',
    '```md',
    '[c](/Users/u/notes/c.md)',
    '```',
    '~~~',
    '[d](/Users/u/notes/d.md)',
    '~~~',
    '- 一覧の中',
    '  ```',
    '  [e](/Users/u/notes/e.md)',
    '  ```',
    '[f](/Users/u/notes/f.md)',
  ].join('\n')
  const out = addNoteDockLinks(text, MAC).split('\n')
  expect(out.slice(0, 13)).toEqual(text.split('\n').slice(0, 13))
  expect(out[13]).toBe(`[f](/Users/u/notes/f.md)${nd('f.md')}`)
})

test('返事のリンク：返事が流れている途中で閉じていないリンクとコードのかたまりは、そのまま', () => {
  for (const text of ['[a](/Users/u/notes/a.md', '[a](/Users/u/notes/a.m', '[a', '```\n[a](/Users/u/notes/a.md)']) {
    expect(addNoteDockLinks(text, MAC)).toBe(text)
  }
})

test('返事のリンク：Windows の3つの書き方（C:\\…、C:/…、file:///C:/…）を open_note と同じ決まりで読む。大文字と小文字は区別しない', () => {
  for (const href of ['C:\\Users\\u\\notes\\日記\\a.md', 'C:/Users/u/notes/日記/a.md', 'file:///C:/Users/u/notes/日記/a.md', 'c:/users/U/Notes/日記/a.md', 'file:///C:/Users/u/notes/%E6%97%A5%E8%A8%98/a.md']) {
    expect(addNoteDockLinks(`[a](${href})`, WIN)).toBe(`[a](${href})${nd('日記/a.md', WIN)}`)
  }
  for (const href of ['C:\\Users\\u\\other\\a.md', 'D:/Users/u/notes/a.md', 'file:///C:/Users/u/notes/a.txt']) {
    expect(addNoteDockLinks(`[a](${href})`, WIN)).toBe(`[a](${href})`)
  }
})

test('返事のリンク：Mac では大文字と小文字を区別する。file:/// の場所も読む', () => {
  expect(addNoteDockLinks('[a](/users/u/notes/a.md)', MAC)).toBe('[a](/users/u/notes/a.md)')
  expect(addNoteDockLinks('[a](file:///Users/u/notes/a.md)', MAC)).toBe(`[a](file:///Users/u/notes/a.md)${nd('a.md')}`)
})

test('返事のリンク：Vault の場所が2つ（たどった先とチャットのフォルダーの書き方）なら、どちらで書いたリンクにも足す', () => {
  const at = { ...MAC, roots: ['/Volumes/d/notes', '/Users/u/notes'] }
  expect(noteOfHref('/Volumes/d/notes/a.md', at)).toBe('a.md')
  expect(noteOfHref('/Users/u/notes/a.md', at)).toBe('a.md')
  expect(noteOfHref('/Users/u/other/a.md', at)).toBe(null)
})

// 値があるときの書き換えは register.test.ts の「フックのつなぎ：返事を描くときは…」で確かめる（テストの環境では、Mod の $.state に値を入れられないため）。
test('返事を描くとき：値がなければ、デスクトップでもほかでも、受け取ったまま下に渡す（フックは落ちない）', async ($, on) => {
  const seen: any[] = []
  on('ui.render', { component: 'AssistantMessage' }, ($, e) => {
    seen.push(e.props)
    const { Markdown } = $.ui.resolve(e) as any
    return Markdown({ key: 'beneath', text: e.props.text })
  })
  const props = { text: '[a](/Users/u/notes/a.md)', isFirstOfReply: true, isSummary: true as const, onScreen: { first: 0, last: 1, of: 2 } }
  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ plugin: 'notedock', surface, component: 'AssistantMessage', props })
    expect((await ui.find({ key: 'beneath' }))?.text).toBe(props.text)
    await ui.unmount()
  }
  expect(seen).toEqual([props, props])
})
