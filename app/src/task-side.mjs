// サイドバーの「タスク」（段階1-E2、0.1.5 H で区分けにした）。並べ方は task-buckets.mjs の sideTaskModel、ここは描くだけ。
// 区分の中は親子の木にして、サブタスクを親の下に字下げして出す（0.1.5 I。親が区分の外なら、親を薄い行で出す）。
// 中身：今日を基準にした区分（直近・今週・今月・来月以降・期日なし・完了）、リンクが外れたタスク（開くと「ゴミ箱へ」）、新しいタスクのボタン。
// 「直近」の見出しの右に「直近 □ 日」の欄を置く（0.1.4 まではデイリーノートの上のパネルにあった）。
import {
  TASK_SECTIONS,
  TASK_SOON_DAYS,
  TASK_SOON_DAYS_MAX,
  TASK_SOON_DAYS_MIN,
  dueView,
  isSoonDays,
  sectionOpenState,
  sideTaskModel,
  soonDaysOf,
  statusView,
  taskLabel,
  taskSectionLabel,
  taskTree,
} from './task-buckets.mjs'
import { t } from './i18n/index.mjs'
import { polarisFolds, polarisSections, sideModel } from './polaris/side.mjs'

const el = (tag, className, text) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const button = (className, text, title) => {
  const node = el('button', className, text)
  node.type = 'button'
  if (title) node.title = title
  return node
}

