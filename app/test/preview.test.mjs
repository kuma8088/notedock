import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { syntaxTree } from '@codemirror/language'
import { EditorState, EditorSelection } from '@codemirror/state'

import { headingsOf, linkCompletion } from '../src/complete.mjs'
import { relativeHref, resolveHref, slugify } from '../src/links.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { editableExtensions } from '../src/modes.mjs'
import { askCodeCopy, atNoteStart, codeBlockText, findCallouts, headingPlace, hiddenRanges, noteContext, noteMode, previewField, propLinksOf, setComposing, setMode, setNoteBusy, setTaskRelated, setTaskTable, taskRelatedField, taskTableField, togglePropsPanel } from '../src/preview.mjs'
import { relatedView } from '../src/task-related.mjs'
import { setTagColors, tagColorsField } from '../src/preview.mjs'
import { tagColorTable } from '../src/tag-colors.mjs'
import { buildTaskTable, withTaskStatus } from '../src/task-check.mjs'
import { addColumn, addRow, deleteRow, parseTable, replaceCell, setAlign, sortRows, splitRow } from '../src/table-model.mjs'
import { CalloutTitleWidget, CheckboxWidget, CodeCopyWidget, FrontmatterWidget, TaskAliasWidget, TaskRelatedWidget, TableWidget, cleanCss, hasExternalRef, imagePlan, isExternalHref, keepHref, samePropLinks } from '../src/widgets.mjs'
import { deleteProperty, inferType, parseFrontmatter, renameProperty, setProperty } from '../src/yaml-lite.mjs'
import { parsed } from './parsed.mjs'

function make(doc, cursor = doc.length) {
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of({ path: 'a/b.md', known: new Set(['a/c.md']) }), previewField],
  }))
}

test('太字の記号はふだん隠れ、カーソルが入ると見える', () => {
  const text = '前の文\n\n**太字** です'
  const away = make(text, 0)
  assert.deepEqual(hiddenRanges(away), ['**', '**'])
  const inside = make(text, text.indexOf('太字') + 1)
  assert.deepEqual(hiddenRanges(inside), [])
})

test('見出しの記号はカーソルの行だけ見える', () => {
  const text = '# 見出し\n\n本文'
  assert.deepEqual(hiddenRanges(make(text, text.length)), ['# '])
  assert.deepEqual(hiddenRanges(make(text, 2)), [])
})

test('変換中は隠す範囲を更新しない', () => {
  const text = '**太字** です\n\n次の行'
  let state = make(text, text.length)
  const before = hiddenRanges(state)
  state = state.update({ effects: setComposing.of(true) }).state
  state = state.update({ selection: { anchor: 3 } }).state
  assert.deepEqual(hiddenRanges(state), before, '変換中はカーソルが動いても変えない')
  state = state.update({ effects: setComposing.of(false) }).state
  assert.deepEqual(hiddenRanges(state), [], '変換が終わると直す')
})

test('Obsidianのハイライトは記号を隠し、コメントとタグは編集中はそのまま見せる', () => {
  const text = '==b== %%c%% #tag ^id\n\n次'
  assert.deepEqual(hiddenRanges(make(text, text.length)), ['==', '=='])
})

test('コールアウトは GitHub の5種類と Obsidian の種類・別名を見つけ、色は5色のどれかにする', () => {
  const kindOf = (line) => findCallouts(make(`${line}\n> 本文\n\n次`)).map((c) => c.kind)
  const expected = {
    NOTE: 'note', TIP: 'tip', IMPORTANT: 'important', WARNING: 'warning', CAUTION: 'caution', note: 'note',
    info: 'note', todo: 'note', quote: 'note', cite: 'note',
    abstract: 'tip', summary: 'tip', tldr: 'tip', hint: 'tip', success: 'tip', check: 'tip', done: 'tip',
    example: 'important',
    question: 'warning', help: 'warning', faq: 'warning', attention: 'warning',
    failure: 'caution', fail: 'caution', missing: 'caution', danger: 'caution', error: 'caution', bug: 'caution',
    INFO: 'note', Bug: 'caution',
  }
  for (const [type, kind] of Object.entries(expected)) {
    assert.deepEqual(kindOf(`> [!${type}]`), [kind], type)
  }
  assert.equal(findCallouts(make('```\n> [!NOTE]\n```\n')).length, 0)
})

test('Obsidian にない種類のコールアウトは note の囲みにし、種類の名前は書いたまま持つ。種類として読めない行は引用のまま', () => {
  for (const line of ['> [!収益目標]', '> [!foo] 題', '> [!FOO]-']) {
    const [c] = findCallouts(make(`${line}\n> 本文`))
    assert.equal(c?.kind, 'note', line)
    assert.equal(c.type, line.match(/\[!([^\]]+)\]/)[1].toLowerCase(), line)
  }
  for (const line of ['> [!]', '> [!Q. いちばん大事なこと]', '> [! 空白]']) {
    assert.equal(findCallouts(make(`${line}\n> 本文`)).length, 0, line)
  }
})

test('コールアウトの題とたたむ印を読む。たたむ印は読むだけで、題には入れない', () => {
  const first = (line) => {
    const [c] = findCallouts(make(`${line}\n> 本文\n\n次`))
    return c && { type: c.type, kind: c.kind, title: c.title }
  }
  assert.deepEqual(first('> [!tip] 題つきの tip'), { type: 'tip', kind: 'tip', title: '題つきの tip' })
  assert.deepEqual(first('> [!note]-'), { type: 'note', kind: 'note', title: '' })
  assert.deepEqual(first('> [!note]+'), { type: 'note', kind: 'note', title: '' })
  assert.deepEqual(first('> [!FAQ]- たためる？  '), { type: 'faq', kind: 'warning', title: 'たためる？' })
  assert.deepEqual(first('> [!NOTE]  '), { type: 'note', kind: 'note', title: '' })
  assert.deepEqual(first('>[!info]題'), { type: 'info', kind: 'note', title: '題' })
  // 題だけで中身のない1行のコールアウトも囲みにする。
  const [only] = findCallouts(make('> [!tip] 題だけ\n\n次'))
  assert.equal(only.title, '題だけ')
})

test('コールアウトの1行目は、題があれば題を、なければ種類の名前を出す部品になる', () => {
  const titleOf = (text) => {
    const state = make(text, text.length)
    const found = []
    state.field(previewField).deco.between(0, state.doc.length, (from, to, value) => {
      if (value.spec.widget instanceof CalloutTitleWidget) found.push(value.spec.widget)
    })
    return found
  }
  const [titled] = titleOf('> [!tip]- 題つき **太字**\n> 中身\n\n次')
  assert.equal(titled.kind, 'tip')
  assert.equal(titled.title, '題つき **太字**')
  const [plain] = titleOf('> [!info]\n> 中身\n\n次')
  assert.equal(plain.kind, 'note')
  assert.equal(plain.type, 'info')
  assert.equal(plain.title, '')
  // 題を書き換えたら、部品を作り直す（同じとみなさない）。
  const [renamed] = titleOf('> [!tip]- 別の題\n> 中身\n\n次')
  assert.equal(titled.eq(renamed), false)
  const [same] = titleOf('> [!tip]- 題つき **太字**\n> 中身\n\n次')
  assert.equal(titled.eq(same), true)
  // 種類を変えたら、色が同じでも作り直す（出す名前が変わる）。
  const [todo] = titleOf('> [!todo]\n> 中身\n\n次')
  assert.equal(plain.eq(todo), false)
})

// 画面の要素の代わり。押したときの動きを呼べるよう、addEventListener で渡された関数を覚える。
class ListenElement {
  constructor(tag) {
    this.tag = tag
    this.children = []
    this.listeners = {}
  }
  setAttribute() {}
  append(...items) {
    this.children.push(...items)
  }
  addEventListener(type, fn) {
    this.listeners[type] = fn
  }
  get textContent() {
    return this.children.map((child) => (typeof child === 'string' ? child : child.textContent)).join('')
  }
}

function calloutTitleNode(text, pressed = {}) {
  const saved = globalThis.document
  globalThis.document = { createElement: (tag) => new ListenElement(tag) }
  try {
    const state = make(text, text.length)
    let widget = null
    state.field(previewField).deco.between(0, state.doc.length, (from, to, value) => {
      if (value.spec.widget instanceof CalloutTitleWidget) widget = value.spec.widget
    })
    const dispatched = []
    const view = { state, dispatch: (spec) => dispatched.push(spec), posAtDOM: () => 0, focus() { dispatched.push('focus') } }
    const node = widget.toDOM(view)
    const event = { button: 0, target: { closest: () => null }, prevented: false, preventDefault() { this.prevented = true }, ...pressed }
    return { node, event, dispatched }
  } finally {
    globalThis.document = saved
  }
}

test('Obsidian にない種類のコールアウトは、種類の名前をそのまま題の札に出す', () => {
  const { node } = calloutTitleNode('> [!収益目標]\n> 中身\n\n次')
  assert.equal(node.textContent, 'ℹ 収益目標')
  const known = calloutTitleNode('> [!info]\n> 中身\n\n次').node
  assert.equal(known.textContent, 'ℹ Info')
})

