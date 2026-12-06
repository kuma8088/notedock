import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'

import { EMPTY_TABLE } from './table-model.mjs'

// ツールバーの操作。どれも今の状態から変更の内容を作るだけで、画面には触らない。

const INLINE = {
  bold: { mark: '**', node: 'StrongEmphasis' },
  italic: { mark: '*', node: 'Emphasis' },
  strike: { mark: '~~', node: 'Strikethrough' },
  code: { mark: '`', node: 'InlineCode' },
}
const LIST_MARK = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+)/
const QUOTE_MARK = /^(\s*)>\s?/
const HEADING_MARK = /^#{1,6}\s+/

function kindOf(text) {
  const match = text.match(LIST_MARK)
  if (!match) return null
  const mark = match[0].trim()
  if (/\[[ xX]\]$/.test(mark)) return 'task'
  return /^\d/.test(mark) ? 'number' : 'bullet'
}

// 選んでいる行。行全体を選ぶと選択の終わりが次の行の先頭に来るので、その行は含めない。
function selectedLines(state) {
  const { from, to } = state.selection.main
  const first = state.doc.lineAt(from).number
  let last = state.doc.lineAt(to).number
  if (to > from && state.doc.line(last).from === to) last -= 1
  const lines = []
  for (let n = first; n <= last; n++) lines.push(state.doc.line(n))
  return lines
}

function targetLines(state) {
  const lines = selectedLines(state)
  return lines.length > 1 ? lines.filter((line) => line.text.trim() !== '') : lines
}

function withChanges(state, list) {
  const changes = state.changes(list)
  return { changes, selection: state.selection.map(changes, 1), scrollIntoView: true }
}

export function lineKindSpec(state, kind) {
  const lines = targetLines(state)
  if (kind === 'quote') {
    const remove = lines.length > 0 && lines.every((line) => QUOTE_MARK.test(line.text))
    return withChanges(
      state,
      lines.map((line) => {
        if (!remove) return { from: line.from, insert: '> ' }
        return { from: line.from, to: line.from + line.text.match(QUOTE_MARK)[0].length, insert: line.text.match(QUOTE_MARK)[1] }
      }),
    )
  }
  const remove = lines.length > 0 && lines.every((line) => kindOf(line.text) === kind)
  let number = 1
  if (kind === 'number' && lines[0]?.number > 1) {
    const before = state.doc.line(lines[0].number - 1).text.match(/^\s*(\d+)[.)]\s/)
    if (before) number = Number(before[1]) + 1
  }
  return withChanges(
    state,
    lines.map((line) => {
      const match = line.text.match(LIST_MARK)
      const indent = match ? match[1] : ''
      const length = match ? match[0].length : 0
      let mark = ''
      if (!remove) {
        if (kind === 'bullet') mark = '- '
        if (kind === 'number') {
          mark = `${number}. `
          number += 1
        }
      }
      return { from: line.from, to: line.from + length, insert: indent + mark }
    }),
  )
}

export function headingSpec(state, level) {
  return withChanges(
    state,
    targetLines(state).map((line) => {
      const current = line.text.match(HEADING_MARK)
      return { from: line.from, to: line.from + (current ? current[0].length : 0), insert: level ? `${'#'.repeat(level)} ` : '' }
    }),
  )
}

function inlineNodeAt(state, kind, from, to) {
  const name = INLINE[kind].node
  let node = syntaxTree(state).resolveInner(from, 1)
  while (node) {
    if (node.name === name && node.from <= from && node.to >= to) return node
    node = node.parent
  }
  return null
}

// Cmd+L と書式の段のチェックのボタン（Obsidian の editor:toggle-checklist-status、1.15.1 の toggleCheckList と同じ決まり。0.1.7 でボタンもそろえた）。
// 選んだ行に箱のない行が1つでもあれば：箱のない行に「[ ] 」を足す。箱のある行は箱を外す（Obsidian のコードのまま）。
// 全部に箱があり、空の箱が1つでもあれば：全部を [x] にする。全部が埋まった箱（x のほか / や - も）なら：全部を空の箱にする。
// 箇条書きでない行は「- 」を足し、番号（1. ）と引用の > と字下げはそのまま残す。1行だけなら、何回押しても箱は外れない。
// 見出しとコードの行にも箱を付ける（Obsidian も除かない）。表の行は変えず、上の決まりを決めるときにも数えない
// （0.1.7。Obsidian が表のマスの中では止めるのに合わせ、ソースの表示で見える表の行でも止める。こちらは NoteDock の決め）。
// isTaskLine(line) が true の行（「タスクにする」で作った行。preview.mjs の madeTaskLine）も変えず、数えない。
// 返り値：{ spec, skipped }。spec は変更（変える行がなければ null）、skipped は変えなかったタスクの行の数。
const CHECKLIST_HEAD = /^([>\s]*)(([*+-] |(\d+)([.)] ))(?:\[(.)\] )?)?/
export function checklistSpec(state, isTaskLine = () => false) {
  const all = targetLines(state)
  const tree = ensureSyntaxTree(state, Math.max(...state.selection.ranges.map((range) => range.to)), 200) ?? syntaxTree(state)
  const targets = all.filter((line) => !inTable(tree, line))
  const lines = targets.filter((line) => !isTaskLine(line))
  const skipped = targets.length - lines.length
  if (lines.length === 0) return { spec: null, skipped }
  const found = lines.map((line) => line.text.match(CHECKLIST_HEAD))
  let step = 3
  for (const match of found) {
    if (step > 2 && match[6] === ' ') step = 2
    if (step > 1 && !match[6]) step = 1
  }
  const spec = withChanges(
    state,
    lines.map((line, i) => {
      const match = found[i]
      const head = match[1] + (match[3] || '- ')
      let insert = head + '[ ] '
      if (step === 1 && match[6]) insert = head
      if (step === 2) insert = head + '[x] '
      return { from: line.from, to: line.from + match[0].length, insert }
    }),
  )
  return { spec, skipped }
}

