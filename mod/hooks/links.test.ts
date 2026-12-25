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

test('返事のリンク：行番号（:13、:13-20、:13:5）の付いたリンクは、ノートだけを開く。Windows の書き方でも同じ', () => {
  for (const at of [':13', ':13-20', ':13:5']) {
    expect(addNoteDockLinks(`[a](/Users/u/notes/a.md${at})`, MAC)).toBe(`[a](/Users/u/notes/a.md${at})${nd('a.md')}`)
    expect(addNoteDockLinks(`[a](C:\\Users\\u\\notes\\a.md${at})`, WIN)).toBe(`[a](C:\\Users\\u\\notes\\a.md${at})${nd('a.md', WIN)}`)
  }
  // 行番号でないもの、.md のあとでないもの、Vault の外には足さない。
  for (const href of ['/Users/u/notes/a.md:', '/Users/u/notes/a.md:x', '/Users/u/notes/a.txt:13', '/Users/u/other/a.md:13']) {
    expect(addNoteDockLinks(`[a](${href})`, MAC)).toBe(`[a](${href})`)
  }
  // 名前の途中の :13 は名前の一部。
  expect(noteOfHref('/Users/u/notes/a.md:13/b.md', MAC)).toBe('a.md:13/b.md')
})

test('返事のリンク：場所に空白があり、< > で囲んでいないリンクにも足す（Claude アプリはリンクとして出す）', () => {
  const win = { ...WIN, roots: ['C:\\Users\\u\\nd 試験 ノート'] }
  expect(addNoteDockLinks('[Home.md](C:\\Users\\u\\nd 試験 ノート\\Home.md) です', win)).toBe(`[Home.md](C:\\Users\\u\\nd 試験 ノート\\Home.md)${nd('Home.md', win)} です`)
  for (const [href, note] of [
    ['/Users/u/notes/会議 メモ.md', '会議 メモ.md'],
    ['/Users/u/notes/会議 メモ.md:13', '会議 メモ.md'],
    ['/Users/u/notes/会議 メモ.md#決めた こと', '会議 メモ.md'],
    ['file:///Users/u/notes/a b/c.md', 'a b/c.md'],
  ] as const) {
    expect(addNoteDockLinks(`[x](${href})`, MAC)).toBe(`[x](${href})${nd(note)}`)
  }
  expect(addNoteDockLinks('[x](/Users/u/notes/a (1) b.md)', MAC)).toBe('[x](/Users/u/notes/a (1) b.md) [NoteDock](http://localhost:8801/?note=a%20%281%29%20b.md&lang=ja)')
  // Windows の、かっこで始まるフォルダー（\\( はエスケープではなく、区切りとかっこ）。
  for (const [tail, note] of [['Team Notes\\(old)\\Plan.md:13', 'Team Notes/(old)/Plan.md'], ['(old)\\Team Notes\\Plan.md', '(old)/Team Notes/Plan.md'], ['a b\\(1\\).md', 'a b(1).md']] as const) {
    const url = encodeURIComponent(note).replace(/\(/g, '%28').replace(/\)/g, '%29')
    expect(addNoteDockLinks(`[x](${win.roots[0]}\\${tail})`, win)).toBe(`[x](${win.roots[0]}\\${tail}) [NoteDock](http://localhost:8802/?note=${url}&lang=en)`)
  }
  // 題つき、1行に2つ。
  expect(addNoteDockLinks('[x](/Users/u/notes/a b.md "題")', MAC)).toBe(`[x](/Users/u/notes/a b.md "題")${nd('a b.md')}`)
  expect(addNoteDockLinks('[x](/Users/u/notes/a b.md) と [y](/Users/u/notes/c d.md)', MAC)).toBe(`[x](/Users/u/notes/a b.md)${nd('a b.md')} と [y](/Users/u/notes/c d.md)${nd('c d.md')}`)
})

