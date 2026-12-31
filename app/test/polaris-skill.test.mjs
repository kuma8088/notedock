// Mod のスキルの文（mod/skills/tasks/SKILL.md）の「連動しているとき」の例と決まりが、今のコードの作る形と同じかを確かめる。
// コードを変えたら、スキルの文も直す。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import words from '../src/i18n/polaris.mjs'
import { taskNoteText } from '../src/polaris/add.mjs'
import { convertLine } from '../src/polaris/convert.mjs'
import { core } from '../src/polaris/core.generated.mjs'
import { taskFromLine } from '../src/task-line.mjs'

const skill = fs.readFileSync(fileURLToPath(new URL('../../mod/skills/tasks/SKILL.md', import.meta.url)), 'utf8')
const linked = skill.split('\n## When NoteDock is linked with Polaris Planner\n')[1] ?? ''
const has = (text) => assert.ok(linked.includes(text), `スキルの文にありません: ${text}`)

test('作ったばかりのタスクの例は、taskNoteText の書く形と同じ', () => {
  has(`\`\`\`markdown\n${taskNoteText({ date: '2027-01-15', due: '2027-01-20', project: '動画づくり' }, '', null)}\`\`\``)
  has('"[[02_プロジェクト/動画づくり]]"')
})

test('行をリンクに変える例は、convertLine の書く形と同じ', () => {
  const convert = (text, boxed) => {
    const made = convertLine(taskFromLine({ path: 'a.md', text, line: 1, periodicRoot: null }), boxed)
    return `\`${text}\` becomes \`${made.after.lead}${made.after.body}\``
  }
  has(convert('- 9:00 - 10:00 買い物', true))
  has(convert('- 買い物', false))
})

test('初めの設定の値と、名前の決まりは、コードと同じ', () => {
  for (const key of ['taskFolder', 'projectFolder', 'dailyFolder', 'dailyFormat', 'heading']) has(`\`${core.DEFAULTS[key]}\``)
  has(`\`count\` (${core.DEFAULTS.count})`)
  const signs = linked.match(/The name can't contain `([^`]+)`/)[1].split(' ')
  assert.deepEqual(signs, [...'\\/:*?"<>|#^[]'])
  for (const sign of signs) assert.ok(core.nameError(`a${sign}b`, []), sign)
  assert.ok(core.nameError('あ'.repeat(81), []) && !core.nameError('あ'.repeat(80), []))
  has("can't end with `.md`")
})

// この2つの値のときに NoteDock が日のノートに書かないことは、polaris-forms.test.mjs と polaris-review.test.mjs が見る。
test('日のノートに書かない人の見分け方は、設定に入る値と同じ', () => {
  assert.equal(core.CHOICES.off, '使わない')
  has('`forms.日` is `off` (使わない) or `setup` is `new`')
  has('With `own` (their own style)')
  assert.ok(Object.hasOwn(core.CHOICES, 'own'))
})

test('見るだけと、止まっているときの見分け方：errors に入る文に、スキルの文に書いた言葉がある（英語と日本語）', () => {
  has('view only (見るだけ)')
  has('linking is paused (連動を止めています)')
  for (const [lang, readOnly, stopped] of [['en', /view only/i, /linking.*paused/i], ['ja', /見るだけ/, /連動を止めています/]]) {
    for (const [key, text] of Object.entries(words[lang])) {
      if (key.startsWith('polaris.readonly.')) assert.match(text, readOnly, key)
      if (['polaris.notice.gone', 'polaris.notice.unreadable'].includes(key)) assert.match(text, stopped, key)
    }
  }
})
