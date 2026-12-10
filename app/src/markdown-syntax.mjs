// ノートの Markdown の読み取り（lezer）の広げ方（markdown-ext.mjs から分けた）。プレビュー（markdown-ext.mjs）と、
// リンクの数え方（task-delete.mjs の linkRows）で同じものを使う。CodeMirror を読み込まないので、サーバーでも使える
// （Deno の実行ファイルに入れる部品は scripts/compile.sh を参照）。
import { GFM, Table } from '@lezer/markdown'

import { AlphaListSyntax } from './alpha-list-syntax.mjs'
import { EMBED_IMAGE, parseWikiLink } from './links.mjs'

const DOLLAR = 36
const OPEN_BRACKET = 91
const CLOSE_BRACKET = 93
const OPEN_PAREN = 40
const NEWLINE = 10

// 閉じる行がないのに読み進めると、先の文書が丸ごと読めなくなるので、進む前に確かめる。
// cx.input は @lezer/markdown の公開の型にはない。更新で壊れたら preview.test.mjs のテストで分かる。
function hasClosingLine(cx, line, isClosing) {
  const rest = cx.input.read(cx.lineStart + line.text.length, cx.input.length)
  return rest.split('\n').slice(1).some(isClosing)
}

// ノートの先頭の「---」で囲んだ部分。普通のMarkdownとして読むと見出しや水平線になってしまう。
const Frontmatter = {
  defineNodes: [{ name: 'Frontmatter', block: true }],
  parseBlock: [
    {
      name: 'Frontmatter',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (cx.lineStart !== 0 || line.text.trimEnd() !== '---') return false
        if (!hasClosingLine(cx, line, (text) => text.trimEnd() === '---')) return false
        const start = cx.lineStart
        while (cx.nextLine()) {
          if (line.text.trimEnd() === '---') {
            const end = cx.lineStart + line.text.length
            cx.addElement(cx.elt('Frontmatter', start, end))
            cx.nextLine()
            return true
          }
        }
        return false
      },
    },
  ],
}

const MathBlock = {
  defineNodes: [{ name: 'MathBlock', block: true }],
  parseBlock: [
    {
      name: 'MathBlock',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (!/^\s*\$\$/.test(line.text)) return false
        const start = cx.lineStart
        const trimmed = line.text.trim()
        if (trimmed.length > 4 && trimmed.endsWith('$$')) {
          cx.addElement(cx.elt('MathBlock', start, cx.lineStart + line.text.length))
          cx.nextLine()
          return true
        }
        if (trimmed !== '$$') return false
        if (!hasClosingLine(cx, line, (text) => text.trim() === '$$')) return false
        while (cx.nextLine()) {
          if (line.text.trim() === '$$') {
            cx.addElement(cx.elt('MathBlock', start, cx.lineStart + line.text.length))
            cx.nextLine()
            return true
          }
        }
        return false
      },
    },
  ],
}

// 「$100と$200」のような金額を数式にしないよう、開始の直後と終了の直前の空白、終了の直後の数字を認めない。
const InlineMath = {
  defineNodes: [{ name: 'InlineMath' }],
  parseInline: [
    {
      name: 'InlineMath',
      before: 'Escape',
      parse(cx, next, pos) {
        if (next !== DOLLAR) return -1
        const first = cx.char(pos + 1)
        if (first === DOLLAR || first === 32 || first === 9 || first === 10 || first === -1) return -1
        if (cx.char(pos - 1) === 92) return -1
        for (let i = pos + 1; i < cx.end; i++) {
          const ch = cx.char(i)
          if (ch === 10) return -1
          if (ch === 92) {
            i += 1
            continue
          }
          if (ch === DOLLAR) {
            const before = cx.char(i - 1)
            const after = cx.char(i + 1)
            if (before === 32 || before === 9 || (after >= 48 && after <= 57)) continue
            return cx.addElement(cx.elt('InlineMath', pos, i + 1))
          }
        }
        return -1
      },
    },
  ],
}

