// index.html の文字を、表示の言語で書き直す（0.1.8。A-004 log-023・log-024）。
// index.html には英語の文字をそのまま書いてあり、data-i18n="名前" を付けた要素だけを i18n/html.mjs の表で書き直す。
// 要素の文字は html.名前（表にあるときだけ）、属性は html.名前.label（aria-label）・.hint（data-hint）・.title・.placeholder（要素に付いているものだけ）。
// ブラウザーで読み込んだときに1回だけ動く（main.mjs は import するだけ）。i18n/index.mjs を先に読むので、言語はもう決まっている。
// main.mjs の本文より先に動くので、キーの札（applyHotkeyHints）、Ctrl への書き換え（localizeKeyHints）、開けない画面の文（askForTicket）は、書き直したあとの文字を読む。
import { t } from './i18n/index.mjs'
import { TABLES } from './i18n/tables.mjs'

const ATTRIBUTES = [['aria-label', 'label'], ['data-hint', 'hint'], ['title', 'title'], ['placeholder', 'placeholder']]

export function fillHtmlText(root) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    const key = `html.${el.dataset.i18n}`
    if (Object.hasOwn(TABLES.en, key)) el.textContent = t(key)
    for (const [name, suffix] of ATTRIBUTES) {
      if (el.hasAttribute(name)) el.setAttribute(name, t(`${key}.${suffix}`))
    }
  }
}

if (typeof globalThis.document !== 'undefined') fillHtmlText(globalThis.document)
