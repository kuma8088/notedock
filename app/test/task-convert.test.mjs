import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { EditorState, Text } from '@codemirror/state'

import { createLostText, menuHint, hasTaskLink, historyLinkChange, leftoverText, goneFromList, trashedWith, notLinkedText, planAfterCreate, undoneText } from '../src/task-convert.mjs'
import { canUndoDirectly, createFailedText, createdText, linkChange, linkRemoval, lineStillThere, menuForLine, reasonText, selectedAt, taskForDocLine, taskLinkText, taskRequestBody } from '../src/task-convert.mjs'
import { expectedTaskPath, moveChanges, moveUndoChange, movedBody, checkboxRemoval, periodicRootOf, checkboxLeftOut, sameLineAfterWait, taskLinkCount, undoFailedText } from '../src/task-convert.mjs'
import { EditorSelection, Transaction } from '@codemirror/state'
import { history, isolateHistory, redo, undo, undoDepth } from '@codemirror/commands'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { noteContext, previewField } from '../src/preview.mjs'
import { frontmatterGuard } from '../src/modes.mjs'
import { buildTaskNote } from '../src/tasks.mjs'
import { parsed } from './parsed.mjs'

const ROOT = '90_Periodic'
const MONTH = '90_Periodic/2026/Monthly/2026-05.md'
const known = new Set([MONTH, 'Tasks/2026-11-24-既存.md'])
const NOTE = [
  '---',
  'month: 2026-05',
  '---',
  '',
  '## Target',
  '',
  '- [ ] 週4本配信 × 4-5週 = **16-20本公開**',
  '- [[2026-W18]] (5/4-5/10)',
  '\t- YouTube',
  '\t\t- [ ] 動画4本公開  ',
  '- ',
  '- もうある [[Tasks/2026-11-24-既存|→タスク]]',
].join('\n')

const docOf = (text) => EditorState.create({ doc: text }).doc

test('タスクにできる行だけメニューを出す', () => {
  const doc = docOf(NOTE)
  const ctx = { path: MONTH, periodicRoot: ROOT, known }
  assert.equal(menuForLine(taskForDocLine(doc, 7, ctx)), true)
  assert.equal(menuForLine(taskForDocLine(doc, 5, ctx)), false) // 見出し
  assert.equal(menuForLine(taskForDocLine(doc, 8, ctx)), false) // 週のリンクの行
  assert.equal(menuForLine(taskForDocLine(doc, 9, ctx)), true) // 分野の行も箇条書きなので選べる
  assert.equal(menuForLine(taskForDocLine(doc, 11, ctx)), false) // 中身のない行
  assert.equal(menuForLine(taskForDocLine(doc, 12, ctx)), false) // もうリンクがある
  assert.equal(menuForLine(taskForDocLine(doc, 2, ctx)), false) // プロパティ
  assert.equal(menuForLine(taskForDocLine(doc, 0, ctx)), false)
  assert.equal(menuForLine(taskForDocLine(doc, 99, ctx)), false)
  // 週・月・四半期でないノートでも出す（0.1.5 G）
  assert.equal(menuForLine(taskForDocLine(doc, 7, { ...ctx, path: 'メモ.md' })), true)
  // 日付のノートの置き場がまだ分からないときも、選べる行なら出す（選んだあとで待つ）。選べない行では出さない
  assert.equal(menuForLine(taskForDocLine(doc, 7, { ...ctx, periodicRoot: null, periodicUnknown: true })), true)
  assert.equal(menuForLine(taskForDocLine(doc, 5, { ...ctx, periodicRoot: null, periodicUnknown: true })), false)
})

test('note のノートでは、箇条書きの行で文字を選んでいないときだけメニューを出す。画像の行では、どのノートでも横取りしない', () => {
  const text = ['# 見出し', '買い物に行く', '![[写真.png]]', '- ![](a.png) ![[b.png]]', '- 画像のあと ![[c.png]]', '', '| a | b |', '|---|---|', '| c | d |', '- 箇条書きの行', '文のあと ![[d.png]]'].join('\n')
  const doc = Text.of(text.split('\n'))
  const ctx = { path: 'Notes/メモ.md', periodicRoot: ROOT, known }
  const menu = (line, opts) => menuForLine(taskForDocLine(doc, line, ctx), opts)
  assert.equal(menu(10), true) // 箇条書きの行
  assert.equal(menu(10, { selected: true }), false) // 文字を選んでいるときは、ブラウザーのメニュー（コピー・貼り付けなど）のまま
  assert.equal(menu(2), false) // ただの文の行もブラウザーのメニューのまま（0.1.5 G のレビュー中3）
  assert.equal(menu(11), false) // 画像もあるただの文の行
  assert.equal(menu(1), false) // 見出し
  assert.equal(menu(6), false) // 空の行
  assert.equal(menu(9), false) // 表の行
  assert.equal(menu(3), false) // 画像だけの行
  assert.equal(menu(4), false) // 画像だけの箇条書きの行
  assert.equal(menu(5), true) // 文もある箇条書きの行
  assert.equal(menu(5, { onMedia: true }), false) // 画像の上で右クリック
  assert.equal(menu(10, { onMedia: true }), false)
  // ただの文の行・画像だけの行も、ボタンやキーでは今までどおりタスクにできる
  assert.equal(taskForDocLine(doc, 2, ctx).ok, true)
  assert.equal(taskForDocLine(doc, 3, ctx).ok, true)
  // 月のノートは、ただの文の行と文字を選んでいるときも今までどおり出す
  const month = Text.of(['- ![[写真.png]]', '- 箇条書き', 'ただの文'])
  const monthMenu = (line, opts) => menuForLine(taskForDocLine(month, line, { ...ctx, path: MONTH }), opts)
  assert.equal(monthMenu(2, { selected: true }), true)
  assert.equal(monthMenu(3), true)
  // 画像の上・画像だけの行では、月のノートでも出さない（どのノートでも。レビュー小1）
  assert.equal(monthMenu(2, { onMedia: true }), false)
  assert.equal(monthMenu(1), false)
  // タスクのノートも同じ
  const task = buildTaskNote({ title: '親', due: '2026-06-04' }) + 'ただの文\n- ![[写真.png]]\n'
  const taskDoc = Text.of(task.split('\n'))
  const taskMenu = (needle, opts) => menuForLine(taskForDocLine(taskDoc, task.split('\n').findIndex((l) => l.includes(needle)) + 1, { ...ctx, path: 'Tasks/親.md' }), opts)
  assert.equal(taskMenu('ただの文', { selected: true }), true)
  assert.equal(taskMenu('写真'), false)
  // 置き場がまだ分からないときは、ふつうのノートと同じ決まり（問い合わせが失敗し続けても横取りし続けないように。0.1.5 G 再レビュー小B）。
  // 箇条書きの行で文字を選んでいないときだけ出す（選んだあとで問い合わせて待つ）。ただの文の行・選んだ文字の上・画像だけの行・画像の上では出さない
  const unknown = { ...ctx, periodicRoot: null, periodicUnknown: true }
  assert.equal(taskForDocLine(doc, 2, unknown).reason, 'periodic-unknown')
  assert.equal(menuForLine(taskForDocLine(doc, 10, unknown)), true)
  assert.equal(menuForLine(taskForDocLine(doc, 5, unknown)), true)
  assert.equal(menuForLine(taskForDocLine(doc, 10, unknown), { selected: true }), false)
  assert.equal(menuForLine(taskForDocLine(doc, 2, unknown)), false)
  assert.equal(menuForLine(taskForDocLine(doc, 11, unknown)), false)
  assert.equal(menuForLine(taskForDocLine(doc, 3, unknown)), false)
  assert.equal(menuForLine(taskForDocLine(doc, 10, unknown), { onMedia: true }), false)
  // 月のノートのただの文の行も、置き場が分かるまでは出さない（分かれば出る）
  assert.equal(menuForLine(taskForDocLine(month, 3, { ...unknown, path: MONTH })), false)
  assert.equal(menuForLine(taskForDocLine(month, 2, { ...unknown, path: MONTH })), true)
})

