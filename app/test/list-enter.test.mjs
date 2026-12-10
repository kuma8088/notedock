import assert from 'node:assert/strict'
import { test } from 'node:test'

import { insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown'
import { indentUnit } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'

import { alphaChildEnter, alphaListEnter } from '../src/alpha-list.mjs'
import { continueListMarkup } from '../src/list-enter.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { noteContext } from '../src/preview.mjs'
import { parsed } from './parsed.mjs'

// リストで Enter を押したときの動き（0.1.11、A-004 log-041）。
// 空の項目で Enter：空行を入れずに1段戻る。一番左なら記号・チェックボックス・番号を外す。
// スペースで字下げしたリスト（2段め以下）でも行が壊れない。

// | の位置にカーソルを置いた状態を作る。設定はエディターと同じ（タブの幅4、字下げの単位はタブ）。
function make(text) {
  const at = text.indexOf('|')
  const doc = at < 0 ? text : text.slice(0, at) + text.slice(at + 1)
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(at < 0 ? doc.length : at),
    extensions: [noteMarkdown(), indentUnit.of('\t'), EditorState.tabSize.of(4), noteContext.of({ path: 'a.md', known: null })],
  }))
}
const show = (state) => state.doc.sliceString(0, state.selection.main.head) + '|' + state.doc.sliceString(state.selection.main.head)

// 本人の Enter の順番（main.mjs の editorKeysFor と同じ）。
const enter = (target) => alphaListEnter(target) || alphaChildEnter(target) || continueListMarkup(target)

// n 回 Enter を押して、押すたびの文書（| がカーソル）を返す。
function press(text, n, command = enter) {
  let state = make(text)
  const out = []
  for (let i = 0; i < n; i++) {
    command({ state, dispatch: (tr) => { state = parsed(tr.state) } })
    out.push(show(state))
  }
  return out
}

const KINDS = [
  { name: '箇条書き', mark: () => '- ' },
  { name: 'チェックリスト', mark: () => '- [ ] ' },
  { name: '番号付き', mark: (n) => `${n}. ` },
]
// 字下げ。番号付きの子は「1. 」の本文の位置（3文字め）より右に要るので、スペース2つの代わりに3つ。
const INDENTS = [
  { name: 'タブ', unit: () => '\t' },
  { name: 'スペース2つ', unit: (kind) => (kind.name === '番号付き' ? '   ' : '  ') },
  { name: 'スペース4つ', unit: () => '    ' },
]

for (const kind of KINDS) {
  for (const indent of INDENTS) {
    for (const depth of [1, 2, 3]) {
      for (const items of [1, 2]) {
        const unit = indent.unit(kind)
        const lead = (level) => unit.repeat(level - 1)
        const lines = []
        for (let level = 1; level < depth; level++) lines.push(lead(level) + kind.mark(1) + 'p' + level)
        for (let i = 1; i <= items; i++) lines.push(lead(depth) + kind.mark(i) + 'x' + i)
        const doc = lines.join('\n')
        const label = `${kind.name}・${indent.name}・${depth}段め・項目${items}つ`

        test(`${label}：行末で Enter すると同じ字下げで次の項目、空の項目で Enter するたびに空行を入れずに1段戻り、一番左で記号を外す`, () => {
          const steps = press(doc + '|', depth + 1)
          assert.equal(steps[0], doc + '\n' + lead(depth) + kind.mark(items + 1) + '|')
          for (let back = 1; back < depth; back++) {
            // 親の段の次の記号（親の段は項目が1つなので番号は2）。親の行と同じ字下げの文字になる。
            assert.equal(steps[back], doc + '\n' + lead(depth - back) + kind.mark(2) + '|', `空の項目で${back}回め`)
          }
          assert.equal(steps[depth], doc + '\n|', '一番左では記号を外し、行は増えない')
        })

        test(`${label}：行の途中で Enter すると、後ろの文字が同じ字下げの次の項目へ移る`, () => {
          const [step] = press(doc + '|y', 1)
          assert.equal(step, doc + '\n' + lead(depth) + kind.mark(items + 1) + '|y')
        })

        if (indent.name === 'タブ') {
          test(`${label}：タブの字下げでは、Markdown の標準の Enter（空行を入れない設定）と同じ文字になる`, () => {
            const standard = insertNewlineContinueMarkupCommand({ nonTightLists: false })
            assert.deepEqual(press(doc + '|', depth + 1), press(doc + '|', depth + 1, standard))
            assert.deepEqual(press(doc + '|y', 1), press(doc + '|y', 1, standard))
          })
        }
      }
    }
  }
}

