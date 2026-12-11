import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CompletionContext } from '@codemirror/autocomplete'
import { EditorSelection, EditorState } from '@codemirror/state'

import { hashContext, headingNames, mergeTags, nextHashMark, tagChoices, tagCompletion } from '../src/complete.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { parsed } from './parsed.mjs'

// # の補完（M2）。候補の出し方は DOM に頼らないので、本物の CompletionContext で確かめる。
// 印の移り変わり（nextHashMark）もここで確かめる。キー（Enter・Tab・矢印）と見た目は、EditorView が要る（node には DOM がない）ので、
// 画面の確認のスクリプトで確かめ、項目ごとの期待と実際を証拠のフォルダーに残す。

const SERVER = [
  { name: '家仕事', count: 10 },
  { name: '読書', count: 9 },
  { name: '仕組み', count: 5 },
  { name: '仕事', count: 3 },
  { name: 'Work', count: 2 },
]

function make(doc, cursor = doc.length) {
  return parsed(EditorState.create({ doc, selection: EditorSelection.cursor(cursor), extensions: [noteMarkdown()] }))
}

function complete(doc, { server = SERVER, cursor = doc.length } = {}) {
  const state = make(doc, cursor)
  return { state, result: tagCompletion({ tags: () => server })(new CompletionContext(state, cursor, false)) }
}

const labels = (result) => result?.options.map((option) => option.label) ?? null

// 候補を選んだあとの文字。
function pick(doc, label, options = {}) {
  const { state, result } = complete(doc, options)
  const option = result.options.find((item) => item.label === label)
  assert.ok(option, label)
  const to = options.cursor ?? doc.length
  if (typeof option.apply === 'string') return state.update({ changes: { from: result.from, to, insert: option.apply } }).state.doc.toString()
  let current = state
  option.apply({ state, dispatch: (spec) => (current = state.update(spec).state) }, option, result.from, to)
  return current.doc.toString()
}

const TAGS_ALL = ['#家仕事', '#読書', '#仕組み', '#仕事', '#Work']

test('行の頭で # を打つと、見出し1〜4のあとにタグが件数の多い順で出る', () => {
  const { result } = complete('#')
  assert.equal(result.from, 0)
  assert.equal(result.filter, false)
  assert.deepEqual(labels(result), [...headingNames(), ...TAGS_ALL])
  assert.deepEqual(headingNames(), ['見出し1', '見出し2', '見出し3', '見出し4'])
  assert.deepEqual(result.options.slice(0, 4).map((option) => option.detail), ['#', '##', '###', '####'])
  assert.ok(result.options.every((option) => option.hashKind), '# の候補の印')
})

test('行の頭の ## 〜 #### では見出しだけ。##### では出さない', () => {
  assert.deepEqual(labels(complete('##').result), headingNames())
  assert.deepEqual(labels(complete('前\n\n####').result), headingNames())
  assert.equal(complete('#####').result, null)
})

test('行の頭は、# の前に空白が3つまで。4つはコードの字下げなので出さない', () => {
  assert.equal(complete('   #').result.from, 3)
  assert.deepEqual(labels(complete('   ##').result), headingNames())
  assert.equal(complete('前\n\n    #').result, null)
  assert.equal(complete('前\n\n\t#').result, null)
})

test('行の頭で # のあとに文字を打つと、タグの候補だけになる', () => {
  assert.deepEqual(labels(complete('#仕').result), ['#仕組み', '#仕事', '#家仕事'])
})

test('行の途中（前が空白か全角の空白）では、タグの候補だけ', () => {
  assert.deepEqual(labels(complete('前 #').result), TAGS_ALL)
  assert.equal(complete('前 #').result.from, 2)
  assert.deepEqual(labels(complete('前　#仕').result), ['#仕組み', '#仕事', '#家仕事'])
  assert.deepEqual(labels(complete('前\t#読').result), ['#読書'])
})

test('箇条書きの記号や引用の > のあとは、行の途中として扱う', () => {
  for (const doc of ['- #', '* #', '1. #', '- [ ] #', '> #', '> - #']) {
    assert.deepEqual(labels(complete(doc).result), TAGS_ALL, doc)
  }
})

test('前が英数字や記号のとき（URL の #、[[# と ](# のあと、## のあと）は出さない', () => {
  for (const doc of ['a#', '前#', 'https://example.com/#', 'x [[#', 'x [[名前#', '[a](#', '[a](b.md#', '前 ##', '#a#', '前 (#']) {
    assert.equal(complete(doc).result, null, doc)
  }
})