test('右クリックを「文字を選んでいる」と見るのは、選んだ範囲の中で右クリックしたときだけ（0.1.5 G 再レビュー中A）', () => {
  const range = { from: 10, to: 20 }
  assert.equal(selectedAt(range, 10), true) // 範囲の始まり
  assert.equal(selectedAt(range, 15), true)
  assert.equal(selectedAt(range, 20), true) // 範囲の終わり
  assert.equal(selectedAt(range, 9), false) // 範囲の外（コピーしたあと別の行を右クリック）
  assert.equal(selectedAt(range, 21), false)
  assert.equal(selectedAt({ from: 15, to: 15 }, 15), false) // 選んでいない（カーソルだけ）
  assert.equal(selectedAt(range, null), false)
  assert.equal(selectedAt(null, 15), false)
  // CodeMirror の選択（後ろから選んでも from < to）でも同じ
  const state = EditorState.create({ doc: '- 一行目\n- 二行目', selection: EditorSelection.single(5, 2) })
  assert.equal(selectedAt(state.selection.main, 3), true)
  assert.equal(selectedAt(state.selection.main, state.doc.line(2).from + 2), false)
  // 選んだ行と別の、ふつうのノートの箇条書きの行ではメニューを出す
  const doc = state.doc
  const ctx = { path: 'Notes/メモ.md', periodicRoot: ROOT, known }
  const pos = doc.line(2).from + 2
  assert.equal(menuForLine(taskForDocLine(doc, 2, ctx), { selected: selectedAt(state.selection.main, pos) }), true)
  assert.equal(menuForLine(taskForDocLine(doc, 1, ctx), { selected: selectedAt(state.selection.main, 3) }), false)
})

test('選んだ範囲の端が行の境目にあるとき、隣の行の右クリックは「選んでいる」にしない（0.1.5 G 小1）', () => {
  const state = EditorState.create({ doc: '- 一行目\n- 二行目\n- 三行目' })
  const doc = state.doc
  const l1 = doc.line(1)
  const l2 = doc.line(2)
  // 三回クリックで1行目を選ぶ：終わりが2行目の頭
  const triple = { from: l1.from, to: l2.from }
  assert.equal(selectedAt(triple, l2.from, doc), false) // すぐ下の行の左端
  assert.equal(selectedAt(triple, l2.from + 2, doc), false) // 範囲の外
  assert.equal(selectedAt(triple, l1.from + 2, doc), true) // 選んだ行の中
  assert.equal(selectedAt(triple, l1.to, doc), true) // 選んだ行の行末
  // 1行目の行末から下へ選ぶ：始まりが1行目の行末
  const down = { from: l1.to, to: l2.to }
  assert.equal(selectedAt(down, l1.to, doc), false) // 1行目の行末（隣の行）
  assert.equal(selectedAt(down, l2.from + 2, doc), true)
  assert.equal(selectedAt(down, l2.to, doc), true) // 終わりが行末なら選んだ行の中
})

test('週のリンクの下の行は (M/D-M/D) の終わりの日が期日になる', () => {
  const found = taskForDocLine(docOf(NOTE), 10, { path: MONTH, periodicRoot: ROOT, known })
  assert.equal(found.ok, true)
  assert.equal(found.due, '2026-05-10')
  assert.equal(found.goal, '90_Periodic/2026/Monthly/2026-05.md')
})

test('CRLF のノートでも、エディターの文書の位置と行がずれない', () => {
  // サーバーは CRLF のノートを LF にそろえて渡すが、CRLF のまま文書を作っても CodeMirror は LF の文書にする。
  const crlf = NOTE.replace(/\n/g, '\r\n')
  const doc = docOf(crlf)
  const found = taskForDocLine(doc, 10, { path: MONTH, periodicRoot: ROOT, known })
  assert.equal(found.ok, true)
  assert.equal(doc.sliceString(found.from, found.to), found.lineText)
  assert.equal(found.lineText.includes('\r'), false)
  assert.equal(doc.line(10).from, found.from)
  // 足したリンクは同じ行の末尾に入る。
  const change = linkChange(found, 'Tasks/2026-11-24-動画4本公開.md', MONTH)
  const next = EditorState.create({ doc }).update({ changes: change }).state.doc
  assert.equal(next.line(10).text, '\t\t- [ ] 動画4本公開 [→Task](../../../Tasks/2026-11-24-動画4本公開.md)  ')
  assert.equal(next.line(11).text, '- ')
})

test('リンクの文字は、元のノートからタスクのノートへの相対パスの Markdown のリンク（W-1）', () => {
  // デイリーノート・Vault の根のノート・タスクのノート（サブタスク）から
  assert.equal(taskLinkText('Tasks/2026-11-29-買い物.md', '90_Periodic/2026/Daily/2026-11-29.md'), '[→Task](../../../Tasks/2026-11-29-買い物.md)')
  assert.equal(taskLinkText('Tasks/2026-11-29-買い物.md', 'メモ.md'), '[→Task](Tasks/2026-11-29-買い物.md)')
  assert.equal(taskLinkText('Tasks/2026-11-29-子.md', 'Tasks/2026-11-28-親.md'), '[→Task](2026-11-29-子.md)')
  // 空白・かっこ・#・% は % で包む。日本語はそのまま。.md も番号もフォルダー名の大文字小文字もそのまま
  assert.equal(taskLinkText('Tasks/2026-11-29-買い物 (急ぎ) #1.md', '90_Periodic/2026/Daily/2026-11-29.md'), '[→Task](../../../Tasks/2026-11-29-買い物%20%28急ぎ%29%20%231.md)')
  assert.equal(taskLinkText('Tasks/50% 達成.md', 'Notes/a.md'), '[→Task](../Tasks/50%25%20達成.md)')
  assert.equal(taskLinkText('tasks/2026-11-24-動画-2.md', 'Notes/a.md'), '[→Task](../tasks/2026-11-24-動画-2.md)')
  assert.equal(taskLinkText('Tasks/a.MD', 'Notes/a.md'), '[→Task](../Tasks/a.MD)')
  // 元のノートを渡し忘れたときは、分かるエラーを投げる
  for (const missing of [undefined, '', null, 3]) assert.throws(() => taskLinkText('Tasks/a.md', missing), /notePath is missing/)
  assert.throws(() => linkRemoval('- a', 'Tasks/a.md'), /notePath is missing/)
})

test('行末の空白の前にリンクを入れる', () => {
  assert.deepEqual(linkChange({ from: 10, lineText: '- 目標' }, 'Tasks/x.md', 'Notes/a.md'), { from: 14, to: 14, insert: ' [→Task](../Tasks/x.md)' })
  assert.deepEqual(linkChange({ from: 0, lineText: '- 目標  ' }, 'Tasks/x.md', 'Notes/a.md'), { from: 4, to: 4, insert: ' [→Task](../Tasks/x.md)' })
  assert.deepEqual(linkChange({ from: 0, lineText: '> - 目標\t' }, 'Tasks/x.md', 'Notes/a.md').from, 6)
})

