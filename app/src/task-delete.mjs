// 「タスクを削除」（段階1-E1）のうち、DOM に頼らない部分。
// 子孫の集め方、リンクを外す位置、goal・parent のノートの中のリンクの数え方、知らせの文を決める。
import { parser as markdownParser } from '@lezer/markdown'

import { t, tn } from './i18n/index.mjs'
import { isExternal, parseWikiLink, resolveHref, resolveWikiTarget } from './links.mjs'
import { noteSyntaxExtensions, ObsidianComment } from './markdown-syntax.mjs'
import { plainTitle } from './task-buckets.mjs'
import { buildTaskTable, taskInTable, taskOfList } from './task-check.mjs'
import { TASK_FOLDER } from './tasks.mjs'

// パスを比べるときのキー。濁点の持ち方（NFC と NFD）と大文字小文字、.md の有無をそろえる。
export const pathKey = (path) => String(path ?? '').normalize('NFC').toLowerCase().replace(/\.md$/i, '')

// Vault の直下の Tasks（大文字小文字は問わない）の下か。
export function isUnderTaskFolder(path, folder = TASK_FOLDER) {
  return typeof path === 'string' && path.normalize('NFC').toLowerCase().startsWith(folder.toLowerCase() + '/')
}

// 濁点の持ち方（NFC）と .md の有無だけそろえたキー。大文字小文字はそのまま（task-check.mjs の exactKey と同じ）。
const exactKey = (path) => String(path ?? '').normalize('NFC').replace(/\.md$/i, '')

// サーバーの一覧（GET /api/tasks の tasks）から、そのパスのタスクを探す。なければ null（type: task でない、など）。
// 引き方は照合の表と同じ（task-check.mjs の taskOfList）。パスそのものを先に見て、大文字小文字だけ違うときは、
// 相手が一覧で1つに決まるときだけそのタスクとする（a.md と A.md が両方あれば、取り違えて消さないように）。
export function findTask(tasks, path) {
  return taskOfList(Array.isArray(tasks) ? tasks : [], path)
}

// root の子・孫…を、parentPath（サーバーが parent を解決したもの）でたどって集める。root 自身は入れない。
// parent が輪になっていても、たどったノートを覚えて止める。近い順（子 → 孫）に返す。
// 親は一覧の表で引く（findTask と同じ。大文字小文字だけ違う親は、一覧で1つに決まるときだけその親とし、決まらなければ子としない）。
export function collectDescendants(tasks, rootPath) {
  const list = Array.isArray(tasks) ? tasks : []
  const table = buildTaskTable(list)
  const children = new Map()
  for (const task of list) {
    if (!task?.path || !task.parentPath) continue
    const parent = taskInTable(table, task.parentPath)
    if (!parent) continue
    const key = exactKey(parent.path)
    if (!children.has(key)) children.set(key, [])
    children.get(key).push(task)
  }
  const root = taskInTable(table, rootPath)?.path ?? rootPath
  const seen = new Set([exactKey(root)])
  const out = []
  const queue = [root]
  for (let head = 0; head < queue.length; head++) {
    for (const child of children.get(exactKey(queue[head])) ?? []) {
      const key = exactKey(child.path)
      if (seen.has(key)) continue
      seen.add(key)
      out.push(child)
      queue.push(child.path)
    }
  }
  return out
}

// 行頭の、引用の > ・字下げ・箇条書きの記号・チェックボックス（task-line.mjs と同じ分け方）。
const PREFIX = /^((?:[\t ]*>[\t ]?)*)([\t ]*)((?:[-*+]|\d{1,9}[.)])[\t ]+(?:\[[ xX\/-]\][\t ]+)?)?/
const SPACE = /[\t ]/

// 行の中のリンク（from〜to。文書の位置）を外すときに消す範囲。
// - リンクの前に空白があり、リンクのあとが行末か空白なら、前の空白も一緒に外す（「文 [[…]]」→「文」、「文 [[…]] 続き」→「文 続き」）。
// - リンクが行の最初の中身（箇条書きの記号やチェックボックスのすぐ後ろ）なら、記号の後ろの空白は残し、リンクのあとの空白を外す。
// - それ以外（前の文字にくっついている）は、リンクだけを外す。
export function unlinkRange(lineText, lineFrom, from, to) {
  const text = String(lineText ?? '')
  const a = from - lineFrom
  const b = to - lineFrom
  if (!(a >= 0 && b <= text.length && a < b)) return null
  const head = PREFIX.exec(text)[0].length
  const atEnd = b === text.length || SPACE.test(text[b])
  let start = a
  while (start > head && SPACE.test(text[start - 1])) start--
  if (start < a && atEnd) return { from: lineFrom + start, to }
  if (a <= head) {
    let end = b
    while (end < text.length && SPACE.test(text[end])) end++
    return { from, to: lineFrom + end }
  }
  return { from, to }
}

