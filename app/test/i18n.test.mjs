// 文字の表と表示の言語（0.1.8。A-004 log-023・log-024）。テストは test/lang-ja.mjs で ja にしてから流れる。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { FIXED_KEYS, HOTKEY_COMMANDS, UNREACHABLE_KEYS, applyHotkeyHints, hotkeyProblem } from '../src/hotkeys.mjs'
import { formatDateTime, formatMonth, knowsAutoLanguage, language, languageAtStart, languageSettingOf, pickLanguage, saveLanguageSetting, setLanguage, t, tn } from '../src/i18n/index.mjs'
import { TABLES, TABLE_FILES } from '../src/i18n/tables.mjs'

const i18nDir = fileURLToPath(new URL('../src/i18n/', import.meta.url))
const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

// 英語で確かめるときだけ en にし、終わったら ja に戻す（ほかのテストは ja のまま）。
function inLanguage(lang, fn) {
  setLanguage(lang)
  try {
    return fn()
  } finally {
    setLanguage('ja')
  }
}

test('テストは ja で流れている（test/lang-ja.mjs）', () => {
  assert.equal(language(), 'ja')
})

test('i18n フォルダーの表は、全部 tables.mjs にまとめてある', () => {
  const files = fs.readdirSync(i18nDir).filter((name) => name.endsWith('.mjs') && !['index.mjs', 'tables.mjs'].includes(name))
  assert.deepEqual(files.map((name) => name.replace(/\.mjs$/, '')).sort(), Object.keys(TABLE_FILES).sort())
})

test('どの表も、en と ja のキーがそろい、キーの頭が表の名前で、差し込みの名前も同じ', () => {
  for (const [name, table] of Object.entries(TABLE_FILES)) {
    assert.deepEqual(Object.keys(table).sort(), ['en', 'ja'], name)
    assert.deepEqual(Object.keys(table.en).sort(), Object.keys(table.ja).sort(), name)
    for (const key of Object.keys(table.en)) {
      assert.ok(key.startsWith(name + '.'), `${key} は ${name}. で始まっていません`)
      assert.equal(typeof table.en[key], 'string', key)
      assert.equal(typeof table.ja[key], 'string', key)
      assert.ok(table.en[key] && table.ja[key], `${key} が空です`)
      assert.deepEqual(placeholders(table.en[key]), placeholders(table.ja[key]), key)
    }
  }
})

test('表をまとめても、キーは消えない（ほかの表と同じキーがない）', () => {
  const total = Object.values(TABLE_FILES).reduce((sum, table) => sum + Object.keys(table.en).length, 0)
  assert.equal(Object.keys(TABLES.en).length, total)
  assert.equal(Object.keys(TABLES.ja).length, total)
})

test('t：差し込み、知らないキー、言語', () => {
  assert.equal(t('hotkey-settings.defaultKey', { key: 'Cmd+B' }), '既定は Cmd+B')
  assert.equal(inLanguage('en', () => t('hotkey-settings.defaultKey', { key: 'Cmd+B' })), 'Default: Cmd+B')
  assert.equal(t('nope.missing'), 'nope.missing')
  assert.equal(t('hotkey-settings.defaultKey'), '既定は {key}', '差し込みを渡さなければそのまま')
  assert.equal(t('hotkey-settings.defaultKey', {}), '既定は {key}', '渡さなかった名前はそのまま')
  assert.equal(t('hotkey-settings.defaultKey', { key: '$&' }), '既定は $&', '差し込む文字の $ を特別に読まない')
})

test('setLanguage：en・ja 以外は en', () => {
  for (const bad of ['fr', 'auto', '', null, undefined, 'JA']) assert.equal(inLanguage(bad, () => language()), 'en', String(bad))
  assert.equal(inLanguage('ja', () => language()), 'ja')
})

