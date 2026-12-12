const COLOR_VARS = {
  bg: '--bg',
  surface: '--surface',
  text: '--text',
  muted: '--muted',
  line: '--line',
  accent: '--accent',
  link: '--link',
  hover: '--hover',
  codeBg: '--code-bg',
  quote: '--quote',
}

// 設定画面の本文の幅（0.1.18。A-004 log-071 の 3B）。appearance.json の contentWidth と同じ値を読み書きする。
// set_appearance のツールも同じ contentWidth を書くので、あとから変えたほうが効く。
// ノーマルは値なし（CSS の既定の 700px。Obsidian の Readable line length と同じ）。
// ワイドは 900px。GitHub の README の本文の幅（github-markdown-css の README の例：max-width 980px、左右の padding 45px で、文字の幅は 890px）に近い、きりのよい値。
// パネルいっぱいは 'full'（本文の左右の余白だけを残して、エディターの枠の幅いっぱい）。
export const NOTE_WIDTHS = Object.freeze({ normal: null, wide: 900, full: 'full' })

// contentWidth から設定画面の選択肢を決める。3つのどれでもない幅（Claude に頼んで 1000px にしたなど）は 'custom'。
export function noteWidthChoice(contentWidth) {
  if (contentWidth === undefined || contentWidth === null) return 'normal'
  const found = Object.entries(NOTE_WIDTHS).find(([, value]) => value === contentWidth)
  return found ? found[0] : 'custom'
}

export function appearanceVars(look, dark) {
  const vars = {}
  if (look.bodyFont) vars['--body'] = look.bodyFont
  if (look.uiFont) vars['--ui'] = look.uiFont
  if (look.codeFont) vars['--mono'] = look.codeFont
  if (look.fontSize) vars['--note-size'] = `${look.fontSize}px`
  if (look.codeSize) vars['--code-size'] = `${look.codeSize}px`
  if (look.listSize) vars['--list-size'] = `${look.listSize}px`
  if (look.contentWidth) vars['--note-width'] = look.contentWidth === 'full' ? '100%' : `${look.contentWidth}px`
  for (const [key, value] of Object.entries(look[dark ? 'dark' : 'light'] ?? {})) {
    if (COLOR_VARS[key]) vars[COLOR_VARS[key]] = value
  }
  return vars
}
