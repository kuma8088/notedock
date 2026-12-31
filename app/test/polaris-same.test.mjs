// 本物の Polaris Planner（fixtures/polaris/main.js。POLARIS_MAIN_JS で差し替えられる）と、NoteDock の読み方（src/polaris/read.mjs）の答えが同じか。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { knownAs, sourceHashes } from '../server/polaris-source.mjs'
import { formatDate } from '../src/periodic.mjs'
import * as generated from '../src/polaris/core.generated.mjs'
import { dailyPathOf, folderOf, isPlainFormat, parseSheet, propsOf, readPlanner } from '../src/polaris/read.mjs'
import { Home, core as real, moment, readPolaris } from './polaris-obsidian.mjs'
import { LAYOUT, polarisNotePath, polarisVaultFiles, readTree, writePolarisVault } from './polaris-vault.mjs'
import { makeTempDir } from './tmp.mjs'

const SCRIPT = fileURLToPath(new URL('../scripts/vendor-polaris.mjs', import.meta.url))
const MAIN = fileURLToPath(new URL('./fixtures/polaris/main.js', import.meta.url))
const PREVIOUS_MAIN = fileURLToPath(new URL('./fixtures/polaris/main-0.1.2.js', import.meta.url))
const OLD = fileURLToPath(new URL('./fixtures/polaris/main-0.1.1.js', import.meta.url))
const { core } = generated
const nfc = (text) => text.normalize('NFC')

// 配布の Vault と、名前も書式も全部違う Vault。
const OTHER = { sheetFolder: 'plan/期', dailyFolder: '日誌', taskFolder: 'todo', projectFolder: 'work', templateFolder: 'tpl', heading: 'Today', daily: 'YYYY/M月/YYYY-MM-DD', weekly: 'GGGG-[W]WW', monthly: 'YYYY/YYYY-MM', quarterly: '[Q]/YYYY-[Q]Q', yearly: 'YYYY' }

// 書き方の違うタスク：分の数の時刻、引用符、[task]、フォルダー付きの案件、休みのプロジェクト、繰り返し、保管、状態なし、コメント、空、今日のプロパティ。
function mixedNotes(at = LAYOUT) {
  const note = (text) => `---\n${text}\n---\n`
  const files = {
    'a 分の数の時刻': '状態: これから\n予定日: 2027-01-16\n時刻: 540\ntags: [task]\n案件: ["[[動画づくり]]"]',
    'b 引用符の時刻': '状態: "これから"\n予定日: 2027-01-16\n時刻: "9:30"\ntags:\n  - task',
    'c 期限': `状態: これから\n予定日: 2027-01-10\n期限: 2027-01-17\n優先度: 急ぎ\n案件:\n  - "[[${at.projectFolder}/資格の勉強|勉強]]"\ntags:\n  - task`,
    'd 休み': '状態: これから\n予定日: 2027-01-10\n案件:\n  - "[[休みの仕事]]"\ntags:\n  - task',
    'e 繰り返し': '状態: これから\n予定日: 2027-01-18\nrecurrence: "DTSTART:20270111;FREQ=DAILY"\ncomplete_instances:\n  - 2027-01-17\ntags:\n  - task',
    'f 保管': '状態: これから\n予定日: 2027-01-10\ntags:\n  - task\n  - archived',
    'g 状態なし': '予定日: 2027-01-10',
    'h コメント': '状態: 完了 # 終わった\n予定日: 2027-01-20\n完了日: 2027-01-20',
    'i 状態が空': '状態:\n予定日: 2027-01-10',
    'j 今日を書いた仕事': '状態: これから\n今日: 2027-01-22\n予定日: 2027-02-01\n案件: "[[動画づくり]]"\ntimeEstimate: 20',
    'l プロジェクトでない案件': '状態: これから\n予定日: 2027-01-24\n案件:\n  - "[[ホーム]]"',
    'm ない案件': '状態: これから\n予定日: 2027-01-25\n案件:\n  - "[[まだない案件]]"',
    'k 引用符の中の数': '状態: これから\n予定日: 2027-01-23\n時刻: "9"',
  }
  return {
    ...Object.fromEntries(Object.entries(files).map(([name, text]) => [`${at.taskFolder}/${name}.md`, note(text)])),
    [`${at.projectFolder}/休みの仕事.md`]: note('状態: 休み\n再開する日: 2027-01-20\nカテゴリー: 仕事'),
  }
}

