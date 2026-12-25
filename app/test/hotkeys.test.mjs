import assert from 'node:assert/strict'
import { test } from 'node:test'

import { closeBracketsKeymap, completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands'
import { foldKeymap } from '@codemirror/language'
import { searchKeymap } from '@codemirror/search'
import { base } from 'w3c-keyname'

import {
  FIXED_KEYS, HOTKEY_COMMANDS, applyHotkeyHints, builtinKeys, checkHotkeys, hotkeyLabel, hotkeyProblem, keyFromEvent, normalizeHotkey,
  hotkeyMarks, resolveHotkeys, sameHotkeyMarks, sameHotkeys, saveHotkey, withHotkey, writtenHotkeys,
} from '../src/hotkeys.mjs'

// 0.1.8 BL-044：キーの割り当てを settings.json の hotkeys で変える土台。main.mjs と同じ CodeMirror のキーの表で、ぶつかりを見る。
const KEYMAPS = [completionKeymap, closeBracketsKeymap, searchKeymap, foldKeymap, historyKeymap, defaultKeymap, [indentWithTab]]
const MAC = { mac: true, builtins: builtinKeys(KEYMAPS, true) }
const WIN = { mac: false, builtins: builtinKeys(KEYMAPS, false) }
const defaults = () => new Map(HOTKEY_COMMANDS.map((command) => [command.id, command.key]))

test('キーの書き方：Mod・Alt・Shift の順にそろえ、英字は小文字。大文字は Shift と同じ', () => {
  assert.equal(normalizeHotkey('Mod-b'), 'Mod-b')
  assert.equal(normalizeHotkey('Shift-Alt-Mod-x'), 'Mod-Alt-Shift-x')
  assert.equal(normalizeHotkey('mod-alt-x'), 'Mod-Alt-x')
  assert.equal(normalizeHotkey('Mod-T'), 'Mod-Shift-t')
  assert.equal(normalizeHotkey('Mod-Shift-T'), 'Mod-Shift-t')
  assert.equal(normalizeHotkey('Mod--'), 'Mod--')
  assert.equal(normalizeHotkey('Mod-\\'), 'Mod-\\')
  assert.equal(normalizeHotkey('Alt-Enter'), 'Alt-Enter')
  assert.equal(normalizeHotkey('Mod-F12'), 'Mod-F12')
  assert.equal(normalizeHotkey('Alt-1'), 'Alt-1')
})

test('キーの書き方：Mod も Alt もないキー、知らない修飾キー・キーの名前、同じ修飾キーの重なりは読めない', () => {
  for (const bad of ['b', 'Enter', 'Shift-a', 'Shift-Enter', 'F1', 'Cmd-b', 'Ctrl-b', 'Meta-b', 'Option-b', 'Mod-Mod-b', 'Mod-F13', 'Mod-ArrowUp', 'Mod-Space', 'Mod-あ', 'Mod-bb', 'Mod-', '', 'Mod-+', 'Mod-Alt-Shift-Mod-b', null, 1, ['Mod-b'], { key: 'Mod-b' }]) {
    assert.equal(normalizeHotkey(bad), null, JSON.stringify(bad))
  }
})

test('既定のキーは全部、書き方どおりで、Mac でも Windows でもほかとぶつからない', () => {
  for (const command of HOTKEY_COMMANDS) assert.equal(normalizeHotkey(command.key), command.key, command.id)
  assert.equal(new Set(HOTKEY_COMMANDS.map((c) => c.key)).size, HOTKEY_COMMANDS.length, '既定どうしで同じキーがない')
  for (const options of [MAC, WIN]) {
    assert.deepEqual(resolveHotkeys(undefined, options).errors, [])
    assert.deepEqual(resolveHotkeys({}, options).errors, [])
    for (const command of HOTKEY_COMMANDS) {
      assert.notEqual(hotkeyProblem(defaults(), command.id, command.key, options)?.kind, 'conflict', command.id)
    }
  }
})

test('CodeMirror の最初からのキーは、NoteDock がわざと上書きした既定のキー（Mod-d、Mod-/ など）を除いて、この OS のキーで並べる', () => {
  assert.ok(MAC.builtins.has('Mod-Shift-k'), 'Mac の Cmd+Shift+K（行を消す）')
  assert.ok(WIN.builtins.has('Mod-Shift-k'), 'Windows の Ctrl+Shift+K')
  assert.ok(MAC.builtins.has('Mod-Enter'))
  for (const owned of ['Mod-d', 'Mod-/', 'Mod-i']) {
    assert.ok(!MAC.builtins.has(owned), owned)
    assert.ok(!WIN.builtins.has(owned), owned)
  }
  // Mac の Ctrl、Windows の Windows キーは、ここで選べるキーに出てこないので入れない（Mac の Ctrl-k は Cmd+K と別）。
  assert.ok(!builtinKeys([[{ key: 'Ctrl-j' }]], true).has('Mod-j'))
  assert.ok(builtinKeys([[{ key: 'Ctrl-j' }]], false).has('Mod-j'))
  assert.ok(!builtinKeys([[{ key: 'Ctrl-k' }]], false).has('Mod-k'), 'Mod-k はリンクの既定のキー')
  assert.ok(builtinKeys([[{ key: 'Ctrl-k', mac: 'Cmd-j' }]], true).has('Mod-j'))
  assert.ok(!builtinKeys([[{ key: 'Meta-j' }]], false).has('Mod-j'))
  assert.deepEqual([...builtinKeys([[{ key: 'Mod-Home', shift: () => true }]], true)], ['Mod-Home', 'Mod-Shift-Home'])
})

test('settings.json の hotkeys：変えたキーを使い、書いていないコマンドは既定のまま', () => {
  // Mac の Option と文字だけ（Alt-x）は文字の入力になるので使わない（0.1.8 のレビューの F）。Option だけなら文字でないキーにする。
  const { keys, errors } = resolveHotkeys({ checklist: 'Mod-Shift-j', selectNext: 'Alt-F9' }, MAC)
  assert.deepEqual(errors, [])
  assert.equal(keys.get('checklist'), 'Mod-Shift-j')
  assert.equal(keys.get('selectNext'), 'Alt-F9')
  assert.equal(keys.get('bold'), 'Mod-b')
  assert.equal(keys.size, HOTKEY_COMMANDS.length)
  assert.equal(resolveHotkeys({ bold: 'Shift-mod-B' }, MAC).keys.get('bold'), 'Mod-Shift-b', '書き方をそろえて使う')
})

test('settings.json の hotkeys：知らないコマンド・読めないキー・オブジェクトでないものは使わず、既定にして理由を返す', () => {
  let r = resolveHotkeys({ nope: 'Mod-j', checklist: 'j', bold: 'Mod-Shift-b' }, MAC)
  assert.equal(r.errors.length, 2)
  assert.match(r.errors[0], /知らないコマンド.*nope/)
  assert.match(r.errors[1], /checklist.*チェック項目.*読めません/)
  assert.equal(r.keys.get('checklist'), 'Mod-l')
  assert.equal(r.keys.get('bold'), 'Mod-Shift-b', '使えるものは使う')
  for (const bad of [null, 'Mod-b', ['Mod-b'], 1]) {
    r = resolveHotkeys(bad, MAC)
    assert.equal(r.errors.length, 1, JSON.stringify(bad))
    assert.ok(sameHotkeys(r.keys, defaults()))
  }
  // __proto__ のような名前でも壊れない。
  r = resolveHotkeys(JSON.parse('{"__proto__": "Mod-j", "constructor": "Mod-j"}'), MAC)
  assert.equal(r.errors.length, 2)
  assert.ok(sameHotkeys(r.keys, defaults()))
})

test('settings.json の hotkeys：ぶつかるキーは、後ろに書いたほうを既定に戻す。戻したことで新しくぶつかれば、それも戻す', () => {
  // ほかのコマンドの既定のキーとぶつかる。
  let r = resolveHotkeys({ checklist: 'Mod-b' }, MAC)
  assert.equal(r.keys.get('checklist'), 'Mod-l')
  assert.equal(r.errors.length, 1)
  assert.match(r.errors[0], /checklist.*Cmd\+B.*「太字」とぶつかる.*既定のキー（Cmd\+L）/)
  // 2つを同じキーにしたら、先に書いたほうを使う。
  r = resolveHotkeys({ checklist: 'Mod-j', deleteLine: 'Mod-j' }, MAC)
  assert.equal(r.keys.get('checklist'), 'Mod-j')
  assert.equal(r.keys.get('deleteLine'), 'Mod-d')
  assert.equal(r.errors.length, 1)
  // 入れ替えは使える（どちらも相手の既定のキーだが、相手も変えている）。
  r = resolveHotkeys({ bold: 'Mod-i', italic: 'Mod-b' }, MAC)
  assert.deepEqual(r.errors, [])
  assert.equal(r.keys.get('bold'), 'Mod-i')
  // italic を戻すと bold とぶつかるので、続けて bold も戻す（戻すのは後ろから）。
  r = resolveHotkeys({ bold: 'Mod-i', italic: 'Mod-b', link: 'Mod-b' }, MAC)
  assert.equal(r.keys.get('link'), 'Mod-k')
  assert.equal(r.keys.get('italic'), 'Mod-b')
  assert.equal(r.keys.get('bold'), 'Mod-i')
  r = resolveHotkeys({ link: 'Mod-i', italic: 'Mod-j', bold: 'Mod-j' }, MAC)
  assert.equal(r.keys.get('bold'), 'Mod-b')
  assert.equal(r.keys.get('italic'), 'Mod-j')
  assert.equal(r.keys.get('link'), 'Mod-i')
  r = resolveHotkeys({ italic: 'Mod-j', link: 'Mod-i', bold: 'Mod-j' }, MAC)
  assert.deepEqual([r.keys.get('italic'), r.keys.get('link'), r.keys.get('bold')], ['Mod-j', 'Mod-i', 'Mod-b'])
  // 戻した italic（Mod-i）と link（Mod-i）がぶつかるので link も戻る。
  r = resolveHotkeys({ link: 'Mod-i', italic: 'Mod-j', bold: 'Mod-j', italic2: 1 }, MAC)
  assert.equal(r.keys.get('link'), 'Mod-i')
  r = resolveHotkeys({ link: 'Mod-i', bold: 'Mod-j', italic: 'Mod-j' }, MAC)
  assert.deepEqual([r.keys.get('link'), r.keys.get('bold'), r.keys.get('italic')], ['Mod-k', 'Mod-j', 'Mod-i'])
  assert.equal(r.errors.length, 2)
  // 変えられないキー、CodeMirror の最初からのキーとぶつかる。
  for (const key of FIXED_KEYS.map((item) => item.key)) assert.equal(resolveHotkeys({ checklist: key }, MAC).keys.get('checklist'), 'Mod-l', key)
  r = resolveHotkeys({ checklist: 'Mod-Shift-k' }, MAC)
  assert.equal(r.keys.get('checklist'), 'Mod-l')
  assert.match(r.errors[0], /エディターに最初からある操作/)
  // builtins を渡さなければ、CodeMirror のキーとは比べない。
  assert.equal(resolveHotkeys({ checklist: 'Mod-Shift-k' }).keys.get('checklist'), 'Mod-Shift-k')
})

test('画面で選んだキーを調べる：使えない、ぶつかる（保存しない）、届かない（知らせる）', () => {
  const keys = defaults()
  assert.equal(hotkeyProblem(keys, 'nope', 'Mod-j', MAC).kind, 'invalid')
  assert.equal(hotkeyProblem(keys, 'bold', 'j', MAC).kind, 'invalid')
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-j', MAC), null)
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-b', MAC), null, '今と同じキー')
  let p = hotkeyProblem(keys, 'bold', 'Mod-i', MAC)
  assert.deepEqual([p.kind, p.with], ['conflict', '斜体'])
  assert.equal(p.text, 'Cmd+I は「斜体」で使っています。')
  p = hotkeyProblem(keys, 'bold', 'Mod-o', WIN)
  assert.deepEqual([p.kind, p.with, p.text], ['conflict', 'ノートを探す', 'Ctrl+O は「ノートを探す」で使っています。'])
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-Shift-k', MAC).kind, 'conflict')
  // ほかのコマンドを変えていれば、そのコマンドの既定のキーは空いている。
  const moved = new Map(keys).set('italic', 'Mod-j')
  assert.equal(hotkeyProblem(moved, 'bold', 'Mod-i', MAC), null)
  // 届かないキー。Mac の Dock のキーは Mac だけ。Ctrl+Alt+X と Ctrl+Alt+/ は、Windows の Claude アプリでは届く（2026-12-13 に確かめた）。
  for (const [id, key, win] of [['checklist', 'Mod-l', 'unreachable'], ['selectNext', 'Mod-Alt-x', undefined], ['htmlComment', 'Mod-Alt-/', undefined]]) {
    assert.equal(hotkeyProblem(keys, id, key, MAC)?.kind, 'unreachable', key)
    assert.equal(hotkeyProblem(keys, id, key, WIN)?.kind, win, key)
    // ほかのコマンドが使っているときは、ぶつかるほうを先に知らせる。
    assert.equal(hotkeyProblem(keys, 'bold', key, MAC)?.kind, 'conflict', key)
  }
  assert.equal(hotkeyProblem(new Map(keys).set('checklist', 'Mod-j'), 'bold', 'Mod-l', MAC)?.kind, 'unreachable', '空いた届かないキー')
  assert.match(hotkeyProblem(keys, 'checklist', 'Mod-l', MAC).text, /^Cmd\+L は、Claude アプリのパネルでは/)
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-Alt-d', MAC)?.kind, 'unreachable')
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-Alt-d', WIN), null)
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-Alt-Shift-x', MAC), null, '届かないキーに Shift を足したものは別のキー')
})

test('ブラウザーや Claude アプリが先に使うキー（タブや窓を閉じる・開く、読み込み直す）は、選べるが知らせる。Cmd+Q は Mac だけ', () => {
  const keys = defaults()
  for (const key of ['Mod-w', 'Mod-t', 'Mod-n', 'Mod-r', 'Mod-Shift-w', 'Mod-Shift-n']) {
    for (const os of [MAC, WIN]) {
      const p = hotkeyProblem(keys, 'bold', key, os)
      assert.equal(p?.kind, 'unreachable', key)
      assert.match(p.text, /ブラウザーや Claude アプリが先に使う/, key)
    }
  }
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-q', MAC)?.kind, 'unreachable')
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-q', WIN), null, 'Windows の Ctrl+Q はブラウザーが使わない')
  // 表の既定のキー（Cmd+Shift+T）も届かないことがあるので、既定に戻すときも知らせる。ほかのコマンドが選ぶときは、ぶつかるほうを先に知らせる。
  assert.equal(hotkeyProblem(keys, 'table', null, MAC)?.kind, 'unreachable')
  assert.equal(hotkeyProblem(keys, 'table', null, WIN)?.kind, 'unreachable')
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-Shift-t', MAC)?.kind, 'conflict')
  // 境目：Option（Alt）を足したものは別のキー
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-Alt-w', MAC), null)
  assert.equal(hotkeyProblem(keys, 'bold', 'Mod-Alt-n', WIN), null)
})

test('settings.json に手で書いても、画面の読み取りが断る組み合わせは使わない（Mac の Option と文字だけ、Windows の Ctrl+Alt+Shift と文字）', () => {
  let r = resolveHotkeys({ bold: 'Alt-j', italic: 'Alt-Shift-j' }, MAC)
  assert.equal(r.keys.get('bold'), 'Mod-b')
  assert.equal(r.keys.get('italic'), 'Mod-i')
  assert.equal(r.errors.length, 2)
  assert.match(r.errors[0], /^hotkeysのbold（太字）のキー（Option\+J）は、Mac では Option と文字のキー/)
  assert.match(r.errors[0], /既定のキー（Cmd\+B）にしました$/)
  r = resolveHotkeys({ bold: 'Mod-Alt-Shift-j' }, WIN)
  assert.equal(r.keys.get('bold'), 'Mod-b')
  assert.equal(r.errors.length, 1)
  assert.match(r.errors[0], /^hotkeysのbold（太字）のキー（Ctrl\+Alt\+Shift\+J）は、Windows では/)
  // 境目：反対の OS では使える。Cmd・Ctrl のある組み合わせ、Shift のない Ctrl+Alt、文字でないキー（F キー）も使える。
  for (const [value, os] of [
    [{ bold: 'Alt-j' }, WIN],
    [{ bold: 'Mod-Alt-Shift-j' }, MAC],
    [{ bold: 'Mod-Alt-j' }, MAC],
    [{ bold: 'Mod-Alt-j' }, WIN],
    [{ bold: 'Alt-F9' }, MAC],
    [{ bold: 'Mod-Alt-Shift-F9' }, WIN],
  ]) {
    r = resolveHotkeys(value, os)
    assert.deepEqual(r.errors, [], JSON.stringify(value))
    assert.equal(r.keys.get('bold'), normalizeHotkey(value.bold), JSON.stringify(value))
  }
  // 既定の Alt-Enter（リンクを開く）は Mac でもそのまま
  assert.equal(resolveHotkeys({}, MAC).keys.get('followLink'), 'Alt-Enter')
})

test('既定に戻す（null）ときも調べる：既定のキーをほかのコマンドに移していればぶつかる', () => {
  // 斜体を Cmd+J に移し、空いた Cmd+I を太字にしたあとで、斜体だけを既定に戻そうとしたとき。
  const keys = new Map(defaults()).set('italic', 'Mod-j').set('bold', 'Mod-i')
  const p = hotkeyProblem(keys, 'italic', null, MAC)
  assert.deepEqual([p.kind, p.with], ['conflict', '太字'])
  assert.equal(hotkeyProblem(keys, 'bold', null, MAC), null, '太字を戻すのはぶつからない')
  assert.equal(hotkeyProblem(defaults(), 'italic', null, MAC), null)
  assert.equal(hotkeyProblem(defaults(), 'checklist', null, MAC)?.kind, 'unreachable', '既定が届かないキーなら知らせる')
  assert.equal(hotkeyProblem(keys, 'nope', null, MAC).kind, 'invalid')
})

test('画面に出すキーの名前：Mac は Cmd と Option、Windows は Ctrl と Alt', () => {
  assert.equal(hotkeyLabel('Mod-Alt-x', true), 'Cmd+Option+X')
  assert.equal(hotkeyLabel('Mod-Alt-x', false), 'Ctrl+Alt+X')
  assert.equal(hotkeyLabel('Mod-Shift-t', true), 'Cmd+Shift+T')
  assert.equal(hotkeyLabel('Alt-Enter', true), 'Option+Enter')
  assert.equal(hotkeyLabel('Mod--', false), 'Ctrl+-')
  assert.equal(hotkeyLabel('Mod-;', true), 'Cmd+;')
})

test('settings.json の hotkeys の形の確かめ（サーバー）：形とコマンドの名前だけを見て、ぶつかりは見ない', () => {
  const run = (value) => {
    const errors = []
    checkHotkeys(value, errors)
    return errors
  }
  assert.deepEqual(run(undefined), [])
  assert.deepEqual(run({ checklist: 'Mod-Shift-l' }), [])
  assert.deepEqual(run({ checklist: 'Mod-b' }), [], 'ぶつかりは画面で見る')
  assert.equal(run({ nope: 'Mod-j', checklist: 'l' }).length, 2)
  assert.equal(run({ checklist: null }).length, 1)
  for (const bad of [null, [], 'x', 1]) assert.equal(run(bad).length, 1, JSON.stringify(bad))
})

test('1つのコマンドのキーだけを変えた hotkeys を作る。既定と同じキーと null は消す', () => {
  assert.deepEqual(withHotkey(undefined, 'checklist', 'Mod-j'), { checklist: 'Mod-j' })
  assert.deepEqual(withHotkey({ bold: 'Mod-i', checklist: 'Mod-j' }, 'checklist', 'Mod-u'), { bold: 'Mod-i', checklist: 'Mod-u' })
  assert.deepEqual(withHotkey({ bold: 'Mod-i', checklist: 'Mod-j' }, 'checklist', null), { bold: 'Mod-i' })
  assert.deepEqual(withHotkey({ checklist: 'Mod-j' }, 'checklist', 'Mod-l'), {}, '既定に戻した')
  assert.deepEqual(withHotkey({ nope: 'x' }, 'nope', null), {})
  const odd = withHotkey({}, '__proto__', 'Mod-j')
  assert.deepEqual(Object.keys(odd), ['__proto__'])
  assert.equal(Object.getPrototypeOf(odd), Object.prototype)
})

test('保存（saveHotkey）：返事の settings が頼んだとおりなら成功、ほかはサーバーの理由を返す', async () => {
  const calls = []
  const reply = (answer) => async (url, options) => {
    calls.push([url, options.method, JSON.parse(options.body)])
    if (answer instanceof Error) throw answer
    return answer
  }
  let r = await saveHotkey(reply({ ok: true, status: 200, data: { settings: { hotkeys: { checklist: 'Mod-Shift-l' } } } }), 'checklist', 'Mod-L')
  assert.deepEqual(r, { ok: true, hotkeys: { checklist: 'Mod-Shift-l' } })
  assert.deepEqual(calls.at(-1), ['/api/settings', 'PUT', { hotkey: { command: 'checklist', key: 'Mod-L' } }])
  // 既定に戻す・既定と同じキーにする：書かれていないのが正しい。
  assert.equal((await saveHotkey(reply({ ok: true, status: 200, data: { settings: {} } }), 'checklist', null)).ok, true)
  assert.equal((await saveHotkey(reply({ ok: true, status: 200, data: { settings: { hotkeys: { bold: 'Mod-i' } } } }), 'checklist', 'Mod-l')).ok, true)
  assert.equal((await saveHotkey(reply({ ok: true, status: 200, data: { settings: { hotkeys: { checklist: 'Mod-j' } } } }), 'checklist', null)).ok, false)
  // 全部を既定に戻す。
  r = await saveHotkey(reply({ ok: true, status: 200, data: { settings: { tags: {} } } }), null, null)
  assert.deepEqual(r, { ok: true, hotkeys: undefined })
  assert.deepEqual(calls.at(-1)[2], { hotkeys: null })
  assert.equal((await saveHotkey(reply({ ok: true, status: 200, data: { settings: { hotkeys: { bold: 'Mod-i' } } } }), null, null)).ok, false)
  // キーを知らない古いサーバーは、項目を捨てて 200 を返す。
  r = await saveHotkey(reply({ ok: true, status: 200, data: { settings: {} } }), 'checklist', 'Mod-j')
  assert.deepEqual(r, { ok: false, why: 'サーバーが受け付けませんでした（200）。' })
  r = await saveHotkey(reply({ ok: false, status: 400, data: { errors: ['tasks.soonDaysは…', ''] } }), 'checklist', 'Mod-j')
  assert.deepEqual(r, { ok: false, why: 'tasks.soonDaysは…' })
  r = await saveHotkey(reply(new Error('down')), 'checklist', 'Mod-j')
  assert.deepEqual(r, { ok: false, why: 'サーバーにつながりませんでした。' })
})

test('ボタンの札のキーを、今のキーに書き換える（括弧の前の文字はそのまま）', () => {
  const button = (hotkey, hint) => ({ dataset: { hotkey, hint } })
  const items = [button('bold', '太字（Cmd+B）'), button('makeTask', 'カーソルの行をタスクにする（Cmd+Alt+T）'), button('nope', 'x（Cmd+Q）')]
  const root = { querySelectorAll: (selector) => (selector === '[data-hotkey]' ? items : []) }
  applyHotkeyHints(root, defaults(), true)
  assert.deepEqual(items.map((el) => el.dataset.hint), ['太字（Cmd+B）', 'カーソルの行をタスクにする（Cmd+Option+T）', 'x（Cmd+Q）'])
  applyHotkeyHints(root, new Map(defaults()).set('bold', 'Mod-Shift-b'), false)
  assert.deepEqual(items.map((el) => el.dataset.hint), ['太字（Ctrl+Shift+B）', 'カーソルの行をタスクにする（Ctrl+Alt+T）', 'x（Cmd+Q）'])
})

// 0.1.8 BL-044 の設定画面：押したキーを読み取る。CodeMirror が照合するもとのキー（keyCode から引く US 配列の名前）にそろえる。
const press = (keyCode, key, mods = {}) => ({ keyCode, key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, ...mods })

test('押したキーの読み取り：Mac は Cmd を Mod、Option を Alt にし、名前は event.key でなく keyCode から作る', () => {
  assert.deepEqual(keyFromEvent(press(66, 'b', { metaKey: true }), true), { key: 'Mod-b' })
  assert.deepEqual(keyFromEvent(press(84, 'T', { metaKey: true, shiftKey: true }), true), { key: 'Mod-Shift-t' })
  // Option を押すと event.key は別の文字（∆）になる。
  assert.deepEqual(keyFromEvent(press(74, '∆', { metaKey: true, altKey: true }), true), { key: 'Mod-Alt-j' })
  assert.deepEqual(keyFromEvent(press(49, '!', { metaKey: true, shiftKey: true }), true), { key: 'Mod-Shift-1' })
  assert.deepEqual(keyFromEvent(press(186, ';', { metaKey: true }), true), { key: 'Mod-;' })
  assert.deepEqual(keyFromEvent(press(59, ';', { metaKey: true }), true), { key: 'Mod-;' })
  assert.deepEqual(keyFromEvent(press(219, '“', { metaKey: true, altKey: true }), true), { key: 'Mod-Alt-[' })
  assert.deepEqual(keyFromEvent(press(13, 'Enter', { altKey: true }), true), { key: 'Alt-Enter' })
  assert.deepEqual(keyFromEvent(press(116, 'F5', { metaKey: true }), true), { key: 'Mod-F5' })
  // 修飾キーがなくても読み取りはそのまま返し、hotkeyProblem が「使えない」と断る。
  assert.deepEqual(keyFromEvent(press(74, 'j'), true), { key: 'j' })
  assert.equal(hotkeyProblem(defaults(), 'checklist', 'j', MAC).kind, 'invalid')
})

test('押したキーの読み取り：Windows は Ctrl を Mod にし、Option だけの組み合わせも使える', () => {
  assert.deepEqual(keyFromEvent(press(74, 'j', { ctrlKey: true }), false), { key: 'Mod-j' })
  assert.deepEqual(keyFromEvent(press(74, 'j', { altKey: true }), false), { key: 'Alt-j' })
  assert.deepEqual(keyFromEvent(press(74, 'j', { ctrlKey: true, altKey: true }), false), { key: 'Mod-Alt-j' })
  assert.deepEqual(keyFromEvent(press(49, '!', { ctrlKey: true, shiftKey: true }), false), { key: 'Mod-Shift-1' })
  // Ctrl と Alt と Shift に文字のキーは、CodeMirror が AltGr とみなしてもとのキーで引き直さず、event.key（J、! など）とも合わないので動かない。Enter と F キーは動く。
  assert.deepEqual(keyFromEvent(press(74, 'J', { ctrlKey: true, altKey: true, shiftKey: true }), false), { error: 'altgr' })
  assert.deepEqual(keyFromEvent(press(49, '!', { ctrlKey: true, altKey: true, shiftKey: true }), false), { error: 'altgr' })
  assert.deepEqual(keyFromEvent(press(116, 'F5', { ctrlKey: true, altKey: true, shiftKey: true }), false), { key: 'Mod-Alt-Shift-F5' })
  // Mac では同じ組み合わせ（Cmd+Option+Shift+J）が動く。
  assert.deepEqual(keyFromEvent(press(74, 'Ô', { metaKey: true, altKey: true, shiftKey: true }), true), { key: 'Mod-Alt-Shift-j' })
  // Windows キー（metaKey）は選べない。
  assert.deepEqual(keyFromEvent(press(74, 'j', { metaKey: true }), false), { error: 'key' })
})

test('押したキーの読み取り：選べないキー、Esc、修飾キーだけ、変換中', () => {
  // Mac の Option と文字のキーだけは、文字の入力になり CodeMirror がもとのキーで引き直さないので断る。Enter と F キーは選べる。
  assert.deepEqual(keyFromEvent(press(74, '∆', { altKey: true }), true), { error: 'option' })
  assert.deepEqual(keyFromEvent(press(49, '¡', { altKey: true, shiftKey: true }), true), { error: 'option' })
  assert.deepEqual(keyFromEvent(press(116, 'F5', { altKey: true }), true), { key: 'Alt-F5' })
  // Mac の Ctrl は選べない（CodeMirror では Mod でなく Ctrl になる）。
  assert.deepEqual(keyFromEvent(press(74, 'j', { ctrlKey: true }), true), { error: 'key' })
  assert.deepEqual(keyFromEvent(press(74, 'j', { metaKey: true, ctrlKey: true }), true), { error: 'key' })
  // 表にないキー（空白、矢印、Tab、JIS の ¥）。
  for (const code of [32, 37, 9, 220 + 1000]) assert.deepEqual(keyFromEvent(press(code, 'x', { metaKey: true }), true), { error: 'key' }, String(code))
  assert.deepEqual(keyFromEvent(press(27, 'Escape'), true), { cancel: true })
  assert.deepEqual(keyFromEvent(press(27, 'Escape', { metaKey: true }), true), { error: 'key' })
  assert.deepEqual(keyFromEvent(press(27, 'Escape', { shiftKey: true }), true), { error: 'key' })
  assert.equal(keyFromEvent(press(91, 'Meta', { metaKey: true }), true), null)
  assert.equal(keyFromEvent(press(16, 'Shift', { shiftKey: true }), true), null)
  assert.equal(keyFromEvent(press(229, 'Process', { metaKey: true }), true), null)
  assert.equal(keyFromEvent(press(74, 'j', { metaKey: true, isComposing: true }), true), null)
})

test('押したキーの読み取り：名前は CodeMirror が引く w3c-keyname の base と同じで、読み取ったキーはそのまま保存の書き方になる', () => {
  const codes = [...Array.from({ length: 26 }, (_, i) => 65 + i), ...Array.from({ length: 10 }, (_, i) => 48 + i), ...Array.from({ length: 12 }, (_, i) => 112 + i), 13, 59, 61, 173, 186, 187, 188, 189, 190, 191, 192, 219, 220, 221, 222]
  for (const code of codes) {
    for (const mods of [{ metaKey: true }, { metaKey: true, altKey: true, shiftKey: true }]) {
      const got = keyFromEvent(press(code, 'x', mods), true)
      assert.ok(got?.key, String(code))
      const name = got.key.split(/-(?!$)/).pop()
      assert.equal(name, base[code], String(code))
      assert.equal(normalizeHotkey(got.key), got.key, got.key)
    }
  }
})

test('hotkeyMarks：設定画面を開いた時点の印。届かないと分かっているキー（UNREACHABLE_KEYS）と、settings.json でほかとぶつかって既定に戻したキー（0.1.9）', () => {
  // 既定のままでも、Claude アプリのパネルやブラウザーが先に使うキーには印が付く。
  const plain = resolveHotkeys(undefined, MAC)
  const marks = hotkeyMarks(plain.keys, plain.clashes, MAC)
  assert.deepEqual([...marks.keys()].sort(), ['checklist', 'htmlComment', 'selectNext', 'table'])
  for (const mark of marks.values()) assert.equal(mark.kind, 'unreachable')
  assert.match(marks.get('checklist').text, /Cmd\+L/)
  assert.match(marks.get('table').text, /Cmd\+Shift\+T/)
  // Windows で印が付くのは、URL の欄が選ばれる Ctrl+L と、ブラウザーが先に使う Ctrl+Shift+T だけ（2026-12-13 に Windows の Claude アプリで確かめた）。
  const winPlain = resolveHotkeys(undefined, WIN)
  assert.deepEqual([...hotkeyMarks(winPlain.keys, winPlain.clashes, WIN).keys()].sort(), ['checklist', 'table'])
  const win = resolveHotkeys({ bold: 'Mod-Alt-d' }, WIN)
  assert.equal(hotkeyMarks(win.keys, win.clashes, WIN).has('bold'), false, 'Windows の Ctrl+Alt+D は Dock ではない')
  const mac = resolveHotkeys({ bold: 'Mod-Alt-d' }, MAC)
  assert.equal(hotkeyMarks(mac.keys, mac.clashes, MAC).get('bold').kind, 'unreachable', 'Mac の Cmd+Option+D は Dock')
  // settings.json で斜体を太字と同じキーにした：斜体は既定に戻り、斜体の行に「ぶつかったので戻した」印が付く。
  const clash = resolveHotkeys({ italic: 'Mod-b' }, MAC)
  assert.equal(clash.keys.get('italic'), 'Mod-i')
  assert.deepEqual([...clash.clashes.keys()], ['italic'])
  const mark = hotkeyMarks(clash.keys, clash.clashes, MAC).get('italic')
  assert.equal(mark.kind, 'conflict')
  assert.match(mark.text, /Cmd\+B/)
  assert.match(mark.text, /太字/)
  // 変えられないキー（保存）や、エディターに最初からあるキーとぶつかったときも印が付く。
  const fixed = resolveHotkeys({ link: 'Mod-s' }, MAC)
  assert.equal(hotkeyMarks(fixed.keys, fixed.clashes, MAC).get('link').kind, 'conflict')
  // 今のキーどうしがぶつかっていれば（resolveHotkeys を通さずに作った表）、それも印にする。
  const same = defaults()
  same.set('italic', 'Mod-b')
  assert.equal(hotkeyMarks(same, new Map(), MAC).get('italic').kind, 'conflict')
  assert.equal(hotkeyMarks(same, new Map(), MAC).get('bold').kind, 'conflict')
})

test('hotkeyMarks：settings.json から既定に戻した重複は、ぶつかったキーといま使っているキーを分けて書く（0.1.9 のレビュー）', () => {
  // 斜体を太字と同じ Cmd+B にした：斜体の行で赤く出すのは Cmd+B。いま使っている Cmd+I は重複ではない。
  const clash = resolveHotkeys({ italic: 'Mod-b' }, MAC)
  const mark = hotkeyMarks(clash.keys, clash.clashes, MAC).get('italic')
  assert.equal(mark.fromSettings, true)
  assert.match(mark.text, /Cmd\+B/)
  assert.match(mark.text, /Cmd\+I/)
  assert.ok(mark.text.indexOf('Cmd+B') < mark.text.indexOf('Cmd+I'), mark.text)
  // 今のキーどうしがぶつかっているときは、いま使っているキーそのものが重複。
  const same = defaults()
  same.set('italic', 'Mod-b')
  assert.equal(hotkeyMarks(same, new Map(), MAC).get('italic').fromSettings, undefined)
})

test('writtenHotkeys：settings.json の hotkeys に書いてあるコマンドと、何か書いてあるか（壊れた形も含む）', () => {
  assert.deepEqual(writtenHotkeys(undefined), { ids: new Set(), any: false })
  assert.deepEqual(writtenHotkeys({}), { ids: new Set(), any: false })
  assert.deepEqual(writtenHotkeys({ bold: 'Mod-i' }), { ids: new Set(['bold']), any: true })
  // 知らないコマンドの行はないが、全部を既定に戻すボタンで消せるように any は true。
  assert.deepEqual(writtenHotkeys({ nope: 'Mod-j' }), { ids: new Set(), any: true })
  assert.deepEqual(writtenHotkeys('Mod-b'), { ids: new Set(), any: true })
  assert.deepEqual(writtenHotkeys(null), { ids: new Set(), any: true })
})

test('sameHotkeyMarks：キーが同じでも、ぶつかって既定に戻した行か settings.json に書いてあるものが変われば、設定画面を描き直す', () => {
  const state = (value) => ({ ...resolveHotkeys(value, MAC), written: writtenHotkeys(value) })
  assert.ok(sameHotkeyMarks(state({ bold: 'Mod-z' }), state({ bold: 'Mod-z' })))
  assert.ok(sameHotkeyMarks(state(undefined), state(undefined)))
  // 開いている間に、斜体を太字と同じ Cmd+B と書き足した（斜体は既定の Cmd+I に戻るので、キーは変わらない）。
  assert.ok(sameHotkeys(state(undefined).keys, state({ italic: 'Mod-b' }).keys))
  assert.ok(!sameHotkeyMarks(state(undefined), state({ italic: 'Mod-b' })))
  // ぶつかった相手のキーだけが変わった（印の文が変わる）。
  assert.ok(!sameHotkeyMarks(state({ bold: 'Mod-z' }), state({ bold: 'Mod-x' })))
  // 既定と同じキー、使えないキーを書いた・消した（「既定に戻す」と添え書きが変わる）。
  assert.ok(!sameHotkeyMarks(state(undefined), state({ bold: 'Mod-b' })))
  assert.ok(!sameHotkeyMarks(state({ bold: 'Alt-x' }), state({ italic: 'Alt-x' })))
  // 知らないコマンドだけ・壊れた形（「キーを全部既定に戻す」が変わる）。
  assert.ok(!sameHotkeyMarks(state(undefined), state('broken')))
})
