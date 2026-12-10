import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  TASK_SECTION_DEFAULT_OPEN,
  TASK_SOON_DAYS,
  addDays,
  isSoonDays,
  soonDaysOf,
  bucketTasks,
  dailyDateOf,
  dueView,
  monthRange,
  plainTitle,
  sectionOpenState,
  statusView,
  taskLabel,
  taskSpan,
  weekRange,
  checkNewTask,
  taskTree,
  sideTaskModel,
} from '../src/task-buckets.mjs'

const t = (path, props = {}) => ({ path: `Tasks/${path}.md`, title: path, status: '未着手', start: '', due: '', ...props })
const names = (list) => list.map((task) => task.title)
const where = (buckets, title) => Object.keys(buckets).filter((key) => buckets[key].some((task) => task.title === title))

test('週は月曜〜日曜、月は1日〜末日', () => {
  assert.deepEqual(weekRange('2026-11-24'), { start: '2026-11-23', end: '2026-11-29' })
  assert.deepEqual(weekRange('2026-11-29'), { start: '2026-11-23', end: '2026-11-29' })
  assert.deepEqual(weekRange('2026-11-30'), { start: '2026-11-30', end: '2026-12-06' })
  assert.deepEqual(monthRange('2026-02-10'), { start: '2026-02-01', end: '2026-02-28' })
  assert.deepEqual(monthRange('2028-02-10'), { start: '2028-02-01', end: '2028-02-29' })
  assert.equal(addDays('2026-12-30', 3), '2027-01-02')
})

test('明日が期日のタスクは、直近・今週・今月の全部に出る', () => {
  const b = bucketTasks([t('明日', { due: '2026-11-25' })], '2026-11-24')
  assert.deepEqual(where(b, '明日'), ['soon', 'week', 'month'])
})

test('直近は基準日から3日先まで。4日先は入らない', () => {
  const b = bucketTasks([t('今日', { due: '2026-11-24' }), t('3日後', { due: '2026-11-27' }), t('4日後', { due: '2026-11-28' })], '2026-11-24')
  assert.deepEqual(names(b.soon), ['今日', '3日後'])
  assert.deepEqual(names(b.week), ['今日', '3日後', '4日後'])
})

test('直近の日数を変えられる', () => {
  const tasks = [t('3日後', { due: '2026-11-27' }), t('6日後', { due: '2026-11-30' })]
  assert.deepEqual(names(bucketTasks(tasks, '2026-11-24', { soonDays: 0 }).soon), [])
  assert.deepEqual(names(bucketTasks(tasks, '2026-11-24', { soonDays: 7 }).soon), ['3日後', '6日後'])
})

test('直近の日数の境目：その日数ちょうどの日は入り、次の日は入らない（月・年をまたいでも）', () => {
  const tasks = [t('5日後', { due: '2026-12-29' }), t('6日後', { due: '2026-12-30' }), t('31日後', { due: '2027-01-24' }), t('32日後', { due: '2027-01-25' })]
  assert.deepEqual(names(bucketTasks(tasks, '2026-12-24', { soonDays: 5 }).soon), ['5日後'])
  assert.deepEqual(names(bucketTasks(tasks, '2026-12-24', { soonDays: 6 }).soon), ['5日後', '6日後'])
  assert.deepEqual(names(bucketTasks(tasks, '2026-12-24', { soonDays: 31 }).soon), ['5日後', '6日後', '31日後'])
})

test('直近の日数が使えない値なら3日として分ける', () => {
  const tasks = [t('3日後', { due: '2026-11-27' }), t('4日後', { due: '2026-11-28' })]
  for (const bad of [undefined, null, -1, 32, 2.5, '5', NaN, true]) {
    assert.deepEqual(names(bucketTasks(tasks, '2026-11-24', { soonDays: bad }).soon), ['3日後'], String(bad))
  }
  assert.deepEqual(names(bucketTasks(tasks, '2026-11-24').soon), ['3日後'])
})