function saved(root) {
  return { ...core.DEFAULTS, ...JSON.parse(fs.readFileSync(path.join(root, '.obsidian/plugins/polaris-planner/data.json'), 'utf8').replace(/^\ufeff/, '')) }
}

// Vault を NoteDock の関数で読む（サーバーを通さない）。
function readOwn(root, date) {
  const settings = saved(root)
  const files = Object.fromEntries(Object.entries(readTree(root)).filter(([rel]) => rel.endsWith('.md')).map(([rel, text]) => [nfc(rel), text]))
  const inside = (key) => Object.keys(files).filter((rel) => rel.startsWith(folderOf(settings, key)))
  const daily = dailyPathOf(settings, date)
  return {
    settings,
    daily,
    ...readPlanner({
      settings,
      known: new Set(Object.keys(files)),
      sheets: inside('sheetFolder').map((rel) => ({ path: rel, data: parseSheet(files[rel]) })),
      projects: inside('projectFolder').map((rel) => ({ path: rel, props: propsOf(files[rel]) })),
      tasks: inside('taskFolder').map((rel) => ({ path: rel, props: propsOf(files[rel]) })),
      daily: files[daily] === undefined ? null : { path: daily, text: files[daily] },
      date,
      today: date,
    }),
  }
}

const answer = (calc, data, daily, date) => ({
  daily,
  today: calc.pickToday(data.tasks, data.projects, date, data.settings.count).map((task) => [task.id, calc.question(task, data.projects, data.settings.myName), calc.span(task, data.projects), calc.chain(data.plan, data.projects[task.project]?.カテゴリー).map((x) => [x.sheet.name, x.text])]),
  done: data.tasks.filter((task) => task.状態 === '完了' && task.完了日 === date).map((task) => task.id).sort(),
  all: data.tasks.map((task) => [task.id, task.状態, task.project, String(task.時刻 ?? ''), task.今日 ?? null]).sort(),
  projects: Object.values(data.projects).map((project) => [project.id, project.状態, project.カテゴリー ?? null]).sort(),
  plan: data.plan && ['年', '四半期', '月', '週'].map((key) => data.plan[key]?.name ?? null),
  problems: calc.problems(data.sheets, date).map((x) => [x.sheet.name, x.text]),
  lost: data.lost,
})

async function sameOn(root, date, note = date) {
  const plugin = await readPolaris(root, date)
  const data = plugin.read()
  const want = answer(real, { ...data, settings: plugin.settings, sheets: plugin.sheetList(), lost: plugin.lostTasks(data.tasks) }, plugin.dailyPath(), date)
  const mine = readOwn(root, date)
  const got = answer(core, mine, mine.daily, date)
  assert.deepEqual(got, want, note)
  // 日のノートの「質問型アクション」に書いた文も、同じ仕事に当たる。
  const home = Object.assign(Object.create(Home.prototype), { plugin })
  assert.deepEqual(mine.questions, plugin.practice.質問型アクション, note)
  return { got, home, data }
}

const days = (from, count) => Array.from({ length: count }, (_, i) => new Date(Date.parse(`${from}T00:00Z`) + i * 864e5).toISOString().slice(0, 10))

