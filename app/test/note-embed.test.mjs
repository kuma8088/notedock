// ![[ノート]] を、[[ノート]] と同じリンクとして出す（0.1.15。A-004 proposals.md の11）。中身は埋め込まない。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'

import { noteMarkdown } from '../src/markdown-ext.mjs'
import { hrefAt, noteContext, previewField } from '../src/preview.mjs'
import { ImageWidget, WikiLinkWidget } from '../src/widgets.mjs'
import { parsed } from './parsed.mjs'

const KNOWN = new Set(['notes/a.md', 'notes/Meeting notes.md', 'Project Alpha.md'])

function make(doc, { cursor = doc.length, path = 'notes/a.md' } = {}) {
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of({ path, known: KNOWN, assets: new Set(['p.png']) }), previewField],
  }))
}

function nodes(state, name) {
  const found = []
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === name) found.push(state.doc.sliceString(node.from, node.to))
    },
  })
  return found
}

function widgets(state, type) {
  const found = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    if (deco.spec.widget instanceof type) found.push({ from, to, widget: deco.spec.widget })
  })
  return found
}

test('読み取り：画像でない ![[ ]] は NoteEmbed。画像・[[ ]]・![[1]](URL) は今までどおり', () => {
  const state = make('![[Meeting notes]] ![[Project Alpha#Goals]] ![[Project Alpha|別名]] ![[p.png]] [[Project Alpha]] ![[1]](x.png)\n')
  assert.deepEqual(nodes(state, 'NoteEmbed'), ['![[Meeting notes]]', '![[Project Alpha#Goals]]', '![[Project Alpha|別名]]'])
  assert.deepEqual(nodes(state, 'ImageEmbed'), ['![[p.png]]'])
  assert.deepEqual(nodes(state, 'WikiLink'), ['[[Project Alpha]]'])
  assert.equal(nodes(state, 'Image').length, 1, '![[1]](x.png) は画像の書き方のまま')
})

test('読み取り：閉じていない・改行をまたぐ・中に [ がある・中身が空の ![[ ]] は読まない', () => {
  for (const doc of ['![[a]', '![[a\n]]', '![[a[1]]]', '![[ ]]']) assert.deepEqual(nodes(make(doc), 'NoteEmbed'), [], doc)
})

test('編集の表示：カーソルがなければ [[ ]] と同じリンクの部品。見出しは「ノート > 見出し」、別名は別名', () => {
  const doc = 'x ![[Meeting notes]] y\n\n![[Project Alpha#Goals]]\n\n![[Project Alpha|別名]]\n\n![[ないノート]]\n\nend'
  const shown = widgets(make(doc), WikiLinkWidget).map(({ widget }) => widget.link)
  assert.deepEqual(shown.map((link) => [link.label, link.href, link.missing]), [
    ['Meeting notes', '/notes/Meeting%20notes.md', false],
    ['Project Alpha > Goals', '/Project%20Alpha.md#Goals', false],
    ['別名', '/Project%20Alpha.md', false],
    ['ないノート', '/ないノート.md', true],
  ])
  // 画像の ![[p.png]] はリンクにしない。
  assert.equal(widgets(make('![[p.png]]\n\nend'), WikiLinkWidget).length, 0)
  assert.equal(widgets(make('![[p.png]]\n\nend'), ImageWidget).length, 1)
})

test('編集の表示：部品は頭の ! まで含めて置き換え、カーソルが触れていれば文字のまま', () => {
  const doc = 'x ![[Meeting notes]] y'
  const [one] = widgets(make(doc, { cursor: 0 }), WikiLinkWidget)
  assert.deepEqual([one.from, one.to], [2, 2 + '![[Meeting notes]]'.length])
  assert.equal(widgets(make(doc, { cursor: 6 }), WikiLinkWidget).length, 0)
})

test('Option+Enter で開く行き先（hrefAt）も [[ ]] と同じ', () => {
  const doc = 'x ![[Project Alpha#Goals]] y'
  assert.equal(hrefAt(make(doc, { cursor: 0 }), 6), '/Project%20Alpha.md#Goals')
})
