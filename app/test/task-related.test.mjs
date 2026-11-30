import assert from 'node:assert/strict'
import { test } from 'node:test'

import { compareRelatedNotes, nextRelatedLinks, relatedOf, relatedView, sameRelated } from '../src/task-related.mjs'

const T = (path, extra = {}) => ({ path, title: '', status: '未着手', due: '', parentPath: null, ...extra })
const paths = (items) => items.map((item) => item.path)

test('N2b：親・サブタスク・このタスクがあるノート', () => {
  const tasks = [
    T('Tasks/親.md', { title: '親のタスク' }),
    T('Tasks/x.md', { title: 'x', parent: 'Tasks/親.md', parentPath: 'Tasks/親.md' }),
    T('Tasks/子2.md', { title: '子2', due: '2026-12-05', parent: 'Tasks/x.md', parentPath: 'Tasks/x.md' }),
    T('Tasks/子1.md', { title: '子1', due: '2026-12-01', status: '完了', parent: 'Tasks/x.md', parentPath: 'Tasks/x.md' }),
    T('Tasks/孫.md', { title: '孫', parent: 'Tasks/子1.md', parentPath: 'Tasks/子1.md' }),
  ]
  const out = relatedOf('Tasks/x.md', { tasks, linkedFrom: ['90_Periodic/2026/Daily/2026-11-28.md', '90_Periodic/2026/Daily/2026-11-29.md'] })
  assert.deepEqual(out.parent, { path: 'Tasks/親.md', label: '親のタスク', done: false })
  // サイドバーと同じ並び（期日の早い順）。孫は出さない。完了は done。
  assert.deepEqual(out.children, [
    { path: 'Tasks/子1.md', label: '子1', done: true },
    { path: 'Tasks/子2.md', label: '子2', done: false },
  ])
  // 名前の逆順（新しい日が上）
  assert.deepEqual(paths(out.notes), ['90_Periodic/2026/Daily/2026-11-29.md', '90_Periodic/2026/Daily/2026-11-28.md'])
  assert.equal(out.notes[0].label, '2026-11-29')
  assert.equal(out.listed, true)
})

test('N2b：親なし、親のノートがない（parentPath が null で parentLink も見つからない）', () => {
  const none = relatedOf('Tasks/x.md', { tasks: [T('Tasks/x.md')], linkedFrom: [] })
  assert.equal(none.parent, null)
  const gone = relatedOf('Tasks/x.md', {
    tasks: [T('Tasks/x.md', { parent: 'Tasks/消した.md' })],
    linkedFrom: [],
    parentLink: { path: 'Tasks/消した.md', exists: false, label: 'Tasks/消した.md' },
  })
  assert.deepEqual(gone.parent, { missing: true, label: 'Tasks/消した.md' })
})

test('N2b：parentPath が null で parentLink のノートがあるとき（Tasks/ の外の親）。親がリンク元にもなるなら1回だけ', () => {
  const tasks = [T('Tasks/x.md', { parent: 'Projects/外の親.md' })]
  const parentLink = { path: 'Projects/外の親.md', exists: true, label: '外の親' }
  const out = relatedOf('Tasks/x.md', { tasks, linkedFrom: ['Projects/外の親.md', 'Notes/b.md'], parentLink })
  assert.deepEqual(out.parent, { path: 'Projects/外の親.md', label: '外の親', done: false })
  assert.deepEqual(paths(out.notes), ['Notes/b.md'])
  // 名前の重なるタスクを名前だけで書いたとき：プロパティ欄のリンクと同じ行き先の、一覧のタスクの題名で出す
  const dup = [T('Tasks/A.md', { title: '大きいA' }), T('Tasks/a.md', { title: '小さいa' }), T('Tasks/x.md', { parent: 'a' })]
  const hit = relatedOf('Tasks/x.md', { tasks: dup, linkedFrom: ['Tasks/a.md'], parentLink: { path: 'Tasks/a.md', exists: true, label: 'a' } })
  assert.deepEqual(hit.parent, { path: 'Tasks/a.md', label: '小さいa', done: false })
  assert.deepEqual(hit.notes, [])
  // parentPath が決まっているときは、parentLink は使わない
  const both = relatedOf('Tasks/x.md', {
    tasks: [T('Tasks/親.md'), T('Tasks/x.md', { parent: 'Tasks/親.md', parentPath: 'Tasks/親.md' })],
    linkedFrom: [],
    parentLink: { path: 'Projects/別.md', exists: true, label: '別' },
  })
  assert.equal(both.parent.path, 'Tasks/親.md')
})

test('N2b：一覧にないタスクのノート（Tasks/ の外）はサブタスクを出さず、親とリンク元は出す', () => {
  const tasks = [T('Tasks/他.md', { parent: 'Projects/p.md', parentPath: null })]
  const out = relatedOf('Projects/p.md', { tasks, linkedFrom: ['Notes/a.md'], parentLink: { path: 'Projects/親.md', exists: true, label: '親' } })
  assert.equal(out.listed, false)
  assert.deepEqual(out.children, [])
  assert.deepEqual(out.parent, { path: 'Projects/親.md', label: '親', done: false })
  assert.deepEqual(paths(out.notes), ['Notes/a.md'])
})

