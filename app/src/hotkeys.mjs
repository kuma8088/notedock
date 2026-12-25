// キーの割り当て（0.1.8、BL-044。本人の決定 A-004 log-022）。DOM の document には触れない（札を書き換える関数だけ、渡された root を触る）。
// 置き場は Vault ごとの settings.json の hotkeys（{ "checklist": "Mod-Shift-l" } の形。キーはコマンドの名前、値は CodeMirror の書き方のキー）。
// 書いてあるのは既定から変えたものだけ。消すと既定に戻る。画面（main.mjs）とサーバー（vault-settings.mjs、app.mjs）の両方で使う。
//
// キーの書き方：修飾キーは Mod（Mac は Cmd、Windows は Ctrl）・Alt（Mac は Option）・Shift だけで、Mod か Alt のどちらかが要る
// （どちらもないと、文字を打てなくなるため）。並びは Mod、Alt、Shift の順にそろえ、英字は小文字にする（Mod-T は Mod-Shift-t と同じ）。
// 最後のキーは、英字・数字・US 配列の記号（CodeMirror が Shift や Option を押したときにも見る、もとのキー）・Enter・F1〜F12。
// 画面の文字（コマンドの名前、理由の文）は i18n/hotkeys.mjs の表にある。言語が決まってから引くよう、label と text は getter にしている。
import { t } from './i18n/index.mjs'

// 変えられるコマンド。並びは画面の一覧の順。key は既定のキー（0.1.7 までの editorKeys と同じ）。
// 保存（Mod-s）と検索（Mod-Alt-f）は、プロパティ欄の入力欄でも同じキーを直に見ている（widgets.mjs の isSaveKey・isSearchKey）ので、変えられるものに入れない。
// label は表（hotkeys.command.<id>）から引く。
const command = (id, key) => ({ id, key, get label() { return t(`hotkeys.command.${id}`) } })
export const HOTKEY_COMMANDS = [
  command('bold', 'Mod-b'),
  command('italic', 'Mod-i'),
  command('link', 'Mod-k'),
  command('checklist', 'Mod-l'),
  command('comment', 'Mod-/'),
  command('deleteLine', 'Mod-d'),
  command('followLink', 'Alt-Enter'),
  command('selectNext', 'Mod-Alt-x'),
  command('htmlComment', 'Mod-Alt-/'),
  command('table', 'Mod-Shift-t'),
  command('makeTask', 'Mod-Alt-t'),
  command('addProperty', 'Mod-;'),
  command('foldAll', 'Mod-Alt-['),
  command('unfoldAll', 'Mod-Alt-]'),
]

const COMMANDS = new Map(HOTKEY_COMMANDS.map((command) => [command.id, command]))

// 変えられないキー（エディターのキーの表の外で受けているものと、保存・検索・取り消しなど）。どのコマンドにも選ばせない。
// ノートを探す（main.mjs）は Cmd・Ctrl に O が付けば Alt や Shift があっても動くので、全部の組み合わせを並べる。
// label は表（hotkeys.fixed.<action>）から引く。
const fixed = (key, action) => ({ key, action, get label() { return t(`hotkeys.fixed.${action}`) } })
export const FIXED_KEYS = [
  fixed('Mod-s', 'save'),
  fixed('Mod-f', 'search'),
  fixed('Mod-Alt-f', 'search'),
  fixed('Mod-o', 'findNote'),
  fixed('Mod-Shift-o', 'findNote'),
  fixed('Mod-Alt-o', 'findNote'),
  fixed('Mod-Alt-Shift-o', 'findNote'),
  fixed('Mod-e', 'focusBody'),
  fixed('Mod-z', 'undo'),
  fixed('Mod-Shift-z', 'redo'),
  fixed('Mod-y', 'redo'),
  fixed('Mod-a', 'selectAll'),
  fixed('Mod-c', 'copy'),
  fixed('Mod-x', 'cut'),
  fixed('Mod-v', 'paste'),
]