test('作っている間に行が変わったら、照合に失敗する', () => {
  const doc = docOf('a\n- 目標\nb')
  const found = { from: 2, to: 6, lineText: '- 目標' }
  assert.equal(lineStillThere(doc, found), true)
  assert.equal(lineStillThere(docOf('a\n- 目標x\nb'), found), false)
  assert.equal(lineStillThere(docOf('aa\n- 目標\nb'), found), false) // 上で1文字増えて場所がずれた
  assert.equal(lineStillThere(docOf('a\n- 目'), found), false) // 短くなった
  assert.equal(lineStillThere(docOf('a\n- 目標'), found), true)
  // 同じ文字でも、行の途中に入ったものは別の行。
  assert.equal(lineStillThere(docOf('a\nx- 目標'), { from: 3, to: 7, lineText: '- 目標' }), false)
})

test('送る中身は空の値を入れない', () => {
  assert.deepEqual(taskRequestBody({ title: 'A', due: '', goal: '[[g]]', parent: '' }, '2026-11-24'), { title: 'A', created: '2026-11-24', goal: '[[g]]' })
  assert.deepEqual(taskRequestBody({ title: 'A', due: '2026-05-10', goal: '[[g]]', parent: '[[p]]' }, '2026-11-24'), { title: 'A', created: '2026-11-24', due: '2026-05-10', goal: '[[g]]', parent: '[[p]]' })
})

test('知らせの文', () => {
  assert.match(createdText('2026-05-10'), /^期日 5\/10 でタスクを作りました。/)
  assert.match(createdText(''), /^期日なしでタスクを作りました。/)
  assert.match(createdText(undefined), /^期日なしでタスクを作りました。/)
  assert.match(createdText('2026-05-10'), /Tasks フォルダーに残ります/)
  assert.equal(reasonText('heading').includes('見出し'), true)
  assert.equal(typeof reasonText('unknown'), 'string')
  assert.match(createFailedText(400, 'tasks-folder'), /Tasks というフォルダーを作れませんでした/)
  assert.match(createFailedText(409), /多すぎて/)
  assert.equal(createFailedText(500), 'タスクのノートを作れませんでした。')
  // 移す本文をサーバーが断った（長すぎる・\r や \0 を含む）ときは、一般の知らせと分ける
  assert.match(createFailedText(400, 'body'), /^下の行が多すぎるなどの理由でタスクのノートへ移せなかったので/)
  assert.equal(createFailedText(400, 'title'), 'タスクのノートを作れませんでした。')
})

test('取り消し：作った直後と同じなら履歴で戻す。違えばリンクの文字だけを外す', () => {
  const doc = Text.of(['a'])
  assert.equal(canUndoDirectly({ doc, depth: 3 }, { doc, depth: 3 }), true)
  assert.equal(canUndoDirectly({ doc, depth: 3 }, { doc: Text.of(['b']), depth: 3 }), false)
  assert.equal(canUndoDirectly({ doc, depth: 3 }, { doc, depth: 4 }), false)
  const text = '- 目標 [→Task](../Tasks/x.md)\n- 次'
  assert.deepEqual(linkRemoval(text, 'Tasks/x.md', 'Notes/a.md'), { from: 4, to: 4 + ' [→Task](../Tasks/x.md)'.length, insert: '' })
  assert.equal(linkRemoval('- 目標', 'Tasks/x.md', 'Notes/a.md'), null)
  assert.equal(linkRemoval(text + '\n' + text, 'Tasks/x.md', 'Notes/a.md'), null)
  // 0.1.4 までの [[ ]] の行と、深さの違うノートの同じ文字には手を出さない
  assert.equal(linkRemoval('- 目標 [[Tasks/x|→Task]]\n- 次', 'Tasks/x.md', 'Notes/a.md'), null)
  assert.equal(linkRemoval(text, 'Tasks/x.md', 'a/b/c.md'), null)
  assert.equal(moveUndoChange('- 目標 [[Tasks/x|→Task]]\n- 次', 'Tasks/x.md', 'Notes/a.md', '\n  - 子', '[ ] '), null)
  assert.equal(checkboxLeftOut('目標 [[Tasks/x|→Task]]', 'Tasks/x.md', 'Notes/a.md', '[ ] '), false)
})

test('POST のあと：同じ場所ならそこへ、ずれただけなら同じ文字の行へ、ほかはゴミ箱へ', () => {
  const found = { from: 2, to: 6, lineText: '- 目標' }
  const base = { sameNote: true, canWrite: true, found }
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf('a\n- 目標\nb') }), { action: 'link', at: { from: 2, to: 6, lineText: '- 目標' }, moved: false })
  // 上に1行足されて、ずれただけ
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf('new\na\n- 目標\nb') }), { action: 'link', at: { from: 6, to: 10, lineText: '- 目標' }, moved: true })
  // 同じ文字の行が2つある（どちらか分からない）
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf('x\na\n- 目標\n- 目標') }), { action: 'trash', reason: 'changed' })
  // 行が書き換わった
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf('a\n- 目標X\nb') }), { action: 'trash', reason: 'changed' })
  // ノートを切り替えた・保存が止まった（切り替えを先に見る）
  assert.deepEqual(planAfterCreate({ ...base, sameNote: false, canWrite: false, doc: docOf('a\n- 目標') }), { action: 'trash', reason: 'switched' })
  assert.deepEqual(planAfterCreate({ ...base, canWrite: false, doc: docOf('a\n- 目標') }), { action: 'trash', reason: 'stopped' })
})

test('リンクを足さなかったときの知らせは、理由とゴミ箱へ移せたかで分ける', () => {
  assert.match(notLinkedText('switched', { trashed: true, taskPath: 'Tasks/a.md' }), /^作っている間に別のノートを開いたので、リンクは追加していません。作ったタスクのノートはゴミ箱へ移しました。/)
  assert.match(notLinkedText('stopped', { trashed: true, taskPath: 'Tasks/a.md' }), /保存できなくなった/)
  assert.match(notLinkedText('changed', { trashed: true, taskPath: 'Tasks/a.md' }), /行が書き換わった/)
  assert.match(notLinkedText('changed', { trashed: false, taskPath: 'Tasks/a.md' }), /作ったタスクのノート（Tasks\/a\.md）が Tasks フォルダーに残っています。$/)
  assert.equal(leftoverText('Tasks/a.md'), 'リンクを追加できませんでした。作ったタスクのノート（Tasks/a.md）が Tasks フォルダーに残っています。')
  // 下の行を本文に入れて作ったのに元のノートから消さなかったときは、本文に同じ行が入っていることも書く（ゴミ箱へ移せたときは書かない）
  assert.equal(notLinkedText('changed', { trashed: false, taskPath: 'Tasks/a.md', moved: true }), '作っている間に行が書き換わったので、リンクは追加していません。作ったタスクのノート（Tasks/a.md）が Tasks フォルダーに残っています。本文には、下の行と同じ行が入っています。')
  assert.doesNotMatch(notLinkedText('changed', { trashed: true, taskPath: 'Tasks/a.md', moved: true }), /同じ行/)
  assert.equal(leftoverText('Tasks/a.md', { moved: true }), 'リンクを追加できませんでした。作ったタスクのノート（Tasks/a.md）が Tasks フォルダーに残っています。本文には、下の行と同じ行が入っています。')
  // 作れたかわからない（応答が届かなかった）とき。下の行を入れていなければ今までと同じ文
  assert.equal(createLostText(), 'タスクのノートを作れませんでした。')
  assert.equal(createLostText({ moved: true }), 'タスクのノートを作れたかどうか、確かめられませんでした。作れていた場合は、Tasks フォルダーにできたタスクのノートに、下の行と同じ行が入っています。元のノートは変えていません。')
  assert.equal(menuHint(), 'Shift+右クリックで、いつものメニューを出せます')
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  assert.match(main, /hint\.textContent = menuHint\(\)/, 'main.mjs は出すときに表示の言語で引く')
})


