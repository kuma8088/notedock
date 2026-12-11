// 設定画面（hotkey-settings.mjs）のうち、DOM を使わずに決めるところ（0.1.9 のレビューの直し）。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { askExamples, duplicateSummary, periodicHint, resetTargets, settingsNoteRows } from '../src/hotkey-settings.mjs'
import { HOTKEY_COMMANDS, hotkeyMarks, resolveHotkeys, writtenHotkeys } from '../src/hotkeys.mjs'
import { language, setLanguage } from '../src/i18n/index.mjs'

const MAC = { mac: true }

test('設定画面の日本語は「ひな形」ではなく「テンプレート」と書く（0.1.16。Claude に頼める設定の例と言葉をそろえる）', () => {
  const before = language()
  try {
    setLanguage('ja')
    const text = [periodicHint('nested'), periodicHint('flat')].join('\n')
    assert.ok(!text.includes('ひな形'), text)
    assert.ok(text.includes('テンプレートの設定も消えます'), text)
  } finally {
    setLanguage(before)
  }
})
const marksOf = (value) => {
  const got = resolveHotkeys(value, MAC)
  return hotkeyMarks(got.keys, got.clashes, MAC)
}

// いま使っているキーどうしが重複している印（fromSettings でない conflict）。resolveHotkeys はぶつかった側を既定に戻すので、settings.json からは作れず、キーの Map を手で作る。
const liveMarks = (pairs) => {
  const keys = new Map(HOTKEY_COMMANDS.map((command) => [command.id, command.key]))
  for (const [id, key] of Object.entries(pairs)) keys.set(id, key)
  return hotkeyMarks(keys, new Map(), MAC)
}

test('askExamples：Claude に頼める設定の例。置き場が決まっていれば置き方とテンプレートも出す。置き場の例は、置き場の欄で選べるので出さない（0.1.15）', () => {
  const withRoot = askExamples(true)
  const common = [
    'NoteDock の色を、落ち着いた緑にして',
    'NoteDock の本文の文字を少し大きくして',
    'NoteDock で貼った画像は attachments フォルダーに置いて',
    'NoteDock のファイルの一覧に、archive フォルダーを出さないで',
  ]
  assert.deepEqual(withRoot.slice(0, 4), [
    'NoteDock の色を、落ち着いた緑にして',
    'NoteDock の本文の文字を少し大きくして',
    'NoteDock で貼った画像は attachments フォルダーに置いて',
    'NoteDock のファイルの一覧に、archive フォルダーを出さないで',
  ])
  assert.ok(withRoot.some((text) => text.includes('置き場の直下')))
  assert.ok(withRoot.some((text) => text.includes('テンプレート')))
  assert.ok(!withRoot.some((text) => text.includes('置き場を')))
  assert.equal(withRoot.length, 6)
  // 置き場が決まっていなければ、置き方とテンプレートは出さず、ほかの4つだけ。置き場を決める例も出さない。
  assert.deepEqual(askExamples(false), common)
  const before = language()
  try {
    setLanguage('en')
    assert.equal(askExamples(true).length, 6)
    assert.equal(askExamples(false).length, 4)
    assert.ok(!askExamples(false).some((text) => /Journal|daily notes/.test(text)), '英語でも置き場の例は出さない')
    assert.ok(askExamples(false).every((text) => /^[\x20-\x7e’]+$/.test(text)), '英語の画面では英語の例')
  } finally {
    setLanguage(before)
  }
})

test('periodicHint：置き場の欄の説明は、置き方に合わせてデイリーノートの場所を出す（0.1.14）', () => {
  assert.ok(periodicHint('nested').includes('「年/Daily/月/日付.md」'))
  assert.ok(periodicHint(undefined).includes('「年/Daily/月/日付.md」'))
  assert.ok(periodicHint('flat').includes('すぐ中に「日付.md」'))
  assert.ok(!periodicHint('flat').includes('年/Daily'))
  // 「使わない」を押したあと画面で起きることも書く。
  for (const layout of ['nested', 'flat']) assert.ok(periodicHint(layout).includes('今日のノートのボタンが消え、カレンダーと時間割の欄も隠れます。ノートはそのまま残ります。'), layout)
  const before = language()
  try {
    setLanguage('en')
    assert.ok(periodicHint('nested').includes('Year/Daily/Month/Date.md'))
    assert.ok(periodicHint('flat').includes('straight inside it, named by date (Date.md)'))
  } finally {
    setLanguage(before)
  }
})

test('duplicateSummary：開いた時点で、重複している行の名前を一覧の上にまとめる。届かないキーの印は数えない', () => {
  // 既定のままでも届かないキーの印は4行あるが、重複ではない。
  assert.equal(duplicateSummary(marksOf(undefined)), '')
  // いま使っているキーが重複している：斜体を太字と同じ Cmd+B にした。
  assert.equal(duplicateSummary(liveMarks({ italic: 'Mod-b' })), '重複しているキーが2件あります：太字、斜体。下の一覧で「重複」の印が付いた行です。')
  const before = language()
  try {
    setLanguage('en')
    assert.match(duplicateSummary(liveMarks({ italic: 'Mod-b' })), /^2 duplicate keys: Bold, Italic\./)
    assert.match(duplicateSummary(liveMarks({ foldAll: 'Mod-Shift-x', link: 'Mod-Shift-x' })), /^2 duplicate keys: Link, Fold all\./)
  } finally {
    setLanguage(before)
  }
})