for (const [name, layout] of [['配布の設定', {}], ['フォルダー名と書式が全部違う設定', OTHER]]) {
  test(`${name}：12/20 から52日、今日の仕事、質問の文、つながり、使うノートが本物と同じ（12月は来年の計画、年末年始の週も）`, async () => {
    const at = { ...LAYOUT, ...layout }
    const root = fs.realpathSync(makeTempDir('polaris-same-'))
    writePolarisVault(root, { layout, files: mixedNotes(at) })
    // 「デイリータスクの選択」の、まだないタスクへのリンク。文字だけの仕事として読む。
    const today = path.join(root, polarisNotePath('daily', '2027-01-15', layout))
    fs.writeFileSync(today, fs.readFileSync(today, 'utf8').replace('- [ ] 知人に', `- [ ] [[${at.taskFolder}/まだない仕事]]\n- [ ] 知人に`))
    const seen = {}
    for (const date of days('2026-12-20', 52)) seen[date] = (await sameOn(root, date)).got
    assert.deepEqual(seen['2026-12-20'].plan, ['2027', '2027-Q1', '2027-01', null], '12月は、来年の計画を出す')
    assert.deepEqual(seen['2027-01-15'].plan, ['2027', '2027-Q1', '2027-01', '2027-W02'])
    assert.equal(seen['2027-01-15'].today.length, 4)
    assert.equal(seen['2027-01-15'].daily, polarisNotePath('daily', '2027-01-15', layout))
    assert.ok(seen['2027-01-16'].today.some(([id, text]) => id.endsWith('a 分の数の時刻.md') && text.includes('9時')))
    assert.ok(seen['2027-01-22'].today.some(([id]) => id.endsWith('j 今日を書いた仕事.md')))

    // 年末年始：前の年の最後の週に入る日。W53 があればそれ、なければ第1週。
    const week = (n) => polarisNotePath('weekly', n, layout)
    const sheet = fs.readFileSync(path.join(root, week('2027-01-15')), 'utf8')
    fs.writeFileSync(path.join(root, week('2027-01-04')), sheet.replaceAll('例：', '第1週：'))
    for (const date of days('2026-12-28', 9)) await sameOn(root, date)
    assert.equal((await sameOn(root, '2027-01-02')).got.plan[3], '2027-W01')
    fs.mkdirSync(path.dirname(path.join(root, week('2026-12-28'))), { recursive: true })
    fs.writeFileSync(path.join(root, week('2026-12-28')), sheet.replaceAll('例：', 'W53：'))
    for (const date of days('2026-12-28', 9)) await sameOn(root, date)
    assert.equal((await sameOn(root, '2027-01-02')).got.plan[3], '2026-W53')
  })
}

test('BOM と CRLF のノート、濁点の持ち方が違う名前でも、本物と同じ', async () => {
  const root = fs.realpathSync(makeTempDir('polaris-same-'))
  const files = polarisVaultFiles({ files: mixedNotes() })
  const heads = { crlf: (text) => text.replace(/\n/g, '\r\n'), bom: (text) => `\ufeff${text}` }
  let nfd = 0
  Object.entries(files).forEach(([rel, text], i) => {
    // 名前は NFD（が を か＋濁点）、中のリンクは NFC のまま。中身は BOM、CRLF、両方、そのままを順に。
    const disk = rel.startsWith('.') ? rel : rel.normalize('NFD')
    if (disk !== rel) nfd++
    if (rel.endsWith('.md')) text = [heads.bom, heads.crlf, (x) => heads.bom(heads.crlf(x)), (x) => x][i % 4](text)
    if (rel.endsWith('polaris-planner/data.json')) text = heads.bom(text.normalize('NFD'))
    fs.mkdirSync(path.dirname(path.join(root, disk)), { recursive: true })
    fs.writeFileSync(path.join(root, disk), text)
  })
  assert.ok(nfd >= 10, String(nfd))
  for (const date of days('2027-01-10', 14)) {
    const { got } = await sameOn(root, date)
    if (date !== '2027-01-15') continue
    assert.deepEqual([got.today.length, got.done.length, got.plan[3]], [3, 1, '2027-W02'])
    assert.ok(got.today.slice(0, 2).every(([, , , chain]) => chain.length === 4), JSON.stringify(got.today))
  }
})