test('ブラウザーの外で読み込んだときは en（サーバーと、ja にしていないテスト）', () => {
  const url = new URL('../src/i18n/index.mjs', import.meta.url).href
  const got = execFileSync(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(url)}); console.log(m.language(), m.t('hotkey-settings.title'))`], { encoding: 'utf8' })
  assert.equal(got.trim(), 'en Settings')
})

test('pickLanguage：全体の設定が自動なら、リンクの lang、自動のときに覚えた値、ブラウザーの言語の順', () => {
  assert.equal(pickLanguage({ url: 'ja', remembered: 'en', browser: 'en-US' }), 'ja')
  assert.equal(pickLanguage({ url: 'en', remembered: 'ja', browser: 'ja-JP' }), 'en')
  assert.equal(pickLanguage({ url: 'fr', remembered: 'ja', browser: 'en-US' }), 'ja', '使えないリンクの値は見ない')
  assert.equal(pickLanguage({ url: 'auto', remembered: null, browser: 'ja' }), 'ja')
  assert.equal(pickLanguage({ url: null, remembered: 'xx', browser: 'ja-JP' }), 'ja')
  // ブラウザーの言語の境目：ja だけ、ja-…、ja_… は日本語。jv（ジャワ語）や en-JP は英語。
  for (const browser of ['ja', 'JA', 'ja-JP', 'ja_JP']) assert.equal(pickLanguage({ browser }), 'ja', browser)
  for (const browser of ['jv', 'jv-ID', 'jab', 'en-JP', 'en-US', '', undefined]) assert.equal(pickLanguage({ browser }), 'en', String(browser))
  assert.equal(pickLanguage(), 'en')
})

test('pickLanguage：全体の設定（English か日本語）は、リンクの lang より勝つ（0.1.9。Claude が古いリンクで開き直しても戻らない）。Auto と知らない値は見ない', () => {
  assert.equal(pickLanguage({ url: null, setting: 'en', remembered: 'ja', browser: 'ja-JP' }), 'en', 'リンクに lang がなければ全体の設定')
  assert.equal(pickLanguage({ url: null, setting: 'ja', remembered: 'en', browser: 'en-US' }), 'ja')
  assert.equal(pickLanguage({ url: 'ja', setting: 'en', remembered: null, browser: 'en-US' }), 'en', '全体の設定が勝つ')
  assert.equal(pickLanguage({ url: 'en', setting: 'ja', remembered: 'en', browser: 'en-US' }), 'ja')
  for (const setting of ['auto', 'fr', '', null, undefined]) {
    assert.equal(pickLanguage({ setting, remembered: 'ja', browser: 'en-US' }), 'ja', `${setting}：覚えた値`)
    assert.equal(pickLanguage({ setting, remembered: null, browser: 'en-US' }), 'en', `${setting}：ブラウザーの言語`)
  }
})

test('languageAtStart：開いたときの言語。リンクの lang はアドレスから外し、覚えるのは全体の設定が自動のときだけ', () => {
  // 設定が日本語なら、古いリンク（?lang=en）で開き直しても日本語のまま。覚えない（あとで自動にしたとき、この値を自動の答えとまちがえないため）。
  assert.deepEqual(languageAtStart({ search: '?note=a.md&lang=en', setting: 'ja', remembered: null, browser: 'en-US' }), { language: 'ja', remember: null, strip: true, search: '?note=a.md' })
  assert.deepEqual(languageAtStart({ search: '?lang=ja', setting: 'en', remembered: 'ja', browser: 'ja-JP' }), { language: 'en', remember: null, strip: true, search: '' })
  // 自動のときのリンクの lang は、Mod が Claude Code の言語から決めた答えなので覚える。
  assert.deepEqual(languageAtStart({ search: '?today=1&lang=en', setting: 'auto', remembered: 'ja', browser: 'ja-JP' }), { language: 'en', remember: 'en', strip: true, search: '?today=1' })
  // 日本語の設定で開いたあと自動にして読み込み直した（リンクなし）：前のリンクの日本語に戻らず、自動で覚えた値かブラウザーの言語。
  assert.deepEqual(languageAtStart({ search: '', setting: 'auto', remembered: null, browser: 'en-US' }), { language: 'en', remember: null, strip: false, search: '' })
  assert.deepEqual(languageAtStart({ search: '', setting: 'auto', remembered: 'ja', browser: 'en-US' }), { language: 'ja', remember: null, strip: false, search: '' })
  // 使えない lang は覚えないが、アドレスからは外す。
  assert.deepEqual(languageAtStart({ search: '?lang=fr', setting: 'auto', remembered: null, browser: 'en-US' }), { language: 'en', remember: null, strip: true, search: '' })
})

test('tn：英語は1のときだけ one、日本語はいつも other（表にないキーは名前のまま返るので、選んだ形が分かる）', () => {
  assert.equal(inLanguage('en', () => tn('x.count', 1)), 'x.count.one')
  assert.equal(inLanguage('en', () => tn('x.count', 2)), 'x.count.other')
  assert.equal(inLanguage('en', () => tn('x.count', 0)), 'x.count.other')
  assert.equal(tn('x.count', 1), 'x.count.other')
})

test('formatMonth：ja は 2026年11月、en は November 2026', () => {
  assert.equal(formatMonth(2026, 11), '2026年11月')
  assert.equal(inLanguage('en', () => formatMonth(2026, 11)), 'November 2026')
  assert.equal(inLanguage('en', () => formatMonth(2027, 1)), 'January 2027')
  assert.equal(inLanguage('en', () => formatMonth(2026, 12)), 'December 2026')
})

test('formatDateTime：ja は ja-JP、en は en-US の書き方', () => {
  const at = new Date(2026, 11, 6, 19, 5, 9)
  assert.equal(formatDateTime(at), at.toLocaleString('ja-JP'))
  assert.equal(inLanguage('en', () => formatDateTime(at)), at.toLocaleString('en-US'))
  assert.notEqual(formatDateTime(at), inLanguage('en', () => formatDateTime(at)))
})

test('保存していないの知らせ：理由は句点のない複数の行（サーバーの理由）でも、別の行に分けて出す', () => {
  const reason = 'hotkeysがオブジェクトではありません\nlanguageはauto・en・jaのどれかにしてください：fr'
  assert.equal(t('hotkey-settings.notSaved', { reason }), reason + '\n保存していません。')
  assert.equal(inLanguage('en', () => t('hotkey-settings.notSaved', { reason: 'x is wrong' })), 'x is wrong\nNot saved.')
})

test('キーの割り当ての名前と理由の文は、どちらの言語でも表にある', () => {
  for (const lang of ['en', 'ja']) {
    inLanguage(lang, () => {
      for (const item of [...HOTKEY_COMMANDS, ...FIXED_KEYS]) assert.ok(!item.label.startsWith('hotkeys.'), `${lang} ${item.label}`)
      for (const item of UNREACHABLE_KEYS) {
        const text = t(`hotkeys.unreachable.${item.reason}`, { key: 'X' })
        assert.ok(!text.startsWith('hotkeys.') && text.includes('X'), `${lang} ${item.reason}`)
      }
    })
  }
})

test('キーの割り当て：英語の表示では、名前と理由の文が英語になる', () => {
  const keys = new Map(HOTKEY_COMMANDS.map((command) => [command.id, command.key]))
  inLanguage('en', () => {
    assert.equal(HOTKEY_COMMANDS[0].label, 'Bold')
    assert.equal(hotkeyProblem(keys, 'bold', 'Mod-i', { mac: true }).text, 'Cmd+I is already used by “Italic”.')
    assert.equal(hotkeyProblem(keys, 'bold', 'Mod-o', { mac: false }).text, 'Ctrl+O is already used by “Find note”.')
    assert.match(hotkeyProblem(keys, 'checklist', 'Mod-l', { mac: true }).text, /^Cmd\+L doesn't reach NoteDock/)
    assert.match(hotkeyProblem(keys, 'bold', 'j', { mac: true }).text, /^This key can't be used/)
  })
  assert.equal(HOTKEY_COMMANDS[0].label, '太字', '戻せば日本語')
})

test('ボタンの札のキー：英語は「Bold (Cmd+B)」、日本語の札から英語の札へ書き直しても括弧を重ねない', () => {
  const button = (hotkey, hint) => ({ dataset: { hotkey, hint } })
  const items = [button('bold', 'Bold (Cmd+B)'), button('bold', '太字（Cmd+B）')]
  const root = { querySelectorAll: () => items }
  const keys = new Map([['bold', 'Mod-Shift-b']])
  inLanguage('en', () => applyHotkeyHints(root, keys, true))
  assert.deepEqual(items.map((el) => el.dataset.hint), ['Bold (Cmd+Shift+B)', '太字 (Cmd+Shift+B)'])
  applyHotkeyHints(root, keys, false)
  assert.deepEqual(items.map((el) => el.dataset.hint), ['Bold（Ctrl+Shift+B）', '太字（Ctrl+Shift+B）'])
})

test('languageSettingOf：GET /api/language の答えの language。ない・知らない値は auto', () => {
  assert.equal(languageSettingOf({ language: 'en' }), 'en')
  assert.equal(languageSettingOf({ language: 'ja' }), 'ja')
  for (const settings of [{}, { language: 'auto' }, { language: 'fr' }, { language: 1 }, null, undefined, 'x']) assert.equal(languageSettingOf(settings), 'auto', JSON.stringify(settings))
})

test('saveLanguageSetting：PUT /api/language に送り、返事の中身で保存できたかを見る', async () => {
  const sent = []
  const reply = (data, ok = true, status = 200) => async (url, init) => {
    sent.push([url, init.method, JSON.parse(init.body)])
    return { ok, status, data }
  }
  assert.deepEqual(await saveLanguageSetting(reply({ language: 'ja' }), 'ja'), { ok: true })
  assert.deepEqual(await saveLanguageSetting(reply({ language: 'auto' }), 'auto'), { ok: true })
  assert.deepEqual(sent, [['/api/language', 'PUT', { language: 'ja' }], ['/api/language', 'PUT', { language: 'auto' }]])
  assert.equal((await saveLanguageSetting(reply({ language: 'en' }), 'ja')).ok, false, '返事が違う値なら失敗')
  assert.deepEqual(await saveLanguageSetting(reply({ errors: ['だめ'] }, false, 400), 'en'), { ok: false, why: 'だめ' })
  assert.deepEqual(await saveLanguageSetting(reply(null, false, 500), 'en'), { ok: false, why: 'サーバーが受け付けませんでした（500）。' })
  assert.deepEqual(await saveLanguageSetting(async () => { throw new Error('x') }, 'en'), { ok: false, why: 'サーバーにつながりませんでした。' })
})

test('ブラウザーで開いたとき：全体の設定が Auto ならリンクの lang を localStorage に覚えてアドレスから外し、<html lang> を合わせる', () => {
  const url = new URL('../src/i18n/index.mjs', import.meta.url).href
  const run = (search, stored, browser, setting) => {
    const script = `
      const store = new Map(${JSON.stringify(stored === null ? [] : [['notedock-auto-lang', stored]])})
      const calls = []
      globalThis.location = { search: ${JSON.stringify(search)}, pathname: '/', hash: '#c=K' }
      globalThis.history = { state: { a: 1 }, replaceState: (state, title, url) => calls.push([state, url]) }
      globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }
      globalThis.document = { documentElement: { dataset: ${JSON.stringify(setting === undefined ? {} : { languageSetting: setting })} } }
      Object.defineProperty(globalThis, 'navigator', { value: { language: ${JSON.stringify(browser)} }, configurable: true })
      const m = await import(${JSON.stringify(url)})
      console.log(JSON.stringify({ lang: m.language(), html: document.documentElement.lang, stored: store.get('notedock-auto-lang') ?? null, calls }))`
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }))
  }
  assert.deepEqual(run('?note=a.md&lang=ja', null, 'en-US'), { lang: 'ja', html: 'ja', stored: 'ja', calls: [[{ a: 1 }, '/?note=a.md#c=K']] })
  assert.deepEqual(run('?lang=en', 'ja', 'ja-JP'), { lang: 'en', html: 'en', stored: 'en', calls: [[{ a: 1 }, '/#c=K']] })
  assert.deepEqual(run('?today=1', 'ja', 'en-US'), { lang: 'ja', html: 'ja', stored: 'ja', calls: [] }, 'リンクになければ覚えた値')
  assert.deepEqual(run('?pane=right', null, 'ja-JP'), { lang: 'ja', html: 'ja', stored: null, calls: [] }, 'どちらもなければブラウザーの言語')
  assert.deepEqual(run('?lang=fr', null, 'en-US'), { lang: 'en', html: 'en', stored: null, calls: [[{ a: 1 }, '/#c=K']] }, '使えない値は覚えずに外す')
  // サーバーが index.html の <html data-language-setting> に書いた全体の設定。English か日本語ならリンクより先に使い、リンクの値は覚えない。
  assert.deepEqual(run('?today=1', 'ja', 'ja-JP', 'en'), { lang: 'en', html: 'en', stored: 'ja', calls: [] }, '全体の設定。覚えた値は変えない')
  assert.deepEqual(run('?pane=right', null, 'en-US', 'ja'), { lang: 'ja', html: 'ja', stored: null, calls: [] })
  assert.deepEqual(run('?lang=en', null, 'ja-JP', 'ja'), { lang: 'ja', html: 'ja', stored: null, calls: [[{ a: 1 }, '/#c=K']] }, '全体の設定が古いリンクの lang に勝ち、覚えずに外す')
  assert.deepEqual(run('?lang=ja', 'en', 'en-US', 'auto'), { lang: 'ja', html: 'ja', stored: 'ja', calls: [[{ a: 1 }, '/#c=K']] }, 'Auto ならリンクの lang を覚え直す')
  assert.deepEqual(run('?today=1', 'ja', 'en-US', 'auto'), { lang: 'ja', html: 'ja', stored: 'ja', calls: [] }, 'Auto なら今までどおり覚えた値')
  assert.deepEqual(run('?today=1', null, 'en-US', 'auto'), { lang: 'en', html: 'en', stored: null, calls: [] }, 'Auto なら今までどおりブラウザーの言語')
})

test('knowsAutoLanguage：Auto のときにリンクで受け取った言語（localStorage の notedock-auto-lang）を覚えているか', () => {
  const store = new Map()
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: (k) => store.get(k) ?? null }, configurable: true })
  try {
    assert.equal(knowsAutoLanguage(), false)
    store.set('notedock-auto-lang', 'fr')
    assert.equal(knowsAutoLanguage(), false, '使えない値は覚えていないのと同じ')
    store.set('notedock-auto-lang', 'en')
    assert.equal(knowsAutoLanguage(), true)
  } finally {
    if (saved) Object.defineProperty(globalThis, 'localStorage', saved)
    else delete globalThis.localStorage
  }
})