test('返事のリンク：空白のある場所でも、Vault の中の1つのノートと読めないものには足さない', () => {
  for (const text of [
    '[x](/Users/u/notes/a.md を見て)',
    '[x](/Users/u/notes/a.md と /Users/u/notes/b.md)',
    '[x](/Users/u/notes/a.md:13 と /Users/u/notes/b.md)',
    '[x](/Users/u/notes/a.md:13 b.md)',
    '[x](/Users/u/notes/a.md, b c.md)',
    '[x](/Users/u/other/a b.md)',
    '[x](資料 フォルダー/a.md)',
    '[x](/Users/u/notes/a b.txt)',
    '[x](/Users/u/notes/a b.md',
    '![図](/Users/u/notes/a b.md)',
    '`[x](/Users/u/notes/a b.md)`',
  ]) {
    expect(addNoteDockLinks(text, MAC)).toBe(text)
  }
  // 読めなかったリンクの後ろのリンクには、今までどおり足す。
  expect(addNoteDockLinks('[x](/a b [c](/Users/u/notes/c.md)', MAC)).toBe(`[x](/a b [c](/Users/u/notes/c.md)${nd('c.md')}`)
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

// 0.1.17 のレビュー：4つの空白（かタブ）で字下げしたコードのかたまり、リストの印と同じ行で始まるコードのかたまり、. で始まるフォルダーの中のノート。
test('返事のリンク：4つの空白かタブで字下げしたコードのかたまりの中には足さない。空行をはさんで続くあいだも同じ', () => {
  const text = [
    '[a](/Users/u/notes/a.md)',
    '',
    '    [b](/Users/u/notes/b.md)',
    '',
    '\t[c](/Users/u/notes/c.md)',
    '[d](/Users/u/notes/d.md)',
  ].join('\n')
  const out = addNoteDockLinks(text, MAC).split('\n')
  expect(out[0]).toBe(`[a](/Users/u/notes/a.md)${nd('a.md')}`)
  expect(out.slice(1, 5)).toEqual(text.split('\n').slice(1, 5))
  expect(out[5]).toBe(`[d](/Users/u/notes/d.md)${nd('d.md')}`)
  // 返事のいちばん初めの字下げした行も、コードのかたまり
  expect(addNoteDockLinks('    [b](/Users/u/notes/b.md)', MAC)).toBe('    [b](/Users/u/notes/b.md)')
})

test('返事のリンク：段落の続きの字下げした行と、リストの中で字下げした行には、今までどおり足す', () => {
  // 段落の途中の字下げはコードのかたまりにならない（空行のあとでないため）
  expect(addNoteDockLinks('説明\n    [b](/Users/u/notes/b.md)', MAC)).toBe(`説明\n    [b](/Users/u/notes/b.md)${nd('b.md')}`)
  // リストの項目の下で字下げした行（入れ子のリストと、空行をはさんだ項目の続き）
  const list = ['- 上', '    - [b](/Users/u/notes/b.md)', '', '    [c](/Users/u/notes/c.md)'].join('\n')
  expect(addNoteDockLinks(list, MAC)).toBe(['- 上', `    - [b](/Users/u/notes/b.md)${nd('b.md')}`, '', `    [c](/Users/u/notes/c.md)${nd('c.md')}`].join('\n'))
})

test('返事のリンク：リストの印や番号と同じ行で始まるコードのかたまりの中には足さない', () => {
  for (const open of ['- ~~~', '* ```', '1. ```md', '> - ~~~']) {
    const close = open.includes('~') ? '  ~~~' : '  ```'
    const text = [open, '  [a](/Users/u/notes/a.md)', close, '[b](/Users/u/notes/b.md)'].join('\n')
    const out = addNoteDockLinks(text, MAC).split('\n')
    expect(out.slice(0, 3)).toEqual(text.split('\n').slice(0, 3))
    expect(out[3]).toBe(`[b](/Users/u/notes/b.md)${nd('b.md')}`)
  }
})

test('返事のリンク：. で始まるフォルダーやファイルと node_modules の中のノートには足さない（サーバーが開かない場所）', () => {
  for (const href of ['/Users/u/notes/.obsidian/a.md', '/Users/u/notes/a/.hidden/b.md', '/Users/u/notes/.a.md', '/Users/u/notes/x/node_modules/a.md']) {
    expect(addNoteDockLinks(`[x](${href})`, MAC)).toBe(`[x](${href})`)
  }
  expect(addNoteDockLinks('[x](/Users/u/notes/a.b/c.md)', MAC)).toBe(`[x](/Users/u/notes/a.b/c.md)${nd('a.b/c.md')}`)
})

test('返事のリンク：字下げしたコードのかたまりは、空行をはさまずに続く行も中に入れる。リストのあとでも、ふつうの段落で区切れていればコードのかたまり', () => {
  const cont = ['', '    a = 1', '    [b](/Users/u/notes/b.md)'].join('\n')
  expect(addNoteDockLinks(cont, MAC)).toBe(cont)
  const afterList = ['- 項目', '', '段落', '', '    [c](/Users/u/notes/c.md)'].join('\n')
  expect(addNoteDockLinks(afterList, MAC)).toBe(afterList)
})

test('返事のリンク：字下げしたコードのかたまりを CommonMark に近く見分ける（2回目のレビューの4つの入力）', () => {
  // 見出しのすぐ下の字下げはコード
  const a = '# H\n    [a](/Users/u/notes/a.md)'
  expect(addNoteDockLinks(a, MAC)).toBe(a)
  // リストの項目の中身の桁（- item なら2）から、さらに4つ字下げした行はコード
  const b = '- item\n\n      [a](/Users/u/notes/a.md)'
  expect(addNoteDockLinks(b, MAC)).toBe(b)
  // 見出しでリストが終わったあとの字下げはコード
  const c = '- a\n## H\n\n    [x](/Users/u/notes/x.md)'
  expect(addNoteDockLinks(c, MAC)).toBe(c)
  // 字下げしたコードの中の ``` は囲みの始まりではないので、あとのリンクには足す
  expect(addNoteDockLinks('x\n\n    ```\n\n[a](/Users/u/notes/a.md)', MAC)).toBe(`x\n\n    \`\`\`\n\n[a](/Users/u/notes/a.md)${nd('a.md')}`)
})

test('返事のリンク：段落の続きで4つ以上字下げした ``` は囲みの始まりではない。コードのかたまりの終わりのすぐ下の字下げはコード', () => {
  expect(addNoteDockLinks('x\n    ```\n[a](/Users/u/notes/a.md)', MAC)).toBe(`x\n    \`\`\`\n[a](/Users/u/notes/a.md)${nd('a.md')}`)
  const after = '```\ncode\n```\n    [a](/Users/u/notes/a.md)'
  expect(addNoteDockLinks(after, MAC)).toBe(after)
})

// 0.1.18、A-004 log-078：場所のエスケープ、見出し、こわれた文字、長い行。
test('返事のリンク：場所の中でエスケープした記号（\\( と \\) など）は、\\ を外して読む', () => {
  const V = '/Users/u/notes'
  expect(addNoteDockLinks('[x](' + V + '/notes/a\\(1\\).md)', MAC)).toBe('[x](' + V + '/notes/a\\(1\\).md) [NoteDock](http://localhost:8801/?note=notes%2Fa%281%29.md&lang=ja)')
  for (const [href, note] of [
    ['/a\\(1\\).md#x.md', 'a(1).md'],
    ['/a\\(1.md', 'a(1.md'],
    ['/a\\_b\\[1\\].md', 'a_b[1].md'],
    ['/a(1).md', 'a(1).md'],
  ] as const) {
    expect(noteOfHref(V + href, MAC)).toBe(note)
  }
  expect(addNoteDockLinks('[x](<' + V + '/a\\(1\\).md>)', MAC)).toContain('?note=a%281%29.md&')
})

test('返事のリンク：Windows では \\ をフォルダーの区切りとして読み、外すのはエスケープしたかっこの前だけ', () => {
  const V = 'C:\\Users\\u\\notes'
  for (const [href, note] of [
    [V + '\\_tmp\\a.md', '_tmp/a.md'],
    [V + '\\(old)\\a.md', '(old)/a.md'],
    [V + '\\(old)\\a\\(1\\).md', '(old)/a(1).md'],
    [V + '\\a\\(b\\(1\\)\\).md', 'a(b(1)).md'],
    ['C:/Users/u/notes/a\\(1\\).md', 'a(1).md'],
    ['C:\\\\Users\\\\u\\\\notes\\\\(old)\\\\a.md', '(old)/a.md'],
  ] as const) {
    expect(noteOfHref(href, WIN)).toBe(note)
  }
  expect(addNoteDockLinks('[x](' + V + '\\_tmp\\a.md)', WIN)).toBe('[x](' + V + '\\_tmp\\a.md)' + nd('_tmp/a.md', WIN))
  expect(addNoteDockLinks('[x](<' + V + '\\(old)\\a.md>)', WIN)).toContain('?note=%28old%29%2Fa.md&')
})

test('返事のリンク：見出しが .md で終わっていても、最初の .md# より後ろは使わない。それより前の # は、フォルダーやノートの名前の一部として読む（%23 と書いてあっても同じ）', () => {
  const V = '/Users/u/notes'
  for (const [href, note] of [
    ['/a.md#x.md', 'a.md'],
    ['/a.md#x.md#y.md', 'a.md'],
    ['/a.md#b/c.md', 'a.md'],
    ['/a%23b.md', 'a#b.md'],
    ['/a.md%23x.md', 'a.md#x.md'],
    ['/C%23/a%231.md#x.md', 'C#/a#1.md'],
    ['/C#/a.md', 'C#/a.md'],
    ['/#inbox/a.md', '#inbox/a.md'],
    ['/メモ#1.md', 'メモ#1.md'],
    ['/C#/a#1.md#見出し', 'C#/a#1.md'],
    ['/C#/a.MD#L12', 'C#/a.MD'],
    ['/a.md#', 'a.md'],
    ['/C\\#/a.md\\#x.md', 'C#/a.md'],
    ['/a.txt#x.md', 'a.txt#x.md'],
    ['/a.txt#x', null],
    ['/a.md%23x', null],
  ] as const) {
    expect(noteOfHref(V + href, MAC)).toBe(note)
  }
  for (const [href, note] of [
    ['C:\\Users\\u\\notes\\C#\\a.md', 'C#/a.md'],
    ['C:/Users/u/notes/C#/a.md#x.md', 'C#/a.md'],
    ['file:///C:/Users/u/notes/#inbox/a.md#L3', '#inbox/a.md'],
    // 見出しの中のかっこは、名前の中の \( を外すかどうかに関わらない
    ['C:\\Users\\u\\notes\\(old\\a.md#x\\)', '(old/a.md'],
  ] as const) {
    expect(noteOfHref(href, WIN)).toBe(note)
  }
  expect(addNoteDockLinks('[x](' + V + '/C#/a.md)', MAC)).toBe('[x](' + V + '/C#/a.md)' + nd('C#/a.md'))
  expect(addNoteDockLinks('[x](' + V + '/a.md#x.md)', MAC)).toBe('[x](' + V + '/a.md#x.md)' + nd('a.md'))
})

test('返事のリンク：場所にこわれた文字（片方だけのサロゲート）があるリンクには足さず、落ちない。同じ行のほかのリンクには足す', () => {
  for (const bad of [String.fromCharCode(0xd800), String.fromCharCode(0xdc00), String.fromCharCode(0xdc00, 0xd800)]) {
    const text = '[x](/Users/u/notes/a' + bad + '.md)'
    expect(addNoteDockLinks(text, MAC)).toBe(text)
    expect(addNoteDockLinks(text + ' [b](/Users/u/notes/b.md)', MAC)).toBe(text + ' [b](/Users/u/notes/b.md)' + nd('b.md'))
  }
  expect(addNoteDockLinks('[x](/Users/u/notes/😀.md)', MAC)).toBe('[x](/Users/u/notes/😀.md)' + nd('😀.md'))
})

test('返事のリンク：[ と ] の組は、閉じていない [ や、文字の中の [ ]・画像があっても合う。リンクの中にリンクがあれば、内側だけに足す', () => {
  const a = '[a](/Users/u/notes/a.md)'
  const b = '(/Users/u/notes/b.md)'
  expect(addNoteDockLinks('[ [x ' + a, MAC)).toBe('[ [x ' + a + nd('a.md'))
  expect(addNoteDockLinks('[[1] 表]' + b, MAC)).toBe('[[1] 表]' + b + nd('b.md'))
  expect(addNoteDockLinks('[![図](i.png)]' + b, MAC)).toBe('[![図](i.png)]' + b + nd('b.md'))
  expect(addNoteDockLinks('[x ' + a + ']' + b + ' ' + a, MAC)).toBe('[x ' + a + nd('a.md') + ']' + b + ' ' + a + nd('a.md'))
  expect(addNoteDockLinks(a + '] [c]' + b, MAC)).toBe(a + nd('a.md') + '] [c]' + b + nd('b.md'))
})

// 返事を描くたびに動くので、行が長くても止まらないこと。直したあとは、どれも数ミリ秒。遅いパソコンでも落ちないよう、境目は100ミリ秒にする。
// 最後の入力（- と空白3つの並び）は、行の頭の印を読む正規表現の分。links.ts の (?![ \t]) を外しても、このテストの環境では遅くならない（遅くなるのは V8）。
test('返事のリンク：閉じていない [ などが長く続いても止まらない', () => {
  const fill = (s: string) => s.repeat(Math.ceil(60_000 / s.length))
  const end = '[b](/Users/u/notes/b.md)'
  for (const head of [fill('['), fill('[`'), fill('[a]('), fill('[a](/ '), fill('[a](/ )'), fill('[a](/b c.md d) '), fill('[a](/' + ' '.repeat(900) + 'x'), fill('[a](/ \\()'), fill('\\``'), Array(20).fill('-   '.repeat(24) + 'x').join('\n')]) {
    const t = Date.now()
    const out = addNoteDockLinks(head + '\n\n' + end, MAC)
    expect(Date.now() - t).toBeLessThan(100)
    expect(out).toBe(head + '\n\n' + end + nd('b.md'))
  }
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
