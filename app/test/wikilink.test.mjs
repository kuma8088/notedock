import assert from 'node:assert/strict'
import { test } from 'node:test'

import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'

import { findHeading, wikiLinkCompletion } from '../src/complete.mjs'
import { parseWikiLink, resolveHref, resolveWikiTarget, wikiLinkOf } from '../src/links.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { noteContext, previewField, setMode } from '../src/preview.mjs'
import { WikiLinkWidget } from '../src/widgets.mjs'
import { parsed } from './parsed.mjs'

const KNOWN = new Set([
  'Home.md',
  'README.md',
  'a/README.md',
  'a/b.md',
  'a/note.md',
  'b/note.md',
  'c/deep/note.md',
  'c/only.md',
  'x/y/z.md',
  'p/x/y/z.md',
  '日本語 ノート.md',
])

function make(doc, { cursor = doc.length, path = 'a/b.md', known = KNOWN } = {}) {
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of({ path, known }), previewField],
  }))
}

function wikiNodes(state) {
  const found = []
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === 'WikiLink') found.push(state.doc.sliceString(node.from, node.to))
    },
  })
  return found
}

function widgets(state) {
  const found = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    if (deco.spec.widget instanceof WikiLinkWidget) found.push(deco.spec.widget.link)
  })
  return found
}

test('[[ ]]の中身を名前、見出し、別名に分ける', () => {
  assert.deepEqual(parseWikiLink('名前'), { file: '名前', anchor: '', alias: '' })
  assert.deepEqual(parseWikiLink('名前|別名'), { file: '名前', anchor: '', alias: '別名' })
  assert.deepEqual(parseWikiLink('名前#見出し'), { file: '名前', anchor: '見出し', alias: '' })
  assert.deepEqual(parseWikiLink('名前#見出し#小見出し|別名'), { file: '名前', anchor: '見出し#小見出し', alias: '別名' })
  assert.deepEqual(parseWikiLink('#見出し'), { file: '', anchor: '見出し', alias: '' })
  assert.deepEqual(parseWikiLink(' 名前 | 別名 '), { file: '名前', anchor: '', alias: '別名' })
  assert.deepEqual(parseWikiLink('名前\\|別名'), { file: '名前', anchor: '', alias: '別名' }, '表のマスの書き方')
  for (const empty of ['', ' ', '|', '#', '|別名']) assert.equal(parseWikiLink(empty), null, empty)
})

test('名前が1つだけならVaultのどこにあっても見つける', () => {
  assert.equal(resolveWikiTarget('a/b.md', 'only', KNOWN).path, 'c/only.md')
  assert.equal(resolveWikiTarget('a/b.md', 'only', KNOWN).exists, true)
})

test('大文字と小文字を区別せず、.mdはあってもなくてもよい', () => {
  assert.equal(resolveWikiTarget('Home.md', 'ONLY', KNOWN).path, 'c/only.md')
  assert.equal(resolveWikiTarget('Home.md', 'only.md', KNOWN).path, 'c/only.md')
  assert.equal(resolveWikiTarget('Home.md', 'home', KNOWN).path, 'Home.md')
})

test('同じ名前が複数あれば、同じフォルダーを選ぶ', () => {
  assert.equal(resolveWikiTarget('a/b.md', 'note', KNOWN).path, 'a/note.md')
  assert.equal(resolveWikiTarget('b/other.md', 'note', KNOWN).path, 'b/note.md')
  assert.equal(resolveWikiTarget('a/b.md', 'README', KNOWN).path, 'a/README.md', '一番上より同じフォルダー')
})

test('同じフォルダーになければ、一番上、短いパス、名前順で選ぶ', () => {
  assert.equal(resolveWikiTarget('Home.md', 'README', KNOWN).path, 'README.md')
  assert.equal(resolveWikiTarget('c/only.md', 'README', KNOWN).path, 'README.md')
  assert.equal(resolveWikiTarget('Home.md', 'note', KNOWN).path, 'a/note.md', '同じ深さなら名前順')
  assert.equal(resolveWikiTarget('c/only.md', 'note', KNOWN).path, 'a/note.md', '短いパスが先')
})

