// 表の列の幅（0.1.18。A-004 log-071 の 1A・2A、log-073 の 1B）。覚えた幅をどの表のどの列に当てるか、枠に収める計算、
// サーバーのファイルの読み書き、名前を変えたときの付け替え。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { TABLE_WIDTH_NOTES_MAX, moveTableWidths, readTableWidths, writeTableWidths } from '../server/table-widths.mjs'
import { tableHead } from '../src/table-model.mjs'
import { TABLE_ENTRIES_MAX, autoTableWidth, columnFloors, checkTableWidths, dragStart, dragTableWidths, droppedTableWidths, fitTableWidths, longestRow, mendTableWidths, pickTableEntry, rememberTableWidths, restoreTableWidths, rowNeeds, shownTableWidths, spreadTableWidths, tableKey, tableTotalFor, tableWidthLimit, tableWidthsFor } from '../src/table-widths.mjs'
import { makeTempDir } from './tmp.mjs'

const A = ['名前', '説明']
const B = ['名前', '値']
const K = (index, head, nth = 0) => ({ index, nth, head })
// 画面と同じく、今ノートにある表の一覧を作って引く。tables は [index の順に { head, nth }]。
const lookup = (saved, tables, i) => {
  const present = new Set(tables.map((t) => tableKey(t.head, t.nth ?? 0)))
  return tableWidthsFor(saved, K(i, tables[i].head, tables[i].nth ?? 0), present)
}
// 画面と同じく、今当たっている覚えも差し替えて覚える。
const save = (saved, tables, i, widths) => {
  const present = new Set(tables.map((t) => tableKey(t.head, t.nth ?? 0)))
  const key = K(i, tables[i].head, tables[i].nth ?? 0)
  const picked = pickTableEntry(saved, key, present)
  return rememberTableWidths(saved, key, widths, picked ? { head: picked.head, nth: picked.nth ?? 0 } : null)
}

test('見出し：表の部品と同じく、見出しの行と区切りの行の多いほうの列の数で、前後の空白を除いて読む', () => {
  assert.deepEqual(tableHead('| 名前 |  説明 |\n| --- | --- | --- |\n| a | b | c |'), ['名前', '説明', ''])
})

test('見分け：上に別の表を足しても、上の表を消しても、同じ見出しの表は同じ幅。直した幅が前の幅に戻らない', () => {
  let saved = save([], [{ head: A }], 0, [100, 300])
  // 上に別の表を足した。元の表は番号 1 になる。
  const two = [{ head: ['x', 'y'] }, { head: A }]
  assert.deepEqual(lookup(saved, two, 1), [100, 300])
  saved = save(saved, two, 1, [120, 300])
  // 上の表を消した。元の表は番号 0 に戻る。
  assert.deepEqual(lookup(saved, [{ head: A }], 0), [120, 300])
  assert.equal(saved.length, 1)
})

test('見分け：列を足しても、列を動かしても、見出しの文字で列に結び付けた幅は変わらない。足した列は元の幅', () => {
  const saved = save([], [{ head: A }], 0, [100, 300])
  assert.deepEqual(lookup(saved, [{ head: ['名前', '説明', ''] }], 0), [100, 300, null])
  assert.deepEqual(lookup(saved, [{ head: ['説明', '名前'] }], 0), [300, 100])
})

test('見分け：見出しの文字を1つ直しても、その列の幅は変わらない。2列の表は両方元の幅。直したあと幅を変えると前の覚えと入れ替わる', () => {
  const C3 = ['名前', '説明', '状態']
  let saved = save([], [{ head: C3 }], 0, [100, 300, 60])
  const edited = [{ head: ['名前', '中身', '状態'] }]
  assert.deepEqual(lookup(saved, edited, 0), [100, 300, 60])
  // 列を足したあとで見出しを直しても残り、足した列は元の幅。
  assert.deepEqual(lookup(save([], [{ head: [...C3, '担当'] }], 0, [100, 300, 60, 80]), [{ head: ['名前', '中身', '状態', '担当', '日付'] }], 0), [100, 300, 60, 80, null])
  // 列を1つ消して別の見出しの列を足した表では、同じ場所の見出しが残っているので、足した列だけ元の幅。
  assert.deepEqual(lookup(saved, [{ head: ['名前', '状態', '中身'] }], 0), [100, 60, null])
  assert.equal(lookup(saved, [{ head: ['ほか', '中身', '状態'] }], 0), null)
  assert.equal(lookup(save([], [{ head: A }], 0, [100, 300]), [{ head: ['名前', '中身'] }], 0), null)
  saved = save(saved, edited, 0, [100, 200, 60])
  assert.equal(saved.length, 1)
  assert.deepEqual(saved[0].head, ['名前', '中身', '状態'])
})

test('見分け：上に見出しが一部だけ同じ別の表を足しても、その表に幅を当てない。その表の幅を変えても元の表の覚えは消えない', () => {
  let saved = save([], [{ head: A }], 0, [100, 300])
  const two = [{ head: B }, { head: A }]
  assert.equal(lookup(saved, two, 0), null)
  saved = save(saved, two, 0, [80, 90])
  assert.deepEqual(lookup(saved, two, 1), [100, 300])
  assert.deepEqual(lookup(saved, two, 0), [80, 90])
  // 見出しの半分より多くが同じ表でも、ノートにある別の表の覚えは使わない。
  const C3 = ['a', 'b', 'c']
  let s3 = save([], [{ head: C3 }], 0, [50, 60, 70])
  const pair = [{ head: ['a', 'b', 'd'] }, { head: C3 }]
  assert.equal(lookup(s3, pair, 0), null)
  s3 = save(s3, pair, 0, [90, 90, 90])
  assert.deepEqual(lookup(s3, pair, 1), [50, 60, 70])
})

test('見分け：同じ見出しの表が2つあっても、何番目かで分けて覚える。片方を元に戻しても、もう片方はそのまま', () => {
  const two = [{ head: A, nth: 0 }, { head: A, nth: 1 }]
  let saved = save([], two, 1, [50, 60])
  assert.equal(lookup(saved, two, 0), null)
  saved = save(saved, two, 0, [100, 300])
  assert.deepEqual(lookup(saved, two, 0), [100, 300])
  assert.deepEqual(lookup(saved, two, 1), [50, 60])
  saved = save(saved, two, 1, null)
  assert.equal(lookup(saved, two, 1), null)
  assert.deepEqual(lookup(saved, two, 0), [100, 300])
})

