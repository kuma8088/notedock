import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isTagText } from '../src/markdown-syntax.mjs'
import { LIGHT_CHARS, lightTagsIn, tagKey, tagsIn } from '../src/tags.mjs'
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

// ---- 大きいノート（軽い読み方） ----

// Markdown の読み取りで数えたものと、軽い読み方で数えたものが同じになる書き方。
const SAME_CASES = [
  '#行の頭\n本文 #本文\n',
  '# 見出し #見出しの中\n##くっついた\n',
  '```\n#囲み\n```\n~~~~\n#波\n~~~\n#まだ囲み\n~~~~\n#外\n',
  '> ```\n> #引用の囲み\n> ```\n- ```js\n  #箇条書きの囲み\n  ```\n#後\n',
  '文 `#行内` と ``a ` #二重`` と ` 閉じない #開いたまま\n',
  'https://example.com/#frag と a#b と \\#逃がす と #ok\n',
  '[#リンクの文字](a.md) ![#画像](b.png) [[ノート#見出し]] [[#見出し]] [a](b)#くっつく #後ろ\n',
  '[閉じない #かっこ と [a] (b) #ok2\n',
  '文 %% #コメント %% #残る\n%% 閉じない #これも残る\n',
  '%%\n#複数行のコメント\n\n#空行のあとも\n%%\n#外のタグ\n',
  '<!-- #コメント --> #外1\n<!--\n#かたまり\n\n#空行のあと\n--> #閉じた行の残り\n#外2\n',
  '文 <!-- 閉じない #後ろ1\n#後ろ2\n',
  '`<!--` #コードの中の印のあと\n',
  '- #箇条書き\n- [ ] #チェック\n> #引用\n| a | #表 |\n',
  '#123 #12a #a/b #Work #work 文　#全角\n',
]

test('軽い読み方は、ふつうの書き方では Markdown の読み取りと同じタグを数える', () => {
  for (const text of SAME_CASES) assert.deepEqual(lightTagsIn(text).sort(), tagsIn(text).sort(), text)
})

test('本文が LIGHT_CHARS を超えるノートは軽い読み方にする。プロパティの tags も読む', () => {
  const filler = 'あいうえお かきくけこ。\n'.repeat(Math.ceil(LIGHT_CHARS / 12) + 10)
  const front = '---\ntags: [プロパティ]\n---\n'
  const small = front + SAME_CASES.join('\n\n')
  const big = front + filler + '\n' + SAME_CASES.join('\n\n')
  assert.ok(small.length < LIGHT_CHARS && big.length > LIGHT_CHARS)
  const want = tagsIn(small).sort()
  // 並べた書き方どうしがつながる（閉じないコメントが次の書き方まで続くなど）ので、並べたものを Markdown の読み取りで数えた答えと比べる。
  assert.ok(want.includes('プロパティ') && want.length > 10, want.join(' '))
  assert.deepEqual(tagsIn(big).sort(), want)
})

test('軽い読み方で、Markdown の読み取りと違って数えるもの（字下げ4つのコード、HTML のかたまり、行をまたぐ HTML のコメント）', () => {
  assert.deepEqual(tagsIn('    #字下げ\n'), [])
  assert.deepEqual(lightTagsIn('    #字下げ\n'), ['字下げ'])
  assert.deepEqual(tagsIn('<div>\n#かたまり\n</div>\n'), [])
  assert.deepEqual(lightTagsIn('<div>\n#かたまり\n</div>\n'), ['かたまり'])
  assert.deepEqual(tagsIn('文 <!--\n#中\n--> #外\n'), ['外'])
  assert.deepEqual(lightTagsIn('文 <!--\n#中\n--> #外\n').sort(), ['中', '外'])
})

test('大きいノートでも、長さに比べて時間がかからない（1つの段落にリンク・閉じない [ や ` が並ぶ 3MB）', () => {
  const repeat = (unit, bytes) => unit.repeat(Math.ceil(bytes / Buffer.byteLength(unit)))
  // Markdown の読み取りでは、リンクが並ぶ 3MB の段落に8秒ほどかかった。軽い読み方では数十ミリ秒。
  // 遅いパソコン（Windows の Actions など）でも通るよう、上限は2秒にする。長さの2乗の時間がかかるなら、ここで分かる。
  for (const text of [
    repeat('[文字](https://example.com/a) ', 3_000_000) + ' #最後',
    '> ' + repeat('[文字](https://example.com/a) #t ', 3_000_000),
    repeat('[a ` %% <!-- ', 3_000_000) + ' #最後',
  ]) {
    const started = performance.now()
    const tags = tagsIn(text)
    const took = performance.now() - started
    assert.ok(took < 2000, `${took} ms`)
    assert.ok(tags.length >= 1)
  }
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
