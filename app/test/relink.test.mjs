import assert from 'node:assert/strict'
import test from 'node:test'

import { keptLinesText, movedPath, planRelink, planRelinkDetail, relinkText } from '../src/relink.mjs'

const known = ['日記/2026/11-08.md', 'プロジェクト/企画.md', 'プロジェクト/memo.md', 'Home.md', 'a/同名.md', 'b/同名.md']

test('動かす元と先から、新しい場所を出す', () => {
  assert.equal(movedPath('a/b.md', { from: 'a/b.md', to: 'c/b.md' }), 'c/b.md')
  assert.equal(movedPath('a/x/y.md', { from: 'a', to: 'z/a' }), 'z/a/x/y.md')
  assert.equal(movedPath('ab/y.md', { from: 'a', to: 'z/a' }), null)
})

test('動かしたノートを指す普通のリンクを、相手のノートから見た場所に直す', () => {
  const move = { from: 'プロジェクト/企画.md', to: 'アーカイブ/企画.md' }
  const plan = planRelink([{ path: 'Home.md', text: '[企画](プロジェクト/企画.md#目的) と [外](https://x.y) と [自分](#a)' }], move, known)
  assert.equal(plan.length, 1)
  assert.equal(plan[0].text, '[企画](アーカイブ/企画.md#目的) と [外](https://x.y) と [自分](#a)')
  assert.equal(plan[0].count, 1)
})

test('動かしたノートの中の、ほかのノートへの普通のリンクも直す', () => {
  const move = { from: 'プロジェクト/企画.md', to: '日記/2026/企画.md' }
  const plan = planRelink([{ path: 'プロジェクト/企画.md', text: '[メモ](memo.md) [家](../Home.md) [上から](/Home.md)' }], move, known)
  assert.equal(plan[0].path, '日記/2026/企画.md')
  assert.equal(plan[0].text, '[メモ](../../プロジェクト/memo.md) [家](../../Home.md) [上から](/Home.md)')
})

test('名前だけの [[ ]] は、名前が変わったときだけ直す。見出しと表示名は残す', () => {
  const renamed = planRelink([{ path: 'Home.md', text: '[[企画#目的|企画の目的]] [[memo]]' }], { from: 'プロジェクト/企画.md', to: 'プロジェクト/計画.md' }, known)
  assert.equal(renamed[0].text, '[[計画#目的|企画の目的]] [[memo]]')
  const moved = planRelink([{ path: 'Home.md', text: '[[企画]]' }], { from: 'プロジェクト/企画.md', to: 'アーカイブ/企画.md' }, known)
  assert.equal(moved.length, 0)
})

test('同じ名前のノートがあって名前だけでは届かなくなるときは、場所付きにする', () => {
  const plan = planRelink([{ path: 'Home.md', text: '[[memo]]' }], { from: 'プロジェクト/memo.md', to: 'c/同名.md' }, known)
  assert.equal(plan[0].text, '[[c/同名]]')
})

test('場所付きの [[ ]] と、表の中の \\| はそのまま形を保つ', () => {
  const plan = planRelink([{ path: 'Home.md', text: '| [[プロジェクト/企画\\|企画]] |' }], { from: 'プロジェクト', to: 'アーカイブ/プロジェクト' }, known)
  assert.equal(plan[0].text, '| [[アーカイブ/プロジェクト/企画\\|企画]] |')
})

test('コードの中のリンクは書き換えない', () => {
  const text = '```\n[a](プロジェクト/企画.md)\n```\n`[[企画]]` [b](プロジェクト/企画.md)'
  const result = relinkText(text, { note: 'Home.md', after: 'Home.md', move: { from: 'プロジェクト/企画.md', to: 'x/y.md' }, knownBefore: known, knownAfter: known.map((p) => (p === 'プロジェクト/企画.md' ? 'x/y.md' : p)) })
  assert.equal(result.text, '```\n[a](プロジェクト/企画.md)\n```\n`[[企画]]` [b](x/y.md)')
  assert.equal(result.count, 1)
})