test('N2b：一覧が読めていないときは親とサブタスクは null。リンク元は出し、プロパティ欄の親は先に除く', () => {
  const out = relatedOf('Tasks/x.md', { tasks: null, linkedFrom: ['Tasks/親.md', 'Notes/a.md'], parentLink: { path: 'Tasks/親.md', exists: true, label: '親' } })
  assert.equal(out.parent, null)
  assert.equal(out.children, null)
  assert.equal(out.listed, null)
  assert.deepEqual(paths(out.notes), ['Notes/a.md'])
  // リンクも読めていなければ null
  assert.equal(relatedOf('Tasks/x.md', { tasks: [T('Tasks/x.md')] }).notes, null)
})

test('N2b：大文字小文字だけ違う2つのタスクは、パスそのもので見分ける', () => {
  const tasks = [
    T('Tasks/A.md', { title: 'A' }),
    T('Tasks/a.md', { title: 'a' }),
    T('Tasks/子A.md', { parentPath: 'Tasks/A.md' }),
    T('Tasks/子a.md', { parentPath: 'Tasks/a.md' }),
  ]
  assert.deepEqual(paths(relatedOf('Tasks/A.md', { tasks }).children), ['Tasks/子A.md'])
  assert.deepEqual(paths(relatedOf('Tasks/a.md', { tasks }).children), ['Tasks/子a.md'])
  // parentPath の書き方が少し違う（大文字小文字・NFD）ときは、キーで照らす
  const loose = [T('Tasks/親.md'), T('Tasks/子.md', { parentPath: 'tasks/親.md' })]
  assert.deepEqual(paths(relatedOf('Tasks/親.md', { tasks: loose }).children), ['Tasks/子.md'])
})

test('N2b：サブタスクがリンク元にもなるときは1回だけ。自分へのリンクは出さない。NFD のパスもそろえて照らす', () => {
  const nfd = 'Tasks/ガ.md'.normalize('NFD')
  const tasks = [T('Tasks/x.md'), T('Tasks/ガ.md', { title: 'ガ', parentPath: 'Tasks/x.md' })]
  const out = relatedOf('Tasks/x.md', { tasks, linkedFrom: [nfd, 'Tasks/x.md', 'TASKS/X.md', 'Notes/n.md', 'Notes/n.md'] })
  assert.deepEqual(paths(out.children), ['Tasks/ガ.md'])
  assert.deepEqual(paths(out.notes), ['Notes/n.md'])
  // 親がリンク元にもなるとき（「タスクにする」で作ったサブタスク）も1回だけ
  const child = relatedOf('Tasks/ガ.md', { tasks, linkedFrom: ['Tasks/x.md', 'Notes/n.md'] })
  assert.equal(child.parent.path, 'Tasks/x.md')
  assert.deepEqual(paths(child.notes), ['Notes/n.md'])
  // リンク元のタスクのノートは、題名で出す
  const sib = relatedOf('Tasks/x.md', { tasks: [...tasks, T('Tasks/兄弟.md', { title: '兄弟の題名' })], linkedFrom: ['Tasks/兄弟.md'] })
  assert.deepEqual(sib.notes, [{ path: 'Tasks/兄弟.md', label: '兄弟の題名' }])
})

test('N2b：空のとき、件数を切らないこと、並びの決め方', () => {
  const empty = relatedOf('Tasks/x.md', { tasks: [T('Tasks/x.md')], linkedFrom: [] })
  assert.deepEqual(empty, { parent: null, children: [], notes: [], listed: true })
  const many = Array.from({ length: 40 }, (_, i) => `90_Periodic/2026/Daily/2026-11-${String(i % 30 + 1).padStart(2, '0')}${i >= 30 ? '-b' : ''}.md`)
  assert.equal(relatedOf('Tasks/x.md', { tasks: [], linkedFrom: many }).notes.length, 40)
  // 名前が同じならパスの逆順
  const same = [{ path: 'A/n.md' }, { path: 'B/n.md' }].sort(compareRelatedNotes)
  assert.deepEqual(paths(same), ['B/n.md', 'A/n.md'])
  // 年をまたいでも、名前の日付で新しい順
  const years = [{ path: '90_Periodic/2025/Daily/2025-12-31.md' }, { path: '90_Periodic/2026/Daily/2026-01-01.md' }].sort(compareRelatedNotes)
  assert.equal(years[0].path, '90_Periodic/2026/Daily/2026-01-01.md')
})