// ---- 入れ子の行をタスクのノートへ移す（段階1-D2） ----

const MARCH = '90_Periodic/2026/Monthly/2026-03.md'

test('移す本文：リンクを新しいノートの場所から直す。末尾は改行1つ', () => {
  const vault = ['90_Periodic/2026/Monthly/2026-03.md', '90_Periodic/2026/Monthly/same.md', 'same.md', 'top.md', '90_Periodic/2026/Weekly/2026-W10.md', 'Tasks/S.md', 'a/2026-03-02-目標.md']
  const found = { title: '目標', children: { lines: [
    '- [[same]] と [[top]] と [[same.md|表示名]]',
    '\t- ![[Pasted image.png]] ![](../../../attachments/a.png) [相対](./same.md) [上から](/top.md)',
    '',
    '- [[Tasks/S|→タスク]] [[2026-W10]] [外](https://example.com/a.md)',
    '- [[2026-03-02-目標]]',
    '\x60[[same]]\x60 のコードの中はそのまま',
  ] } }
  const taskPath = expectedTaskPath(found, '2026-03-02')
  assert.equal(taskPath, 'Tasks/2026-03-02-目標.md')
  const body = movedBody(found, { notePath: MARCH, taskPath, known: new Set(vault) })
  assert.equal(body, [
    // 名前だけで別のノート（Vault の直下の same.md）を指すようになるリンクは、フォルダーつきに直す。同じノートに届くリンクはそのまま
    '- [[90_Periodic/2026/Monthly/same]] と [[top]] と [[90_Periodic/2026/Monthly/same.md|表示名]]',
    // ![[画像]] はそのまま（ノートの一覧にないので）。相対の Markdown のリンク・画像は新しい場所から直す。一番上からのリンクはそのまま
    '\t- ![[Pasted image.png]] ![](../attachments/a.png) [相対](../90_Periodic/2026/Monthly/same.md) [上から](/top.md)',
    '',
    // タスクへのリンク・週のリンク・外のリンクはそのまま
    '- [[Tasks/S|→タスク]] [[2026-W10]] [外](https://example.com/a.md)',
    // 新しいノートと同じ名前のリンク：新しいノートを一覧に足してから見るので、元のノートを指したままになるよう直す
    '- [[a/2026-03-02-目標]]',
    '\x60[[same]]\x60 のコードの中はそのまま',
  ].join('\n') + '\n')
  // 配列の known でも同じ。子がなければ空
  assert.equal(movedBody(found, { notePath: MARCH, taskPath, known: vault }), body)
  assert.equal(movedBody({ title: 'x', children: null }, { notePath: MARCH, taskPath, known: vault }), '')
  assert.equal(movedBody({ title: 'x' }, { notePath: MARCH, taskPath, known: vault }), '')
  // 送る中身：本文があれば body を足す。なければ今までと同じ
  assert.deepEqual(taskRequestBody({ title: 'A', due: '', goal: '[[g]]', parent: '' }, '2026-11-24', '- b\n'), { title: 'A', created: '2026-11-24', goal: '[[g]]', body: '- b\n' })
  assert.deepEqual(taskRequestBody({ title: 'A', due: '', goal: '[[g]]', parent: '' }, '2026-11-24', ''), { title: 'A', created: '2026-11-24', goal: '[[g]]' })
  // 親の goal がないサブタスク：parent だけを送る
  assert.deepEqual(taskRequestBody({ title: 'A', due: '', goal: '', parent: '[[Tasks/p]]' }, '2026-11-24', '- b\n'), { title: 'A', created: '2026-11-24', parent: '[[Tasks/p]]', body: '- b\n' })
})

test('移す本文：子の行の相対のリンク（[→タスク](…)）を、Tasks/ から見た形に直す（W-2 の9）', () => {
  const daily = '90_Periodic/2026/Daily/2026-11-29.md'
  const vault = [daily, 'Tasks/2026-11-29-子.md', '90_Periodic/2026/img/a.png']
  const found = { title: '親', children: { lines: ['- 子 [→タスク](../../../Tasks/2026-11-29-子.md)', '- ![](../img/a.png)'] } }
  const body = movedBody(found, { notePath: daily, taskPath: 'Tasks/2026-11-29-親.md', known: new Set(vault) })
  assert.equal(body, '- 子 [→タスク](2026-11-29-子.md)\n- ![](../90_Periodic/2026/img/a.png)\n')
  // 古い [[ ]] の行はそのまま
  assert.equal(movedBody({ title: '親', children: { lines: ['- 子 [[Tasks/2026-11-29-子|→タスク]]'] } }, { notePath: daily, taskPath: 'Tasks/2026-11-29-親.md', known: new Set(vault) }), '- 子 [[Tasks/2026-11-29-子|→タスク]]\n')
})

const NESTED_NOTE = ['## 目標', '- [ ] 目標', '\t- [ ] 下書き', '', '\t\t- [x] 構図', '- [ ] 次'].join('\n')
const ctxOf = (path) => ({ path, periodicRoot: ROOT, known: new Set([path]) })

test('POST のあと（子の行あり）：行と子の行がちょうど同じときだけ、今の位置で移す', () => {
  const found = taskForDocLine(docOf(NESTED_NOTE), 2, ctxOf(MARCH))
  assert.equal(found.children.count, 2)
  const base = { sameNote: true, canWrite: true, found }
  const kids = { from: found.children.from, to: found.children.to, text: found.children.text }
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf(NESTED_NOTE) }), { action: 'link', at: { from: found.from, to: found.to, lineText: '- [ ] 目標' }, moved: false, children: kids })
  // 上に行を足してずれた（子も同じ）
  const shifted = planAfterCreate({ ...base, doc: docOf('上の行\n' + NESTED_NOTE) })
  assert.deepEqual(shifted, { action: 'link', at: { from: found.from + 4, to: found.to + 4, lineText: '- [ ] 目標' }, moved: true, children: { ...kids, from: kids.from + 4, to: kids.to + 4 } })
  // 下に兄弟の行を足しただけなら移せる
  assert.equal(planAfterCreate({ ...base, doc: docOf(NESTED_NOTE + '\n- [ ] 足した兄弟') }).action, 'link')
  const changed = { action: 'trash', reason: 'changed' }
  // 子の行が書き換わった・子の行のあいだに行が足された・最後の子の行に書き足した・子の行が増えた・減った
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf(NESTED_NOTE.replace('構図', '構図を直す')) }), changed)
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf(NESTED_NOTE.replace('\t- [ ] 下書き\n', '\t- [ ] 下書き\n\t- [ ] 足した子\n')) }), changed)
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf(NESTED_NOTE.replace('構図', '構図と線画')) }), changed)
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf(NESTED_NOTE.replace('\n- [ ] 次', '\n\t\t- [ ] 足した孫\n- [ ] 次')) }), changed)
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf(NESTED_NOTE.replace('\n\t\t- [x] 構図', '')) }), changed)
  // 同じ文字の行が2つ（子の行も同じ）
  assert.deepEqual(planAfterCreate({ ...base, doc: docOf('x\n' + NESTED_NOTE + '\n' + NESTED_NOTE) }), changed)
  // 子のない行は今までと同じ形（children を付けない）
  const plain = taskForDocLine(docOf(NESTED_NOTE), 6, ctxOf(MARCH))
  assert.equal(plain.children, null)
  assert.deepEqual(planAfterCreate({ ...base, found: plain, doc: docOf(NESTED_NOTE) }), { action: 'link', at: { from: plain.from, to: plain.to, lineText: '- [ ] 次' }, moved: false })
})

