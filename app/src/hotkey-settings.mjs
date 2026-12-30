// 設定の画面（0.1.8。0.1.9 で欄を分けた）。上から表示の言語の欄（A-004 log-024）、新しい版の欄（0.1.19。A-004 log-084）、本文の幅の欄（0.1.18。A-004 log-071）、デイリーノートの置き場の欄、Polaris Planner と連動の欄（入っている Vault だけ）、キーの割り当ての欄（BL-044。A-004 log-022）、
// Claude に頼める設定の例（0.1.15）、初期設定のコマンド /notedock:setup の案内（A-004 log-030）。左の枠の上の段のボタンから開く。
// キーを読む・調べる・保存するのは main.mjs の currentHotkeys・checkHotkey・changeHotkey、言語を読む・保存するのは main.mjs の language で、ここは並べて見せるだけ。
// 画面の文字は i18n/hotkey-settings.mjs の表にある。hotkeys.mjs が返す理由の文は、i18n/hotkeys.mjs の表にある。
// 言語を選ぶと、main.mjs が書きかけを保存してから読み込み直す（0.1.9。A-004 log-029）。

import { HOTKEY_COMMANDS, hotkeyLabel, keyFromEvent } from './hotkeys.mjs'
import { updateSettings } from './connection.mjs'
import { t, tn } from './i18n/index.mjs'
import { richText } from './rich-text.mjs'

// 言語の選択肢。値はデータフォルダーの language.json の language（NoteDock 全体で1つ）。English と日本語は、どちらの言語の画面でもその言語の名前で出す。
const LANGUAGE_CHOICES = [
  { value: 'auto', label: () => t('hotkey-settings.language.auto') },
  { value: 'en', label: () => 'English' },
  { value: 'ja', label: () => '日本語' },
]

// 言語を保存したあと、読み込み直せたか（main.mjs の languageWatch.seen の答え）ごとに出す文。'same' は読み込んだときと同じ値に戻したので何も出さない。
const SWITCH_TEXT = {
  reloaded: 'hotkey-settings.language.switching',
  busy: 'hotkey-settings.language.switching',
  conflict: 'hotkey-settings.language.conflict',
  failed: 'hotkey-settings.language.waiting',
}

// キーの欄の見出しの下に出す、重複している行のまとめ（0.1.9 のレビュー）。一覧は枠の中でスクロールするので、下のほうの行の印は開いた時点で見えないため。
// marks は hotkeys.mjs の hotkeyMarks。届かないキーの印は数えない。重複がなければ ''。
// いま使っているキーの重複と、settings.json のキーがぶつかって既定に戻した行（fromSettings。いまのキーは重複していない）は、文を分けて行を変える。
export function duplicateSummary(marks) {
  const conflicts = HOTKEY_COMMANDS.filter((command) => marks?.get(command.id)?.kind === 'conflict')
  const line = (key, fromSettings) => {
    const names = conflicts.filter((command) => !marks.get(command.id).fromSettings === !fromSettings).map((command) => command.label)
    return names.length ? tn(key, names.length, { names: names.join(t('hotkey-settings.listSeparator')) }) : ''
  }
  return [line('hotkey-settings.duplicates', false), line('hotkey-settings.settingsDuplicates', true)].filter(Boolean).join('\n')
}

// 「既定に戻す」を出す行と、「キーを全部既定に戻す」を出すか（0.1.9 のレビュー）。keys は今のキー、written は hotkeys.mjs の writtenHotkeys。
// いまのキーが既定でも、settings.json に書いてある行（ぶつかったので既定に戻したキーなど）は、その行から消せるようにする。
// 全部を戻すボタンは、表示中のキーではなく settings.json に何か書いてあるかで出す。
export function resetTargets(keys, written) {
  const rows = HOTKEY_COMMANDS.filter((command) => (keys.get(command.id) ?? command.key) !== command.key || written.ids.has(command.id))
  return { rows: new Set(rows.map((command) => command.id)), all: written.any }
}