test('N2b：欄の中身（relatedView）：読み込み中・読めなかった・truncated・空', () => {
  const tasks = [T('Tasks/x.md')]
  const loading = relatedView('Tasks/x.md', {})
  assert.equal(loading.tasks, 'loading')
  assert.equal(loading.links, 'loading')
  assert.equal(loading.empty, false)
  const failed = relatedView('Tasks/x.md', { taskFailed: true, linksFailed: true })
  assert.deepEqual([failed.tasks, failed.links], ['failed', 'failed'])
  // 一覧だけ先に届いた（リンクはまだ）：空とは言わない
  const half = relatedView('Tasks/x.md', { taskList: { tasks } })
  assert.deepEqual([half.tasks, half.links, half.empty], ['ok', 'loading', false])
  // リンクだけ先に届いた
  const other = relatedView('Tasks/x.md', { links: { notes: ['Notes/a.md'], truncated: false } })
  assert.deepEqual([other.tasks, other.links, other.notes.length], ['loading', 'ok', 1])
  const empty = relatedView('Tasks/x.md', { taskList: { tasks, truncated: false }, links: { notes: [], truncated: false } })
  assert.equal(empty.empty, true)
  // 途中までのとき
  const cut = relatedView('Tasks/x.md', { taskList: { tasks, truncated: true }, links: { notes: [], truncated: true } })
  assert.deepEqual([cut.tasksTruncated, cut.linksTruncated], [true, true])
  // 同じ中身なら sameRelated は true、変われば false
  assert.equal(sameRelated(empty, relatedView('Tasks/x.md', { taskList: { tasks, truncated: false }, links: { notes: [], truncated: false } })), true)
  assert.equal(sameRelated(empty, other), false)
  assert.equal(sameRelated(null, null), true)
  assert.equal(sameRelated(null, empty), false)
})

// ---- リンクの返事を持っているものに重ねる（nextRelatedLinks） ----

const empty = { links: null, linksSeq: 0, failed: null }
const ok = (path, notes, seq, latest) => ({ data: { path, notes, truncated: false }, latest, seq })
const ng = (seq, latest) => ({ data: null, latest, seq })

test('リンク：先の問い合わせが成功し、あとの問い合わせが失敗したら、先の答えを中身に使う（順に届いても、逆に届いても）', () => {
  const t = 'Tasks/a.md'
  // あとのもの（最後）の失敗が先に届き、先の成功があとから届く。
  let s = nextRelatedLinks(empty, ng(2, true), t)
  assert.equal(s.failed, t)
  s = nextRelatedLinks(s, ok(t, ['Daily/1.md'], 1, false), t)
  assert.deepEqual(s, { links: { path: t, notes: ['Daily/1.md'], truncated: false }, linksSeq: 1, failed: null })
  // 先の成功が先に届き、最後の失敗があとから届く。前の中身があるので「読めませんでした」にしない。
  let u = nextRelatedLinks(empty, ok(t, ['Daily/1.md'], 1, false), t)
  u = nextRelatedLinks(u, ng(2, true), t)
  assert.equal(u.failed, null)
  assert.deepEqual(u.links.notes, ['Daily/1.md'])
  const view = relatedView(t, { taskList: { tasks: [{ path: t, title: 'A', status: '未着手' }] }, links: u.links, linksFailed: false })
  assert.equal(view.links, 'ok')
})

test('リンク：古い成功があとから届いても、あとに頼んだ成功を上書きしない', () => {
  const t = 'Tasks/a.md'
  let s = nextRelatedLinks(empty, ok(t, ['Daily/new.md'], 2, true), t)
  const kept = nextRelatedLinks(s, ok(t, ['Daily/old.md'], 1, false), t)
  assert.equal(kept, s)
  assert.deepEqual(kept.links.notes, ['Daily/new.md'])
})

test('リンク：ほかのノートについての返事は使わない。最後でない失敗は見ない', () => {
  const t = 'Tasks/a.md'
  assert.equal(nextRelatedLinks(empty, ok('Tasks/b.md', ['x.md'], 1, true), t), empty)
  assert.equal(nextRelatedLinks(empty, ng(1, false), t), empty)
  assert.equal(nextRelatedLinks(empty, ok(t, [], 1, true), null), empty)
  // 前の中身がほかのノートのものなら、最後の失敗で「読めませんでした」にする。
  const other = nextRelatedLinks(empty, ok('Tasks/b.md', ['x.md'], 1, true), 'Tasks/b.md')
  assert.equal(nextRelatedLinks(other, ng(2, true), t).failed, t)
  // 前の中身がほかのノートのもので番号が新しくても、今のノートの成功は使う。
  const later = nextRelatedLinks(other, ok(t, ['y.md'], 0, false), t)
  assert.deepEqual(later.links, { path: t, notes: ['y.md'], truncated: false })
  // 大文字小文字と濁点の持ち方だけ違うパスは、同じノート。
  assert.deepEqual(nextRelatedLinks(empty, ok('tasks/A.md', ['z.md'], 1, false), 'Tasks/a.md').links.notes, ['z.md'])
})