test('フォルダーごと動かすと、中の画像へのリンクも直す', () => {
  const plan = planRelink([{ path: 'Home.md', text: '![図](プロジェクト/図/a.png) <x> [企画](<プロジェクト/企画.md>)' }], { from: 'プロジェクト', to: '済み/プロジェクト' }, known)
  assert.equal(plan[0].text, '![図](済み/プロジェクト/図/a.png) <x> [企画](<済み/プロジェクト/企画.md>)')
  assert.equal(plan[0].count, 2)
})

test('参照の書き方の定義の行も書き換える', () => {
  const plan = planRelink([{ path: 'Home.md', text: '[企画][p]\n\n[p]: プロジェクト/企画.md "題"\n' }], { from: 'プロジェクト/企画.md', to: 'x/企画.md' }, known)
  assert.equal(plan[0].text, '[企画][p]\n\n[p]: x/企画.md "題"\n')
})

test('同じ名前のノートが近くに来て、名前だけのリンクの行き先が変わるときは、場所付きにする', () => {
  const list = ['Home.md', 'a/同名.md', 'b/同名.md', 'c/ノート.md']
  // c/ノート.md の [[同名]] は a/同名.md を指していた。b/同名.md が c/ に来ると、同じフォルダーのほうを指してしまう。
  const plan = planRelink([{ path: 'c/ノート.md', text: '[[同名]]' }], { from: 'b/同名.md', to: 'c/同名.md' }, list)
  assert.equal(plan[0].text, '[[a/同名]]')
})

test('分解した形の濁点の場所でも、同じ場所として書き換える', () => {
  const nfd = 'プロジェクト'.normalize('NFD')
  const plan = planRelink([{ path: 'Home.md', text: '[企画](プロジェクト/企画.md)' }], { from: `${nfd}/企画.md`, to: 'x/企画.md' }, known)
  assert.equal(plan[0].text, '[企画](x/企画.md)')
})

test('脚注の説明や、ファイルに見えない定義の行は書き換えない', () => {
  const text = '本文[^1]\n\n[^1]: これは説明です\n[メモ]: なにか\n'
  const plan = planRelink([{ path: 'a/n.md', text }], { from: 'a/n.md', to: 'b/c/n.md' }, ['a/n.md'])
  assert.equal(plan.length, 0)
})

// ---- W：タスクのノートの goal・parent の素のパスと、行の相対パスのリンク ----

const taskNote = (props, body = '') => '---\ntitle: "t"\ntype: task\nstatus: 未着手\nstart:\ndue:\n' + Object.entries(props).map(([k, v]) => k + ': ' + v).join('\n') + '\n---\n' + body
const W48 = '90_Periodic/2026/Weekly/2026-W48.md'
const DAY = '90_Periodic/2026/Daily/2026-11-29.md'
const wKnown = [W48, DAY, 'Tasks/2026-11-28-親.md', 'Tasks/2026-11-29-子.md', 'Tasks/2026-11-29-買い物.md', '親.md', 'Tasks/親.md', 'Notes/m.md']

test('W：タスクの名前を変えたら、サブタスクの parent: "…" と本文の相対のリンクが直る', () => {
  const sub = taskNote({ goal: '"' + W48 + '"', parent: '"Tasks/2026-11-28-親.md"' })
  const parent = taskNote({ goal: '"' + W48 + '"' }, '- 子 [→タスク](2026-11-29-子.md)\n')
  const day = '- 親 [→タスク](../../../Tasks/2026-11-28-親.md)\n'
  const move = { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/2026-11-28-親 改.md' }
  const plan = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: sub }, { path: 'Tasks/2026-11-28-親.md', text: parent }, { path: DAY, text: day }], move, wKnown)
  const by = Object.fromEntries(plan.map((change) => [change.from, change]))
  assert.match(by['Tasks/2026-11-29-子.md'].text, /^parent: "Tasks\/2026-11-28-親 改\.md"$/m)
  assert.match(by['Tasks/2026-11-29-子.md'].text, /^goal: "90_Periodic\/2026\/Weekly\/2026-W48\.md"$/m)
  assert.equal(by['Tasks/2026-11-29-子.md'].count, 1)
  assert.equal(by[DAY].text, '- 親 [→タスク](../../../Tasks/2026-11-28-親%20改.md)\n')
  // 名前を変えた親のノートの中のサブタスクの行は、同じフォルダーの中なので変わらない
  assert.equal(by['Tasks/2026-11-28-親.md'], undefined)
})