test('コードの中と、先頭のプロパティの中では出さない', () => {
  assert.equal(complete('```\n#').result, null, 'コードの囲み')
  assert.equal(complete('```\nx #').result, null, 'コードの囲みの途中')
  assert.equal(complete('前 `#').result, null, '閉じる前の行内コード')
  assert.equal(complete('前 `a #b` 後', { cursor: 6 }).result, null, '行内コード')
  assert.equal(complete('---\ntags: #\n---\n本文', { cursor: 11 }).result, null, 'プロパティ')
  assert.equal(complete('---\n#\n---\n', { cursor: 5 }).result, null, 'プロパティの行の頭')
  assert.deepEqual(labels(complete('---\na: 1\n---\n#').result), [...headingNames(), ...TAGS_ALL], 'プロパティのあと')
  assert.deepEqual(labels(complete('```\nx\n```\n\n前 #').result), TAGS_ALL, 'コードの囲みのあと')
})

test('# のあとに空白を打つと出さない', () => {
  assert.equal(complete('# ').result, null)
  assert.equal(complete('前 #仕 ').result, null)
})

test('タグは、打った文字で頭が合うものを先に、次に途中に含むもの。それぞれ件数の多い順', () => {
  assert.deepEqual(
    tagChoices(SERVER, '仕').map((tag) => tag.name),
    ['仕組み', '仕事', '家仕事'],
  )
  assert.deepEqual(tagChoices(SERVER, '').map((tag) => tag.name), ['家仕事', '読書', '仕組み', '仕事', 'Work'])
  assert.deepEqual(tagChoices(SERVER, 'w').map((tag) => tag.name), ['Work'], '大文字小文字はそろえる')
  assert.deepEqual(tagChoices([{ name: 'b', count: 1 }, { name: 'a', count: 1 }], '').map((tag) => tag.name), ['a', 'b'], '同じ数なら名前の順')
  assert.deepEqual(tagChoices(SERVER, 'ない'), [])
})

test('合う候補がなければ、候補を出さない', () => {
  assert.equal(complete('前 #ない').result, null)
  assert.equal(complete('前 #', { server: [] }).result, null)
})

test('開いているノートで今打ってあるタグ（保存前のもの）も候補に足す。サーバーにないものは同じ頭の中で後ろ', () => {
  const doc = '#仕上げ と #work と #仕事 を書いた\n\n前 #仕'
  assert.deepEqual(labels(complete(doc).result), ['#仕組み', '#仕事', '#仕上げ', '#家仕事'])
  assert.deepEqual(mergeTags(SERVER, ['work', '新規']).map((tag) => [tag.name, tag.count]).slice(-2), [['Work', 2], ['新規', 0]])
})

test('打っている途中のタグ自身は、開いているノートのタグとして数えない', () => {
  assert.equal(complete('前 #仕', { server: [] }).result, null)
  // 同じタグがほかの所にもあれば出す。
  assert.deepEqual(labels(complete('#仕 です\n\n前 #仕', { server: [] }).result), ['#仕'])
  // カーソルのあとに続く文字も、打っている途中のタグに入れる。
  assert.equal(complete('前 #仕事', { server: [], cursor: 4 }).result, null)
})

test('打ちかけの形（#仕事/ や #-）も、今の決まりのままタグとして候補に出す', () => {
  assert.deepEqual(labels(complete('#仕事/ と #- を書いた\n\n前 #', { server: [] }).result), ['#-', '#仕事/'])
})

test('プロパティの tags も、開いているノートのタグとして足す', () => {
  assert.deepEqual(labels(complete('---\ntags: [読みかけ]\n---\n前 #読', { server: [] }).result), ['#読みかけ'])
})

test('見出しを選ぶと、打った # を「# 」〜「#### 」に置き換える', () => {
  assert.equal(pick('#', '見出し1'), '# ')
  assert.equal(pick('#', '見出し4'), '#### ')
  assert.equal(pick('##', '見出し1'), '# ')
  assert.equal(pick('前\n  ###', '見出し2'), '前\n  ## ')
  assert.equal(pick('#本文', '見出し2', { server: [], cursor: 1 }), '## 本文', 'カーソルのあとの文字は残す')
})

