import { expect, test } from 'claude-code/testing'

import { isJapaneseName, langSettingOf, resolveLang, TABLES, text } from './i18n'

test('isJapaneseName：Claude Code の language が日本語を指すか。境目（ジャワ語、地域つき、空白、大文字）', () => {
  for (const name of ['japanese', 'Japanese', 'JAPANESE', ' japanese ', 'ja', 'JA', 'ja-JP', 'ja_JP', 'ja-jp', '日本語', 'にほんご', 'nihongo']) {
    expect(isJapaneseName(name)).toBe(true)
  }
  for (const name of ['javanese', 'Javanese', 'jv', 'jav', 'jap', 'japan', 'ja-', 'ja-JPN', 'en', 'english', 'en-JP', '', '日本', undefined, null, 1, ['ja']]) {
    expect(isJapaneseName(name)).toBe(false)
  }
})

test('langSettingOf：settings.json の language。en・ja 以外は auto', () => {
  expect(langSettingOf({ language: 'en' })).toBe('en')
  expect(langSettingOf({ language: 'ja' })).toBe('ja')
  for (const settings of [{}, { language: 'auto' }, { language: 'japanese' }, { language: 'JA' }, null, undefined, 'ja', []]) {
    expect(langSettingOf(settings)).toBe('auto')
  }
})

test('resolveLang：settings.json の en・ja が先。auto なら Claude Code の language が日本語のときだけ ja', () => {
  expect(resolveLang({ language: 'en' }, 'japanese')).toBe('en')
  expect(resolveLang({ language: 'ja' }, 'english')).toBe('ja')
  expect(resolveLang({ language: 'ja' }, undefined)).toBe('ja')
  expect(resolveLang({ language: 'auto' }, 'Japanese')).toBe('ja')
  expect(resolveLang({}, '日本語')).toBe('ja')
  expect(resolveLang(null, 'ja-JP')).toBe('ja')
  expect(resolveLang(null, 'javanese')).toBe('en')
  expect(resolveLang(null, undefined)).toBe('en')
  expect(resolveLang({ language: 'fr' }, 'french')).toBe('en')
})

test('表：en と ja のキーがそろい、キーは「ファイル名.名前」で、差し込みの名前も同じ', () => {
  const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
  expect(Object.keys(TABLES.en).sort()).toEqual(Object.keys(TABLES.ja).sort())
  for (const key of Object.keys(TABLES.en)) {
    expect(/^[a-z][a-z-]*\.[A-Za-z.]+$/.test(key)).toBe(true)
    expect(holes(TABLES.en[key])).toEqual(holes(TABLES.ja[key]))
  }
})

test('text：差し込み、知らないキー、en への逃げ道', () => {
  TABLES.en['open.zzTest'] = 'Open {name} ($&)'
  TABLES.ja['open.zzTest'] = '{name} を開く'
  try {
    expect(text('en', 'open.zzTest', { name: 'A' })).toBe('Open A ($&)')
    expect(text('ja', 'open.zzTest', { name: '$&' })).toBe('$& を開く')
    expect(text('ja', 'open.zzTest')).toBe('{name} を開く')
    delete TABLES.ja['open.zzTest']
    expect(text('ja', 'open.zzTest', { name: 'A' })).toBe('Open A ($&)')
  } finally {
    delete TABLES.en['open.zzTest']
    delete TABLES.ja['open.zzTest']
  }
  expect(text('ja', 'nope.missing')).toBe('nope.missing')
})
