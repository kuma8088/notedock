import assert from 'node:assert/strict'
import { test } from 'node:test'

import { dragPair, layoutHeights, mergeSplit, parseSplit, sharesFor, sharesFromSizes } from '../src/side-split.mjs'

const near = (actual, expected, eps = 1e-6) => {
  for (const key of Object.keys(expected)) assert.ok(Math.abs(actual[key] - expected[key]) < eps, `${key}: ${actual[key]} ≠ ${expected[key]}`)
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort())
}

test('parseSplit：正しい値はそのまま、知らない欄の名前は捨てる', () => {
  assert.deepEqual(parseSplit({ tasks: 0.3, files: 0.7 }), { tasks: 0.3, files: 0.7 })
  assert.deepEqual(parseSplit({ tasks: 0.3, files: 0.7, calendar: 5 }), { tasks: 0.3, files: 0.7 })
})

test('parseSplit：壊れた保存の値は null（今までどおりの高さ）', () => {
  for (const raw of [null, undefined, 1, 'x', [], [0.5, 0.5], {}, { tasks: 1 }, { tasks: 0.5, files: 0 }, { tasks: -1, files: 1 },
    { tasks: '0.5', files: 0.5 }, { tasks: NaN, files: 1 }, { tasks: Infinity, files: 1 }, { tasks: 1e9, files: 1 }, { tasks: 0.5, files: null }]) {
    assert.equal(parseSplit(raw), null, JSON.stringify(raw))
  }
})

test('sharesFor：出ている欄が1つ以下、覚えた値がないときは null', () => {
  assert.equal(sharesFor(null, ['tasks', 'files']), null)
  assert.equal(sharesFor({ tasks: 0.4, files: 0.6 }, ['files']), null)
  assert.equal(sharesFor({ tasks: 0.4, files: 0.6 }, []), null)
})

test('sharesFor：出ている欄のあいだで割合を分け直す（隠した欄の分は、残りの欄の割合のまま広がる）', () => {
  const saved = { tasks: 0.2, tags: 0.3, files: 0.5 }
  near(sharesFor(saved, ['tasks', 'tags', 'files']), { tasks: 0.2, tags: 0.3, files: 0.5 })
  near(sharesFor(saved, ['tasks', 'files']), { tasks: 0.2 / 0.7, files: 0.5 / 0.7 })
  near(sharesFor(saved, ['tags', 'files']), { tags: 0.3 / 0.8, files: 0.5 / 0.8 })
})

test('sharesFor：割合を持たない欄を出したときは、ほかの欄の平均を当てる。隠すと前の割合に戻る', () => {
  const saved = { tasks: 0.25, files: 0.75 }
  const three = sharesFor(saved, ['tasks', 'tags', 'files'])
  near(three, { tasks: 0.25 / 1.5, tags: 0.5 / 1.5, files: 0.75 / 1.5 })
  // tasks と files の比は変わらない
  assert.ok(Math.abs(three.tasks / three.files - 1 / 3) < 1e-9)
  near(sharesFor(saved, ['tasks', 'files']), { tasks: 0.25, files: 0.75 })
})

test('dragPair：上下の欄の高さだけを入れ替え、合計は変えない', () => {
  const sizes = { tasks: 100, tags: 80, files: 200 }
  const mins = { tasks: 30, tags: 30, files: 40 }
  const next = dragPair(sizes, mins, 'tags', 'files', 50)
  assert.deepEqual(next, { tasks: 100, tags: 130, files: 150 })
  assert.equal(next.tags + next.files, sizes.tags + sizes.files)
  assert.deepEqual(dragPair(sizes, mins, 'tasks', 'tags', -20), { tasks: 80, tags: 100, files: 200 })
})

test('dragPair：見出しだけの高さで止まる（上にも下にも）', () => {
  const sizes = { tasks: 100, files: 200 }
  const mins = { tasks: 30, files: 40 }
  assert.deepEqual(dragPair(sizes, mins, 'tasks', 'files', -500), { tasks: 30, files: 270 })
  assert.deepEqual(dragPair(sizes, mins, 'tasks', 'files', 500), { tasks: 260, files: 40 })
  // 合計が両方の最小に足りないときは動かさない
  assert.deepEqual(dragPair({ tasks: 30, files: 30 }, mins, 'tasks', 'files', 10), { tasks: 30, files: 30 })
  // おかしな delta では動かさない
  assert.deepEqual(dragPair(sizes, mins, 'tasks', 'files', NaN), sizes)
})