// 「settings.json に書いてあります」を添える行（0.1.9 のレビュー）。settings.json に書いてあるのに、いまのキーが既定で（既定と同じキー、使えないキー）、
// ぶつかった印もない行は、「既定に戻す」が押せる理由がほかに出ないため。marks は hotkeys.mjs の hotkeyMarks。
export function settingsNoteRows(keys, marks, written) {
  const rows = HOTKEY_COMMANDS.filter((command) => written.ids.has(command.id) && (keys.get(command.id) ?? command.key) === command.key && !marks?.get(command.id)?.fromSettings)
  return new Set(rows.map((command) => command.id))
}

function button(label, run, className = '') {
  const node = document.createElement('button')
  node.type = 'button'
  node.textContent = label
  if (className) node.className = className
  node.addEventListener('click', run)
  return node
}

function heading(text) {
  const node = document.createElement('p')
  node.className = 'settings-heading'
  node.textContent = text
  return node
}

function hint(text) {
  const node = document.createElement('p')
  node.className = 'settings-hint'
  node.textContent = text
  return node
}

// 表示の言語の欄。language は { current() → 'auto' | 'en' | 'ja', save(value) → { ok: true, switching } か { ok: false, why }, knowsAuto() → boolean }。
// switching は SWITCH_TEXT のキーのどれか。knowsAuto は、Auto のときに Claude Code の言語をリンクで受け取ったことがあるか。
function languageSection(language) {
  const box = document.createElement('section')
  box.className = 'settings-section settings-language'
  const title = heading(t('hotkey-settings.language'))
  const select = document.createElement('select')
  select.setAttribute('aria-label', t('hotkey-settings.language'))
  for (const choice of LANGUAGE_CHOICES) {
    const option = document.createElement('option')
    option.value = choice.value
    option.textContent = choice.label()
    select.append(option)
  }
  select.value = language.current()
  const note = document.createElement('p')
  note.className = 'hotkey-message settings-language-note'
  note.setAttribute('role', 'status')
  box.append(title, select, hint(t('hotkey-settings.language.hint')))
  // まだ受け取っていなければ、自動を選んだ直後はブラウザーの言語になる。次に「ノートを開く」を押すと合う。
  if (!language.knowsAuto()) box.append(hint(t('hotkey-settings.language.autoUnknown')))
  box.append(note)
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
        return
      }
      const text = SWITCH_TEXT[result.switching]
      note.dataset.kind = result.switching === 'conflict' || result.switching === 'failed' ? 'warn' : ''
      note.textContent = text ? t(text) : ''
    })
  })
  return box
}

// 新しい版の欄（0.1.19）。updates は { current（今のバージョン）, state() → GET /api/update-check の答え, draw(枠, 段階の表示)（画面の上の知らせと同じ文とボタンを入れる）,
// check()（今すぐ確認する）, setAutomatic(オンか) → { ok: true } か { ok: false, why } }。確認やダウンロードが進むたびに、main.mjs が refresh を呼ぶ。
function updateSection(updates) {
  const box = document.createElement('section')
  box.className = 'settings-section settings-update'
  const current = document.createElement('p')
  current.textContent = t('hotkey-settings.update.current', { current: updates.current })
  const status = document.createElement('div')
  status.className = 'update-status'
  const note = document.createElement('p')
  note.className = 'settings-update-note'
  note.setAttribute('role', 'status')
  const automatic = document.createElement('input')
  automatic.type = 'checkbox'
  const refresh = () => {
    const state = updates.state()
    const shown = updateSettings(state)
    updates.draw(status, shown.view)
    note.textContent = shown.note ? t(`hotkey-settings.update.${shown.note}`) : ''
    if (!automatic.disabled) automatic.checked = state.check
  }
  const check = button(t('hotkey-settings.update.check'), async () => {
    check.disabled = true
    await updates.check().finally(() => {
      check.disabled = false
      check.focus()
    })
  })
  const label = document.createElement('label')
  label.append(automatic, t('hotkey-settings.update.automatic'))
  const failed = document.createElement('p')
  failed.className = 'hotkey-message'
  failed.setAttribute('role', 'status')
  automatic.addEventListener('change', async () => {
    automatic.disabled = true
    const result = await updates.setAutomatic(automatic.checked)
    automatic.disabled = false
    refresh()
    failed.dataset.kind = 'error'
    failed.textContent = result.ok ? '' : t('hotkey-settings.notSaved', { reason: result.why })
  })
  const text = richText(t('hotkey-settings.update.hint'))
  text.classList.add('settings-hint')
  refresh()
  box.append(heading(t('hotkey-settings.update')), current, status, note, check, label, failed, text)
  return { box, refresh }
}

