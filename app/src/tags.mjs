// ノートの文字からタグを取り出す（M1。サーバーのタグの索引 server/tags.mjs が使う）。DOM に頼らない。
// 本文は、エディターと同じ Markdown の読み取り（noteSyntaxExtensions の Tag）で読む。コードの囲み・行内コード・HTML のかたまり・
// 見出しの記号・URL の中の #（前が空白でない）は、エディターと同じ決まりで外れる。Obsidian のコメント（%%…%%）の中も外れる。
// プレビューと同じく、リンクの文字の中は数えない（プレビューは親が Link のときだけ外すが、ここでは Link と Image の中を全部外す）。
// プロパティは tags の3つの書き方（下に - で並べる、[a, b]、tags: a）を読み、値の頭の # を外す。1つの値（tags: a, b）はカンマで分ける。
import { parser as markdownParser } from '@lezer/markdown'

import { isTagText, noteSyntaxExtensions } from './markdown-syntax.mjs'
import { frontmatterBlock } from './tasks.mjs'
import { parseFrontmatter } from './yaml-lite.mjs'

const BOM = String.fromCharCode(0xfeff)
const parser = markdownParser.configure(noteSyntaxExtensions)
// 中のタグを数えないもの。Link と Image は、リンクの文字（画像の説明の文字）の中。Frontmatter はプロパティとして別に読む。
const SKIP = new Set(['Link', 'Image', 'Frontmatter'])

// タグを比べるときのキー。頭の # を外し、大文字小文字と濁点の持ち方（NFC と NFD）をそろえる。
// 大文字小文字をまとめるのは Obsidian と同じ。濁点の持ち方をまとめるのは、NoteDock で決めたこと（見た目が同じで、Mac のファイル名などで混ざるため）。
export function tagKey(name) {
  return String(name ?? '').replace(/^#/, '').normalize('NFC').toLowerCase()
}

// プロパティの tags の値1つを、タグの名前にする。読めない値（空、空白や使えない文字が入っている、数字だけ）は null。
function propTag(value) {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/^#/, '').normalize('NFC')
  return isTagText(name) ? name : null
}

// プロパティの tags の値。一覧ならそのまま、1つの値（プロパティ欄の文字の欄で「仕事, 読書」と打ったもの）ならカンマで分ける。
function propValues(value) {
  if (Array.isArray(value)) return value
  return typeof value === 'string' ? value.split(',') : []
}

// 1つのノートの文字から、書いてあるタグの名前（頭の # なし、NFC）を返す。同じ書き方は1回だけ。
// 大文字小文字だけ違う書き方（Work と work）は別々に返す（どちらが多く使われたかを索引で数えるため）。
export function tagsIn(text) {
  let normal = String(text ?? '')
  if (normal.startsWith(BOM)) normal = normal.slice(1)
  normal = normal.replace(/\r\n?/g, '\n')
  const found = new Set()
  const front = frontmatterBlock(normal)
  if (front) {
    for (const item of parseFrontmatter(front).items) {
      if (item.key.toLowerCase() !== 'tags') continue
      for (const value of propValues(item.value)) {
        const name = propTag(value)
        if (name) found.add(name)
      }
    }
  }
  // 本文に # が1つもなければ、読み取りを省く（プロパティの tags は上で読んだ）。
  if (!normal.includes('#')) return [...found]
  parser.parse(normal).iterate({
    enter(node) {
      if (SKIP.has(node.name)) return false
      if (node.name === 'Tag') {
        found.add(normal.slice(node.from + 1, node.to).normalize('NFC'))
        return false
      }
      return undefined
    },
  })
  return [...found]
}