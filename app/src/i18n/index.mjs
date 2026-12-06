// 画面の文字の表と、表示の言語（0.1.8。本人の決定 A-004 log-023・log-024）。
// 表示の言語は en と ja の2つ。決めるのは Mod で、エディターを開くリンクの ?lang= で渡される（mod/hooks/i18n.ts の resolveLang）。
// 画面は、リンクの lang をこのタブの sessionStorage に覚えて、アドレスからは外す（読み込み直し・ノートの移動・右の枠でも同じ言語にするため）。
// リンクにも sessionStorage にもなければ navigator.language（ja で始まれば ja、ほかは en）。
// ブラウザーの外（node のテスト、サーバー）では en。テストは test/lang-ja.mjs で ja にしてから流す。
//
// 文字は t('ファイル名.名前', { 差し込み }) で引く。表は i18n/<ファイル名>.mjs に分けて置き、tables.mjs で1つにまとめる。
// t() はモジュールの一番上で呼ばない（言語が決まる前に文字が決まってしまう）。関数の中か getter で呼ぶ。
import { TABLES } from './tables.mjs'

export const LANGUAGES = Object.freeze(['en', 'ja'])
// このタブで覚えておく sessionStorage の名前。
export const LANGUAGE_KEY = 'notedock-lang'

let current = 'en'

export function isLanguage(value) {
  return LANGUAGES.includes(value)
}

export function language() {
  return current
}

// テストと、ブラウザーで決めたときに使う。en・ja 以外は en。
export function setLanguage(value) {
  current = isLanguage(value) ? value : 'en'
  return current
}

// 言語を決める（DOM に頼らない）。url はリンクの lang、stored は sessionStorage の値、browser は navigator.language。
export function pickLanguage({ url = null, stored = null, browser = '' } = {}) {
  if (isLanguage(url)) return url
  if (isLanguage(stored)) return stored
  return /^ja(?:$|[-_])/i.test(String(browser ?? '')) ? 'ja' : 'en'
}

// 文字を引く。params の {名前} を差し込む。今の言語の表になければ en の表、それもなければキーをそのまま返す（テストで見つける）。
export function t(key, params) {
  const text = TABLES[current]?.[key] ?? TABLES.en[key]
  if (typeof text !== 'string') return key
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(params, name) ? String(params[name]) : all))
}

// 数で文を変えるとき。表には key.one と key.other を置く（ja も両方置く。ja は数に関わらず other）。{count} が差し込まれる。
export function tn(key, count, params = {}) {
  const form = current === 'en' && count === 1 ? 'one' : 'other'
  return t(`${key}.${form}`, { ...params, count })
}

// 日時を今の言語の書き方で（バックアップの一覧など。toLocaleString('ja-JP') の代わり）。
export function formatDateTime(date) {
  return new Date(date).toLocaleString(current === 'ja' ? 'ja-JP' : 'en-US')
}

// 年と月の見出し（カレンダー）。ja は「2026年11月」、en は「November 2026」。month は 1〜12。
export function formatMonth(year, month) {
  if (current === 'ja') return `${year}年${month}月`
  return new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, 1)))
}

// 設定画面で言語を選んだとき、このタブの次の読み込みから使う言語を覚える。
export function rememberLanguage(value) {
  if (!isLanguage(value)) return
  try {
    globalThis.sessionStorage?.setItem(LANGUAGE_KEY, value)
  } catch {
    // 覚えられなくても、今の画面はそのまま使える。
  }
}

// settings.json の language（auto・en・ja。書いていなければ auto）。Mod も同じ値を読んで、開くリンクの lang を決める。
export function languageSettingOf(settings) {
  const value = settings && typeof settings === 'object' ? settings.language : undefined
  return isLanguage(value) ? value : 'auto'
}

// 設定画面で選んだ言語を保存する（PUT /api/settings。auto は settings.json から消す）。request は main.mjs の request と同じ形。
// 保存できたかは返事の中身で見る。返り値：{ ok: true } か { ok: false, why }。
export async function saveLanguageSetting(request, value) {
  let result = null
  try {
    result = await request('/api/settings', { method: 'PUT', body: JSON.stringify({ language: value === 'auto' ? null : value }) })
  } catch {
    result = null
  }
  const settings = result?.ok ? result.data?.settings : null
  if (settings && typeof settings === 'object' && languageSettingOf(settings) === value) return { ok: true }
  const errors = Array.isArray(result?.data?.errors) ? result.data.errors.filter((e) => typeof e === 'string' && e) : []
  const why = errors.length ? errors.join('\n') : result ? t('hotkeys.save.refused', { status: result.status }) : t('hotkeys.save.offline')
  return { ok: false, why }
}

// ブラウザーで開いたとき（このモジュールを最初に読んだとき）に1回だけ決める。
function startInBrowser() {
  const loc = globalThis.location
  if (!loc || typeof globalThis.document === 'undefined') return
  const params = new URLSearchParams(loc.search)
  const url = params.get('lang')
  let stored = null
  try {
    stored = globalThis.sessionStorage?.getItem(LANGUAGE_KEY) ?? null
  } catch {
    stored = null
  }
  setLanguage(pickLanguage({ url, stored, browser: globalThis.navigator?.language }))
  if (params.has('lang')) {
    rememberLanguage(url)
    // アドレスから外す。残すと、設定画面で言語を変えたあとに読み込み直しても、リンクの古い言語に戻ってしまう。
    params.delete('lang')
    const search = params.toString()
    globalThis.history?.replaceState(globalThis.history.state, '', `${loc.pathname}${search ? `?${search}` : ''}${loc.hash}`)
  }
  globalThis.document.documentElement.lang = current
}

startInBrowser()