test('今ある見出しの行の頭で # を打っても、候補を出さない（見出しを選ぶと「### # 見出し」に崩れるため）', () => {
  // 「## 見出し」の頭で # を打った形（後ろに # が続く）。
  assert.equal(complete('前\n\n### 見出し', { cursor: 4 }).result, null)
  // 「# 見出し」の # のあとで # を打った形（後ろに空白が続く）。
  assert.equal(complete('前\n\n## 見出し', { cursor: 5 }).result, null)
  assert.equal(complete('前\n\n#\t見出し', { cursor: 4 }).result, null, 'タブ')
  // 文の途中の #タグ の前で # を打った形。
  assert.equal(complete('前 ##仕事', { cursor: 3 }).result, null)
  // 後ろが空白でも、文の途中ならタグの候補は出す。
  assert.deepEqual(labels(complete('前 # 後', { cursor: 3 }).result), TAGS_ALL)
})

test('今ある文の前で # を打ってタグを選んでも、後ろの文は消えない', () => {
  assert.equal(pick('#会議メモを書いた。続き', '#仕事', { cursor: 1 }), '#仕事 会議メモを書いた。続き', '行の頭')
  assert.equal(pick('前 #会議メモを書いた。', '#仕事', { cursor: 3 }), '前 #仕事 会議メモを書いた。', '文の途中')
  assert.equal(pick('前 #仕会議メモ', '#仕事', { cursor: 4 }), '前 #仕事 会議メモ', '打ちかけのあと')
})

test('タグの途中で候補を選ぶと、後ろの文字は空白で離れて残る（分かっている限界）', () => {
  assert.equal(pick('前 #仕事 後', '#仕組み', { cursor: 4 }), '前 #仕組み 事 後')
  assert.equal(pick('前 #仕事', '#仕組み', { cursor: 4 }), '前 #仕組み 事')
})

test('閉じていないプロパティの中でも出さない（1行目が --- で、まだ閉じていない）', () => {
  assert.equal(complete('---\ntags: #').result, null)
  assert.equal(complete('---\n#').result, null)
  assert.equal(complete('---\na: 1\n\n前 #').result, null, '閉じるまでは、どこでも出さない')
  assert.deepEqual(labels(complete('本文\n---\n前 #').result), TAGS_ALL, '2行目からの --- はプロパティではない')
})

test('印の移り変わり（nextHashMark）', () => {
  const OFF = { hash: false, unpicked: false }
  const ON = { hash: true, unpicked: true }
  const PICKED = { hash: true, unpicked: false }
  const step = (value, opts) => nextHashMark(value, { status: 'active', kind: 'tag', docChanged: false, picked: false, ...opts })
  assert.deepEqual(step(OFF, {}), ON, '# の候補が開いたら付ける')
  assert.deepEqual(step(ON, { docChanged: true }), ON, '打ち足して絞られても残る')
  assert.deepEqual(step(ON, { picked: true }), PICKED, '矢印のキーで外す')
  assert.deepEqual(step(PICKED, {}), PICKED, '外したあとは、そのまま')
  assert.deepEqual(step(PICKED, { docChanged: true }), ON, '選んだあとに打ち足したら、付け直す')
  assert.deepEqual(step(PICKED, { status: 'pending', kind: null, docChanged: true }), ON, '読み直しの途中でも、打ち足したら付け直す')
  assert.deepEqual(step(ON, { status: 'pending', kind: null }), ON, '読み直しの途中は、そのまま')
  assert.deepEqual(step(OFF, { status: 'pending', kind: null, docChanged: true }), OFF, 'まだ # の候補が出ていない')
  assert.deepEqual(step(ON, { status: null, kind: null }), OFF, '閉じたら外す')
  assert.deepEqual(step(ON, { kind: undefined }), OFF, '[[ と ]( の候補では付けない')
  assert.deepEqual(step(OFF, { kind: 'heading' }), ON, '見出しの候補でも付ける')
})

test('タグを選ぶと #名前 と空白が入る。すぐあとが空白なら空白は足さない', () => {
  assert.equal(pick('前 #仕', '#仕事'), '前 #仕事 ')
  assert.equal(pick('#', '#読書'), '#読書 ')
  assert.equal(pick('前 # 後', '#読書', { cursor: 3 }), '前 #読書 後')
  assert.equal(pick('- [ ] #w', '#Work'), '- [ ] #Work ')
})

test('hashContext の中身', () => {
  assert.deepEqual(hashContext(make('#'), 1), { from: 0, heading: 1, tags: true, typed: '', wordEnd: 1 })
  assert.deepEqual(hashContext(make('前 #仕事 後'), 4), { from: 2, heading: 0, tags: true, typed: '仕', wordEnd: 5 })
  assert.equal(hashContext(make('##'), 2).tags, false)
})
