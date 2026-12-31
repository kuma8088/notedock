import { ensureSyntaxTree, syntaxTree } from '@codemirror/language'
import { Facet, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView } from '@codemirror/view'

import { alphaItemsIn } from './alpha-list.mjs'
import { encodePathPart, imageEmbedOf, isExternal, normalizeKey, parseWikiLink, resolveHref, wikiLinkOf } from './links.mjs'
import { plainTitle } from './task-buckets.mjs'
import { PolarisWidget, hasTodayBlock, isTodayBlock, todayModel } from './polaris/widget.mjs'
import { sameTaskTable, taskOfLink } from './task-check.mjs'
import { sameRelated } from './task-related.mjs'
import { sameTagColors, tagColorOf } from './tag-colors.mjs'
import { tableHead } from './table-model.mjs'
import { tableKey } from './table-widths.mjs'
import { TASK_LINK_LABELS, isTaskLinkLabel } from './task-convert.mjs'
import { propLinkTarget } from './task-delete.mjs'
import { isTaskItems } from './tasks.mjs'
import { parseFrontmatter } from './yaml-lite.mjs'
import {
  BulletWidget,
  CalloutTitleWidget,
  CheckboxWidget,
  CodeCopyWidget,
  FrontmatterWidget,
  HiddenBlockWidget,
  ImageWidget,
  LineBreakWidget,
  MathWidget,
  MermaidWidget,
  TableWidget,
  TaskAliasWidget,
  TaskRelatedWidget,
  TaskStatusWidget,
  WikiLinkWidget,
} from './widgets.mjs'

// 表示のしかた。ノートの表示は 'live'（編集の表示）と 'source'（ソースの表示）の2つ。
// 'reading' はノートの表示には使わず、リンクに乗せたときの小窓とチャット欄の返事（書き換えない、のぞくだけの表示）でだけ使う。
export const setMode = StateEffect.define()

// ノートの表示として受け付ける値に直す。'source' 以外（前の版の 'reading'、空、知らない値）は、編集の表示にする。
export function noteMode(value) {
  return value === 'source' ? 'source' : 'live'
}
export const setComposing = StateEffect.define()
// 開いた直後の印（quiet）。本人がエディターをクリックするまでは、カーソルが触れていても記号を出さない。
// 開いた直後はカーソルが本文の先頭にあるので、印がないと先頭の # や **、[[ ]] が文字のまま見えてしまう。
// true で付け、false で外す。選択を変える変更（クリック、文字の入力、タスク機能などからの選択の変更）でも外れる。
// マウス以外で本文にフォーカスが入ったとき（Tab、新しく作ったノート）と、本文でキーを押したときにも外す（main.mjs の quietEnders）。
export const setCursorQuiet = StateEffect.define()

// 1つの変更のあとの印。印を付け外しする効果があればそれに従い、なければ選択を変える変更で外す。
// 外からの書き換えや一時保存の戻し（選択を変えない文字の変更）、チェックボックスの切り替えでは外さない。
export function quietAfter(quiet, tr) {
  const asked = tr.effects.filter((effect) => effect.is(setCursorQuiet)).at(-1)
  if (asked) return asked.value === true
  return quiet && tr.selection === undefined
}

// 印を外すキーか。Cmd・Ctrl・Shift・Alt だけを押したとき（リンクに乗せた小窓、Cmd+クリック）と、
// Cmd・Ctrl と組み合わせたショートカット（ノートを探す Cmd+O など）では外さない。文字を変えるショートカットは、選択も変えるのでそこで外れる。
// 日本語の変換を始めるキーでも外さない（変換の始まりで表示を変えないため。変換した文字が入ると選択が変わって外れる）。
const MODIFIER_KEYS = new Set(['Meta', 'Control', 'Shift', 'Alt', 'AltGraph', 'CapsLock', 'Fn', 'OS'])
export function keyEndsQuiet(event) {
  if (!event || MODIFIER_KEYS.has(event.key)) return false
  if (event.metaKey || event.ctrlKey) return false
  if (event.isComposing || event.key === 'Process' || event.keyCode === 229) return false
  return true
}

// ノートを開いたときに、最初のカーソルを置く位置。pos（本文の最初の行の頭）が行頭の記号で始まるなら、その記号のすぐあと。
// 見出しの「# 」、箇条書きの「- 」、チェックボックスの「- [ ] 」、引用の「> 」、番号の「1. 」など（入れ子の「> - [ ] 」も）。
// 既にあるノートは、開いても本文にフォーカスを入れない（クリックした所から書く）。この位置が使われるのは、クリックせずに Tab などで本文に入ったときと、
// 新しく作ったノート（テンプレートで見出しから始まる日付のノートなど）。どちらもフォーカスが入った時点で印（quiet）は外れて記号が見えるので、
// 行頭の記号の前（「x# 見出し」になる位置）ではなく、記号のあと（見出しや項目の文字の前）から書き始められるようにする。
// 記号でないもの（先頭の [[ ]] のリンクや太字の ** など）の前では止まる（リンクの中にカーソルを入れない）。
// コールアウトの1行目（「> [!note]」）は1行まるごと部品で出すので、次の行（コールアウトの中身）で同じように決める。
const LINE_MARKS = new Set(['QuoteMark', 'HeaderMark', 'ListMark', 'TaskMarker', 'AlphaMark'])
export function typingStart(state, pos) {
  const doc = state.doc
  const line = doc.lineAt(pos)
  // 行の途中（frontmatter の終わりの行など）では動かさない。
  if (pos !== line.from) return pos
  const tree = ensureSyntaxTree(state, line.to, 200) ?? syntaxTree(state)
  const callout = findCallouts(state).find((c) => c.from === line.from)
  if (callout) return line.to < callout.to && line.number < doc.lines ? typingStart(state, line.to + 1) : line.to
  let at = line.from
  for (;;) {
    let next = at
    while (next < line.to && /[ \t]/.test(doc.sliceString(next, next + 1))) next += 1
    const node = tree.resolveInner(next, 1)
    if (!LINE_MARKS.has(node.name) || node.from !== next || node.to > line.to) break
    at = node.to
    if (doc.sliceString(at, at + 1) === ' ') at += 1
  }
  return at
}

// 印が付いているか（previewField のない状態では false）。
export function cursorQuiet(state) {
  return state.field(previewField, false)?.quiet === true
}
export const togglePropsPanel = StateEffect.define()
// ノートを動かしている間など、プロパティ欄をすべて止めるとき true。false に戻すと表示を作り直す。
export const setNoteBusy = StateEffect.define()
// タスクの照合の表（task-check.mjs の buildTaskTable。読めていないときは null）。チェックの連動（エイリアス型、0.1.5 の K）。
// 表は main.mjs が持ち、ノートを開くたびに taskTableField.init(() => 表) で入れ、一覧を読み直したら setTaskTable で入れ替える。
// この欄のない状態（テストや、表を渡さない小窓）では、チェックボックスを出さない。
export const setTaskTable = StateEffect.define()
export const taskTableField = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      // 見た目が同じ表なら、前の表のまま（60秒ごとの読み直しで、どのエディターも描き直さないように）。
      if (effect.is(setTaskTable)) value = sameTaskTable(value, effect.value ?? null) ? value : effect.value ?? null
    }
    return value
  },
})