// 本文の幅の欄（0.1.18。A-004 log-071 の 3B）。noteWidth は { current() → { choice, width }, save(choice) → { ok: true } か { ok: false, why } }。
// choice は src/appearance.mjs の noteWidthChoice（normal・wide・full、3つのどれでもない幅なら custom）。width はそのときの contentWidth。
// 選ぶとすぐに効く（main.mjs が保存してすぐ見た目を変える）ので、読み込み直しや閉じる操作は要らない。
const NOTE_WIDTH_CHOICES = ['normal', 'wide', 'full']

function noteWidthSection(noteWidth) {
  const box = document.createElement('section')
  box.className = 'settings-section settings-note-width'
  const select = document.createElement('select')
  select.setAttribute('aria-label', t('hotkey-settings.noteWidth'))
  const note = document.createElement('p')
  note.className = 'hotkey-message settings-note-width-note'
  note.setAttribute('role', 'status')
  const fill = () => {
    const { choice, width } = noteWidth.current()
    const options = NOTE_WIDTH_CHOICES.map((value) => [value, t(`hotkey-settings.noteWidth.${value}`)])
    // Claude に頼んで 3つのどれでもない幅にしているときは、その幅を選んだ状態で出す（選び直すと3つのどれかになる）。
    if (choice === 'custom') options.push(['custom', t('hotkey-settings.noteWidth.custom', { width })])
    select.replaceChildren(...options.map(([value, label]) => {
      const option = document.createElement('option')
      option.value = value
      option.textContent = label
      if (value === 'custom') option.disabled = true
      return option
    }))
    select.value = choice
  }
  fill()
  box.append(heading(t('hotkey-settings.noteWidth')), select, hint(t('hotkey-settings.noteWidth.hint')), note)
  let saving = Promise.resolve()
  select.addEventListener('change', () => {
    const value = select.value
    saving = saving.then(async () => {
      select.disabled = true
      let result
      try {
        result = await noteWidth.save(value)
      } finally {
        select.disabled = false
      }
      fill()
      if (!result.ok) {
        note.dataset.kind = 'error'
        note.textContent = t('hotkey-settings.notSaved', { reason: result.why })
        return
      }
      note.dataset.kind = 'ok'
      note.textContent = t('hotkey-settings.noteWidth.saved', { name: t(`hotkey-settings.noteWidth.${value}`) })
    })
  })
  return box
}

