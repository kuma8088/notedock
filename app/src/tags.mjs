// ノートの文字からタグを取り出す（M1。サーバーのタグの索引 server/tags.mjs が使う）。DOM に頼らない。
// 本文は、エディターと同じ Markdown の読み取り（noteSyntaxExtensions の Tag）で読む。コードの囲み・行内コード・HTML のかたまり・
// 見出しの記号・URL の中の #（前が空白でない）は、エディターと同じ決まりで外れる。Obsidian のコメント（%%…%%）の中も外れる。
// プレビューと同じく、リンクの文字の中は数えない（プレビューは親が Link のときだけ外すが、ここでは Link と Image の中を全部外す）。
// プロパティは tags の3つの書き方（下に - で並べる、[a, b]、tags: a）を読み、値の頭の # を外す。1つの値（tags: a, b）はカンマで分ける。
//
// 長すぎる段落・見出し・表の行（LONG_BLOCK 文字を超えるか、LONG_LINE 文字を超える行があるもの）だけは、行の中の読み取りを
// Markdown の読み取りに任せず、軽い読み方（lightBlock）で数える。Markdown の読み取りは、1つの段落に [a] やリンクが並ぶと段落の長さの、
// 1行に $ の金額が並ぶと行の長さの、2乗の時間がかかる（$ が並ぶ4万文字の1行で0.5秒、[a] が並ぶ4万文字の段落で0.1秒ほど）ため。
// 段落や見出しの区切り（コードの囲み・引用・箇条書き・表など）は、長いものがあっても Markdown の読み取りで決める。長いものの中身を
// 各行1文字の x に縮めてから読む（区切りは変わらず、読み取りは長さに比べて速い）。
// tagsInAsync は、読み取りを少しずつ進め、sliceMs を超えるたびに pause で順番を譲る（大きいノート1つでほかの返事を止めないため）。
import { parser as markdownParser } from '@lezer/markdown'

import { TAG_CHAR, beforeTag, isTagText, noteSyntaxExtensions } from './markdown-syntax.mjs'
import { frontmatterBlock } from './tasks.mjs'
import { parseFrontmatter } from './yaml-lite.mjs'

const BOM = String.fromCharCode(0xfeff)
const parser = markdownParser.configure(noteSyntaxExtensions)
// 段落や見出しの区切りだけを決める読み取り（行の中は読まない）。長いものを探すのに使う。
const blockParser = parser.configure({ remove: parser.inlineNames.filter(Boolean) })
// 中のタグを数えないもの。Link と Image は、リンクの文字（画像の説明の文字）の中。Frontmatter はプロパティとして別に読む。
const SKIP = new Set(['Link', 'Image', 'Frontmatter'])

// 軽い読み方にする長さ（文字の数）。その長さの少し手前で、Markdown の読み取りが10〜25ミリ秒ほどになる所に決めた
// （1行：$ の金額が並ぶ4000文字で8〜9ミリ秒、段落：[a] が並ぶ1万文字で7ミリ秒ほど。測るパソコンや回によって、13〜25ミリ秒ほどになる）。
export const LONG_LINE = 4000
export const LONG_BLOCK = 10_000
// 行の中を読む、段落・見出し・表の行・チェックボックスの行。@lezer/markdown で行の中を読む（parseInline を呼ぶ）のは、ふつうの段落
// （Paragraph）、# の見出し（ATXHeading1〜6）、下線の見出し（SetextHeading1・2）、表のマス（TableCell。行ごとに TableHeader・TableRow）、
// チェックボックスの行（Task）だけ。noteSyntaxExtensions で足したかたまり（Frontmatter・MathBlock・ObsidianCommentBlock・AlphaItem）は、
// 行の中を読まないか、中に段落などを入れる入れ物。
const LEAVES = /^(?:Paragraph|ATXHeading[1-6]|SetextHeading[12]|TableHeader|TableRow|Task)$/
// 行の中を読まないかたまり。縮めた行がこの中にあれば、タグはない。表の区切りの行（TableDelimiter）と横線（HorizontalRule）も、行の中を読まない。
const NO_INLINE = /^(?:FencedCode|CodeBlock|HTMLBlock|CommentBlock|ProcessingInstructionBlock|LinkReference|MathBlock|ObsidianCommentBlock|Frontmatter|TableDelimiter|HorizontalRule)$/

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

