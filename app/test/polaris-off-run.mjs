// 連動がオフのときの動きを、サーバーを本当に起動して1回通し、API の答え、変わったファイル、.obsidian を開いた回数をまとめて返す。
// polaris-off.test.mjs が、0.1.20 で採った控え（fixtures/polaris/off-golden.json）と比べる。
//
// 控えを採り直すとき：node test/polaris-off-run.mjs --write <0.1.20 の写しの app のフォルダー>
// 控えは「オフの人は 0.1.20 と変わらない」ことの基準なので、今のコードから採らない。通る操作か Vault の中身を変えたときだけ、0.1.20 の写しから採り直す。
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { ChangeSet, Text } from '@codemirror/state'

import { NOW, TODAY, polarisNotePath, readTree, writePolarisVault } from './polaris-vault.mjs'
import { makeTempDir, stopOnExit } from './tmp.mjs'

const here = (rel) => fileURLToPath(new URL(rel, import.meta.url))
export const GOLDEN = here('./fixtures/polaris/off-golden.json')
export const PRELOAD = here('./fixtures/polaris/count-obsidian-opens.mjs')
// 試す相手の app のフォルダー。環境変数 NOTEDOCK_APP_DIR で、0.1.20 の写しなどに替えられる。
export const APP_DIR = process.env.NOTEDOCK_APP_DIR || here('..')
export const VAULTS = { 'Polaris Planner なし': { polaris: false }, 'Polaris Planner あり、オフ': { polaris: true } }

const PLAN_DAILY = polarisNotePath('daily')
const MEMO = 'メモ.md'
const MEMO_TEXT = '# メモ\n\n- [ ] 見積もりを作る 1/20\n  - 材料の値段を調べる\n- 会場に電話する\n'

async function start(appDir, root, stateDir) {
  const opensFile = path.join(makeTempDir('polaris-opens-'), 'opens.json')
  const child = stopOnExit(spawn(process.execPath, ['--import', pathToFileURL(PRELOAD).href, path.join(appDir, 'server/main.mjs'), '--root', root, '--state-dir', stateDir, '--port', '0', '--no-token'], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, COUNT_OPENS_OUT: opensFile },
  }))
  const exited = new Promise((resolve) => child.once('exit', resolve))
  const base = await new Promise((resolve, reject) => {
    let out = ''
    child.stdout.on('data', (chunk) => {
      out += chunk
      const found = /http:\/\/127\.0\.0\.1:\d+/.exec(out)
      if (found) resolve(found[0])
    })
    exited.then(() => reject(new Error(`サーバーが起動しない：${out}`)))
  })
  const stop = async () => {
    child.kill('SIGTERM')
    await exited
    return JSON.parse(fs.readFileSync(opensFile, 'utf8'))
  }
  return { base, stop }
}

