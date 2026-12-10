import { closeCompletion, completionStatus, currentCompletions, pickedCompletion, setSelectedCompletion } from '@codemirror/autocomplete'
import { syntaxTree } from '@codemirror/language'
import { StateEffect, StateField } from '@codemirror/state'

import { relativeHref, resolveWikiTarget, slugify } from './links.mjs'
import { TAG_CHAR, beforeTag } from './markdown-syntax.mjs'
import { t } from './i18n/index.mjs'
import { frontmatterEnd } from './modes.mjs'
import { tagKey, tagsIn } from './tags.mjs'

export function headingsOf(state) {
  const found = []
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === 'Frontmatter') return false
      const match = node.name.match(/^(?:ATX|Setext)Heading(\d)$/)
      if (match) {
        const text = state.doc
          .sliceString(node.from, node.to)
          .split('\n')[0]
          .replace(/^#{1,6}\s*/, '')
          .replace(/\s*#+\s*$/, '')
        found.push({ level: Number(match[1]), text, from: node.from, slug: slugify(text) })
        return false
      }
      return undefined
    },
  })
  return found
}

// [[名前#見出し#小見出し]]は、見出しを順にたどる。「#」を含む見出しもあるので、先に全体で探す。
export function findHeading(headings, anchor) {
  const matches = (heading, text) => heading.text === text || heading.slug === slugify(text)
  const whole = headings.find((heading) => matches(heading, anchor))
  if (whole) return whole
  let found = null
  let start = 0
  for (const part of anchor.split('#').map((text) => text.trim()).filter(Boolean)) {
    const at = headings.findIndex((heading, index) => index >= start && matches(heading, part))
    if (at < 0) break
    found = headings[at]
    start = at + 1
  }
  return found
}

// [[ノート#見出し の候補（0.1.13）。ノートは、リンクを押したときに開くノートと同じ解き方（resolveWikiTarget）で決める。
// 開いているノートなら今の中身から、ほかのノートなら保存した中身から見出しを拾う。ないノートなら候補を出さない。
// #見出し#小見出し のように続けたときは、最後の # のあとに打った文字で絞る。
// ないノートなら、読まずにすぐ null を返す。開いているノートならすぐ、ほかのノートなら読んでから（Promise で）返す。
// 見出しの候補。ノートに書いてある順に並べる。最後の # のあとに打った文字を含むものだけに絞るのも自分で行い、
// CodeMirror には並べ替えさせない（filter: false。validFor がないので、1文字ごとに出し直す）。大文字と小文字は区別しない。
function headingOptions(list, typed, toOption) {
  const query = typed.slice(typed.lastIndexOf('#') + 1).toLowerCase()
  return list.filter((heading) => heading.text.toLowerCase().includes(query)).map(toOption)
}

function otherHeadings({ state, typed, from, path, set, noteHeadings }) {
  const target = resolveWikiTarget(path, typed.slice(0, typed.indexOf('#')), set)
  if (!target?.exists) return null
  const toResult = (list) =>
    Array.isArray(list)
      ? {
          from: from + typed.lastIndexOf('#') + 1,
          options: headingOptions(list, typed, (heading) => ({ label: heading.text, detail: t('complete.heading', { level: heading.level }), type: 'keyword', apply: applyWikiTarget })),
          filter: false,
        }
      : null
  if (target.path === path) return toResult(headingsOf(state))
  return Promise.resolve(noteHeadings(target.path)).then(toResult, () => null)
}

// リンクの行き先を打つ「](」のあとに、ノート名と見出しの候補を出す。
export function linkCompletion({ notes, currentPath }) {
  return (context) => {
    const match = context.matchBefore(/\]\([^)\s]*/)
    if (!match) return null
    const typed = match.text.slice(2)
    if (/^[a-z][a-z0-9+.-]*:/i.test(typed)) return null
    const from = match.from + 2
    if (typed.startsWith('#')) {
      return {
        from,
        validFor: /^#[^)\s]*$/,
        options: headingsOf(context.state).map((heading) => ({
          label: `#${heading.slug}`,
          displayLabel: heading.text,
          detail: t('complete.heading', { level: heading.level }),
          type: 'keyword',
        })),
      }
    }
    const path = currentPath()
    return {
      from,
      validFor: /^[^)\s]*$/,
      options: notes().map((note) => {
        const parts = note.split('/')
        const name = parts.at(-1).replace(/\.md$/i, '')
        return {
          label: relativeHref(path, note),
          displayLabel: name,
          detail: parts.slice(0, -1).join('/'),
          type: 'text',
        }
      }),
      filter: true,
    }
  }
}

