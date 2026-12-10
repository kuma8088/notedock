// 先頭のプロパティの aliases に書いた別名を読む（0.1.13。本人の決定 A-004 log-046）。
// 書き方は、文字列1つ（aliases: アルファ）、[a, b]、リスト（- a）の3つ。Obsidian と同じく、項目の名前の大文字小文字は区別しない。
// サーバーのタグの索引（server/tags.mjs）がノートごとに読み、GET /api/tags の aliases で画面に渡す。
import { parseFrontmatter } from './yaml-lite.mjs'

// 先頭のプロパティのかたまり（1行目の --- から、閉じの --- の行まで）。なければ null。
// タグの索引が全部のノートで呼ぶので、1行目が --- でないノート（ほとんどのノート）は、本文を分けずにすぐ返す。
function frontmatterBlock(text) {
  const source = String(text ?? '')
  const first = source.indexOf('\n')
  if (first < 0 || source.slice(0, first).trimEnd() !== '---') return null
  const close = /\n---[ \t\r]*(?=\n|$)/g
  close.lastIndex = first
  const found = close.exec(source)
  if (!found) return null
  // 閉じの --- の直後まで（後ろの空白と \r は入れない。parseFrontmatter は最後の行が --- のものだけを読むため）。
  return source.slice(0, found.index + 4).replace(/\r\n?/g, '\n')
}

export function aliasesIn(text) {
  const block = frontmatterBlock(text)
  if (!block) return []
  const item = parseFrontmatter(block).items.find((candidate) => candidate.key.toLowerCase() === 'aliases')
  if (!item) return []
  const values = Array.isArray(item.value) ? item.value : [item.value]
  const out = []
  for (const value of values) {
    const name = String(value ?? '').trim().normalize('NFC')
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}