test('見分け：1つのノートで覚える表は上限まで。古く変えたほうから外す', () => {
  let saved = []
  for (let i = 0; i < TABLE_ENTRIES_MAX + 3; i += 1) saved = rememberTableWidths(saved, K(i, [`列${i}`]), [100])
  assert.equal(saved.length, TABLE_ENTRIES_MAX)
  assert.equal(tableWidthsFor(saved, K(0, ['列0'])), null)
  assert.deepEqual(tableWidthsFor(saved, K(TABLE_ENTRIES_MAX + 2, [`列${TABLE_ENTRIES_MAX + 2}`])), [100])
})

test('収める：合計が使える幅を超えたら同じ割合で縮める。40px より狭くはしない。収まるときはそのまま', () => {
  assert.deepEqual(fitTableWidths([100, 300], 500), [100, 300])
  assert.deepEqual(fitTableWidths([100, 300], 200), [50, 150])
  // 40px で止めた列の分は、残りの列から引く（合計が使える幅を超えない）。
  assert.deepEqual(fitTableWidths([60, 940], 500), [40, 460])
  const fitted = fitTableWidths([50, 661, 125, 93], 459)
  assert.ok(fitted.reduce((a, b) => a + b, 0) <= 459, String(fitted))
  assert.equal(fitted[0], 40)
  // 幅を覚えていない列は 40px と数える。
  assert.deepEqual(fitTableWidths([100, null, 300], 240), [50, null, 150])
  assert.equal(fitTableWidths(null, 500), null)
})

test('ドラッグ：使える幅までは表が広がり、そこから先は隣の列（最後の列なら左）を同じだけ縮めて、表全体の幅は変えない', () => {
  assert.deepEqual(dragTableWidths([100, 200, 100], 0, 50, 1000), [150, 200, 100])
  assert.deepEqual(dragTableWidths([100, 200, 100], 0, 50, 400), [150, 150, 100])
  assert.deepEqual(dragTableWidths([100, 200, 100], 2, 50, 400), [100, 150, 150])
  // 隣の列は 40px まで。それ以上は広げない。
  assert.deepEqual(dragTableWidths([100, 60, 100], 0, 100, 260), [120, 40, 100])
  // 狭めるときは表が狭くなる。40px より狭くしない。
  assert.deepEqual(dragTableWidths([100, 200, 100], 1, -300, 400), [100, 40, 100])
  // 初めから使える幅より広い表は、今の合計より広げない。
  assert.deepEqual(dragTableWidths([40, 40, 40], 0, 30, 100), [40, 40, 40])
})

test('ドラッグ：本文の幅に収まらない長い表は、列を狭めると隣の列（最後の列なら左）がその分広がり、表全体の幅は小さくならない', () => {
  assert.deepEqual(dragTableWidths([100, 200, 100], 1, -50, 1000, true), [100, 150, 150])
  assert.deepEqual(dragTableWidths([100, 200, 100], 2, -50, 1000, true), [100, 250, 50])
  // 40px より狭くしない。隣の列が広がるのも、実際に狭めた分だけ。
  assert.deepEqual(dragTableWidths([100, 200, 100], 1, -500, 1000, true), [100, 40, 260])
  // 広げるときは、今までどおり使える幅まで広がる。
  assert.deepEqual(dragTableWidths([100, 200, 100], 0, 50, 1000, true), [150, 200, 100])
  // 列が1つの表は、広げる隣がないのでそのまま狭くなる。
  assert.deepEqual(dragTableWidths([300], 0, -50, 1000, true), [250])
})

// ノーマル（本文 700）で、表が使える広さ 661、画面には十分な空きがある表。
const auto = (over) => autoTableWidth({ fits: 661, room: 1421, noteWidth: 700, natural: 3000, columns: [49, 3000, 49], needs: [3000], ...over })

// 実測（幅 1105 の窓）：期限の列は 100.05px 必要。100px にすると、触っていない日付が折れる（2026-12-13 の Windows での確かめ）。
test('1px 未満の不足：折れない幅に足し、合計が上限を超えた分は、折り返しているか余っている一番広い列から引く', () => {
  const columns = [147.4, 700, 49.2, 100.05, 400]
  assert.deepEqual(mendTableWidths([130.47, 262.89, 49.2, 100.05, 181.55], columns, 724), [130, 261, 50, 101, 182])
  assert.deepEqual(mendTableWidths([130, 173, 139, 100, 182], columns, 724), [130, 173, 139, 101, 181])
  // 本人が細くした列（1px より大きく足りない）は広げない。足りている表と、上限までの表は変えない。
  assert.deepEqual(mendTableWidths([130, 214, 139, 60, 181], columns, 724), [130, 214, 139, 60, 181])
  assert.deepEqual(mendTableWidths([92.4, 40, 60.02], [92.4, 40, 60.02], 600), [93, 40, 61])
  // 引ける列がなければ、折れないほうを取る。幅のない列（null）はそのまま。
  assert.deepEqual(mendTableWidths([92.4, 60.02], [92.4, 60.02], 152), [93, 61])
  assert.deepEqual(mendTableWidths([100, null], [100.05, 80], 600), [101, null])
})

test('1px 未満の不足：何回通しても同じ幅になる（押して離しただけで幅を覚えない）', () => {
  for (let k = 0; k < 4000; k++) {
    const columns = [79.96, 100.05, 60.4, 300].map((c, i) => c + ((k * (i + 3)) % 128) / 64)
    const shown = columns.map((c, i) => c - ((k * (2 * i + 5)) % 256) / 64)
    const once = mendTableWidths(shown, columns, 540)
    assert.deepEqual(mendTableWidths(once, columns, 540), once, `${shown} / ${columns}`)
  }
})

// 画面と同じ順に、押す（start）、動かす（next）、離して覚える（kept）、見せる（after）をたどる。saved は前の版の覚え。
function dragThrough({ columns, shown, saved = null, kind = null, col, dx, long, space, room, limit = 875 }) {
  const see = (widths, total) => shownTableWidths({ stored: widths, total, columns, space, room, limit })
  const seen = saved ? see(saved, kind) : shown
  const inner = (long || kind === 'auto') && col + 1 < columns.length
  const { start, most } = dragStart({ shown: seen, columns, room, auto: kind === 'auto' || (long && !saved), inner })
  const moving = mendTableWidths(dragTableWidths(start, col, dx, inner ? total(start) : room, inner), columns, most, col)
  const next = mendTableWidths(moving, columns, most)
  // 画面と同じく、押す前と変わらなければ覚えない。
  if (next.every((w, i) => w === start[i])) return { seen, start, moving, next, after: next }
  const kept = droppedTableWidths({ stored: saved, total: kind, shown: start, next, col, long, limit })
  return { seen, start, moving, next, after: see(kept.widths, kept.total) }
}
const foldedIn = (widths, columns) => widths.flatMap((w, i) => (w < columns[i] ? [i] : []))

