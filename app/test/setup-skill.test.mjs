// Mod の setup のスキルの文（mod/skills/setup/SKILL.md。/notedock:setup で Claude が設定を聞く手順）が、
// 設定画面のボタンと欄の名前を、画面の文字（i18n）のとおりに書いているかを確かめる。画面の文字を変えたら、スキルの文も直す。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import settingsText from '../src/i18n/hotkey-settings.mjs'
import mainText from '../src/i18n/main.mjs'

// 公開用のリポジトリの並び（app と mod が兄弟）では、スキルの文は必ずある。なければ skip せずに落とす。
const skillPath = fileURLToPath(new URL('../../mod/skills/setup/SKILL.md', import.meta.url))
const skill = fs.readFileSync(skillPath, 'utf8')

test('スキルの文の先頭に name と description がある', () => {
  assert.match(skill, /^---\nname: setup\ndescription: .+\n---\n/)
  // 引用符で囲まない YAML の値なので、「: 」と「 #」を入れない（きびしい読み方の YAML で読めなくなり、スキルが届かない）
  const description = skill.split('\n')[2].slice('description: '.length)
  assert.doesNotMatch(description, /: | #/)
})

test('スキルの文が書く設定画面のボタンと欄の名前は、英語と日本語の画面の文字と同じ', () => {
  for (const lang of ['en', 'ja']) {
    for (const name of [settingsText[lang]['hotkey-settings.open'], settingsText[lang]['hotkey-settings.periodic'], mainText[lang]['main.periodicRoot.confirm']]) {
      assert.ok(typeof name === 'string' && name, lang)
      assert.ok(skill.includes(name), 'スキルの文にありません: ' + name)
    }
  }
})
