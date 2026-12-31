// 「Polaris Planner と連動」の今日のノートの部品（src/polaris/widget.mjs）と、右の列の区分（src/polaris/side.mjs、task-side.mjs）。
// 出すものは、試験用の Vault を本当に読んだ答え（server/polaris.mjs の view）から作る。見た目と、本物のエディターの中での動きは画面で確かめる。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { EditorSelection, EditorState } from '@codemirror/state'

import { scanVault } from '../server/paths.mjs'
import { createPolaris } from '../server/polaris.mjs'
import { setLanguage } from '../src/i18n/index.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { isPlanNote, periodLinkName } from '../src/periodic.mjs'
import { polarisFolds, sideModel } from '../src/polaris/side.mjs'
import { PolarisWidget, drawToday, offersBlock, onPolarisPart, projectChoices, todayModel } from '../src/polaris/widget.mjs'
import { noteContext, polarisField, previewField, setComposing, setMode, setPolaris, todayBlocks } from '../src/preview.mjs'
import { createTaskSide } from '../src/task-side.mjs'
import { parsed } from './parsed.mjs'
import { TODAY, polarisNotePath, writePolarisVault } from './polaris-vault.mjs'
import { makeTempDir } from './tmp.mjs'

// 部品と右の列が使う分だけの、小さな DOM のまね。
class El {
  constructor(tag) {
    Object.assign(this, { tag, children: [], className: '', dataset: {}, attributes: {}, listeners: {}, own: '', hidden: false })
  }
  get textContent() { return this.own + this.children.map((c) => c.textContent ?? c).join('') }
  set textContent(text) { this.own = String(text); this.children = [] }
  get childNodes() { return this.children }
  get firstChild() { return this.children[0] ?? null }
  setAttribute(name, value) { this.attributes[name] = String(value) }
  getAttribute(name) { return this.attributes[name] ?? null }
  append(...nodes) { this.children.push(...nodes) }
  replaceChildren(...nodes) { this.own = ''; this.children = nodes }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn) }
  fire(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn({ metaKey: false, ctrlKey: false, preventDefault() {}, ...event }) }
  focus() { document.activeElement = this }
  contains(node) { return node === this || this.all().includes(node) }
  all() { return this.children.flatMap((c) => (c instanceof El ? [c, ...c.all()] : [])) }
  find(want) { return this.all().filter((c) => c.tag === want || c.className.split(' ').includes(want) || c.dataset.key === want) }
  querySelector(selector) { return this.find(selector.match(/^\[data-key="(.+)"\]$/)?.[1])[0] ?? null }
  querySelectorAll(selector) { return selector === '[data-key]' ? this.all().filter((c) => c.dataset.key !== undefined) : [] }
}
globalThis.document = { createElement: (tag) => new El(tag), activeElement: null, addEventListener() {} }

const YEAR = polarisNotePath('yearly')
const MONTH = polarisNotePath('monthly')
const WEEK = polarisNotePath('weekly')
const DAY = polarisNotePath('daily')
const HOW = 'plugins/polaris-planner/data.json'
const ALL = { add() {}, make() {}, check() {} }

async function look(options = {}, { date = TODAY, change = () => {} } = {}) {
  const root = fs.realpathSync(makeTempDir('polaris-widget-'))
  writePolarisVault(root, options)
  change((rel, edit) => fs.writeFileSync(path.join(root, rel), edit(fs.readFileSync(path.join(root, rel), 'utf8'))))
  return createPolaris(root, { notes: () => scanVault(root) }).view({ date, today: TODAY })
}
const task = (extra, scheduled = TODAY) => `---\n状態: これから\n予定日: ${scheduled}\n案件: "[[動画づくり]]"\n${extra}tags:\n  - task\n---\n`
const draw = (model, act = {}) => {
  const node = new El('div')
  drawToday(node, model, { open() {}, add() {}, make() {}, check() {}, ...act })
  return node
}
const buttons = (node) => node.find('button').map((b) => b.textContent)
// 部品の段を、上から [呼び方, 中身] で。
const ways = (node) => node.find('polaris-way').map((way) => [way.find('h6')[0].textContent, way.find('dl').flatMap((dl) => dl.children.map((c) => c.textContent))])

test('今日のノート：短期目標、見出しごとに今年から今日、つながっていない仕事の順に並ぶ', async () => {
  const node = draw(todayModel(await look(), ALL))
  assert.equal(node.find('polaris-head')[0].textContent, 'この日の短期目標 例：動画の構成を終える＋ 仕事を足す')
  assert.deepEqual(ways(node), [
    ['仕事', ['今年', '例：動画の発信を仕事の柱にする', '今期', '例：動画を12本公開する', '今月', '例：動画を4本公開する', '今週 W02', '例：1本目を公開する', '今日', '動画の題を3つ書く私は、20時に自分の机で45分、動画の構成を書くか？']],
    ['勉強', ['今年', '例：資格の試験に合格する', '今期', '例：問題集を1冊終える', '今月', '例：問題集を120問解く', '今週 W02', '例：問題集を30問解く', '今日', '私は、21時に自分の机で30分、問題集を8問解くか？']],
    ['目標につながっていない仕事', []],
  ])
  assert.equal(node.find('polaris-rest')[0].find('li')[0].textContent, '私は、今日知人にお礼の連絡をするか？')
  assert.deepEqual(node.find('polaris-note'), [])
  assert.deepEqual(node.find('is-today').map((el) => el.textContent), ['今日', '今日'], '「今日」は文字でも分かる')
})