test('ドラッグ：短い列だけの長い表でも、離したあと、触っていない列は折れず、動かしているときと同じ幅で見える', () => {
  for (const n of [6, 8, 9]) {
    for (let k = 0; k < 60; k++) {
      const columns = Array.from({ length: n }, (_, i) => 97 + ((i * 37 + k * 13) % 64) / 64)
      const space = Math.floor(total(columns))
      for (const dx of [-15, -2, 1, 20]) {
        const got = dragThrough({ columns, shown: columns, col: 1, dx, long: true, space, room: 1100 })
        assert.deepEqual(got.after, got.next, `${columns} ${dx}`)
        assert.deepEqual(foldedIn(got.after, columns).filter((i) => i !== 1 && i !== 2), [], `${columns} ${dx} → ${got.after}`)
      }
    }
  }
})

test('ドラッグ：短い列だけの長い表でも、つかんだ境目は 1px ずつマウスに付いてくる。跳ばず、逆向きに動かない', () => {
  for (const n of [6, 8, 9]) {
    const columns = Array.from({ length: n }, (_, i) => 96.3 + ((i * 37) % 64) / 100)
    for (let dx = -40; dx <= 40; dx++) {
      const got = dragThrough({ columns, shown: columns, col: 1, dx, long: true, space: Math.floor(total(columns)), room: 1100 })
      // 折れない幅に 1px 足りない所だけは、折れない幅にそろえる（1px）。
      assert.ok(Math.abs(got.moving[1] - (got.start[1] + dx)) <= 1, `${n}列 ${dx}：${got.start} → ${got.moving}`)
      assert.deepEqual(foldedIn(got.moving, columns).filter((i) => i !== 1 && i !== 2), [], String(got.moving))
      // つかんだ列の幅を合計に合わせて変えるのは、足した分（列の数まで）より小さく動かして離したときだけ。
      if (Math.abs(dx) >= n) assert.deepEqual(got.after, got.moving, `${n}列 ${dx}`)
    }
  }
})

test('ドラッグ：0.1.19 までの四捨五入で折れた表は、覚え方のどの種類でも、開いただけで直り、また動かして離しても折れない', () => {
  const columns = [147.4, 700, 49.2, 100.05, 400]
  const saved = [130, 173, 139, 100, 182]
  for (const [kind, long] of [['auto', true], ['fixed', true], [null, true]]) {
    const got = dragThrough({ columns, saved, kind, col: 1, dx: 30, long, space: 724, room: 900 })
    for (const at of ['seen', 'start', 'next', 'after']) assert.ok(got[at][3] >= 100.05, `${kind} ${at} ${got[at]}`)
    assert.deepEqual(got.after, got.next, String(kind))
  }
  // 本文の幅に収まる小さい表（fixed）。
  const small = [92.4, 88.3, 100.05, 60.2]
  const got = dragThrough({ columns: small, saved: [120, 88, 100, 60], kind: 'fixed', col: 0, dx: 10, long: false, space: 341, room: 900 })
  for (const at of ['seen', 'after']) assert.deepEqual(foldedIn(got[at], small), [], `${at} ${got[at]}`)
  // 広い窓で決めた割合を、狭い窓で縮めて見せているとき。
  for (let space = 500; space < 1100; space++) {
    const w = shownTableWidths({ stored: [150, 250, 160, 116, 199], total: 'auto', columns, space, room: 1200, limit: 1125 })
    assert.equal(total(w), space)
    assert.ok(w[3] >= 100.05 || w[3] <= 99.05, `${space} ${w}`)
  }
})

test('ドラッグ：表が使える幅いっぱいのとき、右端と中の境目を動かして離しても、触っていない短い列は折れない', () => {
  const columns = [80.4, 80.3, 80.6, 80.2, 80.7, 80.1]
  const got = dragThrough({ columns, shown: columns, col: 0, dx: 12, long: false, space: 482, room: 483 })
  assert.deepEqual(got.after, got.next)
  assert.deepEqual(foldedIn(got.after, columns).filter((i) => i > 1), [], String(got.after))
  assert.ok(total(got.after) <= 483)
})

test('自動の幅：行ごとに要る幅を、本文の幅から上限（本文の幅の設定の1.25倍）までに収めて平均する', () => {
  assert.equal(auto({ needs: [300, 200] }), 661)
  assert.equal(auto({ needs: [3000, 900] }), 875)
  // 1行は上限まで、1行は本文の幅で足りる。
  assert.equal(auto({ needs: [3000, 200] }), 768)
  // 上限までのあいだの行は、要る分だけ。
  assert.equal(auto({ needs: [761, 661] }), 711)
  assert.equal(auto({ fits: 861, noteWidth: 900 }), 1125)
  assert.equal(auto({ needs: [] }), 661)
})

test('自動の幅：1つのマスの文を1文字ずつ伸ばしても、幅は少しずつ広がり、狭くならない', () => {
  // 番号、区分、説明、状態の10行の表。説明は1行だけ長い。1文字は 14px、マスの余白と枠は 21px。
  for (const grow of [1, 2]) {
    let before = 0
    for (let chars = 1; chars <= 120; chars += 1) {
      const rows = Array.from({ length: 10 }, (_, i) => [29, i ? 105 : 91, i ? 63 : 1561, 49])
      rows[4][grow] = 21 + 14 * chars
      const columns = rows[0].map((_, c) => Math.max(49, ...rows.map((row) => row[c])))
      const natural = columns.reduce((a, w) => a + w, 1)
      const width = auto({ natural, columns, needs: rowNeeds(rows, columns) })
      if (before) assert.ok(width >= before && width - before <= 15, `${chars}字：${before} → ${width}`)
      before = width
    }
  }
})

