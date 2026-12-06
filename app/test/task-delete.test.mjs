import test from 'node:test'
import assert from 'node:assert/strict'

import { collectDescendants, confirmedChildren, deleteChoices, deleteQuestion, deletedText, findTask, isUnderTaskFolder, linkRows, planUnlinkInNote, propLinkTarget, relocateLink, sameOpenNote, sourceLinkNote, sourceNoteOf, taskLinksIn, trashFailedNotice, taskTitleOf, trashFailedText, unlinkedTrashCheck, unlinkRange, unsavedBlockText } from '../src/task-delete.mjs'
import { linkRefsIn } from '../src/task-unlinked.mjs'

const T = (path, parentPath = null, title = '') => ({ path, parentPath, title })

test('子孫を集める：子・孫・深い・別の親', () => {
  const tasks = [
    T('Tasks/root.md'),
    T('Tasks/a.md', 'Tasks/root.md'),
    T('Tasks/b.md', 'Tasks/root.md'),
    T('Tasks/a1.md', 'Tasks/a.md'),
    T('Tasks/a1x.md', 'Tasks/a1.md'),
    T('Tasks/other.md'),
    T('Tasks/other-child.md', 'Tasks/other.md'),
  ]
  assert.deepEqual(collectDescendants(tasks, 'Tasks/root.md').map((t) => t.path), ['Tasks/a.md', 'Tasks/b.md', 'Tasks/a1.md', 'Tasks/a1x.md'])
  assert.deepEqual(collectDescendants(tasks, 'Tasks/other.md').map((t) => t.path), ['Tasks/other-child.md'])
  assert.deepEqual(collectDescendants(tasks, 'Tasks/b.md'), [])
})

test('子孫を集める：深い階層でも全部たどる', () => {
  const tasks = [T('Tasks/0.md')]
  for (let i = 1; i <= 50; i++) tasks.push(T('Tasks/' + i + '.md', 'Tasks/' + (i - 1) + '.md'))
  assert.equal(collectDescendants(tasks, 'Tasks/0.md').length, 50)
})

test('子孫を集める：輪になっていても止まり、自分は入れない', () => {
  const tasks = [T('Tasks/x.md', 'Tasks/z.md'), T('Tasks/y.md', 'Tasks/x.md'), T('Tasks/z.md', 'Tasks/y.md'), T('Tasks/self.md', 'Tasks/self.md')]
  assert.deepEqual(collectDescendants(tasks, 'Tasks/x.md').map((t) => t.path), ['Tasks/y.md', 'Tasks/z.md'])
  assert.deepEqual(collectDescendants(tasks, 'Tasks/self.md'), [])
})

test('子孫を集める：大文字小文字・濁点の持ち方・.md の有無をそろえて比べる', () => {
  const nfd = 'Tasks/ダイ.md'.normalize('NFD')
  const tasks = [T('Tasks/ダイ.md'), T('Tasks/c.md', nfd), T('Tasks/d.md', 'tasks/C')]
  assert.deepEqual(collectDescendants(tasks, 'Tasks/ダイ.md').map((t) => t.path), ['Tasks/c.md', 'Tasks/d.md'])
  assert.equal(findTask(tasks, 'TASKS/c').path, 'Tasks/c.md')
  assert.equal(findTask(tasks, 'Tasks/none.md'), null)
})

test('Tasks の下か', () => {
  assert.equal(isUnderTaskFolder('Tasks/a.md'), true)
  assert.equal(isUnderTaskFolder('tasks/sub/a.md'), true)
  assert.equal(isUnderTaskFolder('MyTasks/a.md'), false)
  assert.equal(isUnderTaskFolder('Tasks.md'), false)
})

// 行の中のリンクを外した結果。
const cut = (line, linkText, nth = 0) => {
  let at = -1
  for (let i = 0; i <= nth; i++) at = line.indexOf(linkText, at + 1)
  const r = unlinkRange(line, 100, 100 + at, 100 + at + linkText.length)
  return line.slice(0, r.from - 100) + line.slice(r.to - 100)
}
const L = '[[Tasks/a|→タスク]]'

test('リンクを外す位置：行末なら前の空白も外す', () => {
  assert.equal(cut('- 目標の文 ' + L, L), '- 目標の文')
  assert.equal(cut('- 目標の文\t ' + L, L), '- 目標の文')
  assert.equal(cut('> - [ ] 引用の中 ' + L, L), '> - [ ] 引用の中')
})

test('リンクを外す位置：行の途中なら前の空白とリンクだけ', () => {
  assert.equal(cut('- 目標 ' + L + ' 続き', L), '- 目標 続き')
  // リンクのあとに空白が2つ（改行の印）があっても、そのまま残す。
  assert.equal(cut('- 目標 ' + L + '  ', L), '- 目標  ')
})

test('リンクを外す位置：箇条書きの記号やチェックボックスのすぐ後ろなら、記号の空白を残す', () => {
  assert.equal(cut('- ' + L, L), '- ')
  assert.equal(cut('- [ ] ' + L + ' 続き', L), '- [ ] 続き')
  assert.equal(cut('\t- ' + L, L), '\t- ')
  assert.equal(cut(L + ' 文', L), '文')
})

test('リンクを外す位置：前の文字にくっついていれば、リンクだけ', () => {
  assert.equal(cut('- 目標' + L, L), '- 目標')
  assert.equal(cut('- 目標 ' + L + '。', L), '- 目標 。')
})

test('リンクを外す位置：同じ行に2つあれば、指したほうだけ', () => {
  const two = '- A ' + L + ' B ' + L
  assert.equal(cut(two, L, 0), '- A B ' + L)
  assert.equal(cut(two, L, 1), '- A ' + L + ' B')
})

test('リンクを外す位置：範囲が行の外なら null', () => {
  assert.equal(unlinkRange('- a', 0, 5, 9), null)
  assert.equal(unlinkRange('- a', 0, 2, 2), null)
})

const known = new Set(['Tasks/a.md', 'Tasks/b.md', '90_Periodic/2026/Monthly/2026-11.md', 'a.md'])
const MONTH = '90_Periodic/2026/Monthly/2026-11.md'

test('goal・parent のノートの中のリンク：ちょうど1つなら外す変更', () => {
  const text = ['---', 'type: monthly', '---', '## ターゲット', '- 目標 [[Tasks/a|→タスク]]', '- 別 [[Tasks/b|→タスク]]'].join('\n')
  const plan = planUnlinkInNote(text, MONTH, 'Tasks/a.md', known)
  assert.equal(plan.count, 1)
  const after = text.slice(0, plan.change.from) + text.slice(plan.change.to)
  assert.equal(after.split('\n')[4], '- 目標')
  assert.equal(after.split('\n')[5], '- 別 [[Tasks/b|→タスク]]')
})