test('チェック：仕事の名前が付き、操作がつながっているときだけ押せる。押した見た目は答えが変わるまで変えない', async () => {
  const view = await look()
  const off = draw(todayModel(view)).find('task-check')
  assert.deepEqual(off.map((box) => [box.checked, box.disabled, box.attributes['aria-label']]), [
    [true, true, '「動画の題を3つ書く」の完了を外す'],
    [false, true, '「動画の構成を書く」を完了にする'],
    [false, true, '「問題集を8問解く」を完了にする'],
    [false, true, '「知人にお礼の連絡をする」を完了にする'],
  ])
  const asked = []
  const on = draw(todayModel(view, ALL), { check: (...args) => asked.push(args) }).find('task-check')
  assert.ok(on.every((box) => !box.disabled))
  on[1].checked = true
  on[1].fire('change')
  assert.deepEqual(asked, [['03_タスク/動画の構成を書く.md', true]])
  assert.equal(on[1].checked, false)
  assert.ok(draw(todayModel({ ...view, readOnly: { key: 'polaris.readonly.truncated' } }, ALL)).find('task-check').every((box) => box.disabled), '見るだけのときは押せない')
})

test('押した先：目標はその期間のノート、短期目標は週のノート、仕事はタスク。文字だけの仕事は押せない。Enter でも開く', async () => {
  const opened = []
  const node = draw(todayModel(await look()), { open: (rel) => opened.push(rel) })
  const links = node.find('a')
  assert.deepEqual(links.slice(0, 5).map((a) => a.dataset.href), [WEEK, YEAR, polarisNotePath('quarterly'), MONTH, WEEK].map((rel) => `/${rel}`))
  assert.equal(links.find((a) => a.textContent === '動画の題を3つ書く').dataset.href, '/03_タスク/動画の題を3つ書く.md')
  assert.ok(links.every((a) => a.tabIndex === 0 && a.attributes.role === 'link' && a.dataset.propLink === ''))
  assert.equal(links.some((a) => a.textContent.includes('知人')), false)
  links[1].fire('keydown', { key: 'ArrowDown' })
  assert.deepEqual(opened, [])
  links[1].fire('keydown', { key: 'Enter' })
  assert.deepEqual(opened, [YEAR])
})

test('前の日とあとの日のノート：その日の目標だけで、仕事も「今日」の段も「仕事を足す」も出さない', async () => {
  for (const date of ['2027-01-14', '2027-01-16']) {
    const node = draw(todayModel(await look({}, { date }), ALL))
    assert.deepEqual(ways(node).map(([, steps]) => steps.filter((_, i) => i % 2 === 0)), [['今年', '今期', '今月', '今週 W02'], ['今年', '今期', '今月', '今週 W02']], date)
    assert.deepEqual([node.find('li'), node.find('polaris-rest'), buttons(node)], [[], [], []], date)
  }
  const past = draw(todayModel(await look({}, { date: '2025-03-03' }), ALL))
  assert.equal(past.textContent, 'この日の目標はありません', '終わった年のノートを、これから作るものとして言わない')
})

