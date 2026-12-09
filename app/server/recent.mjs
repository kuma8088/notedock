// 最近開いたノート（0.1.11。A-004 log-038 の3、log-039 の8と9）。Vault別フォルダーの recent.json に、新しい順に置く。
// 前は画面の localStorage に置いていたが、Claude アプリのパネルはアプリを終了するとサイトのデータを消し、ポートが変わっても別になる
// （plan5/app-check-010.md）。アプリを開き直しても「最近開いたノート」が残るように、サーバーのフォルダーに移した。
// ノートがまだあるかは見ない。画面が今のノートの一覧と照らして、消えたノートと名前を変えたノートを外す。
import fs from 'node:fs'
import path from 'node:path'

import { replaceFile } from './durable.mjs'

export const RECENT_MAX = 20
const FILE = 'recent.json'

// 読めない・壊れている・形が違うときは空にする（最近の一覧が出ないだけで、ほかは困らない）。
export function readRecent(vaultDir) {
  try {
    const notes = JSON.parse(fs.readFileSync(path.join(vaultDir, FILE), 'utf8'))?.notes
    return Array.isArray(notes) ? notes.filter((item) => typeof item === 'string').slice(0, RECENT_MAX) : []
  } catch {
    return []
  }
}

// 開いたノートを先頭に置き、前の同じパスは外す。濁点などの文字の形（NFC と NFD）だけが違うパスも同じノートとして外す。
export function addRecent(vaultDir, rel) {
  const key = rel.normalize('NFC')
  const notes = [rel, ...readRecent(vaultDir).filter((item) => item.normalize('NFC') !== key)].slice(0, RECENT_MAX)
  replaceFile(path.join(vaultDir, FILE), `${JSON.stringify({ notes })}\n`, { mode: 0o600 })
  return notes
}