test('パス付きは一番上から探し、なければ途中からのパスとして探す', () => {
  assert.equal(resolveWikiTarget('Home.md', 'x/y/z', KNOWN).path, 'x/y/z.md')
  assert.equal(resolveWikiTarget('Home.md', 'y/z', KNOWN).path, 'x/y/z.md', '短いパスが先')
  assert.equal(resolveWikiTarget('Home.md', 'c/deep/note', KNOWN).path, 'c/deep/note.md')
  assert.equal(resolveWikiTarget('Home.md', 'deep/note', KNOWN).path, 'c/deep/note.md')
})

test('パス付きは同じフォルダーより一番上を先に見る', () => {
  const known = new Set(['decisions/log.md', 'old/decisions/log.md', 'old/Home.md', 'old/only/here.md'])
  assert.equal(resolveWikiTarget('old/Home.md', 'decisions/log', known).path, 'decisions/log.md')
  assert.equal(resolveWikiTarget('old/Home.md', 'only/here', known).path, 'old/only/here.md', '一番上になければ同じフォルダーから')
})

test('./ と ../ は開いているノートから、/ は一番上からだけ探す', () => {
  assert.equal(resolveWikiTarget('a/b.md', './note', KNOWN).path, 'a/note.md')
  assert.equal(resolveWikiTarget('c/deep/x.md', '../only', KNOWN).path, 'c/only.md')
  assert.equal(resolveWikiTarget('a/b.md', '/README', KNOWN).path, 'README.md')
  assert.equal(resolveWikiTarget('a/b.md', '/only', KNOWN).exists, false)
  assert.equal(resolveWikiTarget('a/b.md', '../../x', KNOWN), null, 'Vaultの外へは出ない')
})

test('見つからないときは、作る場所のパスを返す', () => {
  assert.deepEqual(resolveWikiTarget('a/b.md', 'ない', KNOWN), { path: 'ない.md', exists: false })
  assert.deepEqual(resolveWikiTarget('a/b.md', 'd/ない', KNOWN), { path: 'd/ない.md', exists: false })
})

test('ノートの一覧がまだないときは、あるものとして扱う', () => {
  assert.deepEqual(resolveWikiTarget('a/b.md', 'x', null), { path: 'x.md', exists: true })
})

test('表示する文字と行き先を作る', () => {
  const ctx = { path: 'a/b.md', known: KNOWN }
  assert.deepEqual(wikiLinkOf('only', ctx), { label: 'only', href: '/c/only.md', missing: false })
  assert.deepEqual(wikiLinkOf('only|別名', ctx), { label: '別名', href: '/c/only.md', missing: false })
  assert.deepEqual(wikiLinkOf('only#見出し', ctx), { label: 'only > 見出し', href: '/c/only.md#%E8%A6%8B%E5%87%BA%E3%81%97', missing: false })
  assert.deepEqual(wikiLinkOf('only#a#b', ctx), { label: 'only > a > b', href: '/c/only.md#a%23b', missing: false })
  assert.deepEqual(wikiLinkOf('#見出し', ctx), { label: '見出し', href: '#%E8%A6%8B%E5%87%BA%E3%81%97', missing: false })
  assert.deepEqual(wikiLinkOf('ない', ctx), { label: 'ない', href: '/ない.md', missing: true })
  assert.equal(wikiLinkOf('', ctx), null)
})

test('見つからない名前は、新しいノート用のフォルダーに作る。パス付きは書いてあるとおりの場所に作る', () => {
  const ctx = { path: 'a/b.md', known: KNOWN, newNoteDir: '00_INBOX' }
  assert.equal(wikiLinkOf('ない', ctx).href, '/00_INBOX/ない.md')
  assert.equal(wikiLinkOf('ない#見出し', ctx).href, '/00_INBOX/ない.md#%E8%A6%8B%E5%87%BA%E3%81%97')
  assert.equal(wikiLinkOf('d/ない', ctx).href, '/d/ない.md')
  assert.equal(wikiLinkOf('./ない', ctx).href, '/a/ない.md')
  assert.equal(wikiLinkOf('/ない', ctx).href, '/ない.md', '一番上と書いてあれば一番上')
  assert.equal(wikiLinkOf('only', ctx).href, '/c/only.md')
  assert.equal(wikiLinkOf('a:b', ctx).href, '/00_INBOX/a-b.md', 'ほかの方法で作るときと同じくファイル名に使えない文字を置き換える')
})