test('コールアウトの題を押すと、カーソルを題の行の終わりに置く。リンクを押したときと、右ボタンは何もしない', () => {
  const { node, event, dispatched } = calloutTitleNode('> [!tip] 題の文字\n> 中身\n\n次')
  node.listeners.mousedown(event)
  assert.equal(event.prevented, true)
  assert.deepEqual(dispatched, [{ selection: { anchor: '> [!tip] 題の文字'.length } }, 'focus'])
  const link = calloutTitleNode('> [!tip] [[あ]]\n> 中身\n\n次', { target: { closest: () => ({}) } })
  link.node.listeners.mousedown(link.event)
  assert.deepEqual(link.dispatched, [])
  const right = calloutTitleNode('> [!tip] 題\n> 中身\n\n次', { button: 2 })
  right.node.listeners.mousedown(right.event)
  assert.deepEqual(right.dispatched, [])
})

test('どの表示でも文書の文字は変わらない', () => {
  const text = '---\na: 1\n---\n# 見出し\n\n- [ ] 項目\n\n| a | b |\n| - | - |\n| 1 | 2 |\n'
  let state = make(text)
  for (const mode of ['reading', 'source', 'live']) {
    state = state.update({ effects: setMode.of(mode) }).state
    assert.equal(state.doc.toString(), text)
  }
  assert.equal(state.field(previewField).mode, 'live')
})

test('ソース表示では何も隠さない', () => {
  let state = make('# 見出し\n\n**太字**\n', 0)
  state = state.update({ effects: setMode.of('source') }).state
  assert.equal(state.field(previewField).deco.size, 0)
})

test('のぞくだけの表示（reading。リンクの小窓とチャット欄の返事）では、カーソルがあっても隠す', () => {
  const text = '**太字** です'
  let state = make(text, 3)
  assert.deepEqual(hiddenRanges(state), [])
  state = state.update({ effects: setMode.of('reading') }).state
  assert.deepEqual(hiddenRanges(state), ['**', '**'])
})

test('編集できないノート（読み取り専用）は編集の表示でも、カーソルの行の記号を出さない', () => {
  const text = '# 見出し\n\n**太字** です'
  const at = text.indexOf('太字')
  const editableState = make(text, at)
  assert.deepEqual(hiddenRanges(editableState), ['# '])
  const locked = parsed(EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(at),
    extensions: [noteMarkdown(), noteContext.of({ path: 'a/b.md', known: new Set(), editable: false }), previewField, EditorState.readOnly.of(true)],
  }))
  assert.deepEqual(hiddenRanges(locked), ['# ', '**', '**'])
})

test('ノートの表示は live と source の2つ。ほかの値（前の版の reading など）は live にする', () => {
  assert.equal(noteMode('source'), 'source')
  for (const value of ['live', 'reading', '', undefined, null, 'Source', 'preview']) assert.equal(noteMode(value), 'live', String(value))
})

test('先頭のYAMLは見出しや水平線にしない', () => {
  const state = make('---\ntitle: x\n---\n本文\n', 20)
  let replaced = 0
  state.field(previewField).deco.between(0, 5, (from, to, deco) => {
    if (deco.spec.block) replaced += 1
  })
  assert.equal(replaced, 1)
})

test('金額は数式にしない', () => {
  const names = (doc) => {
    const found = []
    syntaxTree(make(doc)).iterate({ enter: (node) => { found.push(node.name) } })
    return found
  }
  assert.ok(!names('$100と$200です').includes('InlineMath'))
  assert.ok(!names('$ a $').includes('InlineMath'))
  assert.ok(names('式 $e^{i\\pi}=1$ です').includes('InlineMath'))
  assert.ok(names('$$\na\n$$\n').includes('MathBlock'))
})

test('リンクの行き先を解決する', () => {
  assert.equal(resolveHref('a/b.md', 'c.md').path, 'a/c.md')
  assert.equal(resolveHref('a/b.md', '../d.md').path, 'd.md')
  assert.equal(resolveHref('a/b.md', '/x/y.md').path, 'x/y.md')
  assert.equal(resolveHref('a/b.md', 'my%20note.md#見出し').path, 'a/my note.md')
  assert.equal(resolveHref('a/b.md', 'my%20note.md#見出し').anchor, '見出し')
  assert.equal(resolveHref('a/b.md', '#x').path, 'a/b.md')
  assert.equal(resolveHref('a.md', '../../x.md'), null)
  assert.equal(relativeHref('a/b.md', 'a/c d.md'), 'c%20d.md')
  assert.equal(relativeHref('a/b/c.md', 'x/日本語(1).md'), '../../x/日本語%281%29.md')
  assert.equal(relativeHref('n.md', 'n2.md'), 'n2.md')
  assert.equal(slugify('Hello World! 日本語'), 'hello-world-日本語')
})

test('表のマスを1つ直しても、ほかは変わらない', () => {
  const source = '| a  |   b |\n|:--|--:|\n| 1 | 2 |\n| 3 |  |'
  assert.equal(replaceCell(source, 2, 1, '９'), '| a  |   b |\n|:--|--:|\n| 1 | ９ |\n| 3 |  |')
  assert.equal(replaceCell(source, 3, 1, 'x'), '| a  |   b |\n|:--|--:|\n| 1 | 2 |\n| 3 | x |')
  assert.equal(replaceCell(source, 2, 0, 'p|q'), '| a  |   b |\n|:--|--:|\n| p\\|q | 2 |\n| 3 |  |')
})

test('表の縦線の打ち消しとコードの中の縦線で列がずれない', () => {
  assert.equal(splitRow('| [[a\\|b]] | `x|y` | c |').length, 3)
  assert.equal(splitRow('a | b').length, 2)
  assert.deepEqual(parseTable('a|b\n:--|--:\n1|2').align, ['left', 'right'])
})

test('表の行と列を操作する', () => {
  const source = '| a | b |\n| --- | --- |\n| 2 | x |\n| 1 | y |'
  assert.equal(addRow(source, 1, true).split('\n').length, 5)
  assert.equal(deleteRow(source, 1).split('\n').length, 3)
  assert.equal(parseTable(addColumn(source, 0, true)).columns, 3)
  assert.deepEqual(parseTable(setAlign(source, 1, 'right')).align, [null, 'right'])
  assert.equal(sortRows(source, 0).split('\n')[2], '| 1 | y |')
})

test('ノートの情報を読み、変えた項目の行だけ直す', () => {
  const source = '---\ntitle: 題名\n# メモ\ndone: true\ncount: 3\nday: 2026-11-03\ntags:\n  - a\n  - b\n---'
  const { items, simple } = parseFrontmatter(source)
  assert.equal(simple, true)
  assert.deepEqual(items.map((i) => i.type), ['text', 'checkbox', 'number', 'date', 'tags'])
  assert.deepEqual(items.at(-1).value, ['a', 'b'])
  assert.equal(setProperty(source, 'count', '4'), source.replace('count: 3', 'count: 4'))
  assert.equal(setProperty(source, 'tags', ['c']), source.replace('  - a\n  - b', '  - c'))
  assert.ok(setProperty(source, 'new', 'v').endsWith('new: v\n---'))
  assert.equal(deleteProperty(source, 'done'), source.replace('done: true\n', ''))
  assert.equal(renameProperty(source, 'day', 'date'), source.replace('day:', 'date:'))
  assert.equal(parseFrontmatter('---\na:\n  b: 1\n---').simple, false)
  assert.equal(inferType('x', '2026-11-03 10:00'), 'datetime')
  assert.equal(setProperty('---\na: 1\n---', 'a', 'x: y'), '---\na: "x: y"\n---')
})

function completionAt(doc, notes, path = 'a/b.md') {
  const state = make(doc)
  const source = linkCompletion({ notes: () => notes, currentPath: () => path })
  return source({
    matchBefore(re) {
      const text = doc.slice(0, state.selection.main.head)
      const line = text.slice(text.lastIndexOf('\n') + 1)
      const match = new RegExp(`(?:${re.source})$`).exec(line)
      return match ? { from: text.length - match[0].length, to: text.length, text: match[0] } : null
    },
    state,
  })
}

test('リンクの行き先を打つとノート名の候補が出る', () => {
  const result = completionAt('[x](oth', ['a/other.md', 'c/日本語 ノート.md'])
  assert.equal(result.from, 4)
  assert.deepEqual(result.options.map((o) => o.label), ['other.md', '../c/日本語%20ノート.md'])
  assert.equal(result.options[0].displayLabel, 'other')
})

test('リンクの外や外部のURLでは候補を出さない', () => {
  assert.equal(completionAt('普通の文', ['a.md']), null)
  assert.equal(completionAt('[x](https://exa', ['a.md']), null)
})

test('見出しの候補を出す', () => {
  const result = completionAt('# 最初 の見出し\n\n[x](#', [])
  assert.deepEqual(result.options.map((o) => o.label), ['#最初-の見出し'])
  assert.equal(headingsOf(make('---\n# 違う\n---\n## 本物\n'))[0].text, '本物')
})

function widgetsOf(state, type) {
  const found = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, value) => {
    if (value.spec.widget instanceof type) found.push(value.spec.widget)
  })
  return found
}

test('引用や箇条書きの中の表は、部品にせず文字のまま見せる', () => {
  const quoted = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n\n次の行'
  assert.equal(widgetsOf(make(quoted), TableWidget).length, 0)
  const listed = '- 項目\n\n  | a | b |\n  | --- | --- |\n  | 1 | 2 |\n\n次の行'
  assert.equal(widgetsOf(make(listed), TableWidget).length, 0)
  const plain = '| a | b |\n| --- | --- |\n| 1 | 2 |\n\n次の行'
  assert.equal(widgetsOf(make(plain), TableWidget).length, 1)
})