// 押しても NoteDock まで届かないと分かっているキー。選べるが、選ぶと知らせる。
// mac: true は Mac だけ。Claude アプリの3つ（Mod-l、Mod-Alt-x、Mod-Alt-/）は、0.1.7 を本人の Mac で確かめて届かなかったもの（2026-12-06）。
// Windows の Claude アプリでは、Ctrl+L だけが届かず、Ctrl+Alt+X と Ctrl+Alt+/ は届いた（0.1.19、2026-12-13）。
// browser は、Chrome や Claude アプリがタブや窓を閉じる・開く、読み込み直すのに使い、ページから止められないことがあるキー（0.1.8 のレビューの D）。
// Windows の Ctrl+Q は Chrome が使わないので、Cmd+Q だけにする。
// reason は表の hotkeys.unreachable.<reason>（{key} にキーの名前を入れた1つの文）。
export const UNREACHABLE_KEYS = [
  { key: 'Mod-l', reason: 'urlBar' },
  { key: 'Mod-Alt-x', reason: 'panel', mac: true },
  { key: 'Mod-Alt-/', reason: 'panel', mac: true },
  { key: 'Mod-Alt-d', reason: 'dock', mac: true },
  { key: 'Mod-w', reason: 'browser' },
  { key: 'Mod-t', reason: 'browser' },
  { key: 'Mod-n', reason: 'browser' },
  { key: 'Mod-r', reason: 'browser' },
  { key: 'Mod-Shift-w', reason: 'browser' },
  { key: 'Mod-Shift-t', reason: 'browser' },
  { key: 'Mod-Shift-n', reason: 'browser' },
  { key: 'Mod-q', reason: 'browser', mac: true },
]

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const SYMBOLS = new Set(['-', '=', '[', ']', '\\', ';', "'", ',', '.', '/', '`'])
const NAMED = new Set(['Enter', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)])
const MODIFIERS = { mod: 'Mod', alt: 'Alt', shift: 'Shift' }

// settings.json に書くキーを、決まった書き方にする。使えないキーなら null。
export function normalizeHotkey(raw) {
  if (typeof raw !== 'string' || !raw) return null
  // 最後の - はキーの名前（Mod-- は Mod と -）。CodeMirror の読み方と同じ。
  const parts = raw.split(/-(?!$)/)
  let name = parts.pop()
  const mods = new Set()
  for (const part of parts) {
    const mod = MODIFIERS[part.toLowerCase()]
    if (!mod || mods.has(mod)) return null
    mods.add(mod)
  }
  if (/^[A-Z]$/.test(name)) {
    name = name.toLowerCase()
    mods.add('Shift')
  }
  const known = /^[a-z0-9]$/.test(name) || SYMBOLS.has(name) || NAMED.has(name)
  if (!known || (!mods.has('Mod') && !mods.has('Alt'))) return null
  return [...['Mod', 'Alt', 'Shift'].filter((mod) => mods.has(mod)), name].join('-')
}

// CodeMirror のキーの表（defaultKeymap など）の1つの割り当てを、この OS で押すキーにして、上の書き方にそろえる。
// Mac の Ctrl、Windows の Meta（Windows キー）は、ここで選べるキーに出てこないので null にする。
function platformKey(name, mac) {
  const parts = name.split(/-(?!$)/)
  let key = parts.pop()
  const mods = new Set()
  for (const part of parts) {
    const low = part.toLowerCase()
    if (low === 'mod') mods.add('Mod')
    else if (low === 'alt' || low === 'a') mods.add('Alt')
    else if (low === 'shift' || low === 's') mods.add('Shift')
    else if (low === 'cmd' || low === 'meta' || low === 'm') {
      if (!mac) return null
      mods.add('Mod')
    } else if (low === 'ctrl' || low === 'control' || low === 'c') {
      if (mac) return null
      mods.add('Mod')
    } else return null
  }
  if (/^[A-Z]$/.test(key)) {
    key = key.toLowerCase()
    mods.add('Shift')
  }
  return [...['Mod', 'Alt', 'Shift'].filter((mod) => mods.has(mod)), key].join('-')
}