// タスクのノートの「関連」の欄の中身（task-related.mjs の relatedView。0.1.5 N2b）。出さないときは null。
// main.mjs が、ノートを開いたときと一覧・リンクを読み直したときに setTaskRelated で入れる。中身が同じなら入れ替えない。
// この欄のない状態（マウスを乗せたときの小窓、チャット欄、テスト）では、欄を出さない。
export const setTaskRelated = StateEffect.define()
export const taskRelatedField = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setTaskRelated)) value = sameRelated(value, effect.value ?? null) ? value : effect.value ?? null
    }
    return value
  },
})

// タグの色の表（tag-colors.mjs の tagColorTable。tagKey → 色の名前 の Map。0.1.5 M4）。読めていないときは null（色を付けない）。
// 表は main.mjs が持ち、ノートを開くたびに tagColorsField.init(() => 表) で入れ、色を読み直したら setTagColors で入れ替える。
// 中身が同じ表なら前の表のまま（60秒ごとの読み直しで、どのエディターも描き直さないように）。
export const setTagColors = StateEffect.define()
export const tagColorsField = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setTagColors)) value = sameTagColors(value, effect.value ?? null) ? value : effect.value ?? null
    }
    return value
  },
})

// 「Polaris Planner と連動」で、「今日」のブロックを部品に替えるための答え（GET /api/polaris?date=。polaris/widget.mjs の todayModel に渡す）。
// null は連動していない（ブロックは今までどおりコードで見せる）、{ view: null } は連動しているが、まだ答えが届いていない。frame が true なら、目標の枠を出す日のノート。
// main.mjs が、ノートを開くたびに polarisField.init で入れ、読み直したら setPolaris で入れ替える。中身が同じなら入れ替えない。
// この欄のない状態（マウスを乗せたときの小窓、チャット欄、テスト）では、部品にしない。
export const setPolaris = StateEffect.define()
export const polarisField = StateField.define({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPolaris)) value = JSON.stringify(value) === JSON.stringify(effect.value ?? null) ? value : effect.value ?? null
    }
    return value
  },
})

// 部品にする「今日」のブロック（ノートのいちばん上の段にあるもの）の範囲。
export function todayBlocks(state) {
  const tree = ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state)
  const found = []
  for (let node = tree.topNode.firstChild; node; node = node.nextSibling) if (isTodayFence(state.doc, node)) found.push({ from: node.from, to: node.to })
  return found
}
function isTodayFence(doc, node) {
  if (node.name !== 'FencedCode' || node.parent?.name !== 'Document') return false
  const info = node.getChild('CodeInfo')
  const text = node.getChild('CodeText')
  return Boolean(info && text) && isTodayBlock(doc.sliceString(info.from, info.to).trim(), doc.sliceString(text.from, text.to))
}
const polarisActions = (view) => view.state.facet(noteContext).polaris ?? {}
function polarisWidget(view, ctx, frame = false) {
  const { add, make, check } = ctx.polaris ?? {}
  return new PolarisWidget(todayModel(view, { add, make, check }), polarisActions, frame)
}
// 目標の枠を、プロパティの後、本文の前に重ねる。文書は変えない。「今日」のブロックがあれば、ブロックのほうが部品になるので出さない。
function addPolarisFrame(state, tree, ctx, add) {
  const polaris = state.field(polarisField, false)
  if (!polaris?.frame || ctx.isTooltip || hasTodayBlock(state.doc.toString())) return
  const first = tree.topNode.firstChild
  const props = first?.name === 'Frontmatter' && first.from === 0
  const at = props ? first.to : 0
  add(at, at, Decoration.widget({ widget: polarisWidget(polaris.view, ctx, true), block: true, side: props ? 1 : -1 }))
}

export const noteContext = Facet.define({
  combine: (values) => values[0] ?? { path: 'note.md', known: null, api: null },
})

// タスクのノートのプロパティ欄で、goal・parent を押せるリンクにするための行き先（N1）。
// 返り値：{ goal?, parent? }（それぞれ { label, href, missing }）か、タスクのノートでなければ null。
// href は本文の [[ ]] のリンク（links.mjs の wikiLinkOf）と同じ、Vault の一番上からの /フォルダー/名前.md の形。
// 同じ項目が2つある・リンクとして読めない値の項目は入れない（今までどおりの文字の欄で出す）。
export function propLinksOf(source, ctx) {
  const { items } = parseFrontmatter(source)
  if (!isTaskItems(items)) return null
  const links = {}
  for (const key of ['goal', 'parent']) {
    const found = items.filter((item) => item.key === key)
    if (found.length !== 1) continue
    const target = propLinkTarget({ notePath: ctx?.path ?? '', key, value: found[0].value, known: ctx?.known ?? null })
    if (target) links[key] = { label: target.label, href: '/' + target.path.split('/').map(encodePathPart).join('/'), missing: !target.exists }
  }
  return links
}

export const CALLOUT_KINDS = ['note', 'tip', 'important', 'warning', 'caution']
// コールアウトの種類と、囲みの色（GitHub の5種類）。Obsidian の種類と別名（https://obsidian.md/help/callouts の Supported types）は、
// 色を増やさずに5色のどれかに寄せる（A-004 の proposals.md の9番、log-038）。important と caution は、Obsidian では tip と warning の別名だが、
// GitHub の色のままにする。ここにない種類（[!収益目標] など）は、Obsidian の公式ヘルプの「対応していない種類は note になる」に合わせて、note の色で出す（本人の決定、A-004 log-039）。
const CALLOUT_COLOR = {
  note: 'note', info: 'note', todo: 'note', quote: 'note', cite: 'note',
  tip: 'tip', hint: 'tip', abstract: 'tip', summary: 'tip', tldr: 'tip', success: 'tip', check: 'tip', done: 'tip',
  important: 'important', example: 'important',
  warning: 'warning', question: 'warning', help: 'warning', faq: 'warning', attention: 'warning',
  caution: 'caution', failure: 'caution', fail: 'caution', missing: 'caution', danger: 'caution', error: 'caution', bug: 'caution',
}
// 「> [!種類]」のあとに、たたむ印（+ か -）と題が続いてよい。たたむ印は読むだけで、いつも開いた状態で出す（たたむ動きは作っていない）。
const CALLOUT_LINE = /^\s*>\s*\[!([^\]\s]+)\][+-]?(.*)$/
const INLINE_HTML = { u: 'cm-html-u', s: 'cm-strike', kbd: 'cm-html-kbd', sub: 'cm-html-sub', sup: 'cm-html-sup', mark: 'cm-html-mark' }
const HIDE = Decoration.replace({})