test('新しいノート用のフォルダーが一番上なら、名前だけのリンクは一番上に作る', () => {
  const ctx = { path: 'a/b.md', known: KNOWN, newNoteDir: '' }
  assert.equal(wikiLinkOf('ない', ctx).href, '/ない.md')
  assert.equal(wikiLinkOf('a:b', ctx).href, '/a-b.md', '一番上でもファイル名に使えない文字は置き換える')
  const here = { path: 'a/b.md', known: KNOWN, newNoteDir: 'a' }
  assert.equal(wikiLinkOf('ない', here).href, '/a/ない.md', '今のノートと同じフォルダー')
})

test('行き先は既存のリンクの処理で元のパスに戻る', () => {
  const ctx = { path: 'a/b.md', known: KNOWN }
  for (const [inner, path, anchor] of [
    ['日本語 ノート', '日本語 ノート.md', ''],
    ['only#見出し', 'c/only.md', '見出し'],
    ['only#a#b', 'c/only.md', 'a#b'],
    ['#見出し', 'a/b.md', '見出し'],
    ['100% 完了', '100% 完了.md', ''],
    ['a(1)?', 'a(1)?.md', ''],
  ]) {
    const target = resolveHref(ctx.path, wikiLinkOf(inner, ctx).href)
    assert.deepEqual(target, { path, anchor }, inner)
  }
})

test('ノート以外のファイルは、開けないものとして見せる', () => {
  const ctx = { path: 'a/b.md', known: KNOWN }
  assert.deepEqual(wikiLinkOf('https://example.com/a', ctx), { label: 'https://example.com/a', href: null, missing: true }, 'URLはノートとして作らない')
  assert.notEqual(wikiLinkOf('A: 題名', ctx).href, null, 'コロンのある名前はURLではない')
  for (const inner of ['絵.png', 'a/資料.pdf', '音.wav', 'メモ.txt', 'x.canvas']) {
    assert.deepEqual(wikiLinkOf(inner, ctx), { label: inner, href: null, missing: true }, inner)
  }
  assert.equal(wikiLinkOf('v1.2の変更点', ctx).href, '/v1.2の変更点.md', '名前に点があるノートは開ける')
})

test('文中の[[ ]]を読み取る', () => {
  assert.deepEqual(wikiNodes(make('前 [[only]] 中 [[a/b|別名]] 後\n')), ['[[only]]', '[[a/b|別名]]'])
  assert.deepEqual(wikiNodes(make('**[[only]]**\n')), ['[[only]]'])
  assert.deepEqual(wikiNodes(make('- [[only]]\n')), ['[[only]]'])
  assert.deepEqual(wikiNodes(make('> [[only]]\n')), ['[[only]]'])
})

test('[[ ]]として読まないものを間違えない', () => {
  for (const text of [
    '![[絵.png]]\n',
    '`[[only]]`\n',
    '```\n[[only]]\n```\n',
    '    [[only]]\n',
    '\\[[only]]\n',
    '[[1]](https://example.com)\n',
    '[[]]\n',
    '[[ ]]\n',
    '[[a]\n',
    '[[a\nb]]\n',
    '[[a[b]]\n',
    '---\ntitle: "[[only]]"\n---\n',
    '$[[a]]$\n',
  ]) {
    assert.deepEqual(wikiNodes(make(text)), [], text)
  }
})

test('閉じていれば表示を整え、ファイルの文字は変えない', () => {
  const text = '前 [[only|別名]] 後\n\n次\n'
  const state = make(text)
  assert.deepEqual(widgets(state), [{ label: '別名', href: '/c/only.md', missing: false }])
  assert.equal(state.doc.toString(), text)
})

test('カーソルが触れているときは元の文字を見せる', () => {
  const text = '前 [[only|別名]] 後\n\n次\n'
  assert.equal(widgets(make(text, { cursor: text.indexOf('only') })).length, 0)
})

test('のぞくだけの表示（reading）ではカーソルがあっても表示を整え、ソースでは整えない', () => {
  const text = '[[only]]\n'
  const state = make(text, { cursor: 2 })
  const reading = state.update({ effects: setMode.of('reading') }).state
  assert.equal(widgets(reading).length, 1)
  const source = state.update({ effects: setMode.of('source') }).state
  assert.equal(widgets(source).length, 0)
})

