// 「Polaris Planner と連動」の読み口（server/polaris.mjs）と GET /api/polaris。画面に出す形を、本物の Polaris Planner の画面と比べる。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { scanVault } from '../server/paths.mjs'
import { POLARIS_FILE_MAX, createPolaris } from '../server/polaris.mjs'
import { checkVaultSettings } from '../server/vault-settings.mjs'
import { t } from '../src/i18n/index.mjs'
import { core } from '../src/polaris/core.generated.mjs'
import { periodLabel, problemText } from '../src/polaris/view.mjs'
import { Compass, FORMS, Home, NEWER, core as real, openPolaris, readPolaris, settleIn } from './polaris-obsidian.mjs'
import { LAYOUT, POLARIS_MAIN_JS, TODAY, polarisNotePath, polarisVaultFiles, readTree, writePolarisVault } from './polaris-vault.mjs'
import { closeOnExit, makeTempDir } from './tmp.mjs'

// 名前も書式も全部違う設定。
const OTHER = { sheetFolder: 'plan/期', dailyFolder: '日誌', taskFolder: 'todo', projectFolder: 'work', templateFolder: 'tpl', heading: 'Today', daily: 'YYYY/M月/YYYY-MM-DD', weekly: 'GGGG-[W]WW', monthly: 'YYYY/YYYY-MM', quarterly: '[Q]/YYYY-[Q]Q', yearly: 'YYYY' }
const LAYOUTS = [['配布の設定', {}], ['全部違う設定', OTHER]]
const PLANNER = 'plugins/polaris-planner/data.json'

function vault(options = {}) {
  const root = fs.realpathSync(makeTempDir('polaris-server-'))
  writePolarisVault(root, options)
  return root
}
const reader = (root, options = {}) => createPolaris(root, { notes: () => scanVault(root), ...options })
const look = (options, dates = { date: TODAY }) => reader(vault(options)).view(dates)
const say = ({ key, params }) => t(key, params)
const days = (from, count) => Array.from({ length: count }, (_, i) => new Date(Date.parse(`${from}T00:00Z`) + i * 864e5).toISOString().slice(0, 10))
const taskNote = (text) => `---\n${text}\n---\n`

// Polaris Planner の画面を、文字だけの木として描かせる。
class El {
  constructor(options = {}) {
    const o = typeof options === 'string' ? { cls: options } : options
    this.text = o.text ?? ''
    this.cls = o.cls ?? ''
    this.children = []
  }
  createEl(tag, options) { const el = new El(options); this.children.push(el); return el }
  createDiv(options) { return this.createEl('div', options) }
  createSpan(options) { return this.createEl('span', options) }
  addClass(cls) { this.cls += ` ${cls}` }
  appendText(text) { this.createEl('span', { text }) }
  empty() { this.children = [] }
  words() { return [this.text, ...this.children.flatMap((el) => el.words())].filter(Boolean) }
  find(cls) { return [...(this.cls.split(' ').includes(cls) ? [this] : []), ...this.children.flatMap((el) => el.find(cls))] }
}

// 本物の「今日」のブロックとホームが、その日のノートに出すもの。
async function obsidianScreen(root, date, today) {
  const plugin = await readPolaris(root, today)
  const on = (Class) => Object.assign(Object.create(Class.prototype), { plugin, app: plugin.app, containerEl: new El() }, FORMS ? { path: plugin.dailyPath(date) } : { own: date })
  const compass = on(Compass)
  compass.render()
  const { tasks, projects } = plugin.read()
  const home = on(Home)
  const next = compass.containerEl.find('plrs-next').map((el) => el.words())
  const asked = plugin.settings.style === 'question'
  return {
    ways: compass.containerEl.find('plrs-way').map((el) => [el.children[0].text, ...el.children.slice(1).map((step) => step.words())]),
    dayGoal: next.find(([head]) => head === 'この日の短期目標')?.[1] ?? null,
    first: next.find(([head]) => head === '次')?.[1] ?? null,
    open: date === today ? real.pickToday(tasks, projects, today, plugin.settings.count).map((task) => (asked ? home.ask(task, projects) : `${real.span(task, projects)} ${task.name}`)) : [],
    done: date === today ? tasks.filter((task) => task.状態 === '完了' && task.完了日 === today).map((task) => task.name).sort() : [],
  }
}
const noteDockScreen = (view) => {
  const open = view.tasks.filter((task) => !task.done).map((task) => (view.style === 'question' ? task.text : `${task.span} ${task.text}`))
  return {
    ways: view.groups.map((group) => [group.name, ...group.steps.map((step) => (step.state === 'missing' ? [] : [say(step.label), ...step.goals.map((goal) => goal.text)]))]),
    dayGoal: view.dayGoal?.text ?? null,
    first: open[0] ?? null,
    open,
    done: view.tasks.filter((task) => task.done).map((task) => task.title).sort(),
  }
}

