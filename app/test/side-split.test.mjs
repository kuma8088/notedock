import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { CHAT_ROOM_MIN, chatDragWidth, chatFoldAtStart, chatSideWidth, dragCascade, dragPair, layoutHeights, mergeSplit, parseSplit, sharesFor, sharesFromSizes, splitRange } from '../src/side-split.mjs'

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

test('時間割：割合を覚えるまでは割合に入れない（0.1.6 までに覚えた割合を持つ人の時間割の高さを変えない）', () => {
  // 時間割の値のない保存の値。時間割は外し、残りの欄で分ける
  near(sharesFor({ tasks: 0.25, files: 0.75 }, ['timeline', 'tasks', 'files']), { tasks: 0.25, files: 0.75 })
  // 時間割と、もう1つの欄だけのときは、今までどおり（null）
  assert.equal(sharesFor({ tasks: 0.25, files: 0.75 }, ['timeline', 'tasks']), null)
  // 時間割の値を覚えたあとは、ほかの欄と同じく割合に入れる
  near(sharesFor({ timeline: 0.5, tasks: 0.25, files: 0.25 }, ['timeline', 'tasks', 'files']), { timeline: 0.5, tasks: 0.25, files: 0.25 })
  near(sharesFor({ timeline: 0.6, files: 0.4 }, ['timeline', 'tasks', 'files']), { timeline: 0.6 / 1.5, tasks: 0.5 / 1.5, files: 0.4 / 1.5 })
  // 保存の値の読み直しでも、時間割の値を捨てない
  assert.deepEqual(parseSplit({ timeline: 0.6, tasks: 0.4 }), { timeline: 0.6, tasks: 0.4 })
})

test('dragCascade：時間割を広げると、下の欄を近い順にいちばん小さい高さまで押し縮める', () => {
  const sizes = { timeline: 225, tasks: 150, tags: 100, files: 200 }
  const mins = { timeline: 125, tasks: 35, tags: 35, files: 42 }
  const order = ['timeline', 'tasks', 'tags', 'files']
  const sum = (s) => Object.values(s).reduce((a, b) => a + b, 0)
  // すぐ下の欄だけで足りるとき
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', 50), { timeline: 275, tasks: 100, tags: 100, files: 200 })
  // すぐ下の欄が最小になったら、その次の欄から取る
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', 150), { timeline: 375, tasks: 35, tags: 65, files: 200 })
  // 下の欄が全部最小になる1px 手前と、ちょうど、その先（それ以上は広がらない）
  const room = (150 - 35) + (100 - 35) + (200 - 42)
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', room - 1), { timeline: 225 + room - 1, tasks: 35, tags: 35, files: 43 })
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', room), { timeline: 225 + room, tasks: 35, tags: 35, files: 42 })
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', room + 500), { timeline: 225 + room, tasks: 35, tags: 35, files: 42 })
  for (const delta of [-500, -100, -1, 0, 1, 50, 150, room, room + 500]) assert.equal(sum(dragCascade(sizes, mins, order, 'timeline', delta)), sum(sizes), String(delta))
  // 狭めるときは、時間割の最小まで。空いた分はすぐ下の欄に回す
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', -60), { timeline: 165, tasks: 210, tags: 100, files: 200 })
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', -500), { timeline: 125, tasks: 250, tags: 100, files: 200 })
  // 動かし始めの高さから毎回計算するので、戻すと下の欄も元の高さに戻る
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', 0), sizes)
  // 下に欄がない・動きが数でないときは動かさない
  assert.deepEqual(dragCascade({ timeline: 300 }, mins, ['timeline'], 'timeline', 50), { timeline: 300 })
  assert.deepEqual(dragCascade(sizes, mins, order, 'timeline', NaN), sizes)
})

test('時間割を広げて覚えて読み直すと、同じ高さになる（測った高さ → 割合 → 同じ部屋で並べ直す）', () => {
  const fixed = { timeline: 9, tasks: 17, files: 16 }
  const mins = { timeline: 125, tasks: 35, files: 42 }
  const start = { timeline: 225, tasks: 120, files: 180 }
  const moved = dragCascade(start, mins, ['timeline', 'tasks', 'files'], 'timeline', 200)
  const shares = sharesFromSizes(moved, fixed)
  const room = Object.keys(moved).reduce((sum, key) => sum + moved[key] - fixed[key], 0)
  const content = layoutHeights(shares, room)
  for (const key of Object.keys(moved)) assert.ok(Math.abs(content[key] + fixed[key] - moved[key]) < 1e-6, key)
})

