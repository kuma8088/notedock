// 何も開いていないときの画面（0.1.11。A-004 log-038 の3）。「新しいノート」「探す」のボタンと、最近開いたノートの一覧を縦に並べる。
// 最近開いたノートがまだなければ（初めての人）、2つのボタンと案内の文だけを出す。
import { normalizeKey } from './links.mjs'

// recent：サーバーが覚えている最近開いたノート（新しい順。server/recent.mjs）。notes：今のノートの一覧。
// 一覧にないノート（消した・名前を変えた・一覧に出さないフォルダーにある）は外す。
// リンクから開いたノートは、濁点などの文字の形（NFC と NFD）が一覧と違うことがあるので、そろえて比べ、一覧のほうのパスを使う。
export function startItems(recent, notes) {
  const byKey = new Map(notes.map((note) => [normalizeKey(note), note]))
  const seen = new Set()
  const items = []
  for (const path of recent) {
    const found = byKey.get(normalizeKey(path))
    if (!found || seen.has(found)) continue
    seen.add(found)
    const slash = found.lastIndexOf('/')
    items.push({ path: found, name: found.slice(slash + 1).replace(/\.md$/i, ''), dir: slash < 0 ? '' : found.slice(0, slash) })
  }
  return items
}

// 画面の部品を作る。文字は呼ぶ側が表示の言語で渡す（labels）。押したときの動きも呼ぶ側が渡す。
export function buildStart(doc, { items, labels, onNew, onFind, onOpen }) {
  const box = doc.createElement('div')
  const actions = doc.createElement('div')
  actions.className = 'start-actions'
  const button = (text, icon, onClick) => {
    const node = doc.createElement('button')
    node.type = 'button'
    node.dataset.icon = icon
    node.append(doc.createTextNode(text))
    node.addEventListener('click', onClick)
    return node
  }
  actions.append(button(labels.newNote, 'file-plus', onNew), button(labels.find, 'search', onFind))
  box.append(actions)
  if (!items.length) {
    const guide = doc.createElement('p')
    guide.className = 'start-guide'
    guide.textContent = labels.guide
    box.append(guide)
    return box
  }
  const head = doc.createElement('h2')
  head.className = 'start-head'
  head.textContent = labels.recent
  const list = doc.createElement('ul')
  list.className = 'start-recent'
  for (const item of items) {
    const row = doc.createElement('li')
    const open = doc.createElement('button')
    open.type = 'button'
    open.dataset.path = item.path
    const name = doc.createElement('span')
    name.className = 'start-name'
    name.textContent = item.name
    open.append(name)
    if (item.dir) {
      const dir = doc.createElement('span')
      dir.className = 'start-dir'
      dir.textContent = item.dir
      open.append(dir)
    }
    open.addEventListener('click', (event) => onOpen(item.path, event))
    row.append(open)
    list.append(row)
  }
  box.append(head, list)
  return box
}