// Obsidianのハイライトの6色。
const HIGHLIGHT_COLORS = [['🔴', 'red'], ['🟠', 'orange'], ['🟡', 'yellow'], ['🟢', 'green'], ['🔵', 'blue'], ['🟣', 'purple']]

// 書き換えられない表示（のぞくだけの表示と、編集できないノート）では、カーソルが見えないので、カーソルの行でも記号を出さない。
// 開いた直後の印（quiet）があるときも、まだ本人が触っていないので出さない。
function selectionToucher(state, mode, quiet = false) {
  if (mode === 'reading' || state.readOnly || quiet) return { touches: () => false, lineTouched: () => false }
  const ranges = state.selection.ranges
  return {
    touches: (from, to) => ranges.some((r) => r.from <= to && r.to >= from),
    lineTouched: (from, to = from) => {
      const start = state.doc.lineAt(from).from
      const end = state.doc.lineAt(to).to
      return ranges.some((r) => r.from <= end && r.to >= start)
    },
  }
}

export function findCallouts(state) {
  const found = []
  const tree = ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state)
  tree.iterate({
    enter(node) {
      if (node.name === 'Frontmatter' || node.name === 'FencedCode') return false
      if (node.name !== 'Blockquote') return undefined
      if (node.node.parent?.name === 'Document') {
        const match = state.doc.lineAt(node.from).text.match(CALLOUT_LINE)
        const type = match?.[1].toLowerCase()
        if (match) found.push({ from: node.from, to: node.to, type, kind: Object.hasOwn(CALLOUT_COLOR, type) ? CALLOUT_COLOR[type] : 'note', title: match[2].trim() })
      }
      return undefined
    },
  })
  return found
}

function hideRange(add, from, to) {
  if (to > from) add(from, to, HIDE)
}

function eachLine(state, from, to, fn) {
  let line = state.doc.lineAt(from)
  for (;;) {
    fn(line)
    if (line.to >= to || line.number >= state.doc.lines) break
    line = state.doc.line(line.number + 1)
  }
}

