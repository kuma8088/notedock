// ノートの文字からタグを取り出す（M1。サーバーのタグの索引 server/tags.mjs が使う）。DOM に頼らない。
// 本文は、エディターと同じ Markdown の読み取り（noteSyntaxExtensions の Tag）で読む。コードの囲み・行内コード・HTML のかたまり・
// 見出しの記号・URL の中の #（前が空白でない）は、エディターと同じ決まりで外れる。Obsidian のコメント（%%…%%）の中も外れる。
// プレビューと同じく、リンクの文字の中は数えない（プレビューは親が Link のときだけ外すが、ここでは Link と Image の中を全部外す）。
// プロパティは tags の3つの書き方（下に - で並べる、[a, b]、tags: a）を読み、値の頭の # を外す。1つの値（tags: a, b）はカンマで分ける。
// 大きいノート（LIGHT_CHARS を超えるもの）は、Markdown の読み取りを使わず、行ごとの軽い読み方（lightTagsIn）で数える。
// Markdown の読み取りは、1つの段落にリンクがたくさん並ぶと、長さの2乗で時間がかかる（3MB で8秒ほど）ため。
import { parser as markdownParser } from '@lezer/markdown'

import { TAG_CHAR, beforeTag, isTagText, noteSyntaxExtensions } from './markdown-syntax.mjs'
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

// 本文がこの長さ（文字の数）を超えるノートは、軽い読み方にする。10万文字の、リンクが並んだ1つの段落で、Markdown の読み取りが20ミリ秒ほど。
export const LIGHT_CHARS = 100_000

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

const NUL = String.fromCharCode(1)
const FENCE_OPEN = /^[\t ]*(?:(?:[-*+]|\d{1,9}[.)])[\t ]+)?(`{3,}|~{3,})(.*)$/
const QUOTE_PREFIX = /^(?:[\t ]*>[\t ]?)*/
// 行の中で、タグを数えないところ（Obsidian のコメント、HTML のコメント、行内コード、[[ ]] のリンクと埋め込み、リンクの文字と
// 画像の説明）を、同じ長さの印に置き換える。消すと、前後がつながって別のタグになったり、前が空白になってタグになったりするため、
// 空白でもタグの文字でもない文字にする。正規表現は閉じのない [ や ` が並ぶ長い行で長さの2乗の時間がかかるので、前から1回だけ見る
// （閉じを探す位置は前へしか進まないように覚えておく）。
function maskLine(line) {
  const text = line
  const ranges = []
  // 閉じの記号ごとに、最後に探した位置と見つかった位置（-1 は、そこから先にない）。
  const next = new Map()
  const find = (token, from) => {
    const hit = next.get(token)
    if (hit && hit.from <= from && (hit.at === -1 || hit.at >= from)) return hit.at
    const at = text.indexOf(token, from)
    next.set(token, { from, at })
    return at
  }
  // 閉じのない長さの ` の並び（同じ長さの並びはもう探さない）。
  const noTick = new Set()
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '%' && text[i + 1] === '%') {
      const end = find('%%', i + 2)
      if (end >= 0) {
        ranges.push([i, end + 2])
        i = end + 2
        continue
      }
    } else if (ch === '<' && text.startsWith('<!--', i)) {
      const end = find('-->', i + 4)
      if (end >= 0) {
        ranges.push([i, end + 3])
        i = end + 3
        continue
      }
    } else if (ch === '`') {
      let run = 1
      while (text[i + run] === '`') run++
      if (!noTick.has(run)) {
        const mark = '`'.repeat(run)
        let at = text.indexOf(mark, i + run)
        // ちょうど同じ長さの並びで閉じる（長い並びの一部は閉じにしない）。
        while (at >= 0) {
          let len = 0
          while (text[at + len] === '`') len++
          if (len === run) break
          at = text.indexOf(mark, at + len)
        }
        if (at >= 0) {
          ranges.push([i, at + run])
          i = at + run
          continue
        }
        noTick.add(run)
      }
      i += run
      continue
    } else if (ch === '[') {
      const start = text[i - 1] === '!' ? i - 1 : i
      const close = find(']', i + 1)
      if (close >= 0 && text[i + 1] === '[' && text[close + 1] === ']' && close > i + 1) {
        ranges.push([start, close + 2])
        i = close + 2
        continue
      }
      if (close >= 0 && text[close + 1] === '(') {
        const paren = find(')', close + 2)
        if (paren >= 0) {
          ranges.push([start, paren + 1])
          i = paren + 1
          continue
        }
      }
    }
    i++
  }
  if (!ranges.length) return text
  let out = ''
  let at = 0
  for (const [from, to] of ranges) {
    out += text.slice(at, from) + NUL.repeat(to - from)
    at = to
  }
  return out + text.slice(at)
}

// 1行（maskLine を通したもの）の中の #tag を集める。前が空白か行の頭で、数字だけでないもの（Tag の読み取りと同じ決まり）。
function scanLine(text, found) {
  for (let pos = text.indexOf('#'); pos >= 0; pos = text.indexOf('#', pos + 1)) {
    if (pos > 0 && !beforeTag(text.charCodeAt(pos - 1))) continue
    let end = pos + 1
    while (end < text.length) {
      const ch = String.fromCodePoint(text.codePointAt(end))
      if (!TAG_CHAR.test(ch)) break
      end += ch.length
    }
    const body = text.slice(pos + 1, end)
    if (body && !/^\d+$/.test(body)) found.add(body.normalize('NFC'))
    pos = end - 1
  }
}

// 大きいノートの本文（先頭のプロパティを外したもの）の軽い読み方。行ごとに見て、コードの囲み・複数行の %%…%% と
// HTML のコメントの中は数えず、行の中の行内コード・リンクの文字・コメントを外してから #tag を探す。
// Markdown の読み取りと違うところ：字下げ4つのコード、HTML のかたまり（<div> など）の中、行をまたぐ行内コードとリンクの文字の中、
// 参照の形のリンク（[文字][名前]）の文字の中の # も数える。
export function lightTagsIn(body, found = new Set()) {
  let fence = null
  let percent = false
  // 行の頭から始まった、閉じていない HTML のコメントの中か。
  let html = false
  for (const line of String(body ?? '').split('\n')) {
    if (fence) {
      const close = line.replace(QUOTE_PREFIX, '').match(/^[\t ]*(`{3,}|~{3,})[\t ]*$/)
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null
      continue
    }
    if (percent) {
      if (line.includes('%%')) percent = false
      continue
    }
    let text = line
    // HTML のかたまりなので、閉じた行の残りも読まない。
    if (html) {
      if (text.includes('-->')) html = false
      continue
    }
    if (text.startsWith('%%') && text.indexOf('%%', 2) < 0) {
      percent = true
      continue
    }
    const open = text.replace(QUOTE_PREFIX, '').match(FENCE_OPEN)
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) {
      fence = open[1]
      continue
    }
    // 行の頭から始まる HTML のコメントは HTML のかたまりで、閉じた行の残りまで読まない（閉じなければ、閉じる行まで）。
    // 段落の途中の <!-- は、同じ行で閉じたものだけを外す（行をまたぐものの中は数える）。
    const head = text.match(/^ {0,3}<!--/)
    if (head) {
      if (!text.includes('-->', head[0].length)) html = true
      continue
    }
    scanLine(maskLine(text), found)
  }
  return [...found]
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
  if (normal.length - (front?.length ?? 0) > LIGHT_CHARS) return lightTagsIn(normal.slice(front?.length ?? 0), found)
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