export async function runOff({ appDir = APP_DIR, polaris }) {
  // 行をタスクにする書き込みと完了の書き込みは画面が作るので、試す相手の src の関数で作る。
  const src = (name) => import(pathToFileURL(path.join(appDir, 'src', name)).href)
  const { taskForDocLine, taskRequestBody, movedBody, expectedTaskPath, moveChanges, planAfterCreate } = await src('task-convert.mjs')
  const { taskDoneChange } = await src('task-check.mjs')
  const { normalizeKey } = await src('links.mjs')

  const root = fs.realpathSync(makeTempDir('polaris-off-'))
  const stateDir = makeTempDir('polaris-state-')
  writePolarisVault(root, { polaris, files: { [MEMO]: MEMO_TEXT } })
  const before = readTree(root)
  const { base, stop } = await start(appDir, root, stateDir)

  const answers = {}
  const ask = async (label, method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'x-note-editor': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
    const data = await res.json()
    if (Object.hasOwn(answers, label)) throw new Error(`同じ名前の答えが2つある：${label}`)
    answers[label] = { status: res.status, body: data }
    return data
  }
  const noteUrl = (rel) => `/api/note?path=${encodeURIComponent(rel)}`
  const look = async (when, notes) => {
    await ask(`${when} settings`, 'GET', '/api/settings')
    await ask(`${when} tasks`, 'GET', '/api/tasks')
    await ask(`${when} periodic`, 'GET', '/api/periodic?month=2027-01')
    await ask(`${when} notes`, 'GET', '/api/notes')
    for (const rel of notes) await ask(`${when} note ${rel}`, 'GET', noteUrl(rel))
  }
  const openToday = (label, extra = {}) => ask(label, 'POST', '/api/periodic/open', { period: 'daily', date: TODAY, now: NOW, ...extra })
  const save = (label, rel, text, baseHash) => ask(label, 'PUT', noteUrl(rel), { text, baseHash })
  // 画面の「タスクにする」（main.mjs の makeTask）と同じ順で、タスクを作り、元の行を書き換えて保存する。
  const convert = async (label, rel, lineText) => {
    const note = await ask(`${label} 読む`, 'GET', noteUrl(rel))
    const known = new Set((await ask(`${label} 一覧`, 'GET', '/api/notes')).known.map(normalizeKey))
    const doc = Text.of(note.text.split('\n'))
    const line = note.text.split('\n').indexOf(lineText) + 1
    const found = taskForDocLine(doc, line, { path: rel, periodicRoot: '01_計画', known })
    if (!found.ok) throw new Error(`タスクにできない行：${lineText}（${found.reason}）`)
    const body = found.children ? movedBody(found, { notePath: rel, taskPath: normalizeKey(expectedTaskPath(found, TODAY)), known }) : ''
    const created = await ask(`${label} 作る`, 'POST', '/api/tasks', taskRequestBody(found, TODAY, body))
    const plan = planAfterCreate({ sameNote: true, canWrite: true, doc, found })
    const text = ChangeSet.of(moveChanges(plan.at, created.path, plan.children, rel), doc.length).apply(doc).toString()
    await save(`${label} 保存`, rel, text, note.hash)
  }
  const setDone = async (label, rel, done) => {
    const note = await ask(`${label} 読む`, 'GET', noteUrl(rel))
    await save(`${label} 保存`, rel, taskDoneChange(note.text, done).text, note.hash)
  }

  let opens
  try {
    // 日付のノートの置き場をまだ決めていない人
    await look('置き場なし', [PLAN_DAILY])
    await openToday('置き場なし 今日のノート')
    // 置き場を Polaris Planner と同じフォルダーにした人。0.1.20 は、Polaris Planner の今日のノートとは別の場所に作る。
    await ask('置き場を決める', 'PUT', '/api/settings', { periodicRoot: '01_計画', periodicTemplates: { daily: '08_テンプレート/デイリーノート.md', weekly: '08_テンプレート/週間.md' }, taskSoonDays: 5 })
    await look('操作の前', [PLAN_DAILY, polarisNotePath('weekly'), '03_タスク/動画の構成を書く.md', 'Tasks/請求書を送る.md', 'ホーム.md', MEMO])
    await ask('隠しフォルダーのノート', 'GET', noteUrl('.obsidian/plugins/polaris-planner/a.md'))

    await openToday('今日のノートを探す', { dryRun: true })
    const daily = await openToday('今日のノートを作る')
    await openToday('今日のノートをもう一度開く')
    await ask('今週のノートを作る', 'POST', '/api/periodic/open', { period: 'weekly', date: TODAY, now: NOW })
    await ask('タスクを作る', 'POST', '/api/tasks', { title: '会場を予約する', due: '2027-01-20', created: TODAY })
    await setDone('請求書を完了', 'Tasks/請求書を送る.md', true)
    await setDone('予約を完了', 'Tasks/2027-01-15-会場を予約する.md', true)
    await setDone('予約を戻す', 'Tasks/2027-01-15-会場を予約する.md', false)
    await convert('メモの行をタスクに', MEMO, '- [ ] 見積もりを作る 1/20')
    await convert('選択の行をタスクに', PLAN_DAILY, '- [ ] 知人にお礼の連絡をする')
    // 今日のノートで、行にチェックを付けて保存する。前の hash で保存すると断られる。
    const note = await ask('チェックを付ける 読む', 'GET', noteUrl(PLAN_DAILY))
    const checked = note.text.replaceAll('- [ ] [[動画の構成を書く]]', '- [x] [[動画の構成を書く]]').replace('- [ ] 20:00', '- [x] 20:00')
    await save('チェックを付ける 保存', PLAN_DAILY, checked, note.hash)
    await save('前の hash で保存', PLAN_DAILY, `${checked}もう1行\n`, note.hash)
    await look('操作のあと', [PLAN_DAILY, daily.path, polarisNotePath('weekly'), '03_タスク/動画の構成を書く.md', 'Tasks/請求書を送る.md', MEMO])
  } finally {
    opens = await stop()
  }

  const after = readTree(root)
  const state = readTree(stateDir)
  const settingsFile = Object.keys(state).find((rel) => /^vaults\/[^/]+\/settings\.json$/.test(rel))
  return {
    answers,
    // 変わったファイルだけを持つ。ほかのファイルは、組み立てたときと同じ。
    changed: Object.fromEntries(Object.entries(after).filter(([rel, text]) => before[rel] !== text)),
    deleted: Object.keys(before).filter((rel) => !Object.hasOwn(after, rel)),
    settings: state[settingsFile],
    // サーバーがデータフォルダーに置いたファイルの名前（バックアップは時刻が名前に入るので除く）
    stateFiles: Object.keys(state).filter((rel) => !rel.startsWith('backups/')).map((rel) => rel.replace(/^vaults\/[^/]+/, 'vaults/<Vault>')),
    opens,
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [flag, appDir] = process.argv.slice(2)
  if (flag !== '--write' || !appDir) throw new Error('使い方：node test/polaris-off-run.mjs --write <0.1.20 の写しの app のフォルダー>')
  const golden = { source: execFileSync('git', ['-C', appDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), vaults: {} }
  for (const [name, options] of Object.entries(VAULTS)) {
    const { opens, ...result } = await runOff({ appDir: path.resolve(appDir), ...options })
    // 数えた全部の回数（calls）は持たない。.obsidian に触った分（hits）だけを控える。
    golden.vaults[name] = { ...result, obsidianOpens: opens.hits }
    console.log(name, `答え ${Object.keys(result.answers).length}件`, `変わったファイル ${Object.keys(result.changed).length}件`, `.obsidian ${opens.hits.length}回（全部で ${opens.calls}回）`)
  }
  fs.writeFileSync(GOLDEN, `${JSON.stringify(golden, null, 1)}\n`)
}