export function buildDecorations(state, { mode = 'live', propsOpen = false, busy = false, quiet = false } = {}) {
  const ctx = state.facet(noteContext)
  if (mode === 'source') return sourceDecorations(state, ctx)
  const { touches, lineTouched } = selectionToucher(state, mode, quiet)
  const reading = mode === 'reading'
  const locked = reading || state.readOnly
  const checksLocked = ctx.editable === false
  // チェックの連動（K2）。行き先がタスクのリンクと、本物のチェックボックスは、木をたどったあとで行ごとに決める
  // （同じ行では本物のチェックボックスがリンクより先に来るので、たどっている途中では、作った形の行かが分からない）。
  const taskTable = state.field(taskTableField, false) ?? null
  const tagColors = state.field(tagColorsField, false) ?? null
  // 「関連」の欄（N2b）。小窓には出さない。今のノートの中身でなければ出さない（別のノートへ移った直後に、前のタスクの欄を出さない）。
  const related = state.field(taskRelatedField, false) ?? null
  const relatedShown = related && !ctx.isTooltip && normalizeKey(related.path ?? '') === normalizeKey(ctx.path ?? '') ? related : null
  const taskLinks = []
  const taskMarkers = []
  // 脚注の中身の行（0.1.15）。行を小さく薄くし、頭の「[^1]」は、行にカーソルがなければ括弧と ^ を隠して番号だけにする。
  const footnoteLine = (from, to) => {
    addLine(doc.lineAt(from).from, 'cm-footnote-def')
    if (lineTouched(from)) return
    hideRange(add, from, from + 2)
    hideRange(add, to - 1, to)
    add(from + 2, to - 1, Decoration.mark({ class: 'cm-footnote-label' }))
  }
  const taskLocked = reading || checksLocked || typeof ctx.onTaskCheck !== 'function'
  const noteTaskLink = (node) => {
    if (!taskTable) return
    const link = taskLinkOf(doc, node, taskTable, ctx)
    if (link) taskLinks.push(link)
  }
  const ranges = []
  const add = (from, to, deco) => ranges.push(deco.range(from, to))
  const addLine = (pos, cls) => {
    const at = state.doc.lineAt(pos).from
    ranges.push(Decoration.line({ class: cls }).range(at))
  }
  const doc = state.doc
  const tree = ensureSyntaxTree(state, doc.length, 500) ?? syntaxTree(state)
  const calloutFor = new Map(findCallouts(state).map((c) => [c.from, c]))
  // ノートの一番上の段にある表（表の部品で描く表）の見分け（0.1.18）。index は何番目の表か、nth は同じ見出しの表のうち何番目か。
  // present は全部の表の見出しと nth の一覧（ほかの表の覚えた幅を使わないため。table-widths.mjs の pickTableEntry）。
  const tableKeys = []
  {
    const seen = new Map()
    for (let n = tree.topNode.firstChild; n; n = n.nextSibling) {
      if (n.name !== 'Table') continue
      const head = tableHead(doc.sliceString(doc.lineAt(n.from).from, doc.lineAt(n.to).to))
      const id = JSON.stringify(head)
      const nth = seen.get(id) ?? 0
      seen.set(id, nth + 1)
      tableKeys.push({ index: tableKeys.length, nth, head })
    }
    const present = new Set(tableKeys.map((key) => tableKey(key.head, key.nth)))
    for (const key of tableKeys) key.present = present
  }
  let tableCount = 0

  const blockSpan = (from, to) => ({ from: doc.lineAt(from).from, to: doc.lineAt(to).to })
  const linkClass = (href) => {
    if (isExternal(href)) return 'cm-link cm-link-external'
    const target = resolveHref(ctx.path, href)
    const missing = !target || (ctx.known && !/\.[a-z0-9]+$/i.test(target.path) ? true : ctx.known && target.path.endsWith('.md') && !ctx.known.has(normalizeKey(target.path)))
    return missing && target?.path !== ctx.path ? 'cm-link cm-link-missing' : 'cm-link'
  }

  tree.iterate({
    enter(node) {
      const { name, from, to } = node
      switch (name) {
        case 'Frontmatter': {
          // 「関連」の欄は、閉じの --- のすぐ後ろに置く。プロパティを文字のまま見せているとき（カーソルが中にある）も、
          // プロパティ欄を閉じているときも出したままにする（カーソルを動かすたびに本文がずれないように。設計2-4）。
          if (relatedShown && from === 0 && isTaskItems(parseFrontmatter(doc.sliceString(from, to)).items)) {
            add(to, to, Decoration.widget({ widget: new TaskRelatedWidget(relatedShown), block: true, side: 1 }))
          }
          if (touches(from, to)) {
            eachLine(state, from, to, (line) => addLine(line.from, 'cm-frontmatter-line'))
            return false
          }
          const text = doc.sliceString(from, to)
          // goal・parent の行き先は、欄を開いているときだけ解く（閉じていれば行を描かない）。
          const links = propsOpen ? propLinksOf(text, ctx) : null
          add(from, to, Decoration.replace({ widget: new FrontmatterWidget(text, propsOpen, from, { noteEditable: ctx.editable === true, viewEditable: state.facet(EditorView.editable), busy, links }), block: true }))
          return false
        }
        case 'ATXHeading1':
        case 'ATXHeading2':
        case 'ATXHeading3':
        case 'ATXHeading4':
        case 'ATXHeading5':
        case 'ATXHeading6':
          addLine(from, `cm-heading cm-h${name.slice(-1)}${headingPlace(state, from)}`)
          return undefined
        case 'SetextHeading1':
        case 'SetextHeading2':
          eachLine(state, from, to, (line) => addLine(line.from, `cm-heading cm-h${name.slice(-1)}${line.from === from ? headingPlace(state, from) : ''}`))
          return undefined
        case 'HeaderMark': {
          if (lineTouched(from)) return undefined
          const next = doc.sliceString(to, to + 1)
          hideRange(add, from, next === ' ' ? to + 1 : to)
          return undefined
        }
        case 'Emphasis':
          add(from, to, Decoration.mark({ class: 'cm-em' }))
          return undefined
        case 'StrongEmphasis':
          add(from, to, Decoration.mark({ class: 'cm-strong' }))
          return undefined
        case 'Strikethrough':
          add(from, to, Decoration.mark({ class: 'cm-strike' }))
          return undefined
        case 'Highlight': {
          // 「==🔴文字==」のように最初に色の絵文字があれば、その色にする。絵文字は書いている行でだけ見せる。
          const inner = doc.sliceString(from + 2, Math.min(to - 2, from + 6))
          const color = HIGHLIGHT_COLORS.find(([emoji]) => inner.startsWith(emoji))
          add(from, to, Decoration.mark({ class: color ? `cm-highlight cm-highlight-${color[1]}` : 'cm-highlight' }))
          if (color && !touches(from, to)) hideRange(add, from + 2, from + 2 + color[0].length)
          return undefined
        }
        case 'Tag':
          // リンクの文字の中の # は、Obsidianと同じくタグとして見せない。
          // 色を付けたタグ（M4）は cm-tag-<色> を足す。照合は tagKey で、入れ子のタグ（#仕事/会議）には #仕事 の色を引き継がない。
          if (node.node.parent?.name !== 'Link') {
            const text = doc.sliceString(from, to)
            const color = tagColorOf(tagColors, text)
            add(from, to, Decoration.mark({ class: color ? `cm-tag cm-tag-${color}` : 'cm-tag', attributes: { title: text } }))
          }
          return false
        case 'ObsidianComment':
          // のぞくだけの表示では、Obsidianの閲覧と同じく見せない。ノートの表示では薄く見せる。
          if (reading) hideRange(add, from, to)
          else add(from, to, Decoration.mark({ class: 'cm-comment' }))
          return false
        case 'ObsidianCommentBlock': {
          const span = blockSpan(from, to)
          if (reading) add(span.from, span.to, Decoration.replace({ widget: new HiddenBlockWidget(), block: true }))
          else eachLine(state, span.from, span.to, (line) => addLine(line.from, 'cm-comment-line'))
          return false
        }
        case 'InlineCode':
          add(from, to, Decoration.mark({ class: 'cm-inline-code' }))
          return undefined
        case 'EmphasisMark':
        case 'HighlightMark':
        case 'StrikethroughMark': {
          const parent = node.node.parent
          if (!touches(parent.from, parent.to)) hideRange(add, from, to)
          else add(from, to, Decoration.mark({ class: 'cm-mark' }))
          return undefined
        }
        case 'CodeMark': {
          const parent = node.node.parent
          if (parent.name === 'InlineCode') {
            if (!touches(parent.from, parent.to)) hideRange(add, from, to)
            else add(from, to, Decoration.mark({ class: 'cm-mark' }))
          }
          return undefined
        }
        case 'Escape':
          if (!touches(from, to)) hideRange(add, from, from + 1)
          return undefined
        case 'Link': {
          const marks = node.node.getChildren('LinkMark')
          const url = node.node.getChild('URL')
          if (!url || marks.length < 2) return undefined
          const href = doc.sliceString(url.from, url.to)
          const textFrom = marks[0].to
          const textTo = marks[1].from
          noteTaskLink(node)
          if (touches(from, to)) {
            add(url.from, url.to, Decoration.mark({ class: 'cm-url' }))
            return undefined
          }
          hideRange(add, from, textFrom)
          hideRange(add, textTo, to)
          if (textTo > textFrom) {
            add(textFrom, textTo, Decoration.mark({ class: linkClass(href), attributes: { 'data-href': href } }))
          }
          return undefined
        }
        case 'WikiLink': {
          noteTaskLink(node)
          if (touches(from, to)) {
            add(from, to, Decoration.mark({ class: 'cm-url' }))
            return false
          }
          add(from, to, Decoration.replace({ widget: new WikiLinkWidget(wikiLinkOf(doc.sliceString(from + 2, to - 2), ctx)) }))
          return false
        }
        case 'Image': {
          const url = node.node.getChild('URL')
          if (!url || touches(from, to)) return false
          const href = doc.sliceString(url.from, url.to)
          const marks = node.node.getChildren('LinkMark')
          const alt = marks.length >= 2 ? doc.sliceString(marks[0].to, marks[1].from) : ''
          add(from, to, Decoration.replace({ widget: new ImageWidget(href, alt, ctx) }))
          return false
        }
        // 行末のブロックの ID「^abc-1」（0.1.15）。ノートの表示では薄く小さく、のぞくだけの表示では Obsidian の閲覧と同じく見せない。
        case 'BlockId':
          if (reading) hideRange(add, from, to)
          else add(from, to, Decoration.mark({ class: 'cm-block-id' }))
          return false
        // 脚注（0.1.15）。本文の「[^1]」は小さく上付きの「1」にし、カーソルが触れていれば文字のまま。
        case 'FootnoteRef':
          if (touches(from, to)) return false
          hideRange(add, from, from + 2)
          hideRange(add, to - 1, to)
          add(from + 2, to - 1, Decoration.mark({ class: 'cm-footnote-ref', attributes: { title: doc.sliceString(from, to) } }))
          return false
        case 'FootnoteLabel':
          footnoteLine(from, to)
          return false
        // 中身が1語だけの「[^1]: 語」は、リンクの定義として読まれる。頭が [^ のものだけ、脚注の中身の行として出す。
        case 'LinkReference': {
          const label = node.node.getChild('LinkLabel')
          if (label && doc.sliceString(label.from, label.from + 2) === '[^') footnoteLine(label.from, label.to)
          return undefined
        }
        // ![[ノート]]（0.1.15）。中身は埋め込まず、[[ノート]] と同じリンクとして出す。カーソルが触れていれば文字のまま。
        case 'NoteEmbed': {
          if (touches(from, to)) {
            add(from, to, Decoration.mark({ class: 'cm-url' }))
            return false
          }
          add(from, to, Decoration.replace({ widget: new WikiLinkWidget(wikiLinkOf(doc.sliceString(from + 3, to - 2), ctx)) }))
          return false
        }
        // ![[画像.png]]。名前から画像の一覧（ctx.assets）で探した場所を渡す（一覧が変わったら描き直されるように）。
        case 'ImageEmbed': {
          if (touches(from, to)) {
            add(from, to, Decoration.mark({ class: 'cm-url' }))
            return false
          }
          const embed = imageEmbedOf(doc.sliceString(from + 3, to - 2), ctx)
          add(from, to, Decoration.replace({ widget: new ImageWidget(embed.href, embed.alt, ctx, embed) }))
          return false
        }
        case 'Autolink': {
          const url = node.node.getChild('URL')
          if (!url) return undefined
          const href = doc.sliceString(url.from, url.to)
          if (!touches(from, to)) {
            hideRange(add, from, url.from)
            hideRange(add, url.to, to)
          }
          add(url.from, url.to, Decoration.mark({ class: 'cm-link cm-link-external', attributes: { 'data-href': href } }))
          return false
        }
        case 'URL': {
          const parent = node.node.parent?.name
          if (parent === 'Link' || parent === 'Image' || parent === 'Autolink' || parent === 'LinkReference') return undefined
          const href = doc.sliceString(from, to)
          add(from, to, Decoration.mark({ class: 'cm-link cm-link-external', attributes: { 'data-href': href } }))
          return undefined
        }
        case 'Blockquote': {
          const callout = calloutFor.get(from)
          eachLine(state, from, to, (line) => {
            if (!callout) {
              addLine(line.from, 'cm-quote')
              return
            }
            const first = line.from === doc.lineAt(from).from
            const last = line.to >= to
            addLine(
              line.from,
              `cm-callout cm-callout-${callout.kind}${first ? ' cm-callout-first' : ''}${last ? ' cm-callout-last' : ''}`,
            )
          })
          if (callout && !lineTouched(from)) {
            const line = doc.lineAt(from)
            add(line.from, line.to, Decoration.replace({ widget: new CalloutTitleWidget(callout.kind, callout.type, callout.title, ctx) }))
          }
          return undefined
        }
        case 'QuoteMark': {
          if (lineTouched(from)) return undefined
          const line = doc.lineAt(from)
          const callout = [...calloutFor.values()].find((c) => c.from === line.from)
          if (callout) return undefined
          hideRange(add, from, doc.sliceString(to, to + 1) === ' ' ? to + 1 : to)
          return undefined
        }
        case 'ListMark': {
          const item = node.node.parent
          const task = item?.getChild('Task')
          const marker = task?.getChild('TaskMarker')
          if (marker) {
            if (!touches(from, marker.to)) hideRange(add, from, marker.from)
            return undefined
          }
          // 「- [/] 」（途中）と「- [-] 」（取りやめ）は、見せるだけの箱にする（0.1.15）。取りやめは行の文字に取り消し線。
          const status = taskStatusAfter(doc, to)
          if (status) {
            if (!touches(from, status.to)) hideRange(add, from, status.from)
            if (!touches(status.from, status.to)) add(status.from, status.to, Decoration.replace({ widget: new TaskStatusWidget(status.kind) }))
            if (status.kind === 'cancelled' && status.lineTo > status.to + 1) add(status.to + 1, status.lineTo, Decoration.mark({ class: 'cm-task-cancelled' }))
            return undefined
          }
          if (item?.parent?.name === 'BulletList') {
            if (!lineTouched(from)) add(from, to, Decoration.replace({ widget: new BulletWidget(listDepth(item)) }))
          } else {
            add(from, to, Decoration.mark({ class: 'cm-list-number' }))
          }
          return undefined
        }
        case 'TaskMarker':
          // 作った形の行（K2）では隠すので、出すかは木をたどったあとで決める。
          taskMarkers.push({ from, to, parentTo: node.node.parent?.to ?? to, lineFrom: doc.lineAt(from).from })
          return undefined
        case 'HorizontalRule':
          if (!lineTouched(from)) {
            addLine(from, 'cm-hr')
            hideRange(add, from, to)
          }
          return false
        case 'FencedCode': {
          const span = blockSpan(from, to)
          const info = node.node.getChild('CodeInfo')
          const lang = info ? doc.sliceString(info.from, info.to).trim().toLowerCase() : ''
          if (lang === 'mermaid' && !touches(span.from, span.to) && !ctx.isTooltip) {
            const text = node.node.getChild('CodeText')
            const source = text ? doc.sliceString(text.from, text.to) : ''
            add(span.from, span.to, Decoration.replace({ widget: new MermaidWidget(source), block: true }))
            return false
          }
          const polaris = state.field(polarisField, false) ?? null
          if (polaris && !touches(span.from, span.to) && !ctx.isTooltip && isTodayFence(doc, node.node)) {
            add(span.from, span.to, Decoration.replace({ widget: polarisWidget(polaris.view, ctx), block: true }))
            return false
          }
          const open = touches(span.from, span.to)
          const firstLine = doc.lineAt(span.from).number
          const lastLine = doc.lineAt(span.to).number
          eachLine(state, span.from, span.to, (line) => {
            let cls = 'cm-codeblock'
            if (line.number === firstLine) cls += ' cm-codeblock-first'
            if (line.number === lastLine) cls += ' cm-codeblock-last'
            addLine(line.from, cls)
            if (!open && (line.number === firstLine || (line.number === lastLine && lastLine !== firstLine))) {
              hideRange(add, line.from, line.to)
            }
          })
          if (codeCopyOn(ctx)) addCodeCopy(span.from, add, addLine)
          return false
        }
        case 'CodeBlock':
          eachLine(state, from, to, (line) => addLine(line.from, 'cm-codeblock'))
          return false
        case 'Table': {
          const span = blockSpan(from, to)
          // 列の幅を覚える表の見分け（上の tableKeys。0.1.18）。文字のまま見せている表も数える（カーソルを入れても番号がずれないように）。
          const key = node.node.parent?.name === 'Document' ? tableKeys[tableCount++] : null
          if (touches(span.from, span.to)) {
            eachLine(state, span.from, span.to, (line) => addLine(line.from, 'cm-table-source'))
            return false
          }
          // 引用や箇条書きの中の表は、行頭の記号を表の操作で壊さないよう文字のまま見せる。
          if (node.node.parent?.name !== 'Document') {
            eachLine(state, span.from, span.to, (line) => addLine(line.from, 'cm-table-source'))
            return undefined
          }
          const widget = new TableWidget(doc.sliceString(span.from, span.to), ctx, locked, key)
          add(span.from, span.to, Decoration.replace({ widget, block: true }))
          return false
        }
        case 'MathBlock': {
          const span = blockSpan(from, to)
          if (touches(span.from, span.to)) return false
          const source = doc.sliceString(from, to).trim().replace(/^\$\$/, '').replace(/\$\$$/, '')
          add(span.from, span.to, Decoration.replace({ widget: new MathWidget(source, true), block: true }))
          return false
        }
        case 'InlineMath': {
          if (touches(from, to)) return false
          add(from, to, Decoration.replace({ widget: new MathWidget(doc.sliceString(from + 1, to - 1), false) }))
          return false
        }
        case 'Comment':
          if (reading) hideRange(add, from, to)
          else add(from, to, Decoration.mark({ class: 'cm-comment' }))
          return false
        case 'CommentBlock': {
          const span = blockSpan(from, to)
          if (reading) add(span.from, span.to, Decoration.replace({ widget: new HiddenBlockWidget(), block: true }))
          else eachLine(state, span.from, span.to, (line) => addLine(line.from, 'cm-comment-line'))
          return false
        }
        case 'HTMLTag':
          decorateInlineHtml(node, doc, touches, add)
          return false
        case 'HTMLBlock':
          eachLine(state, from, to, (line) => addLine(line.from, 'cm-html-block'))
          return false
        default:
          return undefined
      }
    },
  })

  addPolarisFrame(state, tree, ctx, add)
  decorateTaskChecks(state, { taskLinks, taskMarkers, touches, add, checksLocked, taskLocked })
  addIndentGuides(state, add)
  // 「a. 」「b. 」の英字の項目（alpha-list.mjs）。記号を番号と同じ色にし、字下げの線を付ける。
  for (const item of alphaItemsIn(state)) {
    add(item.markFrom, item.markTo, Decoration.mark({ class: 'cm-list-number' }))
    if (item.indent) add(item.line.from + item.quote.length, item.markFrom, Decoration.mark({ class: 'cm-indent-guide' }))
  }
  return Decoration.set(ranges, true)
}