test('日付の書式：許す記号だけなら moment と同じ答え。ほかの記号は許さない', () => {
  const plain = ['YYYY/[04_日]/YYYY-MM-DD', 'GGGG/[03_週]/GGGG-[W]WW', 'YYYY/[01_四半期]/YYYY-[Q]Q', 'YYYY-MM', 'M月D日', 'YYYYMMDD', '[]YYYY', 'GGGG-W']
  for (const format of plain) {
    assert.equal(isPlainFormat(format), true, format)
    for (const date of days('2026-01-01', 1500)) if (formatDate(date, '00:00', format) !== moment(date).format(format)) assert.fail(`${format} ${date}`)
  }
  for (const format of ['Do', 'gggg-[W]ww', 'dddd', 'MMMM', 'MMM', 'DDD', 'YY', 'YYYYY', 'HH:mm', 'Mo', 'L', '\\YYYY', '[a[b]', 'YYYY]', 'Qo', 'X']) assert.equal(isPlainFormat(format), false, format)
})

test('版の見分け：0.2.0 は now、0.1.2 は previous、0.1.1 は older。計算か、読み書きする関数が1つでも変われば null', () => {
  const now = { core: generated.CORE_SHA256, copied: generated.COPIED_SHA256 }
  const [latest, previous, older] = [MAIN, PREVIOUS_MAIN, OLD].map((file) => fs.readFileSync(file, 'utf8'))
  assert.deepEqual([latest, previous, older].map((text) => knownAs(text, now)), ['now', 'previous', 'older'])
  assert.equal(knownAs(previous.replace(/\n/g, '\r\n'), now), 'previous')
  assert.equal(knownAs(previous.replace('const RANK = { 急ぎ: 0', 'const RANK = { 急ぎ: 1'), now), null)
  assert.equal(knownAs(previous.replace('  async makeNote(name) {', '  async makeNote(name ) {'), now), null)
  // 0.2.0 で足された、場所と作り方を決める関数も見張る。
  for (const head of ['formOf(kind)', 'ownPlace(kind)', 'spot(kind)', 'startOf(name, format)', 'sheetAs(path', 'async filledOwn(', 'periodAt(path)', 'renamed(text)']) {
    const changed = latest.replace(`\n  ${head}`, `\n  ${head.replace('(', '( ')}`)
    assert.notEqual(changed, latest, head)
    assert.equal(knownAs(changed, now), null, head)
  }
})