test('編集できないノートでは、表とチェックを変えられないようにする', () => {
  const text = '| a | b |\n| --- | --- |\n| 1 | 2 |\n\n- [ ] 項目\n\n次の行'
  const locked = parsed(EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(text.length),
    extensions: [noteMarkdown(), noteContext.of({ path: 'a/b.md', known: new Set(), editable: false }), previewField, EditorState.readOnly.of(true)],
  }))
  assert.equal(widgetsOf(locked, TableWidget)[0].readOnly, true)
  assert.equal(widgetsOf(locked, CheckboxWidget)[0].readOnly, true)
  // 編集できるノート（編集の表示）では、表もチェックも変えられる。
  const free = make(text)
  assert.equal(widgetsOf(free, TableWidget)[0].readOnly, false)
  assert.equal(widgetsOf(free, CheckboxWidget)[0].readOnly, false)
})

test('プロパティ欄：ノートが編集できるか・動かしている間の組み合わせごとの状態', () => {
  const text = '---\ntitle: "x"\ntype: task\nstatus: 未着手\nstart:\ndue: 2026-11-30\n---\n本文'
  // ノートが編集できれば、画面も編集できる（main.mjs が使う modes.mjs の editableExtensions）。
  const stateOf = ({ editable, busy = false }) => {
    const base = parsed(EditorState.create({
      doc: text,
      selection: EditorSelection.cursor(text.length),
      extensions: [noteMarkdown(), noteContext.of({ path: 'a/b.md', known: new Set(), editable }), previewField, editableExtensions(editable)],
    }))
    return base.update({ effects: [setMode.of('live'), togglePropsPanel.of(true), setNoteBusy.of(busy)] }).state
  }
  const widgetOf = (opts) => {
    const found = widgetsOf(stateOf(opts), FrontmatterWidget)
    assert.equal(found.length, 1)
    return found[0]
  }
  const fields = (w) => ({ open: w.open, noteEditable: w.noteEditable, viewEditable: w.viewEditable, busy: w.busy })
  // 行ごとの決まりはなく（タスクの status・日付も、ほかの項目と同じ）、入れ子があるか（simple）と画面の状態だけで決まる。
  const accessOf = (w, simple = true) => w.access(simple)

  const liveEdit = widgetOf({ editable: true })
  assert.deepEqual(fields(liveEdit), { open: true, noteEditable: true, viewEditable: true, busy: false })
  assert.deepEqual(accessOf(liveEdit), { full: true, value: true })
  assert.deepEqual(accessOf(liveEdit, false), { full: false, value: false })

  // 編集できないノートは、タスクの status・日付も含めて直せない。
  const lockedNote = widgetOf({ editable: false })
  assert.deepEqual(fields(lockedNote), { open: true, noteEditable: false, viewEditable: false, busy: false })
  assert.deepEqual(accessOf(lockedNote), { full: false, value: false })

  // 動かしている間は止める。
  const busy = widgetOf({ editable: true, busy: true })
  assert.equal(busy.busy, true)
  assert.deepEqual(accessOf(busy), { full: false, value: false })

  // 状態が違えば eq は false（作り直す）、同じなら true。
  const all = [liveEdit, lockedNote, busy]
  for (const [i, a] of all.entries()) {
    for (const [j, b] of all.entries()) assert.equal(a.eq(b), i === j, `${i} vs ${j}`)
  }
  assert.equal(liveEdit.eq(widgetOf({ editable: true })), true)

  // busy を false に戻すと、表示を作り直して元の状態に戻る。
  const back = stateOf({ editable: true, busy: true }).update({ effects: setNoteBusy.of(false) }).state
  assert.equal(widgetsOf(back, FrontmatterWidget)[0].eq(liveEdit), true)
})
test('読み取り専用でも、historyStep で履歴を1つ戻して進められる（@codemirror/commands の内部の pop に頼っている）', async () => {
  const { EditorView } = await import('@codemirror/view')
  const { history, undo } = await import('@codemirror/commands')
  const { historyStep } = await import('../src/widgets.mjs')
  // view の代わりに、state と dispatch だけを持つもの。
  let state = EditorState.create({ doc: 'status: 未着手', extensions: [history(), EditorState.readOnly.of(true), EditorView.editable.of(false)] })
  const view = { get state() { return state }, dispatch(tr) { state = tr.state ?? state.update(tr).state } }
  view.dispatch(state.update({ changes: { from: 8, to: 11, insert: '進行中' } }))
  assert.equal(state.doc.toString(), 'status: 進行中')
  // ふつうの undo は readOnly で止まる。
  assert.equal(undo(view), false)
  assert.equal(historyStep(view, 0), true)
  assert.equal(state.doc.toString(), 'status: 未着手')
  assert.equal(historyStep(view, 1), true)
  assert.equal(state.doc.toString(), 'status: 進行中')
  assert.equal(historyStep(view, 1), false)
})

test('プロパティ欄で直した値：タスクのノートの title だけ、いつも二重引用符で書く', async () => {
  const { propsValueSource } = await import('../src/widgets.mjs')
  const source = '---\ntitle: "x"\ntype: task\nstatus: Not started\n---'
  assert.equal(propsValueSource(source, 'title', 'yes', true), '---\ntitle: "yes"\ntype: task\nstatus: Not started\n---')
  assert.equal(propsValueSource(source, 'title', 'a"b', true), '---\ntitle: "a\\"b"\ntype: task\nstatus: Not started\n---')
  // 完了にしたら、前の状態も同じ変更で書く（K3）。
  assert.equal(propsValueSource(source, 'status', 'Done', true), '---\ntitle: "x"\ntype: task\nstatus: Done\nstatus_before: Not started\n---')
  // タスクでないノートは今までどおり（必要なときだけ囲む）。
  assert.equal(propsValueSource('---\ntitle: x\n---', 'title', 'yes', false), '---\ntitle: yes\n---')
})

test('プロパティ欄のステータス：完了にしたら前の状態を書き、外したら覚えを消す。完了でないものどうしでは前の状態に触らない', async () => {
  const { propsValueSource } = await import('../src/widgets.mjs')
  const doing = '---\ntitle: "x"\ntype: task\nstatus: In progress\ndue: 2026-12-01\n---'
  const done = propsValueSource(doing, 'status', 'Done', true)
  assert.equal(done, '---\ntitle: "x"\ntype: task\nstatus: Done\nstatus_before: In progress\ndue: 2026-12-01\n---')
  // 外したら（どの値へでも）覚えを消す。プルダウンで選んだ値をそのまま書く。
  assert.equal(propsValueSource(done, 'status', 'On hold', true), '---\ntitle: "x"\ntype: task\nstatus: On hold\ndue: 2026-12-01\n---')
  // 完了でないものどうし：前の状態の行はそのまま。
  const kept = '---\ntitle: "x"\ntype: task\nstatus: Not started\nstatus_before: In progress\n---'
  assert.equal(propsValueSource(kept, 'status', 'On hold', true), '---\ntitle: "x"\ntype: task\nstatus: On hold\nstatus_before: In progress\n---')
  // 空（未設定）から完了：覚えない。古い覚えがあれば消す。
  assert.equal(propsValueSource('---\ntype: task\nstatus: ""\nstatus_before: On hold\n---', 'status', 'Done', true), '---\ntype: task\nstatus: Done\n---')
  // 完了から完了：何も変えない。
  assert.equal(propsValueSource(done, 'status', 'Done', true), done)
})

test('閉じていないYAMLや数式の枠があっても、その先の文書を読める', () => {
  const headingAfter = (text) => {
    const names = []
    syntaxTree(make(text)).iterate({ enter: (node) => { names.push(node.name) } })
    return names
  }
  for (const text of ['---\ntitle: x\n# 見出し\n\n本文\n', '$$\na+b\n\n# 見出し\n\n本文\n']) {
    const names = headingAfter(text)
    assert.ok(names.includes('ATXHeading1'), text)
    assert.ok(!names.includes('Frontmatter') && !names.includes('MathBlock'), text)
  }
  assert.ok(headingAfter('---\ntitle: x\n---\n# 見出し\n').includes('Frontmatter'))
  assert.ok(headingAfter('$$\na+b\n$$\n\n# 見出し\n').includes('MathBlock'))
})

test('Obsidianの記法を読む：色付きハイライト、複数行のコメント、タグ', async () => {
  const { parser } = await import('@lezer/markdown')
  const { noteMarkdownExtensions } = await import('../src/markdown-ext.mjs')
  const p = parser.configure(noteMarkdownExtensions)
  const names = (text) => {
    const found = []
    p.parse(text).iterate({ enter: (n) => { if (['Highlight', 'ObsidianComment', 'ObsidianCommentBlock', 'Tag'].includes(n.name)) found.push(`${n.name}:${text.slice(n.from, n.to)}`) } })
    return found
  }
  assert.deepEqual(names('==🔴赤== と a == b == c'), ['Highlight:==🔴赤=='])
  assert.deepEqual(names('%%\n中\n%%\n本文'), ['ObsidianCommentBlock:%%\n中\n%%'])
  assert.deepEqual(names('#仕事 #a/b-c #123 x#no `#code` https://x.y/#frag'), ['Tag:#仕事', 'Tag:#a/b-c'])
  assert.deepEqual(names('# 見出し'), [])
})

