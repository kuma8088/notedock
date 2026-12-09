// 目次の列の下の「バックリンク」の欄（0.1.11。A-004 log-038 の5番）。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { outlineLinksView } from '../src/outline-links.mjs'

const links = (path, notes, truncated = false) => ({ path, notes, truncated })

test('ノートがないとき・「関連」の欄が出ているタスクのノートでは、欄を出さない', () => {
  assert.equal(outlineLinksView(null), null)
  assert.equal(outlineLinksView(''), null)
  assert.equal(outlineLinksView('Tasks/a.md', { links: links('Tasks/a.md', ['b.md']), related: true }), null)
})

test('今のノートの返事がまだなければ「読み込み中」。前のノートの一覧は出さない', () => {
  const view = outlineLinksView('b.md', { links: links('a.md', ['x.md']) })
  assert.deepEqual(view, { state: 'loading', notes: [], truncated: false })
})

test('今のノートを読めなかったときは「読めませんでした」。ほかのノートの失敗は見ない', () => {
  assert.equal(outlineLinksView('a.md', { failed: 'A.md' }).state, 'failed')
  assert.equal(outlineLinksView('a.md', { failed: 'b.md' }).state, 'loading')
})

test('0件のときは空の一覧', () => {
  assert.deepEqual(outlineLinksView('a.md', { links: links('a.md', []) }), { state: 'ok', notes: [], truncated: false })
})

test('名前の逆順に並べ（日付のノートは新しい日が上）、自分と重なりを外す', () => {
  const view = outlineLinksView('Notes/Alpha.md', {
    links: links('notes/alpha.md', ['Journal/2026/Daily/2026-12-01.md', 'Notes/Alpha.md', 'Beta.md', 'Journal/2026/Daily/2026-12-08.md', 'beta.md']),
  })
  assert.equal(view.state, 'ok')
  assert.deepEqual(view.notes.map((n) => n.path), ['Beta.md', 'Journal/2026/Daily/2026-12-08.md', 'Journal/2026/Daily/2026-12-01.md'])
  assert.deepEqual(view.notes.map((n) => n.label), ['Beta', '2026-12-08', '2026-12-01'])
})

test('同じ名前のノートが並ぶときだけ、フォルダーを添える', () => {
  const view = outlineLinksView('x.md', { links: links('x.md', ['a/Memo.md', 'b/Memo.md', 'Memo2.md', 'Memo.md']) })
  const folders = Object.fromEntries(view.notes.map((n) => [n.path, n.folder]))
  assert.deepEqual(folders, { 'a/Memo.md': 'a', 'b/Memo.md': 'b', 'Memo.md': '', 'Memo2.md': null })
})

test('全部のノートを調べていないときは truncated を渡す', () => {
  assert.equal(outlineLinksView('a.md', { links: links('a.md', ['b.md'], true) }).truncated, true)
  assert.equal(outlineLinksView('a.md', { links: links('a.md', ['b.md']) }).truncated, false)
})

test('50件を超えても全部出す', () => {
  const many = Array.from({ length: 60 }, (_, i) => `n/${String(i).padStart(2, '0')}.md`)
  assert.equal(outlineLinksView('a.md', { links: links('a.md', many) }).notes.length, 60)
})

// main.mjs は DOM と結び付いていて読み込めないので、配線はソースから確かめる。
const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8')
const body = (name) => {
  const at = main.indexOf(`function ${name}(`)
  assert.ok(at > 0, name)
  return main.slice(at, main.indexOf('\n}\n', at))
}

test('配線：保存・60秒ごとの読み直しで欄も問い合わせ、打つたびの描き直しでは目次のノートが変わったときだけ問い合わせる', () => {
  assert.match(body('refreshTasks'), /refreshOutlineLinks\(\)/)
  assert.match(body('renderOutline'), /outlinePath\(\) !== outlineLinksFor\) refreshOutlineLinks\(\)/)
  assert.match(body('toggleOutline'), /outlineLinksFor = null\s+renderOutline\(\)/)
})

test('配線：右の枠は「関連」の欄が出ているかを知らせ、左はそれで欄を出すかを決める', () => {
  assert.match(body('postOpened'), /related: relatedInBody\(\)/)
  assert.match(main, /rightState\.related = data\.related === true/)
  assert.match(body('drawOutlineLinks'), /right \? rightState\.related : relatedInBody\(\)/)
})

test('配線：ソースの表示では「関連」の欄が本文に出ないので、目次の下に出す。表示を切り替えたら出し直す', () => {
  assert.match(main, /const relatedInBody = \(\) => Boolean\(view && mode !== 'source' && relatedNow\(\)\)/)
  assert.match(body('applyMode'), /if \(PANE === 'right'\) \{\n\s+if \(view && currentPath\) postOpened\(\)\n\s+\} else \{\n\s+drawOutlineLinks\(\)/)
})

test('配線：見出しの描き直しはバックリンクの欄を消さない（入れ物を分ける）', () => {
  assert.match(html, /<aside id="outline"[^>]*><div id="outline-heads"><\/div><section id="outline-links" hidden><\/section><\/aside>/)
  assert.doesNotMatch(body('renderOutline'), /box\.replaceChildren|box\.append/)
})
