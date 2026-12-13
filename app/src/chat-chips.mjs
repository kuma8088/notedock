// チャット欄の札（0.1.18、log-076。Claudian の形）。入力欄の上に、選んでいる行（「10行目を選択 ×」）と、@ で指したノート（ノートの名前）を並べる。
// 入力欄にはファイルの場所を出さない。送るときに、札の指す場所（@場所#L10、@場所）を文の頭の1行に付けて送る（Claude に届く中身は 0.1.17 と同じ）。
// 吹き出しでは、頭の1行を札として描き直す。

import { t } from './i18n/index.mjs'

const TOKEN_RE = /^@([^\s@#]+\.md)(?:#L(\d+)(?:-(\d+))?)?$/i

const nameOf = (path) => path.split(/[\\/]/).at(-1).replace(/\.md$/i, '')

// 札の指す場所の文（@場所#L12-18 か @場所）。
export function chipToken(chip) {
  if (chip.from === undefined) return `@${chip.path}`
  return `@${chip.path}#L${chip.from === chip.to ? chip.from : `${chip.from}-${chip.to}`}`
}

// @場所#L12-18 か @場所 を札の中身に戻す。合わなければ null。
export function chipFromToken(token) {
  const m = TOKEN_RE.exec(token)
  if (!m) return null
  if (m[2] === undefined) return { path: m[1] }
  const from = Number(m[2])
  const to = m[3] === undefined ? from : Number(m[3])
  return Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 1 && to >= from ? { path: m[1], from, to } : null
}

// 同じ場所のノートか（吹き出しの中の場所は、Mod がフルパスに直したものもある）。
export function samePath(a, b) {
  if (!a || !b) return false
  const x = a.replace(/\\/g, '/')
  const y = b.replace(/\\/g, '/')
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`)
}

// 札の文字。行の札は「10行目を選択」、開いているノート（current）とは別のノートなら「outline の10行目を選択」。
// ノートの札はノートの名前だけ。見出しを選んで作った札は、その見出し（label）を出す。
export function chipLabel(chip, current) {
  if (chip.label) return chip.label
  if (chip.from === undefined) return nameOf(chip.path)
  const one = chip.from === chip.to
  if (samePath(chip.path, current)) return one ? t('chat-chips.line', { from: chip.from }) : t('chat-chips.lines', { from: chip.from, to: chip.to })
  const note = nameOf(chip.path)
  return one ? t('chat-chips.noteLine', { note, from: chip.from }) : t('chat-chips.noteLines', { note, from: chip.from, to: chip.to })
}

// 選んでいる行の札を外した印（0.1.19、log-081 の 2A）。送ったときと × を押したときに外し、選び直すまで出さない。
// 行の番号ではなく、枠（pane）ごとの、選び直すたびに変わる数（pick）で覚える。Claude がノートを書き換えて行がずれても、外したままにするため。
export function createChipOff() {
  const off = new Map()
  return {
    hide: (chip) => {
      if (chip) off.set(chip.pane, chip.pick)
    },
    shown: (chip) => Boolean(chip) && off.get(chip.pane) !== chip.pick,
  }
}

// 札を同じ場所ごとに1つにまとめる。
export function uniqueChips(chips) {
  const seen = new Set()
  return chips.filter((chip) => {
    const key = chipToken(chip)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// 送る文。札があれば、その場所を頭の1行に並べ、空行のあとに打った文を続ける。
// / で始まる文（スラッシュコマンド）は、Mod が頭の / を見てコマンドとして動かすので、場所は1行目の引数の後ろに付ける
// （0.1.17 で「/名前 引数 @場所#L10」と打ったときと同じ形。Mod はその番の context に行を添える）。
export function withChips(chips, text) {
  const tokens = uniqueChips(chips).map(chipToken)
  if (!tokens.length) return text
  if (text.startsWith('/')) {
    const end = text.indexOf('\n')
    return end < 0 ? `${text} ${tokens.join(' ')}` : `${text.slice(0, end)} ${tokens.join(' ')}${text.slice(end)}`
  }
  return `${tokens.join(' ')}\n\n${text}`
}

// 吹き出しの文を、頭の1行の札と残りの文に分ける。頭の1行が場所だけでできていなければ、札はなし。
export function splitChips(text) {
  const value = String(text ?? '')
  const end = value.indexOf('\n')
  const head = end < 0 ? value : value.slice(0, end)
  const words = head.trim().split(/ +/)
  const chips = words.map(chipFromToken)
  if (!head.trim() || chips.some((chip) => !chip)) return { chips: [], body: value }
  return { chips, body: end < 0 ? '' : value.slice(end + 1).replace(/^\n/, '') }
}

// 1回に送れる文字の上限。Mod（mod/hooks/chat.ts の MAX_TEXT）と同じ値で、数え方も同じ（文字列の length。絵文字は2文字になることがある）。
export const CHAT_TEXT_MAX = 4000

// 送る文（札と画像の場所を足したもの）が上限を超えた文字の数。超えていなければ 0（0.1.18）。
export function tooLongBy(text) {
  return Math.max(0, text.length - CHAT_TEXT_MAX)
}