test('W：週のノートを動かしたら goal: "…" が直る。type: task でないノートの goal は触らない', () => {
  const sub = taskNote({ goal: '"' + W48 + '"' })
  const memo = '---\ntype: memo\ngoal: "' + W48 + '"\n---\n'
  const plan = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: sub }, { path: 'Notes/m.md', text: memo }], { from: '90_Periodic', to: 'Old/90_Periodic' }, wKnown)
  assert.equal(plan.length, 1)
  assert.match(plan[0].text, /^goal: "Old\/90_Periodic\/2026\/Weekly\/2026-W48\.md"$/m)
})

test('W：元のノートを深さの違うフォルダーへ動かしたら、その中の相対のリンクが新しい場所から直る。同じフォルダーの中の名前の変更では変わらない', () => {
  const day = '- 買い物 [→タスク](../../../Tasks/2026-11-29-買い物.md)\n'
  const deeper = planRelink([{ path: DAY, text: day }], { from: DAY, to: '10_Projects/2026-11-29.md' }, wKnown)
  assert.equal(deeper[0].text, '- 買い物 [→タスク](../Tasks/2026-11-29-買い物.md)\n')
  assert.deepEqual(planRelink([{ path: DAY, text: day }], { from: DAY, to: '90_Periodic/2026/Daily/2026-11-29 改.md' }, wKnown), [])
  // フォルダーごと動かしたとき（1段深くなる・深さは同じ）
  const folder = planRelink([{ path: DAY, text: day }], { from: '90_Periodic', to: 'Old/90_Periodic' }, wKnown)
  assert.equal(folder[0].text, '- 買い物 [→タスク](../../../../Tasks/2026-11-29-買い物.md)\n')
  assert.deepEqual(planRelink([{ path: DAY, text: day }], { from: '90_Periodic', to: 'P' }, wKnown), [])
  const tasks = planRelink([{ path: DAY, text: day }], { from: 'Tasks', to: 'Archive/Tasks' }, wKnown)
  assert.equal(tasks[0].text, '- 買い物 [→タスク](../../../Archive/Tasks/2026-11-29-買い物.md)\n')
})