test('soonDaysOf と isSoonDays：0から31までの整数だけを受け付ける', () => {
  for (const ok of [0, 3, 31]) {
    assert.equal(isSoonDays(ok), true)
    assert.equal(soonDaysOf(ok), ok)
  }
  for (const bad of [-1, 32, 1.5, '3', null, undefined, NaN, Infinity]) {
    assert.equal(isSoonDays(bad), false, String(bad))
    assert.equal(soonDaysOf(bad), 3, String(bad))
  }
  assert.equal(TASK_SOON_DAYS, 3)
})

test('期日を過ぎた未完了は直近に出る。完了したものは出ない', () => {
  const b = bucketTasks([t('遅れ', { due: '2026-11-10' }), t('済み', { due: '2026-11-10', status: '完了' })], '2026-11-24')
  assert.deepEqual(where(b, '遅れ'), ['soon', 'month'])
  assert.deepEqual(where(b, '済み'), ['done'])
  assert.equal(dueView(b.soon[0], '2026-11-24').overdue, true)
  assert.equal(dueView(t('x', { due: '2026-11-10', status: '完了' }), '2026-11-24').overdue, false)
})

test('前の月に期日が過ぎた未完了は、直近にだけ出る', () => {
  const b = bucketTasks([t('先月', { due: '2026-10-31' })], '2026-11-24')
  assert.deepEqual(where(b, '先月'), ['soon'])
})

test('開始日〜期日の期間が週・月にかかれば出る', () => {
  const b = bucketTasks([t('長い', { start: '2026-11-01', due: '2026-12-20' })], '2026-11-24')
  // 期日が来月なので、来月以降にも出る（当てはまる区分すべて）。
  assert.deepEqual(where(b, '長い'), ['week', 'month', 'later'])
})

test('週をまたぐ：基準日が日曜なら、翌日の月曜が期日のものは今週に入らない', () => {
  const b = bucketTasks([t('月曜', { due: '2026-11-30' })], '2026-11-29')
  assert.deepEqual(where(b, '月曜'), ['soon', 'month'])
})

test('月をまたぐ：週の残りが翌月でも今週には入り、今月には入らない', () => {
  // 2026-11-30（月）の週は 11-30〜12-06。
  const b = bucketTasks([t('12月', { due: '2026-12-02' })], '2026-11-30')
  assert.deepEqual(where(b, '12月'), ['soon', 'week', 'later'])
})

test('年をまたぐ：12月末の週は翌年1月の期日も今週に入る', () => {
  // 2026-12-28（月）〜2027-01-03（日）は 2026-W53。
  const b = bucketTasks([t('年明け', { due: '2027-01-03' }), t('年明け後', { due: '2027-01-04' })], '2026-12-31')
  assert.deepEqual(where(b, '年明け'), ['soon', 'week', 'later'])
  assert.deepEqual(where(b, '年明け後'), ['later'])
})

test('開始日だけのタスクは期日なしに入る', () => {
  const b = bucketTasks([t('開始日だけ', { start: '2026-11-24' })], '2026-11-24')
  assert.deepEqual(where(b, '開始日だけ'), ['none'])
})

test('期日なし・日付として読めない期日は期日なし。完了の期日なしは完了に入る', () => {
  const b = bucketTasks([t('空'), t('読めない', { due: '来週' }), t('済み', { status: '完了' })], '2026-11-24')
  assert.deepEqual(names(b.none), ['空', '読めない'])
  assert.deepEqual(names(b.done), ['済み'])
})

test('開始日が期日より後なら期日の1日として扱う', () => {
  assert.deepEqual(taskSpan({ start: '2026-12-10', due: '2026-11-25' }), { start: '2026-11-25', end: '2026-11-25' })
  assert.equal(taskSpan({ start: '2026-11-01', due: '' }), null)
})