for (const [name, layout] of LAYOUTS) {
  test(`${name}：見出しごとの目標、この日の短期目標、今日の仕事の文が、本物の画面と同じ（質問の形と、時刻と仕事の形）`, async () => {
    const at = { ...LAYOUT, ...layout }
    const daily = polarisVaultFiles({ layout })[polarisNotePath('daily', TODAY, layout)]
    const extra = {
      // 「質問型アクション」に書いた文は、その仕事に当てる。
      [polarisNotePath('daily', TODAY, layout)]: daily.replace(`## ${at.heading}`, `### 質問型アクション\n\n- 私は、夜に動画の構成を書くか？\n- 21時に机へ向かうか？\n\n## ${at.heading}`),
      [`${at.taskFolder}/期限のある仕事.md`]: taskNote('状態: これから\n予定日: 2027-01-12\n期限: 2027-01-20\n時刻: 540\n案件: "[[資格の勉強]]"'),
    }
    for (const style of ['question', 'plain']) {
      const root = vault({ layout, files: extra, settings: { [PLANNER]: { style } } })
      const polaris = reader(root)
      for (const date of [...days('2026-12-28', 6), ...days('2027-01-11', 9), '2027-02-01']) {
        assert.deepEqual(noteDockScreen(await polaris.view({ date })), await obsidianScreen(root, date, date), `${style} ${date}`)
      }
      const today = noteDockScreen(await polaris.view({ date: TODAY }))
      assert.equal(today.open.length, 3)
      assert.equal(today.ways.length, 2)
      if (style === 'question') assert.deepEqual(today.open.slice(0, 2), ['私は、夜に動画の構成を書くか？', '21時に机へ向かうか？'])
      else assert.equal(today.open[0], '20:00 – 20:45 動画の構成を書く')
      // 前の日とあとの日のノートでは、その日の目標だけを出し、仕事は出さない。
      for (const date of ['2027-01-14', '2027-01-16']) {
        const view = await polaris.view({ date, today: TODAY })
        assert.deepEqual(noteDockScreen(view), await obsidianScreen(root, date, TODAY), date)
        assert.deepEqual([view.tasks, view.upcoming, view.projects, view.groups.length], [[], [], [], 2])
      }
    }
  })
}

test('答えの形：今日の仕事、これからの仕事、プロジェクト、日のノート、フォルダー', async () => {
  const files = {
    '03_タスク/毎日の英単語.md': taskNote('状態: これから\n予定日: 2027-01-14\nrecurrence: "FREQ=DAILY"\n案件: "[[資格の勉強]]"'),
    '03_タスク/日付のない仕事.md': taskNote('状態: これから'),
    '02_プロジェクト/終わった仕事.md': taskNote('状態: 完了\nカテゴリー: 仕事'),
    '02_プロジェクト/片づけ.md': taskNote('状態: 進行中\nカテゴリー: 家のこと\n並び: 0'),
  }
  const view = await look({ files })
  assert.deepEqual([view.on, view.active, view.version, view.readOnly, view.date, view.today, view.style], [true, true, '0.1.1', null, TODAY, TODAY, 'question'])
  assert.deepEqual(view.tasks.map((x) => [x.title, x.time, x.done, x.check, x.plain, x.group]), [
    ['動画の題を3つ書く', '7:30', true, true, false, '仕事'],
    ['動画の構成を書く', '20:00', false, true, false, '仕事'],
    ['問題集を8問解く', '21:00', false, true, false, '勉強'],
    ['知人にお礼の連絡をする', '', false, true, true, null],
  ])
  assert.deepEqual([view.tasks[3].id, view.tasks[3].path, view.tasks[1].path, view.tasks[1].project], ['文字：知人にお礼の連絡をする', null, '03_タスク/動画の構成を書く.md', '02_プロジェクト/動画づくり.md'])
  // これからの仕事は予定日の順。過ぎたものに印、日付のないものは最後、繰り返しにはチェックを出さない。
  assert.deepEqual(view.upcoming.map((x) => [x.title, x.date, x.overdue, x.check, x.recurring]), [
    ['毎日の英単語', '2027-01-14', true, false, true],
    ['記事の下書きを書く', '2027-01-18', false, true, false],
    ['日付のない仕事', '', false, true, false],
  ])
  assert.deepEqual(view.projects.map((x) => [x.name, x.category, x.goals.map((goal) => goal.text)]), [
    ['片づけ', '家のこと', []],
    ['動画づくり', '仕事', ['例：動画の発信を仕事の柱にする', '例：動画を12本公開する', '例：動画を4本公開する', '例：1本目を公開する']],
    ['資格の勉強', '勉強', ['例：資格の試験に合格する', '例：問題集を1冊終える', '例：問題集を120問解く', '例：問題集を30問解く']],
  ])
  const { settings, ...daily } = view.daily
  assert.deepEqual(daily, { path: polarisNotePath('daily'), place: polarisNotePath('daily'), heading: '今日の予定', block: true, problem: null, frame: false, own: false })
  assert.equal(settings.heading, '今日の予定')
  assert.deepEqual(view.folders, { sheets: '01_計画/', tasks: '03_タスク/', projects: '02_プロジェクト/', daily: '01_計画/' })
  assert.deepEqual(view.dayGoal, { text: '例：動画の構成を終える', name: '2027-W02', path: polarisNotePath('weekly') })
  assert.deepEqual(view.notices, [])

  // 名前の濁点の持ち方が違っても、ディスクの上の名前で返す。
  const root = fs.realpathSync(makeTempDir('polaris-server-'))
  for (const [rel, text] of Object.entries(polarisVaultFiles())) {
    const disk = rel.startsWith('.') ? rel : rel.normalize('NFD')
    fs.mkdirSync(path.dirname(path.join(root, disk)), { recursive: true })
    fs.writeFileSync(path.join(root, disk), text)
  }
  const nfd = await reader(root).view({ date: TODAY })
  const onDisk = new Set(scanVault(root).known)
  const paths = [nfd.daily.path, nfd.dayGoal.path, ...nfd.groups.flatMap((group) => group.steps.map((step) => step.path)), ...nfd.projects.map((x) => x.id), ...[...nfd.tasks, ...nfd.upcoming].filter((x) => !x.plain).flatMap((x) => [x.path, x.project])]
  assert.equal(paths.length, 20)
  for (const rel of paths) assert.ok(onDisk.has(rel), rel)
})