const NUL = String.fromCharCode(1)
const ASCII_PUNCT = /[!-/:-@[-`{-~]/
const DIGIT = /[0-9]/

// 長い段落などの中で、タグを数えないところ（行内の数式、Obsidian のコメント、HTML のコメント、行内コード、[[ ]] のリンクと埋め込み、
// リンクの文字と画像の説明）を、同じ長さの印に置き換える。消すと、前後がつながって別のタグになったり、前が空白になってタグになったり
// するため、空白でもタグの文字でもない文字にする。前から1回だけ見る（閉じを探す位置は前へしか進まないように覚えておく）。
// 決まりは markdown-syntax.mjs と Markdown の読み取りに合わせた。違うところは、リンクの文字の中に [ ] があるとき（外側のリンクを
// リンクとしない）と、参照の形のリンク（[文字][名前]）を読まないこと。
function maskInline(text) {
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
  const lineEnd = (from) => {
    const at = find('\n', from)
    return at < 0 ? text.length : at
  }
  // 行内の数式（$…$）を閉じられる $ の位置。前が空白・タブ・\ でなく、後ろが数字でないもの（markdown-syntax.mjs の InlineMath と同じ）。
  const closers = []
  for (let at = text.indexOf('$'); at >= 0; at = text.indexOf('$', at + 1)) {
    const before = text[at - 1]
    if (before !== ' ' && before !== '\t' && before !== '\\' && !DIGIT.test(text[at + 1] ?? '')) closers.push(at)
  }
  let closer = 0
  // 閉じのない長さの ` の並び（同じ長さの並びはもう探さない）。
  const noTick = new Set()
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '$') {
      const first = text[i + 1]
      if (first !== undefined && first !== '$' && first !== ' ' && first !== '\t' && first !== '\n') {
        while (closer < closers.length && closers[closer] <= i + 1) closer++
        const end = closers[closer]
        if (end !== undefined && end < lineEnd(i)) {
          ranges.push([i, end + 1])
          i = end + 1
          continue
        }
      }
    } else if (ch === '\\') {
      // 逃がした記号（\` \[ \$ など）は、行内コードやリンクの始まりにしない。
      if (ASCII_PUNCT.test(text[i + 1] ?? '')) {
        i += 2
        continue
      }
    } else if (ch === '%' && text[i + 1] === '%') {
      // 行の中のコメントは、同じ行で閉じるものだけ。
      const end = find('%%', i + 2)
      if (end >= 0 && end < lineEnd(i)) {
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
      if (text[i + 1] === '[') {
        // [[ ]] のリンク。中に [ と改行がなく、すぐあとが ( でないもの（markdown-syntax.mjs の WikiLink と同じ）。
        const close = find(']', i + 2)
        const open = find('[', i + 2)
        const nl = find('\n', i + 2)
        if (close >= 0 && (open < 0 || open > close) && (nl < 0 || nl > close) && text[close + 1] === ']' && text[close + 2] !== '(') {
          ranges.push([start, close + 2])
          i = close + 2
          continue
        }
      }
      // リンクの文字。この [ のあと、次の [ より先に ] があり、そのすぐあとが ( のものだけ（閉じのない [ のあとのリンクは、そのリンクだけ）。
      const close = find(']', i + 1)
      const open = find('[', i + 1)
      if (close >= 0 && (open < 0 || open > close) && text[close + 1] === '(') {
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
    if (from < at) continue
    out += text.slice(at, from) + NUL.repeat(to - from)
    at = to
  }
  return out + text.slice(at)
}

// 文字（maskInline を通したもの）の中の #tag を集める。前が空白・改行か頭で、数字だけでないもの（Tag の読み取りと同じ決まり）。
function scanTags(text, found) {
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

// 空白とタブだけの行か（行の頭から見る。長い行を切り出さないように、位置を決めて読む）。
const BLANK_LINE = /[\t ]*(?:\n|$)/y
function isBlankLine(text, start) {
  BLANK_LINE.lastIndex = start
  return BLANK_LINE.test(text)
}

// 行の頭の位置の一覧。
function lineStarts(text) {
  const starts = [0]
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1)
  return starts
}

// pos がある行の番号。
function lineOf(starts, pos) {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] <= pos) lo = mid
    else hi = mid - 1
  }
  return lo
}