test('完了は期日に関わらず全部を完了に入れ、ほかの区分には入れない（期日なし・去年・来月以降も）', () => {
  const b = bucketTasks(
    [
      t('今月済み', { due: '2026-11-03', status: '完了' }),
      t('去年済み', { due: '2025-11-03', status: '完了' }),
      t('来年済み', { due: '2027-03-01', status: '完了' }),
      t('期日なし済み', { status: '完了' }),
    ],
    '2026-11-24',
  )
  assert.deepEqual(names(b.done), ['去年済み', '今月済み', '来年済み', '期日なし済み'])
  for (const key of ['soon', 'week', 'month', 'later', 'none']) assert.deepEqual(b[key], [], key)
})

// ---- 来月以降（0.1.5 H） ----

test('来月以降：期日が今月の末日より後の未完了だけ。今月にかかる期間のタスクは今月にも出る', () => {
  const b = bucketTasks(
    [
      t('来月', { due: '2026-12-15' }),
      t('来年', { due: '2027-02-01' }),
      t('月末', { due: '2026-11-30' }),
      t('またぐ', { start: '2026-11-28', due: '2026-12-05' }),
      t('来月から', { start: '2026-12-01', due: '2026-12-10' }),
      t('遅れ', { due: '2026-11-01' }),
      t('期日なし'),
    ],
    '2026-11-24',
  )
  assert.deepEqual(names(b.later), ['またぐ', '来月から', '来月', '来年'])
  assert.deepEqual(where(b, '月末'), ['month'])
  assert.deepEqual(where(b, 'またぐ'), ['week', 'month', 'later'])
  assert.deepEqual(where(b, '来月から'), ['later'])
  // 期日を過ぎたものは来月以降に入らない（直近と今月）。
  assert.deepEqual(where(b, '遅れ'), ['soon', 'month'])
  assert.deepEqual(where(b, '期日なし'), ['none'])
})

test('来月以降：月の末日が基準日なら、翌日（翌月1日）の期日は直近と来月以降', () => {
  // 2027-02-28 は日曜なので、03-01 は次の週。
  const b = bucketTasks([t('翌月1日', { due: '2027-03-01' })], '2027-02-28')
  assert.deepEqual(where(b, '翌月1日'), ['soon', 'later'])
})

test('保留と知らない値は未完了として区分に入る', () => {
  const b = bucketTasks([t('保留', { due: '2026-11-25', status: '保留' }), t('done', { due: '2026-11-25', status: 'done' })], '2026-11-24')
  assert.deepEqual(names(b.soon), ['done', '保留'])
  assert.deepEqual(statusView('保留'), { kind: 'hold', label: '保留' })
  assert.deepEqual(statusView('done'), { kind: 'other', label: 'done' })
  assert.deepEqual(statusView('未着手'), { kind: 'todo', label: '' })
  assert.deepEqual(statusView(''), { kind: 'todo', label: '' })
  assert.deepEqual(statusView('完了'), { kind: 'done', label: '完了' })
})

test('並びは期日の早い順、同じなら題名順', () => {
  const b = bucketTasks([t('b', { due: '2026-11-26' }), t('a', { due: '2026-11-26' }), t('c', { due: '2026-11-25' })], '2026-11-24')
  assert.deepEqual(names(b.soon), ['c', 'a', 'b'])
})

test('基準日が日付でなければ止める', () => {
  assert.throws(() => bucketTasks([], '2026-13-01'))
})

test('題名から太字と [[…]] の記号を外す', () => {
  assert.equal(plainTitle('**6/4** 動画公開。'), '6/4 動画公開。')
  assert.equal(plainTitle('[[2026-W10]] のまとめ'), '2026-W10 のまとめ')
  assert.equal(plainTitle('[[Tasks/a|表示名]] と [[90_Periodic/2026/Monthly/2026-11]]'), '表示名 と 2026-11')
  assert.equal(plainTitle('¥30,000 を __目標__ に 🎯'), '¥30,000 を 目標 に 🎯')
  assert.equal(taskLabel({ title: '', path: 'Tasks/sub/2026-11-24-名前.md' }), '2026-11-24-名前')
})

