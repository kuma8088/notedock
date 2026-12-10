import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { defaultKeymap, toggleComment } from '@codemirror/commands'
import { ensureSyntaxTree } from '@codemirror/language'
import { searchKeymap, selectNextOccurrence } from '@codemirror/search'
import { EditorSelection, EditorState } from '@codemirror/state'

import { HOTKEY_COMMANDS } from '../src/hotkeys.mjs'
import { t } from '../src/i18n/index.mjs'
import { keyLabel } from '../src/keys.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { hrefAt, madeTaskLine, noteContext, taskTableField } from '../src/preview.mjs'
import { buildTaskTable } from '../src/task-check.mjs'
import { checklistSpec, commentSpec } from '../src/toolbar.mjs'

// 0.1.7：Obsidian 1.15.1 の最初からのキー4つ（Cmd+L、Cmd+/、Cmd+D、Option+Enter）。本人の決定 A-004 log-020。
// 作ったあとの本人の答え（「1A 2B 3B」）：「タスクにする」で作った行では Cmd+L を効かせない、チェックのボタンも Cmd+L と同じ動き、
// 使えなくなった2つ（次の同じ語も選ぶ、HTML のコメント）は別のキー（Cmd+Option+X、Cmd+Option+/）に移す。

function make(doc, from = doc.length, to = from) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(from, to),
    extensions: [noteMarkdown(), EditorState.allowMultipleSelections.of(true), noteContext.of({ path: 'a/b.md', known: new Set(['a/c.md']) })],
  })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return state
}
const apply = (state, spec) => {
  const next = state.update(spec).state
  ensureSyntaxTree(next, next.doc.length, 5000)
  return next
}
const text = (state) => state.doc.toString()
// 行の全部を選んで Cmd+L を押したあとの文字。
const checklist = (doc) => {
  const state = make(doc, 0, doc.length)
  return text(apply(state, checklistSpec(state).spec))
}

// ---- Cmd+L（editor:toggle-checklist-status） ----

test('Cmd+L とチェックのボタンは Obsidian と同じく、文字→空の箱→[x]→空の箱と回り、箱は外さない', () => {
  assert.equal(checklist('a'), '- [ ] a')
  assert.equal(checklist('- a'), '- [ ] a')
  assert.equal(checklist('- [ ] a'), '- [x] a')
  assert.equal(checklist('- [x] a'), '- [ ] a')
  assert.equal(checklist('- [X] a'), '- [ ] a')
  assert.equal(checklist('- [/] a'), '- [ ] a', 'x 以外の印も埋まった箱として扱う')
  assert.equal(checklist(''), '- [ ] ')
  assert.equal(checklist('# 見出し'), '- [ ] # 見出し')
})

test('Cmd+L は番号・記号・字下げ・引用の > を残す', () => {
  assert.equal(checklist('1. a'), '1. [ ] a')
  assert.equal(checklist('1. [ ] a'), '1. [x] a')
  assert.equal(checklist('3) a'), '3) [ ] a')
  assert.equal(checklist('* a'), '* [ ] a')
  assert.equal(checklist('  - a'), '  - [ ] a')
  assert.equal(checklist('\t- [x] a'), '\t- [ ] a')
  assert.equal(checklist('> a'), '> - [ ] a')
  assert.equal(checklist('> - [ ] a'), '> - [x] a')
  assert.equal(checklist('> > a'), '> > - [ ] a')
})

test('Cmd+L で複数の行を選んだときは、Obsidian と同じく行の組み合わせで決まる', () => {
  assert.equal(checklist('- [ ] a\n- [x] b'), '- [x] a\n- [x] b', '空の箱が1つでもあれば全部 [x]')
  assert.equal(checklist('- [x] a\n- [x] b'), '- [ ] a\n- [ ] b', '全部埋まっていれば全部空の箱')
  assert.equal(checklist('a\n\nb'), '- [ ] a\n\n- [ ] b', '空の行はそのまま')
  // 箱のない行が混ざると、箱のある行は箱が外れる（Obsidian 1.15.1 の toggleCheckList のコードのまま）。
  assert.equal(checklist('- [ ] a\nb'), '- a\n- [ ] b')
})

