// 画面の文を、段落・太字・箇条書きに分けて並べる（0.1.19。更新の手順と、再起動の確認の画面）。
// 空の行で段落を分け、**太字**、行の初めの「1. 」と「- 」だけを読む。文字は HTML として差し込まず、要素を作って入れる。

// 返り値：{ kind: 'text' | 'warn' | 'ol' | 'ul', items: [[{ text, bold }]] } の並び。太字で始まる段落は注意（warn）とする。
export function richBlocks(text) {
  return text.split('\n\n').map((block) => {
    const lines = block.split('\n')
    const kind = lines[0].startsWith('1. ') ? 'ol' : lines[0].startsWith('- ') ? 'ul' : lines[0].startsWith('**') ? 'warn' : 'text'
    const items = kind === 'ol' || kind === 'ul' ? lines.map((line) => line.replace(/^(?:\d+\.|-) /, '')) : [block]
    return { kind, items: items.map((item) => item.split('**').map((part, index) => ({ text: part, bold: index % 2 === 1 })).filter((part) => part.text)) }
  })
}

export function richText(text) {
  const box = document.createElement('div')
  box.className = 'rich-text'
  const fill = (node, parts) => {
    node.append(...parts.map((part) => {
      if (!part.bold) return part.text
      const strong = document.createElement('strong')
      strong.textContent = part.text
      return strong
    }))
    return node
  }
  for (const { kind, items } of richBlocks(text)) {
    if (kind === 'ol' || kind === 'ul') {
      const list = document.createElement(kind)
      list.append(...items.map((item) => fill(document.createElement('li'), item)))
      box.append(list)
    } else {
      const line = fill(document.createElement('p'), items[0])
      if (kind === 'warn') line.className = 'rich-warn'
      box.append(line)
    }
  }
  return box
}
