import assert from 'node:assert/strict'
import { test } from 'node:test'

import { tagColorTable } from '../src/tag-colors.mjs'
import { DAY_MINUTES, carriesOver, clockOf, entryTagColor, formatMinute, formatSpan, parseTimeRange, parseTimeline, previousDay, startedBetween, startedText, timelineLanes, timelineNow } from '../src/timeline.mjs'

// 本人のデイリーノート（2026-12-06）の「Today」の書き方。
const OWNER = [
  '---',
  'date: "[[2026-12-06]]"',
  '---',
  '#### Today',
  '- [x] 4:30 - 5:30 Morning Routine',
  '- [x] 5:30 - 6:30 AeroBike #Training → [[20_Areas/health/index|健康管理]]',
  '- [ ] 7:00 - 10:30 Building business #Business（スタバ）',
  '\t- [ ] Skool のコメントの処理 → [[10_Projects/A-010/context|A-010 コミュニティ]]',
  '\t- [x] 情報発信の準備',
  '- [ ] 12:00 - 14:00 Building business #Business',
  '\t- 開発は /goal も使って並行で進める',
  '- [ ] 19:00 就寝（ベッドに入る）',
  '#### Tomorrow',
  '- [ ] 8:00 - 9:00 明日の予定',
].join('\n')

test('Today の見出しの下の、時刻で始まる行だけを予定にする（次の見出しの行は読まない）', () => {
  const { entries, found } = parseTimeline(OWNER)
  assert.equal(found, true)
  assert.deepEqual(entries.map((e) => [formatMinute(e.start), e.end, e.title, e.done]), [
    ['4:30', 330, 'Morning Routine', true],
    ['5:30', 390, 'AeroBike #Training → 健康管理', true],
    ['7:00', 630, 'Building business #Business（スタバ）', false],
    ['12:00', 840, 'Building business #Business', false],
    ['19:00', DAY_MINUTES, '就寝（ベッドに入る）', false],
  ])
})

test('字下げした時刻のない行は、上の予定の中の項目になる。リンクは文字だけにし、[x] を覚える', () => {
  const { entries } = parseTimeline(OWNER)
  assert.deepEqual(entries[2].items, [
    { title: 'Skool のコメントの処理 → A-010 コミュニティ', done: false, task: true },
    { title: '情報発信の準備', done: true, task: true },
  ])
  assert.deepEqual(entries[3].items, [{ title: '開発は /goal も使って並行で進める', done: false, task: false }])
  assert.deepEqual(entries[0].items, [])
})

test('終わりの時刻がない予定は24時まで。終わりが始まりより前なら次の日の終わりの時刻まで', () => {
  assert.deepEqual(parseTimeRange('19:00 就寝'), { start: 1140, end: DAY_MINUTES, open: true, rest: '就寝' })
  assert.deepEqual(parseTimeRange('23:00 - 1:00 夜ふかし'), { start: 1380, end: DAY_MINUTES + 60, open: false, rest: '夜ふかし' })
  assert.deepEqual(parseTimeRange('22:00 - 24:00 読書'), { start: 1320, end: DAY_MINUTES, open: false, rest: '読書' })
  const { entries } = parseTimeline('#### Today\n- [ ] 23:00 - 1:00 夜ふかし')
  assert.equal(entries[0].end, 1500)
})

test('時刻の書き方の揺れ：区切りの記号、空白のあるなし、0の付いた時、全角の数字とコロン', () => {
  for (const text of ['4:30-5:30 a', '4:30 - 5:30 a', '04:30〜05:30 a', '4:30～5:30 a', '4:30 – 5:30 a', '４：３０－５：３０ a', '4:30 ~ 5:30 a']) {
    const range = parseTimeRange(text)
    assert.ok(range, text)
    assert.equal(range.start, 270, text)
    assert.equal(range.end, 330, text)
    assert.equal(range.rest, 'a', text)
  }
})

test('終わりの時刻のあとに空白がない行、波線の区切り、区切りだけで終わりの時刻がない行も読む', () => {
  for (const text of ['9:00-10:00作業', '9:00〜10:00 作業', '9:00~10:00 作業', '9:00 〜 10:00作業']) {
    assert.deepEqual(parseTimeRange(text), { start: 540, end: 600, open: false, rest: '作業' }, text)
  }
  // 区切りだけのときは始まりだけの予定。題名に区切りを残さない。
  for (const text of ['9:00 - 作業', '9:00〜 作業', '9:00 ~ 作業']) {
    assert.deepEqual(parseTimeRange(text), { start: 540, end: 1440, open: true, rest: '作業' }, text)
  }
  // 区切りのすぐあとに文字が続くものは区切りではない（題名のまま）。時刻のすぐあとに文字が続く始まりだけの行は読まない。
  assert.equal(parseTimeRange('9:00 -5kg').rest, '-5kg')
  assert.equal(parseTimeRange('9:00作業'), null)
  assert.equal(parseTimeRange('9:00-10:00:30'), null)
  const { entries } = parseTimeline('#### Today\n- [ ] 9:00-10:00作業\n- [ ] 11:00 - 昼の準備')
  assert.deepEqual(entries.map((e) => [e.start, e.end, e.title]), [[540, 600, '作業'], [660, 1440, '昼の準備']])
})