// 「![[」はImageの処理が「![」まで読み進めるので、ここには「[[」の形で来ない。
// 画像の「![[画像.png]]」だけは、Imageより先に下の ImageEmbed が読む。
const WikiLink = {
  defineNodes: [{ name: 'WikiLink' }],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== OPEN_BRACKET || cx.char(pos + 1) !== OPEN_BRACKET) return -1
        let end = pos + 2
        while (end < cx.end && cx.char(end) !== CLOSE_BRACKET) {
          if (cx.char(end) === OPEN_BRACKET || cx.char(end) === NEWLINE) return -1
          end += 1
        }
        if (cx.char(end) !== CLOSE_BRACKET || cx.char(end + 1) !== CLOSE_BRACKET) return -1
        // 「[[1]](URL)」は普通のMarkdownのリンクとして読む。
        if (cx.char(end + 2) === OPEN_PAREN) return -1
        if (!parseWikiLink(cx.slice(pos + 2, end))) return -1
        return cx.addElement(cx.elt('WikiLink', pos, end + 2))
      },
    },
  ],
}

// Obsidianの画像の埋め込み「![[画像.png]]」「![[画像.png|200]]」。名前が画像の拡張子で終わるときだけ読む。
// 「![[ノート]]」（ノートの埋め込み）は読まず、下の NoteEmbed に任せる。
const EXCLAMATION = 33
const ImageEmbed = {
  defineNodes: [{ name: 'ImageEmbed' }],
  parseInline: [
    {
      name: 'ImageEmbed',
      before: 'Image',
      parse(cx, next, pos) {
        if (next !== EXCLAMATION || cx.char(pos + 1) !== OPEN_BRACKET || cx.char(pos + 2) !== OPEN_BRACKET) return -1
        let end = pos + 3
        while (end < cx.end && cx.char(end) !== CLOSE_BRACKET) {
          if (cx.char(end) === OPEN_BRACKET || cx.char(end) === NEWLINE) return -1
          end += 1
        }
        if (cx.char(end) !== CLOSE_BRACKET || cx.char(end + 1) !== CLOSE_BRACKET) return -1
        const parsed = parseWikiLink(cx.slice(pos + 3, end))
        if (!parsed || !EMBED_IMAGE.test(parsed.file)) return -1
        return cx.addElement(cx.elt('ImageEmbed', pos, end + 2))
      },
    },
  ],
}

// Obsidianのノートの埋め込み「![[ノート]]」「![[ノート#見出し]]」（0.1.15。A-004 proposals.md の11）。画像でないものだけ読む。
// 中身は埋め込まず、プレビューでは [[ノート]] と同じリンクとして出す。「![[1]](URL)」は今までどおり画像の書き方として読む。
const NoteEmbed = {
  defineNodes: [{ name: 'NoteEmbed' }],
  parseInline: [
    {
      name: 'NoteEmbed',
      before: 'Image',
      parse(cx, next, pos) {
        if (next !== EXCLAMATION || cx.char(pos + 1) !== OPEN_BRACKET || cx.char(pos + 2) !== OPEN_BRACKET) return -1
        let end = pos + 3
        while (end < cx.end && cx.char(end) !== CLOSE_BRACKET) {
          if (cx.char(end) === OPEN_BRACKET || cx.char(end) === NEWLINE) return -1
          end += 1
        }
        if (cx.char(end) !== CLOSE_BRACKET || cx.char(end + 1) !== CLOSE_BRACKET || cx.char(end + 2) === OPEN_PAREN) return -1
        const parsed = parseWikiLink(cx.slice(pos + 3, end))
        if (!parsed || EMBED_IMAGE.test(parsed.file)) return -1
        return cx.addElement(cx.elt('NoteEmbed', pos, end + 2))
      },
    },
  ],
}

// 表のマスを読んでいるあいだか（0.1.15）。表のマスの中の「^abc」と「[^1]」は、Obsidian と同じくブロックの ID・脚注にしない。
// マスの中身は、表の読み取り（GFM の Table）がマスごとに読むので、その読み取りのあいだだけ数を上げる。読み取りは同期なので、ほかと混ざらない。
// 表の読み取りの部品は、そのまま使う（ほかの読み取りが instanceof で見分けるため、包まずに、その部品の nextLine と finish だけを差し替える）。
let tableDepth = 0
const inTable = (run) =>
  function (...args) {
    tableDepth += 1
    try {
      return run.apply(this, args)
    } finally {
      tableDepth -= 1
    }
  }
const TableMarked = {
  ...Table,
  parseBlock: Table.parseBlock.map((spec) => ({
    ...spec,
    leaf(cx, leaf) {
      const parser = spec.leaf(cx, leaf)
      if (parser) {
        parser.nextLine = inTable(parser.nextLine)
        parser.finish = inTable(parser.finish)
      }
      return parser
    },
  })),
}
const GFM_MARKED = GFM.map((ext) => (ext === Table ? TableMarked : ext))