const lineEnd = (text, starts, line) => (line + 1 < starts.length ? starts[line + 1] - 1 : text.length)

// 長いものがありそうか（段落の区切りを読む前に、空行で区切ったまとまりと行の長さだけで見る。段落はこのまとまりより長くならない）。
function mayHaveLong(text, starts, { longLine, longBlock }) {
  let run = 0
  for (let line = 0; line < starts.length; line++) {
    const len = lineEnd(text, starts, line) - starts[line]
    if (len > longLine) return true
    if (isBlankLine(text, starts[line])) run = 0
    else if ((run += len + 1) > longBlock) return true
  }
  return false
}

// 段落などの区切りを読む前に、longLine 文字を超える行を、頭と終わりの KEEP 文字ずつと、区切りに関わる記号だけに縮める
// （260万文字の1行を区切りだけ読むのにも、40ミリ秒から、ときに200ミリ秒ほどかかったため）。行の数は変えない。
// 残す記号：表のマスの区切り（| と \|。マスの数で表かどうかが決まる）、HTML のかたまりや %% のコメントを閉じる印。
// 1つの文字だけが並ぶ行（```… や ===… の行）は、空白を足さずに縮める。縮めた行は長いものなので、中身は軽い読み方で読む。
// ``` か ~~~ で始まる行の真ん中に ` があれば、` も1つ残す（` の入った行は ``` の囲みの始まりにならないので、消すと、そこから先が
// コードの囲みになってしまう）。
const KEEP = 200
const CLOSERS = ['-->', '?>', ']]>', '%%', '>']
const END_TAG = /<\/(?:script|pre|style|textarea)>/i
const FENCE_START = /^[\t >]*(?:(?:[-*+]|\d{1,9}[.)])[\t ]+)?(?:```|~~~)/
// 閉じの印は、頭と終わりの境をまたぐもの（頭の終わりに -- 、真ん中の始まりに > など）も見つけるよう、境の前後 EDGE 文字も含めて探す
// （いちばん長い印の </textarea> は11文字なので、片側に10文字までまたぐ）。
// 終わりの KEEP 文字が空白だけのときは、行の最後の空白でない文字も残す（真ん中の文字が消えて、<span> のようなタグと空白だけの行
// になると、段落の行が HTML のかたまりに変わるため）。
const EDGE = 12
function lastVisible(line) {
  for (let i = line.length - 1; i >= 0; i--) if (line[i] !== ' ' && line[i] !== '\t') return line[i]
  return ''
}

function shrinkLine(line) {
  const mid = line.slice(KEEP, line.length - KEEP)
  const tail = line.slice(-KEEP)
  const visible = tail.trim() === '' ? lastVisible(line) : ''
  if (/^(.)\1*$/s.test(mid)) return line.slice(0, KEEP) + visible + tail
  const edges = line.slice(KEEP - EDGE, line.length - KEEP + EDGE)
  const keep = [(mid.match(/\\\||\|/g) ?? []).join(''), ...CLOSERS.filter((mark) => edges.includes(mark)), END_TAG.exec(edges)?.[0] ?? '']
  if (mid.includes('`') && FENCE_START.test(line)) keep.push('`')
  keep.push(visible)
  return line.slice(0, KEEP) + ' ' + keep.filter(Boolean).join(' ') + ' ' + tail
}

// 返す lines は、縮めた行の番号（空白だけの行は入れない）。
function shrinkLines(text, starts, longLine) {
  let out = ''
  let at = 0
  const lines = []
  for (let line = 0; line < starts.length; line++) {
    const end = lineEnd(text, starts, line)
    if (end - starts[line] <= Math.max(longLine, KEEP * 2)) continue
    out += text.slice(at, starts[line]) + shrinkLine(text.slice(starts[line], end))
    at = end
    if (!isBlankLine(text, starts[line])) lines.push(line)
  }
  return { shown: at ? out + text.slice(at) : text, lines }
}

// 縮めた行が、どれも長いものか、行の中を読まないかたまりの中にあるか（covered は [始めの行, 終わりの行] の一覧）。
// どちらでもない行があれば、縮めた文字では正しく読めないので、もとの文字のまま読む（LEAVES に入れ忘れた名前があったときの守り）。
function allCovered(lines, covered) {
  return lines.every((line) => covered.some(([first, last]) => first <= line && line <= last))
}

// 段落・見出し・表の行の、行ごとの中身の範囲 [from, to)。先頭の行は first から、2行目からは行の頭の字下げと引用の > のあとから。
// 下線の見出し（SetextHeading）の下線の行は入れない。
const HEADING_MARK = /#{1,6}[\t ]*/y
const TASK_MARK = /\[[ xX]\][\t ]*/y
const LINE_PREFIX = /[\t >]*/y
// 位置 at から re（y の付いた正規表現）が合う長さ。
function matchLength(re, text, at) {
  re.lastIndex = at
  const hit = re.exec(text)
  return hit ? hit[0].length : 0
}

function leafLines(text, starts, block, first) {
  const out = []
  for (let line = block.firstLine; line <= block.lastLine; line++) {
    const end = lineEnd(text, starts, line)
    const start = line === block.firstLine ? first : Math.min(end, starts[line] + matchLength(LINE_PREFIX, text, starts[line]))
    out.push([Math.min(start, end), end])
  }
  if (/^SetextHeading/.test(block.name) && out.length > 1) out.pop()
  return out
}

const isTable = (block) => block.name === 'TableHeader' || block.name === 'TableRow'

// 長いものの中身を、各行1文字の x に縮める（表の行は | を残し、マスごとに x にする）。区切りの記号と改行は残し、行も空にしないので、
// 段落や見出しの区切りは変わらない。長さのまま x にすると、x だけの長い行でも Markdown の読み取りに時間がかかる（260万文字で0.2秒ほど）。
// タグの名前は縮めた文字から取り出す（縮めていない所の文字は、もとと同じ）。
function maskBlocks(text, starts, blocks) {
  let out = ''
  let at = 0
  for (const block of blocks) {
    for (const [from, to] of leafLines(text, starts, block, block.from)) {
      const part = text.slice(from, to)
      out += text.slice(at, from) + (isTable(block) ? part.replace(/[^|]+/g, 'x') : part ? 'x' : '')
      at = to
    }
  }
  return out + text.slice(at)
}

// 表の行を、逃がしていない | でマスに分ける。
function cellsOf(row) {
  const cells = []
  let start = 0
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\') i++
    else if (row[i] === '|') {
      cells.push(row.slice(start, i))
      start = i + 1
    }
  }
  cells.push(row.slice(start))
  return cells
}

// 長い段落・見出し・表の行の軽い読み方。もとの文字の、行の頭の > と字下げを外した中身をつなぎ（表の行はマスごとに）、
// 数えないところを外して #tag を探す。
function lightBlock(text, starts, block, found) {
  const first = starts[block.firstLine] + block.offset
  const content = leafLines(text, starts, block, first).map(([from, to]) => text.slice(from, to)).join('\n')
  for (const part of isTable(block) ? cellsOf(content) : [content]) scanTags(maskInline(part), found)
}

// 読み取りを1段ずつ進める（1段は段落などのまとまり1つ）。
function* parseSteps(p, text) {
  const parse = p.startParse(text)
  for (;;) {
    const tree = parse.advance()
    if (tree) return tree
    yield
  }
}

// 本文のタグを集める手順。区切りごとに yield する（tagsInAsync がそこで順番を譲る）。
function* bodySteps(text, found, limits) {
  const starts = lineStarts(text)
  let blocks = []
  // 区切りを読んだ文字（長い行を縮めたもの。行の数はもとと同じ）と、その行の頭の位置。
  let shown = text
  let shownStarts = starts
  if (mayHaveLong(text, starts, limits)) {
    const shrunk = shrinkLines(text, starts, limits.longLine)
    shown = shrunk.shown
    if (shown !== text) shownStarts = lineStarts(shown)
    const tree = yield* parseSteps(blockParser, shown)
    const cursor = tree.cursor()
    const covered = []
    do {
      if (limits.withoutNames?.includes(cursor.name)) continue
      const plain = NO_INLINE.test(cursor.name)
      if (!plain && !LEAVES.test(cursor.name)) continue
      const firstLine = lineOf(shownStarts, cursor.from)
      const lastLine = lineOf(shownStarts, Math.max(cursor.from, cursor.to - 1))
      if (plain) {
        covered.push([firstLine, lastLine])
        continue
      }
      // 長さは、もとの文字の行で測る。
      let length = 0
      let longest = 0
      for (let line = firstLine; line <= lastLine; line++) {
        const len = lineEnd(text, starts, line) - starts[line]
        length += len + 1
        longest = Math.max(longest, len)
      }
      if (length <= limits.longBlock && longest <= limits.longLine) continue
      // 先頭の行の中身の始まり（行の頭から何文字目か）。見出しは # の並びのあと。頭の KEEP 文字は縮めても同じなので、縮めた文字で測る。
      // チェックボックスの行は、[ ] の印とそのあとの空白のあと。
      let from = cursor.from
      if (/^ATXHeading/.test(cursor.name)) from += matchLength(HEADING_MARK, shown, from)
      else if (cursor.name === 'Task') from += matchLength(TASK_MARK, shown, from)
      blocks.push({ name: cursor.name, from, firstLine, lastLine, offset: from - shownStarts[firstLine] })
      covered.push([firstLine, lastLine])
    } while (cursor.next())
    if (!allCovered(shrunk.lines, covered)) {
      limits.onUncovered?.()
      blocks = []
    }
    yield
  }
  const masked = blocks.length ? maskBlocks(shown, shownStarts, blocks) : text
  const tree = yield* parseSteps(parser, masked)
  const cursor = tree.cursor()
  let visited = 0
  walk: for (;;) {
    if (++visited % 5000 === 0) yield
    let enter = !SKIP.has(cursor.name)
    if (cursor.name === 'Tag') {
      found.add(masked.slice(cursor.from + 1, cursor.to).normalize('NFC'))
      enter = false
    }
    if (enter && cursor.firstChild()) continue
    // 次の兄弟へ。なければ親へ戻って、その次の兄弟へ。根まで戻ったら終わり。
    while (!cursor.nextSibling()) if (!cursor.parent()) break walk
  }
  for (const block of blocks) {
    lightBlock(text, starts, block, found)
    yield
  }
}

// 先頭のプロパティの tags を集め、本文の手順を返す。本文に # がなければ、本文の手順は null。
// onUncovered と withoutNames は試験用。onUncovered は、縮めた行が、どの長いものにも行の中を読まないかたまりにも入らず、もとの文字の
// まま読んだときに呼ぶ。withoutNames は、その名前を LEAVES と NO_INLINE から外したことにする（入れ忘れたときの守りを試すため）。
function startTags(text, { longLine = LONG_LINE, longBlock = LONG_BLOCK, onUncovered = null, withoutNames = null } = {}) {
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
  return { found, steps: normal.includes('#') ? bodySteps(normal, found, { longLine, longBlock, onUncovered, withoutNames }) : null }
}

// 1つのノートの文字から、書いてあるタグの名前（頭の # なし、NFC）を返す。同じ書き方は1回だけ。
// 大文字小文字だけ違う書き方（Work と work）は別々に返す（どちらが多く使われたかを索引で数えるため）。
// longLine・longBlock は、軽い読み方にする長さ（試験で小さくして、両方の読み方を比べるため）。
export function tagsIn(text, limits) {
  const { found, steps } = startTags(text, limits)
  if (steps) while (!steps.next().done);
  return [...found]
}

// tagsIn と同じものを、少しずつ読んで返す。sliceMs を超えて続けて読んだら、pause を待って順番を譲る。
// sliceMs が有限でなければ、譲らずに読む。
export async function tagsInAsync(text, { pause = () => new Promise((resolve) => setTimeout(resolve, 0)), sliceMs = null, ...limits } = {}) {
  const { found, steps } = startTags(text, limits)
  if (!steps) return [...found]
  const timed = Number.isFinite(sliceMs) && sliceMs > 0
  let from = timed ? performance.now() : 0
  while (!steps.next().done) {
    if (timed && performance.now() - from >= sliceMs) {
      await pause()
      from = performance.now()
    }
  }
  return [...found]
}