test('自動の幅：折り返さずに収まる幅と、画面の幅より広くしない。パネルいっぱい（100%）と左右に空きのない画面では広げない', () => {
  assert.equal(auto({ natural: 745 }), 745)
  assert.equal(auto({ natural: 104, needs: [104] }), 104)
  assert.equal(auto({ fits: 861, noteWidth: 900, room: 931 }), 931)
  assert.equal(auto({ fits: 1421, room: 1419, noteWidth: 100 }), 1421)
  assert.equal(auto({ fits: 461, room: 459 }), 461)
})

test('自動の幅：列がとても多い表は、上限を超えても、横のスクロールが消える最小の幅まで広げる。画面の幅は超えない', () => {
  const columns = Array(26).fill(49)
  assert.equal(auto({ natural: 1275, columns, needs: [300] }), 1041)
  assert.equal(auto({ natural: 1275, columns, needs: [300], room: 931 }), 931)
})

test('行ごとに要る幅：マスの中身の幅を足す。中身の少ないマスも、列の幅（160px まで）の場所は取る', () => {
  // 番号の列は見出しの幅（49）、説明の列は長い行があっても 160 まで。
  assert.deepEqual(rowNeeds([[29, 800, 49], [29, 63, 49]], [49, 800, 49]), [899, 259])
  // どの行も同じ長さなら、折り返さないときの表の幅と同じ（1文字だけ次の行に残らない）。
  assert.deepEqual(rowNeeds([[29, 767, 49]], [49, 767, 49]), [866])
})

test('列の下限：折り返さない幅か160pxの小さいほう。合計が表の幅の7割を超えるときは、広い列からそろって下げる。40px より狭くしない', () => {
  assert.deepEqual(columnFloors([49, 120, 1600, 49], 700), [49, 120, 160, 49])
  assert.deepEqual(columnFloors([97, 400, 400, 500, 77, 900], 880), [97, 110.5, 110.5, 110.5, 77, 110.5])
  assert.deepEqual(columnFloors(Array(26).fill(49), 1041), Array(26).fill(40))
})

test('列の下限：列が1文字ずつ広くなっても、下限は1文字分より大きく動かない', () => {
  let before = null
  for (let w = 49; w <= 400; w += 14) {
    const floors = columnFloors([49, w, w, w, 1600], 661)
    if (before) assert.ok(floors.every((x, i) => Math.abs(x - before[i]) <= 43), `${w}：${before} → ${floors}`)
    before = floors
  }
})

test('割合：覚えた幅を割合として、合計を表全体の幅にそろえる。広げるときも縮めるときも同じ割合。40px より狭くしない', () => {
  assert.deepEqual(spreadTableWidths([100, 300], 800, [100, 300]), [200, 600])
  assert.deepEqual(spreadTableWidths([100, 300], 200, [100, 300]), [50, 150])
  assert.deepEqual(spreadTableWidths([60, 940], 500, [60, 940]), [40, 460])
  // 割り切れない分は一番広い列に足し、合計をそろえる。
  const widths = spreadTableWidths([101, 303, 77], 874, [1, 1, 1])
  assert.equal(total(widths), 874)
})

test('割合：幅を覚えていない列（足した列、見出しを直した列）は、折り返さない幅で数える。ただし覚えた列の平均まで', () => {
  assert.deepEqual(spreadTableWidths([100, null, 300], 900, [0, 50, 0]), [200, 100, 600])
  assert.deepEqual(spreadTableWidths([100, null, 300], 600, [0, 2000, 0]), [100, 200, 300])
})

// 狭い窓や左右に分けた枠で、縮めて見せている表の列を動かす（log-074 の 1A）。画面と同じく、縮めて見せる → 動かす → 割り戻して覚える → 広い枠で縮めて見せる。
const narrowDrag = (stored, room, col, dx, wide) => {
  const shown = fitTableWidths(stored, room)
  const next = dragTableWidths(shown, col, dx, room)
  const saved = restoreTableWidths(stored, shown, next, col)
  return { shown, next, saved, back: fitTableWidths(saved, wide) }
}
const total = (list) => list.reduce((a, b) => a + b, 0)

test('割り戻し：1310 で決めて 560 で1列広げ、1310 で開き直すと、決めた広さで出て、動かさなかった列は決めた幅のまま', () => {
  // 1310 の窓で本文の幅いっぱい（929px）に決めた表を、560 の窓（459px）で開く。
  const stored = [50, 661, 125, 93]
  const { shown, next, saved, back } = narrowDrag(stored, 459, 1, 10, 929)
  assert.ok(total(shown) <= 459)
  // 2列目を 10px 広げ、広げた分は右隣（3列目）から引いた。1列目と4列目は決めた幅のまま。
  assert.equal(next[1], shown[1] + 10)
  assert.equal(saved[0], 50)
  assert.equal(saved[3], 93)
  assert.ok(saved[1] > 661 && saved[2] < 125, String(saved))
  // 表全体の幅は変わらないので、1310 では縮めずに覚えた幅のまま出る。
  assert.equal(total(saved), total(stored))
  assert.deepEqual(back, saved)
  // 560 で縮め直しても、動かした2列は離す前とほぼ同じ幅で見える。
  const again = fitTableWidths(saved, 459)
  for (const i of [1, 2]) assert.ok(Math.abs(again[i] - next[i]) <= 2, `${again} / ${next}`)
})

test('割り戻し：40px で止めて見せている列を広げても、表全体の幅は変わらない', () => {
  const stored = [50, 661, 125, 93]
  const { next, saved, back } = narrowDrag(stored, 459, 0, 10, 929)
  assert.equal(saved[2], 125)
  assert.equal(saved[3], 93)
  assert.equal(total(saved), total(stored))
  assert.deepEqual(back, saved)
  // 1列目は 40px で止めて見せていた。割り戻した幅なら、560 で縮め直しても 40px に戻らない。
  const again = fitTableWidths(saved, 459)
  assert.ok(Math.abs(again[0] - next[0]) <= 3, `${again} / ${next}`)
})

test('割り戻し：1310 で決めて左右に分けた枠で1列狭め、分けるのをやめると、動かさなかった列は決めた幅のまま', () => {
  const stored = [50, 661, 125, 93]
  const { next, saved, back } = narrowDrag(stored, 411, 2, -15, 929)
  assert.equal(saved[0], 50)
  assert.equal(saved[1], 661)
  assert.equal(saved[3], 93)
  // 3列目は狭い枠で 15px 狭めた。縮めた割合で割り戻すので、決めた幅では 15px より多く狭くなる。
  assert.ok(saved[2] < 125 - 15 && saved[2] > 60, String(saved))
  assert.deepEqual(back, saved)
  const again = fitTableWidths(saved, 411)
  assert.ok(Math.abs(again[2] - next[2]) <= 2, `${again} / ${next}`)
})