test('W：プロパティを書き直さないとき（新しい名前に # がある、手で書いた値、古い [[ ]] は今までどおり直る）', () => {
  const sub = taskNote({ parent: '"Tasks/2026-11-28-親.md"' })
  const hash = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: sub }], { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/C#.md' }, wKnown)
  assert.deepEqual(hash, [])
  // 手で書いた parent: 親.md は、根と Tasks/ の両方に 親.md があると Tasks/ の親に解けるので、根の 親.md の名前を変えても書き換えない
  const hand = taskNote({ parent: '親.md' })
  assert.deepEqual(planRelink([{ path: 'Tasks/2026-11-29-子.md', text: hand }], { from: '親.md', to: '親x.md' }, wKnown), [])
  // 名前だけの値（.md なし）と相対の値も書き換えない
  for (const value of ['"2026-11-28-親"', '"../Tasks/2026-11-28-親.md"', '"2026-11-28-親.md"']) {
    assert.deepEqual(planRelink([{ path: 'Tasks/2026-11-29-子.md', text: taskNote({ parent: value }) }], { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/x.md' }, wKnown), [], value)
  }
  // 古い goal: "[[…]]" は今までどおり直る
  const old = taskNote({ goal: '"[[90_Periodic/2026/Weekly/2026-W48]]"' })
  const fixed = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: old }], { from: W48, to: '90_Periodic/2026/Weekly/x.md' }, wKnown)
  assert.match(fixed[0].text, /^goal: "\[\[90_Periodic\/2026\/Weekly\/x\]\]"$/m)
  // プロパティのないノートや、本文の中の goal: の行には手を出さない（relinkText）
  assert.equal(relinkText('goal: "Tasks/2026-11-28-親.md"\n', { note: 'Notes/m.md', after: 'Notes/m.md', move: { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/x.md' }, knownBefore: wKnown, knownAfter: wKnown }).count, 0)
})

test('W：ほかの項目に入れ子や複数行の値があっても、1行で書いた goal・parent は直る。入れ子の行は1文字も変えない', () => {
  const nested = '---\ntitle: "t"\ntype: task\nstatus: 未着手\ngoal: "' + W48 + '"\nparent: "Tasks/2026-11-28-親.md"\nmemo: |\n  1行目\n  2行目\ntags:\n  - a\nextra:\n  sub: 1\n---\n本文\n'
  const plan = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: nested }], { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/2026-11-28-親 改.md' }, wKnown)
  assert.equal(plan.length, 1)
  assert.equal(plan[0].count, 1)
  assert.equal(plan[0].text, nested.replace('parent: "Tasks/2026-11-28-親.md"', 'parent: "Tasks/2026-11-28-親 改.md"'))
})

test('W：goal・parent の値が次の行へ続いているときと、同じ名前の項目が2つあるときは、書き直さない', () => {
  const move = { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/x.md' }
  const continued = '---\ntype: task\nparent: "Tasks/2026-11-28-親.md"\n  つづき\n---\n'
  assert.deepEqual(planRelink([{ path: 'Tasks/2026-11-29-子.md', text: continued }], move, wKnown), [])
  const twice = '---\ntype: task\nparent: "Tasks/2026-11-28-親.md"\nparent: "Tasks/2026-11-29-買い物.md"\n---\n'
  assert.deepEqual(planRelink([{ path: 'Tasks/2026-11-29-子.md', text: twice }], move, wKnown), [])
})

test('W：BOM のあるノートと、行末に \\r がある（改行が混ざった）ノートでも、goal・parent を見分けて直し、BOM と \\r は付け直す', () => {
  const BOM = String.fromCharCode(0xfeff)
  const move = { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/2026-11-28-親 改.md' }
  const bom = BOM + taskNote({ parent: '"Tasks/2026-11-28-親.md"' }, '本文\n')
  const a = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: bom }], move, wKnown)
  assert.equal(a.length, 1)
  assert.equal(a[0].text, bom.replace('親.md"', '親 改.md"'))
  assert.ok(a[0].text.startsWith(BOM + '---\n'))
  const mixed = '---\r\ntitle: "t"\r\ntype: task\r\nparent: "Tasks/2026-11-28-親.md"\r\n---\n本文\n'
  const b = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: mixed }], move, wKnown)
  assert.equal(b.length, 1)
  assert.equal(b[0].text, '---\r\ntitle: "t"\r\ntype: task\r\nparent: "Tasks/2026-11-28-親 改.md"\r\n---\n本文\n')
})

test('W：大文字小文字だけ違う goal・parent も直す。そろえると同じになるノートが2つあるときは触らない', () => {
  const move = { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/2026-11-28-親 改.md' }
  const lower = taskNote({ parent: '"tasks/2026-11-28-親.md"' })
  const plan = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: lower }], move, wKnown)
  assert.equal(plan.length, 1)
  assert.match(plan[0].text, /^parent: "Tasks\/2026-11-28-親 改\.md"$/m)
  // 大文字小文字を区別するディスクで、Tasks/p.md と Tasks/P.md が両方あるとき
  const both = [...wKnown, 'Tasks/p.md', 'Tasks/P.md']
  const upper = taskNote({ parent: '"Tasks/P.md"' })
  assert.deepEqual(planRelink([{ path: 'Tasks/2026-11-29-子.md', text: upper }], { from: 'Tasks/p.md', to: 'Tasks/p2.md' }, both), [])
  const fixed = planRelink([{ path: 'Tasks/2026-11-29-子.md', text: upper }], { from: 'Tasks/P.md', to: 'Tasks/P2.md' }, both)
  assert.match(fixed[0].text, /^parent: "Tasks\/P2\.md"$/m)
  const folded = taskNote({ parent: '"tasks/p.md"' })
  assert.deepEqual(planRelink([{ path: 'Tasks/2026-11-29-子.md', text: folded }], { from: 'Tasks/p.md', to: 'Tasks/p2.md' }, both), [])
})