test('期間の呼び方と、書きまちがいの文は、Polaris Planner と同じ（日本語）', () => {
  for (const date of ['2026-12-31', '2027-01-01', '2027-01-15', '2027-05-03']) {
    for (const name of ['2026', '2027', '2028', '2026-Q4', '2027-Q1', '2027-Q2', '2026-12', '2027-01', '2027-05', '2026-W53', '2027-W02', '2027-W18']) assert.equal(say(periodLabel(name, date)), real.when({ 期間: name }, date), `${name} ${date}`)
  }
  assert.deepEqual(problemText('見出し「ターゲット」が見つかりません'), { key: 'polaris.problem.heads', params: { heads: '「ターゲット」' } })
  assert.deepEqual(problemText('知らない文'), { key: 'polaris.problem.other', params: { text: '知らない文' } })
  // 書きまちがいの文を全部出させて、どれも表の文と一致することを見る。
  const sheet = (path_, text, more) => ({ 期間: path_.split('/').pop(), name: path_, data: real.parseSheet(text), ...more })
  const good = polarisVaultFiles()[polarisNotePath('monthly')]
  const said = [
    [sheet('a/2027-01', good), sheet('b/2027-01', good)],
    [sheet('2027', good, { error: true }), sheet('2027年', good), sheet('2027-Q1', good.replaceAll('### ', '## ')), sheet('2027-01', good.replace('## ターゲット', '## 今月の目標'))],
  ].flatMap((sheets) => real.problems(sheets, TODAY).map((x) => x.text))
  const keys = said.map((text) => { const found = problemText(text); assert.equal(say(found), text); return found.key })
  assert.deepEqual([...new Set(keys)].sort(), ['flat', 'heads', 'name', 'same', 'unread', 'year'].map((x) => `polaris.problem.${x}`))
})

