// 今日のノートの「今日」のブロックを、目標から今日の仕事までの部品にして見せる（「Polaris Planner と連動」がオンのときだけ）。
// ブロックのない日のノートには、同じ部品を目標の枠として、プロパティの後に重ねる（frame）。
// 並べるものは todayModel が決め（DOM に触らない）、PolarisWidget は描くだけ。文書は変えない。
// 中身は GET /api/polaris?date= の答え（src/polaris/view.mjs）。目標と仕事の文は、ノートと Polaris Planner の文のまま。
import { WidgetType } from '@codemirror/view'

import { t } from '../i18n/index.mjs'
import { encodePathPart, normalizeKey } from '../links.mjs'
import { core } from './core.generated.mjs'

// コードのかたまりが「今日」のブロックか。Polaris Planner と同じく、中身の前後の空白は見ない。
export const isTodayBlock = (lang, body) => lang === 'polaris-planner' && body.trim() === '今日'

// ノートの文に「今日」のブロックがあるか。あれば目標の枠を出さない。Polaris Planner の frameWord と同じ見方で、引用の中のものと、書いている途中のものも数える。
export const hasTodayBlock = (text) => text.includes('polaris-planner') && core.hasBlock(text.replace(/^\s*(?:> ?)+/gm, ''), '今日')

// 部品と右の列の行に出す仕事。check は 'on'（押せる）、'off'（見るだけ）、null（繰り返し。チェックの代わりに「開く」を出す）。
export function taskRow(task, { canCheck = false } = {}) {
  return { id: task.id, path: task.path, title: task.title, done: task.done, check: task.check ? (canCheck ? 'on' : 'off') : null }
}

// 部品に出すもの。view は GET /api/polaris?date= の答え、can は今つながっている操作 { add, make, check }（つながっていないものは出さない・押せない）。
// view がまだ届いていなければ null を渡す。
export function todayModel(view, can = {}) {
  if (!view) return { loading: true }
  const isToday = view.date === view.today
  const canWrite = !view.readOnly
  const canCheck = Boolean(can.check) && canWrite
  // 文は、終えた仕事は名前だけ。まだの仕事は、質問の文か、時刻と名前（view.mjs の text と span）。
  const row = (task) => ({ ...taskRow(task, { canCheck }), text: task.done ? task.title : task.text, time: view.style === 'plain' ? task.span : '' })
  const groups = view.groups.map(({ name, steps }) => ({
    name,
    steps: steps.map((step) => ({
      label: t(step.label.key, step.label.params),
      path: step.path,
      goals: step.goals,
      note: step.state === 'ok' ? '' : t(`polaris.block.${step.state}`),
    })),
    // 前の日やあとの日のノートでは、「今日」の段を出さない。
    tasks: isToday ? view.tasks.filter((task) => task.group === name).map(row) : null,
  }))
  const loose = isToday ? view.tasks.filter((task) => task.group === null).map(row) : []
  // もう終わった年のノートは、これから作るものではないので、「まだありません」と言わない。
  const said = view.notices.filter((notice) => !(notice.kind === 'noYear' && notice.params.name < view.today.slice(0, 4)))
  const notices = said.map((notice) => {
    const text = t(notice.key, notice.params)
    if (notice.kind === 'problem') return { warn: true, link: { path: notice.path, text: notice.name }, text: `${t('polaris.block.colon')}${text}` }
    if (notice.make) return { warn: false, text, make: can.make && canWrite ? { name: notice.make, text: notice.kind === 'noYear' ? t('polaris.createName', { name: notice.make }) : t('polaris.create') } : null }
    return { warn: ['lost', 'rowOnly'].includes(notice.kind), text, open: notice.path ? { path: notice.path, text: t('polaris.openName', { name: notice.name }) } : null }
  })
  if (view.readOnly) notices.unshift({ warn: true, text: t(view.readOnly.key, view.readOnly.params) })
  return {
    dayGoal: view.dayGoal && { text: view.dayGoal.text, path: view.dayGoal.path },
    add: isToday && Boolean(can.add) && canWrite,
    notices,
    groups,
    // 目標が1つも出ていないときは、つながりではなく、今日の仕事の一覧として出す。
    rest: loose.length || (isToday && !groups.length) ? { title: t(groups.length ? 'polaris.block.loose' : 'polaris.tasks.today'), only: !groups.length, tasks: loose } : null,
    empty: !isToday && !groups.length && !notices.length && !view.dayGoal ? t('polaris.block.noGoals') : '',
  }
}

