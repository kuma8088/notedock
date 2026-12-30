// ブラウザパネルでは標準の入力ダイアログが使えない場合があるので、自前の小さな画面で聞く。
import { t } from './i18n/index.mjs'
import { richText } from './rich-text.mjs'

function open(build) {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'note-ask'
    const finish = (value) => {
      dialog.close()
      dialog.remove()
      resolve(value)
    }
    build(dialog, finish)
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault()
      finish(null)
    })
    document.body.append(dialog)
    dialog.showModal()
  })
}

function button(label, run, primary = false) {
  const node = document.createElement('button')
  node.type = 'button'
  node.textContent = label
  if (primary) node.className = 'primary'
  node.addEventListener('click', run)
  return node
}

function actions(...buttons) {
  const box = document.createElement('div')
  box.className = 'dialog-actions'
  box.append(...buttons)
  return box
}

export function askText(message, initial = '') {
  return open((dialog, finish) => {
    const label = document.createElement('p')
    label.textContent = message
    const input = document.createElement('input')
    input.type = 'text'
    input.value = initial
    setTimeout(() => input.select(), 0)
    input.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        finish(input.value)
      }
    })
    dialog.append(label, input, actions(button(t('dialogs.cancel'), () => finish(null)), button(t('dialogs.ok'), () => finish(input.value), true)))
  })
}

// 「新しいタスク」：題名と期日（空でよい）を聞く。check({ title, due }) が { ok, error } を返し、ok でなければ閉じずに知らせる。
// 返り値：{ title, due } か null（やめた）。
export function askNewTask(check) {
  return open((dialog, finish) => {
    const heading = document.createElement('p')
    heading.textContent = t('dialogs.newTask')
    heading.className = 'dialog-title'
    const titleLabel = document.createElement('label')
    titleLabel.textContent = t('dialogs.taskTitle')
    const title = document.createElement('input')
    title.type = 'text'
    title.autocomplete = 'off'
    titleLabel.append(title)
    const dueLabel = document.createElement('label')
    dueLabel.textContent = t('dialogs.due')
    const due = document.createElement('input')
    due.type = 'date'
    dueLabel.append(due)
    const error = document.createElement('p')
    error.className = 'dialog-error'
    error.hidden = true
    const submit = () => {
      const result = check({ title: title.value, due: due.value })
      if (result.ok) return finish({ title: result.title, due: result.due })
      error.textContent = result.error === 'due' ? t('dialogs.badDue') : t('dialogs.noTitle')
      error.hidden = false
      ;(result.error === 'due' ? due : title).focus()
    }
    for (const input of [title, due]) {
      input.addEventListener('keydown', (event) => {
        event.stopPropagation()
        if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault()
          submit()
        }
      })
    }
    setTimeout(() => title.focus(), 0)
    dialog.append(heading, titleLabel, dueLabel, error, actions(button(t('dialogs.cancel'), () => finish(null)), button(t('dialogs.create'), submit, true)))
  })
}

