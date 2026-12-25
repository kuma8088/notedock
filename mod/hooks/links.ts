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
      // (?![ \t]) は、印のあとの空白の分け方を1通りにする。ないと、-  -  - … のように空白が2つ以上の印が続く行で、試す回数が倍々に増える
      // 正規表現の実装がある（V8。claude plugin test の環境では増えないので、テストでは見分けられない。0.1.18）。
      const m = /^(?:[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?![ \t]))*[ \t>]*(`{3,}|~{3,})(.*)$/.exec(line)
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

// 1行の中のリンクの後ろに足す。頭から1回だけ読む（0.1.18、A-004 log-078）。[ を見つけるたびに行の終わりまで読み直すと、
// 閉じていない [ が長く続く返事で、描くのが止まるため。どの ] がどの [ を閉じるかは、CommonMark と同じく、閉じていない [ の積み重ねで決める。
function inLine(line: string, at: Target): string {
  let out = ''
  let copied = 0 // out に写し終えた位置
  const opens: boolean[] = [] // まだ閉じていない [。true は画像の ![
  let dead = 0 // 中にリンクができたので、もうリンクになれない外側の [ の数（リンクの中にリンクは入らない）
  const unclosed = new Set<number>()
  let i = 0
  while (i < line.length) {
    const c = line[i]
    if (c === '\\') {
      i += 2
      continue
    }
    if (c === '`') {
      i = codeSpanEnd(line, i, unclosed)
      continue
    }
    if (c === '[') opens.push(line[i - 1] === '!')
    if (c !== ']' || !opens.length) {
      i++
      continue
    }
    const image = opens.pop()!
    const canLink = opens.length >= dead
    dead = Math.min(dead, opens.length)
    const dest = line[i + 1] === '(' && (image || canLink) ? readNoteDest(line, i + 2, at) : null
    if (!dest) {
      i++
      continue
    }
    i = dest.end
    if (image) continue
    dead = opens.length
    const note = noteOfHref(dest.href, at)
    if (!note) continue
    out += `${line.slice(copied, i)} [${NOTEDOCK_LABEL}](${noteDockUrl(note, at)})`
    copied = i
  }
  return out + line.slice(copied)
}

// i にある ` の並びで始まる、灰色の枠（`…`）の終わりの次の位置。閉じる ` がなければ、並びの次の位置（ただの文字）。
// unclosed には、この行のここより後ろに閉じる並びがないと分かった長さを覚え、同じ長さをもう一度探さない。
function codeSpanEnd(line: string, i: number, unclosed: Set<number>): number {
  const runEnd = (j: number) => {
    while (line[j] === '`') j++
    return j
  }
  const start = runEnd(i)
  const run = start - i
  if (unclosed.has(run)) return start
  for (let j = line.indexOf('`', start); j >= 0; ) {
    const end = runEnd(j)
    if (end - j === run) return end
    j = line.indexOf('`', end)
  }
  unclosed.add(run)
  return start
}

// 場所の中のかっこの入れ子の上限（CommonMark の実装と同じ32）。閉じていない ( が続く行で、何度も行の終わりまで読まないため。
const MAX_PARENS = 32

