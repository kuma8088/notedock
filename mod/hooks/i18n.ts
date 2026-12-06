// 表示の言語と、Modの文字の表（0.1.8。本人の決定 A-004 log-023・log-024）。
// 言語は en と ja。決めるのはここ（resolveLang）だけで、エディターには開くリンクの ?lang= で渡す（open.ts の editorUrl）。
// 1. Vault の settings.json の language が en か ja なら、それ（エディターの設定の画面で選ぶ）。
// 2. auto か書いていなければ、Claude Code の設定の language が日本語を指すときだけ ja、それ以外は en。
//    Claude Code の language は自由に書ける文字なので、japanese・Japanese・ja・ja-JP・日本語 などを日本語とみなす。
// Claude アプリの表示の言語は、Mod からは読めない（0.1.8 の調べ）。
// 文字は text(lang, 'ファイル名.名前', { 差し込み }) で引く。表は下の TABLES に、en と ja で同じキーを置く（i18n.test.ts が確かめる）。

export type Lang = 'en' | 'ja'
export type LangSetting = 'auto' | Lang

export const LANGS: readonly Lang[] = ['en', 'ja']

// Claude Code の language を日本語とみなす書き方（小文字にしてから比べる）。ja-JP・ja_JP のような地域つきも日本語。
const JAPANESE_NAMES = new Set(['japanese', 'ja', '日本語', 'にほんご', 'nihongo'])

export function isJapaneseName(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const name = value.trim().toLowerCase()
  return JAPANESE_NAMES.has(name) || /^ja[-_][a-z]{2}$/.test(name)
}

// settings.json の中身から language を読む。en・ja 以外（auto、書いていない、知らない値）は auto。
export function langSettingOf(settings: unknown): LangSetting {
  const value = settings && typeof settings === 'object' ? (settings as Record<string, unknown>).language : undefined
  return value === 'en' || value === 'ja' ? value : 'auto'
}

// 表示の言語を決める。setting は settings.json の中身（読めなければ null）、claudeLanguage は Claude Code の設定の language。
export function resolveLang(settings: unknown, claudeLanguage: unknown): Lang {
  const setting = langSettingOf(settings)
  if (setting !== 'auto') return setting
  return isJapaneseName(claudeLanguage) ? 'ja' : 'en'
}

// Modの文字の表。キーは「ファイル名.名前」（例：register.pressHint）。en と ja のキーをそろえる。
export const TABLES: Record<Lang, Record<string, string>> = {
  en: {},
  ja: {},
}

// 文字を引く。params の {名前} を差し込む。その言語の表になければ en、それもなければキーをそのまま返す。
export function text(lang: Lang, key: string, params?: Record<string, string | number>): string {
  const found = TABLES[lang]?.[key] ?? TABLES.en[key]
  if (typeof found !== 'string') return key
  if (!params) return found
  return found.replace(/\{(\w+)\}/g, (all, name: string) => (Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : all))
}
