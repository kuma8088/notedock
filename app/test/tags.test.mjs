import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isTagText } from '../src/markdown-syntax.mjs'
import { LONG_BLOCK, LONG_LINE, tagKey, tagsIn, tagsInAsync } from '../src/tags.mjs'
import { setProperty } from '../src/yaml-lite.mjs'

const BOM = String.fromCharCode(0xfeff)
const sorted = (text) => tagsIn(text).sort()

test('本文の #tag を集める。行の頭の #tag も、見出しの中の #tag も数える', () => {
  assert.deepEqual(sorted('#行の頭 は見出しではない\n'), ['行の頭'])
  assert.deepEqual(sorted('本文\n#二行目 も\n'), ['二行目'])
  assert.deepEqual(sorted('# 見出し #見出しの中\n## 見出し2\n'), ['見出しの中'])
  assert.deepEqual(sorted('> #引用\n- #箇条書き\n- [ ] #チェック\n1. #番号\n'), ['チェック', '引用', '番号', '箇条書き'])
  assert.deepEqual(sorted('| a | #表 |\n|---|---|\n'), ['表'])
})

test('見出しの記号・コードの囲み・行内コード・字下げのコード・HTML の中の # は数えない', () => {
  assert.deepEqual(tagsIn('# 見出し\n## 見出し2\n##くっついた\n'), [])
  assert.deepEqual(tagsIn('```\n#囲みの中\n```\n~~~\n#波の囲み\n~~~\n'), [])
  assert.deepEqual(tagsIn('文 `#行内` 文\n'), [])
  assert.deepEqual(tagsIn('    #字下げのコード\n'), [])
  assert.deepEqual(tagsIn('<!-- #コメント -->\n<div>\n#かたまり\n</div>\n'), [])
})

test('URL の # と、前が空白でない # は数えない。全角の空白のあとは数える', () => {
  assert.deepEqual(sorted('https://example.com/#frag と http://x.jp/a#b と a#b と #ok\n'), ['ok'])
  assert.deepEqual(sorted('文　#全角の空白のあと\n'), ['全角の空白のあと'])
  assert.deepEqual(sorted('文' + String.fromCharCode(0xa0) + '#nbsp\n'), ['nbsp'])
})

test('リンクの文字の中・画像の説明・[[ ]] の見出し・Obsidian のコメントの中の # は数えない', () => {
  assert.deepEqual(tagsIn('[#リンクの文字](a.md) [*#強調の中* も](b.md) ![#画像](c.png) [[ノート#見出し]] [[#見出し]]\n'), [])
  assert.deepEqual(tagsIn('文 %% #行の中のコメント %% 文\n'), [])
  assert.deepEqual(tagsIn('%%\n#複数行のコメント\n%%\n'), [])
  assert.deepEqual(sorted('%% #消える %% #残る\n'), ['残る'])
})

test('数字だけのものはタグにしない。数字のあとに文字があればタグ', () => {
  assert.deepEqual(sorted('#123 #2026 #12a #a1\n'), ['12a', 'a1'])
})

test('入れ子のタグは、そのままの名前で1つのタグにする', () => {
  assert.deepEqual(sorted('#仕事/会議 #仕事\n'), ['仕事', '仕事/会議'])
  assert.deepEqual(tagsIn('#仕事/会議\n'), ['仕事/会議'])
})

test('同じ書き方は1回だけ返す。大文字小文字だけ違う書き方は別に返す', () => {
  assert.deepEqual(sorted('#Work #work #Work\n'), ['Work', 'work'])
})

test('名前は NFC にそろえて返す（濁点の持ち方の違いは同じ書き方）', () => {
  const nfd = 'バグ'.normalize('NFD')
  assert.notEqual(nfd, 'バグ')
  assert.deepEqual(tagsIn(`#${nfd} #バグ\n`), ['バグ'])
})

test('プロパティの tags：下に - で並べる・[a, b]・tags: a の3つを読み、頭の # を外す', () => {
  assert.deepEqual(sorted('---\ntags:\n  - 仕事\n  - "#読書"\n---\n本文\n'), ['仕事', '読書'])
  assert.deepEqual(sorted('---\ntags: [仕事, #読書, "旅行"]\n---\n'), ['仕事', '旅行', '読書'])
  assert.deepEqual(tagsIn('---\ntags: 仕事\n---\n'), ['仕事'])
  assert.deepEqual(tagsIn('---\ntags: "#仕事"\n---\n'), ['仕事'])
  // プロパティとして読んだ # は本文のタグにしない（プロパティの中のほかの項目の # も数えない）。
  assert.deepEqual(tagsIn('---\ntitle: "#題名"\n---\n'), [])
  // 本文のタグと合わせる。
  assert.deepEqual(sorted('---\ntags: [a]\n---\n#b\n'), ['a', 'b'])
})