test('Obsidianの記法：段落のすぐ下のコメント、全角空白の後のタグ、絵文字の修飾', async () => {
  const { parser } = await import('@lezer/markdown')
  const { noteMarkdownExtensions } = await import('../src/markdown-ext.mjs')
  const p = parser.configure(noteMarkdownExtensions)
  const names = (text) => {
    const found = []
    p.parse(text).iterate({ enter: (n) => { if (['ObsidianCommentBlock', 'Tag'].includes(n.name)) found.push(`${n.name}:${text.slice(n.from, n.to)}`) } })
    return found
  }
  assert.deepEqual(names('a\n%%\nc\n%%'), ['ObsidianCommentBlock:%%\nc\n%%'])
  assert.deepEqual(names('メモ　#仕事 #👍🏽 #_x #2026'), ['Tag:#仕事', 'Tag:#👍🏽', 'Tag:#_x'])
})

test('imagePlan: ネット上の画像はボタンを押すまで ask、許可済みなら show', () => {
  assert.deepEqual(imagePlan(null, {}), { kind: 'missing' })
  assert.deepEqual(imagePlan('https://x/a.png', {}), { kind: 'ask', url: 'https://x/a.png' })
  assert.deepEqual(imagePlan('http://x/a.png', { allowed: new Set() }), { kind: 'ask', url: 'http://x/a.png' })
  assert.deepEqual(imagePlan('https://x/a.png', { allowed: new Set(['https://x/a.png']) }), { kind: 'show', url: 'https://x/a.png' })
  assert.deepEqual(imagePlan('https://x/a.png', { localImagesOnly: true }), { kind: 'blocked' })
  assert.deepEqual(imagePlan('/files/a.png', {}), { kind: 'show', url: '/files/a.png' })
  assert.deepEqual(imagePlan('data:image/png;base64,AA', { localImagesOnly: true }), { kind: 'show', url: 'data:image/png;base64,AA' })
})

test('hasExternalRef: 描く前に、外のURLを読みそうな図を見つける', () => {
  assert.equal(hasExternalRef('graph TD\n  A@{ img: "https://x/a.png", label: "a" }'), true)
  assert.equal(hasExternalRef('%%{init: {"themeCSS": "@import url(https://x/e.css);"}}%%\ngraph TD\n A-->B'), true)
  assert.equal(hasExternalRef('graph TD\n  A-->B\n  classDef c fill:#fff,background:url(https://x/c.png)\n  class A c'), true)
  assert.equal(hasExternalRef('graph TD\n  A-->B\n  click A "https://x/"'), true)
  assert.equal(hasExternalRef('graph TD\n  A-->B\n  A@{ IMG : "//x/a.png" }'), true)
  assert.equal(hasExternalRef('graph TD\n  A@{ "img": "ht\ttps:x.com/a.png", label: "a" }'), true)
  assert.equal(hasExternalRef("graph TD\n  A@{ 'img': 'x', label: 'a' }"), true)
  assert.equal(hasExternalRef('graph TD\n  A@{ ? img\n  : x }'), true)
  assert.equal(hasExternalRef('graph TD\n  A@{ i\x01mg: x }'), true)
  assert.equal(hasExternalRef('graph TD\n  A[開始] --> B[終わり]\n  style A fill:#f9f'), false)
})

test('isExternalHref: 回り道の書き方も外と判定する', () => {
  const ext = (v) => isExternalHref(v, 'http://localhost:8812/', 'http://localhost:8812')
  for (const v of ["https://x/a'b.png", '\\\\x.com/a.png', '/\\x.com/a.png', 'ht\ttps://x', '//x/a.png', 'http://x/', 'javascript:alert(1)', 'http://[bad']) assert.equal(ext(v), true, v)
  for (const v of ['#a', ' #a', 'data:image/png;base64,AA', '/files/a.png', 'http://localhost:8812/a.png']) assert.equal(ext(v), false, v)
})

test('cleanCss: @import と外を指す url() / image-set() を取り除く', () => {
  const bad = [
    '@import "https://x/e.css";.a{fill:red}',
    '@import url(http://x/e.css);',
    '.b{background:url(https://x/c.png)}',
    '.b{background:u\\72l(https://x/c.png)}',
    '.b{background:\\75 rl( //x/c.png )}',
    '.b{background:image-set("https://x/a.png" 1x, "https://x/b.png" 2x)}',
    '.b{background:image("https://x/a.png")}',
    '.b{background:URL( "//x/d.png" )}',
  ]
  for (const css of bad) assert.doesNotMatch(cleanCss(css), /https?:|\/\/x|@import|image-set|url\(/i, css)
  assert.match(cleanCss('.a{fill:url(#g);stroke:url( "#h" )}'), /url\(#g\).*url\( "#h" \)/)
  assert.equal(cleanCss('.a{fill:red}'), '.a{fill:red}')
})

test('keepHref: 許した図の <image> だけ、http(s) の画像を残す', () => {
  const keep = (tag, v, allow) => keepHref(tag, v, 'http://localhost:8812/', 'http://localhost:8812', allow)
  assert.equal(keep('image', 'https://x/a.jpg', true), true)
  assert.equal(keep('image', ' //x/a.jpg', true), false)
  assert.equal(keep('image', 'https://x/a.jpg', false), false)
  assert.equal(keep('a', 'https://x/', true), false)
  assert.equal(keep('use', 'https://x/s.svg#a', true), false)
  assert.equal(keep('image', 'javascript:alert(1)', true), false)
  assert.equal(keep('image', 'https://x\\@y/', true), false)
  assert.equal(keep('image', '#a', false), true)
})

test('ノートの先頭の見出しだけに、上の余白を付けない印が付く（frontmatter の直後も先頭として扱う）', () => {
  const firstClass = (doc) => {
    const state = make(doc, doc.length)
    const classes = []
    state.field(previewField).deco.between(0, doc.length, (from, to, value) => {
      if (value.spec.class?.includes('cm-heading')) classes.push([state.doc.lineAt(from).number, value.spec.class.includes('cm-heading-first')])
    })
    return classes
  }
  assert.deepEqual(firstClass('# 先頭\n本文\n## 二つ目'), [[1, true], [3, false]])
  assert.deepEqual(firstClass('---\ntitle: a\n---\n\n# 先頭\n## 二つ目'), [[5, true], [6, false]])
  assert.deepEqual(firstClass('本文\n# 先頭ではない'), [[2, false]])
  const state = make('---\na: 1\n---\n# 見出し', 0)
  assert.equal(atNoteStart(state, state.doc.line(4).from), true)
  assert.equal(atNoteStart(make('x\n# 見出し', 0), 2), false)
})

// 0.1.6 で、段落などのあとの見出しだけ広く空ける印（cm-heading-after-block）をやめ、どの見出しも同じ余白にした。
test('見出しの上の余白の印: 先頭だけに付き、段落・箇条書き・コード・表などのあとにも付けない', () => {
  const doc = '# 先頭\n## 見出しのすぐあと\n本文\n\n### 段落のあと\n- 項目\n#### 箇条書きのあと\n\n\n##### 空行をはさんだ見出しのあと\n```\nx\n```\n###### コードのあと\n- \n\n\n#### 空の箇条書きと空行2つのあと'
  const state = make(doc, 0)
  const place = (text) => headingPlace(state, doc.indexOf(text))
  assert.equal(place('# 先頭'), ' cm-heading-first')
  assert.equal(place('## 見出しのすぐあと'), '')
  assert.equal(place('### 段落のあと'), '')
  assert.equal(place('#### 箇条書きのあと'), '')
  assert.equal(place('##### 空行'), '')
  assert.equal(place('###### コードのあと'), '')
  assert.equal(place('#### 空の箇条書き'), '')
  const quoted = '本文\n\n> 引用\n## 引用のあと\n\n> [!note]\n> コールアウト\n\n## コールアウトのあと\n\n---\n## 区切り線のあと\n\n| a |\n| - |\n| 1 |\n\n## 表のあと'
  const s2 = make(quoted, 0)
  const at = (text) => headingPlace(s2, quoted.indexOf(text))
  assert.equal(at('## 引用のあと'), '')
  assert.equal(at('## コールアウトのあと'), '')
  assert.equal(at('## 区切り線のあと'), '')
  assert.equal(at('## 表のあと'), '')
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8')
  assert.equal(css.includes('cm-heading-after-block'), false, '広く空ける指定を残さない')
  assert.match(css, /\.cm-content \.cm-line\.cm-heading \{ padding-top: 1rem; padding-bottom: 0; \}/)
})

// ---- チェックの連動（エイリアス型、0.1.5 の K2・L） ----

const aliasTasks = buildTaskTable([
  { path: 'Tasks/a.md', title: 'A', status: '進行中' },
  { path: 'Tasks/d.md', title: 'D', status: '完了' },
])
const aliasKnown = new Set(['Tasks/a.md', 'Tasks/d.md', 'Notes/x.md', 'Notes/other.md'])

function makeTasks(doc, { cursor = doc.length, table = aliasTasks, editable = true, onTaskCheck = () => {}, path = 'Notes/x.md', withField = true } = {}) {
  const ctx = { path, known: aliasKnown, editable }
  if (onTaskCheck) ctx.onTaskCheck = onTaskCheck
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of(ctx), ...(withField ? [taskTableField.init(() => table)] : []), previewField],
  }))
}

// 飾りを、テストで比べやすい形にする。
function taskDecos(state) {
  const out = { alias: [], boxes: [], done: [] }
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    const widget = deco.spec.widget
    if (widget instanceof TaskAliasWidget) out.alias.push({ from, to, path: widget.path, done: widget.done, inline: widget.inline, locked: widget.locked, side: deco.spec.side ?? 0 })
    else if (widget instanceof CheckboxWidget) out.boxes.push({ from, to, checked: widget.checked })
    else if (deco.spec.class === 'cm-task-done') out.done.push(state.doc.sliceString(from, to))
  })
  return out
}