test('知らせの全状態：文、押すもの、段の中の文', async (t) => {
  const notes = (node) => node.find('polaris-note').map((p) => [p.className.includes('is-warn'), p.textContent])
  const run = (name, options, want, extra = {}) => t.test(name, async () => {
    const view = await look(options, extra)
    const node = draw(todayModel(view, ALL))
    assert.deepEqual({ notes: notes(node), add: buttons(node).includes('＋ 仕事を足す') }, { notes: want, add: extra.add ?? true })
    assert.deepEqual(node.find('li').length, extra.tasks ?? 4, '今日の仕事はそのまま出す')
    await extra.more?.(node, view)
  })
  await run('1年のノートがない', { files: { [YEAR]: null } }, [[false, '1年のノート「2027」がまだありません。作って目標を書くと、ここに今日までのつながりが出ます。「2027」を作る']], {
    more: (node, view) => {
      assert.deepEqual(ways(node)[0][1].slice(0, 4), ['今年', 'ノートがまだありません', '今期', '例：動画を12本公開する'])
      const made = []
      draw(todayModel(view, ALL), { make: (name) => made.push(name) }).find('make:2027')[0].fire('click')
      assert.deepEqual(made, ['2027'])
      assert.deepEqual(buttons(draw(todayModel(view))), [], '操作がつながっていないボタンは出さない')
    },
  })
  await run('目標がまだない', {}, [[false, '「2027」に、1年の目標がまだ書かれていません。書くと、ここに今日までのつながりが出ます。「2027」を開く']], {
    change: (edit) => { for (const period of ['yearly', 'quarterly', 'monthly', 'weekly']) edit(polarisNotePath(period), (text) => text.replace(/- \[ \] 例：.*/g, '- [ ] ')) },
    more: (node, view) => {
      const opened = []
      draw(todayModel(view), { open: (rel) => opened.push(rel) }).find('notice:0')[0].fire('click')
      assert.deepEqual(opened, [YEAR])
    },
  })
  await run('計画の形でない1年のノート', { files: { [YEAR]: '買い物の一覧\n' } }, [[false, '「2027」は、計画のノートの形ではないので、ここには出ません。「2027」を開く']])
  await run('週のノートがない', { files: { [WEEK]: null } }, [[false, '今週のノート「2027-W02」がまだありません。作る']], { more: (node) => assert.deepEqual(ways(node)[0][1].slice(6, 8), ['今週 W02', 'ノートがまだありません']) })
  await run('月と週がなければ、上の1つだけ言う', { files: { [MONTH]: null, [WEEK]: null } }, [[false, '今月のノート「2027-01」がまだありません。作る']])
  await run('見出しの名前が違う', {}, [[true, '2027-01：見出し「ターゲット」が見つかりません']], {
    change: (edit) => edit(MONTH, (text) => text.replace('## ターゲット', '## 今月の目標')),
    more: (node) => {
      assert.deepEqual(ways(node)[0][1].slice(4, 6), ['今月', '読めません'])
      assert.equal(node.find('polaris-note')[0].find('a')[0].textContent, '2027-01')
    },
  })
  await run('この見出しの目標だけがない', {}, [], {
    change: (edit) => edit(WEEK, (text) => text.replace('- [ ] 例：1本目を公開する', '- [ ] ')),
    more: (node) => assert.deepEqual(ways(node)[0][1].slice(6, 8), ['今週 W02', 'まだ書いていません']),
  })
  await run('知らない版', {}, [[true, 'Polaris Planner 0.1.1 に、この NoteDock はまだ対応していません。今は見るだけにしています。仕事を足すことと完了は、NoteDock の次の版が出るまで Obsidian で行ってください。']], { change: (edit) => edit('.obsidian/plugins/polaris-planner/main.js', () => 'x'), add: false })
  await run('見るだけのとき、週のノートがなくても「作る」を出さない', { files: { [WEEK]: null }, settings: { 'plugins/tasknotes/data.json': null } }, [[true, 'TaskNotes の設定の項目の名前か状態の値が、Polaris Planner の使うものと違うので、見るだけにしています：状態, 予定日, 案件, 完了日, これから, 完了'], [false, '今週のノート「2027-W02」がまだありません。']], { add: false })
  await run('選んだのに出せない仕事', { files: { '03_タスク/状態なし.md': '---\ntags: [task]\n---\n' } }, [[true, '「状態なし」は、タスクのノートに「状態」がないか、しまってあるので出せません。「状態なし」を開く']], { change: (edit) => edit(DAY, (text) => text.replace('- [ ] 知人に', '- [ ] [[状態なし]]\n- [ ] 知人に')) })
})

test('仕事が1つもない日、読み込み中、繰り返しの仕事、時刻と名前の書き方', async () => {
  const none = await look({}, { change: (edit) => { edit(DAY, (text) => text.replace(/- \[[ x]\] .*\n/g, '')) } })
  const empty = { ...none, tasks: [] }
  assert.equal(ways(draw(todayModel(empty)))[0][1].at(-1), '仕事はまだ決まっていません')
  assert.equal(draw(todayModel({ ...empty, groups: [] })).find('polaris-rest')[0].textContent, '今日の仕事仕事はまだ決まっていません')
  assert.equal(draw(todayModel(null, ALL)).textContent, '目標と仕事を読み込んでいます')

  const view = await look({ files: { '03_タスク/家計簿.md': task('recurrence: FREQ=DAILY\n') }, settings: { [HOW]: { style: 'plain' } } }, { change: (edit) => edit(DAY, (text) => text.replace('- [ ] 知人に', '- [ ] [[家計簿]]\n- [ ] 知人に')) })
  const opened = []
  const items = draw(todayModel(view, ALL), { open: (rel) => opened.push(rel) }).find('li')
  assert.deepEqual(items.map((li) => li.textContent), ['7:30 – 7:45 動画の題を3つ書く', '20:00 – 20:45 動画の構成を書く', '家計簿開く', '21:00 – 21:30 問題集を8問解く', '知人にお礼の連絡をする'])
  assert.deepEqual([items[2].find('task-check').length, items[1].find('button').length], [0, 0])
  items[2].find('button')[0].fire('click')
  assert.deepEqual(opened, ['03_タスク/家計簿.md'])
})

test('英語の画面でも、ノートの見出しと目標の文は訳さない', async () => {
  setLanguage('en')
  try {
    const node = draw(todayModel(await look(), ALL))
    assert.deepEqual(ways(node)[0][1].slice(0, 2), ['This year', '例：動画の発信を仕事の柱にする'])
    assert.equal(ways(node)[0][0], '仕事')
  } finally {
    setLanguage('ja')
  }
})