// 箇条書きの記号のすぐあとの「[/]」か「[-]」（0.1.15。Obsidian の途中と取りやめ）。Markdown の読み取りではタスクにならないので、行の文字で見る。
// markTo は記号の終わり。あれば { from, to, kind: 'progress' | 'cancelled', lineTo }、なければ null。
const TASK_STATUS = /^[ \t]+\[([/-])\](?=[ \t]|$)/
function taskStatusAfter(doc, markTo) {
  const line = doc.lineAt(markTo)
  const match = doc.sliceString(markTo, line.to).match(TASK_STATUS)
  if (!match) return null
  const from = markTo + match[0].length - 3
  return { from, to: from + 3, kind: match[1] === '/' ? 'progress' : 'cancelled', lineTo: line.to }
}

// 本物のチェックボックス（- [ ] 〜）。0.1.4 と同じ見せ方。
function addCheckbox(doc, marker, touches, add, checksLocked) {
  const { from, to, parentTo } = marker
  const checked = /x/i.test(doc.sliceString(from, to))
  const textFrom = Math.min(to + 1, parentTo)
  if (checked && parentTo > textFrom) add(textFrom, parentTo, Decoration.mark({ class: 'cm-task-done' }))
  if (!touches(from, to)) add(from, to, Decoration.replace({ widget: new CheckboxWidget(checked, from, checksLocked) }))
}