// box: 置き場の要素。store: { get(key, fallback), set(key, value) }。keyOf(name): 覚える名前（Vault ごと）。
// today(): 今日（区分けの基準と、期日を過ぎたかの判定）。onOpen(path, event)・onTrash(path)・onCreate()：押したとき。
// onSoonDays(days): 「直近 □ 日」を変えたとき。保存できたら true を返す（できなければ元の日数に戻す）。
// onCheck(path, done): 行のチェックボックスを押したとき（K3）。done は押したあとの状態（true なら完了にする）。
// polarisAct：Polaris Planner と連動しているときの操作（main.mjs の polarisActions と insert）。連動しているあいだだけ、setPolaris で中身を渡す。
export function createTaskSide({ box, store, keyOf, today, onOpen, onTrash, onCreate, onSoonDays, onCheck = null, polarisAct = {} }) {
  let data = null
  let failed = false
  let drawn = ''
  // Polaris Planner と連動しているときの { view, noBlock }（view は GET /api/polaris?date=今日 の答え）。連動していなければ null。
  let polaris = null
  // 「直近」の日数。一覧の返事に添えて届く（届くまでは3）。
  let soonDays = TASK_SOON_DAYS
  // 日数を変えた回数と、保存を待っている数。保存の前に頼んだ一覧の返事は古い日数を持っているので、その日数は使わない。
  let soonEdit = 0
  let soonSaving = 0
  // 「直近」の見出しの下に出す知らせ（入れた数が使えない・保存できなかった）。次に日数を変えるまで出す。
  let soonNote = ''
  // サイドバーの中でボタンを押している間（押してから離すまで）は描き直さない。描き直すと押したボタンが入れ替わり、クリックが消えるため。
  // 欄に数を打ってから見出しを押したときや、押している間に60秒ごとの読み直しが来たときに、そうなる。描き直しは離したあとにする。
  let pressing = false
  let pendingDraw = false
  // 印を付けるのは左ボタンだけ。右クリックはメニューが開いて pointerup が届かないことがあり、印が残ると描き直しが止まる。
  box.addEventListener?.('pointerdown', (event) => {
    if (event?.button === 0) pressing = true
  })
  // 押したまま枠の外で離したとき、ブラウザーが押す操作をやめたとき（pointercancel）、右クリックのメニューが開いたとき
  // （Mac の Control+クリック）、窓からフォーカスが外れたとき、画面が隠れた・戻ったときも、押している間を終える
  // （終えないと、次にこの枠の中で離すまで一覧が描き直されない）。
  const released = () => {
    if (!pressing) return
    pressing = false
    setTimeout(flushDraw, 0)
  }
  document.addEventListener?.('pointerup', released, true)
  document.addEventListener?.('pointercancel', released, true)
  document.addEventListener?.('contextmenu', released, true)
  document.addEventListener?.('visibilitychange', released)
  globalThis.window?.addEventListener?.('blur', released)
  // 押したボタンが自分で描き直していれば（pendingDraw が消えていれば）何もしない。
  function flushDraw() {
    if (!pendingDraw || pressing) return
    draw({ force: true })
  }
  // 欄の外へ出て確定したとき（ほかの所を押した・Tab）は、フォーカスが移り終えてから描き直す。
  function drawLater() {
    pendingDraw = true
    setTimeout(flushDraw, 0)
  }

  const folds = () => sectionOpenState(store.get(keyOf('task-side-folds'), null))

  const linkedFolds = () => polarisFolds(store.get(keyOf('polaris-side-folds'), null))

  const ghostNote = () => t('task-side.ghost')

  // 字下げのクラスは4段までで止める（サイドバーは最小200px。深い段も同じ幅にして、題名の幅を残す）。
  const TREE_DEPTH_MAX = 4

  // depth：親子の段（0が一番上）。ghost：この区分に入っていない親の薄い行（件数に数えない・「ゴミ箱へ」を出さない）。
  function item(task, date, { trash = false, depth = 0, ghost = false } = {}) {
    const status = statusView(task.status)
    const due = dueView(task, date)
    let className = `task-item task-${status.kind}`
    if (depth > 0) className += ` task-depth-${Math.min(depth, TREE_DEPTH_MAX)}`
    if (ghost) className += ' task-ghost'
    const li = el('li', className)
    // タスクの状態のチェックボックス（K3）。押すとタスクのノートの status だけを書く。キーでは Tab で移り、スペースで押せる。
    if (onCheck) {
      const check = el('input', 'task-check')
      check.type = 'checkbox'
      check.checked = status.kind === 'done'
      check.dataset.key = `check:${encodeURIComponent(task.path)}`
      check.setAttribute('aria-label', status.kind === 'done' ? t('task-side.uncheck', { title: taskLabel(task) }) : t('task-side.check', { title: taskLabel(task) }))
      check.title = check.getAttribute('aria-label')
      check.addEventListener('change', () => {
        const next = check.checked === true
        // 見た目は一覧から決める（押してすぐの見た目も、一覧に重ねて描き直す）。受け付けられなかったときに、逆の見た目で残らないように戻す。
        check.checked = status.kind === 'done'
        onCheck(task.path, next)
      })
      li.append(check)
    }
    const open = button('task-open', taskLabel(task), task.path)
    if (ghost) {
      // 薄い行は色のほかに手がかりが少ないので、マウスを乗せたときの説明（ボタンの title。ノートの場所と並べる）と、
      // 画面の読み上げ（題名のあとに添える）でも分かるようにする。li にも付けて、ボタンの外（期日など）に乗せたときも出す。
      li.title = ghostNote()
      open.title = `${task.path}\n${ghostNote()}`
      open.setAttribute('aria-label', t('task-side.ghostLabel', { title: taskLabel(task), note: ghostNote() }))
    }
    open.addEventListener('click', (event) => onOpen(task.path, event))
    li.append(open)
    const meta = el('span', 'task-meta')
    // 期日を過ぎたものは、色だけでなく文字でも分かるように「期日超過」と添える（0.1.4 のパネルと同じ）。
    if (due.text) meta.append(el('span', due.overdue ? 'task-due task-overdue' : 'task-due', due.overdue ? t('task-side.overdue', { due: due.text }) : due.text))
    if (status.label) meta.append(el('span', `task-status task-status-${status.kind}`, status.label))
    if (trash && !ghost) {
      const bin = button('task-trash', t('task-side.trash'), t('task-side.trashHint'))
      bin.addEventListener('click', () => onTrash(task.path))
      meta.append(bin)
    }
    if (meta.childNodes.length) li.append(meta)
    return li
  }

  // 「直近 □ 日」の欄。変えたら（Enter・欄の外へ出る・上下の矢印）すぐ区分けし直して、保存を頼む。
  // 開閉の見出し（ボタン）の中には入れない（欄を押したときに開閉しないように）。
  function soonField() {
    const label = el('label', 'task-soon')
    const input = el('input', 'task-soon-input')
    input.type = 'number'
    input.min = String(TASK_SOON_DAYS_MIN)
    input.max = String(TASK_SOON_DAYS_MAX)
    input.step = '1'
    input.inputMode = 'numeric'
    input.value = String(soonDays)
    input.dataset.shown = input.value
    input.title = t('task-side.soonHint', { min: TASK_SOON_DAYS_MIN, max: TASK_SOON_DAYS_MAX })
    input.setAttribute('aria-label', t('task-side.soonLabel'))
    input.dataset.key = 'soon-days'
    input.addEventListener('change', () => changeSoon(input))
    label.append(input, el('span', 'task-soon-word', t('task-side.soonUnit')))
    return label
  }

  async function changeSoon(input) {
    // Enter・上下の矢印で確定したときは欄にフォーカスがあるので、描き直したあとも欄に戻す。欄の外へ出たときは戻さない。
    const redraw = isFocused(input) ? () => draw({ force: true, focus: 'soon-days' }) : drawLater
    const raw = String(input.value ?? '').trim()
    const value = raw === '' ? NaN : Number(raw)
    if (!isSoonDays(value)) {
      soonNote = t('task-side.soonRange', { min: TASK_SOON_DAYS_MIN, max: TASK_SOON_DAYS_MAX })
      input.value = String(soonDays)
      input.dataset.shown = input.value
      redraw()
      return
    }
    if (value === soonDays) {
      if (soonNote) {
        soonNote = ''
        redraw()
      }
      return
    }
    const before = soonDays
    soonDays = value
    soonNote = ''
    const mine = ++soonEdit
    soonSaving++
    redraw()
    let ok = false
    try {
      ok = (await onSoonDays?.(value)) === true
    } catch {
      ok = false
    } finally {
      soonSaving--
    }
    // あとから別の日数に変えていれば、そちらの結果に任せる。
    if (ok || mine !== soonEdit) return
    soonDays = before
    soonNote = t('task-side.soonFailed')
    if (pressing) drawLater()
    else draw({ force: true })
  }

  const isFocused = (node) => Boolean(node) && typeof document !== 'undefined' && document.activeElement === node

  // list：区分に入ったタスク（件数はこの数）。描くときは taskTree で親子の木にし、区分の外の親は薄い行で足す。
  // render(task, { depth, ghost })：1行を描く。
  function fold(key, label, list, render, { extra = null, note = '' } = {}) {
    const state = folds()
    const section = el('section', `task-side-fold task-side-${key}`)
    const row = el('div', 'task-side-row')
    const head = button('task-section-head', undefined)
    head.dataset.key = key
    head.setAttribute('aria-expanded', String(state[key]))
    head.append(el('span', 'task-caret', state[key] ? '▾' : '▸'), el('span', 'task-section-label', label), el('span', 'task-count', String(list.length)))
    head.addEventListener('click', () => {
      store.set(keyOf('task-side-folds'), { ...folds(), [key]: !state[key] })
      draw({ force: true, focus: key })
    })
    row.append(head)
    if (extra) row.append(extra)
    section.append(row)
    if (note) section.append(el('p', 'task-panel-note task-soon-note', note))
    if (state[key]) {
      if (list.length === 0) section.append(el('p', 'task-empty', t('task-side.empty')))
      else {
        const ul = el('ul', 'task-list')
        for (const row of taskTree(list, data?.tasks ?? list)) ul.append(render(row.task, { depth: row.depth, ghost: row.ghost }))
        section.append(ul)
      }
    }
    return section
  }

  // 中身が変わっていなければ描き直さない（60秒ごとの読み直しで、フォーカスやスクロールが外れないように）。
  // 日付が変わったとき（区分けの基準が変わる）と、日数・知らせが変わったときは描き直す。
  // focus: 押したボタンを描き直したあとも、キーで続けて操作できるようにフォーカスを戻す。
  // focus がなくても、サイドバーの中の見出しや日数の欄にフォーカスがあれば、描き直したあとに戻す。
  // 日数の欄に打っている途中に描き直すとき（60秒ごとの読み直しで中身が変わったときなど）は、打った数も残す。
  function draw({ force = false, focus = null } = {}) {
    if (box.hidden) return
    if (!force && pressing) {
      pendingDraw = true
      return
    }
    const date = today()
    const linked = polaris && sideModel(polaris.view, polarisAct)
    const key = JSON.stringify([data, failed, date, folds(), soonDays, soonNote, ...(linked ? [linked, polaris.noBlock, linkedFolds()] : [])])
    if (!force && key === drawn) return
    drawn = key
    pendingDraw = false
    const active = typeof document !== 'undefined' ? document.activeElement : null
    const activeKey = active && active !== box && box.contains?.(active) ? (active.dataset?.key ?? null) : null
    // 打っている途中＝フォーカスがあり、描いたときの数から変えてまだ確定していない。
    const typing = focus === null && activeKey === 'soon-days' && active.value !== active.dataset.shown ? active.value : null
    const scroll = box.scrollTop
    const head = el('div', 'task-side-head')
    head.append(el('span', 'task-side-title', t('task-side.title')))
    const create = button('task-side-new', t('task-side.new'), t('task-side.newHint'))
    create.dataset.key = 'new'
    if (linked?.add === 'polaris') {
      create.textContent = t('polaris.add')
      create.title = ''
      create.addEventListener('click', () => polarisAct.add())
    } else create.addEventListener('click', () => onCreate())
    if (linked?.add !== 'none') head.append(create)
    const parts = [head]
    if (linked) {
      parts.push(...polarisSections(linked, {
        noBlock: polaris.noBlock,
        folds: linkedFolds(),
        onFold: (key) => {
          store.set(keyOf('polaris-side-folds'), { ...linkedFolds(), [key]: !linkedFolds()[key] })
          draw({ force: true, focus: `polaris-${key}` })
        },
        act: polarisAct,
      }))
      // 前からの NoteDock のタスクが1件もなければ、その見出しも案内も出さない。
      if (data?.tasks.length !== 0) parts.push(el('p', 'polaris-side-old', t('polaris.tasks.notedock')))
    }
    if (linked && data?.tasks.length === 0) {
      // 上の区分だけを出す。
    } else if (!data) {
      parts.push(el('p', 'task-empty', failed ? t('task-side.failed') : t('task-side.loading')))
    } else {
      const model = sideTaskModel(data.tasks, date, { soonDays })
      if (data.truncated) parts.push(el('p', 'task-panel-note', t('task-side.truncated')))
      // タスクが1件もないときは、作り方を一言出す（ノートの中の - [ ] の行は、ここには入らないため。A-004 proposals.md の18）。
      // 「ありません」と同じ薄い文字にする（件数が多すぎるときの知らせのような、注意の色にはしない）。
      // 0件のあいだは案内だけを出し、空の区分は並べない（0.1.16）。
      else if (data.tasks.length === 0) parts.push(el('p', 'task-empty task-side-howto', t('task-side.howTo')))
      for (const key of data.tasks.length === 0 ? [] : TASK_SECTIONS) {
        // 完了は、あるときだけ出す。
        if (key === 'done' && model.done.length === 0) continue
        const soon = key === 'soon' ? { extra: soonField(), note: soonNote } : {}
        parts.push(fold(key, taskSectionLabel(key), model[key], (task, row) => item(task, date, row), soon))
      }
      if (data.tasks.length > 0) parts.push(fold('unlinked', t('task-side.unlinked'), model.unlinked, (task, row) => item(task, date, { ...row, trash: true })))
    }
    box.replaceChildren(...parts)
    box.scrollTop = scroll
    const target = focus ?? activeKey
    const node = target ? box.querySelector(`[data-key="${target}"]`) : null
    if (node) {
      if (typing !== null) node.value = typing
      // 右の列ごとスクロールする窓で、フォーカスを戻すときに右の列が動かないようにする（0.1.5 M3 のレビューの指摘A）。
      node.focus({ preventScroll: true })
    }
  }

  // 返事を受け取る。next が読めた一覧でなければ、前の一覧があればそのまま残す。
  // 日数を変えて保存を待っている間と、変える前に頼んだ返事の日数は使わない（変えたばかりの日数が戻って見えないように）。
  function accept(next, editAtStart) {
    if (next && Array.isArray(next.tasks)) {
      data = { tasks: next.tasks, truncated: next.truncated === true }
      failed = false
      if (soonSaving === 0 && soonEdit === editAtStart && next.soonDays !== undefined) soonDays = soonDaysOf(next.soonDays)
    } else failed = !data
    draw()
  }

  // 一覧の読み込みを外（main.mjs の共有の読み込み、K3）に任せるとき：頼む前に start() を呼び、使うと決めた返事を、返した関数に渡す
  // （読めなければ null）。サイドバーを隠していても受け取り、出したときに描く。
  function start() {
    const editAtStart = soonEdit
    return (next) => accept(next, editAtStart)
  }

  // load：一覧（{ tasks, truncated, soonDays }）を返す関数。読めなければ、前の一覧があればそのまま残す。最後に頼んだものの返事だけを使う。
  let request = 0
  async function refresh(load) {
    if (box.hidden) return
    const mine = ++request
    const finish = start()
    let next = null
    try {
      next = await load()
    } catch {
      next = null
    }
    if (mine !== request) return
    finish(next)
  }

  // 押してすぐ見た目を変えたとき・戻すとき（K3）。日数は変えない。
  function update(next) {
    if (!next || !Array.isArray(next.tasks)) return
    data = { tasks: next.tasks, truncated: next.truncated === true }
    failed = false
    draw()
  }

  // 連動の答えを受け取る（null なら、連動していないときの見た目に戻す）。中身が同じなら描き直さない（draw）。
  function setPolaris(next) {
    polaris = next
    draw()
  }

  return { refresh, start, update, setPolaris, draw, data: () => data, soonDays: () => soonDays }
}
