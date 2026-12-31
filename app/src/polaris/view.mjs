// 読んだもの（read.mjs の readPlanner の答え）から、画面に出す形（GET /api/polaris?date= の答え）を作る。DOM に触らない。
// 文は i18n/polaris.mjs のキーと差し込む値（{ key, params }）で返し、画面が訳す。目標と仕事の文は、ノートと Polaris Planner の文のまま。
// 並び順、選ぶ仕事、質問の文は、Polaris Planner のホームと「今日」のブロックと同じ（test/polaris-server.test.mjs が本物と比べる）。
import words from '../i18n/polaris.mjs'
import { clock, core, day, isDone, label, num, title, usual } from './core.generated.mjs'

// 上から下への順。[Polaris Planner の呼び方, 答えの名前]
const STEPS = [['年', 'year'], ['四半期', 'quarter'], ['月', 'month'], ['週', 'week']]

// 期間の呼び方。Polaris Planner の when と同じ分け方。
export function periodLabel(name, date) {
  const now = core.periods(date)
  const [year, part = ''] = name.split('-')
  if (name === now.年) return { key: 'polaris.period.thisYear' }
  if (name === now.四半期) return { key: 'polaris.period.thisQuarter' }
  if (name === now.月) return { key: 'polaris.period.thisMonth' }
  if (name === now.週) return { key: 'polaris.period.thisWeek', params: { week: part } }
  if (!part) return { key: 'polaris.period.year', params: { year } }
  if (part[0] === 'Q') return { key: 'polaris.period.quarter', params: { year, from: part[1] * 3 - 2, to: part[1] * 3 } }
  if (part[0] === 'W') return { key: 'polaris.period.week', params: { year, week: part } }
  return { key: 'polaris.period.month', params: { year, month: Number(part) } }
}

// Polaris Planner の problems の文（日本語）を、表のキーに直す。知らない文は、そのまま出す。
const keyReader = (head) => {
  const table = Object.entries(words.ja).filter(([key]) => key.startsWith(head) && key !== 'polaris.problem.other').map(([key, text]) => {
    const names = [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])
    const source = text.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '(.+)')
    return { key, names, match: new RegExp(`^${source}$`) }
  })
  return (text) => {
    for (const { key, names, match } of table) {
      const found = text.match(match)
      if (found) return { key, params: Object.fromEntries(names.map((name, i) => [name, found[i + 1]])) }
    }
    return { key: 'polaris.problem.other', params: { text } }
  }
}
export const problemText = keyReader('polaris.problem.')
// 仕事の名前に直すところがあるときの文（Polaris Planner の nameError）も、同じように直す。
export const nameProblem = keyReader('polaris.name.')

const isYearly = (sheets, year) => sheets.some((sheet) => sheet.期間 === year && (sheet.own || core.isPlan(sheet.data)))

// 足りないノートの名前。Polaris Planner が作る名前（toMake）と同じ：年末年始の週は、その年のノートがあるほう。12月に来年の計画を出しているときは来年の分。
function missingName(key, plan, sheets, date) {
  const now = core.periods(date)
  if (!plan.年) return now[key]
  if (plan.年.期間 !== now.年) return core.periods(`${plan.年.期間}-01-04`)[key]
  if (key === '週' && now.週.slice(0, 4) < now.年 && !isYearly(sheets, now.週.slice(0, 4))) return `${now.年}-W01`
  return now[key]
}