test('知らせ：1年のノートがない、目標がない、週だけがない、2つない、見出しが違う、選んだのに読めない仕事', async () => {
  const at = polarisNotePath
  const brief = (view) => view.notices.map(({ kind, key, params, name, path: rel, make }) => ({ kind, text: say({ key, params }), ...(rel && { name, path: rel }), ...(make && { make }) }))
  const base = polarisVaultFiles()

  const noYear = await look({ files: { [at('yearly')]: null } })
  assert.deepEqual(brief(noYear), [{ kind: 'noYear', text: '1年のノート「2027」がまだありません。作って目標を書くと、ここに今日までのつながりが出ます。', make: '2027' }])
  assert.deepEqual([noYear.tasks.length, noYear.tasks[0].group], [4, '仕事'], '今日の仕事はそのまま出す')
  assert.deepEqual(noYear.groups[0].steps.map((step) => [step.period, step.state]), [['year', 'missing'], ['quarter', 'ok'], ['month', 'ok'], ['week', 'ok']], '1年のノートがなくても、ほかの期間の目標は出す')

  const other = await look({ files: { [at('yearly')]: '# 2027 の日記\n' } })
  assert.deepEqual(brief(other).map((x) => [x.kind, x.path, x.make]), [['notPlan', at('yearly'), undefined]], '別のことに使っているノートには、作るを出さない')

  const empty = (text) => text.replace(/- \[ \] 例：.*/g, '- [ ] ')
  const noGoals = await look({ files: Object.fromEntries(['yearly', 'quarterly', 'monthly', 'weekly'].map((x) => [at(x), empty(base[at(x)])])) })
  assert.deepEqual(brief(noGoals).map((x) => [x.kind, x.name, x.path]), [['noGoals', '2027', at('yearly')]])
  assert.equal(noGoals.tasks.length, 4)

  const noWeek = await look({ files: { [at('weekly')]: null } })
  assert.deepEqual(brief(noWeek), [{ kind: 'noPeriod', text: '今週のノート「2027-W02」がまだありません。', make: '2027-W02' }])
  assert.deepEqual(noWeek.groups[0].steps.map((step) => step.state), ['ok', 'ok', 'ok', 'missing'])
  assert.deepEqual(noWeek.groups[0].steps[3], { period: 'week', label: { key: 'polaris.period.thisWeek', params: { week: 'W02' } }, name: '2027-W02', path: null, state: 'missing', goals: [] })

  const two = await look({ files: { [at('monthly')]: null, [at('weekly')]: null } })
  assert.deepEqual(brief(two).map((x) => x.make), ['2027-01'], '上の期間から1つずつ')

  const wrong = await look({ files: { [at('monthly')]: base[at('monthly')].replace('## ターゲット', '## 今月の目標') } })
  assert.deepEqual(brief(wrong), [{ kind: 'problem', text: '見出し「ターゲット」が見つかりません', name: '2027-01', path: at('monthly') }])
  assert.deepEqual(wrong.groups[0].steps.map((step) => step.state), ['ok', 'ok', 'unreadable', 'ok'])

  const onlyWork = await look({ files: { [at('weekly')]: base[at('weekly')].replace('- [ ] 例：問題集を30問解く', '- [ ] ') } })
  assert.deepEqual(onlyWork.groups[1].steps.map((step) => step.state), ['ok', 'ok', 'ok', 'empty'])

  const lost = await look({ files: { '03_タスク/動画の構成を書く.md': taskNote('予定日: 2027-01-15') } })
  assert.deepEqual(brief(lost).map((x) => [x.kind, x.path]), [['lost', '03_タスク/動画の構成を書く.md']])

  // もう終わった期間のノートの書きまちがいは言わない。
  const december = await look({ files: { [at('monthly', '2026-12-01')]: base[at('monthly')].replace('## ターゲット', '## 今月の目標') } })
  assert.deepEqual(december.notices, [])

  // 過ぎた日のノートでは、もう終わった期間のノートを作るように言わない。
  const past = await look({}, { date: '2027-01-05', today: TODAY })
  assert.deepEqual(past.notices, [])
  assert.deepEqual((await look({}, { date: '2027-01-20', today: TODAY })).notices.map((x) => x.make), ['2027-W03'])
})

test('足りないノートの名前は、Polaris Planner が作る名前と同じ（年末年始の週、12月の来年の計画）', async () => {
  const at = polarisNotePath
  const year = polarisVaultFiles()[at('yearly')]
  const cases = [
    ['2027-01-02', {}, '2027-W01'], // 週は 2026-W53 だが、2026 のノートがない
    ['2027-01-02', { [at('yearly', '2026-06-01')]: year }, '2026-W53'],
    ['2026-12-10', {}, '2027-W01'],
    ['2026-12-10', { [at('monthly')]: null }, '2027-01'],
  ]
  for (const [date, files, want] of cases) {
    const root = vault({ files })
    const view = await reader(root).view({ date })
    assert.equal(view.notices.find((x) => x.kind === 'noPeriod')?.make, want, `${date} ${want}`)
    const plugin = openPolaris(root, date)
    await plugin.growNow('')
    assert.ok(plugin.writes.some((x) => x.startsWith('作成 ') && x.endsWith(`/${want}.md`)), `${want}：${plugin.writes}`)
  }
})