test('取り込んだ計算は、Polaris Planner 0.2.0 から切り出したものそのまま。--check は、ホームの画面だけが使う関数の中身のほかが変わったら 1 で終わる', () => {
  const text = fs.readFileSync(MAIN, 'utf8')
  assert.deepEqual(sourceHashes(text), { core: generated.CORE_SHA256, copied: generated.COPIED_SHA256 })
  assert.deepEqual(sourceHashes(text.replace(/\n/g, '\r\n')), sourceHashes(text), '改行の書き方は見ない')

  // 仮のフォルダーに写したスクリプトで作り直しても、同じファイルになる。
  const dir = makeTempDir('polaris-vendor-')
  for (const rel of ['scripts/vendor-polaris.mjs', 'server/polaris-source.mjs']) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.copyFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), path.join(dir, rel))
  }
  const made = spawnSync(process.execPath, [path.join(fs.realpathSync(dir), 'scripts/vendor-polaris.mjs'), MAIN], { encoding: 'utf8' })
  assert.equal(made.status, 0, made.stderr)
  const own = fs.readFileSync(new URL('../src/polaris/core.generated.mjs', import.meta.url), 'utf8')
  assert.equal(fs.readFileSync(path.join(dir, 'src/polaris/core.generated.mjs'), 'utf8'), own)

  const check = (change) => {
    const file = path.join(dir, 'main.js')
    const next = change(text)
    assert.ok(change === same || next !== text, '変わっていない')
    fs.writeFileSync(file, next)
    const run = spawnSync(process.execPath, [SCRIPT, '--check', file], { encoding: 'utf8' })
    return [run.status, run.stderr]
  }
  const same = (x) => x
  assert.equal(check(same)[0], 0)
  assert.equal(check(() => fs.readFileSync(OLD, 'utf8'))[0], 0, '0.1.1 までも書ける')
  assert.equal(check(() => fs.readFileSync(PREVIOUS_MAIN, 'utf8'))[0], 0, '0.1.2 も書ける')
  assert.equal(check((x) => x.replace('const live = timed.filter(x => !x.done), now', 'const live = timed.filter(x => !x.done && x), now').replace('function brief(row) {', 'function brief(row) {\n  // 短くする'))[0], 0, 'ホームの予定の並べ方だけの変わり')
  assert.equal(check((x) => x.replace('// いちばん上の予定の、残りか', '// 残りか'))[0], 0, '関数の前の説明だけの変わり')
  assert.equal(check((x) => x.replace('return slot(x, { rest: text, soft: !range', 'return slot(x, { rest: text, soft: true'))[0], 1, '見出し選びが頼る関数')
  for (const [name, more] of [['字下げした文', '  DEFAULTS.taskFolder = "Tasks";'], ['説明に挟んだ文', '/* a */ DEFAULTS.count = 9; /* b */'], ['使っていない関数', 'function extra() {}']]) {
    for (const at of ['function brief(row) {', 'const core = { DEFAULTS']) assert.equal(check((x) => x.replace(at, `${more}\n${at}`))[0], 1, `${name}、${at} の前`)
  }
  assert.equal(check((x) => x.replace('const core = { DEFAULTS', 'const core = { DEFAULTS: { ...DEFAULTS }'))[0], 1, '外に出す名前に、値を書く')
  assert.equal(check((x) => x.replace('  linkedTask(body, path', '  linkedTask(body,  path'))[0], 1, 'タスクへのリンクの読み方')
  assert.equal(check((x) => x.replace('const RANK =', 'DEFAULTS.count = 9;\nconst RANK ='))[0], 1, '宣言でない文')
  assert.equal(check((x) => x.replace('const tagsOf =', "const setup = Object.assign(DEFAULTS, { heading: '予定' });\nconst tagsOf ="))[0], 1, '使う計算を外から変える宣言')
  assert.equal(check((x) => x.replace('  today() {', '  today( ) {'))[0], 1, '今日の決め方')
  assert.equal(check((x) => x.replace('const tagsOf =', 'DEFAULTS.count = 9;\nconst tagsOf ='))[0], 1, '画面だけの関数のあとに書いた、宣言でない文')
  assert.equal(check((x) => x.replace("text: 'ホーム'", "text: 'HOME'").replace('class Home extends', 'class  Home extends'))[0], 0, '画面だけの変わり')
  const [coreStatus, coreText] = check((x) => x.replace('const RANK = { 急ぎ: 0', 'const RANK = { 急ぎ: 1'))
  assert.equal(coreStatus, 1)
  assert.match(coreText, /計算の部分が違います/)
  assert.doesNotMatch(coreText, /書き写した関数/)
  const [copiedStatus, copiedText] = check((x) => x.replace("out.push({ id: key, name:", "out.push({ id: key,  name:"))
  assert.equal(copiedStatus, 1)
  assert.match(copiedText, /書き写した関数が違います/)
  assert.equal(check((x) => x.replace('  plainTasks() {', '  plainJobs() {'))[0], 1, '見張る関数がなくなった')
  assert.equal(spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' }).status, 2)
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--check', path.join(dir, 'nai.js')], { encoding: 'utf8' }).status, 2)
})