// 行の頭（引用の >・字下げ・箇条書きの記号のあと）。作った形の行で、本物のチェックボックスがないときに、タスクのチェックボックスを出す位置。
const LINE_HEAD = /^((?:[\t ]*>[\t ]?)*)([\t ]*)((?:[-*+]|\d{1,9}[.)])[\t ]+)?/

// チェックボックスを押したときは、そのとき開いているノートの noteContext の onTaskCheck(path, done) を呼ぶ（つなぐのは main.mjs。K3）。
// 部品には関数を持たせず、押したときに読む（ノートの情報を作り直しても、部品を作り直さなくてよいように）。
function askTaskCheck(view, path, done) {
  const handler = view.state.facet(noteContext).onTaskCheck
  if (typeof handler === 'function') handler(path, done)
}

// コードのかたまり（``` か ~~~ で囲んだもの）の右上のコピーのボタン（0.1.7、BL-030）。
// 編集の表示とソースの表示の両方に、いつも出す（本人の決定、A-004 log-019）。押すと noteContext の onCodeCopy(中身) を呼ぶ（つなぐのは main.mjs）。
// onCodeCopy のない状態（リンクに乗せたときの小窓、チャット欄、テスト）では出さない。編集の表示で図にした mermaid と、字下げのコードには出さない。
const CODE_COPY = Decoration.widget({ widget: new CodeCopyWidget(askCodeCopy), side: -1 })
const codeCopyOn = (ctx) => typeof ctx.onCodeCopy === 'function'

// ボタンは、かたまりの最初の行（``` の行）の頭に置き、CSS でその行の右上に出す。
function addCodeCopy(lineFrom, add, addLine) {
  addLine(lineFrom, 'cm-code-copy-line')
  add(lineFrom, lineFrom, CODE_COPY)
}

// ソースの表示の飾りは、コピーのボタンだけ。
function sourceDecorations(state, ctx) {
  if (!codeCopyOn(ctx)) return Decoration.none
  const ranges = []
  const add = (from, to, deco) => ranges.push(deco.range(from, to))
  const addLine = (pos, cls) => ranges.push(Decoration.line({ class: cls }).range(state.doc.lineAt(pos).from))
  const tree = ensureSyntaxTree(state, state.doc.length, 500) ?? syntaxTree(state)
  tree.iterate({
    enter(node) {
      if (node.name === 'FencedCode') {
        addCodeCopy(state.doc.lineAt(node.from).from, add, addLine)
        return false
      }
      return node.name === 'Paragraph' || node.name === 'Frontmatter' ? false : undefined
    },
  })
  return Decoration.set(ranges, true)
}

// Option+Enter（Obsidian の editor:follow-link）で開くリンク。pos（カーソル）のあるリンクの行き先を、編集の表示で押せるリンク（上の Link・WikiLink・Autolink・URL）と同じ決め方で返す。
// 開けない（Vault の外の [[ ]]、エディターで開けないファイル）・リンクがないときは null。
export function hrefAt(state, pos) {
  const doc = state.doc
  const tree = ensureSyntaxTree(state, Math.min(doc.length, pos + 1), 200) ?? syntaxTree(state)
  for (const side of [1, -1]) {
    for (let node = tree.resolveInner(pos, side); node; node = node.parent) {
      if (node.name === 'Link') {
        const url = node.getChild('URL')
        if (!url || node.getChildren('LinkMark').length < 2) return null
        return doc.sliceString(url.from, url.to)
      }
      if (node.name === 'WikiLink') return wikiLinkOf(doc.sliceString(node.from + 2, node.to - 2), state.facet(noteContext))?.href ?? null
      if (node.name === 'NoteEmbed') return wikiLinkOf(doc.sliceString(node.from + 3, node.to - 2), state.facet(noteContext))?.href ?? null
      if (node.name === 'Autolink') {
        const url = node.getChild('URL')
        return url ? doc.sliceString(url.from, url.to) : null
      }
      if (node.name === 'URL') {
        const parent = node.parent?.name
        if (parent === 'Link' || parent === 'Autolink') continue
        if (parent === 'Image' || parent === 'LinkReference') return null
        return doc.sliceString(node.from, node.to)
      }
      if (node.name === 'Image') return null
    }
  }
  return null
}