test('Cmd+L はカーソルの行だけを変え、行の全体を選んだときは次の行に付けない', () => {
  const doc = 'あ\nい'
  const state = make(doc, 0, 2)
  assert.equal(text(apply(state, checklistSpec(state).spec)), '- [ ] あ\nい')
  const empty = make('')
  const next = apply(empty, checklistSpec(empty).spec)
  assert.equal(next.selection.main.head, 6, 'カーソルは箱のあとへ行く')
})

// 「タスクにする」で作った行。行き先が表のタスクで、表示名が →タスク のリンクがちょうど1つある行（編集の表示で、行の頭にタスクの箱を出す行）。
const NOTE = 'Daily/2026-12-06.md'
const TASKS = buildTaskTable([{ path: 'Tasks/x.md', title: '買い物', status: '未着手' }, { path: 'Tasks/y.md', title: '洗濯', status: '完了' }])
function makeTask(doc, { table = TASKS, from = 0, to = doc.length } = {}) {
  const state = EditorState.create({
    doc,
    selection: EditorSelection.single(from, to),
    extensions: [noteMarkdown(), noteContext.of({ path: NOTE, known: new Set(['tasks/x.md', 'tasks/y.md']) }), taskTableField.init(() => table)],
  })
  ensureSyntaxTree(state, state.doc.length, 5000)
  return state
}
const madeLines = (state) => Array.from({ length: state.doc.lines }, (_, i) => madeTaskLine(state, state.doc.line(i + 1)))

test('作った形の行は、[[ ]] と Markdown のリンクのどちらの書き方でも見分ける', () => {
  assert.deepEqual(madeLines(makeTask('- [[Tasks/x|→タスク]] 買い物')), [true])
  assert.deepEqual(madeLines(makeTask('- [→タスク](../Tasks/x.md) 買い物')), [true], '「タスクにする」が書く形')
  assert.deepEqual(madeLines(makeTask('> - [ ] [→タスク](../Tasks/y.md) 洗濯')), [true], '引用の中、0.1.4 の箱つきの行')
  assert.deepEqual(madeLines(makeTask('買い物 [→タスク](../Tasks/x.md)\n- 次の行')), [true, false])
})

test('作った形でない行は見分けない（タスクの表と同じ決め方）', () => {
  assert.deepEqual(madeLines(makeTask('- [[Tasks/x]] 買い物')), [false], '表示名が →タスク でないリンクは、行の箱が本物のまま')
  assert.deepEqual(madeLines(makeTask('- [→タスク](../Tasks/なくなった.md) 買い物')), [false], '行き先が表のタスクでない')
  assert.deepEqual(madeLines(makeTask('- [→タスク](../Tasks/x.md) と [→タスク](../Tasks/y.md)')), [false], '→タスク が2つ')
  assert.deepEqual(madeLines(makeTask('## [→タスク](../Tasks/x.md) 見出し')), [false], '見出し')
  assert.deepEqual(madeLines(makeTask('![[Tasks/x|→タスク]]')), [false], '埋め込み')
  assert.deepEqual(madeLines(makeTask('| a |\n| - |\n| [→タスク](../Tasks/x.md) |')), [false, false, false], '表のマス')
  assert.deepEqual(madeLines(makeTask('- [→タスク](https://example.com/Tasks/x.md) 外')), [false], '外への URL')
})

test('タスクの表をまだ読めていないときは、→タスク のリンクが1つある行を作った形の行とみなす（書き換えないほうに倒す）', () => {
  assert.deepEqual(madeLines(makeTask('- [→タスク](../Tasks/なくなった.md) 買い物\n- ふつうの行', { table: null })), [true, false])
  assert.deepEqual(madeLines(makeTask('- [[Tasks/x]] 買い物', { table: null })), [false])
  assert.deepEqual(madeLines(makeTask('- [→タスク](https://example.com/x.md) 外', { table: null })), [false], '外への URL は数えない')
  assert.deepEqual(madeLines(makeTask('## [→タスク](../Tasks/x.md)', { table: null })), [false], '見出し')
})