test('部品は、中身が同じなら作り直さず、変わったら中だけ描き直してフォーカスを戻す', async () => {
  const view = await look()
  const one = new PolarisWidget(todayModel(view), () => ({}))
  assert.ok(one.eq(new PolarisWidget(todayModel({ ...view, upcoming: [], projects: [] }), () => ({}))), '部品に出ないものが変わっても描き直さない')
  const calls = []
  const next = new PolarisWidget(todayModel({ ...view, tasks: [] }), (editor) => ({ open: (rel) => calls.push([editor, rel]) }))
  assert.equal(one.eq(next), false)
  const editor = { requestMeasure() {} }
  const node = one.toDOM(editor)
  node.find('link:1')[0].focus()
  assert.equal(next.updateDOM(node, editor), true)
  assert.ok(node.contains(document.activeElement) && document.activeElement.dataset.key === 'link:1')
  assert.equal(node.find('li').length, 0)
  node.find('link:1')[0].fire('keydown', { key: 'Enter' })
  assert.deepEqual(calls, [[editor, YEAR]], '押したときに、そのときの操作を読む')
  document.activeElement = null
})

test('部品の中の押すものの上では本文のカーソルを動かさず、余白では Mermaid の図と同じくカーソルを入れる', async () => {
  const widget = new PolarisWidget(todayModel(await look()), () => ({}))
  const on = { closest: (selector) => (selector.includes('.cm-polaris') ? {} : null) }
  const blank = { closest: () => null }
  assert.equal(onPolarisPart({ parentElement: on }), true, '文字の上')
  assert.deepEqual([widget.ignoreEvent({ type: 'mousedown', target: on }), widget.ignoreEvent({ type: 'mousedown', target: blank }), widget.ignoreEvent({ type: 'keydown', target: blank })], [true, false, true])
})

// ---- 本文の「今日」のブロック ----

const BLOCK = '```polaris-planner\n今日\n```'
function editor(doc, { polaris, cursor = 0, ctx = {}, field = true, readOnly = false } = {}) {
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of({ path: 'a.md', known: new Set(), ...ctx }), field ? polarisField.init(() => polaris ?? null) : [], previewField, EditorState.readOnly.of(readOnly)],
  }))
}
// 飾りを { 位置, 種類 } の並びにする。
function decorations(state) {
  const out = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => { out.push([from, to, deco.spec.class ?? null, deco.spec.widget?.constructor.name ?? null]) })
  return out
}
const widgets = (state) => decorations(state).filter(([, , , name]) => name === 'PolarisWidget').map(([from, to]) => state.doc.sliceString(from, to))

test('オンで、中身が「今日」のブロックだけを部品に替える。カーソルを入れると元の文字、外へ出ると部品', () => {
  const doc = `本文\n\n${BLOCK}\n\nあと`
  const state = editor(doc, { polaris: { view: null } })
  assert.deepEqual(widgets(state), [BLOCK])
  const inside = state.update({ selection: { anchor: doc.indexOf('今日') } }).state
  assert.deepEqual(widgets(inside), [])
  assert.deepEqual(decorations(inside), decorations(editor(doc, { cursor: doc.indexOf('今日') })))
  assert.deepEqual(widgets(inside.update({ selection: { anchor: 0 } }).state), [BLOCK])
  assert.deepEqual(widgets(editor(BLOCK, { polaris: { view: null }, readOnly: true })), [BLOCK], '編集できないノートでも部品')
})

test('オフ、ほかの種類、小窓、ソースの表示では、今までどおりコードで見せる', () => {
  const same = (doc, options, ctx = {}) => assert.deepEqual(decorations(editor(doc, { ...options, ctx })), decorations(editor(doc, { field: false, ctx })), doc)
  const doc = `本文\n\n${BLOCK}\n`
  same(doc, { polaris: null })
  same(doc, { polaris: { view: null } }, { isTooltip: true })
  for (const body of ['シート', 'ホーム', 'プロジェクト', '実践設定', '今日\n明日', '']) same(`本文\n\n\`\`\`polaris-planner\n${body}\n\`\`\`\n`, { polaris: { view: null } })
  for (const other of ['```js\n今日\n```', '```\n今日\n```', '> ```polaris-planner\n> 今日\n> ```']) same(`本文\n\n${other}\n`, { polaris: { view: null } })
  assert.deepEqual(widgets(editor(doc, { polaris: { view: null } }).update({ effects: setMode.of('source') }).state), [])
})

test('答えが届くと部品が替わり、同じ答えなら飾りを作り直さない。null にするとコードに戻る', async () => {
  const view = await look()
  const start = editor(`本文\n\n${BLOCK}\n`, { polaris: { view: null } })
  const got = start.update({ effects: setPolaris.of({ view }) }).state
  assert.notEqual(got.field(previewField).deco, start.field(previewField).deco)
  const again = got.update({ effects: setPolaris.of({ view: structuredClone(view) }) }).state
  assert.equal(again.field(previewField).deco, got.field(previewField).deco)
  assert.deepEqual(widgets(got.update({ effects: setPolaris.of(null) }).state), [])
})