test('時刻としておかしいもの・時刻で始まらないものは予定にしない', () => {
  for (const text of ['25:00 - 26:00 a', '9:60 a', '24:00 a', '9:00 - 24:30 a', '会議 9:00', '9:00am 会議', '9時 会議']) {
    assert.equal(parseTimeRange(text), null, text)
  }
  // 時刻で始まらない一番上の行は、予定にも項目にもならない。
  const { entries } = parseTimeline('#### Today\n- [ ] メモ\n- [ ] 9:00 - 10:00 会議\n- 25:00 夜')
  assert.deepEqual(entries.map((e) => e.title), ['会議'])
  assert.deepEqual(entries[0].items, [])
})

test('字下げした時刻の行は、上の予定の項目ではなく、別の予定になる。同じ深さの時刻のない行は、浅い方の予定の項目になる', () => {
  const { entries } = parseTimeline('#### Today\n- [ ] 9:00 - 12:00 作業\n\t- [ ] 10:00 - 10:30 電話\n\t\t- [ ] 番号を調べる\n\t- [ ] 資料')
  assert.deepEqual(entries.map((e) => e.title), ['作業', '電話'])
  assert.deepEqual(entries[0].items.map((i) => i.title), ['資料'])
  assert.deepEqual(entries[1].items.map((i) => i.title), ['番号を調べる'])
})

test('Today の見出しがなければノート全体（先頭の frontmatter を除く）。見出しの大文字小文字は問わない。下の見出しは Today の中', () => {
  const plain = parseTimeline('---\nlist:\n- 9:00 - 10:00 x\n---\n- 9:00 - 10:00 会議\n## 午後\n- 13:00 - 14:00 打ち合わせ')
  assert.equal(plain.found, false)
  assert.deepEqual(plain.entries.map((e) => e.title), ['会議', '打ち合わせ'])
  const nested = parseTimeline('### TODAY\n- 9:00 - 10:00 a\n#### 午後\n- 13:00 - 14:00 b\n### Tomorrow\n- 8:00 c')
  assert.deepEqual(nested.entries.map((e) => e.title), ['a', 'b'])
})

test('コードの囲みの中の行は読まない。始まりの早い順に並べる', () => {
  const { entries } = parseTimeline('#### Today\n- 13:00 - 14:00 b\n```\n- 9:00 - 10:00 code\n```\n- 9:00 - 10:00 a')
  assert.deepEqual(entries.map((e) => e.title), ['a', 'b'])
})

test('今の予定（いくつでも）・次の予定・あと何分', () => {
  const { entries } = parseTimeline(OWNER)
  const at = timelineNow(entries, 7 * 60 + 20)
  assert.deepEqual(at.current.map(({ entry, left }) => [entry.title, left]), [['Building business #Business（スタバ）', 190]])
  assert.deepEqual(at.next.map((e) => e.title), ['Building business #Business'])
  assert.equal(at.until, 280)
  // 予定のない時間：今はなく、次まで。秒の分は切り上げる。
  const gap = timelineNow(entries, 6 * 60 + 40.5)
  assert.deepEqual(gap.current, [])
  assert.equal(gap.until, 20)
  // 終わりの時刻ちょうどは、もう終わっている。始まりの時刻ちょうどは、もう始まっている。
  const edge = timelineNow(entries, 330)
  assert.deepEqual(edge.current.map(({ entry }) => entry.title), ['AeroBike #Training → 健康管理'])
  // 最後の予定のあと：次はない。
  const night = timelineNow(entries, 23 * 60 + 30)
  assert.deepEqual(night.current.map(({ entry, left }) => [entry.title, left]), [['就寝（ベッドに入る）', 30]])
  assert.deepEqual(night.next, [])
  assert.equal(night.until, null)
})

test('重なる予定は列を分ける。重ならない予定は1列のまま', () => {
  const { entries } = parseTimeline('#### Today\n- 9:00 - 11:00 a\n- 10:00 - 10:30 b\n- 10:30 - 12:00 c\n- 13:00 - 14:00 d\n- 19:00 e\n- 20:00 - 21:00 f')
  assert.deepEqual(timelineLanes(entries), [
    { lane: 0, lanes: 2 },
    { lane: 1, lanes: 2 },
    { lane: 1, lanes: 2 },
    { lane: 0, lanes: 1 },
    { lane: 0, lanes: 2 },
    { lane: 1, lanes: 2 },
  ])
})