test('W：親のノートを Vault の一番上へ動かして、子と同じフォルダーに同じ名前の別のノートがあるときは、goal・parent も [[ ]] も書き直さない（別のノートを指さないように）', () => {
  const known = ['Tasks/c.md', 'Tasks/p.md', 'Archive/p.md']
  const move = { from: 'Archive/p.md', to: 'p.md' }
  // 素のパスの parent と、古い [[ ]] の parent は、書き直すと "p.md"・[[p]] になり、Tasks/p.md を指してしまう
  assert.deepEqual(planRelink([{ path: 'Tasks/c.md', text: taskNote({ parent: '"Archive/p.md"' }) }], move, known), [])
  assert.deepEqual(planRelink([{ path: 'Tasks/c.md', text: taskNote({ parent: '"[[Archive/p]]"' }) }], move, known), [])
  // 本文の場所付きの [[ ]] も同じ道を通るので、書き直さない
  assert.deepEqual(planRelink([{ path: 'Tasks/c.md', text: '- [[Archive/p]]\n' }], move, known), [])
  // Tasks の下のフォルダーでも同じ
  const sub = ['Tasks/sub/c.md', 'Tasks/sub/p.md', 'Archive/p.md']
  assert.deepEqual(planRelink([{ path: 'Tasks/sub/c.md', text: taskNote({ parent: '"Archive/p.md"' }) }], move, sub), [])
  // goal は根のノートを先に探すので、"p.md" に書き直しても動かした先を指す。今までどおり直る
  const goal = planRelink([{ path: 'Tasks/c.md', text: taskNote({ goal: '"Archive/p.md"' }) }], move, known)
  assert.equal(goal.length, 1)
  assert.match(goal[0].text, /^goal: "p\.md"$/m)
  // 同じ名前の別のノートがなければ、parent も [[ ]] も今までどおり直る
  const alone = ['Tasks/c.md', 'Archive/p.md']
  const bare = planRelink([{ path: 'Tasks/c.md', text: taskNote({ parent: '"Archive/p.md"' }) }], move, alone)
  assert.match(bare[0].text, /^parent: "p\.md"$/m)
  const wiki = planRelink([{ path: 'Tasks/c.md', text: taskNote({ parent: '"[[Archive/p]]"' }) + '- [[Archive/p]]\n' }], move, alone)
  assert.match(wiki[0].text, /^parent: "\[\[p\]\]"$/m)
  assert.match(wiki[0].text, /^- \[\[p\]\]$/m)
  // 一番上にある親のノートの名前を変えたときも同じ
  const rename = taskNote({ parent: '"old.md"' }, '- [[old]]\n')
  assert.deepEqual(planRelink([{ path: 'Tasks/c.md', text: rename }], { from: 'old.md', to: 'p.md' }, ['Tasks/c.md', 'old.md', 'Tasks/p.md']), [])
})


// ---- 書き換えずに残すリンクの知らせ（W のあと。2026-11-29 本人「知らせが出るようにして。」） ----

const keptOf = (detail) => ({ changes: detail.changes.map((c) => [c.path, c.count]), kept: detail.kept.map((c) => [c.path, c.count]), keptProps: detail.keptProps.map((c) => [c.path, c.count]) })

