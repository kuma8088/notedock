// 設定の画面（0.1.8）。上に表示の言語（A-004 log-024）、下にキーの割り当て（BL-044。A-004 log-022）。左の枠の上の段のボタンから開く（開く場所は実装役が決めた）。
// キーを読む・調べる・保存するのは main.mjs の currentHotkeys・checkHotkey・changeHotkey、言語を読む・保存するのは main.mjs の language で、ここは並べて見せるだけ。
// 画面の文字は i18n/hotkey-settings.mjs の表にある。hotkeys.mjs が返す理由の文は、i18n/hotkeys.mjs の表にある。
// 言語を変えても、開いている画面の文字はそのまま。読み込み直すと切り替わる（自動は、次に Claude から開いたとき）。

import { HOTKEY_COMMANDS, hotkeyLabel, keyFromEvent } from './hotkeys.mjs'
import { language as shownLanguage, rememberLanguage, t } from './i18n/index.mjs'

// 言語の選択肢。値はデータフォルダーの language.json の language（NoteDock 全体で1つ）。English と日本語は、どちらの言語の画面でもその言語の名前で出す。
const LANGUAGE_CHOICES = [
  { value: 'auto', label: () => t('hotkey-settings.language.auto') },
  { value: 'en', label: () => 'English' },
  { value: 'ja', label: () => '日本語' },
]

function button(label, run, className = '') {
  const node = document.createElement('button')
  node.type = 'button'
  node.textContent = label
  if (className) node.className = className
  node.addEventListener('click', run)
  return node
}

// 表示の言語の欄。language は { current() → 'auto' | 'en' | 'ja', save(value) → { ok: true } か { ok: false, why } }。
function languageSection(language) {
  const box = document.createElement('div')
  box.className = 'settings-language'
  const label = document.createElement('label')
  label.textContent = t('hotkey-settings.language')
  const select = document.createElement('select')
  for (const choice of LANGUAGE_CHOICES) {
    const option = document.createElement('option')
    option.value = choice.value
    option.textContent = choice.label()
    select.append(option)
  }
  select.value = language.current()
  label.append(select)
  const note = document.createElement('p')
  note.className = 'hotkey-message settings-language-note'
  note.setAttribute('role', 'status')
  // 読み込み直す前に、保存した選択をこのタブに覚える（ほかのタブで変えたときは、このタブの sessionStorage が古いままなので）。
  const reload = button(t('hotkey-settings.reloadNow'), () => {
    rememberLanguage(language.current())
    location.reload()
  })
  reload.hidden = true
  box.append(label, note, reload)
  // 保存した選択（English か日本語）が、このタブの今の表示と違うとき（ほかのタブで変えた、選んだあと読み込み直していない）は、開いたときから案内を出す。
  // 自動のときは、何に決まるかを画面から知れないので出さない。
  if (language.current() !== 'auto' && language.current() !== shownLanguage()) {
    note.textContent = t('hotkey-settings.language.reload')
    reload.hidden = false
  }
  let saving = Promise.resolve()
  select.addEventListener('change', () => {
    const value = select.value
    saving = saving.then(async () => {
      select.disabled = true
      let result
      try {
        result = await language.save(value)
      } finally {
        select.disabled = false
      }
      if (!result.ok) {
        select.value = language.current()
        note.dataset.kind = 'error'
        note.textContent = t('hotkey-settings.notSaved', { reason: result.why })
        reload.hidden = true
        return
      }
      note.dataset.kind = ''
      if (value === 'auto') {
        note.textContent = t('hotkey-settings.language.autoNote')
        reload.hidden = true
      } else {
        rememberLanguage(value)
        note.textContent = t('hotkey-settings.language.reload')
        reload.hidden = false
      }
    })
  })
  return box
}

// 画面を開く。current() は { keys: コマンド → キーの Map }、check(id, key) と change(id, key) は main.mjs の checkHotkey と changeHotkey。
// language は上の languageSection の形（main.mjs の language）。
// 返り値の refresh() は、ほかから（右の枠、settings.json の読み直し）キーが変わったときに一覧を描き直す。onClose は閉じたときに呼ぶ。
export function openHotkeySettings({ current, check, change, mac, language, onClose }) {
  const dialog = document.createElement('dialog')
  dialog.className = 'note-ask hotkey-settings'
  dialog.setAttribute('aria-label', t('hotkey-settings.title'))
  const heading = document.createElement('p')
  heading.className = 'dialog-title'
  heading.textContent = t('hotkey-settings.title')
  const keysHeading = document.createElement('p')
  keysHeading.className = 'settings-heading'
  keysHeading.textContent = t('hotkey-settings.keys')
  const message = document.createElement('p')
  message.className = 'hotkey-message'
  message.setAttribute('role', 'status')
  const list = document.createElement('div')
  list.className = 'hotkey-list'
  const foot = document.createElement('p')
  foot.className = 'hotkey-foot'
  foot.textContent = t('hotkey-settings.footnote')
  const resetAll = button(t('hotkey-settings.resetAll'), () => run(null, null))
  const box = document.createElement('div')
  box.className = 'dialog-actions'
  box.append(resetAll, button(t('hotkey-settings.close'), () => dialog.close(), 'primary'))
  dialog.append(heading, languageSection(language), keysHeading, message, list, foot, box)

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
          now.textContent = t('hotkey-settings.waiting')
          now.dataset.waiting = ''
        } else {
          const kbd = document.createElement('kbd')
          kbd.textContent = hotkeyLabel(key, mac)
          now.append(kbd)
          if (key !== command.key) {
            const base = document.createElement('small')
            base.textContent = t('hotkey-settings.defaultKey', { key: hotkeyLabel(command.key, mac) })
            now.append(base)
          }
        }
        const pick = button(t('hotkey-settings.change'), () => startCapture(command.id))
        pick.dataset.role = 'change'
        if (capturing === command.id) pick.setAttribute('aria-pressed', 'true')
        const reset = button(t('hotkey-settings.reset'), () => run(command.id, null))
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
      return say(problem.kind === 'conflict' ? t('hotkey-settings.notSaved', { reason: problem.text }) : problem.text, 'error')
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
    if (!result.ok) return say(t('hotkey-settings.notSaved', { reason: result.why }), 'error')
    const label = (k) => hotkeyLabel(k, mac)
    const done =
      id === null
        ? t('hotkey-settings.resetAllDone')
        : key === null
          ? t('hotkey-settings.resetDone', { label: command.label, key: label(command.key) })
          : t('hotkey-settings.saved', { label: command.label, key: label(current().keys.get(id)) })
    if (result.warning) say(t('hotkey-settings.warning', { done, text: result.warning }), 'warn')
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
      return say(t('hotkey-settings.cancelled'))
    }
    if (got.error) {
      capturing = null
      draw()
      focusChange(id)
      return say(t({ option: 'hotkey-settings.optionOnly', altgr: 'hotkey-settings.ctrlAltShift' }[got.error] ?? 'hotkey-settings.badKey'), 'error')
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
        say(t('hotkey-settings.cancelled'))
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