test('知らせ：前に時計を見たときから今までに始まった予定。同じ予定を2回知らせない', () => {
  const { entries } = parseTimeline(OWNER)
  assert.deepEqual(startedBetween(entries, 419.5, 420).map((e) => e.title), ['Building business #Business（スタバ）'])
  // 次の時計（30秒あと）では、もう知らせない。
  assert.deepEqual(startedBetween(entries, 420, 420.5), [])
  // 始まる前は知らせない。
  assert.deepEqual(startedBetween(entries, 419, 419.9), [])
  // 時計が戻ったとき（from が to より後）は知らせない。
  assert.deepEqual(startedBetween(entries, 440, 420.2), [])
})

test('知らせ：画面が裏に回って時計が止まっていたあとは、少し前に始まった予定だけを1回だけ知らせる', () => {
  const { entries } = parseTimeline(OWNER)
  // 4:00 から 7:01 まで止まっていた：たまった予定は出さず、7:00 の1つだけ。
  assert.deepEqual(startedBetween(entries, 240, 421).map((e) => e.title), ['Building business #Business（スタバ）'])
  // 4:00 から 7:10 まで止まっていた：3分より前に始まった予定は出さない。
  assert.deepEqual(startedBetween(entries, 240, 430), [])
  // 止まっている間に2つ始まっていたら、あとに始まった方だけ。
  const two = parseTimeline('#### Today\n- 7:00 - 7:02 a\n- 7:02 - 8:00 b').entries
  assert.deepEqual(startedBetween(two, 360, 422.5).map((e) => e.title), ['b'])
  // 同じ時刻に始まる予定は、まとめて1つの知らせにする。
  const both = parseTimeline('#### Today\n- 9:00 - 10:00 a\n- 9:00 - 9:30 b').entries
  assert.equal(startedText(startedBetween(both, 539.5, 540)), '9:00 a、b の時間です')
})

test('時計：その土地の日付と、0時からの分', () => {
  const at = clockOf(new Date(2026, 11, 6, 7, 20, 30))
  assert.equal(at.day, '2026-12-06')
  assert.equal(at.minute, 440.5)
  assert.equal(clockOf(new Date(2026, 11, 7, 0, 0, 0)).day, '2026-12-07')
})

test('時刻と長さの見せ方', () => {
  assert.equal(formatMinute(270), '4:30')
  assert.equal(formatMinute(DAY_MINUTES + 60), '1:00')
  assert.equal(formatSpan(45), '45分')
  assert.equal(formatSpan(90), '1時間30分')
  assert.equal(formatSpan(120), '2時間')
  assert.equal(startedText([]), '')
})

test('前の日：その土地の暦で1日戻す（月・年の変わり目、夏時間の変わる日）', () => {
  assert.equal(previousDay('2026-12-06'), '2026-12-05')
  assert.equal(previousDay('2026-12-01'), '2026-11-30')
  assert.equal(previousDay('2027-01-01'), '2026-12-31')
  assert.equal(previousDay('2028-03-01'), '2028-02-29')
  // アメリカの夏時間の始まり（2026-03-08）と終わり（2026-11-01）の次の日
  assert.equal(previousDay('2026-03-09'), '2026-03-08')
  assert.equal(previousDay('2026-03-08'), '2026-03-07')
  assert.equal(previousDay('2026-11-02'), '2026-11-01')
  assert.equal(previousDay('2026-11-01'), '2026-10-31')
})

test('0時を過ぎて続く予定：終わりの時刻の前までは続いている。終わりの時刻ちょうどからは続いていない', () => {
  const { entries } = parseTimeline('#### Today\n- [ ] 9:00 - 12:00 昼\n- [ ] 23:00 - 1:00 夜の作業')
  assert.equal(carriesOver(entries, 0), true)
  assert.equal(carriesOver(entries, 30), true)
  assert.equal(carriesOver(entries, 59), true)
  assert.equal(carriesOver(entries, 59.99), true)
  assert.equal(carriesOver(entries, 60), false)
  assert.equal(carriesOver(entries, 61), false)
  // 終わりのない予定は24時まで。24時ちょうどに終わる予定、24時より前に終わる予定も続かない
  for (const text of ['- [ ] 19:00 就寝', '- [ ] 22:00 - 24:00 夜', '- [ ] 22:00 - 23:30 夜', '- [ ] 23:00 - 0:00 夜']) {
    assert.equal(carriesOver(parseTimeline(text).entries, 0), false, text)
  }
  // 0:00 ちょうどに始まって続いているのは、前の日の予定が 0:00 より後に終わるときだけ
  assert.equal(carriesOver(parseTimeline('- [ ] 22:00 - 0:01 夜').entries, 0), true)
  assert.equal(carriesOver(parseTimeline('- [ ] 22:00 - 0:01 夜').entries, 1), false)
  assert.equal(carriesOver([], 0), false)
})