// CodeMirror のキーの表（配列をいくつか）から、この OS で働くキーの一覧を作る（ぶつかりを調べるため）。
// 変えられるコマンドの既定のキーは入れない（NoteDock がわざと上書きしているキー。Mod-d、Mod-/ など）。
export function builtinKeys(keymaps, mac) {
  const owned = new Set(HOTKEY_COMMANDS.map((command) => command.key))
  const keys = new Set()
  for (const map of keymaps) {
    for (const binding of map) {
      const name = (mac ? binding.mac : binding.win) ?? binding.key
      if (typeof name !== 'string') continue
      const key = platformKey(name, mac)
      if (!key) continue
      const all = binding.shift && !key.includes('Shift-') ? [key, platformKey(`Shift-${name}`, mac)] : [key]
      for (const one of all) if (one && !owned.has(one)) keys.add(one)
    }
  }
  return keys
}

// settings.json の hotkeys（なければ undefined）の形を確かめる。errors に理由を足す。ぶつかりはここでは見ない
// （OS で変わるので、画面が resolveHotkeys で見る）。
export function checkHotkeys(value, errors) {
  if (value === undefined) return
  if (!isPlainObject(value)) {
    errors.push(t('hotkeys.error.notObject'))
    return
  }
  for (const [id, raw] of Object.entries(value)) {
    const command = COMMANDS.get(id)
    if (!command) errors.push(t('hotkeys.error.unknownCommand', { id }))
    else if (!normalizeHotkey(raw)) errors.push(t('hotkeys.error.unreadable', { id, label: command.label, raw: String(raw) }))
  }
}

// ぶつかる相手の名前。なければ null。keys はコマンド → 今のキーの Map。
function clashOf(id, key, keys, builtins) {
  const fixed = FIXED_KEYS.find((item) => item.key === key)
  if (fixed) return fixed.label
  for (const command of HOTKEY_COMMANDS) if (command.id !== id && keys.get(command.id) === key) return command.label
  if (builtins?.has(key)) return t('hotkeys.builtin')
  return null
}

// 画面の読み取り（keyFromEvent）が断る組み合わせ。Mac の Option と文字のキーだけ（文字の入力になる）は 'option'、
// Windows の Ctrl+Alt+Shift と文字のキー（AltGr とみなされて届かない）は 'altgr'、ほかは null。key は normalizeHotkey の書き方。
function platformTrouble(key, mac) {
  const parts = key.split(/-(?!$)/)
  if (parts.pop().length !== 1) return null
  if (mac && parts.includes('Alt') && !parts.includes('Mod')) return 'option'
  if (!mac && parts.includes('Mod') && parts.includes('Alt') && parts.includes('Shift')) return 'altgr'
  return null
}