// 「仕事を足す」（Polaris Planner と連動しているとき）：名前、プロジェクト、する日を聞く。
// choices は polaris/widget.mjs の projectChoices、date は初めに入れておく日。
// submit({ title, project, date }) は、書けたら null、書けなければ理由の文を返す。理由が出たら、打ったものを残したまま直せる。
// 返り値：書けたときの { title, project, date } か null（やめた）。
export function askPolarisTask({ choices, date: first, submit }) {
  return open((dialog, finish) => {
    dialog.classList.add('polaris-form')
    let busy = false
    const make = (tag, className, text) => {
      const node = document.createElement(tag)
      if (className) node.className = className
      if (text !== undefined) node.textContent = text
      return node
    }
    const field = (label, input) => {
      const node = make('label', '', label)
      node.append(input)
      return node
    }
    const heading = make('p', 'dialog-title', t('polaris.form.title'))
    const title = make('input')
    title.type = 'text'
    title.autocomplete = 'off'
    const project = make('select')
    for (const { id, text } of choices) {
      const option = make('option', '', text)
      option.value = id
      project.append(option)
    }
    const goals = make('p', 'polaris-goals')
    goals.setAttribute('role', 'status')
    const showGoals = () => {
      const choice = choices.find(({ id }) => id === project.value)
      goals.replaceChildren(...(choice.goals ? [make('span', 'polaris-label', t('polaris.form.goals')), ' ', choice.goals] : [choice.note]))
    }
    project.addEventListener('change', showGoals)
    showGoals()
    const date = make('input')
    date.type = 'date'
    date.value = first
    const error = make('p', 'dialog-error')
    error.setAttribute('role', 'alert')
    error.hidden = true
    const fail = (text, input) => {
      error.textContent = text
      error.hidden = false
      input.focus()
    }
    const cancel = button(t('dialogs.cancel'), () => finish(null))
    const send = button(t('polaris.form.submit'), () => run(), true)
    async function run() {
      if (busy) return
      const values = { title: title.value.trim(), project: project.value, date: date.value }
      if (!values.title) return fail(t('polaris.name.empty'), title)
      if (!values.date) return fail(t('polaris.form.noDate'), date)
      const inputs = [title, project, date, cancel, send]
      busy = true
      for (const input of inputs) input.disabled = true
      const why = await submit(values)
      busy = false
      if (why === null) return finish(values)
      for (const input of inputs) input.disabled = false
      fail(why, title)
    }
    for (const input of [title, project, date]) {
      input.addEventListener('keydown', (event) => {
        event.stopPropagation()
        // 変換を決める Enter では足さない。プロジェクトの欄の Enter は、選択肢を開く・選ぶのに使う。
        if (event.key === 'Enter' && !event.isComposing && input !== project) {
          event.preventDefault()
          run()
        }
      })
    }
    // 書いている間は、Esc で閉じない（書けたかどうかを見せる前に消えないように）。
    dialog.addEventListener('cancel', (event) => {
      if (!busy) return
      event.preventDefault()
      event.stopImmediatePropagation()
    })
    setTimeout(() => title.focus(), 0)
    dialog.append(heading, field(t('polaris.form.name'), title), field(t('polaris.form.project'), project), goals, field(t('polaris.form.date'), date), error, actions(cancel, send))
  })
}

export function askConfirm(message, yes = t('dialogs.yes')) {
  return open((dialog, finish) => {
    const label = document.createElement('p')
    label.textContent = message
    dialog.append(label, actions(button(t('dialogs.cancel'), () => finish(false)), button(yes, () => finish(true), true)))
  }).then(Boolean)
}

// 「再起動する」を押したあとの進み方（0.1.19）。保存しきれなければ、サーバーに頼まない。
// save は 'saved' のときだけ先へ進む。restart はサーバーの答え（'quitting'・'notFound'・'stale'）。show(段階) で画面を変える。
const ASKING_MS = 5000 // アプリの確認の画面の選び方を出すまで（AIの判断。確認がなければ、その前に終了する）
const WAITING_MS = 120_000 // まだ再起動していないと出すまで。server/restart.mjs が、聞かずに開き直すのをやめる長さと同じ

export async function runRestart({ save, restart, show, setTimer = setTimeout }) {
  const result = await save().catch(() => 'failed')
  if (result !== 'saved') return show('saveFailed')
  const answer = await restart().catch(() => 'offline')
  show(answer)
  if (answer !== 'quitting') return
  setTimer(() => show('asking'), ASKING_MS)
  setTimer(() => show('waiting'), WAITING_MS)
}

// 窓を閉じられない段階。選び方を出したあとは、「キャンセル」や「Claude を待つ」を選んだ人が続きを書けるように、いつでも閉じられる。
export const restartHolds = (stage) => stage === 'quitting'