// [文字]( のすぐ後ろ（j）から、場所と、閉じる ) の次の位置を読む。リンクでなければ null。閉じていない（返事が流れている途中の）リンクも null。
function readDest(line: string, j: number): { href: string; end: number } | null {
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
      else if (c === '(' && ++paren > MAX_PARENS) return null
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

// 空白があるのに < > で囲んでいない場所を読む上限（文字）。リンクになりかけの文字が長く続く行で、何度も行の終わりまで読まないため。
const MAX_SPACED = 1024
// .md のすぐ後ろの行番号（:13、:13-20、:13:5）
const LINE_NUMBERS = /(\.md):\d+(?:[-:]\d+)*$/i

// ふつうに読んだ場所がノートでなければ、空白のある場所として読み直す。どちらもノートでなければ、ふつうに読んだほうを返す。
function readNoteDest(line: string, j: number, at: Target): { href: string; end: number } | null {
  const plain = readDest(line, j)
  if (plain && noteOfHref(plain.href, at)) return plain
  return readSpacedDest(line, j, at.os) ?? plain
}

// 空白のある場所は、Markdown の決まりでは < > で囲まないとリンクにならないが、
// Claude は囲まずに書くことがあり、Claude アプリはそれもリンクとして出す（2026-12-13 に Windows で確かめた）。
// 読むのは、絶対パスで始まり、閉じる ) までの全体（題を除く）が1つの .md で終わるものだけ。文が続くもの（a.md を見て）や、2つの場所を並べたもの（a.md:13 と b.md）は null。
// Windows の \ はフォルダーの区切りでもあるので、\( もかっことして数える（C:\V\(old)\a b.md。a \(1\).md も、かっこの数が合うので読める）。
function readSpacedDest(line: string, j: number, os: Target['os']): { href: string; end: number } | null {
  const text = line.slice(j, j + MAX_SPACED)
  if (!/^ *(\/|[A-Za-z]:[\\/]|file:\/\/)/i.test(text)) return null
  let paren = 0
  let k = 0
  for (; k < text.length; k++) {
    if (text[k] === '\\' && os !== 'win32') k++
    else if (text[k] === '(' && ++paren > MAX_PARENS) return null
    else if (text[k] === ')' && paren-- === 0) break
  }
  if (k >= text.length) return null
  let href = text.slice(0, k).trim()
  // リンクの題（"…"、'…'）は外す。
  const quote = href.at(-1)
  if (quote === '"' || quote === "'") href = href.slice(0, Math.max(0, href.lastIndexOf(quote, href.length - 2))).trimEnd()
  const path = href.replace(/(\.md)\\?#.*$/i, '$1').replace(LINE_NUMBERS, '$1')
  return /\.md$/i.test(path) && !/\.md(?:[:,;、。][^\\/]*)?\s/i.test(path) ? { href, end: j + k + 1 } : null
}

// リンクの場所が Vault の中のノートなら、Vault から見た場所（区切りは /）。それ以外は null。
// 読むのは絶対パスの3つの書き方だけ：/Users/…/a.md（Windows では C:\…\a.md と C:/…/a.md）と file:///…/a.md。
// 相対の場所、http(s)、mailto、# だけのリンクには足さない。場所の読み取りは open_note と同じ決まり（notePathOf）。
export function noteOfHref(href: string, at: Pick<Target, 'roots' | 'os'>): string | null {
  let h = href.trim()
  if (/^file:\/\//i.test(h)) h = h.slice('file://'.length) // file:///C:/… は /C:/… のまま notePathOf が読む。file://サーバー名/… は下で落ちる
  if (!/^(\/|[A-Za-z]:[\\/])/.test(h)) return null
  // 見出しや行の印（#見出し・#L12）は使わない（ノートを開くだけ）。open_note（tools.ts の splitNoteAnchor）と同じく、最初の .md# で分ける。
  // それより前の # は、フォルダーやノートの名前の一部（C#/a.md）。open_note と違い、全体が .md で終わるときも分ける
  // （リンクの a.md#x.md は、名前が .md で終わる見出しを指すため。0.1.18、A-004 log-078）。
  // .md のすぐ後ろの行番号（a.md:13）も使わない（Claude は行を指すときにこう書く。2026-12-25）。
  // # の前の \ は Markdown のエスケープ。見出しの中の文字がエスケープの読み方に関わらないよう、先に切る。
  h = unescapeMarkdown(h.replace(/(\.md)\\?#.*$/is, '$1').replace(LINE_NUMBERS, '$1'), at.os)
  if (!/\.md$/i.test(h)) return null
  try {
    h = decodeURIComponent(h)
  } catch {
    // %の書き方が崩れていれば、そのまま使う
  }
  if (/\p{Surrogate}/u.test(h)) return null // こわれた文字（片方だけのサロゲート）は、エディターのアドレスにできない（encodeURIComponent が落ちる）
  for (const root of at.roots) {
    const path = notePathOf(h, root, at.os)
    // . で始まる名前と node_modules の中は、サーバーが開かない（app/server/paths.mjs の checkSegment）ので足さない（0.1.17 のレビュー）。
    if (path !== null) return path.split('/').some(part => part.startsWith('.') || part.toLowerCase() === 'node_modules') ? null : path
  }
  return null
}

// Markdown のエスケープ（記号の前の \）を外す。外さないと、notePathOf が \ を区切りとして読み、a\(1\).md が a/(1/).md になる。
// Windows では \ がフォルダーの区切りでもあるので、外すのはかっこの前だけ。\( は、次のかっこにも \ が付いているときだけ外す
// （<C:\V\(old)\a.md> の \( は区切りのまま）。
function unescapeMarkdown(h: string, os: Target['os']): string {
  if (os !== 'win32') return h.replace(/\\([!-/:-@[-`{-~])/g, '$1')
  return h.replace(/\\(\((?=[^()]*\\[()])|\))/g, '$1')
}

// 鍵とチャットの番号を付けないエディターのアドレス。( と ) は Markdown のリンクを閉じないよう %28 と %29 にする。
function noteDockUrl(note: string, at: Target): string {
  return editorUrl({ port: at.port, today: false, note, lang: at.lang }).replace(/\(/g, '%28').replace(/\)/g, '%29')
}