const WIKI = /!?\[\[([^\[\]\n]+)\]\]/g
const MD_LINK = /!?\[[^\]\n]*\]\(([^()\s]+)(?:\s+"[^"]*")?\)/g

// リンクを探す行。中のリンクがプレビューでリンクにならない部分（HTML のコメント・コードの囲み・字下げのコード・行内コード・
// 先頭のプロパティ・HTML のかたまりと処理命令 <?…?>）を空白に置き換えた scan を付ける（長さは変えないので、見つけた位置はそのまま文書の位置に使える）。
// どこがその部分かは、プレビューと同じ Markdown の読み取り（@lezer/markdown と markdown-syntax.mjs の広げ方）で決める。
// リンクが外れたかの判定（task-unlinked.mjs）と、外すリンクを探すとき（taskLinksIn）で同じものを使う。
// 返り値：[{ from, text, scan }]（1行ずつ。from は文書の中の行の頭の位置）。
const linkParser = markdownParser.configure(noteSyntaxExtensions)
// Obsidian のコメント（%%…%%）の中のリンクは数える（コメントにしただけのリンクも、外れていないものとして扱う）。
// ただし、%% がなければコード・HTML のコメントなどになる部分の中のリンクは、前と同じく数えない（プレビューでもリンクにならない）。
// そのため、コメントの部分だけを、%% のコメントを読まない読み取りで読み直す（文書の全体を読み直すと、閉じたコメントのあとまで変わるため）。
const plainParser = markdownParser.configure(noteSyntaxExtensions.filter((ext) => ext !== ObsidianComment))
const HIDDEN = new Set(['Comment', 'CommentBlock', 'ProcessingInstruction', 'ProcessingInstructionBlock', 'CodeBlock', 'FencedCode', 'InlineCode', 'CodeText', 'Frontmatter', 'HTMLBlock'])
const OBSIDIAN_COMMENT = new Set(['ObsidianComment', 'ObsidianCommentBlock'])
const hasLinkShape = (text) => text.includes('[[') || text.includes('](')

// tree（base から始まる文書の一部を読んだもの）の中の、リンクを数えない部分 [from, to] を ranges に足す（文書の位置。前から順に）。
function hiddenRanges(source, tree, base, ranges) {
  tree.iterate({
    enter(node) {
      if (HIDDEN.has(node.name)) {
        ranges.push([base + node.from, base + node.to])
        return false
      }
      if (base === 0 && OBSIDIAN_COMMENT.has(node.name)) {
        const part = source.slice(node.from, node.to)
        if (hasLinkShape(part)) hiddenRanges(source, plainParser.parse(part), node.from, ranges)
        return false
      }
      return undefined
    },
  })
  return ranges
}

export function linkRows(text) {
  const source = String(text ?? '')
  let scan = source
  // リンクの形（[[ か ](）がなければ、何も見つからないので読み取りを省く（多くのノートはこちら）。
  if (hasLinkShape(source)) {
    const parts = []
    let at = 0
    for (const [from, to] of hiddenRanges(source, linkParser.parse(source), 0, [])) {
      if (to <= at) continue
      const start = Math.max(at, from)
      parts.push(source.slice(at, start), source.slice(start, to).replace(/[^\n]/g, ' '))
      at = to
    }
    parts.push(source.slice(at))
    scan = parts.join('')
  }
  const rows = []
  for (let from = 0; ; ) {
    const end = source.indexOf('\n', from)
    const to = end < 0 ? source.length : end
    rows.push({ from, text: source.slice(from, to), scan: scan.slice(from, to) })
    if (end < 0) return rows
    from = end + 1
  }
}

// ノートの本文から、taskPath を指すリンクを全部探す（先頭のプロパティとコード・行内コード・HTML のコメントと HTML のかたまりの中は見ない。画像などの埋め込み ![[…]] も数えない）。
// tasks：タスクの一覧（GET /api/tasks の tasks）。行き先とタスクは、パスそのものが同じなら同じ。
// 大文字小文字だけ違うときは、一覧でも Vault のノートの集まり（known）でも相手が1つに決まるときだけ同じとする。
// 決まらない（a.md と A.md が両方ある・一覧がない）ときは、書いてある綴りまで大文字小文字が合うリンクだけを数える
// （[[Tasks/a]] は known の並びによって Tasks/A.md に解決されることがあるため、解決した先だけでは決めない）。
// 返り値：[{ from, to, text, lineFrom, lineText }]（from・to は text の中の位置）。
export function taskLinksIn(text, notePath, taskPath, known, tasks = null) {
  const same = taskPathMatcher(taskPath, known, tasks)
  const found = []
  for (const row of linkRows(text)) {
    for (const match of row.scan.matchAll(WIKI)) {
      if (match[0].startsWith('!')) continue
      const parsed = parseWikiLink(match[1])
      if (!parsed?.file) continue
      const target = resolveWikiTarget(notePath, parsed.file, known)
      if (target && same(target.path, resolveWikiTarget(notePath, parsed.file, null)?.path)) found.push(hit(row, match))
    }
    for (const match of row.scan.matchAll(MD_LINK)) {
      if (match[0].startsWith('!') || isExternal(match[1])) continue
      const target = resolveHref(notePath, match[1])
      if (target && same(target.path, target.path)) found.push(hit(row, match))
    }
  }
  return found.sort((x, y) => x.from - y.from)
}

// 行き先（target：解決したパス、written：書いてある綴りのままのパス）が taskPath のタスクか、を決める関数を作る。
function taskPathMatcher(taskPath, known, tasks) {
  const want = exactKey(taskPath)
  const folded = pathKey(taskPath)
  const table = Array.isArray(tasks) ? buildTaskTable(tasks) : null
  const own = table ? taskInTable(table, taskPath) : null
  let others = 0
  for (const path of known ?? []) if (typeof path === 'string' && pathKey(path) === folded && exactKey(path) !== want) others += 1
  // 大文字小文字を問わずに比べてよいのは、一覧で taskPath が1つに決まり（同じキーのタスクがほかになく）、known にも紛らわしいノートがないときだけ。
  const unique = Boolean(own) && table.folded.get(folded) === own && others === 0
  const spelled = (written) => {
    const key = exactKey(written)
    return key !== '' && (key === want || want.endsWith('/' + key))
  }
  return (target, written) => {
    if (typeof target !== 'string') return false
    if (unique) return pathKey(target) === folded
    // 書いてある綴りが、フォルダーまで含めてタスクのパスそのものなら、そのタスクへのリンク（[[Tasks/a]] が known の並びで Tasks/A.md に解決されても）。
    if (typeof written === 'string' && written.includes('/') && exactKey(written) === want) return true
    return exactKey(target) === want && spelled(written)
  }
}

// text は元の文書の文字（scan では、表示名の中の行内コードが空白になっているため）。
function hit(row, match) {
  const from = row.from + match.index
  const to = from + match[0].length
  return { from, to, text: row.text.slice(match.index, match.index + match[0].length), lineFrom: row.from, lineText: row.text }
}

// goal・parent のノートの中のリンクを外す計画。ちょうど1つなら { count: 1, change }、0 か 2つ以上なら { count, change: null }。
export function planUnlinkInNote(text, notePath, taskPath, known, tasks = null) {
  const links = taskLinksIn(text, notePath, taskPath, known, tasks)
  if (links.length !== 1) return { count: links.length, change: null }
  const [link] = links
  const range = unlinkRange(link.lineText, link.lineFrom, link.from, link.to)
  return { count: 1, change: { ...range, insert: '' } }
}

// 確認のあいだに文書が変わっていても、外すリンクを見つけ直す。同じ場所に同じ文字があればそこ。
// なければ、同じ文字で taskPath を指すリンクがちょうど1つあるときだけそこ。見つからない・2つ以上なら null。
// tasks：タスクの一覧（taskLinksIn と同じ。同じ場所に同じ文字があっても、それがこのタスクへのリンクかを確かめる）。
// clicked：右クリックで解決したリンク先（info.taskPath）。
export function relocateLink(text, { from, to, linkText, taskPath: clicked = null }, { notePath, taskPath, known, tasks = null }) {
  // 同じ場所に同じ文字があっても、そこが taskPath を指すリンクと数えられるときだけ（右クリックで解決した先が、
  // 大文字小文字だけ違う別のタスクだったときに、そのタスクを消さないように）。
  const links = taskLinksIn(text, notePath, taskPath, known, tasks)
  const here = links.find((link) => link.from === from && link.to === to && link.text === linkText)
  if (here) return here
  // 正規表現では数えない形（山かっこの href、かっこ入りの href、題名つき、前に [ がある形など）は、
  // その文字をプレビューと同じ読み取りで読み、行き先と書いた綴りが taskPath のタスクかを、taskLinksIn と同じ決め方で見る（小1）。
  if (text.slice(from, to) === linkText) return sameSpotLink(text, from, to, linkText, clicked, { notePath, taskPath, known, tasks })
  const same = links.filter((link) => link.text === linkText)
  return same.length === 1 ? same[0] : null
}

// 同じ場所の linkText が、taskPath を指すリンクなら、その位置（taskLinksIn の1件と同じ形）。違う・決まらないなら null。
function sameSpotLink(text, from, to, linkText, clicked, { notePath, taskPath, known, tasks }) {
  const dest = linkDestAt(text, from, to, notePath, known)
  if (!dest) return null
  const lineFrom = text.lastIndexOf('\n', from - 1) + 1
  const lineEnd = text.indexOf('\n', from)
  const lineTo = lineEnd < 0 ? text.length : lineEnd
  if (to > lineTo) return null
  const target = typeof clicked === 'string' && clicked ? clicked : dest.target
  if (!taskPathMatcher(taskPath, known, tasks)(target, dest.written)) return null
  return { from, to, text: linkText, lineFrom, lineText: text.slice(lineFrom, lineTo) }
}

// 文書の全体をプレビューと同じ読み取りで読み、ちょうど [from, to] を占めるリンク（Link か WikiLink）を探す。
// 画像（![…](…)・![[…]]）、前の \ でエスケープした [、コード・HTML のコメントなどの中は、リンクの木にならないので見つからない。
// Obsidian のコメント（%%…%%）の中は、linkRows と同じく %% を読まない読み取りで読み直して探す。
// 見つかれば { name, url: [from, to] | null }（文書の位置）、なければ null。
function linkNodeAt(source, from, to) {
  let found = null
  const look = (tree, base) => {
    tree.iterate({
      enter(node) {
        if (found) return false
        const a = base + node.from
        const b = base + node.to
        if (b < from || a > to) return false
        if (HIDDEN.has(node.name)) return false
        if (base === 0 && OBSIDIAN_COMMENT.has(node.name)) {
          const part = source.slice(node.from, node.to)
          if (hasLinkShape(part)) look(plainParser.parse(part), node.from)
          return false
        }
        if ((node.name === 'Link' || node.name === 'WikiLink') && a === from && b === to) {
          const url = node.node.getChild('URL')
          found = { name: node.name, url: url ? [base + url.from, base + url.to] : null }
          return false
        }
        return undefined
      },
    })
  }
  look(linkParser.parse(source), 0)
  return found
}

// 文書の [from, to] にあるリンクの行き先 { target（known で解決したもの）, written（書いた綴りのまま） } を返す。リンクでない・読めなければ null。
function linkDestAt(text, from, to, notePath, known) {
  const node = linkNodeAt(text, from, to)
  if (!node) return null
  if (node.name === 'WikiLink') {
    const parsed = parseWikiLink(text.slice(from + 2, to - 2))
    if (!parsed?.file) return null
    const target = resolveWikiTarget(notePath, parsed.file, known)?.path
    const written = resolveWikiTarget(notePath, parsed.file, null)?.path
    return target ? { target, written } : null
  }
  if (!node.url) return null
  const href = text.slice(node.url[0], node.url[1])
  if (isExternal(href)) return null
  const resolved = resolveHref(notePath, href)
  return resolved?.path ? { target: resolved.path, written: resolved.path } : null
}

// 開いているノート（open）と、ほかのノート（other。リンク元など、タスクでないことが多い）が同じノートか。
// パスそのものが同じなら同じ。大文字小文字だけ違うときは、Vault のノートの集まり（known）に両方の綴りが別々にあるときだけ別とする。
// 決まらないときは同じとする（開いているノートを、裏からサーバーで書かないように）。
export function sameOpenNote(open, other, known) {
  if (typeof open !== 'string' || typeof other !== 'string' || !open || !other) return false
  if (exactKey(open) === exactKey(other)) return true
  if (pathKey(open) !== pathKey(other)) return false
  const keys = new Set([...(known ?? [])].filter((path) => typeof path === 'string').map(exactKey))
  return !(keys.has(exactKey(open)) && keys.has(exactKey(other)))
}

// タスクのノートの goal・parent から、リンクを外しに行くノートを決める。parent があれば親のノート、なければ goal のノート。
// 返り値：{ kind: 'parent' | 'goal', path, exists } か null。
export function sourceNoteOf({ path, goal, parent }, known) {
  for (const [kind, value] of [['parent', parent], ['goal', goal]]) {
    const target = propTarget(path, value, known, kind)
    if (target) return { kind, path: target.path, exists: target.exists !== false }
  }
  return null
}

// プロパティ（goal・parent）の値（"[[…]]" か、"Tasks/a.md" のような素のパス）が指すノート。書いていない・読めないときは null。
// path はタスクのノート、kind は 'goal' か 'parent'。
// goal の素の値で、/ を含まず .md で終わるもの（根のノートから作ったときの "メモ.md"）は、まず Vault の根のノートとして探し、
// あればそれにする。なければ今までの解き方（同じフォルダーを先に見る）に戻る。
// parent は今までの解き方のまま（サーバーの一覧の parentPath と同じく、名前だけなら Tasks/ の親を先に選ぶ）。
// ノートを動かしたときに goal・parent を書き直す所（relink.mjs）も、これで解く。
export function propTarget(path, value, known, kind = 'goal') {
  const text = String(value ?? '').trim()
  const wiki = /^\[\[([^\[\]]+)\]\]$/.exec(text)
  const inner = wiki?.[1] ?? text
  if (!inner) return null
  const parsed = parseWikiLink(inner)
  if (!parsed?.file) return null
  if (kind === 'goal' && !wiki && known && !text.includes('/') && /\.md$/i.test(text)) {
    const root = resolveWikiTarget('', parsed.file, known)
    if (root?.exists && !root.path.includes('/')) return root
  }
  return resolveWikiTarget(path, parsed.file, known)
}

// プロパティ欄で goal・parent を押せるリンクにするときの行き先（N1）。解き方は propTarget そのもので、
// 削除でリンクを外すノート、「リンクが外れたタスク」、名前を変えたときの書き直しと同じノートを指す。
// 引数は1つのオブジェクトで受ける。notePath（タスクのノートのパス）と value はどちらも文字なので、並べて渡すと順をまちがえても気づけないため。
// key は 'goal' か 'parent'。ほかの項目と、key を渡し忘れたときは null（黙って goal として解かない）。
// known はノートの一覧（null なら、resolveWikiTarget と同じく「ある」とみなす）。
// 返り値：{ path, exists, label } か null。null は、空・文字でない（リストなど）・[ か ] が [[ ]] の外にある（[[ が片方だけなど）値。
// label は、ノートの名前（パスの最後の部分から .md を外したもの）。[[名前|別名]] なら別名。0.1.4 までの別名のない [[フォルダー/名前]] も名前だけにする。
// ただし、ないノートを指す [[ ]] でない値は、値をそのまま label にする。ノートの名前でない文（「A/B テスト」「週次レビュー #重要」）を / や # で切らずに出すため。
export function propLinkTarget({ notePath, key, value, known = null } = {}) {
  if (key !== 'goal' && key !== 'parent') return null
  if (typeof notePath !== 'string' || typeof value !== 'string') return null
  const text = value.trim()
  const wiki = /^\[\[([^\[\]]+)\]\]$/.exec(text)
  if (!wiki && /[\[\]]/.test(text)) return null
  const target = propTarget(notePath, text, known, key)
  if (!target) return null
  const parsed = parseWikiLink(wiki?.[1] ?? text)
  const name = parsed.file.split('/').at(-1).replace(/\.md$/i, '')
  const exists = target.exists !== false
  const label = wiki ? parsed.alias || name : exists ? name : text
  return { path: target.path, exists, label: label || parsed.file }
}

// 確認の文で数えた子（confirmed）のうち、読み直した一覧でもまだ子孫のもの（now の中のもの）だけを返す。
// 確認の間に増えたサブタスクは移さない（件数を超えて移さないように）。ほかの親へ移した・消えたものも移さない。
// 比べるのはパスそのもの。大文字小文字だけ違う（名前を変えた）ものは、確認した子と今の子の両方で、そのキーが1件ずつのときだけ同じとする。
export function confirmedChildren(confirmed, now) {
  const exact = new Set((confirmed ?? []).map((task) => exactKey(task?.path)))
  const count = (list) => {
    const map = new Map()
    for (const task of list ?? []) if (task?.path) map.set(pathKey(task.path), (map.get(pathKey(task.path)) ?? 0) + 1)
    return map
  }
  const before = count(confirmed)
  const after = count(now)
  return (now ?? []).filter((task) => task?.path && (exact.has(exactKey(task.path)) || (before.get(pathKey(task.path)) === 1 && after.get(pathKey(task.path)) === 1)))
}

// 一覧の「ゴミ箱へ」を、開いているノートの保存が止まっているために止めるか。
// stuck：保存しきれなかった開いているノート [{ pane: 'left' | 'right', path }]。
// 止めるのは、判定に関わるノート（paths：移すタスクとサブタスク、と task の goal・parent のノート）のときだけ。
// split：右の枠が開いているか（開いていなければ、どちらの枠かは書かない）。
// 返り値：止めるときは知らせの文、止めないときは ''。
export function unsavedBlockText(stuck, { paths = [], task = null, known, split = false }) {
  const related = new Set(paths.map(pathKey))
  for (const [kind, value] of [['parent', task?.parent], ['goal', task?.goal]]) {
    const target = task?.path ? propTarget(task.path, value, known, kind) : null
    if (target?.path) related.add(pathKey(target.path))
  }
  const hits = (stuck ?? []).filter((note) => note?.path && related.has(pathKey(note.path)))
  if (!hits.length) return ''
  const nameOf = (path) => path.split('/').at(-1).replace(/\.md$/i, '')
  const where = hits.map((note) => t(`task-delete.unsaved.${split ? (note.pane === 'right' ? 'right' : 'left') : 'open'}`, { name: nameOf(note.path) })).join(t('task-delete.unsaved.and'))
  return t('task-delete.unsaved', { where })
}

// ---- 知らせの文 ----

const nameOf = (path) => String(path ?? '').split('/').at(-1).replace(/\.md$/i, '')
// 題名はサイドバーのタスクの欄と同じ見せ方にする（0.1.7、BL-040。Markdown のリンクは文字だけ）。
export const taskTitleOf = (task) => plainTitle(task?.title) || nameOf(task?.path)

// リンク元のノート（parent か goal）について、外すか・外さない理由の1文。
function sourceSentence(unlink, sourceName, linkCount) {
  if (unlink === 'source') return t('task-delete.source.unlink', { name: sourceName })
  if (unlink === 'none-source') return t('task-delete.source.none')
  if (unlink === 'none-missing') return t('task-delete.source.missing')
  if (unlink === 'none-editable') return t('task-delete.source.readonly', { name: sourceName })
  if (unlink === 'none-count') return linkCount === 0
    ? t('task-delete.source.noLink', { name: sourceName })
    : t('task-delete.source.manyLinks', { name: sourceName, count: linkCount })
  return ''
}

// 確認の文。unlink：'line'（右クリックした行のリンク）か、リンク元のノートの扱い（sourceSentence の種類）。
// also：unlink が 'line' で、開いているノートがリンク元（parent か goal）でないときの、リンク元の扱い { unlink, sourceName, linkCount }。
export function deleteQuestion({ title, childCount = 0, unlink = 'line', sourceName = '', linkCount = 1, also = null }) {
  const lines = [t('task-delete.question', { title })]
  if (unlink === 'line') {
    lines.push(t('task-delete.question.line'))
    if (also) {
      // 開いていないリンク元のノートは、「リンク元の」を付けて言う。
      const extra = also.unlink === 'source' ? t('task-delete.source.unlinkAlso', { name: also.sourceName ?? '' }) : sourceSentence(also.unlink, also.sourceName ?? '', also.linkCount ?? 1)
      if (extra) lines.push(extra)
    }
  } else {
    const sentence = sourceSentence(unlink, sourceName, linkCount)
    if (sentence) lines.push(sentence)
  }
  if (childCount > 0) lines.push('', tn('task-delete.question.children', childCount))
  return lines.join('\n')
}

// 選択肢。サブタスクがなければ「ゴミ箱へ移す」だけ。
export function deleteChoices(childCount) {
  if (childCount > 0) {
    return [
      // 件数は確認の文に書いてあるので、ボタンは短くする（幅420でも1行に収まるように）。
      { label: t('task-delete.choice.all'), value: 'all', primary: true },
      { label: t('task-delete.choice.keep'), value: 'root' },
    ]
  }
  return [{ label: t('task-delete.choice.trash'), value: 'root', primary: true }]
}

// 移したあとの知らせ。undo：外したリンクがエディターの履歴にあり、「元に戻す」で戻せるか。
// unlinked：リンクを外したか（開いていないノートのリンクを外したときは、履歴には積まれない）。
// sourceName：開いていないリンク元のノートの中のリンクも外したとき、そのノートの名前（「元に戻す」では戻らない）。
// keyLabel：キーの案内を Windows では Ctrl にする関数（keys.mjs の keyLabel）。
export function deletedText({ title, movedChildren = 0, undo = true, unlinked = true, sourceName = '', keyLabel = (text) => text }) {
  const head = movedChildren > 0 ? tn('task-delete.deleted.withChildren', movedChildren, { title }) : t('task-delete.deleted', { title })
  const source = sourceName ? t('task-delete.deleted.source', { name: sourceName }) : ''
  // 文をつなぐときは、表の task-delete.sentences（英語は空白を入れる）で。
  const parts = undo ? [head, keyLabel(t('task-delete.deleted.undo')), source] : [head, unlinked ? t('task-delete.deleted.unlinked') : '', source, t('task-delete.deleted.inTrash')]
  return parts.filter(Boolean).reduce((all, next) => t('task-delete.sentences', { first: all, next }))
}

// ゴミ箱へ移せなかったものがあるときの知らせ。rootMoved：消すタスク自身は移せたか。
// unlinked・undo：行のリンクを外したか、それを「元に戻す」で戻せるか（タスク自身を移せなかったときは、戻し方を添える）。
// sourceName：リンク元のノートの中のリンクも外したとき、その名前（「元に戻す」では戻らないので、タスク自身を移せなかったときは書き添える）。
export function trashFailedNotice({ failed, rootMoved, unlinked = false, undo = false, sourceName = '', keyLabel = (text) => text }) {
  const body = failedList(failed, !rootMoved && unlinked ? 'task-delete.failed.afterUnlink' : 'task-delete.failed')
  const tail = !rootMoved && unlinked && undo ? keyLabel('\n' + t('task-delete.failed.undo')) : ''
  return body + tail + (rootMoved ? '' : sourceLinkNote(sourceName))
}

// リンク元のノートの中のリンクも外したことを知らせる1文（行の頭に改行をつける）。なければ空。
export function sourceLinkNote(sourceName) {
  return sourceName ? '\n' + t('task-delete.sourceNote', { name: sourceName }) : ''
}

// サイドバーの「リンクが外れたタスク」の「ゴミ箱へ」で、読み直した一覧（list。読めなければ null）から、まだ移してよいかを決める。
// 返り値：{ ok: true, task } か { ok: false, message }（一覧を読めない・タスクがない・もう外れていない）。
export function unlinkedTrashCheck(list, path) {
  if (!list) return { ok: false, message: t('task-delete.unlinked.noList') }
  const task = findTask(list, path)
  if (!task || task.unlinked !== true) return { ok: false, message: t('task-delete.unlinked.notUnlinked') }
  return { ok: true, task }
}

// 子を続けて移す途中で失敗したときの知らせ。
export function trashFailedText(failed) {
  return failedList(failed, 'task-delete.failed')
}

// 1行目の文（head は表のキー。件数で文が変わる）と、移せなかったノートを8件まで。
function failedList(failed, head) {
  const list = failed.slice(0, 8).map((path) => t('task-delete.failed.item', { path })).join('\n')
  const more = failed.length > 8 ? '\n' + tn('task-delete.failed.more', failed.length - 8) : ''
  return tn(head, failed.length) + '\n' + list + more
}