// 0.1.8 BL-047：帯の色。時刻の行のタグのうち、色を付けたタグで行の中でいちばん先に出てくるものの色。字下げした行のタグは見ない。
test('帯の色：色のないタグのあとに色付きのタグがあれば、その色。色付きが2つなら行の中で先のもの', () => {
  const table = tagColorTable({ Training: 'green', 仕事: 'blue', 読書: 'red' })
  const { entries } = parseTimeline('## Today\n- [ ] 6:00 - 7:00 朝 #メモ #Training #仕事\n- [ ] 8:00 - 9:00 作業 #読書 #training\n- [ ] 10:00 - 11:00 作業 #仕事 #読書')
  assert.deepEqual(entries[0].tags, ['メモ', 'Training', '仕事'])
  assert.equal(entryTagColor(entries[0], table), 'green')
  assert.equal(entryTagColor(entries[1], table), 'red')
  assert.equal(entryTagColor(entries[2], table), 'blue')
})

test('帯の色：タグのない行、色のないタグだけの行、色の表がないときは null（今の色のまま）', () => {
  const table = tagColorTable({ Training: 'green' })
  const { entries } = parseTimeline('## Today\n- [ ] 6:00 - 7:00 朝の散歩\n- [ ] 8:00 - 9:00 作業 #メモ #下書き\n- [ ] 10:00 - 11:00 #Training')
  assert.deepEqual(entries[0].tags, [])
  assert.equal(entryTagColor(entries[0], table), null)
  assert.equal(entryTagColor(entries[1], table), null)
  assert.equal(entryTagColor(entries[2], table), 'green')
  assert.equal(entryTagColor(entries[2], null), null)
})

test('帯の色：字下げしたタスクの行のタグは見ない。帯の行のタグだけ', () => {
  const table = tagColorTable({ Training: 'green', 仕事: 'blue' })
  const { entries } = parseTimeline('## Today\n- [ ] 6:00 - 7:00 朝 #メモ\n  - [ ] 走る #Training\n- [ ] 8:00 - 9:00 作業 #仕事\n  - [ ] 筋トレ #Training')
  assert.deepEqual(entries[0].tags, ['メモ'])
  assert.equal(entryTagColor(entries[0], table), null)
  assert.equal(entryTagColor(entries[1], table), 'blue')
})

test('帯の色：タグの決まりはエディターと同じ（大文字小文字は問わない、入れ子は親の色を引き継がない、数字だけ・行内コード・URL の # はタグでない）', () => {
  const table = tagColorTable({ 仕事: 'blue', 123: 'red', x: 'purple' })
  const { entries } = parseTimeline('## Today\n- [ ] 6:00 - 7:00 会議 #仕事/会議\n- [ ] 8:00 - 9:00 #123 と `#x` と https://example.com/#x\n- [ ] 10:00 - 11:00 #X')
  assert.equal(entryTagColor(entries[0], table), null)
  assert.equal(entryTagColor(entries[1], table), null)
  assert.equal(entryTagColor(entries[2], table), 'purple')
})

test('次の予定：もう終えた予定（[x]）は飛ばし、まだの予定のうちいちばん近いものを出す', () => {
  const pick = (text, minute) => {
    const { next, until } = timelineNow(parseTimeline(text).entries, minute)
    return [next.map((e) => e.title), until]
  }
  const at = 8 * 60
  assert.deepEqual(pick('# Today\n- [x] 10:00 - 11:00 会議\n- [ ] 13:00 - 14:00 資料', at), [['資料'], 300])
  assert.deepEqual(pick('# Today\n- [x] 10:00 - 11:00 会議\n- [ ] 10:00 - 10:30 電話', at), [['電話'], 120], '同じ時刻なら、まだのほうだけ')
  assert.deepEqual(pick('# Today\n- [x] 10:00 - 11:00 会議', at), [[], null])
  assert.deepEqual(pick('# Today\n- [ ] 10:00 - 11:00 会議\n- 12:00 昼', at), [['会議'], 120], 'チェックを外せば、また出る')
  // 今やっている予定は、終えていても今のまま出す。
  assert.equal(timelineNow(parseTimeline('# Today\n- [x] 7:00 - 9:00 朝').entries, at).current.length, 1)
})