test('goal・parent のノートの中のリンク：0 か 2つ以上なら外さない', () => {
  assert.deepEqual(planUnlinkInNote('- なし', MONTH, 'Tasks/a.md', known), { count: 0, change: null })
  const two = '- 1 [[Tasks/a|→タスク]]\n- 2 [[Tasks/a]]'
  assert.deepEqual(planUnlinkInNote(two, MONTH, 'Tasks/a.md', known), { count: 2, change: null })
})

test('goal・parent のノートの中のリンク：プロパティ・コード・埋め込みは数えない。Markdown のリンクは数える', () => {
  const text = ['---', 'parent: "[[Tasks/a]]"', '---', '\x60\x60\x60', '[[Tasks/a]]', '\x60\x60\x60', '![[Tasks/a]]', '- [リンク](../../../Tasks/a.md)'].join('\n')
  const links = taskLinksIn(text, MONTH, 'Tasks/a.md', known)
  assert.equal(links.length, 1)
  assert.equal(links[0].text, '[リンク](../../../Tasks/a.md)')
})

test('goal・parent のノートの中のリンク：名前だけのリンクも、今のエディターと同じ規則で解決する', () => {
  // Tasks/a と、一番上の a.md がある。月のノートからの [[a]] は一番上の a.md を指すので、Tasks/a へのリンクではない。
  assert.equal(taskLinksIn('- [[a]]', MONTH, 'Tasks/a.md', known).length, 0)
  assert.equal(taskLinksIn('- [[a]]', 'Tasks/parent.md', 'Tasks/a.md', known).length, 1)
})

test('確認のあいだに文書が変わったら、リンクを見つけ直す', () => {
  const ctx = { notePath: MONTH, taskPath: 'Tasks/a.md', known }
  const text = '- 目標 [[Tasks/a|→タスク]]'
  const at = { from: 5, to: text.length, linkText: '[[Tasks/a|→タスク]]' }
  assert.equal(relocateLink(text, at, ctx).from, 5)
  const shifted = '- 追加\n' + text
  assert.equal(relocateLink(shifted, at, ctx).from, 5 + 5)
  assert.equal(relocateLink('- 目標', at, ctx), null)
  assert.equal(relocateLink(text + '\n' + text, { ...at, from: 0 }, ctx), null)
})

test('リンクを外しに行くノート：parent があれば親、なければ goal', () => {
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: '[[90_Periodic/2026/Monthly/2026-11]]', parent: '[[Tasks/a]]' }, known), { kind: 'parent', path: 'Tasks/a.md', exists: true })
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: '[[90_Periodic/2026/Monthly/2026-11]]', parent: '' }, known), { kind: 'goal', path: MONTH, exists: true })
  assert.equal(sourceNoteOf({ path: 'Tasks/x.md', goal: '', parent: '' }, known), null)
  assert.equal(sourceNoteOf({ path: 'Tasks/x.md', goal: '[[消えたノート]]' }, known).exists, false)
})

test('知らせの文', () => {
  assert.match(deleteQuestion({ title: 'T' }), /タスク「T」をゴミ箱へ移します。\n行のリンクも外します。/)
  assert.match(deleteQuestion({ title: 'T', childCount: 2 }), /サブタスクが2件あります/)
  assert.match(deleteQuestion({ title: 'T', unlink: 'none-count', sourceName: '2026-11', linkCount: 2 }), /2つある/)
  assert.match(deleteQuestion({ title: 'T', unlink: 'none-source' }), /goal も parent もない/)
  assert.deepEqual(deleteChoices(0).map((c) => c.value), ['root'])
  assert.deepEqual(deleteChoices(3).map((c) => c.value), ['all', 'root'])
  assert.ok(deleteChoices(3).every((c) => c.label.length <= 5))
  assert.match(deletedText({ title: 'T', movedChildren: 1 }), /とサブタスク1件をゴミ箱へ移しました。.*ノートはゴミ箱にあります/)
  assert.match(deletedText({ title: 'T', undo: false, unlinked: true }), /リンクも外しました。ノートはゴミ箱にあります。$/)
  assert.doesNotMatch(deletedText({ title: 'T', undo: false, unlinked: false }), /元に戻す|リンクも/)
  assert.match(trashFailedText(['Tasks/a.md']), /1件/)
})

// ---- E1 のレビューの小1〜小5 ----

test('確認の文：参照のリンクから消すときは、行のリンクとリンク元の扱いの両方を書く', () => {
  const both = deleteQuestion({ title: 'T', unlink: 'line', also: { unlink: 'source', sourceName: '2026-11' } })
  assert.match(both, /行のリンクも外します。\nリンク元の「2026-11」の中のリンクも外します。/)
  assert.match(deleteQuestion({ title: 'T', unlink: 'line', also: { unlink: 'none-count', sourceName: '2026-11', linkCount: 2 } }), /行のリンクも外します。\n「2026-11」の中にこのタスクへのリンクが2つある/)
  assert.match(deleteQuestion({ title: 'T', unlink: 'line', also: { unlink: 'none-missing' } }), /リンク元のノートが見つからない/)
  // also がなければ、今までどおり行のリンクだけ
  assert.equal(deleteQuestion({ title: 'T' }), 'タスク「T」をゴミ箱へ移します。\n行のリンクも外します。')
})

test('確認の文：リンク元が編集できないときの種類（none-editable）', () => {
  assert.match(deleteQuestion({ title: 'T', unlink: 'none-editable', sourceName: '2026-11' }), /「2026-11」は編集できないノートなので、その中のリンクは外しません。/)
  assert.match(deleteQuestion({ title: 'T', unlink: 'line', also: { unlink: 'none-editable', sourceName: 'P' } }), /行のリンクも外します。\n「P」は編集できない/)
})

test('知らせ：Cmd+Z は keyLabel を通す。リンク元のリンクも外したら書き添える', () => {
  const ctrl = (text) => text.replace(/\bCmd\+/g, 'Ctrl+')
  assert.match(deletedText({ title: 'T', keyLabel: ctrl }), /Ctrl\+Z/)
  assert.doesNotMatch(deletedText({ title: 'T', keyLabel: ctrl }), /Cmd/)
  assert.match(deletedText({ title: 'T', sourceName: '2026-11' }), /「2026-11」の中のリンクも外しました（こちらは「元に戻す」では戻りません）/)
  assert.match(deletedText({ title: 'T', undo: false, unlinked: true, sourceName: 'P' }), /リンクも外しました。「P」の中のリンクも外しました/)
})