// Obsidianのブロックの ID「^abc-1」（0.1.15）。行の終わりにあり、前が空白か行の頭のときだけ。プレビューで目立たなくする。
const CARET = 94
const isIdChar = (ch) => (ch >= 48 && ch <= 57) || (ch >= 65 && ch <= 90) || (ch >= 97 && ch <= 122) || ch === 45
const BlockId = {
  defineNodes: [{ name: 'BlockId' }],
  parseInline: [
    {
      name: 'BlockId',
      parse(cx, next, pos) {
        if (next !== CARET || tableDepth > 0) return -1
        const before = cx.char(pos - 1)
        if (pos !== cx.offset && before !== 32 && before !== 9 && before !== NEWLINE) return -1
        let end = pos + 1
        while (end < cx.end && isIdChar(cx.char(end))) end += 1
        if (end === pos + 1) return -1
        let rest = end
        while (rest < cx.end && (cx.char(rest) === 32 || cx.char(rest) === 9)) rest += 1
        if (rest < cx.end && cx.char(rest) !== NEWLINE) return -1
        return cx.addElement(cx.elt('BlockId', pos, end))
      },
    },
  ],
}

// 脚注（0.1.15）。本文の「[^1]」は FootnoteRef、行の頭の「[^1]:」は FootnoteLabel（脚注の中身の行）。
// 「[^1](URL)」は今までどおりリンクとして読む。表のマスの中では読まない（上の tableDepth）。中身が1語だけの「[^1]: 語」は、Markdown の読み取りがリンクの定義（LinkReference）にするので、プレビューの側で見分ける。
const Footnote = {
  defineNodes: [{ name: 'FootnoteRef' }, { name: 'FootnoteLabel' }],
  parseInline: [
    {
      name: 'Footnote',
      before: 'Link',
      parse(cx, next, pos) {
        if (next !== OPEN_BRACKET || cx.char(pos + 1) !== CARET || tableDepth > 0) return -1
        let end = pos + 2
        while (end < cx.end) {
          const ch = cx.char(end)
          if (ch === CLOSE_BRACKET) break
          if (ch === OPEN_BRACKET || ch === NEWLINE || ch === 32 || ch === 9) return -1
          end += 1
        }
        if (end === pos + 2 || cx.char(end) !== CLOSE_BRACKET || cx.char(end + 1) === OPEN_PAREN) return -1
        const lineStart = pos === cx.offset || cx.char(pos - 1) === NEWLINE
        const name = lineStart && cx.char(end + 1) === 58 ? 'FootnoteLabel' : 'FootnoteRef'
        return cx.addElement(cx.elt(name, pos, end + 1))
      },
    },
  ],
}

const EQUAL = 61
const PERCENT = 37
const HASH = 35
const isSpace = (ch) => ch === 32 || ch === 9 || ch === 10 || Number.isNaN(ch) || ch === -1 || ch === undefined

// Obsidianのハイライト「==文字==」。中の太字なども読めるように、取り消し線と同じ区切りの仕組みを使う。
const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' }
const Highlight = {
  defineNodes: [{ name: 'Highlight' }, { name: 'HighlightMark' }],
  parseInline: [
    {
      name: 'Highlight',
      after: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== EQUAL || cx.char(pos + 1) !== EQUAL || cx.char(pos + 2) === EQUAL || cx.char(pos - 1) === EQUAL) return -1
        const before = cx.char(pos - 1)
        const after = cx.char(pos + 2)
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !isSpace(after), !isSpace(before))
      },
    },
  ],
}