test('題名の Markdown のリンクは、リンクの文字だけにする（BL-040）', () => {
  assert.equal(plainTitle('[How Smart People Use AI in 2027](https://youtu.be/bkPkPmwCaU0)'), 'How Smart People Use AI in 2027')
  assert.equal(plainTitle('動画 [前編](https://a.example/1) と [後編](https://a.example/2) を見る'), '動画 前編 と 後編 を見る')
  // URL の中のかっこ、"説明" の付いた形、リンクの文字の中の太字
  assert.equal(plainTitle('[記事](https://en.wikipedia.org/wiki/Foo_(bar)) を読む'), '記事 を読む')
  assert.equal(plainTitle('[資料](https://a.example "説明")'), '資料')
  assert.equal(plainTitle('[**太字**の動画](https://a.example)'), '太字の動画')
  // 画像はそのまま。[[…]] は今までどおり
  assert.equal(plainTitle('![図](a.png) の説明'), '![図](a.png) の説明')
  assert.equal(plainTitle('[[Tasks/a|表示名]] と [記事](https://a.example)'), '表示名 と 記事')
  // リンクの文字が空なら、ファイル名を出す
  assert.equal(taskLabel({ title: '[](https://a.example)', path: 'Tasks/2026-12-05-名前.md' }), '2026-12-05-名前')
})

test('期日の見せ方', () => {
  assert.equal(dueView({ due: '2026-11-05' }, '2026-11-01').text, '11/5')
  assert.equal(dueView({ start: '2026-11-01', due: '2026-12-20' }, '2026-11-01').text, '11/1〜12/20')
  assert.equal(dueView({ due: '' }, '2026-11-01').text, '')
})

test('デイリーノートの日付は、置き場の下の 年/Daily/日付.md の形だけ', () => {
  assert.equal(dailyDateOf('90_Periodic/2026/Daily/2026-11-24.md', '90_Periodic'), '2026-11-24')
  assert.equal(dailyDateOf('90_Periodic/2026/Daily/2025-11-24.md', '90_Periodic'), null)
  assert.equal(dailyDateOf('other/2026/Daily/2026-11-24.md', '90_Periodic'), null)
  assert.equal(dailyDateOf('90_Periodic/2026/Daily/2026-02-30.md', '90_Periodic'), null)
  assert.equal(dailyDateOf('90_Periodic/2026/Daily/2026-11-24.md', null), null)
})

test('デイリーノートの日付：月のフォルダー、前の場所、置き場の直下の3つを認める（0.1.14）', () => {
  assert.equal(dailyDateOf('90_Periodic/2026/Daily/12/2026-12-31.md', '90_Periodic'), '2026-12-31')
  assert.equal(dailyDateOf('90_Periodic/2027/Daily/01/2027-01-01.md', '90_Periodic'), '2027-01-01')
  assert.equal(dailyDateOf('90_Periodic/2026-12-10.md', '90_Periodic'), '2026-12-10')
  assert.equal(dailyDateOf('a/b/2026-12-10.md', 'a/b'), '2026-12-10')
  // 月のフォルダーと名前の月、年のフォルダーと名前の年がそろわないものは違う。
  assert.equal(dailyDateOf('90_Periodic/2026/Daily/11/2026-12-01.md', '90_Periodic'), null)
  assert.equal(dailyDateOf('90_Periodic/2026/Daily/1/2026-01-01.md', '90_Periodic'), null)
  assert.equal(dailyDateOf('90_Periodic/2025/Daily/12/2026-12-01.md', '90_Periodic'), null)
  assert.equal(dailyDateOf('90_Periodic/x/2026-12-10.md', '90_Periodic'), null)
  assert.equal(dailyDateOf('90_PeriodicX/2026-12-10.md', '90_Periodic'), null)
  assert.equal(dailyDateOf('90_Periodic/2026-02-30.md', '90_Periodic'), null)
})

