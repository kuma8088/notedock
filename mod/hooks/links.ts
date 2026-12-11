// 返事の中の、Vault の中のノート（.md）へのリンクの後ろに、NoteDock で開くリンクを足す（0.1.17、BL-069、A-004 log-066）。
// 足すのは Markdown のリンク（[文字](場所)）だけ。灰色の枠（`…` とコードのかたまり）の中と、ふつうの文字で書いた場所には足さない。
// 元のリンクは残す。足すリンクには鍵とチャットの番号を入れない（返事の画面や撮った画像に写るため）。
import type { ChatLinks } from '../types'
import { editorUrl } from './open'
import { notePathOf } from './tools'

type Target = Exclude<ChatLinks, null>

export const NOTEDOCK_LABEL = 'NoteDock'

export function addNoteDockLinks(text: string, at: Target): string {
  let fence: { ch: string; len: number } | null = null
  let blank = true // 前の行が空行（か返事の初め）
  let open = true // 前の行が空行・見出し・区切り線・コードのかたまりの終わり（か返事の初め）。字下げしたコードのかたまりは、ここから始められる
  let indented = false // 4つの空白かタブで字下げしたコードのかたまりの中
  let item: number | null = null // リストの項目の中身が始まる桁（- item なら2）。リストの外なら null
  return text
    .split('\n')
    .map(line => {
      const wasBlank = blank
      const wasOpen = open
      blank = !line.trim()
      open = blank
      // コードのかたまり（``` か ~~~ の行で囲んだところ）。リストや引用の中で字下げしたもの、リストの印と同じ行で始まるもの（- ~~~）も同じに扱う。
      const m = /^(?:[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+)*[ \t>]*(`{3,}|~{3,})(.*)$/.exec(line)
      const marks = m?.[1] ?? ''
      const rest = m?.[2] ?? ''
      if (fence) {
        if (marks[0] === fence.ch && marks.length >= fence.len && !rest.trim()) {
          fence = null
          open = true
        }
        return line
      }
      // 4つの空白かタブで字下げしたコードのかたまり（0.1.17 のレビュー）。段落の続きにはならない行（空行、見出しなどのあと）から始まり、
      // 空行をはさんで字下げした行が続くあいだ続く。リストの項目の中では、項目の中身の桁からさらに4つ字下げした行だけ。
      const lead = indentWidth(line)
      const base = item ?? 0
      if (!blank && lead >= base + 4 && (indented || wasOpen)) {
        indented = true
        return line
      }
      if (blank) return line
      indented = false
      const heading = /^ {0,3}(#{1,6}([ \t]|$)|([-*_])([ \t]*\3){2,}[ \t]*$)/.test(line)
      const li = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/.exec(line)
      if (li && lead <= base + 3) item = indentWidth(li[0].replace(/[^ \t]/g, ' '))
      else if (item !== null && lead < item && (wasBlank || heading || marks)) item = null
      if (marks && lead <= base + 3 && !(marks[0] === '`' && rest.includes('`'))) {
        fence = { ch: marks[0] ?? '', len: marks.length }
        return line
      }
      if (heading) open = true
      return inLine(line, at)
    })
    .join('\n')
}

// 行の頭の空白の幅（タブは次の4の倍数まで進める）。
function indentWidth(line: string): number {
  let w = 0
  for (const c of line) {
    if (c === ' ') w++
    else if (c === '\t') w += 4 - (w % 4)
    else break
  }
  return w
}

function inLine(line: string, at: Target): string {
  let out = ''
  let i = 0
  while (i < line.length) {
    const c = line[i]
    if (c === '\\') {
      out += line.slice(i, i + 2)
      i += 2
      continue
    }
    if (c === '`') {
      const end = codeSpanEnd(line, i)
      out += line.slice(i, end)
      i = end
      continue
    }
    if (c === '[' && line[i - 1] !== '!') {
      const link = readLink(line, i)
      if (link) {
        out += line.slice(i, link.end)
        const note = noteOfHref(link.href, at)
        if (note) out += ` [${NOTEDOCK_LABEL}](${noteDockUrl(note, at)})`
        i = link.end
        continue
      }
    }
    out += c
    i++
  }
  return out
}

// i にある ` の並びで始まる、灰色の枠（`…`）の終わりの次の位置。閉じる ` がなければ、並びの次の位置（ただの文字）。
function codeSpanEnd(line: string, i: number): number {
  const run = /^`+/.exec(line.slice(i))![0].length
  for (let j = i + run; j < line.length; ) {
    const r = /^`+/.exec(line.slice(j))
    if (r) {
      if (r[0].length === run) return j + run
      j += r[0].length
    } else j++
  }
  return i + run
}

// start の [ で始まる [文字](場所) を読む。リンクでなければ null。閉じていない（返事が流れている途中の）リンクも null。
function readLink(line: string, start: number): { href: string; end: number } | null {
  let depth = 0
  let i = start
  for (; i < line.length; i++) {
    const c = line[i]
    if (c === '\\') i++
    else if (c === '`') i = codeSpanEnd(line, i) - 1
    else if (c === '[') depth++
    else if (c === ']' && --depth === 0) break
  }
  if (line[i + 1] !== '(') return null // ] で閉じていなければ i は行の終わりで、ここで落ちる
  let j = i + 2
  while (line[j] === ' ') j++
  let href: string
  if (line[j] === '<') {
    const close = line.indexOf('>', j + 1)
    if (close < 0) return null
    href = line.slice(j + 1, close)
    j = close + 1
  } else {
    const s = j
    let paren = 0
    for (; j < line.length; j++) {
      const c = line[j]
      if (c === '\\') j++
      else if (c === ' ' || c === '\t') break
      else if (c === '(') paren++
      else if (c === ')') {
        if (paren === 0) break
        paren--
      }
    }
    href = line.slice(s, Math.min(j, line.length))
  }
  while (line[j] === ' ') j++
  // リンクの題（"…"、'…'、(…)）は読み飛ばす。
  const open = line[j]
  if (open === '"' || open === "'" || open === '(') {
    const close = line.indexOf(open === '(' ? ')' : open, j + 1)
    if (close < 0) return null
    j = close + 1
    while (line[j] === ' ') j++
  }
  if (line[j] !== ')') return null
  return { href, end: j + 1 }
}

// リンクの場所が Vault の中のノートなら、Vault から見た場所（区切りは /）。それ以外は null。
// 読むのは絶対パスの3つの書き方だけ：/Users/…/a.md（Windows では C:\…\a.md と C:/…/a.md）と file:///…/a.md。
// 相対の場所、http(s)、mailto、# だけのリンクには足さない。場所の読み取りは open_note と同じ決まり（notePathOf）。
export function noteOfHref(href: string, at: Pick<Target, 'roots' | 'os'>): string | null {
  let h = href.trim()
  if (/^file:\/\//i.test(h)) h = h.slice('file://'.length) // file:///C:/… は /C:/… のまま notePathOf が読む。file://サーバー名/… は下で落ちる
  if (!/^(\/|[A-Za-z]:[\\/])/.test(h)) return null
  // a.md#見出し・a.md#L12 の # より後ろは使わない（ノートを開くだけ）。
  if (!/\.md$/i.test(h)) {
    const k = h.toLowerCase().indexOf('.md#')
    if (k < 0) return null
    h = h.slice(0, k + 3)
  }
  try {
    h = decodeURIComponent(h)
  } catch {
    // %の書き方が崩れていれば、そのまま使う
  }
  for (const root of at.roots) {
    const path = notePathOf(h, root, at.os)
    // . で始まる名前と node_modules の中は、サーバーが開かない（app/server/paths.mjs の checkSegment）ので足さない（0.1.17 のレビュー）。
    if (path !== null) return path.split('/').some(part => part.startsWith('.') || part.toLowerCase() === 'node_modules') ? null : path
  }
  return null
}

// 鍵とチャットの番号を付けないエディターのアドレス。( と ) は Markdown のリンクを閉じないよう %28 と %29 にする。
function noteDockUrl(note: string, at: Target): string {
  return editorUrl({ port: at.port, today: false, note, lang: at.lang }).replace(/\(/g, '%28').replace(/\)/g, '%29')
}