// 使わない期間（formOf が off）のことは言わない。自分の形（own）の1年のノートには、計画のノートの形にするように言わない。
function goalNotices({ plan, sheets }, groups, { date, today, disk, canWrite, formOf }) {
  const make = (name) => (canWrite && !core.past(name, today) ? { make: name } : {})
  const open = (sheet) => ({ name: sheet.name, path: disk(sheet.path) })
  const out = []
  if (!plan?.年 && formOf('年') !== 'off') {
    const name = date.slice(0, 4)
    const old = sheets.find((sheet) => sheet.期間 === name)
    if (!old) out.push({ kind: 'noYear', key: 'polaris.notice.noYear', params: { name }, ...make(name) })
    else if (!old.error && !old.own) out.push({ kind: 'notPlan', key: 'polaris.notice.notPlan', params: { name }, ...open(old) })
  }
  if (!plan) return out
  if (plan.年 && !groups.length && !plan.年.data.missing.includes('ターゲット') && !plan.年.data.flat) out.push({ kind: 'noGoals', key: 'polaris.notice.noGoals', params: { name: plan.年.name }, ...open(plan.年) })
  // 足りない期間は、いちばん上の1つだけ。過ぎた日のノートでは言わない。
  const lack = out.some(({ kind }) => kind === 'noYear') ? null : STEPS.find(([key]) => key !== '年' && !plan[key] && formOf(key) !== 'off')
  if (lack) {
    const name = missingName(lack[0], plan, sheets, date)
    const key = { quarter: 'polaris.notice.noQuarter', month: 'polaris.notice.noMonth', week: 'polaris.notice.noWeek' }[lack[1]]
    if (!core.past(name, today)) out.push({ kind: 'noPeriod', key, params: { name }, ...make(name) })
  }
  return out
}

// 見出し（仕事、勉強など）ごとの、今年から今週までの目標。state：ok、empty（この見出しの目標がない）、missing（ノートがない）、unreadable（見出しが違う・読めない）。
function goalGroups({ plan, sheets }, date, disk, formOf) {
  if (!plan) return []
  const names = []
  for (const [key] of STEPS) for (const { name } of plan[key]?.data.groups ?? []) if (!names.some((x) => label(x) === label(name))) names.push(name)
  return names.map((name) => ({
    name,
    steps: STEPS.filter(([key]) => formOf(key) !== 'off').map(([key, period]) => {
      const sheet = plan[key]
      if (!sheet) {
        const lack = missingName(key, plan, sheets, date)
        const there = sheets.find((sheet) => sheet.期間 === lack) // ノートはあるが、目標の見出しがない1年のノート
        return { period, label: periodLabel(lack, date), name: lack, path: there ? disk(there.path) : null, state: there ? 'unreadable' : 'missing', goals: [] }
      }
      const goals = sheet.data.groups.filter((group) => label(group.name) === label(name)).flatMap((group) => group.items.map(({ text, done }) => ({ text, done })))
      const broken = sheet.error || sheet.data.flat || sheet.data.missing.includes('ターゲット')
      return { period, label: periodLabel(sheet.期間, date), name: sheet.name, path: disk(sheet.path), state: goals.length ? 'ok' : broken ? 'unreadable' : 'empty', goals }
    }),
  }))
}

// 今日のノートの「質問型アクション」に、その仕事の文があればそれを出す。なければ時刻と場所から作る。
function questionsOf({ tasks, projects, questions }, settings, today) {
  const written = (task) => {
    const mine = (x) => day(x.今日) === today || x.id === task?.id
    const chosen = tasks.filter(mine).sort((a, b) => clock(a, projects) - clock(b, projects))
    return core.matchQuestions(chosen.map((x) => ({ id: x.id, name: title(x), time: core.clockText(usual(x, projects, '時刻')) })), questions, tasks.filter((x) => !mine(x)).map(title)).map
  }
  let common = null // 今日に選んである仕事では、どれも同じ組になる
  return (task) => {
    const map = day(task.今日) === today ? (common ??= written(null)) : questions.length ? written(task) : null
    return map?.get(task.id) || core.question(task, projects, settings.myName)
  }
}

