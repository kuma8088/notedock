// Vault の本文の検索（GET /api/search。「探す」の画面の「本文に含むノート」が使う）。0.1.13、本人の決定 A-004 log-046。
// 探し方は、打った文字をそのまま含むノート（英字の大文字と小文字は区別しない。スペースで区切った AND や正規表現は作らない）。
// ノートの本文はサーバーのメモリーに写しを持ち、変わったノートだけ読み直す（note-memo.mjs。リンクとタグの索引とは別に覚える）。
// 写しは、初めて探したときに作る（探さない人にメモリーを使わせないため）。問い合わせのたびに読み直しを待つ（backlinks.mjs と同じ）。
// 読むノートは、タグの索引と同じくファイルの一覧（notes() の notes）。隠しファイルと、一覧に出さないフォルダーの中のノートは探さない。
// 大きな Vault で返事が遅くならないよう、返すノートの数に上限（SEARCH_LIMIT）を置き、上限を超えたら探すのをやめて more: true を付ける。
// 写しを探す間も、sliceMs ごとに順番を譲る（1万件を探す間、ほかの問い合わせ、とくに保存を止めないため）。
import { createNoteMemo } from './note-memo.mjs'

// 返すノートの数の上限。
export const SEARCH_LIMIT = 50
// 受け付ける語の長さの上限。
export const SEARCH_QUERY_MAX = 200
// 結果に添える行の長さ。長い行は、語の前を SNIPPET_BEFORE 文字まで、全体を SNIPPET_MAX 文字までにする。
const SNIPPET_MAX = 160
const SNIPPET_BEFORE = 40

const yieldTurn = () => new Promise((resolve) => setTimeout(resolve, 0))

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 当たった所を含む1行。長い行は語のまわりで切る。at・length は、返す line の中で語のある位置と長さ。
export function snippetAt(text, index, length) {
  const start = text.lastIndexOf('\n', index - 1) + 1
  let end = text.indexOf('\n', index)
  if (end < 0) end = text.length
  let from = start
  let to = end
  if (to - from > SNIPPET_MAX) {
    from = Math.max(start, index - SNIPPET_BEFORE)
    to = Math.min(end, Math.max(from + SNIPPET_MAX, index + length))
  }
  // CRLF の行は、行の終わりの \r を落とす。
  let line = text.slice(from, to)
  if (line.endsWith('\r')) line = line.slice(0, -1)
  return { line, at: index - from, length, cutStart: from > start, cutEnd: to < end }
}

// notes()：{ notes, truncated }（app.mjs の notes()）。batch・statBatch・pause・sliceMs は note-memo.mjs に渡す（テストで小さくする）。
// limit：返すノートの数の上限（テストで小さくする）。
export function createSearchIndex(root, { notes, batch = 50, statBatch, sliceMs = 15, pause, limit = SEARCH_LIMIT } = {}) {
  const wait = pause ?? yieldTurn
  const timed = Number.isFinite(sliceMs) && sliceMs > 0
  const list = () => {
    const listed = notes()
    return { known: Array.isArray(listed?.notes) ? listed.notes : [], truncated: listed?.truncated === true }
  }
  // 覚えるのは本文そのもの1つだけ（小文字にした写しは持たない。大きな Vault でメモリーが倍にならないように）。
  const memo = createNoteMemo(root, { list, extract: (text) => text.normalize('NFC'), batch, statBatch, sliceMs, pause })

  // query：打った文字。返り値：{ notes: [{ path, line, at, length, cutStart, cutEnd }], more, truncated }。
  async function search(query) {
    const needle = String(query ?? '').normalize('NFC')
    const { entries, listed } = await memo.refresh()
    // i：大文字と小文字を区別しない。u は付けない（1文字ずつ比べ、当たった長さが語の長さと同じになるように）。
    const pattern = new RegExp(escapeRegExp(needle), 'i')
    const allowed = new Set(listed?.known ?? [])
    const out = []
    let more = false
    let from = timed ? performance.now() : 0
    let since = 0
    for (const [rel, text] of entries) {
      if (timed ? performance.now() - from >= sliceMs : ++since >= batch) {
        await wait()
        from = timed ? performance.now() : 0
        since = 0
      }
      if (!allowed.has(rel) || typeof text !== 'string') continue
      const found = pattern.exec(text)
      if (!found) continue
      if (out.length >= limit) {
        more = true
        break
      }
      out.push({ path: rel, ...snippetAt(text, found.index, found[0].length) })
    }
    return { notes: out, more, truncated: listed?.truncated === true }
  }

  return { search, reads: memo.reads, busy: memo.busy }
}