test('開閉の記録は知っている区分と「リンクが外れたタスク」だけ読み、始めは直近・今週・今月・期日なしを開く', () => {
  assert.deepEqual(sectionOpenState(null), { ...TASK_SECTION_DEFAULT_OPEN, unlinked: false })
  assert.deepEqual(TASK_SECTION_DEFAULT_OPEN, { soon: true, week: true, month: true, later: false, none: true, done: false })
  assert.deepEqual(sectionOpenState({ later: true, soon: false, other: true, month: 'x' }), { soon: false, week: true, month: true, later: true, none: true, done: false, unlinked: false })
  // 本人が閉じた区分は、初期値が開くものでも閉じたまま。
  assert.deepEqual(sectionOpenState({ week: false, none: false }), { soon: true, week: false, month: true, later: false, none: false, done: false, unlinked: false })
  assert.deepEqual(sectionOpenState([true]), sectionOpenState(null))
})

test('開閉の記録：0.1.4 のサイドバーの形（{ done, unlinked }）も読み、ほかの区分は初期値', () => {
  assert.deepEqual(sectionOpenState({ done: true, unlinked: true }), { soon: true, week: true, month: true, later: false, none: true, done: true, unlinked: true })
  assert.deepEqual(sectionOpenState({ done: false, unlinked: false }), { ...TASK_SECTION_DEFAULT_OPEN, unlinked: false })
})

// ---- サイドバーの並べ方（0.1.5 H で区分けにした） ----

test('sideTaskModel：今日で区分けする。完了は全部、外れたものは unlinked にも。パスのないものは出さない', () => {
  const tasks = [
    { path: 'Tasks/n.md', title: '期日なし', status: '未着手' },
    { path: 'Tasks/b.md', title: 'い', due: '2026-11-30', status: '進行中', unlinked: true },
    { path: 'Tasks/a.md', title: 'あ', due: '2026-11-30' },
    { path: 'Tasks/e.md', title: '早い', due: '2026-11-02', status: '保留' },
    { path: 'Tasks/d.md', title: '済み', due: '2026-11-01', status: '完了', unlinked: true },
    { path: 'Tasks/s.md', title: '開始日だけ', start: '2026-11-01' },
    { path: 'Tasks/x.md', title: '知らない値', due: '2026-12-01', status: 'done' },
    { title: 'パスなし' },
  ]
  const model = sideTaskModel(tasks, '2026-11-24')
  assert.deepEqual(model.soon.map((t) => t.title), ['早い'])
  // 11-30 は次の週（11-24 の週は 11-23〜11-29）。
  assert.deepEqual(model.week, [])
  assert.deepEqual(model.month.map((t) => t.title), ['早い', 'あ', 'い'])
  assert.deepEqual(model.later.map((t) => t.title), ['知らない値'])
  assert.deepEqual(model.none.map((t) => t.title), ['期日なし', '開始日だけ'])
  assert.deepEqual(model.done.map((t) => t.title), ['済み'])
  assert.deepEqual(model.unlinked.map((t) => t.title), ['済み', 'い'])
  assert.deepEqual(sideTaskModel(null, '2026-11-24'), { soon: [], week: [], month: [], later: [], none: [], done: [], unlinked: [] })
})

test('sideTaskModel：基準の日付が変わると区分けも変わり、「直近」の日数も使う', () => {
  const tasks = [{ path: 'Tasks/a.md', title: 'a', due: '2026-12-02' }]
  assert.deepEqual(sideTaskModel(tasks, '2026-11-24').soon, [])
  assert.deepEqual(sideTaskModel(tasks, '2026-11-24').later.map((t) => t.title), ['a'])
  assert.deepEqual(sideTaskModel(tasks, '2026-11-24', { soonDays: 8 }).soon.map((t) => t.title), ['a'])
  assert.deepEqual(sideTaskModel(tasks, '2026-11-30').soon.map((t) => t.title), ['a'])
  // 12月になると、今月に入り来月以降から外れる。
  const dec = sideTaskModel(tasks, '2026-12-01')
  assert.deepEqual(dec.month.map((t) => t.title), ['a'])
  assert.deepEqual(dec.later, [])
})