test('noteContext に渡した操作だけが、部品に出る', async () => {
  const model = (polaris) => {
    let found = null
    const state = editor(`本文\n\n${BLOCK}\n`, { polaris: { view: shown }, ctx: { polaris } })
    state.field(previewField).deco.between(0, state.doc.length, (_from, _to, deco) => { found ??= deco.spec.widget?.model ?? null })
    return found
  }
  const shown = await look({ files: { [WEEK]: null } })
  const checks = (m) => m.rest.tasks[0].check
  assert.deepEqual([model({}).add, model({}).notices[0].make, checks(model({}))], [false, null, 'off'])
  assert.deepEqual([model(ALL).add, model(ALL).notices[0].make, checks(model(ALL))], [true, { name: '2027-W02', text: '作る' }, 'on'])
})

test('todayBlocks：いちばん上の段の「今日」のブロックだけを数える', () => {
  const count = (doc) => todayBlocks(editor(doc)).length
  assert.deepEqual([count(BLOCK), count(`${BLOCK}\n\n${BLOCK}`), count('```polaris-planner\nシート\n```'), count('今日'), count(`    ${BLOCK}`)], [1, 2, 0, 0, 0])
})

// ---- 目標の枠（ノートに書かず、画面に重ねる） ----

const frames = (state) => decorations(state).filter(([from, to, , name]) => name === 'PolarisWidget' && from === to).map(([from]) => from)
const PROPS = '---\ndate: 2027-01-15\n---\n'

test('枠：プロパティの後、本文の前に1つだけ出す。プロパティがなければ、いちばん上。本文は変わらない', async () => {
  const polaris = { view: await look(), frame: true }
  for (const [doc, at] of [[`${PROPS}# 朝\n\nメモ`, PROPS.length - 1], ['# 朝\n\nメモ', 0], ['', 0], [PROPS.trimEnd(), PROPS.length - 1]]) {
    const state = editor(doc, { polaris, cursor: doc.length })
    assert.deepEqual(frames(state), [at], doc)
    assert.equal(state.doc.toString(), doc)
    assert.deepEqual(frames(state.update({ selection: { anchor: 0 } }).state), [at], 'カーソルがどこにあっても出したまま')
    assert.deepEqual(frames(editor(doc, { polaris, readOnly: true })), [at])
  }
  const doc = `${PROPS}# 朝\n`
  for (const options of [{ polaris: null }, { polaris: { ...polaris, frame: false } }, { polaris: { view: null } }, { polaris, ctx: { isTooltip: true } }]) assert.deepEqual(frames(editor(doc, options)), [])
  assert.deepEqual(frames(editor(doc, { polaris }).update({ effects: setMode.of('source') }).state), [])
  assert.deepEqual(frames(editor(doc, { polaris }).update({ effects: setMode.of('reading') }).state), [PROPS.length - 1])
})

test('枠：「今日」のブロックがあるノートでは出さない。ブロックを消すと枠に、書くとブロックに替わる', async () => {
  const polaris = { view: await look(), frame: true }
  const doc = `${PROPS}\n${BLOCK}\n\nメモ`
  const state = editor(doc, { polaris, cursor: doc.length })
  assert.deepEqual([widgets(state), frames(state)], [[BLOCK], []])
  const from = doc.indexOf(BLOCK)
  assert.deepEqual(frames(state.update({ selection: { anchor: from + 5 } }).state), [], 'カーソルを入れて元の文字が見えているときも、枠は出さない')
  const gone = state.update({ changes: { from, to: from + BLOCK.length } }).state
  assert.equal(frames(gone).length, 1)
  const back = gone.update({ changes: { from, insert: BLOCK } }).state
  assert.deepEqual([widgets(back), frames(back)], [[BLOCK], []])
  assert.deepEqual(frames(editor(`${PROPS}> \`\`\`polaris-planner\n> 今日\n> \`\`\`\n`, { polaris })), [], '引用の中のブロックも数える（Polaris Planner と同じ）')
  assert.equal(frames(editor(`${PROPS}\`\`\`polaris-planner\nシート\n\`\`\`\n今日\n`, { polaris })).length, 1)
})

test('枠：打っても、日本語の変換中に答えが替わっても、本文の頭の位置とカーソルは動かない', async () => {
  const polaris = { view: await look(), frame: true }
  let state = editor('朝\n', { polaris, cursor: 0 })
  state = state.update({ effects: setComposing.of(true) }).state
  state = state.update({ changes: { from: 0, insert: 'きょう' }, selection: { anchor: 3 }, userEvent: 'input.type.compose' }).state
  const before = state.field(previewField).deco
  state = state.update({ effects: setPolaris.of({ view: await look({ files: { [WEEK]: null } }), frame: true }) }).state
  assert.deepEqual([frames(state), state.selection.main.head, state.doc.toString()], [[0], 3, 'きょう朝\n'])
  const drawn = (deco) => { let found = null; deco.between(0, 9, (_from, _to, { spec }) => { found ??= spec.widget?.drawn ?? null }); return found }
  assert.equal(drawn(state.field(previewField).deco), drawn(before), '変換中は描き直さない')
  state = state.update({ effects: setComposing.of(false) }).state
  assert.notEqual(drawn(state.field(previewField).deco), drawn(before))
  assert.deepEqual([frames(state), state.selection.main.head], [[0], 3])
})

