// 表の列の幅（0.1.18。A-004 log-071 の 1A・2A、log-073 の 1B）。覚えた幅をどの表のどの列に当てるか、枠に収める計算、
// サーバーのファイルの読み書き、名前を変えたときの付け替え。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { TABLE_WIDTH_NOTES_MAX, moveTableWidths, readTableWidths, writeTableWidths } from '../server/table-widths.mjs'
import { tableHead } from '../src/table-model.mjs'
import { TABLE_ENTRIES_MAX, checkTableWidths, dragTableWidths, fitTableWidths, pickTableEntry, rememberTableWidths, restoreTableWidths, tableKey, tableWidthsFor } from '../src/table-widths.mjs'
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

test('見分け：見出しの文字を1つ直したら、その列だけ元の幅。2列の表は両方元の幅。直したあと幅を変えると前の覚えと入れ替わる', () => {
  const C3 = ['名前', '説明', '状態']
  let saved = save([], [{ head: C3 }], 0, [100, 300, 60])
  const edited = [{ head: ['名前', '中身', '状態'] }]
  assert.deepEqual(lookup(saved, edited, 0), [100, null, 60])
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

test('割り戻し：つまみを離したときは、見えている幅ではなく割り戻した幅を覚える', () => {
  const src = fs.readFileSync(new URL('../src/table-size.mjs', import.meta.url), 'utf8')
  assert.ok(src.includes('save(restoreTableWidths(wrap.noteWidths, start, widths, col))'))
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