test('作った形の行は、行の頭（箇条書きの記号のあと）にタスクのチェックボックスを出す。カーソルが行にあっても出したまま', () => {
  const text = '- 目標 [[Tasks/a|→タスク]]\n\n次'
  for (const cursor of [text.length, 4, 0]) {
    const found = taskDecos(makeTasks(text, { cursor }))
    assert.deepEqual(found.alias, [{ from: 2, to: 2, path: 'Tasks/a.md', done: false, inline: false, locked: false, side: -1 }], String(cursor))
    assert.deepEqual(found.done, [])
  }
  // リンクの文字の中にカーソルがあるときは、リンクの記号を見せる今の動きのまま（チェックボックスも出たまま）
  const inside = makeTasks(text, { cursor: text.indexOf('Tasks') + 2 })
  assert.equal(taskDecos(inside).alias.length, 1)
  assert.ok(!hiddenRanges(inside).some((part) => part.includes('[[')))
})

test('作った形の行の頭：番号・引用の中・字下げ・ただの文の行', () => {
  const head = (text) => taskDecos(makeTasks(text + '\n\n次')).alias.map((item) => item.from)
  assert.deepEqual(head('1. 目標 [[Tasks/a|→タスク]]'), [3])
  assert.deepEqual(head('> - 目標 [[Tasks/a|→タスク]]'), [4])
  assert.deepEqual(head('- 親\n\t- 目標 [[Tasks/a|→タスク]]'), ['- 親\n\t- '.length])
  assert.deepEqual(head('買い物 [[Tasks/a|→タスク]]'), [0])
  assert.deepEqual(head('- 目標 [→タスク](../Tasks/a.md)'), [2])
})

test('作った形の行：0.1.8 の →Task も、0.1.7 までの →タスク も同じに読む。両方あれば1つでないので作った形にしない', () => {
  const head = (text) => taskDecos(makeTasks(text + '\n\n次')).alias.map((item) => item.from)
  assert.deepEqual(head('- 目標 [→Task](../Tasks/a.md)'), [2])
  assert.deepEqual(head('- 目標 [[Tasks/a|→Task]]'), [2])
  assert.deepEqual(head('- 目標 [→タスク](../Tasks/a.md)'), [2])
  // 2つあるときは、0.1.7 の2つの →タスク と同じく、行の頭ではなくリンクごとに出す。
  assert.deepEqual(head('- 目標 [→Task](../Tasks/a.md) [→タスク](../Tasks/d.md)'), [5, 28])
  assert.deepEqual(head('- 目標 [→タスク](../Tasks/a.md) [→タスク](../Tasks/d.md)'), [5, 27])
  assert.deepEqual(head('- 目標 [→task](../Tasks/a.md)'), [5], '大文字小文字の違う表示名は印にしない（行き先がタスクなので、リンクの位置に出す）')
})

test('作った形の行のタスクが完了なら、行に取り消し線を付ける', () => {
  const found = taskDecos(makeTasks('- 済んだ [[Tasks/d|→タスク]]\n\n次'))
  assert.equal(found.alias[0].done, true)
  assert.deepEqual(found.done, ['済んだ [[Tasks/d|→タスク]]'])
})

test('0.1.4 の行（本物の [ ] と →タスク）：本物のチェックボックスを隠し、その [x] の取り消し線を付けない', () => {
  // [x] でもタスクが未完了なら、取り消し線は付けない
  const checked = taskDecos(makeTasks('- [x] 目標 [[Tasks/a|→タスク]]\n\n次'))
  assert.deepEqual(checked.boxes, [])
  assert.deepEqual(checked.done, [])
  assert.deepEqual(checked.alias, [{ from: 2, to: 5, path: 'Tasks/a.md', done: false, inline: false, locked: false, side: 0 }])
  // [ ] でタスクが完了なら、タスクの状態で取り消し線
  const open = taskDecos(makeTasks('- [ ] 目標 [[Tasks/d|→タスク]]\n\n次'))
  assert.deepEqual(open.boxes, [])
  assert.deepEqual(open.done, ['目標 [[Tasks/d|→タスク]]'])
  // 引用の中
  const quoted = taskDecos(makeTasks('> - [ ] 目標 [[Tasks/a|→タスク]]\n\n次'))
  assert.deepEqual(quoted.boxes, [])
  assert.equal(quoted.alias.length, 1)
  // 引用の中の [x] でも、タスクが未完了なら本物のチェックボックスを隠し、取り消し線を付けない
  const quotedChecked = taskDecos(makeTasks('> - [x] 目標 [[Tasks/a|→タスク]]\n\n次'))
  assert.deepEqual(quotedChecked.boxes, [])
  assert.deepEqual(quotedChecked.done, [])
  assert.deepEqual(quotedChecked.alias.map((item) => [item.from, item.to, item.done]), [[4, 7, false]])
  // Markdown のリンク（[→タスク](../Tasks/a.md)）の行の [x] でも同じ
  const mdChecked = taskDecos(makeTasks('- [x] 目標 [→タスク](../Tasks/a.md)\n\n次'))
  assert.deepEqual(mdChecked.boxes, [])
  assert.deepEqual(mdChecked.done, [])
  assert.deepEqual(mdChecked.alias.map((item) => [item.from, item.to, item.done]), [[2, 5, false]])
  // カーソルが本物の [ ] に触れているときは、[ ] の文字を見せたまま、その前にタスクのチェックボックスを出す
  const touching = taskDecos(makeTasks('- [ ] 目標 [[Tasks/a|→タスク]]\n\n次', { cursor: 3 }))
  assert.deepEqual(touching.boxes, [])
  assert.deepEqual(touching.alias.map((item) => [item.from, item.to, item.side]), [[2, 2, -1]])
})

test('それ以外のタスクへのリンクは、リンクの前に小さなチェックボックスを出すだけ。本物のチェックボックスと取り消し線はそのまま', () => {
  const text = '- [x] 自分のチェックリスト [[Tasks/a]]\n\n次'
  const found = taskDecos(makeTasks(text))
  assert.deepEqual(found.alias, [{ from: text.indexOf('[[Tasks/a]]'), to: text.indexOf('[[Tasks/a]]'), path: 'Tasks/a.md', done: false, inline: true, locked: false, side: -1 }])
  assert.deepEqual(found.boxes, [{ from: 2, to: 5, checked: true }])
  assert.deepEqual(found.done, ['自分のチェックリスト [[Tasks/a]]'])
  // 完了のタスクでも、行に取り消し線は付けない
  const plain = taskDecos(makeTasks('メモ [[Tasks/d]] と [b](../Tasks/a.md)\n\n次'))
  assert.deepEqual(plain.alias.map((item) => [item.path, item.inline, item.done]), [['Tasks/d.md', true, true], ['Tasks/a.md', true, false]])
  assert.deepEqual(plain.done, [])
})

test('→タスク のリンクが2つ以上ある行・行き先がタスクでない →タスク があるときは、作った形の行にしない', () => {
  const two = taskDecos(makeTasks('- [ ] 目標 [[Tasks/a|→タスク]] [[Tasks/d|→タスク]]\n\n次'))
  assert.deepEqual(two.alias.map((item) => item.inline), [true, true])
  assert.deepEqual(two.boxes.length, 1, '本物のチェックボックスはそのまま')
  const gone = taskDecos(makeTasks('- [ ] 目標 [[Tasks/gone|→タスク]] [[Tasks/a|→タスク]]\n\n次'))
  assert.deepEqual(gone.alias.map((item) => item.inline), [true])
  assert.equal(gone.boxes.length, 1)
  // 見出しの中は、リンクの前だけ
  assert.deepEqual(taskDecos(makeTasks('## 見出し [[Tasks/a|→タスク]]\n\n次')).alias.map((item) => item.inline), [true])
})

test('一覧を読めていない・一覧にない行き先・タスクでないリンクには、何も出さず、本物のチェックボックスは今のまま', () => {
  const text = '- [x] 目標 [[Tasks/a|→タスク]]\n\n次'
  for (const options of [{ table: null }, { withField: false }, { table: buildTaskTable([]) }]) {
    const found = taskDecos(makeTasks(text, options))
    assert.deepEqual(found.alias, [], JSON.stringify(options))
    assert.deepEqual(found.boxes, [{ from: 2, to: 5, checked: true }])
    assert.deepEqual(found.done, ['目標 [[Tasks/a|→タスク]]'])
  }
  assert.deepEqual(taskDecos(makeTasks('[[Notes/other]] と [o](other.md) と [w](https://example.com/Tasks/a.md)\n')).alias, [])
})

test('コードの中・先頭のプロパティの中・埋め込み・表の中・自分自身へのリンクには出さない', () => {
  const cases = [
    '```\n- [[Tasks/a|→タスク]]\n```\n',
    '`[[Tasks/a]]`\n',
    '---\ngoal: "[[Tasks/a]]"\n---\n本文\n',
    '![[Tasks/a]]\n',
    '| a | b |\n| - | - |\n| [[Tasks/a]] | x |\n\n次',
    '- | a |\n  | - |\n  | [[Tasks/a]] |\n\n次',
    '<!-- [[Tasks/a]] -->\n\n次',
  ]
  for (const text of cases) assert.deepEqual(taskDecos(makeTasks(text, { cursor: text.length })).alias, [], text)
  assert.deepEqual(taskDecos(makeTasks('[[Tasks/a]] [[#見出し]]\n\n次', { path: 'Tasks/a.md' })).alias, [])
})