function inTable(tree, line) {
  for (let node = tree.resolveInner(line.from + line.text.search(/\S|$/), 1); node; node = node.parent) if (node.name === 'Table') return true
  return false
}

// Cmd+/（Obsidian の editor:toggle-comments、1.15.1 の toggleComment と同じ決まり）。%%…%% のコメントにする・外す。
// コメントの範囲は、文書の頭から %% を順に2つずつ組にして決める（閉じていない最後の %% は文書の終わりまで）。コードの中の %% は数えない。
// 選択が全部コメントの中にあれば、そのコメントの %% を外す。そうでなければ、選択（何も選んでいなければカーソルの語、語もなければその位置）を %% で囲む。
// 選択の端がほかのコメントにかかるときは、そのコメントまで広げ、中の %% を外してから囲む。
// 選択の端かカーソルがコードの中なら、%% では囲まない。
// - 全部の端が同じコードのかたまり（囲みと字下げ）の中身の行なら、何もせず null を返す（main.mjs の runSpec が次の割り当て、
//   0.1.6 までの Cmd+/ に渡す。かたまりの言語のコメントになり、もう一度押すと外れる）。
// - それ以外（囲みの ``` の行、インラインのコード、コードの外からコードの中までの選択）は、何もせず、キーも渡さない。
//   渡すと <!-- --> で囲まれた所がコードでなくなり（囲みの行ならかたまりが閉じなくなり）、もう一度押しても外れないため。
const COMMENT_MARK = '%%'
const CODE_NODES = new Set(['FencedCode', 'CodeBlock', 'InlineCode'])
// pos の居場所。'inline'（インラインのコードの中。両端の ` の外は含めない）、'fence'（囲みの ``` の行）、
// 数（コードのかたまりの中身の行。かたまりの始まりの位置）、null（コードの外）。かたまりは行の単位で見る。
function codeAt(state, tree, pos) {
  for (let node = tree.resolveInner(pos, 1); node; node = node.parent) if (node.name === 'InlineCode' && node.from < pos && pos < node.to) return 'inline'
  const line = state.doc.lineAt(pos)
  for (let node = tree.resolveInner(line.from + line.text.search(/\S|$/), 1); node; node = node.parent) {
    if (node.name !== 'FencedCode' && node.name !== 'CodeBlock') continue
    for (let mark = node.firstChild; mark; mark = mark.nextSibling) if (mark.name === 'CodeMark' && state.doc.lineAt(mark.from).number === line.number) return 'fence'
    return node.from
  }
  return null
}
function commentSpans(state) {
  const text = state.doc.toString()
  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state)
  const marks = []
  for (let at = text.indexOf(COMMENT_MARK); at >= 0; at = text.indexOf(COMMENT_MARK, at + 2)) {
    let inCode = false
    for (let node = tree.resolveInner(at, 1); node; node = node.parent) if (CODE_NODES.has(node.name)) inCode = true
    if (!inCode) marks.push(at)
  }
  const spans = []
  for (let i = 0; i < marks.length; i += 2) {
    const close = marks[i + 1]
    spans.push({ from: marks[i], to: close === undefined ? text.length : close + 2, marks: close === undefined ? [marks[i]] : [marks[i], close] })
  }
  return spans
}