test('プロパティの tags の、タグとして読めない値（空・空白入り・数字だけ・使えない文字）は入れない', () => {
  assert.deepEqual(tagsIn('---\ntags:\n---\n'), [])
  assert.deepEqual(tagsIn('---\ntags: []\n---\n'), [])
  assert.deepEqual(sorted('---\ntags: [ok, "a b", 123, "x,y", "#"]\n---\n'), ['ok'])
})

test('プロパティの tags の1つの値に並べた「仕事, 読書」は、カンマで分けて読む', () => {
  assert.deepEqual(sorted('---\ntags: 仕事, 読書\n---\n'), ['仕事', '読書'])
  assert.deepEqual(sorted('---\ntags: "#仕事, #読書,"\n---\n'), ['仕事', '読書'])
  // 分けたあとの値も、タグとして読めないもの（空白入り・数字だけ）は入れない。
  assert.deepEqual(sorted('---\ntags: 仕事, a b, 2026\n---\n'), ['仕事'])
})

test('プロパティ欄の文字の欄で打った tags（空の tags に「仕事, 読書」、tags: 仕事 に「, 読書」を足す）を読める', () => {
  // 空の tags: や tags: 仕事 は一覧ではないので、プロパティ欄は文字の欄で出し、打った文字をそのまま1つの値として書く（setProperty）。
  const empty = '---\ntags:\n---'
  assert.deepEqual(sorted(setProperty(empty, 'tags', '仕事, 読書') + '\n'), ['仕事', '読書'])
  const one = '---\ntags: 仕事\n---'
  const added = setProperty(one, 'tags', '仕事, 読書')
  assert.match(added, /^tags: 仕事, 読書$/m)
  assert.deepEqual(sorted(added + '\n'), ['仕事', '読書'])
  // 頭に # を付けて打つと、二重引用符で囲んで書かれる。
  const hashed = setProperty(empty, 'tags', '#仕事, #読書')
  assert.match(hashed, /^tags: "#仕事, #読書"$/m)
  assert.deepEqual(sorted(hashed + '\n'), ['仕事', '読書'])
  assert.deepEqual(sorted(setProperty(empty, 'tags', '仕事, #読書') + '\n'), ['仕事', '読書'])
})

test('NoteDock のプロパティ欄が書いた tags（カンマで区切った欄から、下に - で並べる形で書く）を読める', () => {
  // プロパティ欄（widgets.mjs）は、欄の文字をカンマで分けた配列を setProperty に渡す。頭が # の値は二重引用符で囲まれる。
  const front = setProperty('---\ntitle: メモ\n---', 'tags', ['仕事', '#読書', '旅行/国内'])
  assert.match(front, /tags:\n {2}- 仕事\n {2}- "#読書"\n/)
  assert.deepEqual(sorted(front + '\n本文\n'), ['仕事', '旅行/国内', '読書'])
})

test('プロパティの名前は大文字小文字を問わない。tags が2つあれば両方を読む', () => {
  assert.deepEqual(tagsIn('---\nTags: X\n---\n'), ['X'])
  assert.deepEqual(sorted('---\ntags: [a]\nTAGS: [b]\n---\n'), ['a', 'b'])
})

test('BOM つきと CRLF のノートでも、プロパティと本文を読む', () => {
  assert.deepEqual(sorted(BOM + '---\r\ntags:\r\n  - 仕事\r\n---\r\n#本文\r\n'), ['仕事', '本文'])
  assert.deepEqual(sorted('---\rtags: [古いMac]\r---\r#CRだけ\r'), ['CRだけ', '古いMac'])
})

test('閉じのないプロパティは、プロパティとして読まない', () => {
  assert.deepEqual(tagsIn('---\ntags: [a]\n本文\n'), [])
})

// ---- 長い段落・見出し・表の行（軽い読み方） ----

// 全部の段落・見出し・表の行を軽い読み方にする（試験で、両方の読み方を同じ文字で比べるため）。
const ALL_LIGHT = { longLine: 0, longBlock: 0 }