// settings.json の hotkeys から、使うキーを決める。返り値は { keys: コマンド → キーの Map（全部のコマンド）, errors, clashes }。
// clashes は、ほかとぶつかったので既定に戻したコマンド → { key: 書いてあったキーの名前, other: ぶつかった相手の名前 }（設定画面の印。0.1.9）。
// 使えない項目（知らないコマンド、読めないキー、この OS で動かない組み合わせ、ほかとぶつかるキー）は使わずに、そのコマンドは既定のキーにし、errors に理由を足す。
// ぶつかったときは、settings.json で後ろに書いたほうを既定に戻す（戻したことで新しくぶつかれば、それも戻す）。
// builtins は builtinKeys の返り値（なければ、変えられないキーとほかのコマンドとだけ比べる）。
export function resolveHotkeys(value, { mac = true, builtins = null } = {}) {
  const errors = []
  const clashes = new Map()
  const keys = new Map(HOTKEY_COMMANDS.map((command) => [command.id, command.key]))
  if (value === undefined) return { keys, errors, clashes }
  if (!isPlainObject(value)) {
    errors.push(t('hotkeys.error.notObject'))
    return { keys, errors, clashes }
  }
  const changed = []
  for (const [id, raw] of Object.entries(value)) {
    const command = COMMANDS.get(id)
    const key = command ? normalizeHotkey(raw) : null
    if (!command) errors.push(t('hotkeys.error.unknownCommand', { id }))
    else if (!key) errors.push(t('hotkeys.error.unreadable', { id, label: command.label, raw: String(raw) }))
    else if (platformTrouble(key, mac)) {
      const name = platformTrouble(key, mac) === 'option' ? 'hotkeys.error.optionOnly' : 'hotkeys.error.ctrlAltShift'
      errors.push(t(name, { id, label: command.label, key: hotkeyLabel(key, mac), base: hotkeyLabel(command.key, mac) }))
    } else {
      keys.set(id, key)
      changed.push(id)
    }
  }
  for (;;) {
    const at = changed.findLastIndex((id) => clashOf(id, keys.get(id), keys, builtins))
    if (at < 0) break
    const id = changed[at]
    const command = COMMANDS.get(id)
    const other = clashOf(id, keys.get(id), keys, builtins)
    errors.push(t('hotkeys.error.clash', { id, label: command.label, key: hotkeyLabel(keys.get(id), mac), other, base: hotkeyLabel(command.key, mac) }))
    clashes.set(id, { key: hotkeyLabel(keys.get(id), mac), other })
    keys.set(id, command.key)
    changed.splice(at, 1)
  }
  return { keys, errors, clashes }
}

// 設定画面を開いた時点で行に付ける印（0.1.9。本人「キーが重複してたら重複してるって最初からわかるようにして。」）。
// keys は今のキー、clashes は resolveHotkeys の clashes。返り値：コマンド → { kind: 'conflict' | 'unreachable', text, fromSettings }（印がない行は入れない）。
// fromSettings は、settings.json に書いたキーがぶつかったので使わず、既定のキーにした印（いま使っているキーは重複していない）。
// 届かないキーは UNREACHABLE_KEYS（確かめた記録）から取る。既定のキーでも印が付く。
export function hotkeyMarks(keys, clashes, { mac = true, builtins = null } = {}) {
  const marks = new Map()
  for (const command of HOTKEY_COMMANDS) {
    const clash = clashes?.get(command.id)
    if (clash) {
      marks.set(command.id, { kind: 'conflict', fromSettings: true, text: t('hotkeys.mark.clash', { ...clash, current: hotkeyLabel(command.key, mac) }) })
      continue
    }
    const problem = hotkeyProblem(keys, command.id, keys.get(command.id) ?? command.key, { mac, builtins })
    if (problem?.kind === 'conflict' || problem?.kind === 'unreachable') marks.set(command.id, { kind: problem.kind, text: problem.text })
  }
  return marks
}

// settings.json の hotkeys に書いてあるもの（設定画面の「既定に戻す」のボタンを出すか。0.1.9）。ids は書いてある、知っているコマンドの名前。
// any は hotkeys に何か書いてあるか（知らないコマンドや、オブジェクトでない壊れた形も、全部を既定に戻すボタンで消せるように true）。
export function writtenHotkeys(value) {
  if (value === undefined) return { ids: new Set(), any: false }
  if (!isPlainObject(value)) return { ids: new Set(), any: true }
  return { ids: new Set(Object.keys(value).filter((id) => COMMANDS.has(id))), any: Object.keys(value).length > 0 }
}

