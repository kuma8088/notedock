// キーの割り当て（0.1.8、BL-044。本人の決定 A-004 log-022）。DOM の document には触れない（札を書き換える関数だけ、渡された root を触る）。
// 置き場は Vault ごとの settings.json の hotkeys（{ "checklist": "Mod-Shift-l" } の形。キーはコマンドの名前、値は CodeMirror の書き方のキー）。
// 書いてあるのは既定から変えたものだけ。消すと既定に戻る。画面（main.mjs）とサーバー（vault-settings.mjs、app.mjs）の両方で使う。
//
// キーの書き方：修飾キーは Mod（Mac は Cmd、Windows は Ctrl）・Alt（Mac は Option）・Shift だけで、Mod か Alt のどちらかが要る
// （どちらもないと、文字を打てなくなるため）。並びは Mod、Alt、Shift の順にそろえ、英字は小文字にする（Mod-T は Mod-Shift-t と同じ）。
// 最後のキーは、英字・数字・US 配列の記号（CodeMirror が Shift や Option を押したときにも見る、もとのキー）・Enter・F1〜F12。

// 変えられるコマンド。並びは画面の一覧の順。key は既定のキー（0.1.7 までの editorKeys と同じ）。
// 保存（Mod-s）と検索（Mod-Alt-f）は、プロパティ欄の入力欄でも同じキーを直に見ている（widgets.mjs の isSaveKey・isSearchKey）ので、変えられるものに入れない。
export const HOTKEY_COMMANDS = [
  { id: 'bold', label: '太字', key: 'Mod-b' },
  { id: 'italic', label: '斜体', key: 'Mod-i' },
  { id: 'link', label: 'リンク', key: 'Mod-k' },
  { id: 'checklist', label: 'チェック項目', key: 'Mod-l' },
  { id: 'comment', label: 'コメント（%%）にする・外す', key: 'Mod-/' },
  { id: 'deleteLine', label: '行を消す', key: 'Mod-d' },
  { id: 'followLink', label: 'カーソルのリンクを開く', key: 'Alt-Enter' },
  { id: 'selectNext', label: '同じ語を次々に選ぶ', key: 'Mod-Alt-x' },
  { id: 'htmlComment', label: 'HTML のコメントにする・外す', key: 'Mod-Alt-/' },
  { id: 'table', label: '表を入れる', key: 'Mod-Shift-t' },
  { id: 'makeTask', label: 'カーソルの行をタスクにする', key: 'Mod-Alt-t' },
  { id: 'addProperty', label: 'プロパティを足す', key: 'Mod-;' },
  { id: 'foldAll', label: '全部たたむ', key: 'Mod-Alt-[' },
  { id: 'unfoldAll', label: '全部ひらく', key: 'Mod-Alt-]' },
]

const COMMANDS = new Map(HOTKEY_COMMANDS.map((command) => [command.id, command]))

// 変えられないキー（エディターのキーの表の外で受けているものと、保存・検索・取り消しなど）。どのコマンドにも選ばせない。
// ノートを探す（main.mjs）は Cmd・Ctrl に O が付けば Alt や Shift があっても動くので、全部の組み合わせを並べる。
export const FIXED_KEYS = [
  { key: 'Mod-s', label: '保存' },
  { key: 'Mod-f', label: '検索' },
  { key: 'Mod-Alt-f', label: '検索' },
  { key: 'Mod-o', label: 'ノートを探す' },
  { key: 'Mod-Shift-o', label: 'ノートを探す' },
  { key: 'Mod-Alt-o', label: 'ノートを探す' },
  { key: 'Mod-Alt-Shift-o', label: 'ノートを探す' },
  { key: 'Mod-e', label: '本文へ移る' },
  { key: 'Mod-z', label: '元に戻す' },
  { key: 'Mod-Shift-z', label: 'やり直す' },
  { key: 'Mod-y', label: 'やり直す' },
  { key: 'Mod-a', label: 'すべて選ぶ' },
  { key: 'Mod-c', label: 'コピー' },
  { key: 'Mod-x', label: '切り取り' },
  { key: 'Mod-v', label: '貼り付け' },
]

// 押しても NoteDock まで届かないと分かっているキー。選べるが、選ぶと知らせる。
// mac: true は Mac だけ。Claude アプリの3つは、0.1.7 を本人の Mac で確かめて届かなかったもの（2026-12-06）。
export const UNREACHABLE_KEYS = [
  { key: 'Mod-l', text: 'Claude アプリのパネルでは、URL の欄が選ばれて NoteDock まで届きません' },
  { key: 'Mod-Alt-x', text: 'Claude アプリのパネルでは NoteDock まで届きません' },
  { key: 'Mod-Alt-/', text: 'Claude アプリのパネルでは NoteDock まで届きません' },
  { key: 'Mod-Alt-d', text: 'Mac では Dock を出す・隠すキーなので、NoteDock まで届きません', mac: true },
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
    errors.push('hotkeysがオブジェクトではありません')
    return
  }
  for (const [id, raw] of Object.entries(value)) {
    const command = COMMANDS.get(id)
    if (!command) errors.push(`hotkeysに知らないコマンドがあります：${id}`)
    else if (!normalizeHotkey(raw)) errors.push(`hotkeysの${id}（${command.label}）のキーが読めません：${String(raw)}`)
  }
}