// 軽い読み方でも、Markdown の読み取りと同じタグになる書き方。段落や見出しの区切り（コードの囲み・引用・箇条書き・表・HTML のかたまり・
// 字下げのコード）は、どちらも Markdown の読み取りで決めるので、閉じ忘れの囲みなども同じになる。
const SAME_CASES = [
  '#行の頭\n本文 #本文\n',
  '# 見出し #見出しの中\n##くっついた\n見出し2 #下線\n===\n',
  '```\n#囲み\n```\n~~~~\n#波\n~~~\n#まだ囲み\n~~~~\n#外\n',
  '> ```\n> #引用の囲み\n> ```\n- ```js\n  #箇条書きの囲み\n  ```\n#後\n',
  '> ```\n> #引用の中の閉じ忘れ\n\n#引用の外\n',
  '- ```\n  #箇条書きの中の閉じ忘れ\n\n#箇条書きの外\n',
  '    ```\n    #字下げ4つの囲み\n    ```\n\n#字下げのあと\n',
  '    #字下げのコード\n\n<div>\n#かたまり\n</div>\n\n#かたまりのあと\n',
  '文 `#行内` と ``a ` #二重`` と ` 閉じない #開いたまま\n',
  '逃がした \\` #逃がしたあと \\` と \\[ #かっこ \\](a)\n',
  'https://example.com/#frag と a#b と \\#逃がす と #ok\n',
  '[#リンクの文字](a.md) ![#画像](b.png) [[ノート#見出し]] [[#見出し]] [a](b)#くっつく #後ろ\n',
  '[閉じない #かっこ と [a](b) #ok2 と [a] (b) #ok3\n',
  '[文 [a] #入れ子](b.md) と [文 [a](c) #入れ子2](b.md)\n',
  '行をまたぐ [リンクの\n#文字](a.md) と `行を\n#またぐ` #外\n',
  '文 %% #コメント %% #残る\n%% 閉じない #これも残る\n',
  '%%\n#複数行のコメント\n\n#空行のあとも\n%%\n#外のタグ\n',
  '<!-- #コメント --> #外1\n<!--\n#かたまり\n\n#空行のあと\n--> #閉じた行の残り\n#外2\n',
  '文 <!-- 閉じない #後ろ1\n#後ろ2\n\n段落の中 <!--\n#中\n--> #外3\n',
  '`<!--` #コードの中の印のあと\n',
  '- #箇条書き\n- [ ] #チェック\n> #引用\n>#引用2\n> 文\n>#引用の2行目\n',
  '| a | #表 |\n|---|---|\n|#表2|x|\n| \\| #逃がした線 | y |\n',
  '数式 $x #数式$ と $100 #金額 $200 と $ #空白 $ と \\$ #逃がした $x$\n',
  '$$\n#数式のかたまり\n$$\n$$ #一行の数式 $$\n\n#数式のあと\n',
  '本文[^1]\n\n[^1]: 脚注の定義 #脚注\n',
  '> <!--\n> #引用の中のコメント\n> -->\n> #引用の続き\n',
  '#123 #12a #a/b #Work #work 文　#全角\n',
]

test('軽い読み方でも、ふつうの書き方では Markdown の読み取りと同じタグを数える', () => {
  for (const text of SAME_CASES) assert.deepEqual(tagsIn(text, ALL_LIGHT).sort(), tagsIn(text).sort(), text)
})

test('軽い読み方で、Markdown の読み取りと違って数えるもの（参照の形のリンクの文字、HTML のタグの属性の中）', () => {
  // 参照の形のリンク（[文字][名前]、[文字][]、[文字]）は、リンクとして読まない。
  for (const text of ['[文 #参照][r]\n\n[r]: https://example.com\n', '[文 #参照][]\n\n[文 #参照]: https://example.com\n', '[文 #参照]\n\n[文 #参照]: https://example.com\n']) {
    assert.deepEqual(tagsIn(text), [], text)
    assert.deepEqual(tagsIn(text, ALL_LIGHT), ['参照'], text)
  }
  // HTML のタグの属性の中の、前が空白の #。
  assert.deepEqual(tagsIn('<span title=" #属性">文</span>\n'), [])
  assert.deepEqual(tagsIn('<span title=" #属性">文</span>\n', ALL_LIGHT), ['属性'])
})