test('場所の決め方：日のノートの相手（Periodic Notes と標準のデイリーノートの有効・無効、ファイルのあるなし）と期間のノートが、本物と同じ', async () => {
  const names = [TODAY, '2027-01-01', '2027-W02', '2026-W53', '2027-01', '2027-Q2', '2027']
  let ok = 0
  let stopped = 0
  for (const [, layout] of LAYOUTS) {
    const ids = ['tasknotes', 'polaris-planner']
    for (const community of [ids, [...ids, 'periodic-notes'], null]) {
      for (const periodic of [{}, { daily: { enabled: false } }, { daily: { enabled: true, folder: '別の日誌', format: 'YYYY-MM-DD', template: '' } }, { weekly: { folder: '外', format: 'GGGG-[W]WW' } }, null]) {
        for (const cores of [{ 'daily-notes': true }, { 'daily-notes': false }, null]) {
          for (const standard of [{}, { folder: '標準' }, null]) {
            const root = vault({ layout, settings: { 'community-plugins.json': community === null ? null : JSON.stringify(community), 'plugins/periodic-notes/data.json': periodic, 'core-plugins.json': cores, 'daily-notes.json': standard } })
            const { places, newer } = reader(root).config(TODAY)
            const plugin = openPolaris(root, TODAY)
            await settleIn(plugin)
            for (const name of names) {
              const note = JSON.stringify([name, community, periodic, cores, standard])
              let want = null
              let error = null
              // 日のノートは、Polaris Planner の設定が初めの値のままなら、相手の場所に作る（ホームの「今日のノート」と同じ）。
              const at = !FORMS && newer && core.realDate(name) ? plugin.theirDaily(name) : ''
              // moved は、自動では作らない場所の印。NoteDock は自動では作らないので持たない。
              try { const { moved: _, ...at } = plugin.place(name); want = at } catch (e) { error = e.message }
              const got = places.place(name)
              if (at) {
                assert.equal(got.path, at, note) // 0.1.2 は、相手の場所には自分では作らない
                ok++
              } else if (want) {
                assert.deepEqual(got, want, note)
                ok++
              } else {
                assert.ok(got.problem && error.includes(got.problem.params.theirs ?? got.problem.params.path), `${note} ${error} ${JSON.stringify(got)}`)
                stopped++
              }
            }
          }
        }
      }
    }
  }
  assert.ok(ok > 500 && stopped > 50, `${ok} ${stopped}`)
})

test('日のノートの場所が食い違うときと、計算できない書式のときは、目標と仕事は出し、作らない理由を返す', async () => {
  const periodic = { 'plugins/periodic-notes/data.json': { daily: { enabled: true, folder: '日誌', format: 'YYYY-MM-DD' } } }
  // 場所を Polaris Planner の設定で自分で決めた人。
  const split = await look({ layout: { dailyFolder: '自分の日誌' }, settings: periodic })
  assert.deepEqual(split.daily.problem, { key: 'polaris.place.periodic', params: { theirs: '日誌/2027-01-15.md', ours: polarisNotePath('daily', TODAY, { dailyFolder: '自分の日誌' }) } })
  assert.equal(split.tasks.length, 4)
  // 設定が初めの値のままの人は、相手の場所に作る（0.1.1 までは、相手の場所を読まないので作らない）。
  const { daily } = await look({ settings: periodic, files: { [polarisNotePath('daily')]: null } })
  assert.deepEqual([daily.place, daily.problem?.key], NEWER ? ['日誌/2027-01-15.md', undefined] : [polarisNotePath('daily'), 'polaris.place.periodic'])

  const format = 'YYYY/MMMM/YYYY-MM-DD'
  const root = vault({ settings: { [PLANNER]: { dailyFormat: format } } })
  const odd = await reader(root).view({ date: TODAY })
  assert.deepEqual(odd.daily.problem, { key: 'polaris.place.format', params: { format } })
  assert.deepEqual([odd.daily.path, odd.tasks.length], [polarisNotePath('daily'), 4], '名前で1枚だけ見つかれば、それを読む')
  fs.mkdirSync(path.join(root, '01_計画/写し'))
  fs.copyFileSync(path.join(root, polarisNotePath('daily')), path.join(root, `01_計画/写し/${TODAY}.md`))
  const { settings: _, ...unknown } = (await reader(root).view({ date: TODAY })).daily
  assert.deepEqual(unknown, { path: null, place: null, heading: '今日の予定', block: false, problem: { key: 'polaris.place.format', params: { format } }, frame: false, own: false })

  // Obsidian の書式ではない終わり方なら、Polaris Planner と同じく初めの書式を使う。
  assert.equal((await look({ settings: { [PLANNER]: { dailyFormat: 'YYYY年M月D日' } } })).daily.path, polarisNotePath('daily'))
  // 今日のノートがない日、「今日」のブロックがない日。
  assert.deepEqual((({ path: rel, block }) => [rel, block])((await look({ files: { [polarisNotePath('daily')]: null } })).daily), [null, false])
  assert.equal((await look({ files: { [polarisNotePath('daily')]: '# 日記\n\n```polaris-planner\nホーム\n```\n' } })).daily.block, false)
  assert.equal((await look({ files: { [polarisNotePath('daily')]: '\ufeff```polaris-planner\r\n今日\r\n```\r\n' } })).daily.block, true)
})