// 仕事を足す画面で選ぶもの。先頭は「決めない」。projects は GET /api/polaris?date= の答えの projects。
// goals は、選んだときに見せるつながる目標（今年から今週へ）。なければ note を出す。同じ名前が2つあれば、フォルダーまで書く。
export function projectChoices(projects) {
  const twin = ({ name }) => projects.filter((project) => project.name === name).length > 1
  return [
    { id: '', text: t('polaris.form.noProject'), goals: '', note: t('polaris.form.loose') },
    ...projects.map((project) => {
      const name = twin(project) ? project.id.replace(/\.md$/, '') : project.name
      return {
        id: project.id,
        text: project.category ? t('polaris.form.option', { name, category: project.category }) : name,
        goals: project.goals.map((goal) => goal.text).join(' → '),
        note: t('polaris.form.noGoals'),
      }
    }),
  ]
}

// 「仕事を足す」のあとの知らせ。今日の分は、押したすぐ下に出るので知らせない（null）。ほかの日の分も、過ぎた日や近い日なら今日の仕事に入ることが
// あるので、読み直した答え view で、どちらに出たかを見る。added は { title, date }、path はできたタスクのノート。
export function addedNotice(view, path, { title, date }, today) {
  if (date === today) return null
  const params = { name: title, date: `${Number(date.slice(5, 7))}/${Number(date.slice(8))}` }
  const shown = view?.tasks.some((task) => task.path !== null && normalizeKey(task.path) === normalizeKey(path))
  return { key: shown ? 'polaris.add.shown' : 'polaris.add.later', params }
}

export const el = (tag, className, text) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export const pressable = (className, text, key, run) => {
  const node = el('button', className, text)
  node.type = 'button'
  node.dataset.key = key
  node.addEventListener('click', run)
  return node
}

// 仕事のチェックボックス。押したときの見た目は、読み直した答えで決める（受け付けられなかったときに、逆の見た目で残らないように戻す）。
export function taskCheckbox(task, key, onCheck) {
  const box = el('input', 'task-check')
  box.type = 'checkbox'
  box.checked = task.done
  box.disabled = task.check !== 'on'
  box.dataset.key = key
  box.setAttribute('aria-label', t(task.done ? 'task-side.uncheck' : 'task-side.check', { title: task.title }))
  box.addEventListener('change', () => {
    const next = box.checked === true
    box.checked = task.done
    onCheck(task.id, next)
  })
  return box
}

export const hrefOf = (path) => `/${path.split('/').map(encodePathPart).join('/')}`