test('Cmd+L とチェックのボタンは、作った形の行を変えず、ほかの行だけで Obsidian の決まりを当てる', () => {
  const isTask = (state) => (line) => madeTaskLine(state, line)
  const only = makeTask('- [→タスク](../Tasks/x.md) 買い物')
  assert.deepEqual(checklistSpec(only, isTask(only)), { spec: null, skipped: 1 }, 'ファイルを書き換えない')
  // 作った形の行（箱がない）を数えると、箱のない行があることになり、ほかの行の箱が外れてしまう。
  const doc = '- [ ] a\n- [→タスク](../Tasks/x.md) 買い物\n- [x] b'
  const mixed = makeTask(doc)
  const { spec, skipped } = checklistSpec(mixed, isTask(mixed))
  assert.equal(skipped, 1)
  assert.equal(text(apply(mixed, spec)), '- [x] a\n- [→タスク](../Tasks/x.md) 買い物\n- [x] b')
  const plain = makeTask('- [ ] a')
  assert.deepEqual(checklistSpec(plain, isTask(plain)).skipped, 0)
})

test('構文の木をまだ読めていないときも、→タスク のある行は作った形の行とみなす（書き換えないほうに倒す）', () => {
  // 言語のない状態では ensureSyntaxTree が null を返す（長いノートで、行まで読み終わらないときと同じ）。
  const state = EditorState.create({ doc: '- [→タスク](../Tasks/x.md) 買い物\n- ふつうの行', extensions: [taskTableField.init(() => TASKS)] })
  assert.equal(ensureSyntaxTree(state, state.doc.length, 200), null)
  assert.deepEqual(madeLines(state), [true, false])
})

test('Cmd+L とチェックのボタンは、表の行では何もしない（表でない行だけを変える）', () => {
  const table = '| a | b |\n| - | - |\n| c | d |'
  for (const at of [0, table.indexOf('c')]) {
    const state = make(table, at)
    assert.deepEqual(checklistSpec(state), { spec: null, skipped: 0 }, `位置 ${at}`)
  }
  assert.deepEqual(checklistSpec(make(table, 0, table.length)), { spec: null, skipped: 0 }, '表の全部を選んだとき')
  assert.equal(checklist('前\n\n' + table), '- [ ] 前\n\n' + table, '表と表でない行を一緒に選んだら、表でない行だけ')
  assert.deepEqual(checklistSpec(make('\n\n', 0, 2)), { spec: null, skipped: 0 }, '空の行だけを選んだとき')
  assert.deepEqual(checklistSpec(make('  | a |\n  | - |\n  | c |', 0)), { spec: null, skipped: 0 }, '字下げした表の頭の行')
})

test('Cmd+L は見出しとコードの行にも箱を付ける（Obsidian 1.15.1 の toggleCheckList は、この行を除かない）', () => {
  assert.equal(checklist('# 見出し'), '- [ ] # 見出し')
  const fenced = '```\nfoo\n```'
  const state = make(fenced, fenced.indexOf('foo'))
  assert.equal(text(apply(state, checklistSpec(state).spec)), '```\n- [ ] foo\n```')
})