test('読み上げの値：ふつうの境目は上下2つの欄の合計に対する上の欄の割合。最小と最大は、どちらの欄もいちばん小さい高さまで', () => {
  const sizes = { tasks: 200, tags: 100, files: 100 }
  const mins = { tasks: 40, tags: 40, files: 40 }
  assert.deepEqual(splitRange(sizes, mins, ['tasks', 'tags', 'files'], 'tasks', 'tags'), { now: 67, min: 13, max: 87 })
})

test('読み上げの値：時間割の境目は下の欄を順に押し縮めるので、時間割と下の欄全部の合計に対する割合。最大は下の欄を全部いちばん小さくしたとき', () => {
  const sizes = { timeline: 200, tasks: 200, tags: 100, files: 100 }
  const mins = { timeline: 150, tasks: 40, tags: 40, files: 40 }
  const order = ['timeline', 'tasks', 'tags', 'files']
  const range = splitRange(sizes, mins, order, 'timeline', 'tasks')
  assert.deepEqual(range, { now: 33, min: 25, max: 80 })
  // 押し縮めきった高さ（dragCascade で下へいっぱいに動かした高さ）が、読み上げの最大と同じ
  const full = dragCascade(sizes, mins, order, 'timeline', 10_000)
  assert.equal(Math.round((full.timeline / 600) * 100), range.max)
})

// 右の列（と目次）が窓の右から占める幅（0.1.16、BL-063、A-004 log-059）。チャット欄はこの幅より左に置く。
test('chatSideWidth：出ている列のいちばん左の端から、窓の右の端までの幅', () => {
  // 幅 1310 の窓で、右の列（幅 280）だけが出ている。
  assert.equal(chatSideWidth(1310, [{ left: 1030, right: 1310 }]), 280)
  // 目次（幅 240）と右の列が並んで出ているときは、左にある目次の端から。並べた順にはよらない。
  assert.equal(chatSideWidth(1310, [{ left: 1030, right: 1310 }, { left: 790, right: 1030 }]), 520)
  // 狭い窓では右の列が本文の上に重なる（幅 320）。
  assert.equal(chatSideWidth(560, [{ left: 240, right: 560 }]), 320)
  // 小数は切り上げる（チャット欄が 1px も重ならないように）。
  assert.equal(chatSideWidth(1310, [{ left: 1029.6, right: 1310 }]), 281)
})