// act は { open(path, event), add(), make(name), check(id, done) }（main.mjs の polarisActions）。
export function drawToday(node, model, act) {
  node.replaceChildren()
  if (model.loading) {
    node.append(el('p', 'polaris-note', t('polaris.loading')))
    return
  }
  let keys = 0
  // ノートへのリンク。マウスは、本文のほかのリンクと同じく main.mjs の data-href の道で開く。キーでは Tab で移り、Enter で開く。
  const link = (path, text, className = '') => {
    if (!path) return el('span', className, text)
    const a = el('a', className, text)
    a.dataset.href = hrefOf(path)
    a.dataset.propLink = ''
    a.dataset.key = `link:${keys++}`
    a.tabIndex = 0
    a.setAttribute('role', 'link')
    a.title = path
    a.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      act.open(path, event)
    })
    return a
  }
  const list = (tasks) => {
    const ul = el('ul')
    for (const task of tasks) {
      const li = el('li', task.done ? 'is-done' : '')
      li.append(task.check ? taskCheckbox(task, `check:${task.id}`, act.check) : el('span', 'polaris-nocheck'))
      const body = el('span', 'polaris-task')
      if (task.time) body.append(el('span', 'polaris-time', task.time), ' ')
      body.append(link(task.path, task.text))
      li.append(body)
      if (!task.check && task.path) li.append(pressable('polaris-button', t('polaris.open'), `open:${task.id}`, (event) => act.open(task.path, event)))
      ul.append(li)
    }
    return ul
  }
  if (model.dayGoal || model.add) {
    const head = el('div', 'polaris-head')
    const day = el('p')
    if (model.dayGoal) day.append(el('span', 'polaris-label', t('polaris.block.dayGoal')), ' ', link(model.dayGoal.path, model.dayGoal.text))
    head.append(day)
    if (model.add) head.append(pressable('polaris-add', t('polaris.add'), 'add', () => act.add()))
    node.append(head)
  }
  for (const [i, notice] of model.notices.entries()) {
    const p = el('p', notice.warn ? 'polaris-note is-warn' : 'polaris-note')
    const text = el('span')
    if (notice.link) text.append(link(notice.link.path, notice.link.text, 'cm-link'))
    text.append(notice.text)
    p.append(text)
    if (notice.make) p.append(pressable('polaris-button', notice.make.text, `make:${notice.make.name}`, () => act.make(notice.make.name)))
    if (notice.open) p.append(pressable('polaris-button', notice.open.text, `notice:${i}`, (event) => act.open(notice.open.path, event)))
    node.append(p)
  }
  for (const group of model.groups) {
    const section = el('section', 'polaris-way')
    const steps = el('dl')
    for (const step of group.steps) {
      const goals = el('dd', step.note ? 'is-empty' : '')
      if (step.note) goals.append(link(step.path, step.note))
      for (const goal of step.goals) {
        const line = el('div', goal.done ? 'is-done' : '')
        line.append(link(step.path, goal.text))
        goals.append(line)
      }
      steps.append(el('dt', '', step.label), goals)
    }
    if (group.tasks) {
      const tasks = el('dd', group.tasks.length ? '' : 'is-empty')
      tasks.append(group.tasks.length ? list(group.tasks) : t('polaris.block.noTasks'))
      steps.append(el('dt', 'is-today', t('polaris.block.today')), tasks)
    }
    section.append(el('h6', '', group.name), steps)
    node.append(section)
  }
  if (model.rest) {
    const section = el('section', model.rest.only ? 'polaris-way polaris-rest is-only' : 'polaris-way polaris-rest')
    section.append(el('h6', '', model.rest.title), model.rest.tasks.length ? list(model.rest.tasks) : el('p', 'is-empty', t('polaris.block.noTasks')))
    node.append(section)
  }
  if (model.empty) node.append(el('p', 'polaris-note', model.empty))
}

// 部品の中の、押すものの上か（余白を押したときは、Mermaid の図と同じくカーソルが入って元の文字が見える）。枠には元の文字がないので、余白でもカーソルを動かさない。
export const onPolarisPart = (target) => Boolean((target?.closest ? target : target?.parentElement)?.closest?.('.cm-polaris.is-frame, .cm-polaris :is(a, button, input, li)'))

// 右の列に「入れる」を出す日のノートか。daily は GET /api/polaris?date= の答えの daily。日を使わない人には、もうある日のノートにも出さない。
// 日が自分の形の人（own）にも出さない。押すと、自分の形のノートに Polaris Planner のブロックが入るため。
export const offersBlock = ({ path, frame, problem, own }) => path !== null && !frame && !own && problem?.key !== 'polaris.place.off'