test('枠：余白を押しても、カーソルを動かさない', async () => {
  const widget = new PolarisWidget(todayModel(await look()), () => ({}), true)
  const blank = { closest: (selector) => (selector.includes('.is-frame') ? {} : null) }
  assert.equal(widget.ignoreEvent({ type: 'mousedown', target: blank }), true)
  const node = widget.toDOM({})
  assert.deepEqual([node.className, node.children[0].className], ['cm-polaris-frame', 'cm-polaris is-frame'])
  assert.equal(new PolarisWidget({ loading: true }, () => ({}), true).updateDOM(node, { requestMeasure() {}, scrollDOM: { scrollTop: 0, getBoundingClientRect: () => ({ top: 0 }) } }), true)
  assert.deepEqual([node.children.length, node.children[0].textContent], [1, '目標と仕事を読み込んでいます'])
  assert.equal(widget.eq(new PolarisWidget(todayModel(await look()), () => ({}))), false)
})

test('枠：高さが変わっても、下で書いている行を動かさない。いちばん上を見ているときと、読んでいて枠が見えているときは、そのまま', async () => {
  // own は、エディターが自分で合わせた分。
  const cases = [[{ scrollTop: 50, hasFocus: true, bottom: 100 }, 80], [{ scrollTop: 0, hasFocus: true, bottom: 100 }, 0], [{ scrollTop: 50, hasFocus: false, bottom: 100 }, 50], [{ scrollTop: 500, hasFocus: false, bottom: -10 }, 530], [{ scrollTop: 500, hasFocus: true, bottom: -10, own: 30 }, 530]]
  for (const [{ scrollTop, hasFocus, bottom, own = 0 }, want] of cases) {
    const widget = new PolarisWidget(todayModel(await look()), () => ({}), true)
    const dom = widget.toDOM({})
    const scrollDOM = { scrollTop, getBoundingClientRect: () => ({ top: 0 }) }
    let grown = 0
    const line = { isConnected: true, getBoundingClientRect: () => ({ top: 200 + grown - (scrollDOM.scrollTop - scrollTop), bottom: 220 }) }
    dom.getBoundingClientRect = () => ({ bottom })
    dom.parentElement = { children: [dom, line] }
    const asked = []
    widget.updateDOM(dom, { hasFocus, scrollDOM, requestMeasure: (request) => { if (request) asked.push(request) } })
    grown = 30
    for (const { read } of asked) read()
    scrollDOM.scrollTop += own
    await null
    assert.equal(scrollDOM.scrollTop, want)
  }
})

test('枠：描く前に高さが2回変わっても、初めの位置をもとに1回だけ直す', async () => {
  const widget = new PolarisWidget(todayModel(await look()), () => ({}), true)
  const dom = widget.toDOM({})
  const scrollDOM = { scrollTop: 500, getBoundingClientRect: () => ({ top: 0 }) }
  let grown = 0
  const line = { isConnected: true, getBoundingClientRect: () => ({ top: 200 + grown - (scrollDOM.scrollTop - 500), bottom: 220 }) }
  dom.getBoundingClientRect = () => ({ bottom: -10 })
  dom.parentElement = { children: [dom, line] }
  const asked = []
  const view = { hasFocus: true, scrollDOM, requestMeasure: (request) => { if (request) asked.push(request) } }
  const change = async (by) => {
    widget.updateDOM(dom, view)
    grown += by
  }
  change(30)
  change(50)
  for (const { read } of asked.splice(0)) read()
  await null
  assert.equal(scrollDOM.scrollTop, 580)
  // 直したあとの変わりは、また新しく控える。
  change(-20)
  for (const { read } of asked.splice(0)) read()
  await null
  assert.equal(scrollDOM.scrollTop, 560)
})

test('枠とブロックの部品は、互いに使い回さない', async () => {
  const model = todayModel(await look())
  const [block, frame] = [false, true].map((as) => new PolarisWidget(model, () => ({}), as))
  const editor = { requestMeasure() {}, scrollDOM: { scrollTop: 0, getBoundingClientRect: () => ({ top: 0 }) } }
  assert.deepEqual([block.updateDOM(frame.toDOM({}), editor), frame.updateDOM(block.toDOM({}), editor)], [false, false])
  assert.deepEqual([block.updateDOM(block.toDOM({}), editor), frame.updateDOM(frame.toDOM({}), editor)], [true, true])
})