// 画面から1つのコマンドに key を選んだときに、選べるかを調べる。keys は今のキー（resolveHotkeys の keys）。
// raw が null なら、そのコマンドを既定のキーに戻すとき（既定のキーをほかのコマンドに移していれば、ぶつかる）。
// 返り値：null（問題なし）、{ kind: 'invalid', text }（使えない）、{ kind: 'conflict', text, with, key }（ぶつかるので保存しない）、
// { kind: 'unreachable', text, key }（保存はできるが、届かないと知らせる）。今と同じキーを選んだときも、届かなければ知らせる。
// text は今の言語の、句点まである1つの文。key は画面に出すキーの名前。画面はこれを部品にせず、文の前後に別の文を並べる。
export function hotkeyProblem(keys, id, raw, { mac = true, builtins = null } = {}) {
  if (!COMMANDS.has(id)) return { kind: 'invalid', text: t('hotkeys.problem.unknownCommand', { id }) }
  const key = raw === null ? COMMANDS.get(id).key : normalizeHotkey(raw)
  if (!key) return { kind: 'invalid', text: t('hotkeys.problem.badKey') }
  const label = hotkeyLabel(key, mac)
  const other = clashOf(id, key, keys, builtins)
  if (other) return { kind: 'conflict', with: other, key: label, text: t('hotkeys.problem.conflict', { key: label, other }) }
  const far = UNREACHABLE_KEYS.find((item) => item.key === key && (mac || !item.mac))
  if (far) return { kind: 'unreachable', key: label, text: t(`hotkeys.unreachable.${far.reason}`, { key: label }) }
  return null
}

// 押したキー（keydown のイベント）を、上の書き方のキーにする（設定画面でキーを読み取るとき）。
// CodeMirror は Cmd・Ctrl・Alt を押したとき、event.key が合わなければ keyCode から引いたもとのキー（US 配列。w3c-keyname の base）でも照合する。
// event.key は Option や Shift で別の文字（∆、! など）になるので、同じ keyCode の表から名前を作る。
// 返り値：null（修飾キーだけ、変換中。続きを待つ）、{ cancel: true }（Esc だけ）、{ key }（修飾キーが足りないときもそのまま返し、hotkeyProblem が断る）、
// { error: 'key' }（選べないキー。Mac の Ctrl、Windows の Windows キーも）、
// { error: 'option' }（Mac で Option と文字のキーだけ。文字の入力になり、CodeMirror はもとのキーで引き直さないので、保存しても動かない）、
// { error: 'altgr' }（Windows で Ctrl と Alt と Shift に文字のキー。CodeMirror は Ctrl+Alt を AltGr とみなして引き直さず、event.key は J や ! なので合わない）。
const KEY_CODES = new Map([
  ...Array.from({ length: 26 }, (_, i) => [65 + i, String.fromCharCode(97 + i)]),
  ...Array.from({ length: 10 }, (_, i) => [48 + i, String(i)]),
  ...Array.from({ length: 12 }, (_, i) => [112 + i, `F${i + 1}`]),
  [13, 'Enter'], [59, ';'], [61, '='], [173, '-'], [186, ';'], [187, '='], [188, ','], [189, '-'], [190, '.'], [191, '/'], [192, '`'], [219, '['], [220, '\\'], [221, ']'], [222, "'"],
])
const MODIFIER_NAMES = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'Fn', 'OS'])

export function keyFromEvent(event, mac = true) {
  if (event.isComposing || event.keyCode === 229 || MODIFIER_NAMES.has(event.key)) return null
  const other = mac ? event.ctrlKey : event.metaKey
  const mod = mac ? event.metaKey : event.ctrlKey
  if (event.key === 'Escape' && !mod && !other && !event.altKey && !event.shiftKey) return { cancel: true }
  const name = KEY_CODES.get(event.keyCode)
  if (!name || other) return { error: 'key' }
  if (mac && event.altKey && !mod && name.length === 1) return { error: 'option' }
  if (!mac && event.altKey && mod && event.shiftKey && name.length === 1) return { error: 'altgr' }
  return { key: [mod && 'Mod', event.altKey && 'Alt', event.shiftKey && 'Shift', name].filter(Boolean).join('-') }
}

// 画面に出すキーの名前。Mac は Cmd・Option、Windows は Ctrl・Alt。英字は大文字。
export function hotkeyLabel(key, mac = true) {
  const parts = key.split(/-(?!$)/)
  const name = parts.pop()
  const words = { Mod: mac ? 'Cmd' : 'Ctrl', Alt: mac ? 'Option' : 'Alt', Shift: 'Shift' }
  return [...parts.map((mod) => words[mod] ?? mod), name.length === 1 ? name.toUpperCase() : name].join('+')
}