test('短い形のリンク（[[a|→タスク]]・フォルダなし）も、Vault のノートの集まりから行き先を決めて出す', () => {
  const found = taskDecos(makeTasks('- 目標 [[a|→タスク]]\n\n次'))
  assert.deepEqual(found.alias.map((item) => [item.path, item.done]), [['Tasks/a.md', false]])
  const gone = taskDecos(makeTasks('- 目標 [[zzz|→タスク]]\n\n次'))
  assert.deepEqual(gone.alias, [])
})

test('編集できないノート・押したときの処理がないときは、押せないチェックボックス。ソースの表示では出さない', () => {
  const text = '- 目標 [[Tasks/a|→タスク]]\n\n次'
  assert.equal(taskDecos(makeTasks(text, { editable: false })).alias[0].locked, true)
  assert.equal(taskDecos(makeTasks(text, { onTaskCheck: null })).alias[0].locked, true)
  let reading = makeTasks(text)
  reading = reading.update({ effects: setMode.of('reading') }).state
  assert.equal(taskDecos(reading).alias[0].locked, true)
  let source = makeTasks(text)
  source = source.update({ effects: setMode.of('source') }).state
  assert.deepEqual(taskDecos(source).alias, [])
})

test('タスクのチェックボックスの名前は、題名の Markdown のリンクを文字だけにして出す（BL-040）', () => {
  const table = buildTaskTable([{ path: 'Tasks/a.md', title: '[How Smart People Use AI in 2027](https://youtu.be/bkPkPmwCaU0)', status: '未着手' }])
  const state = makeTasks('- 目標 [[Tasks/a|→タスク]]\n\n次', { table })
  const titles = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    if (deco.spec.widget instanceof TaskAliasWidget) titles.push(deco.spec.widget.title)
  })
  assert.deepEqual(titles, ['How Smart People Use AI in 2027'])
})

test('照合の表を入れ替えると描き直す。見た目が同じ表なら、前の飾りのまま', () => {
  const text = '- 目標 [[Tasks/a|→タスク]]\n\n次'
  let state = makeTasks(text, { table: null })
  assert.deepEqual(taskDecos(state).alias, [])
  state = state.update({ effects: setTaskTable.of(aliasTasks) }).state
  assert.equal(taskDecos(state).alias[0].done, false)
  const before = state.field(previewField)
  state = state.update({ effects: setTaskTable.of(buildTaskTable([{ path: 'Tasks/a.md', title: 'A', status: '保留' }, { path: 'Tasks/d.md', title: 'D', status: '完了' }])) }).state
  assert.equal(state.field(previewField), before, '見た目が同じなら作り直さない')
  state = state.update({ effects: setTaskTable.of(withTaskStatus(aliasTasks, 'Tasks/a.md', '完了')) }).state
  assert.equal(taskDecos(state).alias[0].done, true)
  assert.deepEqual(taskDecos(state).done, ['目標 [[Tasks/a|→タスク]]'])
  // 変換中に入れ替わっても、変換が終われば新しい表で描く
  state = state.update({ effects: setComposing.of(true) }).state
  state = state.update({ effects: setTaskTable.of(aliasTasks) }).state
  state = state.update({ effects: setComposing.of(false) }).state
  assert.equal(taskDecos(state).alias[0].done, false)
})

test('タスクのチェックボックスの部品：状態・場所・題名・押せるか・出し方で比べる。押すと渡された処理を呼ぶだけ', () => {
  const base = { path: 'Tasks/a.md', title: 'A', done: false, locked: false, inline: false }
  const one = new TaskAliasWidget(base)
  assert.equal(one.eq(new TaskAliasWidget({ ...base, onCheck: () => {} })), true)
  for (const change of [{ done: true }, { path: 'Tasks/b.md' }, { title: 'B' }, { locked: true }, { inline: true }]) {
    assert.equal(one.eq(new TaskAliasWidget({ ...base, ...change })), false, JSON.stringify(change))
  }
  assert.equal(one.ignoreEvent(), true)
  // 押したときは、そのときのノートの onTaskCheck(path, done) を呼ぶ（K3 でつなぐ口）
  const calls = []
  const state = makeTasks('- 目標 [[Tasks/a|→タスク]]\n\n次', { onTaskCheck: (path, done) => calls.push([path, done]) })
  let widget = null
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    if (deco.spec.widget instanceof TaskAliasWidget) widget = deco.spec.widget
  })
  widget.onCheck({ state }, widget.path, !widget.done)
  assert.deepEqual(calls, [['Tasks/a.md', true]])
  // 処理のないノートでは何も起きない
  const bare = makeTasks('x', { onTaskCheck: null })
  assert.doesNotThrow(() => widget.onCheck({ state: bare }, widget.path, true))
})

// ---- W：リンクの既定の形（行のリンクはノートからの相対パス） ----

test('W：デイリーノートの [→タスク](../../../Tasks/…) の行は作った形の行になる。深さの違うノートでは出さない', () => {
  const DAY = '90_Periodic/2026/Daily/2026-11-29.md'
  const table = buildTaskTable([
    { path: 'Tasks/2026-11-29-買い物 (急ぎ) #1.md', title: '買い物', status: '未着手' },
    { path: 'Tasks/2026-11-29-古.md', title: '古', status: '完了' },
  ])
  const line = '- 買い物 [→タスク](../../../Tasks/2026-11-29-買い物%20%28急ぎ%29%20%231.md)'
  const at = (doc, path) => {
    const ctx = { path, known: new Set([DAY, '90_Periodic/2026/2026.md', 'Tasks/2026-11-29-買い物 (急ぎ) #1.md', 'Tasks/2026-11-29-古.md']), editable: true, onTaskCheck: () => {} }
    return taskDecos(parsed(EditorState.create({ doc, selection: EditorSelection.cursor(doc.length), extensions: [noteMarkdown(), noteContext.of(ctx), taskTableField.init(() => table), previewField] })))
  }
  const day = at(line + '\n\n次', DAY)
  assert.deepEqual(day.alias.map((item) => [item.from, item.path, item.inline]), [[2, 'Tasks/2026-11-29-買い物 (急ぎ) #1.md', false]])
  // 0.1.4 の - [ ] の行でも、行のチェックボックスを隠して1つだけ出す
  const boxed = at('- [ ] 買い物 [→タスク](../../../Tasks/2026-11-29-買い物%20%28急ぎ%29%20%231.md)\n\n次', DAY)
  assert.deepEqual([boxed.alias.length, boxed.boxes.length], [1, 0])
  // 同じ行を年のノートで描くと、タスクを指さないのでチェックボックスは出ない
  assert.deepEqual(at(line + '\n\n次', '90_Periodic/2026/2026.md').alias, [])
  // 古い [[…|→タスク]] の行も今までどおり
  const old = at('- 古 [[Tasks/2026-11-29-古|→タスク]]\n\n次', DAY)
  assert.deepEqual(old.alias.map((item) => [item.from, item.done, item.inline]), [[2, true, false]])
})

// ---- N1：プロパティ欄の goal・parent のリンク ----

test('N1：タスクのノートのプロパティ欄に、goal・parent の行き先が渡る。タスクでないノートには渡らない', () => {
  const known = new Set(['Tasks/x.md', 'Tasks/親.md', '90_Periodic/2026/Weekly/2026-W48.md', 'Notes/a b (1).md'])
  const stateOf = (doc, { open = true, k = known } = {}) => {
    const base = parsed(EditorState.create({
      doc,
      selection: EditorSelection.cursor(doc.length),
      extensions: [noteMarkdown(), noteContext.of({ path: 'Tasks/x.md', known: k, editable: true }), previewField, editableExtensions(true)],
    }))
    return base.update({ effects: [setMode.of('live'), togglePropsPanel.of(open)] }).state
  }
  const task = '---\ntitle: "x"\ntype: task\nstatus: 未着手\ngoal: "90_Periodic/2026/Weekly/2026-W48.md"\nparent: "[[Tasks/親|親のタスク]]"\n---\n本文'
  const [w] = widgetsOf(stateOf(task), FrontmatterWidget)
  assert.deepEqual(w.links, {
    goal: { label: '2026-W48', href: '/90_Periodic/2026/Weekly/2026-W48.md', missing: false },
    parent: { label: '親のタスク', href: '/Tasks/親.md', missing: false },
  })
  // href は本文の [[ ]] と同じく、空白やかっこを % で包む
  const spaced = '---\ntype: task\ngoal: "Notes/a b (1).md"\n---\n'
  assert.equal(widgetsOf(stateOf(spaced), FrontmatterWidget)[0].links.goal.href, '/Notes/a%20b%20%281%29.md')
  // ないノートは missing。[[ ]] でない値は、切らずに値をそのまま出す
  const gone = '---\ntype: task\nparent: "Tasks/消した.md"\n---\n'
  assert.deepEqual(widgetsOf(stateOf(gone), FrontmatterWidget)[0].links, { parent: { label: 'Tasks/消した.md', href: '/Tasks/消した.md', missing: true } })
  // タスクでないノートには渡らない
  const plain = '---\ntitle: "x"\ngoal: "Tasks/親.md"\n---\n本文'
  assert.equal(widgetsOf(stateOf(plain), FrontmatterWidget)[0].links, null)
  // 欄を閉じているときは解かない
  assert.equal(widgetsOf(stateOf(task, { open: false }), FrontmatterWidget)[0].links, null)
  // 空・リスト・リンクでない文字・同じ項目が2つあるときは入れない（文字の欄のまま）
  const odd = '---\ntype: task\ngoal:\nparent:\n  - a\n---\n'
  assert.deepEqual(widgetsOf(stateOf(odd), FrontmatterWidget)[0].links, {})
  const twice = '---\ntype: task\ngoal: "Tasks/親.md"\ngoal: "Tasks/x.md"\nparent: "[[a"\n---\n'
  assert.deepEqual(widgetsOf(stateOf(twice), FrontmatterWidget)[0].links, {})
})