test('ゴミ箱へ移せなかったとき：行のリンクを外していれば「元に戻す」で戻せることを添える', () => {
  const ctrl = (text) => text.replace(/\bCmd\+/g, 'Ctrl+')
  const lineFailed = trashFailedNotice({ failed: ['Tasks/a.md'], rootMoved: false, unlinked: true, undo: true, keyLabel: ctrl })
  assert.match(lineFailed, /^リンクは外しましたが、ゴミ箱へ移せなかった/)
  assert.match(lineFailed, /「元に戻す」（Ctrl\+Z）で、外したリンクを戻せます。$/)
  // ノートのほうから消したとき（履歴にない）は、戻し方を書かない
  assert.doesNotMatch(trashFailedNotice({ failed: ['Tasks/a.md'], rootMoved: false, unlinked: true, undo: false }), /元に戻す/)
  // 子だけ失敗したとき（タスク自身は移せた）は、失敗したものだけ
  assert.equal(trashFailedNotice({ failed: ['Tasks/b.md'], rootMoved: true, unlinked: true, undo: true }), trashFailedText(['Tasks/b.md']))
})

// ---- E2 のレビューの指摘（中2・小5・小6・小9） ----

test('リンクを探す：行内コードと HTML のコメントの中は数えない。位置は元の文書のまま', () => {
  const text = '- `[[Tasks/a]]` と <!-- [[Tasks/a]] --> と [[Tasks/a|→タスク]]\n<!--\n[[Tasks/a]]\n-->'
  const links = taskLinksIn(text, MONTH, 'Tasks/a.md', known)
  assert.equal(links.length, 1)
  assert.equal(text.slice(links[0].from, links[0].to), '[[Tasks/a|→タスク]]')
  assert.equal(links[0].lineText, text.split('\n')[0])
  assert.equal(linkRows('a `b` <!-- c --> d')[0].scan.length, 'a `b` <!-- c --> d'.length)
})

test('ゴミ箱へ移せなかったとき：リンク元のリンクも外していれば、タスク自身を移せなかったときだけ書き添える', () => {
  const failed = trashFailedNotice({ failed: ['Tasks/a.md'], rootMoved: false, unlinked: true, undo: true, sourceName: '2026-11' })
  assert.match(failed, /「元に戻す」（Cmd\+Z）で、外したリンクを戻せます。\n「2026-11」の中のリンクは外しました（「元に戻す」では戻りません）。$/)
  assert.doesNotMatch(trashFailedNotice({ failed: ['Tasks/b.md'], rootMoved: true, unlinked: true, undo: true, sourceName: '2026-11' }), /2026-11/)
  assert.equal(sourceLinkNote(''), '')
  assert.match(sourceLinkNote('P'), /^\n「P」の中のリンクは外しました/)
})

test('一覧の「ゴミ箱へ」：読み直した一覧で、まだ外れているときだけ移す', () => {
  const list = [{ path: 'Tasks/a.md', unlinked: true }, { path: 'Tasks/b.md', unlinked: false }]
  assert.equal(unlinkedTrashCheck(list, 'tasks/A.md').ok, true)
  assert.equal(unlinkedTrashCheck(list, 'Tasks/a.md').task.path, 'Tasks/a.md')
  assert.match(unlinkedTrashCheck(list, 'Tasks/b.md').message, /もうリンクが外れたタスクではない/)
  assert.match(unlinkedTrashCheck(list, 'Tasks/x.md').message, /もうリンクが外れたタスクではない/)
  assert.match(unlinkedTrashCheck(null, 'Tasks/a.md').message, /一覧を読めなかった/)
})

test('閉じていない <!-- のあとのリンク：行の途中なら数え、行頭なら（CommonMark の HTML のかたまり）数えない。表示名に行内コードがあっても、見つけたリンクの文字は元のまま', () => {
  assert.equal(taskLinksIn('文中に <!-- 閉じない\n- [[Tasks/a]]\n', MONTH, 'Tasks/a.md', known).length, 1)
  assert.equal(taskLinksIn('<!-- 閉じない\n- [[Tasks/a]]\n', MONTH, 'Tasks/a.md', known).length, 0)
  const text = '- [[Tasks/a|`x` の作業]]'
  const [link] = taskLinksIn(text, MONTH, 'Tasks/a.md', known)
  assert.equal(link.text, '[[Tasks/a|`x` の作業]]')
  // 位置がずれた文書でも、同じ文字で見つけ直せる
  assert.ok(relocateLink('先頭\n' + text, { from: link.from, to: link.to, linkText: link.text }, { notePath: MONTH, taskPath: 'Tasks/a.md', known }))
})

// ---- E2 の再レビューの指摘（小1）：HTML のコメントを CommonMark（プレビュー）と同じに見分ける ----

test('HTML のコメント：行の途中の <!-- は、同じ段落の中で閉じるときだけ。行頭の <!-- は --> のある行まで', () => {
  const count = (text) => taskLinksIn(text, MONTH, 'Tasks/a.md', known).length
  const cases = [
    // 行の途中の <!-- が、空行のあと（別の段落）の --> で閉じたことにならない
    ['文中に <!-- と書いた\n\n- [[Tasks/a]]\n\nA --> B\n', 1],
    // 同じ段落の中なら、行をまたいで閉じる
    ['a <!-- b\n[[Tasks/a]] -->\n', 0],
    ['a <!--\nx\n--> [[Tasks/a]]\n', 1],
    // 段落は、見出し・箇条書きの次の項目で終わる。見出しの中のコメントはその行だけ
    ['a <!-- b\n- [[Tasks/a]] -->\n', 1],
    ['# 見出し <!-- x\n[[Tasks/a]] -->\n', 1],
    ['- [ ] <!-- x\n- [[Tasks/a]]\n-->\n', 1],
    // > を省いて続けた行も、引用の中の同じ段落
    ['> a <!-- x\n[[Tasks/a]] -->\n', 0],
    // 行頭の <!-- は、空行をまたいで --> のある行（その行は全部）まで。閉じなければ文書の終わりまで
    ['<!--\n\n- [[Tasks/a]]\n\n-->\n', 0],
    ['<!-- x --> [[Tasks/a]]\n', 0],
    ['<!--\nx\n--> [[Tasks/a]]\n', 0],
    ['a\n<!-- c -->\n- [[Tasks/a]]\n', 1],
    // 入っている引用・箇条書きの項目が終われば、そこで終わる
    ['> <!-- x\n[[Tasks/a]]\n-->\n', 1],
    ['- <!-- x\n- [[Tasks/a]]\n-->\n', 1],
    ['- a\n  <!-- x\n- [[Tasks/a]]\n-->\n', 1],
    ['  <!-- x\n[[Tasks/a]]\n-->\n', 0],
    // > や字下げを省いて続けた行なら、箇条書きの項目は続いている（項目の中の <!-- は、項目が終わるまで）
    ['- a\n-->\n  <!-- w\n  [[Tasks/a]]\n[[Tasks/a]]\n', 1],
    // HTML のかたまりの中の ``` はコードの囲みにならない。かたまりのあとの ``` は囲み
    ['<!--\n```\n-->\n- [[Tasks/a]]\n', 1],
    ['<!-- x\n```\n-->\n```\n- [[Tasks/a]]\n', 0],
    // 行内コードが先なら、その中の <!-- はコメントにならない。<!--> と <!---> は、それだけで閉じたコメント
    ['`<!--` [[Tasks/a]] -->\n', 1],
    ['a <!--> [[Tasks/a]]\n', 1],
    ['a <!---> [[Tasks/a]]\n', 1],
    // 行末が CRLF でも同じ
    ['a\r\n<!-- c -->\r\n- [[Tasks/a]]\r\n', 1],
  ]
  for (const [text, want] of cases) {
    assert.equal(count(text), want, JSON.stringify(text))
    // 判定（linkRefsIn）も同じ数え方
    assert.equal(linkRefsIn(text).filter((ref) => ref.wiki === 'Tasks/a').length, want, JSON.stringify(text))
  }
  // scan の長さは行のまま（見つけた位置をそのまま文書の位置に使う）
  for (const row of linkRows('a <!-- b\nc --> d\n<!--\ne\n-->')) assert.equal(row.scan.length, row.text.length)
})

