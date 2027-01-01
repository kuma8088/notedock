// 右の列をまとめて隠したかと、パネルのボタンのオンとオフ（A-004 log-098）。Vault別フォルダーの panels.json に置く。
// 前は画面の localStorage だけに置いていたが、Claude アプリのパネルはアプリを終了するとサイトのデータを消す（recent.mjs と同じ理由）。
// 項目と値の形は src/panel-memory.mjs。
import fs from 'node:fs'
import path from 'node:path'

import { newerPanels, pickPanels } from '../src/panel-memory.mjs'
import { replaceFile } from './durable.mjs'

const FILE = 'panels.json'

// 壊れている・形が違うときは空にし、次に変えたときに書き直す（recent.json と同じ。ボタンを押せば作り直せる中身なので）。
function parse(text) {
  try {
    return pickPanels(JSON.parse(text)?.panels)
  } catch {
    return {}
  }
}

// 読めないときも空にする（index.html を返すときに読むので、ここで止めると画面が開かなくなる）。
export function readPanels(vaultDir) {
  try {
    return parse(fs.readFileSync(path.join(vaultDir, FILE), 'utf8'))
  } catch {
    return {}
  }
}

// 受け取った項目のうち、覚えている分より新しいものだけを差し替える（遅れて届いた古い操作で、あとの操作を取り消さない）。
export function writePanels(vaultDir, panels) {
  let text = ''
  try {
    text = fs.readFileSync(path.join(vaultDir, FILE), 'utf8')
  } catch (error) {
    // 一時的に読めないだけのときに、ほかの項目を消さない。
    if (error.code !== 'ENOENT') throw error
  }
  fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 })
  replaceFile(path.join(vaultDir, FILE), `${JSON.stringify({ panels: newerPanels(parse(text), panels) })}\n`, { mode: 0o600 })
}