test('見つからないノートは印を付ける', () => {
  assert.equal(widgets(make('[[ない]]\n\n次\n', { cursor: 8 }))[0].missing, true)
})

function completionAt(doc, notes = [...KNOWN], path = 'a/b.md', extra = {}) {
  const state = make(doc, { path })
  const source = wikiLinkCompletion({ notes: () => notes, known: () => KNOWN, currentPath: () => path, ...extra })
  return source({
    matchBefore(re) {
      const match = new RegExp(`(?:${re.source})$`).exec(doc.slice(doc.lastIndexOf('\n') + 1))
      return match ? { from: doc.length - match[0].length, to: doc.length, text: match[0] } : null
    },
    state,
    pos: doc.length,
  })
}

test('コードの中では候補を出さない', () => {
  assert.equal(completionAt('```bash\nif [[ -f x'), null, 'コード枠')
  assert.equal(completionAt('前 `[[a'), null, '文中のコード')
  assert.notEqual(completionAt('```bash\nx\n```\n\n[[a'), null, 'コード枠の後ろでは出す')
})

test('[[と打つとノートの候補が出て、開いたときにそのノートへ着く短い名前が入る', () => {
  const result = completionAt('前 [[on')
  assert.equal(result.from, 4)
  const byPath = new Map(result.options.map((option) => [option.notePath, option]))
  assert.equal(byPath.get('c/only.md').label, 'only')
  assert.equal(byPath.get('a/note.md').label, 'note', '同じフォルダーなので名前だけで着く')
  assert.equal(byPath.get('b/note.md').label, 'b/note', '名前だけだと別のノートへ行く')
  for (const option of result.options) {
    assert.equal(resolveWikiTarget('a/b.md', option.label, KNOWN).path, option.notePath, option.label)
  }
})

test('[[#と打つと開いているノートの見出しの候補が出る', () => {
  const doc = '# 大見出し\n\n## 小見出し\n\n[[#'
  const result = completionAt(doc)
  assert.equal(result.from, doc.length)
  assert.deepEqual(result.options.map((option) => option.label), ['大見出し', '小見出し'])
})

test('[[の外や、別名を打っているときは候補を出さない', () => {
  assert.equal(completionAt('[x'), null)
  assert.equal(completionAt('[[a|別'), null)
  assert.equal(completionAt('[[ない名前#見'), null, 'ないノートの見出しは出さない')
  assert.equal(completionAt('[[a]] 後'), null)
})

test('#で続く見出しを順にたどる', () => {
  const headings = [
    { text: '前', slug: '前' },
    { text: '小', slug: '小' },
    { text: '大', slug: '大' },
    { text: '小', slug: '小' },
    { text: 'a#b', slug: 'ab' },
  ]
  assert.equal(findHeading(headings, '大#小'), headings[3], '大の後ろの小')
  assert.equal(findHeading(headings, '小'), headings[1])
  assert.equal(findHeading(headings, 'a#b'), headings[4], '#を含む見出し')
  assert.equal(findHeading(headings, '大#ない'), headings[2], '途中までたどれたらそこへ')
  assert.equal(findHeading(headings, '^abc'), null, 'ブロックへのリンクはノートを開くだけ')
})

test('別名も候補に出し、選んだら [[本当の名前|別名]] と入れる。一覧にないノートと、[[ の中に書けない別名は出さない', () => {
  const aliases = () => [
    { path: 'c/only.md', aliases: ['唯一', 'a|b', 'x]y'] },
    { path: 'b/note.md', aliases: ['別のノート'] },
    { path: 'なし.md', aliases: ['消えた'] },
  ]
  const result = completionAt('前 [[唯', [...KNOWN], 'a/b.md', { aliases })
  const alias = result.options.filter((option) => option.apply.name === 'applyAlias')
  assert.deepEqual(alias.map((option) => [option.label, option.target]), [['唯一', 'only'], ['別のノート', 'b/note']])
  assert.equal(result.filter, true)
  // 選んだときに入れる文字。
  const state = make('前 [[唯', { path: 'a/b.md' })
  let inserted = null
  const view = { state, dispatch: (spec) => { inserted = spec.changes.insert } }
  alias[0].apply(view, alias[0], result.from, state.doc.length)
  assert.equal(inserted, 'only|唯一]]')
})