test('見るだけ：2つの sha256 のどちらかが違う、main.js がない、TaskNotes の項目の名前か状態の値が違う', async () => {
  const main = fs.readFileSync(POLARIS_MAIN_JS, 'utf8')
  const version = { key: 'polaris.readonly.version', params: { version: '0.1.1' } }
  const withMain = async (text) => (await look({ settings: { 'plugins/polaris-planner/main.js': text } })).readOnly
  assert.equal(await withMain(`${main}\n// 後ろに足しただけ\n`), null, '見張る2か所が同じなら、版が変わっていても動かす')
  assert.equal(await withMain(main.replace(/\n/g, '\r\n')), null)
  assert.deepEqual(await withMain(main.replace('const RANK = { 急ぎ: 0', 'const RANK = { 急ぎ: 1')), version, '計算')
  assert.deepEqual(await withMain(main.replace('out.push({ id: key, name:', 'out.push({ id: key,  name:')), version, '書き写した関数')
  assert.deepEqual(await withMain('module.exports = class {}'), version)
  assert.deepEqual(await withMain(null), version)
  const newer = await look({ settings: { 'plugins/polaris-planner/main.js': 'x', 'plugins/polaris-planner/manifest.json': { version: '0.2.0' } }, files: { [polarisNotePath('weekly')]: null } })
  assert.match(say(newer.readOnly), /^Polaris Planner 0\.2\.0 に、この NoteDock はまだ対応していません/)
  assert.deepEqual([newer.tasks.length, newer.groups.length, newer.notices.map((x) => [x.kind, x.make])], [4, 2, [['noPeriod', undefined]]], '目標と仕事は出し、「作る」は出さない')

  const own = JSON.parse(polarisVaultFiles()['.obsidian/plugins/tasknotes/data.json'])
  const withTaskNotes = async (value, more = {}) => (await look({ settings: { 'plugins/tasknotes/data.json': value, ...more } })).readOnly
  for (const [key, name] of [['status', '状態'], ['scheduled', '予定日'], ['projects', '案件'], ['completedDate', '完了日']]) {
    assert.deepEqual(await withTaskNotes({ fieldMapping: { ...own.fieldMapping, [key]: key } }), { key: 'polaris.readonly.tasknotes', params: { names: name } })
  }
  for (const value of ['これから', '完了']) assert.deepEqual((await withTaskNotes({ customStatuses: own.customStatuses.filter((x) => x.value !== value) })).params, { names: value })
  assert.equal((await withTaskNotes(null)).key, 'polaris.readonly.tasknotes', '有効なのに設定がなければ、TaskNotes の初めの名前（英語）')
  assert.equal(await withTaskNotes(null, { 'community-plugins.json': '["polaris-planner"]' }), null, 'TaskNotes を使わない人は、見分けるものがない')

  const root = vault()
  const many = await reader(root, { notes: () => scanVault(root, { maxEntries: 24 }) }).view({ date: TODAY })
  assert.equal(many.readOnly.key, 'polaris.readonly.truncated')
})