// デイリーノートの置き場の欄（A-004 log-038）。今の置き場を押せる欄に出し、押すと Vault の中のフォルダーから選ぶ画面を開く。
// periodic は { current() → 置き場のフォルダーか null, layout() → デイリーノートの置き方（'nested' か 'flat'）, choose() → { ok: true, root } か { ok: false, why } か null（やめた） }。
// 選ぶ画面と保存は main.mjs の choosePeriodicRoot（カレンダーと時間割の欄の「置き場を選ぶ」のボタンと同じもの）。
// linked() は、Polaris Planner と連動しているあいだだけ { folder, problem }（ふだんは null）。そのあいだは欄を押せなくし、今の場所と理由を出す。
function periodicSection(periodic) {
  const box = document.createElement('section')
  box.className = 'settings-section settings-periodic'
  const title = heading(t('hotkey-settings.periodic'))
  title.id = 'settings-periodic-title'
  const field = button('', () => choose(), 'settings-field')
  field.setAttribute('aria-describedby', title.id)
  const text = hint('')
  const show = () => {
    const linked = periodic.linked?.()
    field.disabled = Boolean(linked)
    if (linked) {
      field.textContent = linked.folder ? `${linked.folder}/` : t('hotkey-settings.polaris.top')
      field.dataset.unset = 'false'
      text.textContent = [t('hotkey-settings.polaris.place'), linked.problem && t(linked.problem.key, linked.problem.params)].filter(Boolean).join('\n')
      return
    }
    const root = periodic.current()
    field.textContent = root ? `${root}/` : t('hotkey-settings.periodic.unset')
    field.dataset.unset = root ? 'false' : 'true'
    text.textContent = periodicHint(periodic.layout?.())
  }
  const note = document.createElement('p')
  note.className = 'hotkey-message settings-periodic-note'
  note.setAttribute('role', 'status')
  const choose = async () => {
    field.disabled = true
    let result
    try {
      result = await periodic.choose()
    } finally {
      field.disabled = false
    }
    field.focus()
    if (!result) return
    show()
    if (!result.ok) {
      note.dataset.kind = 'error'
      note.textContent = t('hotkey-settings.notSaved', { reason: result.why })
      return
    }
    note.dataset.kind = 'ok'
    note.textContent = result.root ? t('hotkey-settings.periodic.saved', { place: `${result.root}/` }) : t('hotkey-settings.periodic.off')
  }
  show()
  box.append(title, field, text, note)
  const refresh = () => {
    note.textContent = ''
    show()
  }
  return { box, refresh }
}

// Polaris Planner と連動の欄。Polaris Planner が入っている Vault か、オンのままの Vault でだけ出す（main.mjs の polarisChoice が null なら出さない）。
// polaris は { state() → { on, stopped, readOnly, folder, problem }（GET /api/polaris?installed=1 の答え）, save(オンか) → { ok: true, left } か { ok: false, why } }。
// left は、今日のノートが切り替える前の場所にだけあるときの { path, to }。onChange は、切り替えたあとに置き場の欄などを描き直すため。
function polarisSection(polaris, hasRoot, onChange) {
  const box = document.createElement('section')
  box.className = 'settings-section settings-polaris'
  const title = heading(t('hotkey-settings.polaris'))
  title.id = 'settings-polaris-title'
  const toggle = document.createElement('input')
  toggle.type = 'checkbox'
  toggle.setAttribute('role', 'switch')
  toggle.setAttribute('aria-labelledby', title.id)
  const word = document.createElement('span')
  const label = document.createElement('label')
  label.append(toggle, word)
  const note = document.createElement('p')
  note.className = 'hotkey-message settings-polaris-note'
  note.setAttribute('role', 'status')
  const say = (text, kind) => {
    note.textContent = text
    note.dataset.kind = kind
  }
  const show = () => {
    toggle.checked = polaris.state().on
    word.textContent = t(toggle.checked ? 'hotkey-settings.polaris.on' : 'hotkey-settings.polaris.off')
  }
  const stopped = () => {
    const { stopped: halted, readOnly } = polaris.state()
    const why = halted ?? readOnly // 止まっているか、見るだけの理由
    if (why) say(t(why.key, why.params), 'warn')
    return Boolean(why)
  }
  toggle.addEventListener('change', async () => {
    const on = toggle.checked
    toggle.disabled = true
    let result
    try {
      result = await polaris.save(on)
    } finally {
      toggle.disabled = false
    }
    show()
    onChange()
    toggle.focus()
    if (!result.ok) return say(t('hotkey-settings.notSaved', { reason: result.why }), 'error')
    if (stopped()) return
    if (result.left) return say(t(on ? 'hotkey-settings.polaris.leftOn' : 'hotkey-settings.polaris.leftOff', result.left), 'warn')
    // 今日のノートの場所が2つに分かれていると、開こうとしても作れない。先に直してもらう。
    if (on && polaris.state().problem?.params.theirs) return say(t('hotkey-settings.polaris.savedOnSplit'), 'warn')
    say(t(on ? 'hotkey-settings.polaris.savedOn' : hasRoot() ? 'hotkey-settings.polaris.savedOff' : 'hotkey-settings.polaris.savedOffUnset'), 'ok')
  })
  show()
  stopped()
  box.append(title, label, hint(t('hotkey-settings.polaris.hint')), note)
  return box
}

