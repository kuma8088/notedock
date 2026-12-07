// エディターの見た目（フォント・大きさ・色）を変える値の確認と、保存する設定の組み立て。今のModの register.ts から写した。

const FONT_RE = /^[\p{L}\p{N} ,'"_.-]{1,300}$/u
const COLOR_RE = /^#[0-9a-fA-F]{6}$/
export const COLOR_KEYS = ['bg', 'surface', 'text', 'muted', 'line', 'accent', 'link', 'hover', 'codeBg', 'quote']
export const FONT_KEYS = ['bodyFont', 'uiFont', 'codeFont']

// 使えない値は、書く前に理由を返す。サーバーも読むときに同じ確認をする。理由はツールの結果として Claude が読むので英語。
export function appearanceProblem(input: Record<string, any>): string | null {
  for (const key of FONT_KEYS) {
    if (input[key] !== undefined && !(typeof input[key] === 'string' && FONT_RE.test(input[key]))) {
      return `${key} has characters that are not allowed. Use only letters, digits, spaces, commas, quotes, periods, underscores and hyphens.`
    }
  }
  if (input.fontSize !== undefined && !(Number.isFinite(input.fontSize) && input.fontSize >= 10 && input.fontSize <= 32)) {
    return 'fontSize must be a number from 10 to 32.'
  }
  if (input.codeSize !== undefined && !(Number.isFinite(input.codeSize) && input.codeSize >= 10 && input.codeSize <= 32)) {
    return 'codeSize must be a number from 10 to 32.'
  }
  if (input.listSize !== undefined && !(Number.isFinite(input.listSize) && input.listSize >= 10 && input.listSize <= 32)) {
    return 'listSize must be a number from 10 to 32.'
  }
  if (input.contentWidth !== undefined && !(Number.isFinite(input.contentWidth) && input.contentWidth >= 480 && input.contentWidth <= 1600)) {
    return 'contentWidth must be a number from 480 to 1600.'
  }
  for (const scheme of ['light', 'dark']) {
    for (const [key, value] of Object.entries(input[scheme] ?? {})) {
      if (!COLOR_KEYS.includes(key)) return `${scheme}.${key} can't be changed. The colors you can set are ${COLOR_KEYS.join(', ')}.`
      if (!COLOR_RE.test(String(value))) return `${scheme}.${key} must be written as #ffffff.`
    }
  }
  return null
}

export function mergeLook(saved: Record<string, any>, input: Record<string, any>): Record<string, any> {
  const next = { ...saved }
  for (const key of [...FONT_KEYS, 'fontSize', 'codeSize', 'listSize', 'contentWidth']) {
    if (input[key] !== undefined) next[key] = input[key]
  }
  for (const scheme of ['light', 'dark']) {
    if (input[scheme] !== undefined) next[scheme] = { ...next[scheme], ...input[scheme] }
  }
  return next
}