test('止める：外した、設定のファイルが壊れている、10MB を超える、Vault の外を指すリンク。オフと同じ画面にするための答えだけを返す', async () => {
  const stopped = (view) => {
    assert.deepEqual(Object.keys(view), ['on', 'active', 'notices'])
    assert.deepEqual([view.on, view.active, view.notices.length], [true, false, 1])
    return view.notices[0]
  }
  assert.equal(stopped(await look({ polaris: false })).kind, 'gone')
  assert.equal(stopped(await look({ obsidian: false })).kind, 'gone')
  const files = ['plugins/polaris-planner/manifest.json', PLANNER, 'plugins/periodic-notes/data.json', 'plugins/tasknotes/data.json', 'daily-notes.json', 'core-plugins.json', 'community-plugins.json']
  for (const rel of files) for (const text of ['{こわれた', '"文字"', ' '.repeat(POLARIS_FILE_MAX) + (rel.startsWith('community') ? '[]' : '{}')]) {
    const notice = stopped(await look({ settings: { [rel]: text } }))
    assert.deepEqual([notice.kind, notice.params], ['unreadable', { file: `.obsidian/${rel}` }], text.slice(0, 5))
  }
  assert.equal(stopped(await look({ settings: { [PLANNER]: { taskFolder: 5 } } })).kind, 'unreadable')
  // 壊れていないものは、書いていない項目を初めの設定（DEFAULTS）で補い、先頭の BOM は外す。
  for (const text of ['\ufeff{}', 'null', null]) assert.equal((await look({ settings: { [PLANNER]: text } })).tasks.length, 4, String(text))

  if (process.platform === 'win32') return
  const outside = makeTempDir('polaris-outside-')
  const link = (root, rel) => {
    const at = path.join(root, rel)
    const to = path.join(outside, rel.replaceAll('/', '_'))
    fs.renameSync(at, to)
    fs.symlinkSync(to, at)
  }
  for (const rel of ['.obsidian', '.obsidian/plugins', '.obsidian/plugins/polaris-planner', `.obsidian/${PLANNER}`, '.obsidian/daily-notes.json']) {
    const root = vault()
    link(root, rel)
    assert.equal(stopped(await reader(root).view({ date: TODAY })).kind, 'unreadable', rel)
    fs.rmSync(path.join(outside, rel.replaceAll('/', '_')), { recursive: true })
  }
  const root = vault()
  link(root, '.obsidian/plugins/polaris-planner/main.js')
  assert.equal((await reader(root).view({ date: TODAY })).readOnly.key, 'polaris.readonly.version')
  link(root, '.obsidian/plugins/polaris-planner/manifest.json')
  assert.equal(reader(root).installed(), false)
  // Vault の中を指すリンクは読む。
  const inner = vault()
  fs.renameSync(path.join(inner, '.obsidian/daily-notes.json'), path.join(inner, 'daily.json'))
  fs.symlinkSync(path.join(inner, 'daily.json'), path.join(inner, '.obsidian/daily-notes.json'))
  assert.equal((await reader(inner).view({ date: TODAY })).active, true)
})

test('変わったノートだけ読み直し、一度に読む量を区切って順番を譲る', async () => {
  const root = vault()
  let pauses = 0
  const polaris = reader(root, { batch: 3, pause: async () => { pauses++ } })
  await polaris.view({ date: TODAY })
  const first = polaris.reads()
  assert.ok(first >= 10 && pauses >= 3, `${first} ${pauses}`)
  await polaris.view({ date: TODAY })
  assert.equal(polaris.reads(), first)
  const file = path.join(root, '03_タスク/記事の下書きを書く.md')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('2027-01-18', '2027-01-19'))
  assert.equal((await polaris.view({ date: TODAY })).upcoming[0].date, '2027-01-19')
  assert.equal(polaris.reads(), first + 1)
  // 設定を変えたら、すぐ新しいフォルダーを読む。
  fs.renameSync(path.join(root, '03_タスク'), path.join(root, 'しごと'))
  const data = path.join(root, '.obsidian', PLANNER)
  fs.writeFileSync(data, JSON.stringify({ ...JSON.parse(fs.readFileSync(data, 'utf8')), taskFolder: 'しごと' }))
  assert.equal((await polaris.view({ date: TODAY })).upcoming[0].path, 'しごと/記事の下書きを書く.md')
})