// シェルの「if [[ -f x ]]」などを打っているときに候補を出さない。
export function insideCode(state, pos) {
  // 閉じる前の「`」は、まだコードとして読み取られていない。
  const line = state.doc.lineAt(pos)
  if ((state.doc.sliceString(line.from, pos).match(/`/g)?.length ?? 0) % 2 === 1) return true
  for (let node = syntaxTree(state).resolveInner(pos, -1); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'CodeBlock' || node.name === 'InlineCode') return true
  }
  return false
}

// 候補を選んだら「]]」の後ろへ進む。閉じていなければ閉じる。
function applyWikiTarget(view, completion, from, to) {
  const closed = /^\]{0,2}/.exec(view.state.sliceDoc(to, to + 2))[0].length
  view.dispatch({
    changes: { from, to, insert: completion.label + ']'.repeat(2 - closed) },
    selection: { anchor: from + completion.label.length + 2 },
    annotations: pickedCompletion.of(completion),
    userEvent: 'input.complete',
  })
}

// このノートから開いたときに note へ着く、一番短い書き方（名前だけ、一番上からのパス、/ 付きの順）。
function shortTarget(path, note, set) {
  const bare = note.replace(/\.md$/i, '')
  return [bare.split('/').at(-1), bare, `/${bare}`].find((text) => resolveWikiTarget(path, text, set)?.path === note) ?? `/${bare}`
}

// 別名の候補を選んだら、[[本当の名前|別名]] と入れる（Obsidian と同じ。0.1.13、本人の決定 A-004 log-046）。
function applyAlias(view, completion, from, to) {
  applyWikiTarget(view, { ...completion, label: `${completion.target}|${completion.label}` }, from, to)
}

// [[ の中に書けない文字（] [ | と改行）と、見出しの区切りになる # を含む別名は、候補に出さない。
const WIKI_UNSAFE = /[[\]|\n#]/

// [[のあとに、ノート名の候補を出す。入れるのは、このノートから開いたときにそのノートへ着く一番短い書き方。
// aliases()：先頭のプロパティの別名（GET /api/tags の aliases。[{ path, aliases }]）。別名も候補に出し、選んだら [[本当の名前|別名]] と入れる。
// noteHeadings(path)：別のノートの見出し（[{ level, text }] を返す Promise。読めなければ null）。[[ノート# と打ったときに使う（0.1.13）。
export function wikiLinkCompletion({ notes, known, currentPath, aliases = () => [], noteHeadings = async () => null }) {
  return (context) => {
    const match = context.matchBefore(/\[\[[^[\]\n|]*/)
    if (!match || insideCode(context.state, context.pos)) return null
    const typed = match.text.slice(2)
    const from = match.from + 2
    if (typed.startsWith('#')) {
      // [[ノート# と同じく、最後の # のあとだけを置き換える（[[#親#子 で選んでも、親の見出しを消さない）。
      return {
        from: from + typed.lastIndexOf('#') + 1,
        options: headingOptions(headingsOf(context.state), typed, (heading) => ({
          label: heading.text,
          detail: t('complete.heading', { level: heading.level }),
          type: 'keyword',
          apply: applyWikiTarget,
        })),
        filter: false,
      }
    }
    const path = currentPath()
    const set = known()
    if (typed.includes('#')) return otherHeadings({ state: context.state, typed, from, path, set, noteHeadings })
    const options = notes().map((note) => {
      const parts = note.replace(/\.md$/i, '').split('/')
      return { label: shortTarget(path, note, set), displayLabel: parts.at(-1), detail: parts.slice(0, -1).join('/'), type: 'text', notePath: note, apply: applyWikiTarget }
    })
    const listed = new Set(notes())
    for (const entry of aliases() ?? []) {
      if (typeof entry?.path !== 'string' || !listed.has(entry.path) || !Array.isArray(entry.aliases)) continue
      const name = entry.path.split('/').at(-1).replace(/\.md$/i, '')
      for (const alias of entry.aliases) {
        if (typeof alias !== 'string' || !alias || WIKI_UNSAFE.test(alias)) continue
        options.push({ label: alias, detail: t('complete.alias', { name }), type: 'text', notePath: entry.path, target: shortTarget(path, entry.path, set), apply: applyAlias })
      }
    }
    return { from, validFor: /^[^[\]\n|#]*$/, options, filter: true }
  }
}

// # の補完（M2。見積もりの設計20）。行の頭で # 〜 #### を打つと見出し1〜4の候補、# が1つならタグの候補も出す。
// 行の途中（前が空白か全角の空白）ではタグの候補だけ。箇条書きの記号や引用の > のあとは、行の途中として扱う。
// 候補は、サーバーのタグの一覧（tags()。GET /api/tags の tags）に、開いているノートで今打ってあるタグ（保存前のものも）を足して出す。
export const headingNames = () => [1, 2, 3, 4].map((level) => t('complete.heading', { level }))
const TAG_TAIL = new RegExp(`#(?:${TAG_CHAR.source})*$`, 'u')
const TAG_HEAD = new RegExp(`^(?:${TAG_CHAR.source})*`, 'u')
const LINE_HEAD = /^( {0,3})(#{1,4})$/
// 全角の空白も入る。
const TAG_GAP = /^[\t 　]/

// pos の前の # が、候補を出す # か。出さないなら null。
// heading：行の頭の # の数（見出しの候補を出さないときは 0）、tags：タグの候補も出すか、typed：# のあとに打った文字、
// from：# の位置、wordEnd：カーソルのあとに続くタグの文字の終わり。
export function hashContext(state, pos) {
  const line = state.doc.lineAt(pos)
  const before = state.doc.sliceString(line.from, pos)
  const head = LINE_HEAD.exec(before)
  const tail = TAG_TAIL.exec(before)
  // # のあとにタグに使えない文字がある（空白を打った、など）。
  if (!head && !tail) return null
  // 前が英数字や記号（URL の #、[[# と ](# のあと、## のあとの # など）。
  if (!head && tail.index > 0 && !beforeTag(before.charCodeAt(tail.index - 1))) return null
  // 先頭のプロパティの中（YAML のコメントの # など）。1行目が --- で、まだ閉じていないときも、プロパティを打っている途中とみなす。
  const front = frontmatterEnd(state.doc)
  if (front !== null && pos <= front) return null
  if (front === null && state.doc.line(1).text.trimEnd() === '---' && line.number > 1) return null
  // コードの中（字下げのコードも入る）。
  if (insideCode(state, pos)) return null
  const after = state.doc.sliceString(pos, line.to)
  // 後ろに # が続く（今ある見出しの頭で # を打って、レベルを上げている、など）。行の頭で、後ろに空白が続くときも、
  // もう見出しの形なので出さない（見出しを選ぶと「### # 見出し」のように崩れるため）。
  if (after.startsWith('#') || (head && /^[\t ]/.test(after))) return null
  const level = head ? head[2].length : 0
  return {
    from: head ? line.from + head[1].length : line.from + tail.index,
    heading: level,
    tags: !head || level === 1,
    typed: head ? '' : tail[0].slice(1),
    wordEnd: pos + TAG_HEAD.exec(after)[0].length,
  }
}

const byCount = (a, b) => b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)

// タグの候補の並び。打った文字で頭が合うものを先に、次に途中に含むもの。それぞれ件数の多い順、同じなら名前の順。
// 大文字小文字と濁点の持ち方は、索引と同じく tagKey でそろえて比べる。
export function tagChoices(list, typed) {
  const key = tagKey(typed)
  const head = []
  const rest = []
  for (const tag of list) {
    const name = tagKey(tag.name)
    if (name.startsWith(key)) head.push(tag)
    else if (name.includes(key)) rest.push(tag)
  }
  return [...head.sort(byCount), ...rest.sort(byCount)]
}

// サーバーの一覧に、開いているノートのタグを足す。サーバーにないタグは件数 0 として、同じ頭の中で後ろに並べる。
export function mergeTags(server, local) {
  const merged = new Map()
  for (const tag of server ?? []) {
    if (typeof tag?.name !== 'string' || !tag.name) continue
    const key = tagKey(tag.name)
    if (!merged.has(key)) merged.set(key, { name: tag.name, count: Number(tag.count) || 0 })
  }
  for (const name of local) {
    const key = tagKey(name)
    if (!merged.has(key)) merged.set(key, { name, count: 0 })
  }
  return [...merged.values()]
}

// タグを選んだら、#名前 のあとに空白を1つ入れる（すぐあとが空白なら入れない）。置き換えるのは # から打った所（カーソル）まで。
// カーソルのあとの文字は、タグの文字が続いていても残す（今ある文の前で # を打ったとき、その文を消さないため）。
function applyTag(view, completion, from, to) {
  const next = view.state.sliceDoc(to, to + 1)
  const insert = completion.label + (TAG_GAP.test(next) ? '' : ' ')
  view.dispatch({
    changes: { from, to, insert },
    selection: { anchor: from + insert.length },
    annotations: pickedCompletion.of(completion),
    userEvent: 'input.complete',
  })
}

export function tagCompletion({ tags }) {
  // 開いているノートのタグ。打っている途中のタグ（カーソルのある #… ）を除いた文字で読む。同じタグを打ち続けるあいだは
  // 除いた文字が変わらないので、読むのは1回で済む。
  let memo = { text: null, names: [] }
  const localTags = (state, from, wordEnd) => {
    const text = state.doc.sliceString(0, from) + state.doc.sliceString(wordEnd)
    if (memo.text !== text) memo = { text, names: tagsIn(text) }
    return memo.names
  }
  return (context) => {
    const at = hashContext(context.state, context.pos)
    if (!at) return null
    const options = []
    if (at.heading) {
      headingNames().forEach((name, index) => {
        const mark = '#'.repeat(index + 1)
        options.push({ label: name, detail: mark, type: 'keyword', hashKind: 'heading', apply: `${mark} ` })
      })
    }
    if (at.tags) {
      const list = tagChoices(mergeTags(tags(), localTags(context.state, at.from, at.wordEnd)), at.typed)
      for (const tag of list) options.push({ label: `#${tag.name}`, type: 'text', hashKind: 'tag', apply: applyTag })
    }
    if (!options.length) return null
    // 並びは自分で決める（CodeMirror のあいまいな並べ替えを使わない）。validFor がないので、1文字ごとに出し直す。
    return { from: at.from, options, filter: false }
  }
}

// # の候補だけ、開いたときは何も選んでいない形にする（7章の8。案2）。CodeMirror の補完は開くと先頭を選ぶので、
// 「まだ選んでいない」という印を自前で持つ。hash：今の候補が # の候補か（読み直しで候補が一時的に消えるあいだも覚えておく）。
// unpicked：まだ選んでいない。開いたとき、文字を打ち足したときに付け、矢印のキーで外す。
const hashPicked = StateEffect.define()
const HASH_OFF = { hash: false, unpicked: false }
// 印の移り変わり（DOM に頼らないので、試験で直接確かめる）。status：completionStatus、kind：出ている候補の先頭の hashKind
// （候補が出ていなければ null、# の候補でなければ undefined）、docChanged：文字が変わったか、picked：矢印のキーで印を外したか。
export function nextHashMark(value, { status, kind, docChanged, picked }) {
  // 候補が閉じた。
  if (!status) return HASH_OFF
  // 読み直しの途中（前の候補が押せない形で出ているか、まだ何も出ていない）。# の候補なら、打ち足したときに印を付け直す。
  if (kind === null) {
    if (!value.hash) return value
    return docChanged && !value.unpicked ? { hash: true, unpicked: true } : value
  }
  // # の候補でない（[[ と ]( の候補）。
  if (!kind) return HASH_OFF
  if (picked) return value.unpicked ? { hash: true, unpicked: false } : value
  // 開いたとき、選んだあとに打ち足したとき。
  if (!value.hash || (docChanged && !value.unpicked)) return { hash: true, unpicked: true }
  return value
}

export const hashMarkField = StateField.define({
  create: () => HASH_OFF,
  update(value, tr) {
    const list = currentCompletions(tr.state)
    return nextHashMark(value, {
      status: completionStatus(tr.state),
      kind: list.length ? list[0].hashKind : null,
      docChanged: tr.docChanged,
      picked: tr.effects.some((effect) => effect.is(hashPicked)),
    })
  },
})

// 印が付いていて、# の候補が出ているか。
function unpicked(view) {
  return view.state.field(hashMarkField, false)?.unpicked === true && completionStatus(view.state) !== null
}

// 候補の一覧に付ける名前（autocompletion の tooltipClass）。印があるときだけ、選んでいる行の色付けを消す（style.css）。
export function hashTooltipClass(state) {
  return state.field(hashMarkField, false)?.unpicked ? 'cm-hash-unpicked' : ''
}

// completionKeymap の前に置くキー。印がないとき・# の候補でないときは、何もせずに今のキーに渡す。
export function hashKeys() {
  const clear = (view) => view.dispatch({ effects: hashPicked.of(null) })
  return [
    // Enter：候補を閉じて、今の Enter（箇条書きの続きなど）に渡す。
    { key: 'Enter', run: (view) => (unpicked(view) && closeCompletion(view), false) },
    // Tab：候補を閉じて、今の Tab（字下げ）に渡す。
    { key: 'Tab', run: (view) => (unpicked(view) && closeCompletion(view), false) },
    // 下の矢印の最初の1回：印を外すだけ（選ばれている先頭が、選んだ見た目になる）。
    {
      key: 'ArrowDown',
      run: (view) => {
        if (!unpicked(view)) return false
        clear(view)
        return true
      },
    },
    // 上の矢印の最初の1回：印を外して、末尾を選ぶ。
    {
      key: 'ArrowUp',
      run: (view) => {
        if (!unpicked(view)) return false
        const count = currentCompletions(view.state).length
        view.dispatch({ effects: count ? [hashPicked.of(null), setSelectedCompletion(count - 1)] : hashPicked.of(null) })
        return true
      },
    },
    // PageDown・PageUp：印を外してから、今のキーで動かす（印が付いたまま、見えない選びが動かないようにする）。
    { key: 'PageDown', run: (view) => (unpicked(view) && clear(view), false) },
    { key: 'PageUp', run: (view) => (unpicked(view) && clear(view), false) },
  ]
}
