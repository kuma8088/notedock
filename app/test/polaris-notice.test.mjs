// 「Polaris Planner と連動」の知らせ：右の列と部品に出す文、「タスクにする」を断る理由、「仕事を足す」のあとの知らせ。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { scanVault } from '../server/paths.mjs'
import { createPolaris } from '../server/polaris.mjs'
import { convertStop } from '../src/polaris/convert.mjs'
import { sideModel } from '../src/polaris/side.mjs'
import { addedNotice, todayModel } from '../src/polaris/widget.mjs'
import { NOW, TODAY, polarisNotePath, writePolarisVault } from './polaris-vault.mjs'
import { makeTempDir } from './tmp.mjs'

const DAY = polarisNotePath('daily')
const PLANNER = 'plugins/polaris-planner'
const ALL = { add() {}, make() {}, check() {} }

function reader(options = {}) {
  const root = fs.realpathSync(makeTempDir('polaris-notice-'))
  writePolarisVault(root, options)
  return { root, polaris: createPolaris(root, { notes: () => scanVault(root) }) }
}
const look = (options) => reader(options).polaris.view({ date: TODAY })

test('見るだけの理由と、行だけにチェックがある仕事は、本文の部品と右の列に同じ文で出る。ふだんは右の列に何も足さない', async () => {
  assert.deepEqual(sideModel(await look(), ALL).notes, [])
  const { root, polaris } = reader({ settings: { [`${PLANNER}/main.js`]: 'x' } })
  const file = path.join(root, DAY)
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll(/\[ \](.*\[\[動画の構成を書く\]\])/g, '[x]$1'))
  const view = await polaris.view({ date: TODAY })
  const texts = [
    'Polaris Planner 0.1.1 に、この NoteDock はまだ対応していません。今は見るだけにしています。仕事を足すことと完了は、NoteDock の次の版が出るまで Obsidian で行ってください。',
    '「動画の構成を書く」は、今日のノートの行にチェックがありますが、タスクは完了になっていません。Obsidian で完了にしてください。',
  ]
  assert.deepEqual(sideModel(view, ALL).notes, texts)
  assert.deepEqual(todayModel(view, ALL).notices, [
    { warn: true, text: texts[0] },
    { warn: true, text: texts[1], open: { path: '03_タスク/動画の構成を書く.md', text: '「動画の構成を書く」を開く' } },
  ])
  // 前の日のノートでは言わない。
  assert.deepEqual((await polaris.view({ date: '2027-01-14', today: TODAY })).notices.filter((notice) => notice.kind === 'rowOnly'), [])
})

test('「タスクにする」：見るだけと、設定のファイルが読めない間は断る。外したときとオフのときは、前からの形で作る', async () => {
  const stop = async (options) => convertStop(await look(options))?.key ?? null
  assert.equal(await stop({}), null)
  assert.equal(await stop({ settings: { [`${PLANNER}/main.js`]: 'x' } }), 'polaris.readonly.version')
  assert.equal(await stop({ settings: { [`${PLANNER}/data.json`]: '{' } }), 'polaris.notice.unreadable')
  assert.equal(await stop({ settings: { 'daily-notes.json': '[]' } }), 'polaris.notice.unreadable')
  assert.equal(await stop({ polaris: false }), null)
  assert.equal(convertStop({ on: false }), null)
})

test('「仕事を足す」のあと：ほかの日の分は、本当に出た所（今日の仕事か、これからの仕事）を言う。今日の分は言わない', async () => {
  const add = async (date, options) => {
    const { polaris } = reader(options)
    const { path: made } = await polaris.add({ title: '例の仕事', project: '02_プロジェクト/動画づくり.md', date, today: TODAY, now: NOW })
    const view = await polaris.view({ date: TODAY })
    const notice = addedNotice(view, made, { title: '例の仕事', date }, TODAY)
    if (notice) assert.equal(view.upcoming.some((task) => task.path === made), notice.key === 'polaris.add.later', date)
    return notice
  }
  const none = { files: { [DAY]: '## 今日の予定\n', '03_タスク/動画の構成を書く.md': null, '03_タスク/動画の題を3つ書く.md': null } }
  assert.equal(await add(TODAY, {}), null)
  assert.deepEqual(await add('2027-01-10', none), { key: 'polaris.add.shown', params: { name: '例の仕事', date: '1/10' } })
  assert.equal((await add('2027-01-10', {})).key, 'polaris.add.later', 'もう選んである日は、過ぎた日の仕事でも今日の仕事に入らない')
  assert.equal((await add('2027-02-20', {})).key, 'polaris.add.later')
})