test('割り戻し：縮めていない表、まだ幅を覚えていない表は、見えている幅のまま覚える。覚えていない列は見えている幅で覚える', () => {
  assert.deepEqual(restoreTableWidths([100, 200], [100, 200], [130, 200], 0), [130, 200])
  assert.deepEqual(restoreTableWidths([100, 200], [100, 200], [130, 170], 0), [130, 170])
  assert.deepEqual(restoreTableWidths(null, [51, 542, 283, 54], [51, 600, 225, 54], 1), [51, 600, 225, 54])
  // 縮めて見せている表（100 → 50）で、覚えていない列は見えている幅で覚える。
  assert.deepEqual(restoreTableWidths([100, null], [50, 60], [70, 60], 0), [140, 60])
})

test('割り戻し：表が使える幅まで広がり、そこから先は隣の列が縮んだときも、離す前に見えていた幅のまま覚える', () => {
  const stored = [100, 50, 300, 200]
  const next = dragTableWidths(stored, 2, 500, 1000)
  assert.deepEqual(next, [100, 50, 800, 50])
  assert.deepEqual(restoreTableWidths(stored, stored, next, 2), next)
})

test('割り戻し：割合として広げて見せている表で中の境目を動かすと、見えている幅をそのまま覚え、離したあとも同じ幅で見える', () => {
  // 狭い窓で覚えた幅（合計 460）を、広い窓の自動の幅（874）に広げて見せている。
  const stored = [45, 315, 100]
  const shown = spreadTableWidths(stored, 874, [0, 0, 0])
  const next = dragTableWidths(shown, 1, -120, total(shown), true)
  const saved = restoreTableWidths(stored, shown, next, 1, true)
  assert.deepEqual(saved, next)
  assert.deepEqual(spreadTableWidths(saved, 874, [0, 0, 0]), next)
})

test('つまみ：押しただけ、動かして元の場所に戻しただけのときは、幅を覚えない（0.1.19）', () => {
  const src = fs.readFileSync(new URL('../src/table-size.mjs', import.meta.url), 'utf8')
  const end = src.slice(src.indexOf('const end = () => {'), src.indexOf("node.addEventListener('pointermove', move)"))
  assert.ok(end.includes('if (widths.some((w, i) => w !== start[i])) {'))
  assert.ok(end.indexOf('widths.some(') < end.indexOf('save('))
  // 0px の動きと、上限で止まった動きは、並びは別でも値は同じ。
  assert.deepEqual(dragTableWidths([100, 200, 60], 2, 0, 800, false), [100, 200, 60])
  assert.deepEqual(dragTableWidths([100, 200, 60], 1, 0, 360, true), [100, 200, 60])
})

const LIMIT = tableWidthLimit('700px')
const shownFor = (over) => shownTableWidths({ total: null, columns: over.stored, space: 660, room: 1419, limit: LIMIT, ...over })

test('上限：本文の幅の1.25倍。「パネルいっぱい」（100%）では画面のほかに上限はない', () => {
  assert.equal(tableWidthLimit('700px'), 875)
  assert.equal(tableWidthLimit(' 900px'), 1125)
  assert.equal(tableWidthLimit('100%'), Infinity)
})

test('0.1.18 で決めた幅：上限までは決めた幅のまま。中身の長さ（折り返さない幅、自動の幅）が変わっても、表の幅は変わらない', () => {
  for (const stored of [[49, 80, 200], [100, 250], [40, 300], [300, 560]]) {
    for (const space of [200, 659, 660, 661, 662, 874]) {
      for (const long of [100, 3000]) assert.deepEqual(shownFor({ stored, space, columns: [49, long, 49].slice(0, stored.length) }), stored)
    }
  }
})

test('0.1.18 で決めた幅：上限より広い表は、上限まで同じ割合で縮める。0.1.19 で右端を決めた表は縮めない。どちらも画面は超えない', () => {
  const stored = [80, 200, 950, 170]
  const shown = shownFor({ stored })
  assert.ok(total(shown) <= 874 && total(shown) >= 870, String(shown))
  assert.deepEqual(shownFor({ stored, limit: tableWidthLimit('100%') }), stored)
  assert.deepEqual(shownFor({ stored, total: 'fixed' }), stored)
  for (const kind of [null, 'fixed']) assert.ok(total(shownFor({ stored, total: kind, room: 459 })) <= 459)
})

test('0.1.18 で決めた幅：画面を1pxずつ狭めても、決めた幅から滑らかに狭くなる', () => {
  let before = null
  for (let room = 1419; room >= 300; room -= 1) {
    const now = total(shownFor({ stored: [300, 600], room }))
    if (before !== null) assert.ok(now <= before + 1 && now >= before - 3, `${room}：${before} → ${now}`)
    before = now
  }
})

const dropped = (over) => droppedTableWidths({ stored: null, total: null, shown: [100, 200, 300], next: [130, 170, 300], col: 0, long: false, limit: LIMIT, ...over })

test('離したとき：右端と、本文の幅に収まる表の境目は、全体の幅も決めたことにする。長い表の中の境目は割合だけ。前に決めた印は変えない', () => {
  assert.deepEqual(dropped({}), { widths: [130, 170, 300], total: 'fixed' })
  assert.deepEqual(dropped({ long: true }), { widths: [130, 170, 300], total: 'auto' })
  for (const long of [true, false]) {
    for (const before of [null, 'auto', 'fixed']) {
      const stored = before && [100, 200, 300]
      assert.equal(dropped({ long, stored, total: before, next: [100, 200, 350], col: 2 }).total, 'fixed')
      if (before) assert.equal(dropped({ long, stored, total: before }).total, before)
    }
  }
  // 割合で見せている表の右端を動かしたら、見えている幅で決める。
  assert.deepEqual(dropped({ stored: [50, 100, 150], total: 'auto', next: [100, 200, 350], col: 2 }).widths, [100, 200, 350])
  assert.deepEqual(dropped({ stored: [200, 400, 600], total: 'auto', next: [100, 200, 280], col: 2 }).widths, [100, 200, 280])
})