test('duplicateSummary：settings.json のキーがぶつかって既定に戻した行は、いま重複しているキーと分けて「settings.json で選んだキーがほかと重複しているため、既定のキーにした行」として数える', () => {
  // 太字を Cmd+Z（取り消し）にした：太字はいま Cmd+B で、何ともぶつかっていない。
  const one = duplicateSummary(marksOf({ bold: 'Mod-z' }))
  assert.equal(one, 'settings.json で選んだキーがほかと重複しているため、既定のキーにした行が1件あります：太字。下の一覧で「重複」の印が付いた行です。')
  assert.doesNotMatch(one, /重複しているキー/)
  // 2行目（斜体）と、一覧の下のほう（全部たたむ、13行目）。
  assert.match(duplicateSummary(marksOf({ italic: 'Mod-b', foldAll: 'Mod-k' })), /^settings\.json で選んだキーがほかと重複しているため、既定のキーにした行が2件あります：斜体、全部たたむ。/)
  // 両方あるときは、いま重複しているキーを先に、行を分けて出す。
  const both = new Map([...marksOf({ bold: 'Mod-z' }), ...liveMarks({ foldAll: 'Mod-Shift-x', link: 'Mod-Shift-x' })])
  const lines = duplicateSummary(both).split('\n')
  assert.equal(lines.length, 2)
  assert.match(lines[0], /^重複しているキーが2件あります：リンク、全部たたむ。/)
  assert.match(lines[1], /^settings\.json で選んだキーがほかと重複しているため、既定のキーにした行が1件あります：太字。/)
  const before = language()
  try {
    setLanguage('en')
    assert.match(duplicateSummary(marksOf({ bold: 'Mod-z' })), /^1 key in settings\.json duplicates another key, so the default is used instead: Bold\./)
    assert.match(duplicateSummary(marksOf({ italic: 'Mod-b', foldAll: 'Mod-k' })), /^2 keys in settings\.json duplicate other keys, so the defaults are used instead: Italic, Fold all\./)
    assert.doesNotMatch(duplicateSummary(marksOf({ bold: 'Mod-z' })), /duplicate key:/)
  } finally {
    setLanguage(before)
  }
})

test('resetTargets：settings.json に書いてある行は、いまのキーが既定でも「既定に戻す」を出す。全部を戻すボタンは settings.json の中身で出す', () => {
  const run = (value) => resetTargets(resolveHotkeys(value, MAC).keys, writtenHotkeys(value))
  assert.deepEqual(run(undefined), { rows: new Set(), all: false })
  // 太字を斜体と同じキーにした：太字は既定の Cmd+B のままだが、settings.json の行を消せるようにする。
  assert.deepEqual(run({ bold: 'Mod-i' }), { rows: new Set(['bold']), all: true })
  assert.deepEqual(run({ foldAll: 'Mod-j' }), { rows: new Set(['foldAll']), all: true })
  assert.deepEqual(run({ nope: 'Mod-j' }), { rows: new Set(), all: true })
  assert.deepEqual(run('broken'), { rows: new Set(), all: true })
})

test('settingsNoteRows：settings.json に書いてあるのに、いまのキーが既定で、ぶつかった印もない行に「settings.json に書いてあります」を添える', () => {
  const run = (value) => {
    const got = resolveHotkeys(value, MAC)
    return settingsNoteRows(got.keys, hotkeyMarks(got.keys, got.clashes, MAC), writtenHotkeys(value))
  }
  assert.deepEqual(run(undefined), new Set())
  // 既定と同じキー、Option だけのキー（使えないので既定にした）、読めないキー。
  assert.deepEqual(run({ bold: 'Mod-b' }), new Set(['bold']))
  assert.deepEqual(run({ bold: 'Alt-x' }), new Set(['bold']))
  assert.deepEqual(run({ bold: 'foo' }), new Set(['bold']))
  // 既定のキーでも届かない印が付く行は、印の文が「既定に戻す」の理由にならないので添える。
  const far = HOTKEY_COMMANDS.find((command) => marksOf(undefined).get(command.id)?.kind === 'unreachable')
  assert.ok(far)
  assert.deepEqual(run({ [far.id]: far.key }), new Set([far.id]))
  // ぶつかった印の行は、印の文が理由を書いている。既定と違うキーの行は「既定は」が出る。
  assert.deepEqual(run({ bold: 'Mod-z' }), new Set())
  assert.deepEqual(run({ bold: 'Mod-j' }), new Set())
  assert.deepEqual(run({ nope: 'Mod-j' }), new Set())
})