// pos の行で始まるコードのかたまりの中身。囲みの ``` の行は入れない。引用の > や箇条書きの字下げは外す（Markdown の読み取りが外した中身をつなぐ）。
// 一番外のかたまりの ``` の前に空白があれば、中の各行の頭から、その数までの空白を外す（CommonMark と同じ）。見つからなければ null。
export function codeBlockText(state, pos) {
  const doc = state.doc
  const line = doc.lineAt(pos)
  const tree = ensureSyntaxTree(state, doc.length, 500) ?? syntaxTree(state)
  let block = null
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (block) return false
      if (node.name !== 'FencedCode') return undefined
      if (node.from >= line.from) block = node.node
      return undefined
    },
  })
  if (!block) return null
  const text = block.getChildren('CodeText').map((part) => doc.sliceString(part.from, part.to)).join('')
  const indent = block.parent?.name === 'Document' ? block.from - line.from : 0
  if (indent <= 0) return text
  const strip = new RegExp(`^ {0,${indent}}`)
  return text.split('\n').map((row) => row.replace(strip, '')).join('\n')
}

// コピーのボタンを押したとき。そのときのノートの onCodeCopy に、ボタンのある行のかたまりの中身を渡す。
export function askCodeCopy(view, pos) {
  const handler = view.state.facet(noteContext).onCodeCopy
  if (typeof handler !== 'function') return
  const text = codeBlockText(view.state, pos)
  if (text !== null) handler(text)
}

// Link か WikiLink の node が、チェックの連動で見るリンク（行き先が表のタスクか、表示名が →Task か →タスク）なら、その中身。そうでなければ null。
// 外への URL、読めない [[ ]]、埋め込み（![[…]]）、表のマスの中（引用や箇条書きの中の表は、文字のまま見せるので木をたどる）は見ない。
function taskLinkOf(doc, node, taskTable, ctx) {
  let ref = null
  let label = ''
  if (node.name === 'Link') {
    const marks = node.node.getChildren('LinkMark')
    const url = node.node.getChild('URL')
    if (!url || marks.length < 2) return null
    const href = doc.sliceString(url.from, url.to)
    if (isExternal(href)) return null
    ref = { href }
    label = doc.sliceString(marks[0].to, marks[1].from)
  } else if (node.name === 'WikiLink') {
    if (doc.sliceString(node.from - 1, node.from) === '!') return null
    const parsed = parseWikiLink(doc.sliceString(node.from + 2, node.to - 2))
    if (!parsed) return null
    ref = { wiki: parsed.file }
    label = parsed.alias
  } else {
    return null
  }
  let heading = false
  for (let up = node.node.parent; up; up = up.parent) {
    if (up.name === 'Table') return null
    if (/^(?:ATX|Setext)Heading/.test(up.name)) heading = true
  }
  const task = taskOfLink(taskTable, ctx.path, ref, ctx.known ?? null)
  const alias = isTaskLinkLabel(label)
  if (!task && !alias) return null
  return { from: node.from, to: node.to, lineFrom: doc.lineAt(node.from).from, task, alias, heading }
}

// 作った形の行の決め方（下の decorateTaskChecks）。行のリンクのうち、表示名が →Task か →タスク のものがちょうど1つで、見出しでなく、行き先が表のタスク。
function lineTaskLink(links, tableLoaded = true) {
  const aliases = links.filter((link) => link.alias)
  if (aliases.length !== 1 || aliases[0].heading) return null
  return aliases[0].task || !tableLoaded ? aliases[0] : null
}

// line（state.doc.line の行）が「タスクにする」で作った形の行か。編集の表示で、行の頭にタスクの箱を出す行（decorateTaskChecks と同じ決め方）。
// Cmd+L とチェックのボタンは、この行を書き換えない。タスクの完了は、行の頭の箱を押して変える（0.1.7、本人の決定 A-004 log-020）。
// 照合の表をまだ読めていないときは、行き先がタスクかを確かめられないので、→Task か →タスク のリンクが1つある行を作った形の行とみなす（書き換えないほうに倒す）。
// 構文の木を行まで読めていないときも、リンクを見分けられないので、→Task か →タスク の文字がある行を作った形の行とみなす。
export function madeTaskLine(state, line) {
  const doc = state.doc
  const taskTable = state.field(taskTableField, false) ?? null
  const ctx = state.facet(noteContext)
  const tree = ensureSyntaxTree(state, line.to, 200)
  if (!tree) return TASK_LINK_LABELS.some((text) => line.text.includes(text))
  const links = []
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(node) {
      if (node.name !== 'Link' && node.name !== 'WikiLink') return undefined
      const link = taskLinkOf(doc, node, taskTable, ctx)
      if (link) links.push(link)
      return false
    },
  })
  return lineTaskLink(links, taskTable !== null) !== null
}

// チェックの連動（エイリアス型、K2・L）。行き先がタスクのリンクを、タスクの状態どおりのチェックボックスとして出す。出し方は2つ（設計13）。
// - 作った形の行（表示名が →Task か →タスク のリンクがちょうど1つあり、その行き先が表のタスク。見出しは除く）：行の頭に出し、完了なら行に取り消し線。
//   行の本物のチェックボックス（0.1.4 の行）は隠し、その [x] による取り消し線も付けない。カーソルが本物の [ ] に触れているときは、
//   [ ] の文字を見せたまま、その前にタスクのチェックボックスを出す。
// - それ以外のタスクへのリンク：リンクの前に小さなチェックボックスを出すだけ。行の取り消し線も本物のチェックボックスも、今のまま。
// どちらも、カーソルが行にあっても出したまま。ファイルの文字は変えない。
function decorateTaskChecks(state, { taskLinks, taskMarkers, touches, add, checksLocked, taskLocked }) {
  const doc = state.doc
  const widget = (task, inline) => new TaskAliasWidget({ path: task.path, title: plainTitle(task.title), done: task.done, locked: taskLocked, inline, onCheck: askTaskCheck })
  const byLine = new Map()
  for (const link of taskLinks) {
    if (!byLine.has(link.lineFrom)) byLine.set(link.lineFrom, [])
    byLine.get(link.lineFrom).push(link)
  }
  const lineLink = new Map()
  for (const [lineFrom, links] of byLine) {
    const link = lineTaskLink(links)
    if (link) lineLink.set(lineFrom, link)
  }
  const marked = new Map()
  for (const marker of taskMarkers) {
    const link = lineLink.get(marker.lineFrom)
    if (!link || marked.has(marker.lineFrom)) {
      addCheckbox(doc, marker, touches, add, checksLocked)
      continue
    }
    marked.set(marker.lineFrom, marker)
    if (!touches(marker.from, marker.to)) add(marker.from, marker.to, Decoration.replace({ widget: widget(link.task, false) }))
    else add(marker.from, marker.from, Decoration.widget({ widget: widget(link.task, false), side: -1 }))
  }
  for (const [lineFrom, link] of lineLink) {
    const line = doc.lineAt(lineFrom)
    const marker = marked.get(lineFrom)
    let textFrom
    if (marker) {
      textFrom = Math.min(marker.to + 1, line.to)
    } else {
      textFrom = line.from + line.text.match(LINE_HEAD)[0].length
      add(textFrom, textFrom, Decoration.widget({ widget: widget(link.task, false), side: -1 }))
    }
    if (link.task.done && line.to > textFrom) add(textFrom, line.to, Decoration.mark({ class: 'cm-task-done' }))
  }
  for (const link of taskLinks) {
    if (!link.task || lineLink.get(link.lineFrom) === link) continue
    add(link.from, link.from, Decoration.widget({ widget: widget(link.task, true), side: -1 }))
  }
}