// 置き場の欄の説明。デイリーノートの場所は置き方（0.1.14）に合わせる。flat 以外は既定の形（年/Daily/月/日付.md）。
export function periodicHint(layout) {
  return t(layout === 'flat' ? 'hotkey-settings.periodic.hintFlat' : 'hotkey-settings.periodic.hint')
}

// Claude に頼める設定の例（0.1.15。A-004 proposals.md の8）。見た目と Vault の設定は、この画面ではなく Claude のツールで変えるため。
// hasRoot：デイリーノートの置き場が決まっているか。置き方とテンプレートは置き場が要るので、決まっていなければ出さない。
// 置き場そのものの例は出さない（同じ画面の「デイリーノートの置き場」の欄で選べるので。0.1.15、A-004 本人の決定）。
export function askExamples(hasRoot) {
  const keys = ['color', 'fontSize', 'attachments', 'unlisted', ...(hasRoot ? ['dailyLayout', 'template'] : [])]
  return keys.map((key) => t(`hotkey-settings.ask.${key}`))
}

// 例を押すと、pick(文) を呼ぶ（画面を閉じて、エディターのチャット欄に入れる。送りはしない）。
function askSection(hasRoot, pick) {
  const box = document.createElement('section')
  box.className = 'settings-section settings-ask'
  const list = document.createElement('div')
  list.className = 'settings-ask-list'
  for (const text of askExamples(hasRoot)) list.append(button(text, () => pick(text), 'settings-ask-example'))
  box.append(heading(t('hotkey-settings.ask')), hint(t('hotkey-settings.ask.hint')), list)
  return box
}

// 初期設定のコマンドの案内（A-004 log-030。帯やチャットでは知らせず、ここにだけ書く）。
function setupSection() {
  const box = document.createElement('section')
  box.className = 'settings-section settings-setup'
  const text = hint(t('hotkey-settings.setup.text'))
  box.append(heading(t('hotkey-settings.setup')), text)
  return box
}