// 枠の高さが変わっても、下で書いている行と、枠より下を見ている人の画面を動かさない。
// いちばん上を見ている人には、枠が見えるままにする（Polaris Planner の Frames と同じ）。
// エディターも自分で合わせることがある（打った直後は合わせない）ので、エディターが高さを測り終えてから、残ったずれだけを直す。
// 描く前に続けて変わったときは、初めに控えた位置をもとに、1回だけ直す。
const waiting = new WeakSet()
function keepWriting(dom, view, change) {
  if (waiting.has(view)) return change()
  const box = view.scrollDOM
  const edge = box.getBoundingClientRect().top
  const keep = box.scrollTop > 0 && (view.hasFocus || dom.getBoundingClientRect().bottom <= edge)
  const topOf = (line) => line.getBoundingClientRect().top
  // 目印は、枠より下で画面に見えている行。描き直されて外れることがあるので、いくつか控える。
  const lines = keep ? [...dom.parentElement.children].filter((line) => line !== dom && line.getBoundingClientRect().bottom > Math.max(edge, dom.getBoundingClientRect().bottom)).slice(0, 20).map((line) => ({ line, top: topOf(line) })) : []
  change()
  if (!lines.length) return
  waiting.add(view)
  const settle = () => {
    waiting.delete(view)
    const seen = lines.find(({ line }) => line.isConnected)
    const moved = seen ? topOf(seen.line) - seen.top : 0
    if (Math.abs(moved) > 1) box.scrollTop += moved
  }
  // read の中で直すと、そのあとでエディターも合わせて二重になる。測り終えてから、描く前に直す。
  view.requestMeasure({ read: () => queueMicrotask(settle) })
}

// frame は、ブロックの代わりではなく、目標の枠として出すとき true。
// actionsOf(view) は、押したときの操作（preview.mjs が noteContext から取り出す）。部品には関数を持たせず、押したときに読む。
export class PolarisWidget extends WidgetType {
  constructor(model, actionsOf, frame = false) {
    super()
    this.frame = frame
    this.model = model
    this.actionsOf = actionsOf
    this.drawn = JSON.stringify(model)
  }
  eq(other) {
    return other.drawn === this.drawn && other.frame === this.frame
  }
  draw(node, view) {
    const act = (name) => (...args) => this.actionsOf(view)[name]?.(...args)
    drawToday(node, this.model, { open: act('open'), add: act('add'), make: act('make'), check: act('check') })
  }
  toDOM(view) {
    const node = el('div', this.frame ? 'cm-polaris is-frame' : 'cm-polaris')
    // チェックの枠のまわりを押したときに、本文にフォーカスが移って部品が文字に戻らないようにする。
    node.addEventListener('mousedown', (event) => {
      if (onPolarisPart(event.target) && !event.target.closest('button, input:enabled')) event.preventDefault()
    })
    this.draw(node, view)
    if (!this.frame) return node
    // 本文との間は、外側の箱の余白（padding）で空ける。部品に上下の margin があると、エディターが行の位置を取り違え、押した所と違う行にカーソルが入る。
    const outer = el('div', 'cm-polaris-frame')
    outer.append(node)
    return outer
  }
  // 中身だけが変わったとき。部品の中にあったフォーカスは、同じものに戻す。
  updateDOM(dom, view) {
    // 枠とブロックでは箱の作りが違うので、使い回さない。
    if ((dom.className === 'cm-polaris-frame') !== this.frame) return false
    const node = this.frame ? dom.firstChild : dom
    const key = node.contains(document.activeElement) ? document.activeElement.dataset.key : undefined
    const redraw = () => this.draw(node, view)
    if (this.frame) keepWriting(dom, view, redraw)
    else redraw()
    if (key !== undefined) [...node.querySelectorAll('[data-key]')].find((item) => item.dataset.key === key)?.focus({ preventScroll: true })
    view.requestMeasure()
    return true
  }
  get estimatedHeight() {
    return 300
  }
  ignoreEvent(event) {
    return event.type !== 'mousedown' || onPolarisPart(event.target)
  }
}