test('sharesFromSizes：余白と線を除いた高さの割合。見出しだけまで縮めた欄も正の値を残す', () => {
  near(sharesFromSizes({ tasks: 116, files: 316 }, { tasks: 16, files: 16 }), { tasks: 1 / 4, files: 3 / 4 })
  const s = sharesFromSizes({ tasks: 16, files: 316 }, { tasks: 16, files: 16 })
  assert.ok(s.tasks > 0 && s.tasks < 1e-3)
  assert.equal(sharesFromSizes({ tasks: 10, files: 10 }, { tasks: 16, files: 16 }), null)
})

test('mergeSplit：隠している欄の値を残し、出ている欄の合計を前と同じに保つ', () => {
  const saved = { tasks: 0.2, tags: 0.3, files: 0.5 }
  // タグを隠したまま、タスクとファイルの一覧を半分ずつにした
  const merged = mergeSplit(saved, { tasks: 0.5, files: 0.5 })
  near(merged, { tasks: 0.35, tags: 0.3, files: 0.35 })
  // タグをもう一度出すと、タグは前の割合
  near(sharesFor(merged, ['tasks', 'tags', 'files']), { tasks: 0.35, tags: 0.3, files: 0.35 })
  // 初めてのドラッグ（覚えた値がない）
  near(mergeSplit(null, { tasks: 0.4, files: 0.6 }), { tasks: 0.4, files: 0.6 })
  // 保存した値は parseSplit を通る
  assert.deepEqual(parseSplit(merged), merged)
})

test('mergeSplit：割合を持たない欄を出してからドラッグしたときは、その欄の値も覚える', () => {
  const saved = { tasks: 0.25, files: 0.75 }
  const shown = sharesFor(saved, ['tasks', 'tags', 'files'])
  const merged = mergeSplit(saved, shown)
  near(merged, { tasks: 0.25 / 1.5, tags: 0.5 / 1.5, files: 0.75 / 1.5 })
})

test('ドラッグしてから覚えて読み直すと、同じ高さになる（測った高さ → 割合 → 同じ部屋で並べ直す）', () => {
  const fixed = { tasks: 17, tags: 17, files: 16 }
  const mins = { tasks: 35, tags: 35, files: 39 }
  const sizes = dragPair({ tasks: 85, tags: 85, files: 146 }, mins, 'tags', 'files', 40)
  const saved = parseSplit(JSON.parse(JSON.stringify(mergeSplit(null, sharesFromSizes(sizes, fixed)))))
  const shares = sharesFor(saved, ['tasks', 'tags', 'files'])
  const room = sizes.tasks + sizes.tags + sizes.files - 17 - 17 - 16
  const got = layoutHeights(shares, room, {})
  assert.ok(Math.abs(got.tasks + 17 - sizes.tasks) < 0.01)
  assert.ok(Math.abs(got.tags + 17 - sizes.tags) < 0.01)
  assert.ok(Math.abs(got.files + 16 - sizes.files) < 0.01)
})

test('layoutHeights：窓の大きさが変わっても、欄どうしの割合を保つ', () => {
  const shares = { tasks: 0.2, tags: 0.3, files: 0.5 }
  for (const room of [300, 450, 900]) {
    const h = layoutHeights(shares, room)
    assert.ok(Math.abs(h.tasks / h.files - 0.4) < 1e-9)
    assert.ok(Math.abs(h.tags / h.files - 0.6) < 1e-9)
    assert.ok(Math.abs(h.tasks + h.tags + h.files - room) < 1e-9)
  }
})

test('layoutHeights：低い窓では、最小に当たった欄で止め、残りをほかの欄で分ける', () => {
  const h = layoutHeights({ tasks: 0.1, files: 0.9 }, 200, { tasks: 40, files: 10 })
  assert.equal(h.tasks, 40)
  assert.equal(h.files, 160)
  // どの欄も最小に足りないほど低いときは、全部最小
  assert.deepEqual(layoutHeights({ tasks: 0.5, files: 0.5 }, 20, { tasks: 30, files: 30 }), { tasks: 30, files: 30 })
})