async function serve(root, settings) {
  const stateDir = makeTempDir('polaris-state-')
  const vaultDir = path.join(stateDir, 'vault')
  const app = createApp({ root, port: 0, backupDir: stateDir, stateDir, vaultDir, noToken: true })
  const put = (value) => fs.writeFileSync(path.join(vaultDir, 'settings.json'), JSON.stringify(value))
  if (settings) put(settings)
  const server = closeOnExit(await app.listen(0))
  const get = async (query) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/polaris${query}`, { headers: { 'x-note-editor': '1' } })
    return { status: res.status, body: await res.json() }
  }
  return { get, put }
}

// fs の関数を包み、Vault の中に触った呼び出しを集める。
async function touched(root, run) {
  const calls = []
  const originals = Object.entries(fs).filter(([name, value]) => typeof value === 'function' && /^[a-z]/.test(name))
  for (const [name, original] of originals) {
    fs[name] = Object.assign(function (...args) {
      if (typeof args[0] === 'string' && args[0].startsWith(root)) calls.push([name, path.relative(root, args[0]).split(path.sep).join('/')])
      return Reflect.apply(original, this, args)
    }, original)
  }
  try {
    await run()
  } finally {
    for (const [name, original] of originals) fs[name] = original
  }
  return calls
}

test('オフの GET /api/polaris は Vault を何も読まない。?installed=1 は manifest の1回だけ', async () => {
  for (const settings of [null, {}, { polaris: { link: false } }, { polaris: { link: 'yes' } }, { polaris: 1 }]) {
    const root = vault()
    const { get } = await serve(root, settings)
    const calls = await touched(root, async () => {
      for (const query of [`?date=${TODAY}`, '?date=x', '', `?switch=on&today=${TODAY}`, `?switch=off&today=${TODAY}`]) assert.deepEqual(await get(query), { status: 200, body: { on: false } }, query)
    })
    assert.deepEqual(calls, [], JSON.stringify(settings))
    const asked = await touched(root, async () => assert.deepEqual((await get('?installed=1')).body, { installed: true }))
    assert.deepEqual(asked.filter(([, rel]) => rel !== ''), [['realpathSync', '.obsidian/plugins/polaris-planner/manifest.json']])
  }
  const none = await serve(vault({ polaris: false }))
  assert.deepEqual((await none.get('?installed=1')).body, { installed: false })
  // 数える仕掛けが動いていることと、オンなら読むこと。
  const root = vault()
  const on = await serve(root, { polaris: { link: true } })
  const calls = await touched(root, async () => assert.equal((await on.get(`?date=${TODAY}`)).body.tasks.length, 4))
  assert.ok(calls.some(([, rel]) => rel === '.obsidian/daily-notes.json'))
})

test('オンの GET /api/polaris：日付が使えなければ 400。書き込みはしない', async () => {
  const root = vault()
  const before = readTree(root)
  const { get } = await serve(root, { polaris: { link: true } })
  for (const query of ['', '?date=2027-02-30', '?date=../x', `?date=${TODAY}&today=x`, '?switch=on', `?switch=x&today=${TODAY}`]) assert.equal((await get(query)).status, 400, query)
  const { body } = await get(`?date=2027-01-14&today=${TODAY}`)
  assert.deepEqual([body.date, body.today, body.tasks.length, body.groups.length], ['2027-01-14', TODAY, 0, 2])
  assert.deepEqual(readTree(root), before)
})

test('?switch：今日のノートが、切り替える前の場所にだけあるときだけ、その場所と新しい場所を返す', async () => {
  const theirs = polarisNotePath('daily')
  const ours = `90_日誌/2027/Daily/01/${TODAY}.md`
  const ask = async (files, settings, to) => {
    const { get } = await serve(vault({ files }), { polaris: { link: true }, ...settings })
    return (await get(`?switch=${to}&today=${TODAY}`)).body.left
  }
  const periodic = { periodic: { root: '90_日誌', dailyLayout: 'nested' } }
  const only = { theirs: {}, ours: { [theirs]: null, [ours]: 'x' }, both: { [ours]: 'x' }, none: { [theirs]: null } }
  assert.deepEqual(await ask(only.ours, periodic, 'on'), { path: ours, to: theirs })
  assert.deepEqual(await ask(only.theirs, periodic, 'off'), { path: theirs, to: ours })
  for (const [files, to] of [[only.theirs, 'on'], [only.ours, 'off'], [only.both, 'on'], [only.both, 'off'], [only.none, 'on'], [only.none, 'off']]) assert.equal(await ask(files, periodic, to), null, to)
  // NoteDock の置き場を決めていない人と、同じ場所を使っている人。
  for (const to of ['on', 'off']) assert.equal(await ask(only.theirs, {}, to), null)
  const same = { layout: { dailyFolder: '90_日誌', daily: 'YYYY/[Daily]/MM/YYYY-MM-DD' } }
  const { get } = await serve(vault(same), { polaris: { link: true }, ...periodic })
  for (const to of ['on', 'off']) assert.equal((await get(`?switch=${to}&today=${TODAY}`)).body.left, null)
})

test('settings.json の polaris.link：true のときだけ答えに polarisLink が付き、true と false 以外はエラーが1件', () => {
  const root = vault()
  const check = (polaris) => { const { polarisLink, errors } = checkVaultSettings({ polaris }, root); return [polarisLink, errors] }
  assert.deepEqual(check({ link: true }), [true, []])
  assert.equal(Object.hasOwn(checkVaultSettings({ polaris: { link: false } }, root), 'polarisLink'), false)
  for (const value of [{ link: false }, {}]) assert.deepEqual(check(value), [undefined, []])
  for (const value of [1, 'true', null]) assert.deepEqual(check({ link: value }), [undefined, [`polaris.linkはtrueかfalseにしてください：${value}`]])
  for (const value of [1, [], null, 'x']) assert.deepEqual(check(value), [undefined, ['polarisがオブジェクトではありません']])
})