const applyChanges = (text, changes) => EditorState.create({ doc: text }).update({ changes }).state.doc.toString()

test('移す変更：リンクを足すのと子の行を消すのは重ならない。取り消し用の変更で元に戻る', () => {
  const cases = [
    // チェックボックスは外す（0.1.5 G。設計4）
    [NESTED_NOTE, 2, '## 目標\n- 目標 [→Task](../../../Tasks/x.md)\n- [ ] 次'],
    // 行末に空白があるとき：リンクは空白の前、消すのは行の終わりから
    [NESTED_NOTE.replace('- [ ] 目標', '- [ ] 目標  '), 2, '## 目標\n- 目標 [→Task](../../../Tasks/x.md)  \n- [ ] 次'],
    // 引用の中
    ['> - [ ] 目標\n> \t- 子\n>\n> - 兄弟', 1, '> - 目標 [→Task](../../../Tasks/x.md)\n>\n> - 兄弟'],
  ]
  for (const [text, line, want] of cases) {
    const found = taskForDocLine(docOf(text), line, ctxOf(MARCH))
    const plan = planAfterCreate({ sameNote: true, canWrite: true, doc: docOf(text), found })
    const changes = moveChanges(plan.at, 'Tasks/x.md', plan.children, MARCH)
    assert.equal(changes.length, 3)
    for (let i = 1; i < changes.length; i++) assert.ok(changes[i - 1].to <= changes[i].from, '重ならない')
    const after = applyChanges(text, changes)
    assert.equal(after, want)
    // 取り消し用の変更（履歴を使えないとき）：リンクを外し、外したチェックボックスと消した子の行を戻す
    assert.equal(applyChanges(after, moveUndoChange(after, 'Tasks/x.md', MARCH, found.children.text, found.checkbox.text)), text)
  }
  // 子がなければリンクだけ
  assert.deepEqual(moveChanges({ from: 0, to: 4, lineText: '- 目標' }, 'Tasks/x.md', undefined, MARCH), [{ from: 4, to: 4, insert: ' [→Task](../../../Tasks/x.md)' }])
  // リンクがない・2つあるときは null。ファイルの終わりの行でも戻せる
  assert.equal(moveUndoChange('- 目標\n- 次', 'Tasks/x.md', MARCH, '\n  - 子'), null)
  assert.equal(moveUndoChange('- 目標 [→Task](../../../Tasks/x.md)\n- 目標 [→Task](../../../Tasks/x.md)', 'Tasks/x.md', MARCH, '\n  - 子'), null)
  assert.equal(applyChanges('- 目標 [→Task](../../../Tasks/x.md)', moveUndoChange('- 目標 [→Task](../../../Tasks/x.md)', 'Tasks/x.md', MARCH, '\n  - 子')), '- 目標\n  - 子')
})

test('作ったあとの知らせ：移した行があれば行数と、取り消すと戻ること', () => {
  assert.equal(createdText('2026-05-10', { moved: 3 }), '期日 5/10 でタスクを作りました。下の3行をタスクのノートへ移しました。「取り消す」を押すと、リンクを外して行を元に戻します。タスクのノートは、同じ行が入ったまま Tasks フォルダーに残ります。')
  assert.match(createdText('', { moved: 1 }), /^期日なしでタスクを作りました。下の1行を/)
  // 移した行がなければ今までと同じ文
  assert.equal(createdText('2026-05-10', { moved: 0 }), createdText('2026-05-10'))
  // 行数でないもの（planAfterCreate の moved は「ずれたか」の true・false）を渡しても、行数の文にしない
  assert.equal(createdText('2026-05-10', { moved: true }), createdText('2026-05-10'))
  assert.equal(createdText('2026-05-10'), '期日 5/10 でタスクを作りました。「取り消す」を押すと、行のリンクだけを外します。タスクのノートは Tasks フォルダーに残ります。')
})

test('取り消したあとの知らせ：タスクのノートが残ることと、消し方', () => {
  assert.equal(undoneText({ moved: true }), '取り消しました。タスクのノートは、戻した行と同じ行が入ったまま Tasks フォルダーに残っています。いらなければ、サイドバーの「リンクが外れたタスク」からゴミ箱へ移せます。')
  assert.equal(undoneText(), '取り消しました。タスクのノートは Tasks フォルダーに残っています。いらなければ、サイドバーの「リンクが外れたタスク」からゴミ箱へ移せます。')
})

test('Cmd+Z・Cmd+Shift+Z で足したリンクが消えたか・戻ったか：文書で決める', () => {
  const path = 'Tasks/2026-11-25-目標.md'
  const NOTE_AT = '90_Periodic/2026/Daily/2026-11-25.md'
  const linked = '- 目標 ' + taskLinkText(path, NOTE_AT) + '\n- メモ'
  const plain = '- 目標\n- メモ'
  assert.equal(hasTaskLink(linked, path, NOTE_AT), true)
  assert.equal(hasTaskLink(plain, path, NOTE_AT), false)
  // undo でリンクが消えた（「タスクにする」の変更まで戻った）
  // 0.1.4 までの [[ ]] の行は、作った文字と違うので数えない。同じ文字でも、別の深さのノートとして渡すと数えない
  const old = '- 目標 [[Tasks/2026-11-25-目標|→タスク]]\n- メモ'
  assert.equal(hasTaskLink(old, path, NOTE_AT), false)
  assert.equal(historyLinkChange(path, NOTE_AT, { undo: true, before: old, after: plain }), null)
  assert.equal(historyLinkChange(path, 'メモ.md', { undo: true, before: linked, after: plain }), null)
  // 元のノートを渡し忘れたときは、分かるエラーを投げる
  assert.throws(() => historyLinkChange(path, undefined, { undo: true, before: linked, after: plain }), /notePath is missing/)
  assert.equal(historyLinkChange(path, NOTE_AT, { undo: true, before: linked, after: plain }), 'removed')
  // リンクに関係のない undo（あとで打った文字を戻しただけ）
  assert.equal(historyLinkChange(path, NOTE_AT, { undo: true, before: linked + 'x', after: linked }), null)
  // undo・redo でリンクが戻った（「取り消す」のあとの Cmd+Z、Cmd+Z のあとの Cmd+Shift+Z）
  assert.equal(historyLinkChange(path, NOTE_AT, { undo: true, before: plain, after: linked }), 'restored')
  assert.equal(historyLinkChange(path, NOTE_AT, { redo: true, before: plain, after: linked }), 'restored')
  // redo でリンクが消えても 'removed' にしない（undo で戻ったときだけ）
  assert.equal(historyLinkChange(path, NOTE_AT, { redo: true, before: linked, after: plain }), null)
  // undo・redo でない変更（打った・消した）には反応しない
  assert.equal(historyLinkChange(path, NOTE_AT, { before: linked, after: plain }), null)
  assert.equal(historyLinkChange(path, NOTE_AT, { before: plain, after: linked }), null)
  // 選んだ範囲だけの undo（文書は変わらない）
  assert.equal(historyLinkChange(path, NOTE_AT, { undo: true, before: linked, after: linked }), null)
  // 行を写してリンクが2つあるとき、片方が消えてもまだ文書にある
  assert.equal(historyLinkChange(path, NOTE_AT, { undo: true, before: linked + '\n' + linked, after: linked }), null)
  // 別のタスクのリンクには反応しない
  assert.equal(historyLinkChange('Tasks/2026-11-25-別.md', NOTE_AT, { undo: true, before: linked, after: plain }), null)
  assert.equal(historyLinkChange('', NOTE_AT, { undo: true, before: linked, after: plain }), null)
})