test('checkNewTask：題名は必須（前後の空白を外す）、期日は空か日付', () => {
  assert.deepEqual(checkNewTask({ title: '  見積もり\t送る ', due: '' }), { ok: true, title: '見積もり 送る', due: '' })
  assert.deepEqual(checkNewTask({ title: 'a', due: '2026-11-30' }), { ok: true, title: 'a', due: '2026-11-30' })
  assert.deepEqual(checkNewTask({ title: '   ', due: '' }), { ok: false, error: 'title' })
  assert.deepEqual(checkNewTask({ title: 'a\nb' }), { ok: false, error: 'title' })
  assert.deepEqual(checkNewTask({ title: 'a', due: '2026-02-30' }), { ok: false, error: 'due' })
  assert.deepEqual(checkNewTask({ title: 'a', due: '11/30' }), { ok: false, error: 'due' })
})


// ---- 親子の木（0.1.5 I）----
const T = (name, props = {}) => ({ path: `Tasks/${name}.md`, title: name, status: '未着手', start: '', due: '', parentPath: null, parentTitle: '', ...props })
const child = (name, parent, props = {}) => T(name, { parentPath: `Tasks/${parent}.md`, parentTitle: parent, ...props })
const rows = (list, all) => taskTree(list, all).map((r) => `${'  '.repeat(r.depth)}${r.task.title}${r.ghost ? '（薄）' : ''}`)
// どの木でも成り立つこと：list のタスクはちょうど1回だけ薄くない行で出る。薄い行の下には必ず子がある。段は1つずつしか深くならない。
function checkTree(list, all) {
  const out = taskTree(list, all)
  const real = out.filter((r) => !r.ghost).map((r) => r.task.path).sort()
  assert.deepEqual(real, list.map((t) => t.path).sort())
  out.forEach((r, i) => {
    if (r.ghost) assert.ok(out[i + 1] && out[i + 1].depth === r.depth + 1, `薄い行 ${r.task.title} の下に子がない`)
    if (i > 0) assert.ok(r.depth <= out[i - 1].depth + 1)
    else assert.equal(r.depth, 0)
  })
  return out
}

test('taskTree：親が同じ区分にいれば、子は親の下に字下げ。親のない・親が null のタスクは一番上の段', () => {
  const list = [T('親'), child('子', '親'), T('ひとり'), T('親が消えた', { parentTitle: 'なくなった親' })]
  checkTree(list, list)
  assert.deepEqual(rows(list, list), ['親', '  子', 'ひとり', '親が消えた'])
})

test('taskTree：親が別の区分にいれば、親を薄い行で上に出す（区分の中のタスクの数は変えない）', () => {
  const parent = T('親', { due: '2026-12-20' })
  const kid = child('子', '親', { due: '2026-11-25' })
  const all = [parent, kid]
  const b = bucketTasks(all, '2026-11-24')
  checkTree(b.soon, all)
  assert.deepEqual(rows(b.soon, all), ['親（薄）', '  子'])
  assert.equal(b.soon.length, 1)
  // 親の区分（来月以降）では、親だけが薄くない行で出る。
  assert.deepEqual(rows(b.later, all), ['親'])
})

test('taskTree：親が完了なら、子の区分では薄い行、「完了」では親がふつうの行（子は出ない）', () => {
  const parent = T('親', { status: '完了' })
  const kid = child('子', '親')
  const all = [parent, kid]
  const b = bucketTasks(all, '2026-11-24')
  assert.deepEqual(rows(b.none, all), ['親（薄）', '  子'])
  assert.deepEqual(rows(b.done, all), ['親'])
  // 子だけが完了なら、「完了」に親を薄い行で出す。
  const all2 = [T('親'), child('子', '親', { status: '完了' })]
  const b2 = bucketTasks(all2, '2026-11-24')
  assert.deepEqual(rows(b2.done, all2), ['親（薄）', '  子'])
  assert.deepEqual(rows(b2.none, all2), ['親'])
})