function taskViews(data, groups, { settings, today, disk }) {
  const { tasks, projects } = data
  const ask = questionsOf(data, settings, today)
  const byClock = (a, b) => clock(a, projects) - clock(b, projects)
  const groupOf = (task) => {
    const category = label(projects[task.project]?.カテゴリー)
    return (category && groups.find((group) => label(group.name) === category)?.name) ?? null
  }
  const viewOf = (task) => {
    const at = clock(task, projects)
    return {
      id: task.plain ? task.id : disk(task.id),
      path: task.plain ? null : disk(task.id),
      title: title(task),
      time: at === 9999 ? '' : `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`,
      done: isDone(task),
      check: !task.recurrence, // 繰り返しの完了は TaskNotes に任せる。チェックの代わりに「開く」を出す
      recurring: Boolean(task.recurrence),
      plain: Boolean(task.plain),
      project: task.project ? disk(task.project) : null,
      group: groupOf(task) || null,
    }
  }
  const open = core.pickToday(tasks, projects, today, settings.count)
  const done = tasks.filter((task) => isDone(task) && day(task.完了日) === today)
  const shown = new Set(open.map((task) => task.id))
  const upcoming = tasks
    .filter((task) => !isDone(task) && !task.plain && !shown.has(task.id))
    .sort((a, b) => (day(a.予定日) || '9999').localeCompare(day(b.予定日) || '9999') || byClock(a, b) || a.name.localeCompare(b.name, 'ja'))
  return {
    tasks: [...open, ...done].sort(byClock).map((task) => ({
      ...viewOf(task),
      // style が question なら質問の文、plain なら仕事の名前（span と並べて出す）。
      text: settings.style === 'question' ? ask(task) : title(task),
      span: core.span(task, projects),
    })),
    upcoming: upcoming.map((task) => {
      const date = core.realDate(day(task.予定日)) ? day(task.予定日) : ''
      return { ...viewOf(task), date, overdue: date !== '' && date < today }
    }),
  }
}

// 仕事を足す画面で選ぶプロジェクトと、選んだときにつながる目標（今年から今週へ）。
function projectViews({ projects, plan }, date, disk) {
  return Object.values(projects)
    .filter((project) => project.状態 !== '完了' && project.状態 !== '休み')
    .sort((a, b) => (num(a.並び) ?? 99) - (num(b.並び) ?? 99) || a.name.localeCompare(b.name, 'ja'))
    .map((project) => ({
      id: disk(project.id),
      name: project.name,
      category: label(project.カテゴリー),
      goals: core.chain(plan, project.カテゴリー).reverse().map(({ sheet, text }) => ({ label: periodLabel(sheet.期間, date), name: sheet.name, path: disk(sheet.path), text })),
    }))
}

// - data：readPlanner の答え。date はつながりを出す日、today は今日
// - disk：NFC のパスを、ディスクの上の名前にする関数
// - canWrite：見るだけのときは false（「作る」を出さない）
// - formOf：期間ごとの形、linkName：期間のノートへのリンクに書く名前（place.mjs の placesOf）
// 仕事は、date が今日のときだけ出す（前の日やあとの日のノートでは、その日の目標だけ。Obsidian と同じ）。
export function plannerView(data, { settings, date, today, disk = (path) => path, canWrite = true, formOf, linkName }) {
  const groups = goalGroups(data, date, disk, formOf)
  const weekly = data.sheets.find((sheet) => sheet.期間 === core.periods(date).週)
  const dayGoal = core.dayLine(weekly, date, linkName(date).split('/').pop())
  const isToday = date === today
  const notices = goalNotices(data, groups, { date, today, disk, canWrite, formOf })
  for (const { sheet, text } of core.problems(data.sheets, date, { year: formOf('年') !== 'off' })) {
    if (core.past(sheet.期間, today)) continue // もう終わった期間のノートの書き方まで、直してもらわない
    const said = problemText(text)
    if (said.key === 'polaris.problem.year' && notices.some((notice) => notice.kind === 'noYear')) continue
    notices.push({ kind: 'problem', ...said, name: sheet.name, path: disk(sheet.path) })
  }
  if (isToday) for (const path of data.lost) {
    const name = path.split('/').pop().replace(/\.md$/, '')
    notices.push({ kind: 'lost', key: 'polaris.notice.lost', params: { name }, name, path: disk(path) })
  }
  return {
    dayGoal: dayGoal ? { text: dayGoal, name: weekly.name, path: disk(weekly.path) } : null,
    groups,
    ...(isToday ? taskViews(data, groups, { settings, today, disk }) : { tasks: [], upcoming: [] }),
    projects: isToday ? projectViews(data, date, disk) : [],
    notices,
  }
}