// ---- E2 の再レビューの指摘（小3・小4） ----

test('一覧の「ゴミ箱へ」の「すべて」：確認の文で数えた子だけを移す（確認の間に増えた子・ほかへ移った子は移さない）', () => {
  const before = [T('Tasks/root.md'), T('Tasks/a.md', 'Tasks/root.md'), T('Tasks/b.md', 'Tasks/root.md')]
  const confirmed = collectDescendants(before, 'Tasks/root.md')
  assert.equal(confirmed.length, 2)
  // 確認の間に c が増え、b はほかの親へ移った
  const after = [T('Tasks/root.md'), T('Tasks/A.md', 'Tasks/root.md'), T('Tasks/b.md', 'Tasks/other.md'), T('Tasks/c.md', 'Tasks/root.md'), T('Tasks/other.md')]
  assert.deepEqual(confirmedChildren(confirmed, collectDescendants(after, 'Tasks/root.md')).map((task) => task.path), ['Tasks/A.md'])
  assert.deepEqual(confirmedChildren([], collectDescendants(after, 'Tasks/root.md')), [])
})

test('一覧の「ゴミ箱へ」：止めるのは、判定に関わるノートの保存が止まっているときだけ。どの枠のどのノートかを書く', () => {
  const task = { path: 'Tasks/a.md', goal: '[[90_Periodic/2026/Monthly/2026-11]]', parent: '[[Tasks/p]]' }
  const knownHere = new Set([MONTH, 'Tasks/a.md', 'Tasks/p.md', 'Notes/x.md'])
  const check = (stuck, opts = {}) => unsavedBlockText(stuck, { paths: ['Tasks/a.md'], task, known: knownHere, split: true, ...opts })
  // 関係のないノートなら止めない
  assert.equal(check([{ pane: 'right', path: 'Notes/x.md' }]), '')
  assert.equal(check([]), '')
  // 移すタスク・goal・parent のノートなら止める
  assert.match(check([{ pane: 'right', path: 'tasks/A.md' }]), /^右の枠の「A」に、まだ保存できていない変更があります。/)
  assert.match(check([{ pane: 'left', path: MONTH }]), /^左の枠の「2026-11」に、/)
  assert.match(check([{ pane: 'left', path: 'Tasks/p.md' }, { pane: 'right', path: 'Notes/x.md' }]), /^左の枠の「p」に、/)
  // 移すサブタスク（paths に入れたもの）も
  assert.match(check([{ pane: 'right', path: 'Tasks/c.md' }], { paths: ['Tasks/a.md', 'Tasks/c.md'] }), /^右の枠の「c」に、/)
  // 両方なら両方。右の枠が開いていなければ、枠は書かない
  assert.match(check([{ pane: 'left', path: MONTH }, { pane: 'right', path: 'Tasks/a.md' }]), /^左の枠の「2026-11」と、右の枠の「a」に、/)
  assert.match(check([{ pane: 'left', path: MONTH }], { split: false }), /^開いている「2026-11」に、/)
})

// ---- E2 の3回目のレビュー：リンクの数え方を、プレビューと同じ Markdown の読み取り（@lezer/markdown）に合わせる ----

test('リンクの数え方はプレビューの読み取りと同じ：引用・HTML のかたまり・下線の見出し・表・\\<!-- ・箇条書きの中の引用', () => {
  const count = (text) => taskLinksIn(text, MONTH, 'Tasks/a.md', known).length
  const refs = (text) => linkRefsIn(text).filter((ref) => ref.wiki === 'Tasks/a').length
  const cases = [
    // 1. 引用の中で始まったコメントのかたまりは、> のない空行で終わる（引用が終わる）
    ['> <!-- x\n\n> [[Tasks/a]]\n', 1],
    // 2. <div> などの HTML のかたまりの中の行頭の <!-- は、コメントの始まりではない（かたまりは空行で終わる）
    ['<div>\n<!-- x\n\n[[Tasks/a]]\n', 1],
    // HTML のかたまりの中のリンクは、プレビューでもリンクにならない（文字のまま）
    ['<div>\n[[Tasks/a]]\n</div>\n', 0],
    // 3. = の下線の見出しと、段落を切る <div> の行で段落が終わる（行の途中の <!-- は閉じない）
    ['a <!-- x\n===\n[[Tasks/a]] -->', 1],
    ['a <!-- x [[Tasks/a]]\n<div>\n-->', 1],
    // 4. 表は、セルごとに読む。セルをまたぐ <!-- はコメントにならない
    ['| <!-- x | [[Tasks/a]] |\n| --- | --- |\n| --> | y |\n', 1],
    ['| a | b |\n| --- | --- |\n| <!-- x | [[Tasks/a]] |\n| --> | y |\n', 1],
    // 区切りの行（| --- |）がなければ表ではなく段落。段落の中では、行をまたいで閉じたコメント
    ['| <!-- x | [[Tasks/a]] |\n| --> | y |', 0],
    // 5. \\ の付いた <!-- は、ただの文字
    ['\\<!-- x [[Tasks/a]] -->', 1],
    // 6. 箇条書きの中の引用で始まったコメントのかたまりは、次の行の引用に続く
    ['- > <!-- x\n  > [[Tasks/a]]', 0],
    // 字下げ4つのコードの中は数えない。箇条書きの中の字下げは、コードではない
    ['    [[Tasks/a]]\n', 0],
    ['- a\n    [[Tasks/a]]\n', 1],
  ]
  for (const [text, want] of cases) {
    assert.equal(count(text), want, JSON.stringify(text))
    assert.equal(refs(text), want, JSON.stringify(text))
  }
  // 6. 隠れたリンクは外さない（見えるリンクがなければ、外すものは0）
  assert.deepEqual(planUnlinkInNote('- > <!-- x\n  > [[Tasks/a]]', MONTH, 'Tasks/a.md', known), { count: 0, change: null })
  // 見えるリンクだけを外す（隠れたほうはそのまま）
  const text = '- > <!-- x\n  > [[Tasks/a]]\n  > -->\n- 見る [[Tasks/a]]\n'
  const plan = planUnlinkInNote(text, MONTH, 'Tasks/a.md', known)
  assert.equal(plan.count, 1)
  assert.equal(text.slice(0, plan.change.from) + text.slice(plan.change.to), '- > <!-- x\n  > [[Tasks/a]]\n  > -->\n- 見る\n')
  // scan の長さは行のまま
  for (const row of linkRows('> <!-- x\n\n> [[Tasks/a]]\n\x60\x60\x60\n[[Tasks/a]]\n\x60\x60\x60\n')) assert.equal(row.scan.length, row.text.length)
})