// ぶつかる相手の名前。なければ null。keys はコマンド → 今のキーの Map。
function clashOf(id, key, keys, builtins) {
  const fixed = FIXED_KEYS.find((item) => item.key === key)
  if (fixed) return fixed.label
  for (const command of HOTKEY_COMMANDS) if (command.id !== id && keys.get(command.id) === key) return command.label
  if (builtins?.has(key)) return 'エディターに最初からある操作'
  return null
}

// settings.json の hotkeys から、使うキーを決める。返り値は { keys: コマンド → キーの Map（全部のコマンド）, errors }。
// 使えない項目（知らないコマンド、読めないキー、ほかとぶつかるキー）は使わずに、そのコマンドは既定のキーにし、errors に理由を足す。
// ぶつかったときは、settings.json で後ろに書いたほうを既定に戻す（戻したことで新しくぶつかれば、それも戻す）。
// builtins は builtinKeys の返り値（なければ、変えられないキーとほかのコマンドとだけ比べる）。
export function resolveHotkeys(value, { mac = true, builtins = null } = {}) {
  const errors = []
  const keys = new Map(HOTKEY_COMMANDS.map((command) => [command.id, command.key]))
  if (value === undefined) return { keys, errors }
  if (!isPlainObject(value)) {
    errors.push('hotkeysがオブジェクトではありません')
    return { keys, errors }
  }
  const changed = []
  for (const [id, raw] of Object.entries(value)) {
    const command = COMMANDS.get(id)
    const key = command ? normalizeHotkey(raw) : null
    if (!command) errors.push(`hotkeysに知らないコマンドがあります：${id}`)
    else if (!key) errors.push(`hotkeysの${id}（${command.label}）のキーが読めません：${String(raw)}`)
    else {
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
    errors.push(`hotkeysの${id}（${command.label}）のキー（${hotkeyLabel(keys.get(id), mac)}）は「${other}」とぶつかるので、既定のキー（${hotkeyLabel(command.key, mac)}）にしました`)
    keys.set(id, command.key)
    changed.splice(at, 1)
  }
  return { keys, errors }
}

// 画面から1つのコマンドに key を選んだときに、選べるかを調べる。keys は今のキー（resolveHotkeys の keys）。
// raw が null なら、そのコマンドを既定のキーに戻すとき（既定のキーをほかのコマンドに移していれば、ぶつかる）。
// 返り値：null（問題なし）、{ kind: 'invalid', text }（使えない）、{ kind: 'conflict', text, with }（ぶつかるので保存しない）、
// { kind: 'unreachable', text }（保存はできるが、届かないと知らせる）。今と同じキーを選んだときも、届かなければ知らせる。
export function hotkeyProblem(keys, id, raw, { mac = true, builtins = null } = {}) {
  if (!COMMANDS.has(id)) return { kind: 'invalid', text: `知らないコマンドです：${id}` }
  const key = raw === null ? COMMANDS.get(id).key : normalizeHotkey(raw)
  if (!key) return { kind: 'invalid', text: 'このキーは使えません。Cmd（Windows は Ctrl）か Option（Windows は Alt）と一緒に押すキーにしてください' }
  const other = clashOf(id, key, keys, builtins)
  if (other) return { kind: 'conflict', with: other, text: `${hotkeyLabel(key, mac)} は「${other}」で使っています` }
  const far = UNREACHABLE_KEYS.find((item) => item.key === key && (mac || !item.mac))
  if (far) return { kind: 'unreachable', text: `${hotkeyLabel(key, mac)} は、${far.text}` }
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
  const why = errors.length ? errors.join('\n') : result ? `サーバーが受け付けませんでした（${result.status}）。` : 'サーバーにつながりませんでした。'
  return { ok: false, why }
}

// ボタン（data-hotkey にコマンドの名前を書いたもの）の data-hint のキーを、今のキーにする。
// 「太字（Cmd+B）」の括弧の中だけを書き換える。括弧の前の文字は、初めて書き換えるときに data-hint-base に覚える。
export function applyHotkeyHints(root, keys, mac = true) {
  for (const el of root.querySelectorAll('[data-hotkey]')) {
    const key = keys.get(el.dataset.hotkey)
    if (!key) continue
    if (el.dataset.hintBase === undefined) el.dataset.hintBase = (el.dataset.hint ?? '').replace(/（[^（）]*）$/, '')
    el.dataset.hint = `${el.dataset.hintBase}（${hotkeyLabel(key, mac)}）`
  }
}