test('LONG_BLOCK 文字を超える段落と、LONG_LINE 文字を超える行のある段落だけを軽い読み方にする', () => {
  // 軽い読み方だけで数える書き方（参照の形のリンクの文字）を入れて、どちらで読んだかを見る。
  const probe = '[文 #中][r]'
  const def = '\n\n[r]: https://example.com\n'
  const para = (chars) => ('あいうえお かきくけこ\n'.repeat(Math.ceil(chars / 12))).slice(0, chars - probe.length - 1) + '\n' + probe
  assert.deepEqual(tagsIn(para(LONG_BLOCK - 10) + def), [])
  assert.deepEqual(tagsIn(para(LONG_BLOCK + 10) + def), ['中'])
  const line = (chars) => 'あ'.repeat(chars - probe.length - 1) + ' ' + probe
  assert.deepEqual(tagsIn(line(LONG_LINE - 10) + def), [])
  assert.deepEqual(tagsIn(line(LONG_LINE + 10) + def), ['中'])
  // 長い段落の前後の段落は、Markdown の読み取りのまま。
  assert.deepEqual(tagsIn('[前 #前][r]\n\n' + line(LONG_LINE + 10) + '\n\n[後 #後][r]' + def), ['中'])
  // 長い段落の中身を置き換えても、段落の区切りは変わらない（長い段落のすぐあとのコードの囲み、長い見出しと下線の見出し、長い表の行）。
  assert.deepEqual(tagsIn(line(LONG_LINE + 10) + '\n```\n#囲み\n```\n#外' + def).sort(), ['中', '外'])
  assert.deepEqual(tagsIn('# ' + line(LONG_LINE + 10) + '\n#見出しのあと' + def).sort(), ['中', '見出しのあと'])
  assert.deepEqual(tagsIn(line(LONG_LINE + 10) + '\n===\n#下線のあと' + def).sort(), ['下線のあと', '中'])
  assert.deepEqual(tagsIn('| a | b |\n|---|---|\n| ' + line(LONG_LINE + 10) + ' |#マス|\n|#次の行| x |' + def).sort(), ['マス', '中', '次の行'])
})

test('長い行を縮めて区切りを読んでも、区切りは変わらない（コードの囲み・HTML のかたまり・%% のコメント・表・長い閉じの行）', () => {
  // 縮めずに Markdown の読み取りだけで読んだ答えと比べる（どちらも、長い行の中のタグは同じに数える書き方にする）。
  const MARKDOWN_ONLY = { longLine: Infinity, longBlock: Infinity }
  const long = (head, tail = '') => head + 'あ'.repeat(LONG_LINE + 500) + tail
  for (const text of [
    '```\n' + long('#囲みの中 ') + '\n```\n#囲みのあと\n',
    '```\n#囲み\n' + '`'.repeat(LONG_LINE + 500) + '\n#長い閉じのあと\n',
    long('<!-- ', ' --> 残り') + '\n#コメントのあと\n',
    long('<!-- 閉じない ') + '\n#まだ中\n-->\n#閉じたあと\n',
    long('<pre>', '</pre>') + '\n#かたまりのあと\n',
    long('%% ', ' %%') + '\n#一行のコメントのあと\n',
    '%%\n' + long('中 ', ' %%') + '\n#閉じたあと\n',
    '| ' + long('a | b ', ' | c') + ' |\n|---|---|---|\n| #一 | #二 | #三 |\n',
    long('$$ ', ' $$') + '\n#数式のあと\n',
    long('> 引用 ') + '\n>#引用の次の行\n\n#引用のあと\n',
    long('- 箇条書き ') + '\n  #続き\n- #次の項目\n',
  ]) assert.deepEqual(tagsIn(text).sort(), tagsIn(text, MARKDOWN_ONLY).sort(), text.slice(0, 40))
})

test('長いチェックボックスの行（ほかに長い段落がある形とない形）と、縮める所（頭の200文字）をまたぐタグを、縮めずに読んだのと同じに数える', () => {
  const MARKDOWN_ONLY = { longLine: Infinity, longBlock: Infinity }
  let uncovered = 0
  const counted = { onUncovered: () => uncovered++ }
  const filler = 'あ'.repeat(LONG_LINE + 500)
  // 頭から195文字目あたりで始まり、200文字目をまたぐタグ。
  const across = (head) => head + 'い'.repeat(195 - head.length) + ' #二百文字をまたぐタグの名前 ' + filler + ' #終わり'
  const longPara = filler + ' #長い段落'
  for (const text of [
    '- [ ] ' + filler + ' #長いタスク\n- [x] #短いタスク\n',
    '- [ ] ' + filler + ' #長いタスク\n\n' + longPara + '\n',
    across('- [ ] ') + '\n',
    across('') + '\n',
    across('# ') + '\n',
    across('> ') + '\n>#次の行\n',
    across('- ') + '\n  #続き\n',
    '| a | b |\n|---|---|\n' + across('| x | ') + ' |\n',
    // 長い表の区切りの行（行の中を読まないかたまり）。
    '| a | b |\n|' + '-'.repeat(LONG_LINE + 500) + '|---|\n| #一 | #二 |\n\n' + 'あ'.repeat(LONG_LINE + 500) + ' #長い段落\n',
  ]) {
    assert.deepEqual(tagsIn(text, counted).sort(), tagsIn(text, MARKDOWN_ONLY).sort(), text.slice(0, 30))
  }
  assert.equal(uncovered, 0)
})

