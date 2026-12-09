import { insertNewlineContinueMarkupCommand } from '@codemirror/lang-markdown'
import { ensureSyntaxTree, indentUnit, syntaxTree } from '@codemirror/language'
import { Prec, StateEffect } from '@codemirror/state'

// 箇条書き・チェックリスト・番号付きの Enter（0.1.11、A-004 log-041）。Markdown の標準の Enter（lang-markdown）に2つの直しを足した。
//
// 1. 空の項目で Enter すると、空行を入れずに1段戻る。一番左なら記号・チェックボックス・番号を外す。
//    標準の既定（nonTightLists）は、2つめ以降の空の項目では、上に空行を入れて項目の間が空いたリストにする。
// 2. スペースで字下げしたリストでも行を壊さない。標準は、親の項目の位置を親の行の文字数で持ち、それを今の行に当てる。
//    字下げのタブとスペースが行ごとに違うと位置がずれ、「\t-- 」のような行になったり、番号付きで抜けられなくなったりする。
//    また字下げの単位がタブだと、新しい行の字下げをタブにするので、スペースのリストにタブの行が混ざり、次の Enter でずれる。
//    そこで、今の行と、親の項目・引用が始まる行の字下げのタブを、同じ幅のスペースに広げた写しで標準の Enter を動かし、
//    出てきた変更を本物に当てる。新しい行の行頭の字下げは、それらの行にタブがあればタブ（4桁ごと。標準と同じ）、なければスペースにする。
//    広げた行のうち、Enter で中身が変わらなかった行は、元の文字に戻す。
const standard = insertNewlineContinueMarkupCommand({ nonTightLists: false })

// 写しでは字下げの単位をスペースにして、標準が新しい行の字下げをタブに直さないようにする。
const spaceUnit = StateEffect.appendConfig.of(Prec.highest(indentUnit.of('    ')))

// 行頭の字下げと引用の記号（タブを広げる部分）。
const PREFIX = /^(?:[\t ]*>)*[\t ]*/

function widen(prefix, tabSize) {
  let out = ''
  for (const ch of prefix) out += ch === '\t' ? ' '.repeat(tabSize - (out.length % tabSize)) : ch
  return out
}

export function continueListMarkup({ state, dispatch }) {
  const { ranges, main } = state.selection
  if (ranges.length !== 1 || !main.empty) return standard({ state, dispatch })
  const line = state.doc.lineAt(main.head)
  // 標準が位置を読む行：今の行と、親の項目・引用が始まる行。
  const numbers = new Set([line.number])
  for (let node = syntaxTree(state).resolveInner(main.head, -1); node; node = node.parent) {
    if (node.name === 'ListItem' || node.name === 'Blockquote') numbers.add(state.doc.lineAt(node.from).number)
  }
  // リストと引用の外では、写しを作らずに標準に任せる（何もせず false を返す）。
  if (numbers.size === 1) return standard({ state, dispatch })
  const widened = []
  for (const number of numbers) {
    const { from, text } = state.doc.line(number)
    const prefix = text.match(PREFIX)[0]
    if (prefix.includes('\t')) widened.push({ from, prefix, wide: widen(prefix, state.tabSize) })
  }
  const wideChanges = state.changes(widened.map((w) => ({ from: w.from, to: w.from + w.prefix.length, insert: w.wide })))
  let copy = state.update({ changes: wideChanges, selection: { anchor: wideChanges.mapPos(main.head, 1) }, effects: spaceUnit }).state
  // 写しを読み切れないとき（時間切れ）は、標準の Enter に任せる。
  if (!ensureSyntaxTree(copy, Math.min(copy.doc.length, copy.doc.lineAt(copy.selection.main.head).to + 2000), 200)) return standard({ state, dispatch })
  // 読み進めた木を状態に入れる（標準の Enter は状態の木を見る）。
  copy = copy.update({}).state
  let result = null
  if (!standard({ state: copy, dispatch: (tr) => { result = tr } }) || !result) return false
  const after = result.state
  const { changes } = result
  const back = []
  // 広げた行は、中身が変わっていなければ元の文字に戻す。
  for (const w of widened) {
    const at = changes.mapPos(wideChanges.mapPos(w.from, -1), -1)
    if (after.doc.sliceString(at, at + w.wide.length) === w.wide && after.doc.lineAt(at).from === at) back.push({ from: at, to: at + w.wide.length, insert: w.prefix })
  }
  // 今の行からカーソルの行までで、Enter で行頭の字下げができた行は、タブがあった形ならタブにする。今の行は字下げが変わったときだけ。
  if (widened.length) {
    const lead = (text) => text.match(/^ */)[0]
    const before = lead(copy.doc.lineAt(copy.selection.main.head).text)
    const first = after.doc.lineAt(changes.mapPos(wideChanges.mapPos(line.from, -1), -1)).number
    const last = after.doc.lineAt(after.selection.main.head).number
    for (let number = first; number <= last; number++) {
      const { from, text } = after.doc.line(number)
      if (back.some((b) => b.from === from) || (number === first && lead(text) === before)) continue
      const spaces = lead(text).length
      if (spaces >= state.tabSize) back.push({ from, to: from + spaces, insert: '\t'.repeat(Math.floor(spaces / state.tabSize)) + ' '.repeat(spaces % state.tabSize) })
    }
  }
  const restore = after.changes(back)
  // 広げて戻しただけの行（中身が同じ置き換え）は、変更に入れない。
  const net = []
  wideChanges.compose(changes).compose(restore).iterChanges((from, to, _fromB, _toB, inserted) => {
    if (state.doc.sliceString(from, to) !== inserted.toString()) net.push({ from, to, insert: inserted.toString() })
  })
  dispatch(state.update({
    changes: net,
    selection: { anchor: restore.mapPos(after.selection.main.head, 1) },
    scrollIntoView: true,
    userEvent: 'input',
  }))
  return true
}
