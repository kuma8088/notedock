// 先頭のプロパティの aliases に書いた別名を読む（0.1.13。本人の決定 A-004 log-046）。
// 書き方は、文字列1つ（aliases: アルファ）、[a, b]、リスト（- a）の3つ。Obsidian と同じく、項目の名前の大文字小文字は区別しない。
// サーバーのタグの索引（server/tags.mjs）がノートごとに読み、GET /api/tags の aliases で画面に渡す。
import { parseFrontmatter } from './yaml-lite.mjs'

// 先頭のプロパティのかたまり（1行目の --- から、閉じの --- の行まで）。なければ null。
// タグの索引が全部のノートで呼ぶので、1行目が --- でないノート（ほとんどのノート）は、本文を分けずにすぐ返す。
function frontmatterBlock(text) {
  // 先頭の BOM は外す（readNote は BOM を残して返す）。
  const source = String(text ?? '').replace(/^\uFEFF/, '')
  const first = source.indexOf('\n')
  if (first < 0 || source.slice(0, first).trimEnd() !== '---') return null
  const close = /\n---[ \t\r]*(?=\n|$)/g
  close.lastIndex = first
  const found = close.exec(source)
  if (!found) return null
  // 閉じの --- の直後まで（後ろの空白と \r は入れない。parseFrontmatter は最後の行が --- のものだけを読むため）。
  return source.slice(0, found.index + 4).replace(/\r\n?/g, '\n')
}

// aliases: [a, "b, c", 'd'] の [ ] の中を、引用符の外のカンマで分ける。引用符は外し、"…" の中の \" と \\ は戻す、'…' の中の '' は ' に戻す。
function flowItems(line) {
  const inner = line.slice(line.indexOf('[') + 1, line.lastIndexOf(']'))
  const out = []
  let current = ''
  let quote = null
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i]
    if (quote === '"') {
      if (char === '\\' && i + 1 < inner.length) current += inner[++i]
      else if (char === '"') quote = null
      else current += char
    } else if (quote === "'") {
      if (char === "'" && inner[i + 1] === "'") current += inner[++i]
      else if (char === "'") quote = null
      else current += char
    } else if ((char === '"' || char === "'") && current.trim() === '') {
      current = ''
      quote = char
    } else if (char === ',') {
      out.push(current)
      current = ''
    } else current += char
  }
  out.push(current)
  return out
}

export function aliasesIn(text) {
  const block = frontmatterBlock(text)
  if (!block) return []
  const { items, lines } = parseFrontmatter(block)
  const item = items.find((candidate) => candidate.key.toLowerCase() === 'aliases')
  if (!item) return []
  // [a, "b, c"] の形は、引用符の中のカンマで分けないよう、行を読み直す（parseFrontmatter はカンマで分ける）。
  const values = item.flow ? flowItems(lines[item.start]) : Array.isArray(item.value) ? item.value : [item.value]
  const out = []
  for (const value of values) {
    const name = String(value ?? '').trim().normalize('NFC')
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}