test('N1：goal・parent の行き先が変われば eq は false、同じなら true（読み直しで描き直さない）', () => {
  const doc = '---\ntype: task\nparent: "Tasks/親.md"\n---\n本文'
  const widgetWith = (known) => {
    const base = parsed(EditorState.create({
      doc,
      selection: EditorSelection.cursor(doc.length),
      extensions: [noteMarkdown(), noteContext.of({ path: 'Tasks/x.md', known, editable: true }), previewField, editableExtensions(true)],
    }))
    return widgetsOf(base.update({ effects: [setMode.of('live'), togglePropsPanel.of(true)] }).state, FrontmatterWidget)[0]
  }
  const before = widgetWith(new Set(['Tasks/x.md']))
  const after = widgetWith(new Set(['Tasks/x.md', 'Tasks/親.md']))
  assert.equal(before.links.parent.missing, true)
  assert.equal(after.links.parent.missing, false)
  assert.equal(before.eq(after), false)
  // 一覧を読み直して別の Set になっても、行き先が同じなら作り直さない
  assert.equal(after.eq(widgetWith(new Set(['Tasks/親.md', 'Tasks/x.md', 'Notes/y.md']))), true)
  assert.equal(samePropLinks(null, null), true)
  assert.equal(samePropLinks(null, {}), false)
  assert.equal(samePropLinks({ goal: { label: 'a', href: '/a.md', missing: false } }, { goal: { label: 'a', href: '/a.md', missing: false } }), true)
  assert.equal(samePropLinks({ goal: { label: 'a', href: '/a.md', missing: false } }, { goal: { label: 'b', href: '/a.md', missing: false } }), false)
  assert.equal(samePropLinks({ goal: { label: 'a', href: '/a.md', missing: false } }, {}), false)
})

test('N1：propLinksOf は ctx の path から名前だけの値を解く', () => {
  const known = new Set(['メモ.md', 'Tasks/メモ.md'])
  const src = '---\ntype: task\ngoal: "メモ.md"\nparent: "メモ"\n---'
  assert.deepEqual(propLinksOf(src, { path: 'Tasks/x.md', known }), {
    goal: { label: 'メモ', href: '/メモ.md', missing: false },
    parent: { label: 'メモ', href: '/Tasks/メモ.md', missing: false },
  })
})

// ---- N2b：タスクのノートの「関連」の欄 ----

const RELATED_TASK = '---\ntitle: "x"\ntype: task\nstatus: 未着手\n---\n本文'
const relatedModel = (notes = ['Notes/a.md'], path = 'Tasks/x.md') =>
  relatedView(path, { taskList: { tasks: [{ path: 'Tasks/x.md', title: 'x', status: '未着手' }], truncated: false }, links: { notes, truncated: false } })
function relatedState(doc, { path = 'Tasks/x.md', model = relatedModel(), tooltip = false, cursor = doc.length, open = true, field = true } = {}) {
  const base = parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of({ path, known: new Set(), editable: true, ...(tooltip ? { isTooltip: true } : {}) }), ...(field ? [taskRelatedField] : []), previewField, editableExtensions(true)],
  }))
  return base.update({ effects: [setMode.of(tooltip ? 'reading' : 'live'), togglePropsPanel.of(open), setTaskRelated.of(model)] }).state
}
function relatedAt(state) {
  const found = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, value) => {
    if (value.spec.widget instanceof TaskRelatedWidget) found.push({ from, side: value.spec.side, block: value.spec.block, widget: value.spec.widget })
  })
  return found
}

test('N2b：「関連」の欄は、タスクのノートのプロパティ欄のすぐ後ろ（閉じの --- の行の終わり）に出る', () => {
  const state = relatedState(RELATED_TASK)
  const found = relatedAt(state)
  assert.equal(found.length, 1)
  assert.equal(found[0].from, RELATED_TASK.indexOf('---\n本文') + 3)
  assert.equal(state.doc.lineAt(found[0].from).text, '---')
  assert.deepEqual([found[0].side, found[0].block], [1, true])
  // プロパティ欄を閉じても出したまま
  assert.equal(relatedAt(relatedState(RELATED_TASK, { open: false })).length, 1)
  // カーソルがプロパティの中にあって文字のまま見せているときも、同じ所に出す
  const inside = relatedAt(relatedState(RELATED_TASK, { cursor: 5 }))
  assert.equal(inside.length, 1)
  assert.equal(inside[0].from, found[0].from)
})

test('N2b：タスクのノートだけに出る。小窓・ソースの表示・欄のない状態・別のノートの中身では出ない', () => {
  assert.equal(relatedAt(relatedState('---\ntitle: "x"\n---\n本文')).length, 0)
  assert.equal(relatedAt(relatedState('本文だけ')).length, 0)
  assert.equal(relatedAt(relatedState(RELATED_TASK, { tooltip: true })).length, 0)
  const source = relatedState(RELATED_TASK).update({ effects: setMode.of('source') }).state
  assert.equal(relatedAt(source).length, 0)
  // ソースの表示から編集の表示へ戻すと、また出る
  assert.equal(relatedAt(source.update({ effects: setMode.of('live') }).state).length, 1)
  // 中身を渡していない（null）
  assert.equal(relatedAt(relatedState(RELATED_TASK, { model: null })).length, 0)
  // 欄そのものがない状態（チャット欄など）
  const bare = parsed(EditorState.create({ doc: RELATED_TASK, extensions: [noteMarkdown(), noteContext.of({ path: 'Tasks/x.md', known: new Set() }), previewField] }))
  assert.equal(relatedAt(bare.update({ effects: setMode.of('live') }).state).length, 0)
  // ほかのノートの中身
  assert.equal(relatedAt(relatedState(RELATED_TASK, { model: relatedModel(['Notes/a.md'], 'Tasks/y.md') })).length, 0)
})

test('N2b：中身が同じなら入れ替えず eq が true、変われば描き直す。プロパティ欄の eq には響かない', () => {
  const state = relatedState(RELATED_TASK)
  const [before] = relatedAt(state)
  const [frontBefore] = widgetsOf(state, FrontmatterWidget)
  // 同じ中身（別のオブジェクト）を入れても、欄の値は前のまま
  const same = state.update({ effects: setTaskRelated.of(relatedModel()) }).state
  assert.equal(same.field(taskRelatedField), state.field(taskRelatedField))
  assert.equal(relatedAt(same)[0].widget.eq(before.widget), true)
  // 中身が変わる
  const changed = state.update({ effects: setTaskRelated.of(relatedModel(['Notes/a.md', 'Notes/b.md'])) }).state
  const [after] = relatedAt(changed)
  assert.equal(after.widget.eq(before.widget), false)
  assert.equal(after.widget.model.notes.length, 2)
  // プロパティ欄は同じ部品のまま（打っている途中の欄を作り直さない）
  assert.equal(widgetsOf(changed, FrontmatterWidget)[0].eq(frontBefore), true)
})

// ---- タグの色（0.1.5 M4） ----

function makeTagged(doc, colors, { cursor = doc.length } = {}) {
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of({ path: 'a.md', known: null }), tagColorsField.init(() => colors), previewField],
  }))
}

function tagClasses(state) {
  const out = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    const cls = deco.spec.class ?? ''
    if (cls.split(' ').includes('cm-tag')) out.push([state.doc.sliceString(from, to), cls])
  })
  return out
}

test('タグの色：色を付けたタグに cm-tag-<色> を足す。大文字と小文字は同じタグ、入れ子のタグは親の色を引き継がない', () => {
  const text = '#仕事 と #Reading と #仕事/会議 と #ほか\n\n最後'
  const state = makeTagged(text, tagColorTable({ 仕事: 'red', reading: 'blue' }))
  assert.deepEqual(tagClasses(state), [
    ['#仕事', 'cm-tag cm-tag-red'],
    ['#Reading', 'cm-tag cm-tag-blue'],
    ['#仕事/会議', 'cm-tag'],
    ['#ほか', 'cm-tag'],
  ])
  // 表がない（読めていない）・欄がないときは色を付けない。
  assert.deepEqual(tagClasses(makeTagged(text, null)).map((x) => x[1]), ['cm-tag', 'cm-tag', 'cm-tag', 'cm-tag'])
  assert.deepEqual(tagClasses(make(text, text.length)).map((x) => x[1]), ['cm-tag', 'cm-tag', 'cm-tag', 'cm-tag'])
  // カーソルがタグの上にあっても色は付いたまま。
  assert.deepEqual(tagClasses(makeTagged(text, tagColorTable({ 仕事: 'red' }), { cursor: 1 }))[0], ['#仕事', 'cm-tag cm-tag-red'])
  // ソースの表示では付けない（タグの印そのものを出さない）。
  let source = makeTagged(text, tagColorTable({ 仕事: 'red' }))
  source = source.update({ effects: setMode.of('source') }).state
  assert.deepEqual(tagClasses(source), [])
})

