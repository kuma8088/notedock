// 先頭のプロパティの aliases に書いた別名を読む（0.1.13。本人の決定 A-004 log-046）。
// 書き方は、文字列1つ（aliases: アルファ）、[a, b]、リスト（- a）の3つ。Obsidian と同じく、項目の名前の大文字小文字は区別しない。
// サーバーのタグの索引（server/tags.mjs）がノートごとに読み、GET /api/tags の aliases で画面に渡す。
import { parseFrontmatter } from './yaml-lite.mjs'

// 先頭のプロパティのかたまり（1行目の --- から、閉じの --- まで）。なければ null。
function frontmatterBlock(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  if (lines[0]?.trimEnd() !== '---') return null
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---')
  if (end < 0) return null
  return lines.slice(0, end + 1).join('\n')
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