// Claude アプリを再起動するかを聞く。version は取り込む版、unsent はチャット欄に送っていないものがあるか、drafts は残っている下書きの注意の枠（なければ null）、text(段階) は押したあとに出す文。
// 初めに「やめる」を選んでおくので、Enter を押しただけでは再起動しない。頼んだあとは、アプリが終了するか、5秒後に「閉じる」が出るまで閉じない。
export function askRestart({ version, unsent, drafts, save, restart, text }) {
  return open((dialog, finish) => {
    dialog.classList.add('restart-ask')
    dialog.tabIndex = -1
    const title = document.createElement('p')
    title.className = 'dialog-title'
    title.textContent = t('dialogs.restart.title')
    const body = richText(t('dialogs.restart.body', { version }))
    body.querySelector('ul').before(...(unsent ? richText(`**${t('dialogs.restart.unsent')}**`).children : []), ...(drafts ? [drafts] : []))
    const status = document.createElement('div')
    status.setAttribute('role', 'status')
    let locked = false
    const cancel = button(t('dialogs.cancel'), () => finish(null))
    cancel.autofocus = true
    const go = button(t('dialogs.restart.ok'), () => {
      locked = true
      cancel.disabled = go.disabled = true
      runRestart({ save, restart, show })
    }, true)
    const close = button(t('main.close'), () => finish(null), true)
    const box = actions(cancel, go)
    const show = (stage) => {
      if (stage === 'stale') return finish(null) // 段階が変わっていた。画面の上の知らせが、新しい段階を出す。
      title.hidden = body.hidden = true
      status.replaceChildren(richText(text(stage)))
      locked = restartHolds(stage)
      box.replaceChildren(...(locked ? [] : [close]))
      box.hidden = locked
      // ボタンが消えても、選ばれている所を窓の中に残す。外へ出ると、Esc を2回続けて押したときにブラウザーが窓を閉じる。
      if (locked) dialog.focus()
      else close.focus()
    }
    const hold = (event) => {
      if (!locked || (event.type === 'keydown' && event.key !== 'Escape')) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    dialog.addEventListener('keydown', hold)
    dialog.addEventListener('cancel', hold)
    dialog.append(title, body, status, box)
  })
}

// 置き場所を選ぶ部品。今いる場所、1つ下の階層のフォルダー、名前で探す欄、最近使った場所を出す。
// folders は '' を除いた全部のフォルダー。onChange は場所が変わるたびに呼ぶ。
function placePicker({ folders, start, topLabel, recent = [], onChange, childFolders, searchFolders, exclude = () => false }) {
  let dir = start
  const box = document.createElement('div')
  box.className = 'place-picker'
  const crumbs = document.createElement('div')
  crumbs.className = 'place-crumbs'
  const search = document.createElement('input')
  search.type = 'search'
  search.placeholder = t('dialogs.searchFolders')
  search.autocomplete = 'off'
  const list = document.createElement('div')
  list.className = 'place-list'
  const item = (label, title, run, kind = '') => {
    const node = document.createElement('button')
    node.type = 'button'
    node.className = `place-item ${kind}`.trim()
    node.textContent = label
    node.title = title
    node.addEventListener('click', run)
    return node
  }
  const go = (next) => {
    dir = next
    search.value = ''
    draw()
    onChange?.(dir)
  }
  const draw = () => {
    const parts = dir ? dir.split('/') : []
    crumbs.replaceChildren(
      item(topLabel, t('dialogs.top'), () => go(''), 'place-crumb'),
      ...parts.flatMap((part, index) => {
        const sep = document.createElement('span')
        sep.className = 'place-sep'
        sep.textContent = '›'
        const target = parts.slice(0, index + 1).join('/')
        return [sep, item(part, target, () => go(target), 'place-crumb')]
      }),
    )
    const query = search.value.trim()
    const rows = []
    if (query) {
      const hits = searchFolders(folders, query).filter((folder) => !exclude(folder))
      if (!hits.length) rows.push(note(t('dialogs.noMatch')))
      for (const folder of hits) rows.push(item(`${folder}/`, folder, () => go(folder)))
    } else {
      const places = recent.filter((place) => place !== dir && (place === '' || folders.includes(place)) && !exclude(place))
      if (places.length) {
        rows.push(note(t('dialogs.recent'), 'place-head'))
        for (const place of places) rows.push(item(place ? `${place}/` : t('dialogs.topPlace', { name: topLabel }), place, () => go(place), 'place-recent'))
        rows.push(note(t('dialogs.inside'), 'place-head'))
      }
      const children = childFolders(folders, dir).filter((folder) => !exclude(folder))
      if (!children.length) rows.push(note(t('dialogs.noChildren')))
      for (const child of children) rows.push(item(`${child.slice(child.lastIndexOf('/') + 1)} ›`, child, () => go(child)))
    }
    list.replaceChildren(...rows)
  }
  const note = (text, kind = 'place-empty') => {
    const node = document.createElement('p')
    node.className = kind
    node.textContent = text
    return node
  }
  // 探す欄のEnterでは、何も作らない。
  search.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (event.key === 'Enter') event.preventDefault()
  })
  search.addEventListener('input', draw)
  box.append(crumbs, search, list)
  draw()
  return { element: box, value: () => dir }
}

function placeText(dir, topLabel) {
  return dir ? `${dir}/` : t('dialogs.topPlace', { name: topLabel })
}