test('taskTree：親をゴミ箱へ移した（parentPath が null）・一覧にない親は、一番上の段に出し、薄い行も出さない', () => {
  const trashed = T('子', { parentPath: null, parentTitle: '捨てた親' })
  const missing = child('子2', 'どこにもない親')
  const list = [trashed, missing]
  checkTree(list, list)
  assert.deepEqual(rows(list, list), ['子', '子2'])
})

test('taskTree：祖父母も区分の外なら、たどれるところまで薄い行で出す。真ん中だけが外でも段はつながる', () => {
  const all = [T('祖父'), child('父', '祖父'), child('孫', '父')]
  checkTree([all[2]], all)
  assert.deepEqual(rows([all[2]], all), ['祖父（薄）', '  父（薄）', '    孫'])
  checkTree([all[0], all[2]], all)
  assert.deepEqual(rows([all[0], all[2]], all), ['祖父', '  父（薄）', '    孫'])
})

test('taskTree：深い階層も段の数をそのまま返す（4段より先の見せ方は描く側で止める）', () => {
  const all = [T('t0')]
  for (let i = 1; i <= 7; i++) all.push(child(`t${i}`, `t${i - 1}`))
  const out = checkTree(all, all)
  assert.deepEqual(out.map((r) => r.depth), [0, 1, 2, 3, 4, 5, 6, 7])
})

test('taskTree：同じ親の子は list の順（期日の早い順、同じなら題名順）。親の行は、自分か子孫のうち一番先に来るものの位置に出る', () => {
  const all = [
    T('親A', { due: '2026-11-29' }),
    child('子A2', '親A', { due: '2026-11-27' }),
    child('子A1', '親A', { due: '2026-11-26' }),
    child('子A3', '親A', { due: '2026-11-27' }),
    T('ひとり', { due: '2026-11-25' }),
    T('親B', { due: '2026-11-28' }),
    child('子B', '親B', { due: '2026-11-28' }),
  ]
  const b = bucketTasks(all, '2026-11-24', { soonDays: 31 })
  checkTree(b.soon, all)
  assert.deepEqual(rows(b.soon, all), ['ひとり', '親A', '  子A1', '  子A2', '  子A3', '親B', '  子B'])
})

test('taskTree：parent が輪になっていても止まり、どのタスクも1回だけ出る（自分が親・2つの輪・区分の外の輪）', () => {
  const self = T('自分', { parentPath: 'Tasks/自分.md' })
  checkTree([self], [self])
  assert.deepEqual(rows([self], [self]), ['自分'])
  const a = child('A', 'B')
  const b = child('B', 'A')
  checkTree([a, b], [a, b])
  assert.deepEqual(rows([a, b], [a, b]), ['B', '  A'])
  // 区分の外の X・Y が輪になっていて、区分の子 C と D がそこへつながる。
  const x = child('X', 'Y')
  const y = child('Y', 'X')
  const c = child('C', 'X')
  const d = child('D', 'Y')
  const all = [x, y, c, d]
  const out = checkTree([c, d], all)
  assert.equal(out.filter((r) => r.task.title === 'X').length, 1)
  assert.equal(out.filter((r) => r.task.title === 'Y').length, 1)
  assert.deepEqual(rows([c, d], all), ['Y（薄）', '  X（薄）', '    C', '  D'])
})