// ---- E2 の4回目のレビュー：処理命令 <?…?> と、%% のコメントの中のコードなど ----

test('リンクの数え方：処理命令 <?…?> の中は数えない。%% のコメントの中は数えるが、%% がなければコードやコメントになる部分は数えない', () => {
  const count = (text) => taskLinksIn(text, MONTH, 'Tasks/a.md', known).length
  const refs = (text) => linkRefsIn(text).filter((ref) => ref.wiki === 'Tasks/a').length
  const cases = [
    // 1. 行頭の <? は、?> がなければ文書の終わりまで処理命令（プレビューでは文字のまま）
    ['<?php\n[[Tasks/a]]', 0],
    ['<?php echo 1 ?>\n[[Tasks/a]]', 1],
    ['x <?pi [[Tasks/a]] ?> y', 0],
    // 2. 行頭の閉じない %% の中でも、コードの囲みと HTML のコメントの中は数えない（閉じた %% でも、行の中の %% でも同じ）
    ['%%\n\x60\x60\x60\n[[Tasks/a]]\n\x60\x60\x60', 0],
    ['%%\n<!--\n[[Tasks/a]]\n-->', 0],
    ['%%\n\x60\x60\x60\n[[Tasks/a]]\n\x60\x60\x60\n%%', 0],
    ['%%\x60[[Tasks/a]]\x60%%', 0],
    ['%% <!-- [[Tasks/a]] --> %%', 0],
    // 読み直すのはコメントの部分だけ。閉じた %% のあとは、コメントの中の \x60\x60\x60 に続かない（プレビューでもリンク）
    ['%%\n\x60\x60\x60\n%%\n[[Tasks/a]]', 1],
    // 今の方針のまま：%% のコメントと数式の中のリンクは数える
    ['%%\n[[Tasks/a]]', 1],
    ['%%[[Tasks/a]]%%', 1],
    ['$[[Tasks/a]]$', 1],
  ]
  for (const [text, want] of cases) {
    assert.equal(count(text), want, JSON.stringify(text))
    assert.equal(refs(text), want, JSON.stringify(text))
  }
  // 処理命令の中のリンクは外さない（見えるリンクだけを外す）
  assert.deepEqual(planUnlinkInNote('<?php\n[[Tasks/a]]', MONTH, 'Tasks/a.md', known), { count: 0, change: null })
  const text = '見る [[Tasks/a]]\n<?php\n[[Tasks/a]]'
  const plan = planUnlinkInNote(text, MONTH, 'Tasks/a.md', known)
  assert.equal(plan.count, 1)
  assert.equal(text.slice(0, plan.change.from) + text.slice(plan.change.to), '見る\n<?php\n[[Tasks/a]]')
  // %% のコメントの中のコードの囲みの中のリンクも外さない
  const pct = '%%\n\x60\x60\x60\n[[Tasks/a]]\n\x60\x60\x60\n%%\n見る [[Tasks/a]]\n'
  const plan2 = planUnlinkInNote(pct, MONTH, 'Tasks/a.md', known)
  assert.equal(plan2.count, 1)
  assert.equal(pct.slice(0, plan2.change.from) + pct.slice(plan2.change.to), '%%\n\x60\x60\x60\n[[Tasks/a]]\n\x60\x60\x60\n%%\n見る\n')
  for (const row of linkRows(pct)) assert.equal(row.scan.length, row.text.length)
})

test('中：大文字小文字だけ違う2つのタスク。a.md を消すとき、A.md を探し当てたり、子として集めたりしない', () => {
  const tasks = [T('Tasks/A.md'), T('Tasks/a.md'), T('Tasks/A-child.md', 'Tasks/A.md'), T('Tasks/a-child.md', 'Tasks/a.md')]
  assert.equal(findTask(tasks, 'Tasks/a.md').path, 'Tasks/a.md')
  assert.equal(findTask(tasks, 'Tasks/A.md').path, 'Tasks/A.md')
  // 綴りが一覧のどちらとも違うときは、どちらとも決めない
  assert.equal(findTask(tasks, 'tasks/A.md'), null)
  assert.deepEqual(collectDescendants(tasks, 'Tasks/a.md').map((t) => t.path), ['Tasks/a-child.md'])
  assert.deepEqual(collectDescendants(tasks, 'Tasks/A.md').map((t) => t.path), ['Tasks/A-child.md'])
  // 親の綴りが、一覧のどちらとも決まらない子は、どちらの子にもしない
  const vague = [...tasks, T('Tasks/x.md', 'tasks/A')]
  assert.deepEqual(collectDescendants(vague, 'Tasks/a.md').map((t) => t.path), ['Tasks/a-child.md'])
  assert.deepEqual(collectDescendants(vague, 'Tasks/A.md').map((t) => t.path), ['Tasks/A-child.md'])
  // 一覧の「ゴミ箱へ」：読み直した一覧でも、a.md のつもりで A.md を探し当てない
  assert.equal(unlinkedTrashCheck([{ path: 'Tasks/A.md', unlinked: true }, { path: 'Tasks/a.md', unlinked: false }], 'Tasks/a.md').ok, false)
  // 確認した子が a.md だけなら、A.md は移さない
  assert.deepEqual(confirmedChildren([T('Tasks/a.md')], [T('Tasks/A.md'), T('Tasks/a.md')]).map((t) => t.path), ['Tasks/a.md'])
})

