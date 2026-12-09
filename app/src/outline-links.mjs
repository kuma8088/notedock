// 目次の列の下に出す「バックリンク」の欄（0.1.11。A-004 log-038 の5番、改善案12）。DOM に頼らない。
// 中身は GET /api/backlinks の返事（タスクのノートの「関連」の欄と同じ問い合わせ）。並びも「関連」の欄と同じ（compareRelatedNotes）。
import { pathKey } from './task-delete.mjs'
import { compareRelatedNotes } from './task-related.mjs'

const nameOf = (path) => String(path).split('/').at(-1).replace(/\.md$/i, '')
const folderOf = (path) => String(path).split('/').slice(0, -1).join('/')

// path：目次が見せているノート（右の枠が操作中なら右のノート）。null なら欄を出さない。
// links：{ path, notes, truncated }（返事に問い合わせたパスを付けたもの）か null。failed：読めなかったノートのパスか null。
// related：そのノートに「関連」の欄が出ているか。出ていれば同じ一覧を2回見せないよう、欄を出さない。
// 返り値：null（欄を出さない）か { state: 'loading' | 'failed' | 'ok', notes: [{ path, label, folder }], truncated }。
// folder は、同じ名前のノートがほかにも並ぶときだけ、見分けるために付ける（Vault の直下なら ''）。
export function outlineLinksView(path, { links = null, failed = null, related = false } = {}) {
  if (typeof path !== 'string' || !path || related) return null
  const same = (other) => typeof other === 'string' && pathKey(other) === pathKey(path)
  if (links && same(links.path) && Array.isArray(links.notes)) {
    const seen = new Set([pathKey(path)])
    const notes = []
    for (const note of links.notes) {
      if (typeof note !== 'string' || !note || seen.has(pathKey(note))) continue
      seen.add(pathKey(note))
      notes.push({ path: note, label: nameOf(note) })
    }
    notes.sort(compareRelatedNotes)
    const count = new Map()
    for (const note of notes) count.set(note.label, (count.get(note.label) ?? 0) + 1)
    for (const note of notes) note.folder = count.get(note.label) > 1 ? folderOf(note.path) : null
    return { state: 'ok', notes, truncated: links.truncated === true }
  }
  return { state: same(failed) ? 'failed' : 'loading', notes: [], truncated: false }
}
