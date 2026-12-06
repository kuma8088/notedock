// ノートやフォルダーを動かしたときに、ほかのノートのリンクをどう書き換えるかを計算する。
// ファイルには触らない。サーバーが結果を見て書き込む。

import { t, tn } from './i18n/index.mjs'
import { isExternal, relativeHref, resolveHref, resolveWikiTarget, splitHref } from './links.mjs'
import { pathKey, propTarget } from './task-delete.mjs'
import { frontmatterBlock, isTaskItems } from './tasks.mjs'
import { parseFrontmatter, setProperty } from './yaml-lite.mjs'

const MD_LINK = /(!?\[(?:[^\]\\]|\\.)*\]\()(<[^>]*>|[^)\s]+)((?:\s+(?:"[^"]*"|'[^']*'))?\))/g
// 参照の書き方の定義の行（[名前]: 行き先.md）。
const REF_DEF = /^(\s{0,3}\[[^\]]+\]:\s*)(<[^>]*>|\S+)(.*)$/
const FILE_LIKE = /\.[A-Za-z0-9]{1,5}(?:#.*)?$/
const WIKI_LINK = /(!?\[\[)([^\]\n]+?)(\]\])/g
const FENCE = /^(\s*)(`{3,}|~{3,})/

// 動かす元と先。ノート1件なら { from: 'a/b.md', to: 'c/b.md' }、フォルダーなら { from: 'a', to: 'c/a' }。
// 濁点の持ち方の違い（Macのファイル名は分解した形のことがある）はそろえて比べる。
// まとめて動かすとき（日付のノートの移行など）は、compileMoves で作った対応表を move に渡す。
export function movedPath(path, move) {
  if (move.exact) {
    const here = path.normalize('NFC')
    const hit = move.exact.get(here)
    if (hit) return hit
    for (const folder of move.folders) {
      if (here.startsWith(`${folder.from}/`)) return `${folder.to}${here.slice(folder.from.length)}`
    }
    return null
  }
  const here = path.normalize('NFC')
  const from = move.from.normalize('NFC')
  if (here === from) return move.to.normalize('NFC')
  if (here.startsWith(`${from}/`)) return `${move.to.normalize('NFC')}${here.slice(from.length)}`
  return null
}

// moves: [{ from, to, folder? }]。ノートは名前ごと、フォルダーは中身ごと動かす。
export function compileMoves(moves) {
  const exact = new Map()
  const folders = []
  for (const move of moves) {
    const from = move.from.normalize('NFC')
    const to = move.to.normalize('NFC')
    if (move.folder) folders.push({ from, to })
    else exact.set(from, to)
  }
  // 深いフォルダーを先に見る。
  folders.sort((a, b) => b.from.length - a.from.length)
  return { exact, folders }
}

function sameHref(a, b) {
  const decode = (text) => {
    try {
      return decodeURI(text.replace(/^<|>$/g, '')).normalize('NFC')
    } catch {
      return text
    }
  }
  return decode(a) === decode(b)
}

function noExt(path) {
  return path.replace(/\.md$/i, '')
}

// 1行の中で、`コード` の部分を除いた範囲だけ置き換える。
function outsideCode(line, replace) {
  let out = ''
  let rest = line
  while (rest) {
    const start = rest.indexOf('`')
    if (start < 0) return out + replace(rest)
    const ticks = rest.slice(start).match(/^`+/)[0]
    const end = rest.indexOf(ticks, start + ticks.length)
    if (end < 0) return out + replace(rest)
    out += replace(rest.slice(0, start)) + rest.slice(start, end + ticks.length)
    rest = rest.slice(end + ticks.length)
  }
  return out
}

// note: 書き換えるノートの、動かす前の場所。after: 動かした後の場所。
// knownBefore / knownAfter: 動かす前と後の、Vaultの中のノートの一覧（[[名前]] を名前で探すため）。
// exists: 渡したときは、行き先が実在しない普通のリンク（もともと切れているもの、http の付かないURLなど）を書き換えない。
// 返り値の kept は、動くノート（か、動いたせいで別の同じ名前のノートを指すようになるノート）への [[ ]] のリンクのうち、
// 書き換えずに残したせいで、動かしたあとに同じノートを指さなくなるものの数。書き換えると別のノートを指すので残すものと、
// 書き換える先の値が今の値と同じ（一番上のノートを名前だけで指す [[n]] が、動いたせいで別の n を指すようになるなど）で
// 書き換えられないものの両方を数える。先頭のプロパティの [[ ]] の値（parent: "[[親]]" など）もここで数える。keptProps は、type: task のノートの goal・parent のうち、
// 書き直さずに残したせいで、動かしたあとに同じノートを指さなくなる値の数（relinkTaskProps）。どちらも知らせに使うだけで、
// 書き換えの決まりは変えない。
export function relinkText(text, { note, after, move, knownBefore, knownAfter, exists }) {
  let count = 0
  let kept = 0
  const fixMarkdown = (whole, open, href, close) => {
    const bare = href.replace(/^<|>$/g, '')
    if (!bare || bare.startsWith('#') || isExternal(bare)) return whole
    const target = resolveHref(note, bare)
    if (!target || !target.path) return whole
    const moved = movedPath(target.path, move)
    if (!moved && exists && !exists(target.path)) return whole
    const fromRoot = bare.startsWith('/')
    // 一番上から書いたリンクは、行き先が動いたときだけ直す。
    if (!moved && (fromRoot || after === note)) return whole
    const dest = moved ?? target.path
    const { anchor } = splitHref(bare)
    let next = fromRoot ? `/${relativeHref('_.md', dest)}` : relativeHref(after, dest)
    if (anchor) next += `#${anchor}`
    if (href.startsWith('<')) next = `<${decodeURI(next)}>`
    if (next === href || sameHref(next, href)) return whole
    count += 1
    return `${open}${next}${close}`
  }
  const fixWiki = (whole, open, inner, close) => {
    const escaped = inner.includes('\\|')
    const clean = inner.replace(/\\\|/g, '|')
    const bar = clean.indexOf('|')
    const dest = bar < 0 ? clean : clean.slice(0, bar)
    const tail = bar < 0 ? '' : clean.slice(bar)
    const hash = dest.indexOf('#')
    const file = (hash < 0 ? dest : dest.slice(0, hash)).trim()
    const anchor = hash < 0 ? '' : dest.slice(hash)
    if (!file || isExternal(file)) return whole
    const found = resolveWikiTarget(note, file, knownBefore)
    if (!found || !found.exists) return whole
    const moved = movedPath(found.path, move)
    const relative = /^\.{1,2}\//.test(file)
    // 名前だけのリンクは、ほかのノートが動いたせいで、別の同じ名前のノートを指すようになることがある。
    const drifted = !moved && !relative && resolveWikiTarget(after, file, knownAfter)?.path !== found.path
    if (!moved && !drifted && !(relative && after !== note)) return whole
    const target = moved ?? found.path
    const keepExt = /\.md$/i.test(file)
    const shape = (path) => (keepExt ? path : noExt(path))
    let nextFile
    if (relative) {
      nextFile = shape(relativeHref(after, target).split('/').map(decodeURIComponent).join('/'))
      if (!nextFile.startsWith('.')) nextFile = `./${nextFile}`
    } else if (!file.includes('/') && !drifted) {
      // 名前だけのリンクは、名前だけで同じノートに届くなら名前だけにする。
      const name = shape(target.slice(target.lastIndexOf('/') + 1))
      const check = resolveWikiTarget(after, name, knownAfter)
      nextFile = check && check.path === target ? name : shape(target)
    } else {
      nextFile = `${file.startsWith('/') ? '/' : ''}${shape(target)}`
    }
    if (nextFile === file) {
      // 書き換える先が今の値と同じでも、動かしたあとの一覧で別のノートを指すか切れるなら、残したリンクとして数える。
      if (knownAfter && resolveWikiTarget(after, file, knownAfter)?.path !== target) kept += 1
      return whole
    }
    // 書き直した値を、動かしたあとの一覧で解き直す。動かした先にならない（同じ名前の別のノートを指す）ときは書き直さない。
    if (knownAfter && resolveWikiTarget(after, nextFile, knownAfter)?.path !== target) {
      kept += 1
      return whole
    }
    count += 1
    let body = `${nextFile}${anchor}${tail}`
    if (escaped) body = body.replace(/\|/g, '\\|')
    return `${open}${body}${close}`
  }
  const props = relinkTaskProps(text, { note, after, move, knownBefore, knownAfter })
  count += props.count
  const keptProps = props.kept
  text = props.text
  let fence = null
  const lines = text.split('\n').map((line) => {
    const mark = line.match(FENCE)
    if (fence) {
      if (mark && mark[2][0] === fence[0] && mark[2].length >= fence.length) fence = null
      return line
    }
    if (mark) {
      fence = mark[2]
      return line
    }
    // 脚注（[^1]: 説明）は除く。行き先がファイルの名前に見えるもの（拡張子がある）だけを書き換える。
    const def = line.match(REF_DEF)
    if (def && !/^\s*\[\^/.test(def[1]) && FILE_LIKE.test(def[2].replace(/^<|>$/g, ''))) {
      return `${def[1]}${fixMarkdown(def[2], '', def[2], '')}${def[3]}`
    }
    return outsideCode(line, (part) => part.replace(WIKI_LINK, fixWiki).replace(MD_LINK, fixMarkdown))
  })
  return { text: lines.join('\n'), count, kept, keptProps }
}

// type: task のノートの先頭のプロパティの goal・parent のうち、素のパス（"Tasks/a.md"。NoteDock が書く形）を、
// 行き先のノートが動いたときに新しいパスへ書き直す。[[…]] の値は、下の行ごとの書き換え（WIKI_LINK）が今までどおり直す。
// 書き直すのは、.md で終わる値を propTarget（goal と parent の違いも含めて、削除やサイドバーと同じ解き方）で解いた行き先の
// パスが、値と同じパス（濁点の持ち方と大文字小文字をそろえて比べる）のときだけ。名前だけの値や相対の値など、手で書いた値は書き換えない。
// 大文字小文字だけ違う値は、そろえたときに同じになるノートが一覧に1つだけのときに限る（a.md と A.md が両方あれば、取り違えないよう触らない）。
// 新しいパスの名前やフォルダー名に [ ] | # があるときも書き直さない（読む側が | と # で切るので、別のノートを指すことがあるため）。
// 書き直した値を動かしたあとの一覧で解き直して、動かした先にならないときも書き直さない（親のノートを Vault の一番上へ動かし、
// 子と同じフォルダーに同じ名前の別のノートがあるときなど。名前だけの値は、同じフォルダーを先に探すため）。
// ほかの項目に入れ子や複数行の値があっても、goal・parent が1行で書いてあれば、その行だけを書き直す。
// goal・parent の値が次の行へ続いている（字下げした行がある）ときと、同じ名前の項目が2つあるときは触らない。
// BOM は外して見分けて、書き戻すときに付け直す。行末の \r（改行が混ざったノート）も、外して見分けて付け直す。
// BOM つきや改行が混ざったノートは編集できないので、サーバー（fileops.mjs の planMove）が知らせる。ほかに書き換えるリンクがあるノートは
// blocked、goal・parent や残すリンクだけのノートは keptLocked（ほかのアプリで直すように書く）として返す。
const UNLINKABLE = /[\[\]|#]/
const BOM = String.fromCharCode(0xfeff)
const CONTINUED = /^\s+\S/
function relinkTaskProps(text, { note, after, move, knownBefore, knownAfter }) {
  const bom = text.startsWith(BOM) ? BOM : ''
  const rest = bom ? text.slice(1) : text
  const raw = frontmatterBlock(rest)
  if (!raw) return { text, count: 0, kept: 0 }
  const rawLines = raw.split('\n')
  const cr = rawLines.map((line) => line.endsWith('\r'))
  let front = rawLines.map((line, i) => (cr[i] ? line.slice(0, -1) : line)).join('\n')
  const { items, lines } = parseFrontmatter(front)
  if (!isTaskItems(items)) return { text, count: 0, kept: 0 }
  const known = [...(knownBefore ?? [])]
  let count = 0
  let kept = 0
  // 書き直さなかった値が、動かしたあとに同じノートを指さなくなるか（知らせに使う）。[[ ]] の値は行ごとの書き換えが見る。
  const leftBehind = (item, key) => {
    if (typeof item.value !== 'string') return false
    const bare = item.value.trim()
    if (!bare || /^\[\[[^\[\]]+\]\]$/.test(bare)) return false
    const before = propTarget(note, bare, knownBefore, key)
    if (!before || before.exists === false) return false
    const expected = movedPath(before.path, move) ?? before.path
    const now = propTarget(after ?? note, bare, knownAfter ?? knownBefore, key)
    return !now || now.exists === false || now.path.normalize('NFC') !== expected.normalize('NFC')
  }
  for (const key of ['goal', 'parent']) {
    const same = items.filter((item) => item.key === key)
    const keep = () => {
      kept += same.filter((item) => leftBehind(item, key)).length
    }
    if (same.length !== 1) {
      keep()
      continue
    }
    const [item] = same
    if (typeof item.value !== 'string' || item.end !== item.start + 1) {
      keep()
      continue
    }
    if (item.end < lines.length - 1 && CONTINUED.test(lines[item.end])) {
      keep()
      continue
    }
    const bare = item.value.trim()
    if (!/\.md$/i.test(bare) || /^\[\[[^\[\]]+\]\]$/.test(bare)) {
      keep()
      continue
    }
    const target = propTarget(note, bare, knownBefore, key)
    if (!target || target.exists === false || !samePath(target.path, bare, known)) {
      keep()
      continue
    }
    const moved = movedPath(target.path, move)
    if (!moved || moved === target.path || UNLINKABLE.test(moved.replace(/\.md$/i, ''))) {
      keep()
      continue
    }
    // 書き直した値を、動かしたあとの一覧で解き直す。動かした先にならない（同じ名前の別のノートを指す）ときは書き直さない。
    if (knownAfter && propTarget(after ?? note, moved, knownAfter, key)?.path !== moved) {
      keep()
      continue
    }
    front = setProperty(front, key, moved, { quote: true })
    count += 1
  }
  if (!count) return { text, count: 0, kept }
  const out = front.split('\n').map((line, i) => (cr[i] ? `${line}\r` : line)).join('\n')
  return { text: bom + out + rest.slice(raw.length), count, kept }
}

// 解いた行き先（path）が、値（value）に書いたパスそのものか。濁点の持ち方が同じなら同じ。
// 大文字小文字だけ違うときは、そろえたときに同じになるノートが一覧に1つだけのときだけ同じとする。
function samePath(path, value, known) {
  if (path.normalize('NFC') === value.normalize('NFC')) return true
  const key = pathKey(value)
  if (pathKey(path) !== key) return false
  return known.filter((item) => typeof item === 'string' && pathKey(item) === key).length === 1
}

// notes: [{ path, text }]。動かす前の場所で渡す。書き換えが要るノートだけを返す。
export function planRelink(notes, move, known) {
  return planRelinkDetail(notes, move, known).changes
}

// planRelink と同じ計算で、書き換えずに残すリンクがあるノートも返す（動かす前の確かめる画面で知らせるため）。
// changes：planRelink の結果。kept：[{ from, path, count }]（relinkText の kept。書き換えずに残すと別のノートを指すか切れる [[ ]] のリンク）。
// keptProps：[{ from, path, count }]（relinkText の keptProps。書き直さずに残すと同じノートを指さなくなる goal・parent）。
export function planRelinkDetail(notes, move, known) {
  const knownBefore = [...known]
  const knownAfter = knownBefore.map((path) => movedPath(path, move) ?? path)
  const changes = []
  const kept = []
  const keptProps = []
  for (const { path, text } of notes) {
    const after = movedPath(path, move) ?? path
    const result = relinkText(text, { note: path, after, move, knownBefore, knownAfter })
    if (result.count > 0) changes.push({ from: path, path: after, text: result.text, count: result.count })
    if (result.kept > 0) kept.push({ from: path, path: after, count: result.kept })
    if (result.keptProps > 0) keptProps.push({ from: path, path: after, count: result.keptProps })
  }
  return { changes, kept, keptProps }
}

// 動かす前の確かめる画面に足す文。kept・keptProps・keptLocked は planMove が返すもの（[{ path, count }]）。どれもなければ空の配列。
// keptLocked は、kept か keptProps に当たるノートのうち、このエディターでは書き換えられないノート（BOM つき・改行が混ざった・UTF-8 でない）。
// 書き換えられないノート（blocked）の文と同じく、何が残るかと、どのノートか（3件まで）を書く。名前を変えるときと動かすときの両方で使う。
export function keptLinesText(kept = [], keptProps = [], keptLocked = []) {
  const names = (list) => {
    const shown = list.slice(0, 3).map((item) => item.path).join(t('relink.names.separator'))
    return list.length > 3 ? t('relink.names.more', { names: shown }) : shown
  }
  const lines = []
  if (kept.length) {
    const links = kept.reduce((sum, item) => sum + item.count, 0)
    lines.push(t('relink.kept', { notes: tn('relink.notes', kept.length), links: tn('relink.links', links), names: names(kept) }))
  }
  if (keptProps.length) {
    lines.push(tn('relink.keptProps', keptProps.length, { names: names(keptProps) }))
  }
  if (keptLocked.length) {
    lines.push(tn('relink.keptLocked', keptLocked.length, { names: names(keptLocked) }))
  }
  return lines
}