function decorateInlineHtml(node, doc, touches, add) {
  const text = doc.sliceString(node.from, node.to)
  if (/^<br\s*\/?>$/i.test(text)) {
    if (!touches(node.from, node.to)) add(node.from, node.to, Decoration.replace({ widget: new LineBreakWidget() }))
    return
  }
  const open = text.match(/^<([a-z]+)(\s[^>]*)?>$/i)
  if (!open) return
  const cls = INLINE_HTML[open[1].toLowerCase()]
  if (!cls) return
  const closing = `</${open[1].toLowerCase()}>`
  const line = doc.lineAt(node.from)
  const rest = doc.sliceString(node.to, line.to)
  const at = rest.toLowerCase().indexOf(closing)
  if (at < 0) return
  const closeFrom = node.to + at
  const closeTo = closeFrom + closing.length
  if (touches(node.from, closeTo)) return
  hideRange(add, node.from, node.to)
  hideRange(add, closeFrom, closeTo)
  if (closeFrom > node.to) add(node.to, closeFrom, Decoration.mark({ class: cls }))
}

// ノートの先頭（前にあるのが空行と frontmatter だけ）かどうか。先頭の見出しには上の余白を付けない（Obsidianの閲覧の表示と同じ）。
export function atNoteStart(state, pos) {
  let start = 0
  const first = syntaxTree(state).topNode.firstChild
  if (first?.name === 'Frontmatter' && first.from === 0) start = first.to
  // 先頭から順に見て、空白以外が出たところで止める（長いノートで毎回全部を切り出さない）。
  for (const iter = state.doc.iterRange(start, pos); !iter.next().done; ) {
    if (iter.value.trim() !== '') return false
  }
  return true
}

// 見出しの上の余白を決めるための印。ノートの先頭なら cm-heading-first（余白なし）。ほかの見出しには印を付けない（上の余白はどれも16px）。
// 0.1.5 までは、段落・箇条書き・コード・表のあとの見出しに cm-heading-after-block を付けて40px空けていたが、
// ノートに書いた空の行と重なって空きすぎたので、0.1.6 でやめた（style.css の見出しのコメント）。
export function headingPlace(state, pos) {
  return atNoteStart(state, pos) ? ' cm-heading-first' : ''
}

// 箇条書き・番号付きの入れ子の深さ（いちばん外が1）。番号付きの下の箇条書きも1段深く数える（HTML の ol の中の ul と同じ）。
// 英字の項目（「a. 」、alpha-list.mjs）は入れ物の木を持たないので、項目そのものを1段と数える。
function listDepth(item) {
  let depth = 0
  for (let node = item?.parent; node; node = node.parent) {
    if (node.name === 'BulletList' || node.name === 'OrderedList' || node.name === 'AlphaItem') depth += 1
  }
  return depth
}

function addIndentGuides(state, add) {
  const lines = state.doc.lines
  if (lines > 20000) return
  for (let n = 1; n <= lines; n++) {
    const line = state.doc.line(n)
    const match = line.text.match(/^([\t ]+)(?:[-*+]|\d+[.)])\s/)
    if (match) add(line.from, line.from + match[1].length, Decoration.mark({ class: 'cm-indent-guide' }))
  }
}

export const previewField = StateField.define({
  create(state) {
    // 印（quiet）は、ノートを開いたあとに setCursorQuiet で付ける。ここで付けると、カーソルの行を見せたい場面（小窓など）でも隠れるため。
    return { deco: buildDecorations(state, { mode: 'live' }), mode: 'live', composing: false, propsOpen: false, busy: false, quiet: false }
  },
  update(value, tr) {
    let { mode, composing, propsOpen, busy } = value
    const quiet = quietAfter(value.quiet, tr)
    let changed = quiet !== value.quiet
    for (const effect of tr.effects) {
      if (effect.is(setMode)) {
        mode = effect.value
        changed = true
      } else if (effect.is(setComposing)) {
        composing = effect.value
        changed = true
      } else if (effect.is(togglePropsPanel)) {
        propsOpen = effect.value ?? !propsOpen
        changed = true
      } else if (effect.is(setNoteBusy)) {
        busy = effect.value === true
        changed = true
      }
    }
    // タスクの照合の表が入れ替わったとき（taskTableField は、見た目が同じ表なら入れ替えない）。
    if (tr.startState.field(taskTableField, false) !== tr.state.field(taskTableField, false)) changed = true
    // 「関連」の欄の中身が入れ替わったとき（taskRelatedField は、同じ中身なら入れ替えない）。
    if (tr.startState.field(taskRelatedField, false) !== tr.state.field(taskRelatedField, false)) changed = true
    // タグの色の表が入れ替わったとき（tagColorsField は、同じ中身なら入れ替えない。M4）。
    if (tr.startState.field(tagColorsField, false) !== tr.state.field(tagColorsField, false)) changed = true
    // Polaris Planner の答えが入れ替わったとき（polarisField は、同じ中身なら入れ替えない）。
    if (tr.startState.field(polarisField, false) !== tr.state.field(polarisField, false)) changed = true
    // 日本語の変換中は表示を切り替えない。変換が終わってからまとめて直す。
    // 印は変換中も覚えておく（開いてすぐ日本語を打ったときに、印が残ったままにならないように）。
    if (composing) return { ...value, composing, mode, propsOpen, busy, quiet, deco: value.deco.map(tr.changes) }
    if (changed || tr.docChanged || tr.selection) {
      return { deco: buildDecorations(tr.state, { mode, propsOpen, busy, quiet }), mode, composing, propsOpen, busy, quiet }
    }
    return value
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.deco),
})

export function hiddenRanges(state) {
  const set = state.field(previewField).deco
  const hidden = []
  set.between(0, state.doc.length, (from, to, deco) => {
    if (deco.spec.widget === undefined && to > from && deco.point) hidden.push(state.doc.sliceString(from, to))
  })
  return hidden
}
