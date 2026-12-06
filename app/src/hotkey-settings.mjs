// キーの割り当てを変える画面（0.1.8 BL-044。本人の決定 A-004 log-022）。左の枠の上の段のボタンから開く（開く場所は実装役が決めた）。
// キーを読む・調べる・保存するのは main.mjs の currentHotkeys・checkHotkey・changeHotkey で、ここは並べて見せるだけ。
// 画面の文字は下の TEXT にまとめる（英語にするとき表へ移しやすくするため。A-004 log-023）。hotkeys.mjs が返す理由の文は、そちらにある。

import { HOTKEY_COMMANDS, hotkeyLabel, keyFromEvent } from './hotkeys.mjs'

const TEXT = {
  title: 'ショートカットのキー',
  change: '変える',
  reset: '既定に戻す',
  resetAll: '全部を既定に戻す',
  close: '閉じる',
  waiting: 'キーを押す（Esc でやめる）',
  defaultKey: (key) => `既定は ${key}`,
  saved: (label, key) => `「${label}」を ${key} にしました。`,
  resetDone: (label, key) => `「${label}」を既定の ${key} に戻しました。`,
  resetAllDone: '全部のキーを既定に戻しました。',
  warning: (text) => `ただし、${text}。`,
  notSaved: (text) => `${text.replace(/。$/, '')}。保存していません。`,
  cancelled: 'キーを変えるのをやめました。',
  badKey: 'このキーは選べません。Cmd（Windows は Ctrl）か Option（Windows は Alt）に、英字・数字・記号・Enter・F1〜F12 のどれかを組み合わせてください。',
  optionOnly: 'Mac では、Option と文字のキーだけの組み合わせは文字の入力になるので選べません。Cmd も一緒に押してください。',
  ctrlAltShift: 'Windows では、Ctrl と Alt と Shift を一緒に押して文字のキーを押す組み合わせは動かないので選べません。Shift を外すか、ほかの組み合わせにしてください。',
  footnote: '選んだキーが動かないときは、Claude アプリが先にそのキーを使っていることがあります。別のキーを選んでください。',
}

function button(label, run, className = '') {
  const node = document.createElement('button')
  node.type = 'button'
  node.textContent = label
  if (className) node.className = className
  node.addEventListener('click', run)
  return node
}

