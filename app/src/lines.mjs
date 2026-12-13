// 選んでいる行（1から数える）。Claudeの入力欄の @ の候補「選んでいる行」に使う。
// 何も選んでいなければ null。選択が次の行の頭で終わるとき（行ごと選んだとき）は、その次の行を含めない。
export function selectedLines(state) {
  const sel = state.selection.main
  if (sel.empty) return null
  const from = state.doc.lineAt(sel.from).number
  const end = state.doc.lineAt(sel.to)
  const to = end.from === sel.to && end.number > from ? end.number - 1 : end.number
  return { from, to }
}

// 本人が選び直したか（0.1.19、A-004 log-081 の 2A）。送ったあとや外したあとの行のチップを、また付けるかを決めるのに使う。
// 外からの書き換えで行がずれただけのときや、文を打ったときは、選び直しに数えない。
export function pickedLines(update) {
  return update.transactions.some((tr) => tr.selection && !tr.docChanged)
}

// 選んでいる文の最初の部分。@ の候補の「10行目：…」に出す（log-075 の 3A）。
// 空白と改行は1つの空白にまとめ、行の頭の Markdown の印（見出しの #、箇条書きの - * +、番号、引用の >、チェックの [ ]）は外す。
// EXCERPT_MAX 文字より長ければ切って … を付ける。何も選んでいない、または空白だけなら ''。
export const EXCERPT_MAX = 24
export function excerptOf(text) {
  const plain = String(text ?? '')
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?/, ''))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = [...plain]
  return chars.length > EXCERPT_MAX ? `${chars.slice(0, EXCERPT_MAX).join('').trimEnd()}…` : plain
}
export function selectedExcerpt(state) {
  const sel = state.selection.main
  return sel.empty ? '' : excerptOf(state.sliceDoc(sel.from, sel.to))
}

// 右の枠やサーバーに届いた、選んでいる文の最初の部分を確かめる。文字でなければ ''、長すぎれば切る。
export function excerptFrom(value) {
  return typeof value === 'string' ? excerptOf(value) : ''
}

// 右の枠から届いた行の値を確かめる。正しくなければ null。
export function linesFrom(value) {
  if (!value || typeof value !== 'object') return null
  const { from, to } = value
  return Number.isInteger(from) && Number.isInteger(to) && from >= 1 && to >= from ? { from, to } : null
}