test('右の列の「入れる」：日のノートがあり、枠がなく、日を使う人にだけ出す。自分の形の人には出さない', () => {
  const daily = { path: '日記/2027-01-15.md', frame: false, problem: null, own: false }
  assert.equal(offersBlock(daily), true)
  assert.equal(offersBlock({ ...daily, problem: { key: 'polaris.place.standard' } }), true)
  for (const more of [{ path: null }, { frame: true }, { problem: { key: 'polaris.place.off' } }, { own: true }]) assert.equal(offersBlock({ ...daily, ...more }), false)
})

test('本文のリンクの、ないノートの場所から、リンクに書いた名前。計画のフォルダーの外の計画のノートも見分ける', () => {
  assert.equal(periodLinkName('日記/2027-W05.md', '日記'), '2027-W05')
  assert.equal(periodLinkName('2027-W05.md', ''), '2027-W05')
  assert.equal(periodLinkName('月記/2027年3月.md', '日記'), '月記/2027年3月')
  assert.equal(periodLinkName('が/2027-W05.md'.normalize('NFD'), 'が'), '2027-W05')
  const places = { dailyFolder: '日記', dailyFormat: 'YYYY-MM-DD', sheetFolder: '01_計画', otherDaily: null, own: [{ period: 'monthly', folder: '月記', format: 'YYYY年M月' }] }
  assert.deepEqual(['月記/2027年3月.md', '01_計画/2027-W02.md', '日記/2027-01-15.md', '月記/メモ.md'].map((rel) => isPlanNote(places, rel)), [true, true, false, false])
  assert.equal(isPlanNote(null, '月記/2027年3月.md'), false)
})

// ---- 右の列 ----

function side(extra = {}) {
  const box = new El('section')
  const data = new Map()
  const store = { get: (key, fallback) => (data.has(key) ? data.get(key) : fallback), set: (key, value) => data.set(key, value) }
  const made = createTaskSide({ box, store, keyOf: (name) => `${name}:v`, today: () => TODAY, onOpen() {}, onTrash() {}, onCreate() {}, onSoonDays() {}, onCheck() {}, ...extra })
  return { box, saved: data, ...made }
}
const OLD = { tasks: [{ path: 'Tasks/請求書.md', title: '請求書', status: 'Not started', start: '', due: '2027-01-18', parentTitle: '', parentPath: null }] }
const rows = (box, key) => box.find(`polaris-side-${key}`)[0].find('li').map((li) => [li.children[1].textContent, li.find('task-meta')[0]?.textContent ?? ''])

test('右の列：今日の仕事は時刻、これからの仕事は予定日の順で期日超過も分かり、その下に前からの区分が出る', async () => {
  const files = { '03_タスク/遅れ.md': task('', '2027-01-10'), '03_タスク/日なし.md': task('', ''), '03_タスク/来月.md': task('', '2027-02-03') }
  const s = side()
  s.update(OLD)
  s.setPolaris({ view: await look({ files }), noBlock: false })
  assert.deepEqual(rows(s.box, 'today'), [['動画の題を3つ書く', '7:30'], ['動画の構成を書く', '20:00'], ['問題集を8問解く', '21:00'], ['知人にお礼の連絡をする', '']])
  assert.deepEqual(rows(s.box, 'upcoming'), [['遅れ', '1/10 期日超過'], ['記事の下書きを書く', '1/18'], ['来月', '2/3'], ['日なし', '']])
  assert.equal(s.box.find('task-overdue').length, 1)
  const order = s.box.children.map((c) => c.className)
  assert.deepEqual(order.slice(0, 5), ['task-side-head', 'task-side-fold polaris-side-today', 'task-side-fold polaris-side-upcoming', 'polaris-side-old', 'task-side-fold task-side-soon'])
  assert.equal(s.box.find('polaris-side-old')[0].textContent, 'NoteDock のタスク')
})

test('右の列：連動していなければ、中身も覚える開閉も今までと同じ。外すと元に戻る', async () => {
  const plain = side()
  plain.update(OLD)
  const linked = side()
  linked.update(OLD)
  linked.setPolaris(null)
  const dump = (el) => [el.tag, el.className, el.own, el.dataset, el.attributes, el.children.map((c) => (c instanceof El ? dump(c) : c))]
  assert.deepEqual(dump(linked.box), dump(plain.box))
  linked.setPolaris({ view: await look(), noBlock: false })
  assert.notDeepEqual(dump(linked.box), dump(plain.box))
  linked.setPolaris(null)
  assert.deepEqual(dump(linked.box), dump(plain.box))
  assert.equal(linked.saved.size, 0)
})

test('右の列：同じ答えなら描き直さない。開閉は区分ごとに覚え、前からの区分の開閉と混ざらない', async () => {
  const s = side()
  s.update(OLD)
  const view = await look()
  s.setPolaris({ view, noBlock: false })
  const first = s.box.children[1]
  s.setPolaris({ view: structuredClone(view), noBlock: false })
  assert.equal(s.box.children[1], first)
  s.box.find('polaris-today')[0].fire('click')
  assert.equal(s.box.find('polaris-side-today')[0].find('li').length, 0)
  assert.equal(s.box.find('polaris-side-upcoming')[0].find('li').length, 1)
  assert.deepEqual([...s.saved], [['polaris-side-folds:v', { today: false, upcoming: true }]])
  assert.equal(document.activeElement, s.box.find('polaris-today')[0], '開閉のあと、キーで続けて操作できる')
  document.activeElement = null
})