export function commentSpec(state) {
  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state)
  const code = state.selection.ranges.flatMap((range) => [codeAt(state, tree, range.from), codeAt(state, tree, range.to)])
  if (code.some((at) => at !== null)) return typeof code[0] === 'number' && code.every((at) => at === code[0]) ? null : {}
  const spans = commentSpans(state)
  const around = (from, to) => spans.find((span) => span.from <= from && to <= span.to)
  const ranges = state.selection.ranges
  const remove = (from, to) => ({ from, to, insert: '' })
  if (ranges.every((range) => around(range.from, range.to))) {
    const marks = new Set(ranges.flatMap((range) => around(range.from, range.to).marks))
    const changes = state.changes([...marks].map((at) => remove(at, at + 2)))
    return { changes, selection: state.selection.map(changes), scrollIntoView: true }
  }
  const list = []
  const removed = new Set()
  const wrapped = ranges.map((range) => {
    if (around(range.from, range.to)) return { range, added: false }
    const target = range.empty ? (state.wordAt(range.from) ?? range) : range
    const from = range.empty ? target.from : (spans.find((span) => span.from <= target.from && target.from < span.to)?.from ?? target.from)
    const to = range.empty ? target.to : (spans.find((span) => span.from < target.to && target.to <= span.to)?.to ?? target.to)
    for (const span of spans) for (const at of span.marks) if (from <= at && at + 2 <= to) removed.add(at)
    list.push({ from, insert: COMMENT_MARK }, { from: to, insert: COMMENT_MARK })
    return { range: target, added: true }
  })
  const changes = state.changes([...[...removed].map((at) => remove(at, at + 2)), ...list])
  const selection = EditorSelection.create(
    wrapped.map(({ range, added }) => {
      if (added && range.empty) return EditorSelection.cursor(changes.mapPos(range.from, -1) + COMMENT_MARK.length)
      return range.map(changes)
    }),
    state.selection.mainIndex,
  )
  return { changes, selection, scrollIntoView: true }
}

export function inlineSpec(state, kind) {
  const { mark } = INLINE[kind]
  const { from, to } = state.selection.main
  const found = inlineNodeAt(state, kind, from, to)
  if (found?.firstChild && found.lastChild && found.firstChild.from !== found.lastChild.from) {
    const open = found.firstChild
    const close = found.lastChild
    const openLength = open.to - open.from
    const clamp = (pos) => Math.min(Math.max(pos, open.to), close.from) - openLength
    return {
      changes: [
        { from: open.from, to: open.to },
        { from: close.from, to: close.to },
      ],
      selection: EditorSelection.range(clamp(from), clamp(to)),
      scrollIntoView: true,
    }
  }
  return {
    changes: [
      { from, insert: mark },
      { from: to, insert: mark },
    ],
    selection: EditorSelection.range(from + mark.length, to + mark.length),
    scrollIntoView: true,
  }
}

// 前の文章のすぐ下に置くと見出しや続きの文に化けるので、空の行を挟む。
function blockInsertion(state) {
  const line = state.doc.lineAt(state.selection.main.to)
  let prefix = ''
  if (line.text.trim() !== '') prefix = '\n\n'
  else if (line.number > 1 && state.doc.line(line.number - 1).text.trim() !== '') prefix = '\n'
  return { at: line.to, prefix }
}

export function horizontalRuleSpec(state) {
  const { at, prefix } = blockInsertion(state)
  const insert = `${prefix}---\n`
  return { changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true }
}

// 表はカーソルを外に置いて表の形で見せ、1つ目のマスの編集を呼び出し側で始める。
export function tableSpec(state) {
  const { at, prefix } = blockInsertion(state)
  const insert = `${prefix}${EMPTY_TABLE}\n`
  return {
    from: at + prefix.length,
    spec: { changes: { from: at, insert }, selection: { anchor: at + insert.length }, scrollIntoView: true },
  }
}

export function codeBlockSpec(state) {
  const lines = selectedLines(state)
  const from = lines[0].from
  const to = lines.at(-1).to
  const body = state.sliceDoc(from, to)
  const insert = `\`\`\`\n${body}\n\`\`\``
  const anchor = body === '' ? from + 4 : from + insert.length
  return { changes: { from, to, insert }, selection: { anchor }, scrollIntoView: true }
}

export function calloutSpec(state, kind) {
  const lines = selectedLines(state)
  const from = lines[0].from
  const to = lines.at(-1).to
  const body = lines.map((line) => `> ${line.text}`.trimEnd() || '>').join('\n')
  const text = state.sliceDoc(from, to)
  const insert = `> [!${kind}]\n${text === '' ? '> ' : body}`
  return { changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true }
}

// 行き先を打つ場所にカーソルを置くと、ノートの候補を出せる。
export function linkSpec(state, label) {
  const { from, to } = state.selection.main
  const insert = `[${label.replace(/\n+/g, ' ').replace(/(?<!\\)\]/g, '\\]')}]()`
  return { changes: { from, to, insert }, selection: { anchor: from + insert.length - 1 }, scrollIntoView: true }
}

export function currentFormat(state) {
  const { from, to } = state.selection.main
  const text = state.doc.lineAt(from).text
  const heading = text.match(HEADING_MARK)
  const inline = new Set()
  for (const kind of Object.keys(INLINE)) {
    if (inlineNodeAt(state, kind, from, to)) inline.add(kind)
  }
  return {
    heading: heading ? heading[0].trim().length : 0,
    line: kindOf(text),
    quote: QUOTE_MARK.test(text),
    inline,
  }
}