// Obsidianのコメント「%%文字%%」。行の中のものと、行の頭の「%%」から次の「%%」までの複数行のものがある。
export const ObsidianComment = {
  defineNodes: [{ name: 'ObsidianComment' }, { name: 'ObsidianCommentBlock', block: true }],
  parseInline: [
    {
      name: 'ObsidianComment',
      before: 'Escape',
      parse(cx, next, pos) {
        if (next !== PERCENT || cx.char(pos + 1) !== PERCENT) return -1
        for (let i = pos + 2; i < cx.end - 1; i++) {
          if (cx.char(i) === NEWLINE) return -1
          if (cx.char(i) === PERCENT && cx.char(i + 1) === PERCENT) return cx.addElement(cx.elt('ObsidianComment', pos, i + 2))
        }
        return -1
      },
    },
  ],
  parseBlock: [
    {
      name: 'ObsidianCommentBlock',
      before: 'HorizontalRule',
      parse(cx, line) {
        if (!line.text.startsWith('%%')) return false
        // 同じ行で閉じているものは、行の中のコメントとして読む。
        if (line.text.indexOf('%%', 2) >= 0) return false
        const start = cx.lineStart
        // 閉じていないときは、Obsidianと同じく、そこから最後までをコメントにする。
        let end = cx.lineStart + line.text.length
        while (cx.nextLine()) {
          end = cx.lineStart + line.text.length
          if (line.text.includes('%%')) {
            cx.addElement(cx.elt('ObsidianCommentBlock', start, end))
            cx.nextLine()
            return true
          }
        }
        cx.addElement(cx.elt('ObsidianCommentBlock', start, end))
        return true
      },
      // 段落のすぐ下の行でも、行の頭の「%%」からコメントを始める。
      endLeaf(cx, line) {
        return line.text.startsWith('%%') && line.text.indexOf('%%', 2) < 0
      },
    },
  ],
}

// Obsidianのタグ「#仕事」「#受信箱/読む」。前が空白か行の頭のときだけ。数字だけのものはタグにしない。
export const TAG_CHAR = /[\p{L}\p{N}\p{M}_\-/\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]/u
// タグの前に来てよい文字。日本語の文章でよく使う全角の空白も入れる。
export const beforeTag = (ch) => isSpace(ch) || ch === 0x3000 || ch === 0xa0

// 頭の # を外したタグの名前が、本文の #tag と同じ決まりで読める名前か（使える文字だけで、数字だけではない）。
// プロパティの tags の値を、本文のタグと同じ決まりで確かめるのに使う（src/tags.mjs）。
export function isTagText(text) {
  const body = String(text ?? '')
  if (!body || /^\d+$/.test(body)) return false
  for (const ch of body) if (!TAG_CHAR.test(ch)) return false
  return true
}

const Tag = {
  defineNodes: [{ name: 'Tag' }],
  parseInline: [
    {
      name: 'Tag',
      before: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== HASH || !beforeTag(cx.char(pos - 1))) return -1
        let end = pos + 1
        while (end < cx.end) {
          const code = cx.slice(end, end + 2)
          const ch = String.fromCodePoint(code.codePointAt(0))
          if (!TAG_CHAR.test(ch)) break
          end += ch.length
        }
        const body = cx.slice(pos + 1, end)
        // Obsidianと同じく、数字以外の文字が1つもないものはタグにしない。
        if (!body || /^\d+$/.test(body)) return -1
        return cx.addElement(cx.elt('Tag', pos, end))
      },
    },
  ],
}

// 段落のすぐ下の「-」1文字だけの行（後ろは空白だけ。引用の中の「> - 」も）は、見出しの下線にせず、そこで段落を終える。
// その行は中身のない箇条書きとして読まれる。ひな形の「Q. 〜」の行の次に空の「- 」があると、
// 標準の決まり（CommonMark）では「Q. 〜」が2段目の見出しになり、文字が大きく見えてしまうため。
// 「--」「---」「=」「===」の下線は、今までどおり見出しにする。GitHub など標準どおりの表示とは、この1点だけ違う。
const LONE_DASH = /^-[\t ]*$/
const EmptyBulletNotUnderline = {
  parseBlock: [
    {
      name: 'EmptyBulletNotUnderline',
      parse: () => false,
      // 4文字以上の字下げは下線にも箇条書きにもならない（段落の続き）ので、そのままにする。
      endLeaf: (cx, line) => line.indent - line.baseIndent < 4 && LONE_DASH.test(line.text.slice(line.pos)),
    },
  ],
}

// 英字の項目は、読み取りの部分（AlphaListSyntax）だけ。プレビューでは、たたむ範囲を足した AlphaList に入れ替える（markdown-ext.mjs）。
export const noteSyntaxExtensions = [GFM_MARKED, Frontmatter, MathBlock, InlineMath, ImageEmbed, NoteEmbed, Footnote, BlockId, WikiLink, Highlight, ObsidianComment, Tag, EmptyBulletNotUnderline, AlphaListSyntax]