test('taskTree：孫の期日が早ければ、その孫の親（子）が、期日の早い兄弟より上に出る', () => {
  const all = [
    T('親', { due: '2026-11-30' }),
    child('子X', '親', { due: '2026-11-29' }),
    child('孫', '子X', { due: '2026-11-25' }),
    child('子Y', '親', { due: '2026-11-27' }),
  ]
  const b = bucketTasks(all, '2026-11-24', { soonDays: 31 })
  checkTree(b.soon, all)
  assert.deepEqual(rows(b.soon, all), ['親', '  子X', '    孫', '  子Y'])
  // 孫だけが区分にいて子X が区分の外（薄い行）でも、孫の位置で子X が上に出る。薄い行の期日は数えない。
  const list = [all[2], all[3]]
  checkTree(list, all)
  assert.deepEqual(rows(list, all), ['親（薄）', '  子X（薄）', '    孫', '  子Y'])
})

test('taskTree：大文字小文字だけが違う別のノートが区分に2つあれば、まとめずに両方を出す（list と all の並びが逆でも）', () => {
  const a = T('a', { path: 'Tasks/Memo.md' })
  const b = T('b', { path: 'Tasks/memo.md' })
  checkTree([a, b], [a, b])
  assert.deepEqual(rows([a, b], [a, b]), ['a', 'b'])
  checkTree([a, b], [b, a])
  assert.deepEqual(rows([a, b], [b, a]), ['a', 'b'])
  checkTree([b, a], [a, b])
  assert.deepEqual(rows([b, a], [a, b]), ['b', 'a'])
})

test('taskTree：区分に片方だけがいるとき、区分のタスクの行はそのタスク自身から作る（もう片方を薄くない行で出さない）', () => {
  const a = T('a', { path: 'Tasks/Memo.md' })
  const b = T('b', { path: 'Tasks/memo.md' })
  const kid = child('子', 'memo')
  for (const all of [[a, b, kid], [b, a, kid]]) {
    // 区分には b と子だけ。子の親のキーは a・b と同じなので、子は b の下に出る。a は出ない。
    checkTree([kid, b], all)
    assert.deepEqual(rows([kid, b], all), ['b', '  子'])
    checkTree([b, kid], all)
    assert.deepEqual(rows([b, kid], all), ['b', '  子'])
  }
})

test('taskTree：大文字小文字だけが違う2つのタスクがあると、子はパスがそのまま合う本当の親の下に出る', () => {
  const a = T('Memo', { path: 'Tasks/Memo.md' })
  const b = T('memo', { path: 'Tasks/memo.md' })
  const kid = child('子', 'memo')
  // list が Memo・memo・子 の順のとき。子の本当の親は memo.md。
  for (const all of [[a, b, kid], [b, a, kid]]) {
    checkTree([a, b, kid], all)
    assert.deepEqual(rows([a, b, kid], all), ['Memo', 'memo', '  子'])
  }
  // 子だけが区分にいるとき。薄い行で出す親は memo.md。
  for (const all of [[a, b, kid], [b, a, kid]]) {
    checkTree([kid], all)
    assert.deepEqual(rows([kid], all), ['memo（薄）', '  子'])
  }
})

test('taskTree：parentPath とパスがそのまま合う親がいなければ、大文字小文字をそろえて照らす（区分のタスクを先に使う）', () => {
  const a = T('Memo', { path: 'Tasks/Memo.md' })
  const b = T('memo', { path: 'Tasks/memo.md' })
  const kid = child('子', 'MEMO')
  checkTree([b, kid], [a, b, kid])
  assert.deepEqual(rows([b, kid], [a, b, kid]), ['memo', '  子'])
})

test('taskTree：パスは濁点の持ち方・大文字小文字・.md の有無の違いをそろえて照らす', () => {
  const parent = T('ノート'.normalize('NFD'), { path: 'tasks/ガイド'.normalize('NFD') + '.md' })
  const kid = T('子', { parentPath: 'Tasks/ガイド' })
  assert.deepEqual(taskTree([kid], [parent, kid]).map((r) => [r.depth, r.ghost]), [[0, true], [1, false]])
})