// 画面を開く。current() は { keys: コマンド → キーの Map }、check(id, key) と change(id, key) は main.mjs の checkHotkey と changeHotkey。
// 返り値の refresh() は、ほかから（右の枠、settings.json の読み直し）キーが変わったときに一覧を描き直す。onClose は閉じたときに呼ぶ。
export function openHotkeySettings({ current, check, change, mac, onClose }) {
  const dialog = document.createElement('dialog')
  dialog.className = 'note-ask hotkey-settings'
  dialog.setAttribute('aria-label', TEXT.title)
  const heading = document.createElement('p')
  heading.className = 'dialog-title'
  heading.textContent = TEXT.title
  const message = document.createElement('p')
  message.className = 'hotkey-message'
  message.setAttribute('role', 'status')
  const list = document.createElement('div')
  list.className = 'hotkey-list'
  const foot = document.createElement('p')
  foot.className = 'hotkey-foot'
  foot.textContent = TEXT.footnote
  const resetAll = button(TEXT.resetAll, () => run(null, null))
  const box = document.createElement('div')
  box.className = 'dialog-actions'
  box.append(resetAll, button(TEXT.close, () => dialog.close(), 'primary'))
  dialog.append(heading, message, list, foot, box)

  // 読み取り中のコマンドの名前（なければ null）。保存を待つ間は busy。
  let capturing = null
  let busy = false
  // Esc で読み取りをやめたときは、同じ Esc で画面を閉じない（cancel を止める）。
  let escaped = false

  const say = (text, kind = '') => {
    message.textContent = text
    message.dataset.kind = kind
  }

  const draw = () => {
    const keys = current().keys
    list.replaceChildren(
      ...HOTKEY_COMMANDS.map((command) => {
        const key = keys.get(command.id) ?? command.key
        const row = document.createElement('div')
        row.className = 'hotkey-row'
        row.dataset.command = command.id
        const name = document.createElement('span')
        name.className = 'hotkey-name'
        name.textContent = command.label
        const now = document.createElement('span')
        now.className = 'hotkey-key'
        if (capturing === command.id) {
          now.textContent = TEXT.waiting
          now.dataset.waiting = ''
        } else {
          const kbd = document.createElement('kbd')
          kbd.textContent = hotkeyLabel(key, mac)
          now.append(kbd)
          if (key !== command.key) {
            const base = document.createElement('small')
            base.textContent = TEXT.defaultKey(hotkeyLabel(command.key, mac))
            now.append(base)
          }
        }
        const pick = button(TEXT.change, () => startCapture(command.id))
        pick.dataset.role = 'change'
        if (capturing === command.id) pick.setAttribute('aria-pressed', 'true')
        const reset = button(TEXT.reset, () => run(command.id, null))
        reset.dataset.role = 'reset'
        reset.disabled = key === command.key
        row.append(name, now, pick, reset)
        return row
      }),
    )
    resetAll.disabled = HOTKEY_COMMANDS.every((command) => (keys.get(command.id) ?? command.key) === command.key)
  }

  const focusChange = (id) => list.querySelector(`.hotkey-row[data-command="${id}"] [data-role="change"]`)?.focus()

  const startCapture = (id) => {
    if (busy) return
    capturing = capturing === id ? null : id
    say('')
    draw()
    focusChange(id)
  }

  // id が null なら全部を既定に戻す。key が null なら、そのコマンドを既定に戻す。
  const run = async (id, key) => {
    if (busy) return
    capturing = null
    const command = HOTKEY_COMMANDS.find((item) => item.id === id)
    const problem = id !== null ? check(id, key) : null
    if (problem && problem.kind !== 'unreachable') {
      draw()
      focusChange(id)
      return say(problem.kind === 'conflict' ? TEXT.notSaved(problem.text) : problem.text.replace(/。?$/, '。'), 'error')
    }
    busy = true
    let result
    try {
      result = await change(id, key)
    } finally {
      busy = false
    }
    draw()
    if (id !== null) focusChange(id)
    if (!result.ok) return say(TEXT.notSaved(result.why), 'error')
    const label = (k) => hotkeyLabel(k, mac)
    const done = id === null ? TEXT.resetAllDone : key === null ? TEXT.resetDone(command.label, label(command.key)) : TEXT.saved(command.label, label(current().keys.get(id)))
    if (result.warning) say(`${done}${TEXT.warning(result.warning)}`, 'warn')
    else say(done, 'ok')
  }

  // 読み取り中は、押したキーをエディターや main.mjs のキー（Cmd+O で探すなど）、ブラウザの働きへ渡さない。
  // window の捕捉の段階で受けるので、ほかのどの keydown より先に止められる。
  const onKey = (event) => {
    if (!capturing || busy) return
    event.preventDefault()
    event.stopImmediatePropagation()
    const got = keyFromEvent(event, mac)
    if (!got) return
    const id = capturing
    if (got.cancel) {
      escaped = true
      setTimeout(() => {
        escaped = false
      }, 0)
      capturing = null
      draw()
      focusChange(id)
      return say(TEXT.cancelled)
    }
    if (got.error) {
      capturing = null
      draw()
      focusChange(id)
      return say({ option: TEXT.optionOnly, altgr: TEXT.ctrlAltShift }[got.error] ?? TEXT.badKey, 'error')
    }
    run(id, got.key)
  }
  window.addEventListener('keydown', onKey, true)

  dialog.addEventListener('cancel', (event) => {
    if (escaped || capturing) {
      event.preventDefault()
      if (capturing) {
        const id = capturing
        capturing = null
        draw()
        focusChange(id)
        say(TEXT.cancelled)
      }
    }
  })
  dialog.addEventListener('close', () => {
    window.removeEventListener('keydown', onKey, true)
    dialog.remove()
    onClose?.()
  })

  draw()
  document.body.append(dialog)
  dialog.showModal()
  return { refresh: draw }
}