test('長く編集したノート：履歴が切り詰められても、関係のない Cmd+Z では作ったときの知らせを閉じない', () => {
  // エディターの dispatch と同じように、変更ごとに undo・redo か、前と後の文書を記録する。
  const path = 'Tasks/2026-11-25-目標.md'
  const link = ' ' + taskLinkText(path, '90_Periodic/2026/Daily/2026-11-25.md')
  let state = EditorState.create({ doc: '- 目標\n- メモ', extensions: [history()] })
  const steps = []
  const view = {
    get state() { return state },
    dispatch(spec) {
      const tr = spec instanceof Transaction ? spec : state.update(spec)
      steps.push({ undo: tr.isUserEvent('undo'), redo: tr.isUserEvent('redo'), before: tr.startState.doc.toString(), after: tr.state.doc.toString() })
      state = tr.state
    },
  }
  const judge = () => historyLinkChange(path, '90_Periodic/2026/Daily/2026-11-25.md', steps.at(-1))
  let time = 0
  // 打つたびに別の履歴になるよう、時刻を空ける。
  const type = () => view.dispatch({ changes: { from: state.doc.length, insert: 'x' }, annotations: [Transaction.userEvent.of('input.type'), Transaction.time.of((time += 10000))] })
  for (let i = 0; i < 110; i++) type()
  // 「タスクにする」：1行目の末尾にリンクを足す（main.mjs と同じく、1つの履歴にする）
  view.dispatch({ changes: { from: '- 目標'.length, insert: link }, annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.task'), Transaction.time.of((time += 10000))] })
  const taskDepth = undoDepth(state)
  view.dispatch({ selection: EditorSelection.cursor(1), annotations: [Transaction.userEvent.of('select'), Transaction.time.of((time += 10000))] })
  for (let i = 0; i < 15; i++) type()
  undo(view)
  // 前提：履歴が切り詰められて、あとで打った文字を1つ戻しただけでも、深さは作った直後より浅い（深さで決めると、ここで閉じてしまう）
  assert.ok(undoDepth(state) < taskDepth, `深さ ${undoDepth(state)} < ${taskDepth}`)
  assert.ok(state.doc.toString().includes(link))
  assert.equal(judge(), null)
  // リンクが消える Cmd+Z まで、ほかの Cmd+Z には反応しない
  let guard = 0
  while (state.doc.toString().includes(link)) {
    undo(view)
    assert.ok(++guard < 50, '50回の undo でリンクが消えない')
    if (state.doc.toString().includes(link)) assert.equal(judge(), null)
  }
  assert.equal(judge(), 'removed')
  // Cmd+Shift+Z でリンクが戻る（取り消したあとの知らせを閉じる）
  redo(view)
  assert.ok(state.doc.toString().includes(link))
  assert.equal(judge(), 'restored')
  undo(view)
  assert.equal(judge(), 'removed')
})

// エディターと同じ拡張（Markdown・ノートの情報・プレビュー・プロパティの欄を守る決まり・履歴）で、1回の変更にまとめて入れる。
function editorOf(text, path) {
  return parsed(EditorState.create({ doc: text, extensions: [noteMarkdown(), noteContext.of({ path, known: new Set([path]) }), previewField, frontmatterGuard, history()] }))
}

test('エディターでの変更：1回の変更でリンクを足して子の行を消し、Cmd+Z 1回で戻る。プロパティの欄を守る決まりは止めない', () => {
  const parentProps = { title: '親', due: '2026-06-04', goal: '[[90_Periodic/2026/Monthly/2026-05]]' }
  const taskNote = buildTaskNote(parentProps, '- [ ] 下の行\n  - 孫\n    - ひ孫\n- [ ] 兄弟\n')
  const cases = [
    ['月のノート', MARCH, NESTED_NOTE, '- [ ] 目標', '## 目標\n- 目標 [→Task](../../../Tasks/x.md)\n- [ ] 次'],
    ['タスクのノート', 'Tasks/2026-05-01-親.md', taskNote, '- [ ] 下の行', taskNote.replace('- [ ] 下の行\n  - 孫\n    - ひ孫', '- 下の行 [→Task](x.md)')],
    // 閉じが「--- 」で、プロパティのすぐ次の行を変える
    ['閉じが「--- 」のタスクのノート', 'Tasks/2026-05-01-親.md', taskNote.replace('\n---\n', '\n--- \n'), '- [ ] 下の行', taskNote.replace('\n---\n', '\n--- \n').replace('- [ ] 下の行\n  - 孫\n    - ひ孫', '- 下の行 [→Task](x.md)')],
    ['引用の中', MARCH, '> [!目標]\n> - [ ] 目標  \n> \t- 子\n> \t\t- 孫\n> - 兄弟', '- [ ] 目標', '> [!目標]\n> - 目標 [→Task](../../../Tasks/x.md)  \n> - 兄弟'],
    // デイリーノート（0.1.5 G）。チェックボックスのない行・ただの文の行
    ['デイリーノート', '90_Periodic/2026/Daily/2026-05-01.md', '# 5/1\n- 買い物\n  - 牛乳\n散歩に行く', '- 買い物', '# 5/1\n- 買い物 [→Task](../../../Tasks/x.md)\n散歩に行く'],
    ['ただの文の行', 'Notes/メモ.md', 'メモ\n\n散歩に行く  \n', '散歩に行く', 'メモ\n\n散歩に行く [→Task](../Tasks/x.md)  \n'],
  ]
  for (const [label, path, text, needle, want] of cases) {
    const state = editorOf(text, path)
    const line = text.split('\n').findIndex((row) => row.includes(needle)) + 1
    const found = taskForDocLine(state.doc, line, ctxOf(path))
    assert.equal(found.ok, true, label)
    if (path.startsWith('Tasks/')) assert.equal(found.parent, 'Tasks/2026-05-01-親.md', label)
    const plan = planAfterCreate({ sameNote: true, canWrite: true, doc: state.doc, found })
    const tr = state.update({ changes: moveChanges(plan.at, 'Tasks/x.md', plan.children, path), annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.task')] })
    // 欄を守る決まりが止めると、文書が変わらないまま返る。ちょうど期待の文書になることで、止めていないことを確かめる
    assert.equal(tr.state.doc.toString(), want, label)
    assert.equal(undoDepth(tr.state), undoDepth(state) + 1, label)
    let undone = tr.state
    assert.equal(undo({ state: tr.state, dispatch: (t) => (undone = t.state) }), true, label)
    assert.equal(undone.doc.toString(), text, label)
  }
})


// ---- 0.1.5 G：どのノートでも「タスクにする」 ----

test('日付のノートの置き場の3つの状態（分かった・ないと分かった・まだ分からない）', () => {
  // 左：カレンダーの問い合わせの返事
  assert.deepEqual(periodicRootOf({ pane: 'left', left: { periodicRoot: '90_Periodic', days: [] } }), { known: true, root: '90_Periodic' })
  assert.deepEqual(periodicRootOf({ pane: 'left', left: { disabled: true } }), { known: true, root: null })
  assert.deepEqual(periodicRootOf({ pane: 'left', left: null }), { known: false, root: null })
  assert.deepEqual(periodicRootOf({ pane: 'left', left: {} }), { known: false, root: null })
  // 右：別に問い合わせて覚えた置き場（undefined はまだ分からない、null はない）
  assert.deepEqual(periodicRootOf({ pane: 'right', left: null, right: '90_Periodic' }), { known: true, root: '90_Periodic' })
  assert.deepEqual(periodicRootOf({ pane: 'right', left: null, right: null }), { known: true, root: null })
  assert.deepEqual(periodicRootOf({ pane: 'right', left: null, right: undefined }), { known: false, root: null })
})

test('チェックボックスを外す位置（記号・引用・字下げ）と、ただの文の行にはリンクだけ', () => {
  const cases = [
    ['- [ ] 目標', '- 目標 [→Task](../Tasks/x.md)'],
    ['* [x] 目標', '* 目標 [→Task](../Tasks/x.md)'],
    ['1. [ ] 目標', '1. 目標 [→Task](../Tasks/x.md)'],
    ['> - [/] 目標', '> - 目標 [→Task](../Tasks/x.md)'],
    ['>> 2) [-]\t目標', '>> 2) 目標 [→Task](../Tasks/x.md)'],
    ['   - [X] 目標  ', '   - 目標 [→Task](../Tasks/x.md)  '],
    ['- 目標', '- 目標 [→Task](../Tasks/x.md)'],
    ['買い物に行く', '買い物に行く [→Task](../Tasks/x.md)'],
    ['> 引用の中の文', '> 引用の中の文 [→Task](../Tasks/x.md)'],
    ['- [?] 目標', '- [?] 目標 [→Task](../Tasks/x.md)'],
  ]
  for (const [text, want] of cases) {
    const found = taskForDocLine(docOf(text), 1, ctxOf('Notes/a.md'))
    assert.equal(found.ok, true, text)
    const plan = planAfterCreate({ sameNote: true, canWrite: true, doc: docOf(text), found })
    const after = applyChanges(text, moveChanges(plan.at, 'Tasks/x.md', plan.children, 'Notes/a.md'))
    assert.equal(after, want, text)
    // 履歴を使えないときの「取り消す」：リンクを外し、外したチェックボックスを戻す
    assert.equal(applyChanges(after, linkRemoval(after, 'Tasks/x.md', 'Notes/a.md', found.checkbox?.text ?? '')), text, text)
  }
  assert.equal(checkboxRemoval({ from: 10, lineText: '- 目標' }), null)
  assert.deepEqual(checkboxRemoval({ from: 10, lineText: '- [ ] 目標' }), { from: 12, to: 16, insert: '' })
})

test('行がずれたあとでも、チェックボックスはその行の位置で外す', () => {
  const text = '- [x] 目標\n- 次'
  const found = taskForDocLine(docOf(text), 1, ctxOf('Notes/a.md'))
  const moved = '上に足した行\n' + text
  const plan = planAfterCreate({ sameNote: true, canWrite: true, doc: docOf(moved), found })
  assert.equal(plan.moved, true)
  assert.equal(applyChanges(moved, moveChanges(plan.at, 'Tasks/x.md', plan.children, 'Notes/a.md')), '上に足した行\n- 目標 [→Task](../Tasks/x.md)\n- 次')
})

test('代わりの「取り消す」：行の頭を手で直していたら、チェックボックスは戻さずリンクだけを外す', () => {
  const link = ' [→Task](../Tasks/x.md)'
  // 戻す
  assert.equal(applyChanges('- 目標' + link + ' 追記', linkRemoval('- 目標' + link + ' 追記', 'Tasks/x.md', 'Notes/a.md', '[x] ')), '- [x] 目標 追記')
  // 箇条書きでなくなった・もうチェックボックスがある
  assert.equal(applyChanges('目標' + link, linkRemoval('目標' + link, 'Tasks/x.md', 'Notes/a.md', '[ ] ')), '目標')
  assert.equal(applyChanges('- [ ] 目標' + link, linkRemoval('- [ ] 目標' + link, 'Tasks/x.md', 'Notes/a.md', '[x] ')), '- [ ] 目標')
  // checkbox がなければ今までどおり変更1つ
  assert.deepEqual(linkRemoval('- 目標' + link, 'Tasks/x.md', 'Notes/a.md'), { from: 4, to: 4 + link.length, insert: '' })
  // 子の行を移したとき
  const after = '- 目標' + link + '\n- 兄弟'
  assert.equal(applyChanges(after, moveUndoChange(after, 'Tasks/x.md', 'Notes/a.md', '\n  - 子', '[ ] ')), '- [ ] 目標\n  - 子\n- 兄弟')
})

test('送る中身：外したチェックボックスの記号に合わせた status。前の状態は送らない', () => {
  const base = { title: '目標', due: '', goal: '[[Notes/a]]', parent: '' }
  assert.deepEqual(taskRequestBody({ ...base, status: 'Done' }, '2026-11-27'), { title: '目標', created: '2026-11-27', status: 'Done', goal: '[[Notes/a]]' })
  assert.deepEqual(taskRequestBody({ ...base, status: '' }, '2026-11-27'), { title: '目標', created: '2026-11-27', goal: '[[Notes/a]]' })
  for (const [line, status] of [['- [ ] a', 'Not started'], ['- [x] a', 'Done'], ['- [/] a', 'In progress'], ['- [-] a', 'On hold']]) {
    assert.equal(taskRequestBody(taskForDocLine(docOf(line), 1, ctxOf('Notes/a.md')), '2026-11-27').status, status, line)
  }
  assert.equal('status_before' in taskRequestBody(taskForDocLine(docOf('- [x] a'), 1, ctxOf('Notes/a.md')), '2026-11-27'), false)
})

test('新しい理由の知らせの文', () => {
  for (const reason of ['indented', 'table', 'html', 'math', 'comment', 'link-reference', 'periodic-unknown', 'rule', 'no-source', 'alpha-list', 'footnote']) {
    assert.notEqual(reasonText(reason), 'この行はタスクにできません。', reason)
  }
  assert.doesNotMatch(reasonText('no-source'), /週・月・四半期/)
  assert.match(reasonText('periodic-unknown'), /日付のノートの設定を読めない/)
})

test('作ったあとの知らせ：チェックボックスを外したときは、「取り消す」で戻ることも書く', () => {
  assert.equal(createdText('', { checkbox: true }), '期日なしでタスクを作りました。「取り消す」を押すと、行のリンクを外して、チェックボックスを元に戻します。タスクのノートは Tasks フォルダーに残ります。')
  assert.match(createdText('2026-05-31', { moved: 2, checkbox: true }), /リンクを外して、チェックボックスと行を元に戻します/)
  assert.match(createdText(''), /行のリンクだけを外します/)
})

test('ただの文の行では、下の字下げした行を移さず、行の終わりにリンクを足すだけ（レビュー中2）', () => {
  const cases = [
    // 文の下の字下げした箇条書き
    ['買い物に行く\n  - 牛乳\n  - 卵', 1, '買い物に行く [→Task](../Tasks/x.md)\n  - 牛乳\n  - 卵'],
    // 段落の続きの行（字下げした続き）
    ['段落の1行目\n  段落の続き', 1, '段落の1行目 [→Task](../Tasks/x.md)\n  段落の続き'],
    // 「- item」の続きの文の下の sub
    ['- item\n  続きの文\n    - sub', 2, '- item\n  続きの文 [→Task](../Tasks/x.md)\n    - sub'],
  ]
  for (const [text, line, want] of cases) {
    const found = taskForDocLine(docOf(text), line, ctxOf('Notes/a.md'))
    assert.equal(found.ok, true, text)
    assert.equal(found.children, null, text)
    const plan = planAfterCreate({ sameNote: true, canWrite: true, doc: docOf(text), found })
    assert.equal(plan.children, undefined, text)
    assert.equal(applyChanges(text, moveChanges(plan.at, 'Tasks/x.md', plan.children, 'Notes/a.md')), want, text)
    assert.equal(movedBody(found, { notePath: 'Notes/a.md', taskPath: 'Tasks/x.md', known: [] }), '', text)
    assert.match(createdText('', { moved: 0 }), /行のリンクだけを外します/)
  }
  // 箇条書きの行は今までどおり子の行を移す
  const list = taskForDocLine(docOf('- 親\n  - 子'), 1, ctxOf('Notes/a.md'))
  assert.equal(list.children.count, 1)
})

test('代わりの「取り消す」でチェックボックスを戻さなかったときだけ、知らせに書く（レビュー小3）', () => {
  const link = ' [→Task](../Tasks/x.md)'
  // 戻せる
  assert.equal(checkboxLeftOut('- 目標' + link + ' 追記', 'Tasks/x.md', 'Notes/a.md', '[x] '), false)
  // 箇条書きでなくなった・もうチェックボックスがある：戻さない
  assert.equal(checkboxLeftOut('目標' + link, 'Tasks/x.md', 'Notes/a.md', '[ ] '), true)
  assert.equal(checkboxLeftOut('- [ ] 目標' + link, 'Tasks/x.md', 'Notes/a.md', '[x] '), true)
  // もともとチェックボックスがない・リンクが見つからない
  assert.equal(checkboxLeftOut('目標' + link, 'Tasks/x.md', 'Notes/a.md', ''), false)
  assert.equal(checkboxLeftOut('目標', 'Tasks/x.md', 'Notes/a.md', '[ ] '), false)
  assert.equal(undoneText({ checkboxKept: true }), '取り消しました。チェックボックスは戻していません。タスクのノートは Tasks フォルダーに残っています。いらなければ、サイドバーの「リンクが外れたタスク」からゴミ箱へ移せます。')
  assert.match(undoneText({ moved: true, checkboxKept: true }), /^取り消しました。チェックボックスは戻していません。タスクのノートは、戻した行と同じ行が入ったまま/)
  assert.doesNotMatch(undoneText({ moved: true }), /チェックボックス/)
})

test('置き場を待っている間に、ノートや行が変わったか（レビュー小5）', () => {
  const view = {}
  const doc = docOf('一\n- 二\n三')
  const before = { path: 'Notes/a.md', view, lineNumber: 2, text: '- 二' }
  assert.equal(sameLineAfterWait(before, { path: 'Notes/a.md', view, doc }), true)
  assert.equal(sameLineAfterWait(before, { path: 'Notes/b.md', view, doc }), false) // 別のノート
  assert.equal(sameLineAfterWait(before, { path: 'Notes/a.md', view: {}, doc }), false) // 別のエディター
  assert.equal(sameLineAfterWait(before, { path: 'Notes/a.md', view, doc: docOf('一\n- 二を直した\n三') }), false) // 行が書き換わった
  assert.equal(sameLineAfterWait(before, { path: 'Notes/a.md', view, doc: docOf('- 二') }), false) // 行が減った
  assert.equal(sameLineAfterWait(before, { path: 'Notes/a.md', view, doc: null }), false)
  assert.equal(sameLineAfterWait({ ...before, lineNumber: 0 }, { path: 'Notes/a.md', view, doc }), false)
})


test('取り消せなかったときの知らせ：リンクが見つからないときと、2つ以上あるときで分け、移した行が戻っていないことも書く', () => {
  const day = '90_Periodic/2026/Daily/2026-11-29.md'
  const task = 'Tasks/2026-11-29-買い物.md'
  const line = '- 買い物 ' + taskLinkText(task, day)
  assert.equal(taskLinkCount(line + '\n', task, day), 1)
  assert.equal(taskLinkCount(line + '\n' + line + '\n', task, day), 2)
  assert.equal(taskLinkCount('- 買い物 [[Tasks/2026-11-29-買い物|→タスク]]\n', task, day), 0)
  // 2つ以上あるときは、linkRemoval も moveUndoChange も何もしない（null）
  assert.equal(linkRemoval(line + '\n' + line + '\n', task, day), null)
  assert.equal(moveUndoChange(line + '\n' + line + '\n', task, day, '\n  - 子'), null)
  assert.equal(undoFailedText(0), 'リンクが見つからないので、取り消せません。書き換えたリンクが残っていれば、手で消してください。')
  assert.equal(undoFailedText(2), '同じタスクへのリンクが2か所あり、どれを外すか決められないので、取り消せません。いらないリンクを手で消してください。')
  assert.equal(undoFailedText(0, { moved: true }), 'リンクが見つからないので、取り消せません。書き換えたリンクが残っていれば、手で消してください。タスクのノートへ移した行は、元のノートに戻していません。')
  assert.equal(undoFailedText(3, { moved: true }), '同じタスクへのリンクが3か所あり、どれを外すか決められないので、取り消せません。いらないリンクを手で消してください。タスクのノートへ移した行は、元のノートに戻していません。')
  // チェックボックスを外して作った行なら、それも戻していないことを書く
  assert.equal(undoFailedText(0, { checkbox: true }), 'リンクが見つからないので、取り消せません。書き換えたリンクが残っていれば、手で消してください。チェックボックスも戻していません。')
  assert.equal(undoFailedText(2, { moved: true, checkbox: true }), '同じタスクへのリンクが2か所あり、どれを外すか決められないので、取り消せません。いらないリンクを手で消してください。タスクのノートへ移した行は、元のノートに戻していません。チェックボックスも戻していません。')
})

test('trashedWith: ファイル欄でゴミ箱へ移したノートかフォルダーに、タスクのノートが入っていたか', () => {
  const task = 'Tasks/2026-11-25-目標.md'
  // タスクのノートそのもの、Tasks フォルダー、その上のフォルダー
  assert.equal(trashedWith(task, 'Tasks/2026-11-25-目標.md'), true)
  assert.equal(trashedWith(task, 'Tasks'), true)
  assert.equal(trashedWith(task, 'Tasks/'), true)
  // 大文字小文字と濁点の持ち方の違いは、同じとみなす
  assert.equal(trashedWith(task, 'tasks'), true)
  assert.equal(trashedWith('Tasks/が.md', 'Tasks/' + 'が'.normalize('NFD') + '.md'), true)
  // 名前の頭が同じだけの別のフォルダー・別のノートは違う
  assert.equal(trashedWith(task, 'Task'), false)
  assert.equal(trashedWith(task, 'Tasks2'), false)
  assert.equal(trashedWith(task, 'Tasks/2026-11-25-目標2.md'), false)
  assert.equal(trashedWith(task, 'メモ.md'), false)
  // 空のときは移っていない
  assert.equal(trashedWith('', 'Tasks'), false)
  assert.equal(trashedWith(task, ''), false)
  assert.equal(trashedWith(null, null), false)
})

test('goneFromList: 一覧を最後まで作れていて、そこにないときだけ、ほかの所でゴミ箱へ移したと見なす', () => {
  const key = 'Tasks/a.md'
  assert.equal(goneFromList(key, new Set(['メモ.md'])), true)
  assert.equal(goneFromList(key, new Set(['メモ.md', key])), false)
  // 一覧が途中まで：ないのは上限で切れたためかもしれないので、移したとは見なさない
  assert.equal(goneFromList(key, new Set(['メモ.md']), { truncated: true }), false)
  // 一覧をまだ読めていない
  assert.equal(goneFromList(key, null), false)
})