test('Cmd+L とチェックのボタンは同じ処理を通り、作った形の行では知らせを出す', () => {
  const body = main.slice(main.indexOf('function toggleChecklist('), main.indexOf('\n}\n', main.indexOf('function toggleChecklist(')))
  assert.match(body, /checklistSpec\(target\.state, \(line\) => madeTaskLine\(target\.state, line\)\)/)
  assert.match(body, /if \(spec\) target\.dispatch\(spec/)
  assert.match(body, /if \(skipped > 0\) hint\(t\(mode === 'source' \? 'main\.taskLine\.hintSource' : 'main\.taskLine\.hint'\)\)/, 'ソースの表示では箱が出ないので、別の文')
  assert.equal(t('main.taskLine.hint'), 'タスクの行は、チェックボックスを押して完了にします')
  assert.equal(t('main.taskLine.hintSource'), 'タスクの行は、「編集」の表示でチェックボックスを押して完了にします')
  // 「編集」は表示を切り替えるボタンの名前と同じ言葉にする
  assert.ok(t('main.taskLine.hintSource').includes(`「${t('html.mode-live.label')}」`))
  // 英語の文も checkbox にそろえる（A-004 log-052 の7）
  const en = fs.readFileSync(new URL('../src/i18n/main.mjs', import.meta.url), 'utf8')
  assert.match(en, /'main\.taskLine\.hint': 'To complete a task line, click its checkbox',/)
  assert.match(en, /'main\.taskLine\.hintSource': 'To complete a task line, click its checkbox in Edit view',/)
  assert.match(main, /\n  task: \(\) => toggleChecklist\(view\),\n/, 'チェックのボタン')
})

// ---- Cmd+/（editor:toggle-comments） ----

// 2回押すと元に戻るか。first は1回目のあとの文字。
function roundTrip(doc, from, to, first) {
  let state = make(doc, from, to)
  state = apply(state, commentSpec(state))
  assert.equal(text(state), first)
  state = apply(state, commentSpec(state))
  assert.equal(text(state), doc, '2回目で元に戻る')
  return state
}

test('Cmd+/ はカーソルの語を %% で囲み、語を選んだままにする', () => {
  const doc = 'foo bar baz'
  let state = make(doc, 5)
  state = apply(state, commentSpec(state))
  assert.equal(text(state), 'foo %%bar%% baz')
  assert.equal(state.sliceDoc(state.selection.main.from, state.selection.main.to), 'bar')
  roundTrip(doc, 5, 5, 'foo %%bar%% baz')
})

test('Cmd+/ は語のない所では %%%% を入れ、カーソルを間に置く', () => {
  const doc = 'foo  bar'
  let state = make(doc, 4)
  state = apply(state, commentSpec(state))
  assert.equal(text(state), 'foo %%%% bar')
  assert.equal(state.selection.main.head, 6)
  roundTrip(doc, 4, 4, 'foo %%%% bar')
})

test('Cmd+/ は選んだ所を囲み、もう一度で外す（1行・複数行・行の途中から・次の行の頭まで）', () => {
  roundTrip('あいう えお', 0, 3, '%%あいう%% えお')
  roundTrip('a\nb\nc', 0, 3, '%%a\nb%%\nc')
  roundTrip('abc\ndef', 1, 5, 'a%%bc\nd%%ef')
  roundTrip('a\nb\n', 0, 4, '%%a\nb\n%%')
})

test('Cmd+/ はコメントの中なら %% を外す（カーソルが端にあっても）', () => {
  const doc = '前 %%メモ%% 後'
  for (const at of [doc.indexOf('メ'), doc.indexOf('%%'), doc.lastIndexOf('%%') + 2]) {
    const state = make(doc, at)
    assert.equal(text(apply(state, commentSpec(state))), '前 メモ 後', `位置 ${at}`)
  }
  const block = '%%\n行1\n行2\n%%\n本文'
  const state = make(block, block.indexOf('行2'))
  assert.equal(text(apply(state, commentSpec(state))), '\n行1\n行2\n\n本文')
})

test('Cmd+/ は端がコメントにかかる選択を、そのコメントまで広げて1つにする', () => {
  const doc = 'aa %%bb%% cc'
  const state = make(doc, doc.indexOf('b') + 1, doc.length)
  assert.equal(text(apply(state, commentSpec(state))), 'aa %%bb cc%%')
  const head = make(doc, 0, doc.indexOf('b') + 1)
  assert.equal(text(apply(head, commentSpec(head))), '%%aa bb%% cc')
})

test('Cmd+/ はコードの中の %% を数えない', () => {
  const doc = '`a %% b` テキスト'
  const state = make(doc, doc.indexOf('テ') + 1)
  assert.equal(text(apply(state, commentSpec(state))), '`a %% b` %%テキスト%%')
})

test('Cmd+/ はコードのかたまりの中身の行では何もせず、次の割り当て（0.1.6 までの Cmd+/）にキーを渡し、もう一度押すと元に戻る', () => {
  // 次の割り当て（defaultKeymap の Mod-/）を、キーと同じ順に動かす。
  const press = (state) => {
    const spec = commentSpec(state)
    if (spec !== null) return apply(state, spec)
    let next = null
    assert.equal(toggleComment({ state, dispatch: (tr) => { next = tr.state } }), true)
    ensureSyntaxTree(next, next.doc.length, 5000)
    return next
  }
  const pass = (doc, from, to = from) => {
    const state = make(doc, from, to)
    assert.equal(commentSpec(state), null, `${JSON.stringify(doc)} の ${from}-${to}`)
    const once = press(state)
    assert.notEqual(text(once), doc)
    assert.equal(text(press(once)), doc, `${JSON.stringify(doc)} の ${from}-${to} は2回で元に戻る`)
  }
  const fenced = '前\n\n```js\nfoo\nbar\n```\n後'
  const foo = fenced.indexOf('foo')
  for (const at of [foo, foo + 1, foo + 3]) pass(fenced, at)
  pass(fenced, foo, fenced.indexOf('bar') + 3)
  const indented = '前\n\n    foo\n\n後'
  for (const at of [indented.indexOf('    foo'), indented.indexOf('foo'), indented.indexOf('foo') + 3]) pass(indented, at)
  pass('前\n\n    foo', '前\n\n    foo'.length)
  const body = main.slice(main.indexOf('function runSpec('), main.indexOf('\n}\n', main.indexOf('function runSpec(')))
  assert.match(body, /if \(!spec\) return false/, '何もしないときは false を返し、次の割り当てに渡す')
})

test('Cmd+/ は囲みの ``` の行、インラインのコードの中、コードの外から中までの選択では何もしない（キーも渡さない）', () => {
  // 渡すと <!-- --> で囲まれた所がコードでなくなり（囲みの行ならかたまりが閉じなくなり）、もう一度押しても外れない。
  const nothing = (doc, from, to = from) => assert.deepEqual(commentSpec(make(doc, from, to)), {}, `${JSON.stringify(doc)} の ${from}-${to}`)
  const fenced = '前\n\n```js\nfoo\n```\n後'
  const open = fenced.indexOf('```')
  const close = fenced.lastIndexOf('```')
  for (const at of [open, open + 3, open + 5, close, close + 3]) nothing(fenced, at)
  nothing(fenced, 0, fenced.indexOf('foo') + 1)
  nothing(fenced, fenced.indexOf('foo'), fenced.length)
  const inline = 'a `foo` b'
  for (const at of [inline.indexOf('`') + 1, inline.indexOf('foo') + 1, inline.lastIndexOf('`')]) nothing(inline, at)
  nothing(inline, 0, inline.indexOf('foo') + 1)
  nothing(inline, inline.indexOf('foo') + 1, inline.length)
  const two = '```\na\n```\n\n```\nb\n```'
  nothing(two, two.indexOf('a'), two.indexOf('b'))
  // コードのすぐ外では、今までどおり囲む。
  for (const at of [inline.indexOf('`'), inline.lastIndexOf('`') + 1]) {
    const state = make(inline, at)
    assert.equal(text(apply(state, commentSpec(state))), inline.slice(0, at) + '%%%%' + inline.slice(at), `位置 ${at}`)
  }
  const after = make(fenced, fenced.length)
  assert.equal(text(apply(after, commentSpec(after))), fenced.replace(/後$/, '%%後%%'))
})

// ---- Option+Enter（editor:follow-link） ----

test('Option+Enter で開くのは、カーソルのあるリンクの行き先（押したときと同じ）', () => {
  const at = (doc, needle, shift = 1) => hrefAt(make(doc), doc.indexOf(needle) + shift)
  assert.equal(at('前 [[c]] 後', 'c'), '/a/c.md')
  assert.equal(at('前 [[c]] 後', ']]', 2), '/a/c.md', 'リンクのすぐ後ろでも開く')
  assert.equal(at('前 [[c|名前]] 後', '名前'), '/a/c.md')
  assert.equal(at('前 [文字](../x.md) 後', '文字'), '../x.md')
  assert.equal(at('前 [文字](https://example.com/a) 後', 'example'), 'https://example.com/a')
  assert.equal(at('前 <https://example.com/b> 後', 'example'), 'https://example.com/b')
  assert.equal(at('前 https://example.com/c 後', 'example'), 'https://example.com/c')
})

test('Option+Enter はリンクでない所・開けないファイル・画像では何も開かない', () => {
  const at = (doc, needle) => hrefAt(make(doc), doc.indexOf(needle) + 1)
  assert.equal(at('ただの 文字', '文字'), null)
  assert.equal(at('前 [[資料.pdf]] 後', '資料'), null)
  assert.equal(at('前 ![絵](x.png) 後', '絵'), null)
  assert.equal(at('前 ![絵](x.png) 後', 'png'), null, '画像の URL の上でも開かない')
})

// ---- 移した2つ（Cmd+Option+X、Cmd+Option+/） ----

// 0.1.6 までの Cmd+D（searchKeymap の Mod-d）と Cmd+/（defaultKeymap の Mod-/）の動きと同じものか。
test('Cmd+Option+/ は、今まで Cmd+/ でできた HTML のコメント（<!-- -->）で行を囲み、もう一度で外す', () => {
  assert.equal(defaultKeymap.find((binding) => binding.key === 'Mod-/')?.run, toggleComment, '0.1.6 までの Cmd+/ と同じ処理')
  let state = make('a\nb\nc', 0, 3)
  const run = (s) => {
    let next = null
    assert.equal(toggleComment({ state: s, dispatch: (tr) => { next = tr.state } }), true)
    return next
  }
  state = run(state)
  assert.equal(text(state), '<!-- a\nb -->\nc')
  state = run(state)
  assert.equal(text(state), 'a\nb\nc')
})

test('Cmd+Option+X は、今まで Cmd+D でできた「カーソルの語と同じ語を次々に選ぶ」', () => {
  assert.equal(searchKeymap.find((binding) => binding.key === 'Mod-d')?.run, selectNextOccurrence, '0.1.6 までの Cmd+D と同じ処理')
  let state = make('foo bar foo foo', 1)
  const run = (s) => {
    let next = null
    selectNextOccurrence({ state: s, dispatch: (tr) => { next = tr.state } })
    return next
  }
  state = run(state)
  assert.deepEqual(state.selection.ranges.map((r) => [r.from, r.to]), [[0, 3]], '1回目はカーソルの語')
  state = run(state)
  state = run(state)
  assert.deepEqual(state.selection.ranges.map((r) => [r.from, r.to]), [[0, 3], [8, 11], [12, 15]])
})

// ---- キーの割り当てと案内 ----

const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')

test('4つのキーと移した2つのキーは、CodeMirror の最初からのキー（Mod-d、Mod-/）より先に割り当てる', () => {
  // 0.1.8 からキーは settings.json の hotkeys で変えられる（hotkeys.mjs）。既定のキーと、押したときの動き、並びを見る。
  const body = main.slice(main.indexOf('function editorKeysFor('), main.indexOf('\n}\n', main.indexOf('function editorKeysFor(')))
  const ours = body.indexOf('...HOTKEY_COMMANDS.map(')
  assert.ok(ours >= 0, '変えられるコマンドのキーを入れる')
  assert.ok(ours < body.indexOf('...searchKeymap') && ours < body.indexOf('...defaultKeymap'), '最初からのキーより先')
  const runs = main.slice(main.indexOf('const HOTKEY_RUNS = {'), main.indexOf('\n}\n', main.indexOf('const HOTKEY_RUNS = {')))
  const pairs = [
    ['checklist', 'Mod-l', 'checklist: toggleChecklist,'],
    ['comment', 'Mod-/', 'comment: runSpec(commentSpec),'],
    ['deleteLine', 'Mod-d', '  deleteLine,'],
    ['followLink', 'Alt-Enter', 'followLink: followLinkAtCursor,'],
    ['selectNext', 'Mod-Alt-x', 'selectNext: selectNextOccurrence,'],
    ['htmlComment', 'Mod-Alt-/', 'htmlComment: toggleComment,'],
  ]
  for (const [id, key, run] of pairs) {
    assert.equal(HOTKEY_COMMANDS.find((command) => command.id === id)?.key, key, `${id} の既定は ${key}`)
    assert.ok(runs.includes(run), `${id} の動き`)
  }
})

test('チェックのボタンの名前にキーを書き、Windows では Ctrl+L と出す', () => {
  assert.match(html, /aria-label="Checklist" data-hint="Checklist item \(Cmd\+L\)"/)
  assert.equal(keyLabel('チェック項目（Cmd+L）', false), 'チェック項目（Ctrl+L）')
})