test('中：大文字小文字だけ違う2つのタスク。A.md を消しても、a.md へのリンクは外さない（known の並びによらない）', () => {
  const tasks = [T('Tasks/A.md'), T('Tasks/a.md')]
  const text = ['- 小 [[Tasks/a|→タスク]]', '- 大 [[Tasks/A|→タスク]]', '- md [小](../../../Tasks/a.md)'].join('\n')
  for (const order of [['Tasks/A.md', 'Tasks/a.md'], ['Tasks/a.md', 'Tasks/A.md']]) {
    const vault = new Set([...order, MONTH])
    assert.deepEqual(taskLinksIn(text, MONTH, 'Tasks/A.md', vault, tasks).map((l) => l.text), ['[[Tasks/A|→タスク]]'])
    assert.deepEqual(taskLinksIn(text, MONTH, 'Tasks/a.md', vault, tasks).map((l) => l.text), ['[[Tasks/a|→タスク]]', '[小](../../../Tasks/a.md)'])
    const plan = planUnlinkInNote('- 小 [[Tasks/a|→タスク]]', MONTH, 'Tasks/A.md', vault, tasks)
    assert.deepEqual(plan, { count: 0, change: null })
    // 確認のあいだに見つけ直すときも、同じ場所の a.md へのリンクを A.md へのリンクとしない
    const at = { from: 4, to: 4 + '[[Tasks/a|→タスク]]'.length, linkText: '[[Tasks/a|→タスク]]' }
    assert.equal(relocateLink('- 小 [[Tasks/a|→タスク]]\n- 小 [[Tasks/a|→タスク]]', { ...at, from: 0 }, { notePath: MONTH, taskPath: 'Tasks/A.md', known: vault, tasks }), null)
    // 同じ場所に同じ文字があっても（右クリックで解決した先が A.md だったとき）、a.md へのリンクなら見つけたとしない
    assert.equal(relocateLink('- 小 [[Tasks/a|→タスク]]', at, { notePath: MONTH, taskPath: 'Tasks/A.md', known: vault, tasks }), null)
    assert.equal(relocateLink('- 小 [[Tasks/a|→タスク]]', at, { notePath: MONTH, taskPath: 'Tasks/a.md', known: vault, tasks }).from, 4)
  }
  // タスクが1つだけなら、前と同じく大文字小文字を問わずに数える
  const one = [T('Tasks/a.md')]
  assert.equal(taskLinksIn('- [[tasks/A]]\n- [x](../../../TASKS/a.md)', MONTH, 'Tasks/a.md', new Set(['Tasks/a.md', MONTH]), one).length, 2)
})

test('小1：正規表現で数えない形のリンクも、同じ場所に同じ文字があり、このタスクを指すなら見つけ直す', () => {
  const vault = new Set(['Tasks/a.md', 'Tasks/a b.md', 'Tasks/a(1).md', MONTH])
  const tasks = [T('Tasks/a.md'), T('Tasks/a b.md'), T('Tasks/a(1).md')]
  const cases = [
    ['- 山かっこ [t](<../../../Tasks/a b.md>)', '[t](<../../../Tasks/a b.md>)', 'Tasks/a b.md'],
    ['- かっこ [t](../../../Tasks/a(1).md)', '[t](../../../Tasks/a(1).md)', 'Tasks/a(1).md'],
    ["- 題名 [t](../../../Tasks/a.md '題')", "[t](../../../Tasks/a.md '題')", 'Tasks/a.md'],
    ['- 前に [x [t](../../../Tasks/a.md)', '[t](../../../Tasks/a.md)', 'Tasks/a.md'],
    // 表示名に行内コードがある山かっこの形
    ['- 行内コード [`t`](<../../../Tasks/a b.md>)', '[`t`](<../../../Tasks/a b.md>)', 'Tasks/a b.md'],
  ]
  for (const [text, linkText, taskPath] of cases) {
    const from = text.lastIndexOf(linkText)
    const at = { from, to: from + linkText.length, linkText, taskPath }
    // 正規表現の数え方では、この場所のリンクとして数えない（だから前は断っていた）
    assert.equal(taskLinksIn(text, MONTH, taskPath, vault, tasks).some((l) => l.from === from && l.text === linkText), false, text)
    const found = relocateLink(text, at, { notePath: MONTH, taskPath, known: vault, tasks })
    assert.ok(found, text)
    assert.deepEqual([found.from, found.to, found.lineFrom, found.lineText], [from, from + linkText.length, 0, text])
    // info.taskPath を渡さなくても、文字から読んだ行き先で決める
    assert.ok(relocateLink(text, { ...at, taskPath: undefined }, { notePath: MONTH, taskPath, known: vault, tasks }), text)
    // 別のタスクを消すときには使わない
    assert.equal(relocateLink(text, at, { notePath: MONTH, taskPath: 'Tasks/b.md', known: new Set([...vault, 'Tasks/b.md']), tasks: [...tasks, T('Tasks/b.md')] }), null, text)
    // 確認のあいだにコードの中へ入った（今はリンクにならない）なら外さない
    const coded = text.slice(0, from) + '`' + linkText + '`'
    assert.equal(relocateLink(coded, { ...at, from: from + 1, to: from + 1 + linkText.length }, { notePath: MONTH, taskPath, known: vault, tasks }), null, text)
  }
  // ふつうの Mac（タスクは1件）で、綴りが大文字小文字だけ違っても外せる
  const one = [T('Tasks/a.md')]
  const text = "- 題名 [t](../../../TASKS/a.md '題')"
  const linkText = "[t](../../../TASKS/a.md '題')"
  const from = text.indexOf(linkText)
  assert.ok(relocateLink(text, { from, to: from + linkText.length, linkText, taskPath: 'TASKS/a.md' }, { notePath: MONTH, taskPath: 'Tasks/a.md', known: new Set(['Tasks/a.md', MONTH]), tasks: one }))
  // A.md と a.md の両方があるとき、a.md と書いたリンクを A.md として外さない（右クリックで A.md に解決されても）
  const twins = [T('Tasks/A.md'), T('Tasks/a.md')]
  const both = new Set(['Tasks/A.md', 'Tasks/a.md', MONTH])
  const t2 = "- 題名 [t](../../../Tasks/a.md '題')"
  const l2 = "[t](../../../Tasks/a.md '題')"
  const f2 = t2.indexOf(l2)
  assert.equal(relocateLink(t2, { from: f2, to: f2 + l2.length, linkText: l2, taskPath: 'Tasks/A.md' }, { notePath: MONTH, taskPath: 'Tasks/A.md', known: both, tasks: twins }), null)
  assert.ok(relocateLink(t2, { from: f2, to: f2 + l2.length, linkText: l2, taskPath: 'Tasks/a.md' }, { notePath: MONTH, taskPath: 'Tasks/a.md', known: both, tasks: twins }))
})

