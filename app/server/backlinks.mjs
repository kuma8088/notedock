// あるノートへのリンクがある、ほかのノートを返す（GET /api/backlinks。タスクのノートの「関連」の欄が使う）。
// Vault のノートごとに、解く前のリンクの書き方（linkRefsIn）を覚え、変わったノートだけ読み直す（note-memo.mjs）。
// リンクの数え方は linkRefsIn のまま：先頭のプロパティ・コード・行内コード・HTML のコメントと HTML のかたまり・埋め込みは数えない。
// 問い合わせのたびに、目当てのノートと同じ名前を指すリンクだけを先に選び、そのあとで linkedKeys と同じ解き方で確かめる。
// 相対のリンク（../../../Tasks/a.md）は、書いたノートの場所から解くので、同じ文字でも深さの違うノートでは別のノートを指す。
import { normalizeKey, splitHref } from '../src/links.mjs'
import { pathKey } from '../src/task-delete.mjs'
import { linkRefsIn, linkedKeys } from '../src/task-unlinked.mjs'
import { createNoteMemo } from './note-memo.mjs'
import { resolveNotePath } from './paths.mjs'
import { fingerprint } from './watch.mjs'

function safeDecode(text) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

// 先に選ぶときの名前。pathKey と同じ順（NFC → 小文字 → .md を外す）でそろえる。
const nameKey = (name) => pathKey(name)

// リンクが指す名前（最後の区切り）。最後の区切りが空・「.」・「..」のもの（a.md/ など）は、解いてみないと分からないので null。
export function refNameOf(ref) {
  let file
  if (ref.wiki !== undefined) file = ref.wiki
  else file = safeDecode(splitHref(ref.href).file)
  const last = String(file).split('/').at(-1)
  if (last === '' || last === '.' || last === '..') return null
  return nameKey(last)
}

// 覚えるもの：リンクと、それぞれのリンクが指す名前（null は「どの名前とも比べる」）。
export function extractLinks(text) {
  const refs = linkRefsIn(text)
  return refs.map((ref) => ({ ref, name: refNameOf(ref) }))
}

// notes()：{ known, truncated }（app.mjs の notes()）。batch・statBatch・pause はテストで小さくするため（note-memo.mjs）。
export function createBacklinkIndex(root, { notes, batch, statBatch, pause } = {}) {
  const memo = createNoteMemo(root, { list: notes, extract: extractLinks, batch, statBatch, pause })
  // notes() が同じものを返す間は、同じ Set を使う（links.mjs の名前の表を作り直さないため）。
  let knownFrom = null
  let knownSet = null

  function knownOf(listed) {
    if (listed !== knownFrom) {
      knownFrom = listed
      knownSet = new Set((listed?.known ?? []).map(normalizeKey))
    }
    return knownSet
  }

  // target：Vault の根からのパス（.md）。返り値：{ notes: [パス…], truncated }。
  async function query(target) {
    const { entries, listed } = await memo.refresh()
    let known = knownOf(listed)
    const want = pathKey(target)
    // 一覧は少し前のもの。目当てのノートが外から作ったばかりで一覧になくても、名前だけのリンクを解けるように足す。
    const targetKey = normalizeKey(target)
    if (!known.has(targetKey) && fingerprint(resolveNotePath(root, target)) !== 'missing') known = new Set([...known, targetKey])
    const name = nameKey(target.split('/').at(-1))
    const out = []
    for (const [rel, links] of entries) {
      if (pathKey(rel) === want) continue
      const candidates = links.filter((link) => link.name === null || link.name === name).map((link) => link.ref)
      if (!candidates.length) continue
      if (linkedKeys(candidates, normalizeKey(rel), known).has(want)) out.push(rel)
    }
    out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    return { notes: out, truncated: listed?.truncated === true }
  }

  return { query, reads: memo.reads, busy: memo.busy }
}
