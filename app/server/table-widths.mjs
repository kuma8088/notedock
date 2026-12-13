// 表の列の幅を覚えるファイル（0.1.18。A-004 log-071 の 2A）。Vault 別フォルダーの table-widths.json に、ノートのパスごとに置く。
// 中身の選び方と形の確かめは src/table-widths.mjs。ここはファイルの読み書きと、ノートの名前を変えたときの付け替えだけ。
import fs from 'node:fs'
import path from 'node:path'

import { rememberTableWidths } from '../src/table-widths.mjs'
import { replaceFile } from './durable.mjs'

const FILE = 'table-widths.json'
// 覚えるノートの数。古く変えたノートから外す（ファイルが伸び続けないように）。
export const TABLE_WIDTH_NOTES_MAX = 1000

const keyOf = (rel) => rel.normalize('NFC')

// 中身を読む。ファイルがなければ空、読めない・壊れている・形が違うときは null（書き直さない。appearance.json と同じ扱い）。
function readAll(vaultDir) {
  let text
  try {
    text = fs.readFileSync(path.join(vaultDir, FILE), 'utf8')
  } catch (error) {
    return error.code === 'ENOENT' ? {} : null
  }
  try {
    const notes = JSON.parse(text)?.notes
    return notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : null
  } catch {
    return null
  }
}

function writeAll(vaultDir, notes) {
  const keys = Object.keys(notes)
  for (const key of keys.slice(0, Math.max(0, keys.length - TABLE_WIDTH_NOTES_MAX))) delete notes[key]
  fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 })
  replaceFile(path.join(vaultDir, FILE), `${JSON.stringify({ notes })}\n`, { mode: 0o600 })
}

// ノートの覚えた表の並び。読めない・壊れているときは空（幅が元に戻るだけで、ほかは困らない）。
export function readTableWidths(vaultDir, rel) {
  const entries = readAll(vaultDir)?.[keyOf(rel)]
  return Array.isArray(entries) ? entries : []
}

// 1つの表の分だけを差し替える（左右の枠で同じノートを開いていても、もう片方の表の分を消さない）。
// ファイルが壊れているときは書かずに null を返す（中身を黙って消さないため。app.mjs が 409 で断る）。
export function writeTableWidths(vaultDir, rel, { index, nth, head, widths, from = null, total = null }) {
  const notes = readAll(vaultDir)
  if (!notes) return null
  const key = keyOf(rel)
  const next = rememberTableWidths(Array.isArray(notes[key]) ? notes[key] : [], { index, nth, head }, widths, from, total)
  // 変えたノートを後ろへ回す（上限を超えたら前から外す）。
  delete notes[key]
  if (next.length) notes[key] = next
  writeAll(vaultDir, notes)
  return next
}

// NoteDock でノートやフォルダーの名前を変えたら（POST /api/move）、覚えた幅も新しいパスへ移す。
// Finder などほかのアプリで名前を変えたときは移らない（幅が元に戻る）。ファイルが壊れているときは何もしない。
export function moveTableWidths(vaultDir, from, to) {
  const notes = readAll(vaultDir)
  if (!notes) return
  const src = keyOf(from)
  const dest = keyOf(to)
  let changed = false
  const next = {}
  for (const [key, entries] of Object.entries(notes)) {
    const moved = key === src ? dest : key.startsWith(`${src}/`) ? dest + key.slice(src.length) : null
    if (moved) changed = true
    next[moved ?? key] = entries
  }
  if (changed) writeAll(vaultDir, next)
}