test('小A：同じ場所の確かめは文書の全体を読み、画像・エスケープした [ をリンクとして外さない。リンクの表示名の中のリンクは外せる', () => {
  const vault = new Set(['Tasks/a.md', 'Tasks/a b.md', MONTH])
  const tasks = [T('Tasks/a.md'), T('Tasks/a b.md')]
  // linkText は ! や \ のすぐ後ろから。外すと本文に1文字残るので外さない
  const refused = [
    ['- 画像 ![t](<../../../Tasks/a b.md>)', '[t](<../../../Tasks/a b.md>)', 'Tasks/a b.md'],
    ['- 画像 ![t](../../../Tasks/a.md)', '[t](../../../Tasks/a.md)', 'Tasks/a.md'],
    ['- 埋め込み ![[Tasks/a]]', '[[Tasks/a]]', 'Tasks/a.md'],
    ['- エスケープ \\[t](<../../../Tasks/a b.md>)', '[t](<../../../Tasks/a b.md>)', 'Tasks/a b.md'],
  ]
  for (const [text, linkText, taskPath] of refused) {
    const from = text.lastIndexOf(linkText)
    assert.equal(relocateLink(text, { from, to: from + linkText.length, linkText, taskPath }, { notePath: MONTH, taskPath, known: vault, tasks }), null, text)
  }
  // 外のリンクの表示名の中にあるリンクは、プレビューでも内側がリンクになるので外せる
  const text = '- 内側 [a [t](../../../Tasks/a.md) b](http://x)'
  const linkText = '[t](../../../Tasks/a.md)'
  const from = text.indexOf(linkText)
  const found = relocateLink(text, { from, to: from + linkText.length, linkText, taskPath: 'Tasks/a.md' }, { notePath: MONTH, taskPath: 'Tasks/a.md', known: vault, tasks })
  assert.ok(found)
  assert.deepEqual([found.from, found.to, found.lineFrom, found.lineText], [from, from + linkText.length, 0, text])
  // 2行目でも、行の頭と行の文字が合う
  const two = '先頭\n' + text
  const f2 = two.indexOf(linkText)
  const found2 = relocateLink(two, { from: f2, to: f2 + linkText.length, linkText, taskPath: 'Tasks/a.md' }, { notePath: MONTH, taskPath: 'Tasks/a.md', known: vault, tasks })
  assert.deepEqual([found2.lineFrom, found2.lineText], [3, text])
})

test('小3：リンク元が開いているノートか（sameOpenNote）。別々と決まるときだけ別', () => {
  assert.equal(sameOpenNote('Goals/G.md', 'Goals/G.md', new Set()), true)
  assert.equal(sameOpenNote('Goals/G', 'Goals/G.md', null), true)
  // ふつうの Mac で綴りだけ違う：Vault には1つだけなので同じノート（裏からサーバーで書かない）
  assert.equal(sameOpenNote('goals/g.md', 'Goals/G.md', new Set(['Goals/G.md'])), true)
  assert.equal(sameOpenNote('goals/g.md', 'Goals/G.md', null), true)
  // 両方の綴りが Vault に別々にある：別のノート
  assert.equal(sameOpenNote('Goals/g.md', 'Goals/G.md', new Set(['Goals/G.md', 'Goals/g.md'])), false)
  assert.equal(sameOpenNote('Goals/H.md', 'Goals/G.md', new Set()), false)
  assert.equal(sameOpenNote(null, 'Goals/G.md', new Set()), false)
})

// ---- W：リンクの既定の形（goal・parent は .md 付きのパス、行のリンクは相対パス） ----

test('W：goal の素の値 "メモ.md" は根から解き、parent の "親.md" は今までどおり Tasks/ を先に見る', () => {
  const known = new Set(['メモ.md', 'Tasks/メモ.md', 'Tasks/x.md', '親.md', 'Tasks/親.md', 'Tasks/y.md', 'a/b.md', 'Tasks/z.md'])
  // Tasks/ に同じ名前のノートがあっても、goal は根のノート
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: 'メモ.md', parent: '' }, known), { kind: 'goal', path: 'メモ.md', exists: true })
  // 根にない goal の "y.md" と、相対の "../a/b.md" は、今の解き方に戻って見つかる
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: 'y.md', parent: '' }, known), { kind: 'goal', path: 'Tasks/y.md', exists: true })
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: '../a/b.md', parent: '' }, known), { kind: 'goal', path: 'a/b.md', exists: true })
  // parent の "親.md" は、根と Tasks/ の両方にあれば Tasks/（サーバーの parentPath と同じ）
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: 'メモ.md', parent: '親.md' }, known), { kind: 'parent', path: 'Tasks/親.md', exists: true })
  // .md のない素の値は、goal でも今の解き方のまま（同じフォルダーを先に見る）
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: 'メモ', parent: '' }, known), { kind: 'goal', path: 'Tasks/メモ.md', exists: true })
  // NoteDock が書く形（/ を含むパス）と、古い [[ ]] の形
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: '', parent: 'Tasks/z.md' }, known), { kind: 'parent', path: 'Tasks/z.md', exists: true })
  assert.deepEqual(sourceNoteOf({ path: 'Tasks/x.md', goal: '[[メモ]]', parent: '' }, known), { kind: 'goal', path: 'Tasks/メモ.md', exists: true })
  // 保存が止まっているノートの判定も、goal と parent を同じに解く
  const text = unsavedBlockText([{ pane: 'left', path: 'メモ.md' }], { task: { path: 'Tasks/x.md', goal: 'メモ.md', parent: '' }, known })
  assert.match(text, /「メモ」に、まだ保存できていない変更があります/)
  assert.equal(unsavedBlockText([{ pane: 'left', path: '親.md' }], { task: { path: 'Tasks/x.md', goal: '', parent: '親.md' }, known }), '')
})

test('W：削除でリンクを外すとき、相対パスのリンクは書いたノートから解く。両方の形があれば2つと数える', () => {
  const DAY = '90_Periodic/2026/Daily/2026-11-29.md'
  const task = 'Tasks/2026-11-29-買い物 (急ぎ).md'
  const known = new Set([DAY, task, '90_Periodic/2026/2026.md'])
  const line = '- 買い物 [→タスク](../../../Tasks/2026-11-29-買い物%20%28急ぎ%29.md)'
  const plan = planUnlinkInNote(line + '\n', DAY, task, known)
  assert.equal(plan.count, 1)
  assert.deepEqual(plan.change, { from: '- 買い物'.length, to: line.length, insert: '' })
  // 同じ文字を、深さの違うノートのものとして渡すと見つけない
  assert.equal(planUnlinkInNote(line + '\n', '90_Periodic/2026/2026.md', task, known).count, 0)
  assert.equal(planUnlinkInNote(line + '\n', '10_Projects/a/b/c/d.md', task, known).count, 0)
  // 古い [[ ]] の行と新しい行が1つのノートにあれば2つ
  const both = line + '\n- 同じ [[Tasks/2026-11-29-買い物 (急ぎ)|→タスク]]\n'
  assert.deepEqual(planUnlinkInNote(both, DAY, task, known), { count: 2, change: null })
  // 押した場所のリンクを探し直す（上に行を足した）
  const [link] = taskLinksIn(line, DAY, task, known)
  const at = { from: link.from, to: link.to, linkText: link.text }
  assert.equal(relocateLink('上の行\n' + line, at, { notePath: DAY, taskPath: task, known }).from, link.from + '上の行\n'.length)
  assert.equal(relocateLink(line, at, { notePath: '90_Periodic/2026/2026.md', taskPath: task, known }), null)
})

// ---- N1：プロパティ欄の goal・parent のリンク ----

