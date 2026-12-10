import { ensureSyntaxTree } from '@codemirror/language'

// CodeMirror は状態を作るときと書き換えるときに、構文の解析を 20ms で打ち切る（@codemirror/language の Work.Apply）。
// テストの機械が混んでいると、短い文書でも木が途中までになる。テストでは最後まで読んでから状態に入れる。
export function parsed(state) {
  ensureSyntaxTree(state, state.doc.length, 1e9)
  return state.update({}).state
}