test('離したとき：0.1.18 で決めた表を動かしても、離す前と同じ幅で見える。長い表は印のないまま、収まる表は全体の幅も決めたことになる', () => {
  for (const stored of [[49, 80, 200], [100, 250, 650], [300, 600, 500]]) {
    const shown = shownFor({ stored })
    for (const [col, dx, long] of [[0, 30, true], [1, -35, true], [0, 60, false], [1, -35, false], [2, 120, false], [2, 120, true]]) {
      const next = dragTableWidths(shown, col, dx, long && col < 2 ? total(shown) : 1419, long && col < 2)
      const kept = dropped({ stored, shown, next, col, long })
      assert.equal(kept.total, long && col < 2 ? null : 'fixed')
      const again = shownFor({ stored: kept.widths, total: kept.total })
      assert.ok(again.every((w, i) => Math.abs(w - next[i]) <= 3), `${stored}：${next} → ${again}`)
    }
  }
  // 上限で縮めて見せている長い表は、ワイドにすると広がる割合を残す。
  const shown = shownFor({ stored: [300, 600, 500] })
  const kept = dropped({ stored: [300, 600, 500], shown, next: dragTableWidths(shown, 0, 30, total(shown), true), long: true })
  assert.ok(Math.abs(total(shownFor({ ...kept, stored: kept.widths, limit: tableWidthLimit('900px') })) - 1124) <= 3)
})

test('離したとき：幅を覚えていない列のある表も、離す前と同じ幅で見える', () => {
  const stored = [700, 700, null]
  const shown = [417, 417, 60]
  const next = [447, 387, 60]
  assert.deepEqual(dropped({ stored, shown, next, long: true }), { widths: next, total: null })
  assert.deepEqual(dropped({ stored, shown, next, long: true, total: 'auto' }), { widths: next, total: 'auto' })
})

test('離したとき：割合だけの表は、広げて見せていても、細くした列が離したときに太く戻らない', () => {
  for (const [stored, space, col, dx] of [[[40, 300], 874, 0, -62], [[49, 107, 254, 49], 874, 0, -45], [[49, 107, 254, 49], 874, 2, -300], [[60, 50, 90, 900, 260, 110], 460, 3, -20], [[60, 50, 90, 900, 260, 110], 460, 0, 30], [[60, 900, 50, 260], 460, 1, -30]]) {
    const shown = spreadTableWidths(stored, space, stored)
    const next = dragTableWidths(shown, col, dx, total(shown), true)
    const kept = droppedTableWidths({ stored, total: 'auto', shown, next, col, long: true, limit: LIMIT })
    const again = spreadTableWidths(kept.widths, space, stored)
    assert.ok(again.every((w, i) => Math.abs(w - next[i]) <= 2), `${stored}：${next} → ${again}`)
    assert.ok(kept.widths.every((w) => w >= 40))
  }
})

test('離したとき：割合だけの表を狭い画面で動かしても、40px で止めて見せていた、動かしていない列の割合は変わらない', () => {
  const stored = [60, 50, 90, 900, 260, 110]
  const shown = spreadTableWidths(stored, 460, stored)
  const { widths } = droppedTableWidths({ stored, total: 'auto', shown, next: dragTableWidths(shown, 3, -20, 460, true), col: 3, long: true, limit: LIMIT })
  for (const i of [0, 1, 2, 5]) assert.equal(widths[i], stored[i])
  const [wide, before] = [spreadTableWidths(widths, 874, stored), spreadTableWidths(stored, 874, stored)]
  for (const i of [0, 1, 2, 5]) assert.ok(Math.abs(wide[i] - before[i]) <= 2, `${before} → ${wide}`)
})

test('見出しよりマスの多い行：いちばんマスの多い行で列を測り、行ごとに要る幅も自動の幅も数になる', () => {
  const rows = [{ cells: [1, 2] }, { cells: [1, 2, 3] }, { cells: [1, 2, 3] }, { cells: [1] }]
  assert.equal(longestRow(rows), rows[1])
  const needs = rowNeeds([[40, 49, 1284], [40, 44]], [40, 49, 1284])
  assert.deepEqual(needs, [1374, 90])
  assert.equal(auto({ natural: 1374, columns: [40, 49, 1284], needs }), 768)
})

test('見出しよりマスの多い行：見出しのある列は覚えた幅のまま、残りを見出しのない列に渡す。合計は自動の幅と画面を超えない', () => {
  for (const kind of ['auto', 'fixed', null]) {
    assert.deepEqual(shownFor({ stored: [49, 40], total: kind, columns: [40, 49, 1284], space: 768 }), [49, 40, 679])
    // 見出しのない列も、折り返さないときの幅より広げない。
    assert.deepEqual(shownFor({ stored: [49, 40], total: kind, columns: [40, 49, 60.4], space: 768 }), [49, 40, 61])
    const narrow = shownFor({ stored: [49, 700], total: kind, columns: [49, 900, 300, 49], space: 460, room: 459 })
    assert.ok(total(narrow) <= 460 && narrow.length === 4 && narrow.every((w) => w >= 40), String(narrow))
  }
})

test('つなぎ方：画面の表の部品は、見せる幅も離したときに覚える幅も table-widths.mjs で決める', () => {
  const src = fs.readFileSync(new URL('../src/table-size.mjs', import.meta.url), 'utf8')
  assert.ok(src.includes('applyColumnWidths(table, shownTableWidths({ stored: wrap.noteWidths, total: wrap.noteTotal, columns: auto.columns, space: width - 1, room: wrap.noteRoom, limit: wrap.noteLimit }))'))
  assert.ok(src.includes('droppedTableWidths({ stored: wrap.noteWidths, total: wrap.noteTotal, shown: start, next: widths, col, long: wrap.noteLong, limit: wrap.noteLimit, columns, room: wrap.noteTotal === \'auto\' ? start.reduce((a, w) => a + w, 0) : wrap.noteRoom })'))
  assert.ok(src.includes('save(kept.widths, kept.total)'))
  assert.ok(src.includes('mendTableWidths(dragTableWidths(start, col, e.clientX - x0, room, inner), columns, most, col)'))
  // パネルいっぱいの表示は、幅を動かした表でも、短い列の下限を窓の幅から決める。
  assert.ok(src.includes('columnFloors(columns, '))
  assert.ok(src.includes('const columns = [...longestRow([...table.rows]).cells]'))
})