test('タグの色：表を入れ替えると描き直す。中身が同じ表なら前の飾りのまま。変換中に入れ替わっても、終われば新しい色で描く', () => {
  const text = '#仕事 です\n\n次'
  let state = makeTagged(text, tagColorTable({ 仕事: 'red' }))
  assert.equal(tagClasses(state)[0][1], 'cm-tag cm-tag-red')
  const before = state.field(previewField)
  state = state.update({ effects: setTagColors.of(tagColorTable({ 仕事: 'red' })) }).state
  assert.equal(state.field(previewField), before, '同じ中身なら作り直さない')
  state = state.update({ effects: setTagColors.of(tagColorTable({ 仕事: 'green' })) }).state
  assert.equal(tagClasses(state)[0][1], 'cm-tag cm-tag-green')
  state = state.update({ effects: setTagColors.of(tagColorTable({})) }).state
  assert.equal(tagClasses(state)[0][1], 'cm-tag')
  state = state.update({ effects: setComposing.of(true) }).state
  state = state.update({ effects: setTagColors.of(tagColorTable({ 仕事: 'purple' })) }).state
  state = state.update({ effects: setComposing.of(false) }).state
  assert.equal(tagClasses(state)[0][1], 'cm-tag cm-tag-purple')
  // null を入れたら色を外す。
  state = state.update({ effects: setTagColors.of(null) }).state
  assert.equal(tagClasses(state)[0][1], 'cm-tag')
})

// ---- コードのかたまりのコピーのボタン（0.1.7、BL-030） ----

function makeCode(doc, { cursor = doc.length, mode = 'live', onCodeCopy = () => {} } = {}) {
  const ctx = { path: 'a/b.md', known: new Set() }
  if (onCodeCopy) ctx.onCodeCopy = onCodeCopy
  let state = parsed(EditorState.create({ doc, selection: EditorSelection.cursor(cursor), extensions: [noteMarkdown(), noteContext.of(ctx), previewField] }))
  if (mode !== 'live') state = state.update({ effects: setMode.of(mode) }).state
  return state
}

// ボタンの位置（行の番号）と、行に付いた印の行の番号。
function copyButtons(state) {
  const out = { buttons: [], lines: [] }
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    if (deco.spec.widget instanceof CodeCopyWidget) out.buttons.push(state.doc.lineAt(from).number)
    else if (/\bcm-code-copy-line\b/.test(deco.spec.class ?? '')) out.lines.push(state.doc.lineAt(from).number)
  })
  return out
}

const CODE_NOTE = '# 見出し\n\n```js\nconst a = 1\n```\n\n本文\n\n~~~\nb\n~~~\n\n- 項目\n  ```\n  c\n  ```\n\n> ```\n> d\n> ```\n\n    字下げのコード\n\n終わり'

test('コピーのボタンは、編集の表示とソースの表示の両方で、囲んだコードのかたまりの最初の行に出す。カーソルがかたまりの中でも出したまま', () => {
  const expected = { buttons: [3, 9, 14, 18], lines: [3, 9, 14, 18] }
  for (const mode of ['live', 'source']) {
    for (const cursor of [0, CODE_NOTE.indexOf('const'), CODE_NOTE.indexOf('> d') + 2, CODE_NOTE.length]) {
      assert.deepEqual(copyButtons(makeCode(CODE_NOTE, { mode, cursor })), expected, mode + ' ' + cursor)
    }
  }
})

test('コピーのボタンは、押したときの処理（onCodeCopy）がないときと、字下げのコードには出さない', () => {
  for (const mode of ['live', 'source', 'reading']) {
    assert.deepEqual(copyButtons(makeCode(CODE_NOTE, { mode, onCodeCopy: null })), { buttons: [], lines: [] }, mode)
  }
  // 図にした mermaid（カーソルが外にあるとき）は、図の部品が document を使うので、ここでは試せない。画面で確かめる。
  // カーソルを中に入れて文字で見せているときと、ソースの表示では、ふつうのコードとして出す
  const mermaid = '```mermaid\ngraph TD\n```\n\n本文'
  assert.deepEqual(copyButtons(makeCode(mermaid, { cursor: 5 })).buttons, [1])
  assert.deepEqual(copyButtons(makeCode(mermaid, { mode: 'source', cursor: 5 })).buttons, [1])
  assert.deepEqual(copyButtons(makeCode('本文\n\n    字下げのコード\n\n終わり')).buttons, [])
})

test('コピーする中身：囲みの行を除いた中身だけ。引用の > と箇条書きの字下げは外し、中の空の行は残す', () => {
  const at = (doc, line = 1) => codeBlockText(makeCode(doc), makeCode(doc).doc.line(line).from)
  assert.equal(at('```js\nconst a = 1\n\n  let b\n```\n'), 'const a = 1\n\n  let b')
  assert.equal(at('~~~\nt\n~~~'), 't')
  assert.equal(at('> ```\n> a\n>\n>   b\n> ```\n'), 'a\n\n  b')
  assert.equal(at('- x\n  ```\n  code\n\n    more\n  ```\n', 2), 'code\n\n  more')
  // 一番外のかたまりの ``` の前の空白は、その数まで中の行から外す
  assert.equal(at('  ```\n  a\n    b\n c\n  ```'), 'a\n  b\nc')
  // 閉じていないかたまりは末尾まで。空のかたまりは空の文字
  assert.equal(at('```\nunclosed\nx'), 'unclosed\nx')
  assert.equal(at('```\n```'), '')
  // かたまりの最初の行でなければ null
  assert.equal(at('本文\n\n```\na\n```'), null)
  assert.equal(at('```\na\n```', 2), null)
})

test('コピーのボタンを押すと、そのときのノートの onCodeCopy に、ボタンの行のかたまりの中身を渡す', () => {
  const calls = []
  const state = makeCode('本文\n\n```sh\nnpm test\n```\n\n```\nsecond\n```', { onCodeCopy: (text) => calls.push(text) })
  askCodeCopy({ state }, state.doc.line(3).from)
  askCodeCopy({ state }, state.doc.line(7).from)
  askCodeCopy({ state }, state.doc.line(1).from)
  assert.deepEqual(calls, ['npm test', 'second'])
  // 部品は1つを使い回す。押してもエディターに渡さない
  const widget = new CodeCopyWidget(() => {})
  assert.equal(widget.eq(new CodeCopyWidget(() => {})), true)
  assert.equal(widget.ignoreEvent(), true)
})

test('callout の題の部品：題の中のリンクや画像の行き先が一覧の変化で変わったら描き直す（エディターの外で足した画像を題の中にも出すため）', () => {
  const ctxA = { path: 'a.md', known: new Set(['b.md']), assets: new Set(['x.png']) }
  const ctxSame = { ...ctxA, known: new Set(['b.md']), assets: new Set(['x.png']) }
  const ctxB = { ...ctxA, assets: new Set(['x.png', 'y.png']) }
  const ctxC = { ...ctxA, known: new Set(['b.md', 'c.md']) }
  const titled = (ctx) => new CalloutTitleWidget('tip', 'tip', '![[y.png]] [[c]]', ctx)
  assert.equal(titled(ctxA).eq(titled(ctxSame)), true, '中身が同じ一覧なら描き直さない')
  assert.equal(titled(ctxA).eq(titled(ctxB)), false, '画像の一覧が変わった')
  assert.equal(titled(ctxA).eq(titled(ctxC)), false, 'ノートの一覧が変わった')
  const plain = (ctx) => new CalloutTitleWidget('tip', 'tip', '', ctx)
  assert.equal(plain(ctxA).eq(plain(ctxB)), true, '題がなければ一覧は見ない')
})

test('表の部品：マスの中のリンクや画像の行き先が一覧の変化で変わったら描き直す（エディターの外で足した画像を表の中にも出すため）', () => {
  const source = '| 画像 | リンク |\n|---|---|\n| ![[y.png\\|80]] | [[c]] |'
  const ctxA = { path: 'a.md', known: new Set(['b.md']), assets: new Set(['x.png']) }
  const ctxSame = { ...ctxA, known: new Set(['b.md']), assets: new Set(['x.png']) }
  const ctxB = { ...ctxA, assets: new Set(['x.png', 'y.png']) }
  const ctxC = { ...ctxA, known: new Set(['b.md', 'c.md']) }
  const table = (ctx) => new TableWidget(source, ctx, false)
  assert.equal(table(ctxA).eq(table(ctxSame)), true, '中身が同じ一覧なら描き直さない')
  assert.equal(table(ctxA).eq(table(ctxB)), false, '画像の一覧が変わった')
  assert.equal(table(ctxA).eq(table(ctxC)), false, 'ノートの一覧が変わった')
})

test('表の見分け（0.1.18）：一番上の段の表に、何番目の表か・見出し・同じ見出しの表のうち何番目かを付け、ノートにある表の一覧も持たせる', () => {
  const t = (h) => `| ${h} | 値 |\n| --- | --- |\n| a | 1 |`
  const text = [t('名前'), t('ほか'), '> ' + t('引用').split('\n').join('\n> '), t('名前')].join('\n\nあいだの文\n\n') + '\n\n終わり'
  const keys = widgetsOf(make(text, text.length), TableWidget).map((widget) => widget.key)
  assert.deepEqual(keys.map(({ index, nth, head }) => ({ index, nth, head })), [
    { index: 0, nth: 0, head: ['名前', '値'] },
    { index: 1, nth: 0, head: ['ほか', '値'] },
    { index: 2, nth: 1, head: ['名前', '値'] },
  ])
  assert.equal(keys[0].present.size, 3)
  // カーソルを1つ目の表に入れて文字のまま見せても、ほかの表の番号は変わらない。
  const inside = widgetsOf(make(text, 3), TableWidget).map((widget) => widget.key.index)
  assert.deepEqual(inside, [1, 2])
})