test('知らせ：書き換えると別のノートを指すので残した [[ ]] のリンクを、kept に数える。書き換えたリンクと、関係のないリンクは数えない', () => {
  // 一番上の x.md の名前を y.md に変える。B/link.md の [[x]] を [[y]] にすると、同じフォルダーの B/y.md を指すので残す
  const known = ['x.md', 'B/link.md', 'B/y.md', 'B/z.md']
  const detail = planRelinkDetail([{ path: 'B/link.md', text: '[[x]] と [[B/z]]\n' }], { from: 'x.md', to: 'y.md' }, known)
  assert.deepEqual(keptOf(detail), { changes: [], kept: [['B/link.md', 1]], keptProps: [] })
  // 書き換えたリンクは kept に入らない。書き換えた文字は今までと同じ
  const plain = planRelinkDetail([{ path: 'Home.md', text: '[[x]]\n' }], { from: 'x.md', to: 'y.md' }, ['x.md', 'Home.md'])
  assert.deepEqual(keptOf(plain), { changes: [['Home.md', 1]], kept: [], keptProps: [] })
  assert.equal(plain.changes[0].text, '[[y]]\n')
  assert.deepEqual(plain.changes, planRelink([{ path: 'Home.md', text: '[[x]]\n' }], { from: 'x.md', to: 'y.md' }, ['x.md', 'Home.md']))
})