test('表全体の幅：割合だけか、右端で決めたかを一緒に覚える。0.1.18 の覚えには印がない。知らない印は断る', () => {
  const key = K(0, A)
  assert.equal(tableTotalFor(rememberTableWidths([], key, [100, 300]), key), null)
  assert.equal(tableTotalFor(rememberTableWidths([], key, [100, 300], null, 'fixed'), key), 'fixed')
  const twice = rememberTableWidths(rememberTableWidths([], key, [100, 300], null, 'fixed'), key, [90, 310], null, 'auto')
  assert.equal(tableTotalFor(twice, key), 'auto')
  assert.equal(tableTotalFor([], key), null)
  const body = { index: 0, nth: 0, head: A, widths: [100, 300] }
  for (const value of ['auto', 'fixed', null]) assert.equal(checkTableWidths({ ...body, total: value }), true)
  for (const value of ['wide', 1, {}]) assert.equal(checkTableWidths({ ...body, total: value }), false)
  const dir = makeTempDir('table-widths-')
  writeTableWidths(dir, 'a.md', { ...body, total: 'fixed' })
  assert.equal(readTableWidths(dir, 'a.md')[0].total, 'fixed')
})

test('形の確かめ：番号・何番目か・見出し・幅の数と範囲・前の覚えの形が合わないものは断る', () => {
  assert.equal(checkTableWidths({ index: 0, nth: 0, head: A, widths: [100, 300] }), true)
  assert.equal(checkTableWidths({ index: 0, nth: 1, head: A, widths: [100, null], from: { head: B, nth: 0 } }), true)
  assert.equal(checkTableWidths({ index: 0, nth: 0, head: A, widths: null }), true)
  for (const bad of [
    { index: -1, nth: 0, head: A, widths: null },
    { index: 1.5, nth: 0, head: A, widths: null },
    { index: 0, head: A, widths: null },
    { index: 0, nth: -1, head: A, widths: null },
    { index: 0, nth: 0, head: [], widths: null },
    { index: 0, nth: 0, head: [1, 2], widths: null },
    { index: 0, nth: 0, head: A, widths: [100] },
    { index: 0, nth: 0, head: A, widths: [39, 100] },
    { index: 0, nth: 0, head: A, widths: [100, 4001] },
    { index: 0, nth: 0, head: A, widths: ['100', 100] },
    { index: 0, nth: 0, head: A, widths: null, from: { head: 'x', nth: 0 } },
    { index: 0, nth: 0, head: A, widths: null, from: 3 },
    { index: 0, nth: 0, head: A },
    {},
  ]) assert.equal(checkTableWidths(bad), false, JSON.stringify(bad))
})

const E = (widths) => ({ index: 0, nth: 0, head: A, widths })

test('ファイル：ノートごとに覚え、濁点の形（NFC と NFD）の違いは同じノートにする', () => {
  const dir = makeTempDir('table-widths-')
  const nfc = 'メモ/ガイド.md'.normalize('NFC')
  writeTableWidths(dir, nfc.normalize('NFD'), E([100, 300]))
  assert.deepEqual(readTableWidths(dir, nfc), [E([100, 300])])
  writeTableWidths(dir, nfc, E(null))
  assert.deepEqual(readTableWidths(dir, nfc), [])
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'table-widths.json'), 'utf8')).notes, {})
})

test('ファイル：壊れているときは空として読み、書くときは書き直さずに断る（appearance.json と同じ。中身を黙って消さない）', () => {
  const dir = makeTempDir('table-widths-')
  for (const broken of ['{broken', '[1]', '{"notes":[1]}']) {
    fs.writeFileSync(path.join(dir, 'table-widths.json'), broken)
    assert.deepEqual(readTableWidths(dir, 'a.md'), [])
    assert.equal(writeTableWidths(dir, 'a.md', E([100, 300])), null)
    moveTableWidths(dir, 'a.md', 'b.md')
    assert.equal(fs.readFileSync(path.join(dir, 'table-widths.json'), 'utf8'), broken)
  }
})

test('ファイル：覚えるノートは上限まで。古く変えたノートから外す', () => {
  const dir = makeTempDir('table-widths-')
  const notes = {}
  for (let i = 0; i < TABLE_WIDTH_NOTES_MAX; i += 1) notes[`n${i}.md`] = [E([100, 100])]
  fs.writeFileSync(path.join(dir, 'table-widths.json'), JSON.stringify({ notes }))
  writeTableWidths(dir, 'n0.md', E([120, 100]))
  writeTableWidths(dir, 'new.md', E([100, 100]))
  const kept = JSON.parse(fs.readFileSync(path.join(dir, 'table-widths.json'), 'utf8')).notes
  assert.equal(Object.keys(kept).length, TABLE_WIDTH_NOTES_MAX)
  assert.ok(kept['n0.md'] && kept['new.md'] && !kept['n1.md'])
})

test('名前を変えたとき：ノートとフォルダーの名前を変えると、覚えた幅も新しいパスへ移る', () => {
  const dir = makeTempDir('table-widths-')
  const entry = E([100, 300])
  writeTableWidths(dir, 'a.md', entry)
  writeTableWidths(dir, 'f/b.md', entry)
  writeTableWidths(dir, 'fx/c.md', entry)
  moveTableWidths(dir, 'a.md', 'z.md')
  moveTableWidths(dir, 'f', 'g/h')
  assert.deepEqual(readTableWidths(dir, 'a.md'), [])
  assert.deepEqual(readTableWidths(dir, 'z.md'), [entry])
  assert.deepEqual(readTableWidths(dir, 'g/h/b.md'), [entry])
  // 名前の頭が同じだけの別のフォルダーは動かさない。
  assert.deepEqual(readTableWidths(dir, 'fx/c.md'), [entry])
})