// polaris は上の polarisSection の形か null（欄を出さない）。
// 画面を開く。current() は { keys: コマンド → キーの Map, marks: コマンド → 印（hotkeys.mjs の hotkeyMarks）, written: hotkeys.mjs の writtenHotkeys }、check(id, key) と change(id, key) は main.mjs の checkHotkey と changeHotkey。
// language は上の languageSection の形（main.mjs の language）。noteWidth は上の noteWidthSection の形。periodic は上の periodicSection の形。
// updates は上の updateSection の形で、返り値の refreshUpdates() がその欄を描き直す。close() は画面を閉じる。
// 返り値の refresh() は、ほかから（右の枠、settings.json の読み直し）キーが変わったときに一覧を描き直す。onClose は閉じたときに呼ぶ。
// ask(文) は、Claude に頼める設定の例を押したときに、画面を閉じたあとで呼ぶ（main.mjs がエディターのチャット欄に入れる）。
export function openHotkeySettings({ current, check, change, mac, language, updates, noteWidth, periodic, polaris = null, ask, onClose }) {
  const dialog = document.createElement('dialog')
  dialog.className = 'note-ask hotkey-settings'
  dialog.setAttribute('aria-label', t('hotkey-settings.title'))
  const title = document.createElement('p')
  title.className = 'dialog-title'
  title.textContent = t('hotkey-settings.title')
  const message = document.createElement('p')
  message.className = 'hotkey-message'
  message.setAttribute('role', 'status')
  const list = document.createElement('div')
  list.className = 'hotkey-list'
  const foot = document.createElement('p')
  foot.className = 'hotkey-foot'
  foot.textContent = t('hotkey-settings.footnote')
  // キーの欄。全部を既定に戻すボタンは、キーの欄の見出しの横に置く（言語の欄のボタンと受け取られないように。0.1.9）。
  const resetAll = button(t('hotkey-settings.resetAll'), () => run(null, null))
  resetAll.dataset.role = 'reset-all'
  const keysHead = document.createElement('div')
  keysHead.className = 'settings-keys-head'
  keysHead.append(heading(t('hotkey-settings.keys')), resetAll)
  const summary = document.createElement('p')
  summary.className = 'hotkey-summary'
  const keysBox = document.createElement('section')
  keysBox.className = 'settings-section settings-keys'
  keysBox.append(keysHead, summary, message, list, foot)
  const box = document.createElement('div')
  box.className = 'dialog-actions'
  box.append(button(t('hotkey-settings.close'), () => dialog.close(), 'primary'))
  const pick = (text) => {
    dialog.close()
    ask?.(text)
  }
  const updating = updateSection(updates)
  // 連動しているあいだは、NoteDock の置き方とテンプレートを使わないので、その2つの例も出さない。
  const askBox = () => askSection(Boolean(periodic.current()) && !periodic.linked?.(), pick)
  const placing = periodicSection(periodic)
  let asking = askBox()
  const linking = polaris ? [polarisSection(polaris, () => Boolean(periodic.current()), () => {
    placing.refresh()
    const next = askBox()
    asking.replaceWith(next)
    asking = next
  })] : []
  dialog.append(title, languageSection(language), updating.box, noteWidthSection(noteWidth), placing.box, ...linking, keysBox, asking, setupSection(), box)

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
    const { keys, marks, written } = current()
    const resets = resetTargets(keys, written)
    const noted = settingsNoteRows(keys, marks, written)
    summary.textContent = duplicateSummary(marks)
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
        // 既定のままで settings.json にも書いていない行は「既定に戻す」を押せないので隠す。場所は残して、「変える」の位置を行ごとにそろえる（0.1.9）。
        const reset = button(t('hotkey-settings.reset'), () => run(command.id, null))
        reset.dataset.role = 'reset'
        if (!resets.rows.has(command.id)) {
          reset.disabled = true
          reset.classList.add('unused')
        }
        row.append(name, now, pick, reset)
        // 「既定に戻す」が押せる理由。名前の長い行でもキーの列を広げないよう、印の文と同じく行の下の段に出す。
        if (noted.has(command.id)) {
          const where = document.createElement('p')
          where.className = 'hotkey-note'
          where.textContent = t('hotkey-settings.inSettings')
          row.append(where)
        }
        // 開いた時点から、ほかとぶつかるキーと、届かないと分かっているキーに印を出す（0.1.9）。
        const mark = marks?.get(command.id)
        if (mark) {
          row.dataset.mark = mark.kind
          // 赤くするのは、いま使っているキーが重複しているときだけ。settings.json のキーを使わずに既定にしたときは、既定のキーは重複していない。
          if (mark.kind === 'conflict' && !mark.fromSettings) row.dataset.dup = 'current'
          const line = document.createElement('p')
          line.className = 'hotkey-mark'
          line.dataset.kind = mark.kind
          const badge = document.createElement('strong')
          badge.textContent = t(mark.kind === 'conflict' ? 'hotkey-settings.mark.conflict' : 'hotkey-settings.mark.unreachable')
          line.append(badge, ' ', mark.text)
          row.append(line)
        }
        return row
      }),
    )
    resetAll.hidden = !resets.all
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
  return { refresh: draw, refreshUpdates: updating.refresh, close: () => dialog.close() }
}