test('字下げを広げて動かしても、変わらない行は書き換えない（変更は Enter で変わった所だけ）', () => {
  const changed = (text) => {
    let tr = null
    enter({ state: make(text), dispatch: (x) => { tr = x } })
    const out = []
    tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => out.push([from, to, inserted.toString()]))
    return out
  }
  assert.deepEqual(changed('- p\n\t- q\n\t\t- x|'), [[14, 14, '\n\t\t- ']])
  assert.deepEqual(changed('- p\n  - q\n\t  - x|'), [[16, 16, '\n\t  - ']], 'タブとスペースが混ざった字下げ')
  assert.deepEqual(changed('> - p\n> \t- q\n> \t\t- x|'), [[20, 20, '\n>       - ']], '「>」のあとにタブ')
})

test('チェックを付けた項目の次も、チェックのない「- [ ] 」で続く', () => {
  assert.deepEqual(press('- [ ] p\n  - [x] x|', 3), ['- [ ] p\n  - [x] x\n  - [ ] |', '- [ ] p\n  - [x] x\n- [ ] |', '- [ ] p\n  - [x] x\n|'])
})

test('スペースのリストで Tab を押した行（タブとスペースが混ざった字下げ）でも、桁がずれない', () => {
  // 「  - q」の下で Tab を押すと、行頭にタブが入って「\t  - x」（6桁め）になる。
  assert.deepEqual(press('- p\n  - q\n\t  - x|', 4), [
    '- p\n  - q\n\t  - x\n\t  - |',
    '- p\n  - q\n\t  - x\n  - |',
    '- p\n  - q\n\t  - x\n- |',
    '- p\n  - q\n\t  - x\n|',
  ])
  // 親がタブ、子がスペースの形。
  assert.deepEqual(press('- p\n\t- q\n        - x|', 4), [
    '- p\n\t- q\n        - x\n\t\t- |',
    '- p\n\t- q\n        - x\n\t- |',
    '- p\n\t- q\n        - x\n- |',
    '- p\n\t- q\n        - x\n|',
  ])
})

test('引用・callout の中のリスト（スペース、「>」のあとにタブ）', () => {
  assert.deepEqual(press('> - p\n>   - q\n>     - x|', 4), [
    '> - p\n>   - q\n>     - x\n>     - |',
    '> - p\n>   - q\n>     - x\n>   - |',
    '> - p\n>   - q\n>     - x\n> - |',
    '> - p\n>   - q\n>     - x\n> |',
  ])
  // 「>」のあとのタブは、同じ桁のスペースで続ける（元の行の文字はそのまま）。
  assert.deepEqual(press('> - p\n> \t- q\n> \t\t- x|', 4), [
    '> - p\n> \t- q\n> \t\t- x\n>       - |',
    '> - p\n> \t- q\n> \t\t- x\n>   - |',
    '> - p\n> \t- q\n> \t\t- x\n> - |',
    '> - p\n> \t- q\n> \t\t- x\n> |',
  ])
  assert.deepEqual(press('> [!note] メモ\n> 1. p\n>    1. x|', 3), [
    '> [!note] メモ\n> 1. p\n>    1. x\n>    2. |',
    '> [!note] メモ\n> 1. p\n>    1. x\n> 2. |',
    '> [!note] メモ\n> 1. p\n>    1. x\n> |',
  ])
})

test('空の項目の後ろに項目があるときも、空行を入れずに1段戻り、後ろの番号を振り直す', () => {
  assert.equal(press('1. p\n   1. x\n   2. |\n   3. y\n2. q', 1)[0], '1. p\n   1. x\n2. |\n   2. y\n3. q')
  assert.equal(press('- x\n- |\n- y', 1)[0], '- x\n|\n- y')
})