test('チャット欄の置き場所：右と真ん中の置き場所と幅は --chat-side を使い、main.mjs は右の列と目次を見張って --chat-side を入れる', () => {
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /\[data-dock='top-right'\] \{ right: calc\(var\(--chat-side, 0px\) \+ 16px\); top: var\(--chat-y\); \}/)
  assert.match(css, /\[data-dock='bottom-right'\] \{ right: calc\(var\(--chat-side, 0px\) \+ 16px\); bottom: 16px; \}/)
  assert.match(css, /\[data-dock='bottom-center'\] \{ left: calc\(\(100vw - var\(--chat-side, 0px\)\) \/ 2\);/)
  assert.match(css, /#chat-panel \{[^}]*width: min\(var\(--chat-width, 460px\), calc\(100vw - var\(--chat-side, 0px\) - 32px\)\);/)
  // 640px 以下の窓の決まりのほうが強いので、そちらも右の列の幅を引く。
  assert.match(css, /body:not\(\[data-pane='right'\]\) #chat-panel \{ width: calc\(100vw - var\(--chat-side, 0px\) - 16px\); \}/)
  assert.match(css, /\[data-dock='bottom-right'\] \{ right: calc\(var\(--chat-side, 0px\) \+ 8px\); \}/)
  // 右の列を縮めたりスクロールさせたりする仕組み（0.1.16 の途中の作り）は使わない。
  assert.equal(css.includes('--chat-room'), false)
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  assert.match(main, /const columns = \[\$\('side'\), \$\('outline'\)\]/)
  assert.match(main, /for \(const column of columns\) sideWatch\.observe\(column\)/)
  assert.match(main, /chatSide = chatSideWidth\(innerWidth, rects\)/)
  assert.match(main, /setProperty\('--chat-side', `\$\{chatSide\}px`\)/)
  assert.match(main, /window\.addEventListener\('resize', syncSide\)/)
})

test('チャット欄の置き場所：右上と左上は書式のボタンの段の下の端（--chat-top）から置き、高さもその分を引く。下の置き場所は 0.1.16 のまま（0.1.17、A-004 log-064・log-065・log-067）', () => {
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  // 置く高さ（--chat-y）は --chat-top。ただし低い窓では、窓の下から 160px までにとどめ、入力欄が窓の外に出ないようにする（レビューの指摘）。
  assert.match(css, /\[data-dock\^='top'\] \{ --chat-y: min\(var\(--chat-top, 56px\), calc\(100vh - 160px\)\); \}/)
  assert.match(css, /#chat-panel\[data-dock\^='top'\] \{ max-height: calc\(100vh - var\(--chat-y\) - 16px\); \}/)
  assert.match(css, /\[data-dock='top-left'\] \{ left: 16px; top: var\(--chat-y\); \}/)
  assert.match(css, /\[data-dock='top-right'\] \{ right: calc\(var\(--chat-side, 0px\) \+ 16px\); top: var\(--chat-y\); \}/)
  // たたんだボタン（高さ約30px）には、ボタンが入る分だけの上限をかける。開いたチャット欄の 160px をかけると、低い窓で検索の欄の下に隠れる（2回目のレビュー）。
  assert.match(css, /#chat-open\[data-dock\^='top'\] \{ --chat-y: min\(var\(--chat-top, 56px\), calc\(100vh - 52px\)\); \}/)
  assert.equal((css.match(/--chat-top/g) ?? []).length, 2)
  // 高さが足りないときは、会話の欄と「つながっていません」の案内が縮んでスクロールし、見出しの行と入力欄は縮まない。
  assert.match(css, /#chat-owner \{[^}]*min-height: 0;[^}]*overflow-y: auto;/)
  // 上にたたんだボタンは知らせ（toast）の高さに来るので、開いたチャット欄を上に置いたときと同じく、知らせを下に出す。
  assert.match(css, /body:has\(#chat-open\[data-dock\^='top'\]:not\(\[hidden\]\)\) #toast \{ top: auto; bottom: 18px; \}/)
  assert.match(css, /body\.paste-ready:has\(#chat-open\[data-dock\^='top'\]:not\(\[hidden\]\)\) #toast \{ bottom: 64px; \}/)
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  // 段と検索の欄（.cm-panels-top）のうち、下にあるほうの下の端から 8px 下。どちらも出ていなければ変数を消して 56px に戻す（検索の欄は A-004 log-068 の1A）。
  assert.match(main, /const search = \$\('editor'\)\.querySelector\('\.cm-panels-top'\)/)
  assert.match(main, /const bottom = Math\.max\(toolbar\.hidden \? 0 : toolbar\.getBoundingClientRect\(\)\.bottom, search\?\.offsetHeight \? search\.getBoundingClientRect\(\)\.bottom : 0\)/)
  // 検索の欄は開くと .cm-editor の子に足され、閉じると外される。.cm-editor の子の出し入れと、#editor の中の .cm-editor の入れ替わりを見張る。
  assert.match(main, /const searchWatch = new MutationObserver\(followSearch\)/)
  assert.match(main, /searchWatch\.observe\(cm, \{ childList: true \}\)/)
  assert.match(main, /new MutationObserver\(watchSearch\)\.observe\(\$\('editor'\), \{ childList: true \}\)/)
  // 検索の欄そのものの高さ（右の列の出し入れなどで幅が変わって折り返す）も見る。
  assert.match(main, /if \(searchSeen\) topWatch\.unobserve\(searchSeen\)/)
  assert.match(main, /if \(search\) topWatch\.observe\(search\)/)
  // 段が隠れている始めの画面でも、折り返した上の段のボタンを覆わない（A-004 log-096）。上の段が1段なら 56px のまま。
  assert.match(main, /const top = Math\.ceil\(Math\.max\(bottom, \$\('bar'\)\.getBoundingClientRect\(\)\.bottom\)\) \+ 8/)
  assert.match(main, /setProperty\('--chat-top', top > 56 \? `\$\{top\}px` : ''\)/)
  // 本文より上に並ぶ部品（上の段、新しい版の知らせ、書式のボタンの段、段の下の3つの知らせ）と、その下の #layout の大きさが変われば測り直す。
  // 段の下の知らせが出ると、段は動かずに検索の欄だけが下がるため（レビューの指摘）。
  assert.match(main, /for \(const id of \['bar', 'update-notice', 'toolbar', 'banner', 'port-moved-notice', 'task-notice', 'layout'\]\) topWatch\.observe\(\$\(id\)\)/)
  assert.match(main, /window\.addEventListener\('resize', syncTop\)/)
})

test('chatSideWidth：列が出ていない（幅が0）ときは 0。チャット欄は今までどおり窓の端から置く', () => {
  assert.equal(chatSideWidth(1310, []), 0)
  assert.equal(chatSideWidth(1310, [{ left: 0, right: 0 }]), 0)
  assert.equal(chatSideWidth(1310, [{ left: 0, right: 0 }, { left: 1030, right: 1310 }]), 280)
})

test('chatSideWidth：本文の側が CHAT_ROOM_MIN より狭くなるときは 0。チャット欄は 0.1.15 と同じく窓の端から置く（0.1.16、A-004 log-060）', () => {
  assert.equal(CHAT_ROOM_MIN, 224)
  // 幅 400 と 376 の窓で右の列（幅 320、窓の 85%）を出したとき。本文の側は 80px と 56px しかない。
  assert.equal(chatSideWidth(400, [{ left: 80, right: 400 }]), 0)
  assert.equal(chatSideWidth(376, [{ left: 56.4, right: 376 }]), 0)
  assert.equal(chatSideWidth(360, [{ left: 54, right: 360 }]), 0)
  // 境目：本文の側がちょうど 224px なら右の列の左に置き、1px でも狭ければ戻す。
  assert.equal(chatSideWidth(544, [{ left: 224, right: 544 }]), 320)
  assert.equal(chatSideWidth(543, [{ left: 223, right: 543 }]), 0)
  // 目次と右の列が並んで本文の側が狭くなったときも同じ。
  assert.equal(chatSideWidth(700, [{ left: 420, right: 700 }, { left: 200, right: 420 }]), 0)
})

test('chatDragWidth：チャット欄の端をドラッグして覚える幅は、見た目の幅と同じ上限（本文の側の幅 - 32px）にする', () => {
  // 幅 1310 の窓で右の列（幅 280）を出したまま広げたとき。見た目は 998px で止まるので、覚えるのも 998。
  assert.equal(chatDragWidth(1164, 1310, 280), 998)
  // 右の列を閉じていれば、今までどおり窓の幅 - 32px まで。
  assert.equal(chatDragWidth(1400, 1310, 0), 1278)
  // 下限は今までどおり 320。
  assert.equal(chatDragWidth(100, 1310, 280), 320)
  assert.equal(chatDragWidth(400.4, 1310, 0), 400)
  // main.mjs は、ドラッグで覚える幅に、今の --chat-side（chatSide）を渡す。
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  assert.match(main, /size\.width = chatDragWidth\(width0 \+ xSign \* \(moved\.clientX - startX\), innerWidth, chatSide\)/)
})

test('chatDragWidth：320px より狭い幅は覚えない。上限が 320 を下回るときは 320 を覚える（0.1.15 と同じ下限。code-review-4 の1）', () => {
  // 幅 560 の窓で右の列（幅 320）を出したまま、つまみに触れたとき。上限は 208 だが、覚えるのは 320。
  assert.equal(chatDragWidth(100, 560, 320), 320)
  assert.equal(chatDragWidth(400, 560, 320), 320)
  assert.equal(chatDragWidth(500, 600, 320), 320)
  // 右の列を閉じた狭い窓（幅 340）でも 320。
  assert.equal(chatDragWidth(400, 340, 0), 320)
  // 境目：上限がちょうど 320（窓 672、右の列 320）、1px 広い（673）、1px 狭い（671）。
  assert.equal(chatDragWidth(400, 672, 320), 320)
  assert.equal(chatDragWidth(400, 673, 320), 321)
  assert.equal(chatDragWidth(400, 671, 320), 320)
  assert.equal(chatDragWidth(300, 673, 320), 320)
})

// 開いたときのチャット欄（0.1.16、A-004 log-058）。640px 以下の窓ではたたんで始め、覚えた値は書き換えない。
test('chatFoldAtStart：狭い窓では、覚えた値にかかわらずたたんで始め、覚えた値は書き換えない', () => {
  assert.deepEqual(chatFoldAtStart(true, false), { folded: true, remember: false })
  assert.deepEqual(chatFoldAtStart(true, true), { folded: true, remember: false })
})

test('chatFoldAtStart：広い窓では、覚えた値のとおりに始める', () => {
  assert.deepEqual(chatFoldAtStart(false, false), { folded: false, remember: true })
  assert.deepEqual(chatFoldAtStart(false, true), { folded: true, remember: true })
})

test('本文の下の余白：下に置いたチャット欄の実際の高さに合わせ、高さが変わったら合わせ直す（0.1.16、A-004 log-060）', () => {
  const css = fs.readFileSync(new URL('../src/style.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /body\.chat-on #editor \.cm-content \{ padding-bottom: var\(--chat-pad, 220px\); \}/)
  assert.match(css, /body\.chat-on #start \{ padding-bottom: var\(--chat-pad, 220px\); \}/)
  assert.equal(css.includes('padding-bottom: 220px'), false)
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  // エディターの下の端からチャット欄の上の端までの高さに、16px のすきまを足す。
  // 会話を広げた、入力欄が伸びた、高さを変えた（チャット欄の大きさが変わる）とき、窓の大きさが変わったとき、置き場所を変えたとき、開いたとき。
  assert.match(main, /const padWatch = new ResizeObserver\(syncPad\)/)
  assert.match(main, /padWatch\.observe\(panel\)/)
  assert.match(main, /window\.addEventListener\('resize', syncPad\)/)
  assert.match(main, /const place = \(dock\) => \{[^}]*syncPad\(\)/)
  assert.match(main, /const setFolded = [^\n]*\n(?:[^\n]*\n){0,6}?\s*syncPad\(\)/)
  // 余白が変わったことを CodeMirror に測り直させる。
  assert.match(main, /const syncPad = \(\) => \{[\s\S]{0,600}?view\?\.requestMeasure\(\)/)
})

test('本文の下の余白：下に置いてたたんでいるときは、「Claude」のボタンの上の端までの余白をとる（0.1.16、A-004 log-061）', () => {
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  // 下に置いていれば、開いていてもたたんでいても chat-on を付ける。上に置いたときは付けない。
  assert.match(main, /const place = \(dock\) => \{[^}]*document\.body\.classList\.toggle\('chat-on', dock\.startsWith\('bottom'\)\)/)
  assert.equal(/classList\.toggle\('chat-on', !/.test(main), false)
  assert.equal(/const setFolded = [^\n]*\n(?:[^\n]*\n){0,4}?[^\n]*'chat-on'/.test(main), false)
  // たたんでいるあいだはボタン（opener）を測り、すきまは足さない（ボタンの高さと窓の下の端からの間で約 52px）。開いているときは 16px のすきまを足す。
  assert.match(main, /const box = \(folded \? opener : panel\)\.getBoundingClientRect\(\)/)
  assert.match(main, /setProperty\('--chat-pad', `\$\{Math\.ceil\(\$\('editor'\)\.getBoundingClientRect\(\)\.bottom - box\.top\) \+ \(folded \? 0 : 16\)\}px`\)/)
  // ボタンが出てきたとき（たたんだ、画面のロックが外れた）にも合わせ直す。
  assert.match(main, /padWatch\.observe\(opener\)/)
})