test('``` で始まる長い行の真ん中に ` があっても、縮めたときにコードの囲みの始まりにしない', () => {
  const MARKDOWN_ONLY = { longLine: Infinity, longBlock: Infinity }
  // ほかに長い段落があると、縮めた文字で読むので、縮め方で囲みの始まりになるかが答えに出る。
  const other = '\n\n' + 'う'.repeat(LONG_LINE + 500) + ' #ほかの長い段落\n'
  for (const text of [
    '```' + 'あ'.repeat(LONG_LINE) + ' `x` ' + 'い'.repeat(300) + ' #行の中\n#次の行' + other,
    '> ```' + 'あ'.repeat(LONG_LINE) + ' ` ' + 'い'.repeat(300) + '\n> #引用の次の行' + other,
    // ~~~ の囲みは、始まりの行に ` があっても囲みになる（どちらの読み方でも、中のタグは数えない）。
    '~~~' + 'あ'.repeat(LONG_LINE) + ' ` ' + 'い'.repeat(300) + '\n#囲みの中\n~~~\n#囲みのあと' + other,
  ]) assert.deepEqual(tagsIn(text).sort(), tagsIn(text, MARKDOWN_ONLY).sort(), text.slice(0, 20))
  assert.deepEqual(tagsIn('```' + 'あ'.repeat(LONG_LINE) + ' `x` ' + 'い'.repeat(300) + ' #行の中\n#次の行' + other).sort(), ['ほかの長い段落', '次の行', '行の中'])
})

test('縮めた行が、どの長いものにも行の中を読まないかたまりにも入らないときは、もとの文字のまま読む（入れ忘れた名前の守り）', () => {
  const MARKDOWN_ONLY = { longLine: Infinity, longBlock: Infinity }
  // 試験の中だけ、チェックボックスの行（Task）を LEAVES から外したことにして、入れ忘れたときの守りを確かめる。
  let uncovered = 0
  const text = '- [ ] ' + 'あ'.repeat(LONG_LINE + 500) + ' #長いタスク\n\n' + 'い'.repeat(LONG_LINE + 500) + ' #長い段落\n'
  assert.deepEqual(tagsIn(text, { withoutNames: ['Task'], onUncovered: () => uncovered++ }).sort(), tagsIn(text, MARKDOWN_ONLY).sort())
  assert.equal(uncovered, 1)
  // ふだんは守りが働かない（長い横線の行も、行の中を読まないかたまり）。
  uncovered = 0
  const rule = '- - ' + '- '.repeat(LONG_LINE) + '\n\n#横線のあと\n\n' + 'あ'.repeat(LONG_LINE + 500) + ' #長い段落\n'
  assert.deepEqual(tagsIn(rule, { onUncovered: () => uncovered++ }).sort(), tagsIn(rule, MARKDOWN_ONLY).sort())
  assert.deepEqual(tagsIn(text, { onUncovered: () => uncovered++ }).sort(), tagsIn(text, MARKDOWN_ONLY).sort())
  assert.equal(uncovered, 0)
})

test('閉じの印が、縮めるときに残す頭と終わりの200文字の境をまたいでも消さない', () => {
  const MARKDOWN_ONLY = { longLine: Infinity, longBlock: Infinity }
  // 前に長い段落があると、縮めた文字で読むので、閉じの印が消えると、そのあとのタグが消える。
  const before = 'う'.repeat(LONG_LINE + 500) + ' #前の長い段落\n\n'
  const after = '\n#閉じたあと\n'
  for (const text of [
    before + '<!--\n' + 'あ'.repeat(198) + '-->' + 'あ'.repeat(LONG_LINE) + after,
    before + '<!--\n' + 'あ'.repeat(LONG_LINE) + '-->' + 'あ'.repeat(199) + after,
    before + '<script>\n' + 'あ'.repeat(195) + '</script>' + 'あ'.repeat(LONG_LINE) + after,
    before + '%%\n' + 'あ'.repeat(199) + '%%' + 'あ'.repeat(LONG_LINE) + after,
  ]) {
    const got = tagsIn(text).sort()
    assert.deepEqual(got, tagsIn(text, MARKDOWN_ONLY).sort(), text.slice(before.length, before.length + 12))
    assert.ok(got.includes('閉じたあと'))
  }
})