test('知らせ：書き直さずに残すと同じノートを指さなくなる goal・parent を、keptProps に数える', () => {
  const move = { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/x.md' }
  const at = (text, m = move, known = wKnown) => keptOf(planRelinkDetail([{ path: 'Tasks/2026-11-29-子.md', text }], m, known))
  // 値が次の行へ続く・同じ名前の項目が2つある
  assert.deepEqual(at('---\ntype: task\nparent: "Tasks/2026-11-28-親.md"\n  つづき\n---\n'), { changes: [], kept: [], keptProps: [['Tasks/2026-11-29-子.md', 1]] })
  assert.deepEqual(at('---\ntype: task\nparent: "Tasks/2026-11-28-親.md"\nparent: "Tasks/2026-11-29-買い物.md"\n---\n'), { changes: [], kept: [], keptProps: [['Tasks/2026-11-29-子.md', 1]] })
  // 新しい名前に # がある
  assert.deepEqual(at(taskNote({ parent: '"Tasks/2026-11-28-親.md"' }), { from: 'Tasks/2026-11-28-親.md', to: 'Tasks/C#.md' }), { changes: [], kept: [], keptProps: [['Tasks/2026-11-29-子.md', 1]] })
  // 手で書いた相対の値（タスクのノートのほうを動かす）
  const rel = keptOf(planRelinkDetail([{ path: 'Tasks/t.md', text: taskNote({ goal: '../W/w.md' }) }], { from: 'Tasks/t.md', to: 'A/B/t.md' }, ['W/w.md', 'Tasks/t.md']))
  assert.deepEqual(rel, { changes: [], kept: [], keptProps: [['A/B/t.md', 1]] })
  // ふつうに書き直したときは数えない
  assert.deepEqual(at(taskNote({ parent: '"Tasks/2026-11-28-親.md"' })), { changes: [['Tasks/2026-11-29-子.md', 1]], kept: [], keptProps: [] })
})

test('知らせ：書き直さなくても同じノートを指す値・リストの値・関係のない値・[[ ]] の値は、keptProps に数えない', () => {
  const at = (text, move, known) => keptOf(planRelinkDetail([{ path: 'Tasks/t.md', text }], move, known))
  // 名前だけの parent: x.md は、フォルダーを変えても名前で同じノートに届く
  assert.deepEqual(at(taskNote({ parent: 'x.md' }), { from: 'Tasks/x.md', to: 'Z/x.md' }, ['Tasks/x.md', 'Tasks/t.md']).keptProps, [])
  // 手で書いた parent: 親.md は Tasks/ の親に解けるので、根の 親.md の名前を変えても指す先は変わらない
  assert.deepEqual(at(taskNote({ parent: '親.md' }), { from: '親.md', to: '親x.md' }, [...wKnown, 'Tasks/t.md']).keptProps, [])
  assert.deepEqual(at(taskNote({ parent: '\n  - W/w.md' }), { from: 'W/w.md', to: 'W/w2.md' }, ['W/w.md', 'Tasks/t.md']).keptProps, [])
  assert.deepEqual(at(taskNote({ goal: '"W/w.md"' }), { from: 'Notes/m.md', to: 'Notes/n.md' }, ['W/w.md', 'Tasks/t.md', 'Notes/m.md']).keptProps, [])
  assert.deepEqual(at(taskNote({ goal: '"[[W/w]]"' }), { from: 'W/w.md', to: 'W/w2.md' }, ['W/w.md', 'Tasks/t.md']), { changes: [['Tasks/t.md', 1]], kept: [], keptProps: [] })
})

test('知らせ：keptLinesText は、何が残るかと、どのノートか（3件まで）と、次にすることを書く', () => {
  assert.deepEqual(keptLinesText([], []), [])
  assert.deepEqual(keptLinesText([{ path: 'B/link.md', count: 2 }]), ['1件のノートにある、2か所の [[ ]] のリンクは、書き換えられないので、そのまま残します（B/link.md）。残したリンクは別のノートを指すか切れるので、手で直してください。'])
  const four = ['a.md', 'b.md', 'c.md', 'd.md'].map((path) => ({ path, count: 1 }))
  assert.deepEqual(keptLinesText([], four), ['4件のタスクのノートの goal・parent は書き直せないので、今の値のまま残します（a.md、b.md、c.md など）。残した値は、そのタスクのノートのプロパティ欄で直してください。'])
  assert.equal(keptLinesText(four, four).length, 2)
  // 編集できないノートは、手で直す・プロパティ欄で直すと書かずに、ほかのアプリで直すと書く
  assert.deepEqual(keptLinesText([], [], [{ path: 'B/bom.md', count: 1 }]), ['1件のノートの [[ ]] のリンクや goal・parent は、そのまま残すと別のノートを指すか切れます（B/bom.md）。このエディターでは書き換えられないノートなので、ほかのアプリで直してください。'])
  assert.equal(keptLinesText(four, four, four).length, 3)
})

test('知らせ：一番上のノートを名前だけで指す [[n]] が、動いたせいで別の n を指すようになるときも、kept に数える（書き換える先が今と同じで書き換えられない）', () => {
  // B/m.md の名前を B/n.md に変えると、B/link.md の [[n]] は一番上の n.md ではなく B/n.md を指すようになる
  const renamed = planRelinkDetail([{ path: 'B/link.md', text: '[[n]]\n' }], { from: 'B/m.md', to: 'B/n.md' }, ['n.md', 'B/link.md', 'B/m.md'])
  assert.deepEqual(keptOf(renamed), { changes: [], kept: [['B/link.md', 1]], keptProps: [] })
  // [[n]] のあるノートを、X/n.md がある X/ へ動かす
  const moved = planRelinkDetail([{ path: 'B/link.md', text: '[[n]]\n' }], { from: 'B/link.md', to: 'X/link.md' }, ['n.md', 'B/link.md', 'X/n.md'])
  assert.deepEqual(keptOf(moved), { changes: [], kept: [['X/link.md', 1]], keptProps: [] })
  // 古い形の parent: "[[親]]" を持つ子のタスクを、親.md があるフォルダーへ動かす。[[ ]] の値は keptProps ではなく kept に入る
  const child = planRelinkDetail([{ path: 'Tasks/c.md', text: taskNote({ parent: '"[[親]]"' }) }], { from: 'Tasks/c.md', to: 'P/c.md' }, ['親.md', 'Tasks/c.md', 'P/親.md'])
  assert.deepEqual(keptOf(child), { changes: [], kept: [['P/c.md', 1]], keptProps: [] })
  // 書いた文字はどれも変えない
  assert.deepEqual([...renamed.changes, ...moved.changes, ...child.changes], [])
  // 同じ名前のノートができないときは数えない
  assert.deepEqual(keptOf(planRelinkDetail([{ path: 'B/link.md', text: '[[n]]\n' }], { from: 'B/m.md', to: 'B/q.md' }, ['n.md', 'B/link.md', 'B/m.md'])), { changes: [], kept: [], keptProps: [] })
  assert.deepEqual(keptOf(planRelinkDetail([{ path: 'B/link.md', text: '[[n]]\n' }], { from: 'B/link.md', to: 'Y/link.md' }, ['n.md', 'B/link.md', 'X/n.md'])), { changes: [], kept: [], keptProps: [] })
})