test('N1：propLinkTarget は [[ ]]・別名・素のパス・.md 付きのパスを、削除と同じ解き方で解く', () => {
  const known = new Set(['notes/a.md', 'Tasks/x.md', 'Tasks/親.md', 'Tasks/2026-11-28-買い物.md', '90_Periodic/2026/Weekly/2026-W48.md'])
  const of = (key, value) => propLinkTarget({ notePath: 'Tasks/x.md', key, value, known })
  assert.deepEqual(of('goal', '[[notes/a]]'), { path: 'notes/a.md', exists: true, label: 'a' })
  // 0.1.4 までの別名のない [[ ]] も、パスの最後の名前だけ（.md も外す）
  assert.deepEqual(of('goal', '[[90_Periodic/2026/Weekly/2026-W48]]'), { path: '90_Periodic/2026/Weekly/2026-W48.md', exists: true, label: '2026-W48' })
  assert.deepEqual(of('goal', '[[notes/a.md]]'), { path: 'notes/a.md', exists: true, label: 'a' })
  assert.deepEqual(of('goal', '[[notes/a|別名]]'), { path: 'notes/a.md', exists: true, label: '別名' })
  assert.deepEqual(of('parent', 'Tasks/親'), { path: 'Tasks/親.md', exists: true, label: '親' })
  assert.deepEqual(of('parent', 'Tasks/2026-11-28-買い物.md'), { path: 'Tasks/2026-11-28-買い物.md', exists: true, label: '2026-11-28-買い物' })
  assert.deepEqual(of('goal', '90_Periodic/2026/Weekly/2026-W48.md'), { path: '90_Periodic/2026/Weekly/2026-W48.md', exists: true, label: '2026-W48' })
  // 前後の空白は見ない
  assert.deepEqual(of('goal', '  [[notes/a]] '), { path: 'notes/a.md', exists: true, label: 'a' })
})

test('N1：propLinkTarget は名前だけの値を、goal と parent で sourceNoteOf と同じに解く', () => {
  const known = new Set(['メモ.md', 'Tasks/メモ.md', 'Tasks/x.md', '親.md', 'Tasks/親.md'])
  const of = (key, value) => propLinkTarget({ notePath: 'Tasks/x.md', key, value, known })
  // goal の .md 付きの名前だけの値は、Tasks/ に同じ名前があっても根を先に見る（W-2 の2）
  assert.equal(of('goal', 'メモ.md').path, 'メモ.md')
  // .md のない値と parent は、同じフォルダー（Tasks/）を先に見る
  assert.equal(of('goal', 'メモ').path, 'Tasks/メモ.md')
  assert.equal(of('goal', '[[メモ]]').path, 'Tasks/メモ.md')
  assert.equal(of('parent', '親.md').path, 'Tasks/親.md')
  assert.equal(of('parent', '親').path, 'Tasks/親.md')
  // 根になければ今の解き方に戻る
  assert.equal(of('goal', 'x.md').path, 'Tasks/x.md')
  // 削除でリンクを外しに行くノートと同じ
  for (const [goal, parent] of [['メモ.md', ''], ['メモ', ''], ['', '親.md'], ['[[メモ]]', '']]) {
    const source = sourceNoteOf({ path: 'Tasks/x.md', goal, parent }, known)
    const key = parent ? 'parent' : 'goal'
    assert.equal(of(key, parent || goal).path, source.path, goal + ' / ' + parent)
  }
})

test('N1：propLinkTarget は、ないノートを exists: false で返し、空・リンクでない文字・知らない項目は null', () => {
  const known = new Set(['Tasks/x.md'])
  const of = (key, value) => propLinkTarget({ notePath: 'Tasks/x.md', key, value, known })
  // ないノートの [[ ]] でない値は、切らずに値をそのまま出す
  assert.deepEqual(of('goal', '消えたノート.md'), { path: '消えたノート.md', exists: false, label: '消えたノート.md' })
  assert.deepEqual(of('parent', 'Tasks/ない.md'), { path: 'Tasks/ない.md', exists: false, label: 'Tasks/ない.md' })
  assert.equal(of('goal', 'A/B テスト').label, 'A/B テスト')
  assert.equal(of('goal', '週次レビュー #重要').label, '週次レビュー #重要')
  assert.equal(of('goal', 'https://example.com').label, 'https://example.com')
  assert.equal(of('goal', '  今週中に終える ').label, '今週中に終える')
  // ないノートでも [[ ]] の値は名前（別名があれば別名）
  assert.deepEqual(of('parent', '[[Tasks/ない]]'), { path: 'Tasks/ない.md', exists: false, label: 'ない' })
  assert.equal(of('parent', '[[Tasks/ない|親]]').label, '親')
  assert.equal(of('goal', ''), null)
  assert.equal(of('goal', '   '), null)
  assert.equal(of('goal', '[[a'), null)
  assert.equal(of('goal', 'a]]'), null)
  assert.equal(of('goal', '[[a]] と [[b]]'), null)
  assert.equal(of('goal', '[x](a.md)'), null)
  assert.equal(of('goal', '[[#見出し]]'), null)
  assert.equal(of('goal', ['a']), null)
  assert.equal(of('title', 'Tasks/x.md'), null)
  // key の渡し忘れは goal として解かない
  assert.equal(propLinkTarget({ notePath: 'Tasks/x.md', value: 'Tasks/x.md', known }), null)
  assert.equal(propLinkTarget({ key: 'goal', value: 'Tasks/x.md', known }), null)
  assert.equal(propLinkTarget(), null)
  // 一覧がないときは、resolveWikiTarget と同じく「ある」とみなす
  assert.deepEqual(propLinkTarget({ notePath: 'Tasks/x.md', key: 'parent', value: 'Tasks/y.md', known: null }), { path: 'Tasks/y.md', exists: true, label: 'y' })
})

test('N1：propLinkTarget は濁点の持ち方と大文字小文字の違いをそろえて、一覧のパスを返す', () => {
  const nfc = 'Tasks/がっこう.md'
  const known = new Set([nfc, 'Notes/Plan.md'])
  const nfd = 'Tasks/がっこう.md'.normalize('NFD')
  assert.notEqual(nfd, nfc)
  assert.deepEqual(propLinkTarget({ notePath: 'Tasks/x.md', key: 'parent', value: nfd, known }), { path: nfc, exists: true, label: 'がっこう'.normalize('NFD') })
  assert.equal(propLinkTarget({ notePath: 'Tasks/x.md', key: 'goal', value: 'notes/plan.md', known }).path, 'Notes/Plan.md')
})

test('確かめの文の題名：Markdown のリンクは文字だけ、太字の記号も外す。題名がなければファイル名（BL-040）', () => {
  assert.equal(taskTitleOf({ title: '[How Smart People Use AI in 2027](https://youtu.be/bkPkPmwCaU0)', path: 'Tasks/a.md' }), 'How Smart People Use AI in 2027')
  assert.equal(taskTitleOf({ title: '**6/4** 動画公開', path: 'Tasks/a.md' }), '6/4 動画公開')
  assert.equal(taskTitleOf({ title: '', path: 'Tasks/2026-12-05-名前.md' }), '2026-12-05-名前')
})