test('右の列：「入れる」はブロックがないときだけ出し、押すと insert を呼ぶ。仕事を押すと open、チェックは check', async () => {
  const calls = []
  const s = side({ polarisAct: { ...ALL, add: () => calls.push('add'), insert: () => calls.push('insert'), open: (rel) => calls.push(rel), check: (...args) => calls.push(args) } })
  s.update(OLD)
  const view = await look()
  s.setPolaris({ view, noBlock: false })
  assert.deepEqual(s.box.find('polaris-side-note'), [])
  s.setPolaris({ view, noBlock: true })
  assert.equal(s.box.find('polaris-side-note')[0].textContent, 'このノートに目標の表がありません 入れる')
  s.box.find('polaris-insert')[0].fire('click')
  const today = s.box.find('polaris-side-today')[0]
  today.find('task-open')[1].fire('click')
  const box = today.find('task-check')[3]
  box.checked = true
  box.fire('change')
  assert.equal(s.box.find('new')[0].textContent, '＋ 仕事を足す')
  s.box.find('new')[0].fire('click')
  assert.deepEqual(calls, ['insert', '03_タスク/動画の構成を書く.md', [view.tasks[3].id, true], 'add'])
  assert.equal(today.find('polaris-plain')[0].tag, 'span', '文字だけの仕事は押すものにしない')
})

test('右の列：足す操作がつながっていなければ前からの「新しいタスク」、見るだけなら何も出さず、チェックも押せない', async () => {
  const view = await look()
  assert.equal(sideModel(view).add, 'notedock')
  assert.equal(sideModel(view, ALL).add, 'polaris')
  const locked = { ...view, readOnly: { key: 'polaris.readonly.truncated' } }
  const s = side({ polarisAct: ALL })
  s.setPolaris({ view: locked, noBlock: false })
  assert.deepEqual(s.box.find('new'), [])
  assert.ok(s.box.find('polaris-side-today')[0].find('task-check').every((box) => box.disabled))
  const before = side()
  before.setPolaris({ view, noBlock: false })
  assert.equal(before.box.find('new')[0].textContent, '＋ 新しいタスク')
})

test('右の列：前からのタスクが1件もなければ、その見出しも案内も出さない。仕事が0件なら「ありません」', async () => {
  const s = side()
  s.update({ tasks: [] })
  const view = await look()
  s.setPolaris({ view: { ...view, tasks: [], upcoming: [] }, noBlock: false })
  assert.deepEqual(s.box.children.map((c) => c.className), ['task-side-head', 'task-side-fold polaris-side-today', 'task-side-fold polaris-side-upcoming'])
  assert.deepEqual(s.box.find('task-empty').map((p) => p.textContent), ['ありません', 'ありません'])
  s.setPolaris(null)
  assert.equal(s.box.find('task-side-howto').length, 1)
})

test('polarisFolds：初めはどちらも開き、使えない値は開いているとみなす', () => {
  assert.deepEqual([polarisFolds(null), polarisFolds({ today: false, x: 1 }), polarisFolds('x')], [{ today: true, upcoming: true }, { today: false, upcoming: true }, { today: true, upcoming: true }])
})

test('足す画面で選ぶもの：先頭は「決めない」。選んだプロジェクトの目標を今年から今週へ並べ、なければその旨。同じ名前はフォルダーまで書く', async () => {
  const project = (extra) => `---\n状態: 進行中\n${extra}---\n`
  const view = await look({ files: { '02_プロジェクト/片づけ.md': project('カテゴリー: 家のこと\n並び: 3\n'), '02_プロジェクト/しまった/資格の勉強.md': project('並び: 4\n'), '02_プロジェクト/休み中.md': '---\n状態: 休み\n---\n' } })
  const choices = projectChoices(view.projects)
  assert.deepEqual(choices.map(({ id, text }) => [id, text]), [
    ['', '決めない'], ['02_プロジェクト/動画づくり.md', '動画づくり（仕事）'], ['02_プロジェクト/資格の勉強.md', '02_プロジェクト/資格の勉強（勉強）'],
    ['02_プロジェクト/片づけ.md', '片づけ（家のこと）'], ['02_プロジェクト/しまった/資格の勉強.md', '02_プロジェクト/しまった/資格の勉強'],
  ])
  assert.equal(choices[1].goals, '例：動画の発信を仕事の柱にする → 例：動画を12本公開する → 例：動画を4本公開する → 例：1本目を公開する')
  assert.deepEqual([choices[0].goals, choices[0].note, choices[3].goals, choices[3].note], ['', '目標にはつながりません。プロジェクトを選ぶと、つながる目標がここに出ます。', '', 'このプロジェクトにつながる目標は、まだありません。'])
})