test('[[ノート# と打つと、そのノートの見出しの候補が出る。ノートはリンクを押したときに開くノートと同じ解き方で決める', async () => {
  const asked = []
  const noteHeadings = async (path) => {
    asked.push(path)
    return [{ level: 1, text: '大' }, { level: 2, text: '小' }]
  }
  const doc = '前 [[note#'
  const result = await completionAt(doc, [...KNOWN], 'a/b.md', { noteHeadings })
  assert.deepEqual(asked, ['a/note.md'], '同じ名前が2つあれば、同じフォルダーのノート')
  assert.equal(result.from, doc.length)
  assert.deepEqual(result.options.map((option) => [option.label, option.detail]), [['大', '見出し1'], ['小', '見出し2']])
  await completionAt('[[b/note#小', [...KNOWN], 'a/b.md', { noteHeadings })
  assert.equal(asked.at(-1), 'b/note.md')
  // 読めなかったときは出さない。
  assert.equal(await completionAt('[[only#', [...KNOWN], 'a/b.md', { noteHeadings: async () => null }), null)
})

test('[[開いているノート# は、今の中身の見出しを出す（保存前の見出しも）', async () => {
  const doc = '# 保存前の見出し\n\n[[b#'
  const result = await completionAt(doc, [...KNOWN], 'a/b.md', { noteHeadings: async () => { throw new Error('読まない') } })
  assert.deepEqual(result.options.map((option) => option.label), ['保存前の見出し'])
})

test('[[# と [[ノート# の見出しの候補は、ノートに書いてある順。打った文字で絞っても順のまま（CodeMirror に並べ替えさせない）', async () => {
  const doc = '# 進め方\n\n## 概要\n\n## 残っていること\n\n## 目標の進め方\n\n'
  const here = completionAt(doc + '[[#')
  assert.equal(here.filter, false)
  assert.equal(here.validFor, undefined, '1文字ごとに出し直す（絞り込みを自分で行うため）')
  assert.deepEqual(here.options.map((option) => option.label), ['進め方', '概要', '残っていること', '目標の進め方'])
  const narrowed = completionAt(doc + '[[#進め')
  assert.equal(narrowed.filter, false)
  assert.deepEqual(narrowed.options.map((option) => option.label), ['進め方', '目標の進め方'])
  const noteHeadings = async () => [{ level: 1, text: 'Zeta' }, { level: 2, text: 'alpha' }, { level: 2, text: 'Beta ALPHA' }]
  const other = await completionAt('[[only#', [...KNOWN], 'a/b.md', { noteHeadings })
  assert.equal(other.filter, false)
  assert.equal(other.validFor, undefined)
  assert.deepEqual(other.options.map((option) => option.label), ['Zeta', 'alpha', 'Beta ALPHA'])
  const otherNarrowed = await completionAt('[[only#ALP', [...KNOWN], 'a/b.md', { noteHeadings })
  assert.deepEqual(otherNarrowed.options.map((option) => option.label), ['alpha', 'Beta ALPHA'], '大文字と小文字は区別しない')
  assert.equal(otherNarrowed.from, '[[only#'.length)
})

test('[[#親#子 と [[ノート#親#子 で候補を選ぶと、最後の # のあとだけが替わり、親の見出しは残る', async () => {
  const headings = '# 親\n\n## 子見出し\n\n# 別\n\n## 子見出し\n\n'
  // 候補を選んだときと同じく apply を呼び、できた文を返す。
  const pick = (doc, result) => {
    const state = make(doc, { path: 'a/b.md' })
    let out = null
    const view = { state, dispatch: (spec) => { out = doc.slice(0, spec.changes.from) + spec.changes.insert + doc.slice(spec.changes.to) } }
    const option = result.options[0]
    option.apply(view, option, result.from, doc.length)
    return out.slice(out.lastIndexOf('\n') + 1)
  }
  const own = headings + '[[#親#子'
  const here = completionAt(own)
  assert.equal(here.from, own.length - 1)
  assert.equal(pick(own, here), '[[#親#子見出し]]')
  const other = headings + '[[only#親#子'
  const there = await completionAt(other, [...KNOWN], 'a/b.md', { noteHeadings: async () => [{ level: 1, text: '親' }, { level: 2, text: '子見出し' }] })
  assert.equal(there.from, other.length - 1)
  assert.equal(pick(other, there), '[[only#親#子見出し]]')
})