test('終わりの200文字が空白だけの長い行を縮めても、段落を HTML のかたまりに変えない', () => {
  const MARKDOWN_ONLY = { longLine: Infinity, longBlock: Infinity }
  const before = 'う'.repeat(LONG_LINE + 500) + ' #前の長い段落\n\n'
  // <span> と空白で始まり、真ん中だけに文字があり、終わりが空白だけの行。縮めて文字が消えると、タグだけの行（HTML のかたまり）になる。
  for (const text of [
    before + '<span>' + ' '.repeat(194) + 'あ'.repeat(LONG_LINE) + ' #中のタグ ' + 'い'.repeat(300) + ' '.repeat(300) + '\n#次の行\n\n#あと\n',
    before + '<span>' + ' '.repeat(194) + 'あ'.repeat(LONG_LINE + 300) + ' '.repeat(300) + '\n#次の行\n\n#あと\n',
  ]) {
    const got = tagsIn(text).sort()
    assert.deepEqual(got, tagsIn(text, MARKDOWN_ONLY).sort())
    assert.ok(got.includes('次の行'))
  }
})

test('長い1行・長い段落でも、長さに比べて時間がかからない（$ の金額・[a]・リンク・閉じない [ や ` が並ぶもの）', () => {
  const repeat = (unit, chars) => unit.repeat(Math.ceil(chars / unit.length))
  // 前は、$ の金額が並ぶ4万文字の1行で0.5秒、[a] が並ぶ10万文字の段落で0.6秒、リンクが並ぶ 3MB の段落で8秒ほどかかった。
  // 今はどれも数十ミリ秒。遅いパソコン（Windows の Actions など）でも通るよう、上限は2秒にする。長さの2乗の時間がかかるなら、ここで分かる。
  for (const text of [
    repeat('$100 と ', 40_000) + ' #最後',
    repeat('a $x ', 40_000) + ' #最後',
    repeat('[a] ', 100_000) + ' #最後',
    (repeat('[a] ', 70) + '\n').repeat(1500) + '#最後',
    repeat('[文字](https://example.com/a) ', 1_000_000) + ' #最後',
    '> ' + repeat('[文字](https://example.com/a) #t ', 1_000_000),
    repeat('[a ` %% <!-- $1 ', 1_000_000) + ' #最後',
  ]) {
    const started = performance.now()
    const tags = tagsIn(text)
    const took = performance.now() - started
    assert.ok(took < 2000, `${took} ms`)
    assert.ok(tags.length >= 1)
  }
})

test('tagsInAsync：tagsIn と同じものを返し、sliceMs を超えるたびに pause を待つ', async () => {
  const text = '---\ntags: [p]\n---\n' + ('本文 #仕事 [x](y.md) $1 と `code`\n\n'.repeat(20_000)) + '[a] '.repeat(5000) + ' #長い段落\n'
  let pauses = 0
  const got = await tagsInAsync(text, { sliceMs: 1, pause: async () => { pauses++ } })
  assert.deepEqual(got.sort(), tagsIn(text).sort())
  assert.ok(pauses > 1, `pauses ${pauses}`)
  pauses = 0
  assert.deepEqual((await tagsInAsync(text, { pause: async () => { pauses++ } })).sort(), tagsIn(text).sort())
  assert.equal(pauses, 0)
  assert.deepEqual(await tagsInAsync('---\ntags: [only]\n---\n本文\n'), ['only'])
})

test('tagKey：頭の # を外し、NFC と小文字にそろえる', () => {
  assert.equal(tagKey('#Work'), 'work')
  assert.equal(tagKey('バグ'.normalize('NFD')), 'バグ')
  assert.equal(tagKey('仕事/会議'), '仕事/会議')
})

test('isTagText：本文のタグと同じ文字の決まり', () => {
  assert.equal(isTagText('仕事'), true)
  assert.equal(isTagText('a_b-c/d'), true)
  assert.equal(isTagText('123'), false)
  assert.equal(isTagText(''), false)
  assert.equal(isTagText('a b'), false)
  assert.equal(isTagText('a#b'), false)
})