// 2つの表（コマンド → キー）の中身が同じか（同じなら、エディターと札を作り直さない）。
export function sameHotkeys(a, b) {
  if (a === b) return true
  if (!a || !b || a.size !== b.size) return false
  for (const [id, key] of a) if (b.get(id) !== key) return false
  return true
}

// キーのほかに設定画面に出すもの（ぶつかって既定に戻した行と、settings.json に書いてあるもの）が同じか（0.1.9 のレビュー）。
// a と b は resolveHotkeys の返り値に written（writtenHotkeys）を足したもの。同じなら、読み直しのたびに一覧を描き直さない（行のボタンのフォーカスが外れるため）。
export function sameHotkeyMarks(a, b) {
  const clashes = (state) => JSON.stringify([...(state.clashes ?? new Map())])
  const written = (state) => JSON.stringify([state.written.any, ...state.written.ids])
  return clashes(a) === clashes(b) && written(a) === written(b)
}

// 1つのコマンドのキーだけを変えた hotkeys を作る（PUT /api/settings の hotkey）。key が null なら消す（既定に戻す）。
// 既定と同じキーを選んだときも消す（settings.json には変えたものだけを残す）。代入は __proto__ で壊れるので entries から組み直す。
export function withHotkey(hotkeys, id, key) {
  const entries = Object.entries(isPlainObject(hotkeys) ? hotkeys : {}).filter(([other]) => other !== id)
  if (key !== null && COMMANDS.get(id)?.key !== key) entries.push([id, key])
  return Object.fromEntries(entries)
}

// 1つのコマンドのキーを保存する（key が null なら既定に戻す。id が null なら全部を既定に戻す）。request は main.mjs の request と同じ形。
// 保存できたかは返事の中身で見る（返事の settings.hotkeys が頼んだとおりか）。返り値：{ ok: true, hotkeys } か { ok: false, why }。
export async function saveHotkey(request, id, key) {
  const body = id === null ? { hotkeys: null } : { hotkey: { command: id, key } }
  let result = null
  try {
    result = await request('/api/settings', { method: 'PUT', body: JSON.stringify(body) })
  } catch {
    result = null
  }
  const settings = result?.ok && isPlainObject(result.data?.settings) ? result.data.settings : null
  const saved = settings?.hotkeys
  // 既定と同じキーを選んだときと、既定に戻したときは、settings.json に書かれていないのが正しい。
  const want = key !== null && COMMANDS.get(id)?.key !== normalizeHotkey(key) ? normalizeHotkey(key) : undefined
  const done = settings && (id === null ? saved === undefined : (isPlainObject(saved) ? saved[id] : undefined) === want)
  if (done) return { ok: true, hotkeys: saved }
  const errors = Array.isArray(result?.data?.errors) ? result.data.errors.filter((e) => typeof e === 'string' && e) : []
  const why = errors.length ? errors.join('\n') : result ? t('hotkeys.save.refused', { status: result.status }) : t('hotkeys.save.offline')
  return { ok: false, why }
}

// ボタン（data-hotkey にコマンドの名前を書いたもの）の data-hint のキーを、今のキーにする。
// 「太字（Cmd+B）」「Bold (Cmd+B)」の括弧の中だけを書き換える。括弧の前の文字は、初めて書き換えるときに data-hint-base に覚える。
// 括弧の付け方は言語で違うので、表の hotkeys.hint で組む。
export function applyHotkeyHints(root, keys, mac = true) {
  for (const el of root.querySelectorAll('[data-hotkey]')) {
    const key = keys.get(el.dataset.hotkey)
    if (!key) continue
    if (el.dataset.hintBase === undefined) el.dataset.hintBase = (el.dataset.hint ?? '').replace(/(?:（[^（）]*）| \([^()]*\))$/, '')
    el.dataset.hint = t('hotkeys.hint', { text: el.dataset.hintBase, key: hotkeyLabel(key, mac) })
  }
}