// 新しいノートの名前と場所を聞く。作るノートのパスか、やめたら null を返す。
// check(name, dir) は { path } か { error } を返す。作れないときは画面を閉じずに理由を出す。
export function askNewNote({ folders, selected, topLabel, check, recent, childFolders, searchFolders }) {
  return open((dialog, finish) => {
    dialog.classList.add('note-ask-wide')
    const title = document.createElement('p')
    title.className = 'dialog-title'
    title.textContent = t('dialogs.newNote')
    const nameLabel = document.createElement('label')
    nameLabel.textContent = t('dialogs.name')
    const input = document.createElement('input')
    input.type = 'text'
    input.autocomplete = 'off'
    nameLabel.append(input)
    const placeLabel = document.createElement('p')
    placeLabel.className = 'place-label'
    placeLabel.textContent = t('dialogs.place')
    const where = document.createElement('p')
    where.className = 'place-where'
    const error = document.createElement('p')
    error.className = 'dialog-error'
    error.setAttribute('role', 'alert')
    error.hidden = true
    const showWhere = () => {
      const result = check(input.value || t('dialogs.namePlaceholder'), picker.value())
      where.textContent = t('dialogs.createIn', { place: result.path ?? placeText(picker.value(), topLabel) })
    }
    const picker = placePicker({
      folders,
      start: selected,
      topLabel,
      recent,
      childFolders,
      searchFolders,
      onChange: () => {
        error.hidden = true
        showWhere()
      },
    })
    const submit = () => {
      const result = check(input.value, picker.value())
      if (result.path) return finish(result.path)
      error.textContent = result.error
      error.hidden = false
      input.focus()
    }
    // Enterで作るのは名前の欄だけ。日本語入力の変換を確定するEnterでは作らない。
    input.addEventListener('keydown', (event) => {
      event.stopPropagation()
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        submit()
      }
    })
    input.addEventListener('input', () => {
      error.hidden = true
      showWhere()
    })
    showWhere()
    dialog.append(title, nameLabel, placeLabel, picker.element, where, error, actions(button(t('dialogs.cancel'), () => finish(null)), button(t('dialogs.create'), submit, true)))
    setTimeout(() => input.focus(), 0)
  })
}

// ノートやフォルダーを動かす先を聞く。選んだフォルダー（'' は一番上）か、やめたら null を返す。
// デイリーノートの置き場を選ぶとき（A-004 log-038）は、whereText で下の行の文を、none で「使わない」のボタンの文（押すと false を返す）を、
// topNote で一番上を選べない理由を渡す（一番上にいるあいだは、理由を出して決めるボタンを押せなくする）。
export function askPlace({ title: heading, folders, start, topLabel, recent, childFolders, searchFolders, exclude, confirm = t('dialogs.moveHere'), whereText = (place) => t('dialogs.moveTo', { place }), none = null, topNote = null }) {
  return open((dialog, finish) => {
    dialog.classList.add('note-ask-wide')
    const title = document.createElement('p')
    title.className = 'dialog-title'
    title.textContent = heading
    const where = document.createElement('p')
    where.className = 'place-where'
    const ok = button(confirm, () => finish(picker.value()), true)
    const show = (dir) => {
      const atTop = Boolean(topNote) && dir === ''
      where.textContent = atTop ? topNote : whereText(placeText(dir, topLabel))
      ok.disabled = atTop
    }
    const picker = placePicker({
      folders,
      start,
      topLabel,
      recent,
      childFolders,
      searchFolders,
      exclude,
      onChange: show,
    })
    show(start)
    const buttons = [button(t('dialogs.cancel'), () => finish(null))]
    if (none) buttons.push(button(none, () => finish(false)))
    dialog.append(title, picker.element, where, actions(...buttons, ok))
  })
}

// 3つから選ぶ。選んだ値か、やめたら null を返す。
export function askChoice(message, choices) {
  return open((dialog, finish) => {
    const label = document.createElement('p')
    label.textContent = message
    label.style.whiteSpace = 'pre-wrap'
    dialog.append(label, actions(button(t('dialogs.cancel'), () => finish(null)), ...choices.map(({ label: text, value, primary }) => button(text, () => finish(value), primary))))
  })
}

// コピーできなかった文字を選んだ状態で見せ、Cmd+Cで写してもらう。
export function showCopyable(message, text) {
  return open((dialog, finish) => {
    const label = document.createElement('p')
    label.id = 'copyable-label'
    label.textContent = message
    const input = document.createElement('input')
    input.type = 'text'
    input.readOnly = true
    input.setAttribute('aria-labelledby', label.id)
    input.value = text
    input.addEventListener('keydown', (event) => event.stopPropagation())
    dialog.append(label, input, actions(button(t('dialogs.close'), () => finish(true), true)))
    setTimeout(() => input.select(), 0)
  })
}

export function showMessage(message) {
  return open((dialog, finish) => {
    const label = document.createElement('p')
    label.textContent = message
    dialog.append(label, actions(button(t('dialogs.close'), () => finish(true), true)))
  })
}
