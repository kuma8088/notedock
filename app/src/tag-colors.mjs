// タグの色（0.1.5 M4、設計22）。色は決まった6色から選ぶ（今のハイライトと同じ名前）。自由な色は選ばせない。
// 置き場は Vault ごとの settings.json の tags.colors（{ "仕事": "red" } の形。キーはタグの名前、値は色の名前）。
// 画面とサーバーの両方で使う。DOM には触れない。
import { t } from './i18n/index.mjs'
import { tagKey } from './tags.mjs'

// 並びは色のメニューの順。名前は style.css の cm-tag-<色> と、ハイライトの cm-highlight-<色> にそろえる。
export const TAG_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple']
// 色のメニューに出す名前（表示の言語）。
export const tagColorLabel = (color) => t(`tag-colors.${color}`)

export function isTagColor(value) {
  return typeof value === 'string' && TAG_COLORS.includes(value)
}

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

// settings.json の tags.colors（なければ undefined）を確かめる。errors に理由を足す。
// 色の名前が6色にないもの、キーが空のものは誤り。同じタグ（tagKey が同じ）が2つあるのは誤りにしない（手で書いたときに起きる。
// 誤りにすると、ほかの設定の変更まで全部断られるため）。そのときは先に書いたほうを使う（tagColorTable）。
export function checkTagColors(colors, errors) {
  if (colors === undefined) return
  if (!isPlainObject(colors)) {
    errors.push(t('tag-colors.error.notObject'))
    return
  }
  for (const [name, color] of Object.entries(colors)) {
    if (!tagKey(name)) errors.push(t('tag-colors.error.emptyName'))
    else if (!isTagColor(color)) errors.push(t('tag-colors.error.badColor', { name, colors: TAG_COLORS.join(t('tag-colors.error.separator')), value: String(color) }))
  }
}

// tags.colors から、タグの比べるキー（tagKey）→ 色の名前 の Map を作る。読めない値・6色にない色は捨てる。
// 素のオブジェクトで引くと #constructor のようなタグが Object の持ち物に当たるので、Map にする。
// 同じキーが2つあれば先のほう。入れ子のタグ（仕事/会議）は、そのままのキーで引くので、#仕事 の色を引き継がない。
export function tagColorTable(colors) {
  const table = new Map()
  if (!isPlainObject(colors)) return table
  for (const [name, color] of Object.entries(colors)) {
    const key = tagKey(name)
    if (!key || !isTagColor(color) || table.has(key)) continue
    table.set(key, color)
  }
  return table
}

// GET /api/settings・PUT /api/settings の settings から表を作る。
export function tagColorTableOf(settings) {
  return tagColorTable(isPlainObject(settings) && isPlainObject(settings.tags) ? settings.tags.colors : undefined)
}

// 2つの表の中身が同じか（同じなら、エディターとタグの欄を描き直さない）。
export function sameTagColors(a, b) {
  if (a === b) return true
  if (!a || !b || a.size !== b.size) return false
  for (const [key, color] of a) if (b.get(key) !== color) return false
  return true
}

// タグの名前（頭の # はあってもなくてもよい）の色。なければ null。
export function tagColorOf(table, name) {
  if (!table || typeof table.get !== 'function') return null
  return table.get(tagKey(name)) ?? null
}

// 1つのタグの色だけを変えた tags.colors を作る（PUT /api/settings の tagColor）。colors は今の tags.colors（オブジェクト）。
// 同じタグ（tagKey が同じ）の項目は全部消してから、name で入れ直す。color が null なら消すだけ。
// 代入（obj[name] = …）は __proto__ のような名前で壊れるので、entries から組み直す。
export function withTagColor(colors, name, color) {
  const key = tagKey(name)
  const entries = Object.entries(isPlainObject(colors) ? colors : {}).filter(([other]) => tagKey(other) !== key)
  if (color !== null) entries.push([name, color])
  return Object.fromEntries(entries)
}

// PUT で送るタグの名前を、settings.json に書く名前にする（頭の # を外し、濁点の持ち方を NFC にそろえる）。使えなければ null。
export function tagColorName(name) {
  if (typeof name !== 'string') return null
  const clean = name.trim().replace(/^#/, '').normalize('NFC')
  if (!clean || clean.length > 1000) return null
  return clean
}