async function start(root, vaultDir) {
  const stateDir = path.dirname(vaultDir)
  const app = createApp({ root, port: 0, backupDir: path.join(stateDir, 'backups'), stateDir, vaultDir, noToken: true })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  const call = (method, url, body) => fetch(`${base}${url}`, {
    method,
    headers: { 'x-note-editor': '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  }).then(async (res) => ({ status: res.status, json: await res.json() }))
  const stop = () => new Promise((resolve) => {
    server.closeAllConnections()
    server.close(resolve)
  })
  return { call, stop }
}

test('API：PUT で1つの表の分を覚え、ノートを読む答えに一緒に返す。名前を変えると付いてくる。.md は書き換えない', async () => {
  const root = fs.realpathSync(makeTempDir('table-widths-root-'))
  const text = '| 名前 | 説明 |\n| --- | --- |\n| a | b |\n'
  fs.writeFileSync(path.join(root, 'a.md'), text)
  const vaultDir = path.join(makeTempDir('table-widths-state-'), 'vaults', 'v1')
  const server = await start(root, vaultDir)
  try {
    assert.deepEqual((await server.call('GET', '/api/note?path=a.md')).json.tableWidths, [])
    const put = await server.call('PUT', '/api/table-widths', { path: 'a.md', index: 0, nth: 0, head: A, widths: [100, 300] })
    assert.equal(put.status, 200)
    assert.deepEqual(put.json.tableWidths, [{ index: 0, nth: 0, head: A, widths: [100, 300] }])
    assert.deepEqual((await server.call('GET', '/api/note?path=a.md')).json.tableWidths, [{ index: 0, nth: 0, head: A, widths: [100, 300] }])
    assert.equal(fs.readFileSync(path.join(root, 'a.md'), 'utf8'), text)
    for (const bad of [{ path: '../x.md', index: 0, nth: 0, head: A, widths: null }, { path: 'a.txt', index: 0, nth: 0, head: A, widths: null }, { path: 'a.md', index: 0, nth: 0, head: A, widths: [1, 2] }, { path: 'a.md' }]) {
      assert.equal((await server.call('PUT', '/api/table-widths', bad)).status, 400, JSON.stringify(bad))
    }
    assert.equal((await server.call('PUT', '/api/table-widths', '{broken')).status, 400)
    assert.equal((await server.call('POST', '/api/move', { from: 'a.md', to: 'b.md' })).status, 200)
    assert.deepEqual((await server.call('GET', '/api/note?path=b.md')).json.tableWidths, [{ index: 0, nth: 0, head: A, widths: [100, 300] }])
    // 覚えるファイルが壊れているときは 409 で断り、ファイルはそのまま。
    const file = path.join(vaultDir, 'table-widths.json')
    fs.writeFileSync(file, '{broken')
    const refused = await server.call('PUT', '/api/table-widths', { path: 'b.md', index: 0, nth: 0, head: A, widths: [100, 200] })
    assert.equal(refused.status, 409)
    assert.match(refused.json.errors[0], /table-widths\.json/)
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken')
  } finally {
    await server.stop()
  }
})

// Windows のスクロールバーは 15px の場所を取る。表が縦に伸びて出たときや、出ていない窓で決めた幅を見せるときに、日付などの短い列を折らない。
const SCROLLBAR = { columns: [107.3, 700, 49.2, 93.1, 400] }
test('使える幅がスクロールバー1本分だけ足りないときは、折り返している一番広い列から引き、短い列は縮めない', () => {
  const stored = [122, 107, 140, 94, 152]
  for (const total of ['fixed', 'auto']) {
    const shown = shownTableWidths({ stored, total, columns: SCROLLBAR.columns, space: 600, room: 600, limit: 875 })
    assert.equal(shown.reduce((a, w) => a + w, 0), 600)
    assert.equal(shown[3], 94)
    assert.equal(shown[2], 140)
    assert.equal(shown[0], 122)
  }
})
test('0.1.19 までに 1px 足りない幅で覚えた列は、使える幅が 15px 減った窓で開いても折れない幅になる', () => {
  const shown = shownTableWidths({ stored: [121, 105, 49, 93, 247], total: 'fixed', columns: SCROLLBAR.columns, space: 600, room: 600, limit: 875 })
  assert.ok(shown[2] >= 49.2 && shown[3] >= 93.1, shown.join(' '))
  assert.ok(shown.reduce((a, w) => a + w, 0) <= 600)
})
test('使える幅を 1px ずつ減らすと、足りない分が 20px を超えるところだけ、一番広い列が 20px まで動く。ほかでは跳ばない', () => {
  const stored = [122, 107, 140, 94, 152]
  const at = (room) => shownTableWidths({ stored, total: 'fixed', columns: SCROLLBAR.columns, space: room, room, limit: 875 })
  for (let room = 639; room >= 300; room--) {
    const moved = Math.max(...at(room).map((w, i) => Math.abs(w - at(room + 1)[i])))
    assert.ok(moved <= (room === 615 - 21 ? 20 : 3), `${room}: ${at(room + 1).join(' ')} → ${at(room).join(' ')}`)
  }
})
test('スクロールバー1本分だけ縮めて見せている表で列を動かしても、離したときに跳ばない', () => {
  const stored = [122, 107, 140, 94, 152]
  const at = (widths, total) => shownTableWidths({ stored: widths, total, columns: SCROLLBAR.columns, space: 600, room: 600, limit: 875 })
  for (const total of ['fixed', 'auto']) for (const [col, dx] of [[0, 15], [0, -15], [2, -30], [3, 20]]) {
    const shown = at(stored, total)
    const next = dragTableWidths(shown, col, dx, 600, total === 'auto')
    const dropped = droppedTableWidths({ stored, total, shown, next, col, long: true, limit: 875, columns: SCROLLBAR.columns, room: 600 })
    const after = at(dropped.widths, dropped.total)
    for (const i of after.keys()) assert.ok(Math.abs(after[i] - next[i]) <= 2, `${total} ${col} ${dx}: ${next.join(' ')} → ${after.join(' ')}`)
  }
})
test('使える幅が 20px を超えて足りない枠では、どの列を繰り返し動かしても、離したときに跳ばず、広げて狭めると覚えが元に戻る', () => {
  const at = (stored, total) => shownTableWidths({ stored, total, columns: SCROLLBAR.columns, space: 500, room: 500, limit: 875 })
  assert.ok(at([122, 107, 140, 94, 152], 'fixed')[2] < 120, '短い列も同じ割合で縮む')
  for (const total of ['fixed', 'auto']) for (const col of [0, 1, 2, 3]) {
    const first = [122, 107, 140, 94, 152]
    let stored = first
    for (const dx of [12, 12, -12, -12]) {
      const shown = at(stored, total)
      const next = dragTableWidths(shown, col, dx, 500, true)
      stored = droppedTableWidths({ stored, total, shown, next, col, long: true, limit: 875, columns: SCROLLBAR.columns, room: 500 }).widths
      const after = at(stored, total)
      for (const i of after.keys()) assert.ok(Math.abs(after[i] - next[i]) <= 3, `${total} ${col} ${dx}: ${next.join(' ')} → ${after.join(' ')}`)
    }
    for (const i of stored.keys()) assert.ok(Math.abs(stored[i] - first[i]) <= 8, `${total} ${col}: ${stored.join(' ')}`)
  }
})
