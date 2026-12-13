// NoteDockのMod。帯の「ノートを開く」、開いたフォルダーの記録、サーバーの見張り、Claudeに開いてもらう頼み、/note、チャット欄、ツール。
// 判断はすべて createNotedock の中にある。register はフックをつなぐだけ。
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Band, ChatLinks } from '../types'
import { chatFile, hexOf, hideKeys, isSentText, lineMention, linkDir, MAX_TEXT, newLinkText, quoteForPrompt, readMentions, titleFrom, withNote, type EditorState } from './chat'
import { summarizeTranscript } from './chat-log'
import { builtinNames, chatCommands, commandOfTurn, findCommand, parseSlash, sameCommand, type ChatCommand } from './commands'
import { canAutoUpdate, compareVersions, ensureBinary, installedBinary, isUnchecked, onlyNewerInstalled, removeOldVersions } from './install'
import { resolveLang, text, type Lang } from './i18n'
import { addNoteDockLinks } from './links'
import { editorUrl, openPrompt, retryPrompt } from './open'
import { markOpened, pickVault, readOpened, saveRefresh, type OpenedEntry, type RefreshEntry } from './opened'
import { baseName, canonicalRoot, hostInfo, joinPath, makeStateDirCmd, moveCmd, PRODUCT, refusedReason, rootKey, runCmd, type HostInfo, type Os } from './platform'
import { VERSION } from './release'
import {
  createWatcher, findRunning, handoverHolds, readHandover, readServerInfo, requestShutdown, startServer, vaultDirOf, vaultIdOf,
  type ReplaceEvent, type Running, type ServerInfo, type ShutdownResult, type Started, type WatchState,
} from './server'
import { VERSION_RE } from './target'
import { MSG_BAD_NOTE_PATH, MSG_NOT_RUNNING, openNoteAnchor, openNoteAnswer, openNotePath, registerTools, setAppearance, setLanguage, setVaultSettings, type ToolAnswer, type ToolContext, type ToolFailure } from './tools'

type Host = any

const LOOP_MS = 500 // 裏の処理が状態を見直す間隔
const SCREEN_WAIT_MS = 10_000 // 画面が付くのを待つ長さ
const TICK_MS = 5000 // 見張りの間隔
const SETTINGS_MS = 10_000 // settings.json（今日のノート）を読み直す間隔
const OPENED_MS = 30_000 // opened.json を読み直す間隔。10秒のうちに画面が付かなかったチャットで、画面を見直す間隔にも使う
const AUTO_GAPS = [0, 60_000, 600_000] // 自動のダウンロードを、前の回の終わりから待つ長さ。3回で止める（AIの判断）
const NEED_MS = 1000 // need-ticket.json を見る間隔
const OPEN_WAIT_MS = 15 * 60_000 // 頼んでから、帯を opening のままにする上限。open-pending の最初の期限
const RETRY_WINDOW_MS = 2 * 60_000 // 番が始まってから、頼み直しを受け付ける長さ
const HINT_MS = 10 * 60_000 // 頼んでいないときの案内や、押したあとの理由を出しておく長さ
const LINKED_NOTE_MS = 30_000 // 「NoteDock のタブがつながりました」を帯に出しておく長さ（0.1.18、log-076）
const AUTO_LINK_MS = 30_000 // 押していないチャットの結び付けを作り直す間隔（0.1.18、log-077）
const REVIVE_MS = 10 * 60_000 // 起動に3回失敗して止まった見張りを、黙って試し直す間隔（0.1.18、log-076）
const RUN_WAIT_MS = 140_000 // 押したあと、サーバーが動き出すのを待つ上限（起動の上限2分＋少し）
const CHAT_MS = 1000 // チャット欄の見回りの間隔（エディターから送られた文、引用、話し相手の印、会話の記録）
const OWNER_BEAT_MS = 10_000 // 結び付けの印（link.json）の時刻を書き直す間隔（サーバーは40秒より古い印を「つながっていたチャットが無い」とみなす）
const LOG_MIN_MS = 2000 // 会話の記録の書き出しは、2秒に1回まで
const LOG_BEAT_MS = 5000 // Claudeの作業中は、5秒ごとに書き直して、まだ動いていると分かるようにする
const CHAT_RECENT_MS = 30 * 60_000 // 送った文の番を待つ上限
const SEND_STALE_MS = 2 * 60_000 // エディターが書いてから、これより時間がたった送る文は送らない（AIの判断）
const PLUGIN_NAME = 'notedock' // plugin.json の name。Modが動かしたコマンドの prompt.submit では、origin の name になる
const COMMANDS_MS = 60_000 // チャット欄に出すスラッシュコマンドの一覧を読み直す間（AIの判断）
const MAX_SENT_COMMANDS = 50 // 会話の記録で「/名前 引数」と出すために覚える、チャット欄から送ったコマンドの数（AIの判断）
const TOOLS_RETRY_MS = 30_000 // ツールを登録できなかったとき、登録し直す間隔
const CLEAN_RETRY_MS = 10_000 // 古いバージョンのフォルダーを消せなかったとき、消し直す間隔
const CLEAN_RETRY_LIMIT_MS = 2 * 60_000 // 消し直しを10秒おきに続ける長さ
const CLEAN_SLOW_MS = 10 * 60_000 // それを過ぎても消せなければ、この間隔で消し直す（自分のバージョンが動いているあいだだけ）

// 帯・知らせ・/note の返事の文は i18n.ts の表（register.〜）から、そのときの表示の言語で引く。
// ツールの結果は Claude が読むので英語だけ（本人の決定 A-004 log-024）。
const TOOL_FAILED = `The ${PRODUCT} tool could not return an answer (it stopped partway or took too long). Please try again.`
// 入れ替えられなかった理由のキー。refused（相手のほうが新しい）は、そのまま使ってよい。
// failed・timeout は3回やり直しても入れ替えられなかったので、開き直してもらう。
const REPLACE_WHY: Record<'refused' | 'failed' | 'timeout', string> = {
  refused: 'register.whyRefused',
  failed: 'register.whyFailed',
  timeout: 'register.whyTimeout',
}

export type { ToolContext } from './tools'
type Timer = { cancel: () => void }

// Modが外とやり取りする口。$ はここ（ioFor）でだけ使う。
// validate の決まりで、$ は「$.名前.動き(...)」か、名前で呼ぶ関数に渡す形でしか書けないため。
export type Io = {
  now: () => Promise<number>
  after: (ms: number, fn: () => void) => Timer
  every: (ms: number, fn: () => void) => Timer
  read: (path: string) => Promise<string>
  realPath: (path: string) => Promise<string> // たどった先の場所（シンボリックリンクを解いたもの）。無ければ throw
  write: (path: string, text: string) => Promise<void>
  root: () => Promise<string>
  surfaces: () => Promise<readonly string[]>
  registerNote: (lang?: Lang) => Promise<unknown> // lang は、コマンドの一覧に出す説明の言語
  registerNotedock: (lang?: Lang) => Promise<unknown>
  submit: (text: string) => Promise<any>
  hostInfo: (lang?: Lang) => Promise<HostInfo | { problem: string }>
  canonicalRoot: (raw: string) => Promise<string | null>
  makeStateDir: (host: HostInfo) => Promise<number>
  readOpened: (host: HostInfo) => Promise<Record<string, OpenedEntry>>
  markOpened: (host: HostInfo, key: string, patch: Partial<OpenedEntry>) => Promise<void>
  saveRefresh: (host: HostInfo, entry: RefreshEntry) => Promise<void> // フォルダーを差し替えた記録（refresh.json）
  // lang は、返す理由（problem）の言語。
  installedBinary: (host: HostInfo, lang?: Lang) => Promise<string | { problem: string } | null>
  ensureBinary: (host: HostInfo, lang?: Lang) => Promise<{ bin: string } | { problem: string }>
  canAutoUpdate: (host: HostInfo) => Promise<boolean> // 押さずにダウンロードしてよいか（古いバージョンだけがある）
  removeOldVersions: (host: HostInfo) => Promise<boolean | void> // false＝消せないフォルダーがあった
  superseded: (host: HostInfo) => Promise<boolean> // 自分のファイルが無く、新しいバージョンのフォルダーがある
  requestShutdown: (host: HostInfo, vaultId: string, version: string) => Promise<ShutdownResult>
  readHandover: (host: HostInfo, vaultId: string) => Promise<{ to: string; at: number } | null>
  vaultIdOf: (bin: string, root: string) => Promise<string | null>
  findRunning: (host: HostInfo, vaultId: string) => Promise<Running | null>
  startServer: (host: HostInfo, bin: string, root: string, vaultId: string, lang?: Lang) => Promise<Started>
  readServerInfo: (host: HostInfo, vaultId: string) => Promise<ServerInfo | null>
  setBand: (band: Band) => Promise<void>
  setLinks: (links: ChatLinks) => Promise<void> // 返事の中のノートのリンクに「NoteDock」を足すための値（0.1.17）
  registerTools: (ctx: ToolContext) => Promise<ToolFailure[] | void> // 断られたツールの名前と理由（空なら全部登録できた）
  randomLink: () => string // 推測できない番号（このチャットとエディターを結び付ける）
  hashLink: (raw: string) => Promise<string> // 番号のハッシュ（結び付けのフォルダーの名前）
  loadLink: () => Promise<string | null> // このチャットの番号（Modを読み込み直しても残る $.state）
  saveLink: (raw: string | null) => Promise<void>
  exists: (path: string) => Promise<boolean>
  messages: () => Promise<readonly any[]>
  fill: (text: string) => Promise<unknown> // 入力欄の今のカーソルの位置に入れる
  sendAsUser: (text: string) => Promise<any> // 本人の発言として送る（エディターのチャット欄から）
  commandList: () => Promise<unknown> // このチャットで使えるスラッシュコマンドの一覧
  runCommand: (command: string, args: string) => Promise<any> // スラッシュコマンドを、本人が打ったのと同じように動かす
  move: (host: HostInfo, from: string, to: string) => Promise<number> // 差し替える（終了コード）
  fetch: (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; ok: boolean; text: string }>
  debug: (text: string) => void // Modのデバッグのログに1行（画面にもClaudeにも出さない）
  claudeLanguage: () => Promise<unknown> // Claude Code の設定の language（表示の言語を決める。i18n.ts の resolveLang）
}

const bandAtom = atom({ plugin: 'notedock', key: 'band' } as const, null)
const linksAtom = atom({ plugin: 'notedock', key: 'chatLinks' } as const, null)
const LINK_RE = /^[A-Za-z0-9_-]{43}$/ // 乱数（32バイト）を base64url にした形
const FOLDER_RE = /^[0-9a-f]{64}$/ // 結び付けのフォルダーの名前（乱数のハッシュ）
const BIND_KEEP = 5 // 同時に使える結び付けの合図の数（開き直しや /note を重ねたとき）

// テストでは over で、ダウンロード・起動・帯などを代役に差し替える。
export function ioFor($: Host, over: Partial<Io> = {}): Io {
  const io: Io = {
    now: () => $.clock.now(),
    after: (ms, fn) => $.clock.after(ms, fn),
    every: (ms, fn) => $.clock.every(ms, fn),
    read: path => $.fs.read(path),
    realPath: async path => {
      const found = await $.fs.stat(path, { resolve: true })
      if (typeof found?.realPath !== 'string') throw new Error('no real path')
      return found.realPath
    },
    write: (path, text) => $.fs.write(path, text),
    root: () => $.session.root(),
    surfaces: () => $.session.surfaces(),
    registerNote: (lang: Lang = 'en') => $.command.register({ name: 'note', description: text(lang, 'register.noteCommand'), argumentHint: text(lang, 'register.noteArg') }),
    registerNotedock: (lang: Lang = 'en') => $.command.register({ name: 'notedock', description: text(lang, 'register.notedockCommand'), argumentHint: text(lang, 'register.noteArg') }),
    submit: text => $.prompt.submit({ text }),
    hostInfo: lang => hostInfo($, lang),
    canonicalRoot: raw => canonicalRoot($, raw),
    makeStateDir: async host => (await runCmd($, makeStateDirCmd(host))).exitCode,
    readOpened: host => readOpened($, host),
    markOpened: (host, key, patch) => markOpened($, host, key, patch),
    saveRefresh: (host, entry) => saveRefresh($, host, entry),
    installedBinary: (host, lang) => installedBinary($, host, undefined, lang),
    ensureBinary: (host, lang) => ensureBinary($, host, () => {}, undefined, lang),
    canAutoUpdate: host => canAutoUpdate($, host),
    removeOldVersions: host => removeOldVersions($, host),
    superseded: host => onlyNewerInstalled($, host),
    requestShutdown: (host, id, version) => requestShutdown($, host, id, version),
    readHandover: (host, id) => readHandover($, host, id),
    vaultIdOf: (bin, root) => vaultIdOf($, bin, root),
    findRunning: (host, id) => findRunning($, host, id),
    startServer: (host, bin, root, id, lang) => startServer($, host, bin, root, id, lang),
    readServerInfo: (host, id) => readServerInfo($, host, id),
    setBand: band => update($, bandAtom, () => band),
    setLinks: links => update($, linksAtom, () => links),
    registerTools: ctx => registerTools($, ctx),
    randomLink: () => {
      const bytes = new Uint8Array(32)
      crypto.getRandomValues(bytes)
      return newLinkText(bytes)
    },
    hashLink: async raw => hexOf(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw))),
    loadLink: async () => {
      const value = (await $.state.get({ plugin: 'notedock', key: 'chatLink' }))?.value
      return typeof value === 'string' && FOLDER_RE.test(value) ? value : null
    },
    saveLink: async raw => {
      await $.state.set({ plugin: 'notedock', key: 'chatLink' }, raw)
    },
    exists: path => $.fs.exists(path),
    messages: () => $.session.messages(),
    fill: text => $.prompt.fill({ text, mode: 'insert' }),
    sendAsUser: text => $.prompt.submit({ text, asUser: true }),
    commandList: () => $.command.list(),
    runCommand: (command, args) => $.command.run({ command, args }),
    move: async (host, from, to) => (await runCmd($, moveCmd(host, from, to))).exitCode,
    fetch: (url, init) => $.http.fetch(url, init),
    debug: text => $.ui.log(text, { to: 'debug' }),
    claudeLanguage: () => $.settings.read({ key: 'language' }),
  }
  return { ...io, ...over }
}

function errorText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : String(e)
}

// /note の場所を、Vaultのフォルダーから見た場所（区切りは /）に直す。/ と \ の両方を区切りとみなす。
export function notePathFrom(args: string, root: string, os: Os): string {
  const typed = args.trim().replace(/^["']|["']$/g, '')
  if (!typed) return ''
  const parts = (p: string) => p.split(/[\\/]+/).filter(Boolean)
  const same = (a: string, b: string) => (os === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
  const t = parts(typed)
  const r = parts(root)
  const absolute = /^([\\/]|[A-Za-z]:)/.test(typed)
  if (absolute && t.length > r.length && r.every((p, i) => same(p, t[i]))) return t.slice(r.length).join('/')
  return t.join('/')
}

// /note と open_note に渡された場所が相対か（絶対パスと C: で始まる場所でない）。
function isRelativeNote(typed: string): boolean {
  return !/^([\\/]|[A-Za-z]:)/.test(typed.trim())
}

// サブフォルダーで始めたチャットで渡された相対の場所を、チャットのフォルダーから見た場所（Vault から見た / 区切り）に直す（0.1.17、A-004 log-067 の3A）。
// chat は root の下（pickVault が root を chat の頭から切り出すため）。.. を含む場所は直さない（null。今と同じく、そのまま渡す）。
export function underChat(path: string, chat: string, root: string): string | null {
  const parts = path.split(/[\\/]+/).filter(part => part !== '' && part !== '.')
  if (parts.includes('..')) return null
  return [...chat.slice(root.length).split(/[\\/]+/).filter(Boolean), ...parts].join('/')
}

// Vault の場所を、チャットのフォルダーの書き方（たどる前の raw）で書く（0.1.17。返事のリンクには、Claude がチャットのフォルダーの書き方で場所を書くため）。
// Vault がチャットのフォルダーより上なら、raw の終わりから、チャットのフォルダーの Vault より下の部分を外す。
// 終わりが合わない（下の部分にシンボリックリンクがあるなど）ときは、たどった先の Vault の場所を返す。
export function vaultAsWritten(raw: string, chat: string, vault: string): string {
  if (vault === chat) return raw
  const below = chat.slice(vault.length)
  const r = raw.replace(/[\\/]+$/, '')
  const fold = (p: string) => p.replace(/\\/g, '/').toLowerCase()
  return r.length > below.length && fold(r.slice(-below.length)) === fold(below) ? r.slice(0, r.length - below.length) : vault
}

// 帯の中身。このビルドでは帯はプラグインごとに1行で、並べるのはエンジン（AbovePromptList）。このModの行だけを返す。
// lang はボタンと決まった文の言語（problem の文は、作ったときの言語のまま）。
export function bandTree(band: Exclude<Band, null>, ui: any, press: (today: boolean) => void, lang: Lang = 'en'): unknown {
  const { Box, Button, Markdown } = ui
  const open = (today: boolean) =>
    Button({ key: today ? 'notedock-today' : 'notedock-open', label: text(lang, today ? 'register.todayNote' : 'register.openNote'), onPress: () => press(today) })
  const note = (text: string) => Markdown({ key: 'notedock-band', text, dimColor: true })
  let row: unknown[]
  switch (band.kind) {
    case 'button':
      row = band.today ? [open(false), open(true)] : [open(false)]
      break
    case 'preparing':
      row = [note(text(lang, 'register.preparing'))]
      break
    case 'updating':
      row = [note(text(lang, 'register.updating'))]
      break
    case 'starting':
      row = [note(text(lang, 'register.starting'))]
      break
    case 'opening':
      row = [note(text(lang, 'register.opening'))]
      break
    case 'replacing':
      row = [note(text(lang, 'register.replacing'))]
      break
    case 'problem':
      row = band.button ? [note(band.text), open(false)] : [note(band.text)]
      break
  }
  return Box({ key: 'notedock-row', flexDirection: 'row', gap: 1, children: row })
}

type Base =
  | { kind: 'skip' } // 何もしない（場所をたどれない、ホームなど）
  | { kind: 'problem'; text: string } // 帯に理由だけを出す
  // root は開く Vault、chat はチャットのフォルダー（サブフォルダーで始めたチャットでは root の下。0.1.17、BL-068）
  // raw は Vault の場所を、チャットのフォルダーの書き方（たどる前）で書いたもの（返事のリンクの読み取りに使う。0.1.17、BL-069）
  | { kind: 'ok'; host: HostInfo; root: string; key: string; chat: string; raw: string }

// Modが送った「開いてください」の頼み。
type Sent = {
  text: string
  at: number
  today: boolean
  turnId: string | null
  turnStart: number // 0＝まだ取りかかっていない
  confirmed: boolean // turn.start で番が始まったのを見た（submit が返った時刻は仮）
  retried: boolean
  req: number // どの押した回の頼みか
  link: string | null // 開くリンクに付けた、このチャットの番号（頼み直しにも付ける）
}

// version は、このModのバージョン（テストでは差し替える）。サーバーを入れ替えるかどうかを、これと比べて決める。
export function createNotedock(opts: { version?: string } = {}) {
  const mine = opts.version ?? VERSION
  let io: Io = null as unknown as Io // session.start で受け取る。裏の処理はこれを使う
  let basePromise: Promise<Base> | null = null
  let base: Base | null = null
  let stage: 'init' | 'waitScreen' | 'noScreen' | 'screen' | 'off' = 'init'
  let attached = false
  let commandProblem: string | null = null
  let req = 0 // 押した回の番号。古い回の結果で今の帯を書き換えないため
  let activateP: Promise<boolean> | null = null
  let screenTimer: { cancel: () => void } | null = null

  // 見張りを始めたあとの状態
  let vaultId: string | null = null
  let active = false
  let toolsDone = false
  let toolCtx: ToolContext | null = null // ツールを登録したときの場所。登録する前は null（呼ばれても何もしない）
  let toolProblem: string | null = null // ツールを登録できなかった理由。/note の返事に添える
  let toolsBusy = false
  let lastToolTry = 0
  let cleaned = false // 古いバージョンのフォルダーを消し終えた
  let cleanBusy = false
  let cleanSince = 0 // 消し始めた時刻（0は、まだ消そうとしていない）。ここから2分は10秒おき、そのあとは10分おきに消し直す
  let stopWindowUntil = 0 // 止める指示が通ったあと、この時刻までは、自分のバージョンが動いていなくても消し直す
  let mineRunning = false // 最後に見張りが見たのが、自分のバージョンのサーバー
  let lastClean = 0
  // 入れ替えの案内。until 0 は、次に描くときに10分後に決める。Infinity は、このチャットのあいだ出し続ける（3回やり直しても入れ替えられなかったとき）
  let replaceNote: { text: string; until: number } | null = null
  let stopSeen = false // 止める指示が通ったことがある（2回目以降は、消し直しを10秒おきに数え直さない）
  let superseded = false // 新しいバージョンのModが入っている（自分のファイルが無い）。新しいチャットを案内する
  // チャットが始まったときから、自分のファイルが無く新しいバージョンのフォルダーがあった。新しいバージョンを入れたあとで
  // 古いModに戻した（作業場所の開発用のModも同じ）とみなし、このチャットでは案内を出さず、いつもどおりダウンロードして使う。
  // 始まったチャットには入れてあるModが読み込まれ、開いているチャットは、読み込み直すまで前のModのまま（公式の説明）。
  let startedSuperseded = false
  // 押さずに新しい版をダウンロードした回（0.1.19、log-083 の 3C）
  let autoTries = 0 // 試した回数。置けたあとでファイルが消されることもある（ウイルス対策の隔離など）ので、置けた回も数える
  let autoNext = 0 // この時刻までは、次を始めない
  let autoP: Promise<string | null> | null = null
  let watcher: ReturnType<typeof createWatcher> | null = null
  let watchState: WatchState | null = null
  let tickBusy = false
  let today = false
  let lastTick = 0
  let lastSettings = 0
  let lastOpened = 0
  let lastNeed = 0
  let needSeen = 0 // 最後に見た need-ticket.json の at
  let needBusy = false

  // 帯
  let baseBand: Band = null // 見張りを始める前の帯
  let pressStage: 'preparing' | 'starting' | 'opening' | null = null
  let notice: { band: Band; until: number } | null = null
  let linkOpened = false // このチャットが鍵つきのリンク（ノートを開く、/note、open_note）を出したことがある。返事のリンクの「NoteDock」はこのときだけ（0.1.17 のまま）
  let linkStarted = 0 // この結び付けを作った時刻（link.json の started。画面のつなぎ直しの一覧で、同じフォルダーのチャットを見分ける）
  let pickedSeen = -1 // 画面がこのチャットを選んでつないだ印（picked.json の at）の、最後に見た値。-1 はまだ読んでいない
  let chatEnded = false // このチャットが終わった（session.end。/clear は除く）。session.start がまた来たら戻す
  let ends = 0 // 終わった回数。結び付けを作っている途中や $.state から戻している途中で終わったかを見分ける
  let lastAutoLink = 0 // 押していないチャットの結び付けを最後に作ろうとした時刻
  let lastRevive = 0 // 止まった見張りを最後に試し直した時刻か、見張りが止まった時刻
  let prevKind = '' // 前の見回りの見張りの状態（止まり直したかを見分ける）
  let reviving: string | null = null // 試し直しているあいだも出し続ける、止まったときの理由（帯を「起動中」に替えない）
  let busy = false // 押したあと、button か problem に戻るまで true（二度押しを受け付けない）
  let queued: { today: boolean; req: number } | null = null
  let shown = 'null'
  let linksShown: string | undefined // 最後に書いた chatLinks（undefined は、まだ書いていない）
  let sent: Sent | null = null
  // 表示の言語（0.1.8）。帯・知らせ・/note の返事・エディターのチャット欄に書く文に使う。
  // 始まったときは Claude Code の language だけで決め、保存フォルダーが分かってからは language.json（NoteDock 全体の設定）も読む（refreshLang）。
  let lang: Lang = 'en'
  let lastLang = 0
  const say = (key: string, params?: Record<string, string | number>) => text(lang, key, params)

  // チャット欄。エディターを開いたこのチャットが作った番号（link）に結び付いたエディターだけと、送る・引用・会話の記録をやり取りする。
  let link: { hash: string } | null = null // このチャットの結び付けのフォルダーの名前（推測できない乱数のハッシュ）
  let binds: { h: string; until: number }[] = [] // まだ使える結び付けの合図のハッシュと期限
  let endedWhy = 'unknown' // 最後にチャットが終わった理由（「終わった」の印に書く）
  let bindsLoaded = false // Modを読み込み直したあと、link.json から合図を戻したか
  let linkP: Promise<void> | null = null
  let restoreP: Promise<void> | null = null
  let chatDir: string | null = null // Vault別フォルダーがあると確かめた場所
  let chatInitFor = '' // どの番号の結び付けのフォルダーで、残っていた頼みを読んだか
  let chatInitP: Promise<void> | null = null
  let lastAsk = 0 // 最後に見た引用の頼み（askChat）の時刻
  let lastSend = 0 // 最後に見た送る文（sendChat）の時刻
  let lastReplied = 0 // 返事（または送れなかったこと）を書き終えた送る文の時刻
  // 送ったが、まだ番が始まっていない文。command はスラッシュコマンドとして動かした名前、context はその番に添える案内。
  let pending: { text: string; at: number; command?: string; context?: string | null } | null = null
  let commands: ChatCommand[] = [] // チャット欄に出すスラッシュコマンド（log.json に入れてエディターへ渡す）
  let builtins: Set<string> = new Set() // Claude Code に最初からあるコマンドの名前（送られても動かさない）
  let sentCommands: string[] = [] // チャット欄から動かしたコマンドの名前（送った順）
  let commandsAt = -Infinity // 一覧を最後に読んだ時刻
  let chatTurn: { turnId: string; at: number } | null = null // 送った文で始まった番
  let working: { since: number } | null = null // Claudeの作業中
  let logDirty = true
  let logWritten = 0
  let lastChat = 0
  let chatBusy = false
  let lastBeat = 0
  let title = '' // エディターに出す、このチャットの名前（分かる範囲で）
  let titleFixed = false // 本人の発言から名前を決めた

  const now = async (use: Io = io): Promise<number> => use.now()
  const delay = (ms: number) => new Promise<void>(resolve => io.after(ms, () => resolve()))
  const vaultDir = () => (base?.kind === 'ok' && vaultId ? vaultDirOf(base.host, vaultId) : null)

  // use：読み書きに使う口。省けばこのチャットの口（io）。ツールの呼び出しからは、そのフックの $ から作った口を渡す（open_note）。
  async function readJson(path: string, use: Io = io): Promise<any> {
    try {
      return JSON.parse(await use.read(path))
    } catch {
      return null
    }
  }

  // 表示の言語（0.1.8）。エディターを開くリンクを作るたびに、language.json と Claude Code の language を読み直して決める。
  // どちらも読めなければ en。
  async function editorLang(use: Io = io): Promise<Lang> {
    const next = await readLang(use)
    // 変わったら、会話の記録（道具の種類などの文）も書き直す。
    if (next !== lang) logDirty = true
    lang = next
    return lang
  }

  // 帯の言語を読み直す（SETTINGS_MS ごと）。変われば帯を描き直す。
  async function refreshLang(): Promise<void> {
    const before = lang
    await editorLang()
    if (lang !== before) await render()
  }

  // language.json は保存フォルダーの一番上にあり、どの Vault でも同じ（本人の決定 A-004 log-026）。Vault ごとの settings.json の language は読まない。
  async function readLang(use: Io = io): Promise<Lang> {
    const settings = base?.kind === 'ok' ? await readJson(joinPath(base.host.os, base.host.stateDir, 'language.json'), use) : null
    let claude: unknown
    try {
      claude = await use.claudeLanguage()
    } catch {
      claude = undefined
    }
    return resolveLang(settings, claude)
  }

  // open-pending.json：画面が「開き直しています…」を出すかどうかに使う。秘密は書かない。
  async function writePending(until: number): Promise<void> {
    const dir = vaultDir()
    if (!dir || base?.kind !== 'ok') return
    try {
      await io.write(joinPath(base.host.os, dir, 'open-pending.json'), JSON.stringify({ until }))
    } catch {
      // 書けなくても開く処理は続ける。画面はいつもの文を出す。
    }
  }

  // 今の状態から帯を決めて、変わったときだけ書く。
  async function render(): Promise<void> {
    if (stage !== 'screen') return
    const t = await now()
    if (notice && t >= notice.until) notice = null
    if (replaceNote && replaceNote.until === 0) replaceNote.until = t + HINT_MS
    if (replaceNote && t >= replaceNote.until) replaceNote = null
    const guide: Band = { kind: 'problem', text: say('register.newer'), button: false }
    let band: Band
    // 押したあと、入れ替えを待っているあいだは、起動中ではなく入れ替え中と出す。
    if (pressStage === 'starting' && watchState?.kind === 'replacing') band = superseded ? guide : { kind: 'replacing' }
    else if (pressStage) band = { kind: pressStage }
    else if (notice) band = notice.band
    else if (active && watchState) {
      if (watchState.kind === 'running') band = replaceNote ? { kind: 'problem', text: replaceNote.text, button: true } : { kind: 'button', today }
      else if (superseded) band = guide
      else if (watchState.kind === 'stopped') band = { kind: 'problem', text: watchState.problem, button: true }
      // 止まった見張りを黙って試し直しているあいだは、止まったときの帯のまま（知らせるのは止まった1回だけ）。
      else if (reviving !== null && watchState.kind !== 'replacing') band = { kind: 'problem', text: reviving, button: true }
      else if (watchState.kind === 'replacing') band = { kind: 'replacing' }
      else band = { kind: 'starting' } // 起動中と、失敗のあとに少し待っているとき
    } else band = superseded ? guide : baseBand
    // 言語だけが変わったときも描き直す（ボタンと決まった文は、描くときの言語で出る）。
    const s = band ? JSON.stringify([band, lang]) : 'null'
    if (s === shown) return
    shown = s
    // 前と同じオブジェクト（baseBand など）を渡すと、同じ値の書き込みを飛ばすエンジンでは、言語だけ変わったときに描き直されない。毎回写して渡す。
    await io.setBand(band && { ...band })
  }

  // 返事の中のノートのリンクの後ろに「NoteDock」のリンクを足すための値を書く（0.1.17、BL-069、A-004 log-066）。
  // 値を入れるのは、このチャットで NoteDock を開いていて、サーバーが動いているときだけ。「このチャットで開いている」は、
  // このチャットの番号（link）があること：帯の「ノートを開く」、/note、open_note のどれかで、このチャットが鍵つきのリンクを出した。
  // アプリのブラウザーのパネルは、このチャットで開いたサーバーのタブにだけ localhost のリンクを送るので、ほかのチャットでは出さない。
  // サーバーがこのModより古い版のあいだも出さない（A-004 log-067）。読み込み直しで番号が $.state から戻ると、
  // 古いサーバーのままでも番号があるので、ここで版を見る（0.1.18、log-078）。
  async function renderLinks(): Promise<void> {
    let value: ChatLinks = null
    if (stage === 'screen' && base?.kind === 'ok' && active && link && linkOpened && watchState?.kind === 'running' && takesLink(watchState.running.version)) {
      const roots = base.raw && base.raw !== base.root ? [base.root, base.raw] : [base.root]
      value = { port: watchState.running.port, roots, os: base.host.os, lang }
    }
    const s = JSON.stringify(value)
    if (s === linksShown) return
    linksShown = s
    try {
      await io.setLinks(value)
    } catch {
      linksShown = undefined // 書けなければ、次の見回りで書き直す
    }
  }

  function getBase(): Promise<Base> {
    basePromise ??= computeBase().then(b => (base = b))
    return basePromise
  }

  // チャットのフォルダーを読み、NoteDock を使えるかを判定する。
  async function computeBase(): Promise<Base> {
    const host = await io.hostInfo(lang)
    if ('problem' in host) return { kind: 'problem', text: host.problem }
    const raw = String((await io.root()) ?? '')
    // $.fs はネットワーク上の場所を断るので、canonicalRoot より先に見る。
    if (raw.startsWith('\\\\') || raw.startsWith('//')) return { kind: 'problem', text: say('register.network') }
    const root = await io.canonicalRoot(raw)
    if (!root) return { kind: 'skip' }
    const why = refusedReason(root, host)
    if (why === 'network') return { kind: 'problem', text: say('register.network') }
    if (why === 'broad') return { kind: 'skip' }
    // 上の階層で「ノートを開く」を押したことがあれば、その Vault を開く（0.1.17、BL-068、A-004 log-062・log-065）。
    const vault = pickVault(root, host, await io.readOpened(host))
    return { kind: 'ok', host, root: vault, key: rootKey(vault, host.os), chat: root, raw: vaultAsWritten(raw, root, vault) }
  }

  // 予備のチャット（~/.claude/spares/ で始まり、メッセージを送ると選んだフォルダーへ移る）では、
  // 開始時に読んだフォルダーが予備のフォルダーのままになる。押したとき、/note のとき、見張りを始める前の30秒ごとの見直し（pollOpened）で取り直す。
  // 開始したあとに上の階層のフォルダーが opened.json に入ったときも、ここで上の Vault へ差し替わる（0.1.17、BL-068）。
  // 差し替えるのは、まだ開いていないときに、新しい判定が ok で、前と違うフォルダーのときだけ。
  // それ以外（消えたフォルダーで skip になった、読めない、同じフォルダー）は、前の判定のまま進む（0.1.0 と同じ動き）。
  let refreshP: Promise<void> | null = null
  function refreshBase(fromPress: boolean): Promise<void> {
    // 押した側は、/note の取り直しが動いていればそれを待ってから、自分でもう一度取り直す
    // （/note の側は、押したあと busy になると差し替えずに終わるため）。
    if (fromPress) return (refreshP ?? Promise.resolve()).then(() => refreshOnce(true))
    refreshP ??= refreshOnce(false).finally(() => (refreshP = null))
    return refreshP
  }

  async function refreshOnce(fromPress: boolean): Promise<void> {
    const opening = () => active || activateP !== null || (!fromPress && busy)
    try {
      const before = await getBase()
      if (opening()) return
      const next = await computeBase()
      // 前の判定が ok でないとき（ホームなど）は、帯も見回りも始まっていないので差し替えない。
      if (opening() || before.kind !== 'ok' || next.kind !== 'ok' || before.key === next.key) return
      base = next
      basePromise = Promise.resolve(next)
      vaultId = null
      toolCtx = null
      chatDir = null
      chatInitP = null
      chatInitFor = ''
      needSeen = 0
      try {
        await io.saveRefresh(next.host, { at: await now(), from: before.root, to: next.root })
      } catch {
        // 記録できなくても、差し替えは保ち、押したあとの処理も止めない
      }
    } catch {
      // 読めなければ、前の判定のまま進む
    }
  }

  async function hasScreen(use: Io = io): Promise<boolean> {
    try {
      return (await use.surfaces()).length > 0
    } catch {
      return false
    }
  }

  // 裏の処理の始まり。session.start から $.clock.after(0) で呼ぶ。
  async function boot(): Promise<void> {
    void restoreLink()
    await editorLang()
    const b = await getBase()
    if (b.kind === 'skip') {
      stage = 'off'
      return
    }
    if (attached || (await hasScreen())) return onScreen()
    screenTimer?.cancel() // 同じModに session.start がまた来たときに、前の見回りを残さない
    stage = 'waitScreen'
    const started = await now()
    screenTimer = io.every(LOOP_MS, () => {
      void (async () => {
        if (stage !== 'waitScreen') return
        if (await hasScreen()) return onScreen()
        if ((await now()) - started >= SCREEN_WAIT_MS) {
          // 画面のないチャット。あとで session.attach が来るか、30秒ごとの見直しで画面が付いていたら続ける。
          stage = 'noScreen'
          screenTimer?.cancel()
          screenTimer = io.every(OPENED_MS, () => {
            void (async () => {
              if (await hasScreen()) await onScreen()
            })().catch(() => {})
          })
        }
      })().catch(() => {})
    })
  }

  async function onScreen(): Promise<void> {
    if (stage === 'screen' || stage === 'off') return
    stage = 'screen'
    screenTimer?.cancel()
    const b = base!
    if (b.kind === 'problem') {
      baseBand = { kind: 'problem', text: b.text, button: false }
      return render()
    }
    if (b.kind !== 'ok') return
    io.every(LOOP_MS, () => {
      void step().catch(() => {})
    })
    baseBand = { kind: 'button', today: false }
    lastOpened = await now()
    // /note と /notedock を登録できなかった理由は、10分だけ出す。そのあとは、いつもの帯に戻す。
    if (commandProblem) notice = { band: { kind: 'problem', text: commandProblem, button: true }, until: lastOpened + HINT_MS }
    try {
      startedSuperseded = await io.superseded(b.host)
    } catch {
      startedSuperseded = false
    }
    const opened = await io.readOpened(b.host)
    if (opened[b.key]) {
      const have = await ownBinary(b)
      if (typeof have === 'string') await startWith(b, have)
      else if (have) baseBand = { kind: 'problem', text: have.problem, button: true }
    }
    await render()
  }

  // 押したことのあるフォルダーで、自分のバージョンのファイルを用意する（呼ぶ側が、画面と opened.json を確かめてから呼ぶ）。
  // 新しい版のModが届いて、ファイルがまだ無いときは、押さなくてもダウンロードする。返すのは installedBinary と同じ形。
  async function ownBinary(b: Extract<Base, { kind: 'ok' }>): Promise<string | { problem: string } | null> {
    const l = lang
    const have = await io.installedBinary(b.host, l)
    if (typeof have === 'string') return have
    // 確かめられなかったときは、ファイルが残っている。取り直さず、失敗にも数えず、次の見回りで確かめ直す。
    if (have && isUnchecked(have.problem, l)) return have
    if (autoP) return autoP
    if (autoTries >= AUTO_GAPS.length || (await now()) < autoNext || !(await io.canAutoUpdate(b.host))) return have
    if (busy) return have // 押した処理が自分でダウンロードする
    autoP ??= autoDownload(b).finally(() => (autoP = null))
    return autoP
  }

  async function autoDownload(b: Extract<Base, { kind: 'ok' }>): Promise<string | null> {
    baseBand = { kind: 'updating' }
    await render()
    let bin: string | null = null
    try {
      const got = await io.ensureBinary(b.host, lang)
      if ('bin' in got) bin = got.bin
    } catch {
      // 失敗として扱う。
    }
    autoTries++
    autoNext = (await now()) + (AUTO_GAPS[autoTries] ?? 0)
    await refreshBase(false) // 30秒ごとの見直しより早く終わると、待つあいだにチャットのフォルダーが替わったことに気づいていない（startWith が見る）
    if (bin !== null) baseBand = { kind: 'starting' }
    else {
      // 次を待つあいだは、ふだんのボタンに戻す。3回で止めたあとも、ほかのチャットがファイルを置けば pollOpened が使う。
      baseBand = autoTries < AUTO_GAPS.length ? { kind: 'button', today: false } : { kind: 'problem', text: say('register.updateFailed'), button: true }
    }
    await render()
    return bin
  }

  // 用意できたファイルで見張りを始める。待つあいだにフォルダーが替わっていたら（そこは押されていないかもしれない）、次の見回りに任せる。
  async function startWith(b: Base, file: string): Promise<boolean> {
    if (base === b) return activate(file)
    baseBand = { kind: 'button', today: false }
    return false
  }

  // サーバーのファイルがあるとき：Vaultを調べ、ツールを登録し、見張りを始める。
  function activate(file: string): Promise<boolean> {
    if (active) return Promise.resolve(true)
    // 押したときと、30秒ごとの見直しが重なっても、同じ処理の結果を待つ。
    activateP ??= activateOnce(file).finally(() => (activateP = null))
    return activateP
  }

  async function activateOnce(file: string): Promise<boolean> {
    if (base?.kind !== 'ok') return false
    {
      const host = base.host
      const root = base.root
      const id = await io.vaultIdOf(file, root)
      if (!id) {
        baseBand = { kind: 'problem', text: say('register.vaultCheckFailed'), button: true }
        return false
      }
      vaultId = id
      // ツールは、画面のあるチャットで、押したことのあるフォルダーのときだけ登録する（ここに来るのはそのときだけ）。
      if (!toolCtx) {
        toolCtx = { host, root, vaultId: id }
        await tryTools() // 登録できなくても、見張りは始める。裏の処理が30秒ごとに登録し直す
      }
      watcher = createWatcher({
        find: () => io.findRunning(host, id),
        // 新しいバージョンに譲ったあと10分は、起動し直さない（新しいバージョンのサーバーを待つ）。
        // 自分のファイルが片づけられていれば、起動せずに新しいチャットを案内する。
        start: async (): Promise<Started> => {
          if (await handoverHeld(host, id)) return { held: true }
          if (await nowSuperseded(host)) {
            superseded = true
            return { held: true }
          }
          return io.startServer(host, file, root, id, lang)
        },
        now: () => io.now(),
        after: (ms, fn) => io.after(ms, fn),
        version: mine,
        shutdown: () => io.requestShutdown(host, id, mine),
        onReplace: replaced,
        lang: () => lang,
      })
      needSeen = Number((await readJson(joinPath(host.os, vaultDirOf(host, id), 'need-ticket.json')))?.at) || 0
      active = true
      lastTick = lastSettings = lastLang = await now()
      void autoLink().catch(() => {})
      void refreshLang().catch(() => {})
      void tick()
      void readToday()
      return true
    }
  }

  // ツールを登録する。全部登録できたときだけ toolsDone にする。断られたら理由を覚え、/note の返事に添える。
  async function tryTools(): Promise<void> {
    if (toolsDone || !toolCtx || toolsBusy) return
    toolsBusy = true
    try {
      lastToolTry = await now()
      let failed: ToolFailure[]
      try {
        failed = (await io.registerTools(toolCtx)) ?? []
      } catch (e) {
        failed = [{ name: 'set_appearance, set_vault_settings, set_language, open_note', reason: errorText(e) }]
      }
      if (failed.length === 0) {
        toolsDone = true
        toolProblem = null
      } else {
        const list = failed.map(f => say('register.toolFailure', { name: f.name, reason: f.reason })).join(say('register.listSeparator'))
        toolProblem = say('register.toolsFailed', { list })
      }
    } finally {
      toolsBusy = false
    }
  }

  async function tick(): Promise<void> {
    if (!watcher || tickBusy) return
    tickBusy = true
    try {
      const t0 = await now()
      watchState = await watcher.tick(t0)
      // 止まった時刻から10分を数える（止まった直後に番が始まっても、すぐには試し直さない）。
      // 試し直しのあと一度動いてからまた止まったときも、止まり直した時刻から数える（前の状態が stopped でなければ、新しく止まった）。
      if (watchState.kind === 'stopped' && prevKind !== 'stopped') lastRevive = t0
      prevKind = watchState.kind
      afterWatch(watchState)
      await render()
    } finally {
      tickBusy = false
    }
  }

  async function handoverHeld(host: HostInfo, id: string): Promise<boolean> {
    try {
      return handoverHolds(await io.readHandover(host, id), mine, await now())
    } catch {
      return false
    }
  }

  // チャットの途中で、自分のファイルが無く新しいバージョンのフォルダーがある状態になったか（新しいバージョンのModが入れ替えて、
  // 片づけた）。始まったときからその状態だったチャットでは、案内しない（startedSuperseded）。
  async function nowSuperseded(host: HostInfo): Promise<boolean> {
    if (startedSuperseded) return false
    try {
      return await io.superseded(host)
    } catch {
      return false
    }
  }

  // 見張りが見たサーバーのバージョンで、案内と片づけを決める。
  // 自分と同じか新しいバージョンが動いていれば、入れ替えの失敗の案内は消す（ほかのチャットが入れ替えた）。
  // 自分のバージョンが動いているのを確かめたときだけ、古いバージョンのフォルダーを消す（step が、決まった間隔で消し直す）。
  function afterWatch(st: WatchState): void {
    if (st.kind === 'running') reviving = null
    else if (st.kind === 'stopped') reviving = null
    const v = st.kind === 'running' ? st.running.version : null
    const c = typeof v === 'string' && VERSION_RE.test(v) ? compareVersions(v, mine) : null
    mineRunning = c === 0
    if (c !== null && c >= 0) {
      replaceNote = null
      superseded = false
    }
  }

  // 入れ替えの知らせ。見張りの中から呼ばれるので、待たずに返る。
  function replaced(e: ReplaceEvent): void {
    // refused の帯は10分で消す。failed・timeout は、古いサーバーが止まりかけのまま残ると保存が断られ続けるので、出し続ける。
    if (e.kind === 'failed') {
      replaceNote = e.reason === 'refused'
        ? { text: say('register.replaceRefused', { why: say(REPLACE_WHY[e.reason]) }), until: 0 }
        : { text: say('register.replaceFailed', { why: say(REPLACE_WHY[e.reason]) }), until: Infinity }
    } else if (e.kind === 'legacy') replaceNote = { text: say('register.legacy'), until: 0 }
    else if (stopSeen) {
      // やり直しで、もう一度止める指示が通った。自分のバージョンが動いていなくても消し直せる時間だけを延ばす。
      // 10秒おきに消し直すのは、最初に通ったときから2分だけ（cleanSince は数え直さない）。
      void (async () => {
        stopWindowUntil = (await now()) + CLEAN_RETRY_LIMIT_MS
      })().catch(() => {})
    } else {
      // 止める指示が通った。止まるのを待たずに、古いバージョンのフォルダーを消す（消し直しの間隔も、ここから数え直す）。
      stopSeen = true
      cleaned = false
      void (async () => {
        const t = await now()
        cleanSince = t
        stopWindowUntil = t + CLEAN_RETRY_LIMIT_MS
        lastClean = t
        await clean()
      })().catch(() => {})
    }
  }

  async function clean(): Promise<void> {
    if (cleanBusy || base?.kind !== 'ok') return
    cleanBusy = true
    try {
      let ok: boolean
      try {
        ok = (await io.removeOldVersions(base.host)) !== false
      } catch {
        ok = false
      }
      if (ok) {
        cleaned = true
        cleanSince = 0
        stopWindowUntil = 0
      }
    } finally {
      cleanBusy = false
    }
  }

  async function readToday(): Promise<void> {
    const dir = vaultDir()
    if (!dir || base?.kind !== 'ok') return
    const root = (await readJson(joinPath(base.host.os, dir, 'settings.json')))?.periodic?.root
    today = typeof root === 'string' && root.trim() !== ''
    await render()
  }

  // まだ見張っていないフォルダー：ほかのチャットで押されて、ファイルも置かれたら見張りを始める。
  async function pollOpened(): Promise<void> {
    if (base?.kind !== 'ok' || active || busy) return // 押した処理の最中は、押した処理に任せる
    // 予備のチャットがメッセージを送って Vault へ移ったことに、押さなくても気づけるよう、フォルダーを取り直す（0.1.18、4回目のレビュー）。
    // 待つあいだに押されたら、押した処理が自分で取り直すので、ここでは何もしない。
    await refreshBase(false)
    if (base?.kind !== 'ok' || active || busy) return
    const b = base
    const opened = await io.readOpened(b.host)
    if (!opened[b.key]) return
    const have = await ownBinary(b)
    if (typeof have === 'string') {
      await startWith(b, have)
      await render()
    }
  }

  function inWindow(s: Sent, t: number): boolean {
    return s.confirmed ? t <= s.turnStart + RETRY_WINDOW_MS : t < s.at + OPEN_WAIT_MS
  }

  // need-ticket.json を見る。頼んだ番の窓の中なら1回だけ頼み直す。窓の外なら案内だけを出す。
  async function checkNeed(t: number): Promise<void> {
    const dir = vaultDir()
    if (!dir || base?.kind !== 'ok') return
    const need = await readJson(joinPath(base.host.os, dir, 'need-ticket.json'))
    const at = Number(need?.at) || 0
    if (at <= needSeen) return
    needSeen = at
    // hadKey: false は、画面が鍵の無い場所で開かれただけ（Claudeが preview_start で鍵の無い場所を読んでから
    // 鍵付きの場所へ移る、ふつうの開き方の途中でも起きる）。開くのに失敗したのではないので、窓の中でも外でも、
    // 頼み直しにも案内にも使わない（帯も変えない）。
    // hadKey の無い need-ticket.json（hadKey を書く前のサーバー）は、前と同じく「鍵を断られた」とみなす。
    // こうしておけば、サーバーが古いままでも頼み直しが黙って止まることはない。
    if (need?.hadKey === false) return
    if (sent && inWindow(sent, t)) {
      if (sent.turnStart && at > sent.turnStart && !sent.retried) await retry(sent)
      return // 窓の中では、何度来ても、ほかには何もしない
    }
    const until = Number((await readJson(joinPath(base.host.os, dir, 'open-pending.json')))?.until) || 0
    if (until > t) return // ほかのチャットが頼んでいるところ
    // よそから送られても、Claudeが勝手に動かないよう、頼まずに案内だけを出す。
    notice = { band: { kind: 'problem', text: say('register.hint'), button: true }, until: t + HINT_MS }
    await render()
  }

  // 頼み直しは1回だけ。そのときの鍵を読む（Claudeの作業で待たされて、鍵が切れていた場合のため）。
  async function retry(s: Sent): Promise<void> {
    s.retried = true
    const info = base?.kind === 'ok' && vaultId ? await io.readServerInfo(base.host, vaultId) : null
    // 鍵が読めなければ頼めない。開いている途中の帯を終わらせ、押し直してもらう（fail が open-pending も0にする）。
    if (!info?.ticket) return fail(say('register.hint'), s.req)
    // 最初の合図は、ほかのタブが使ったかもしれないので、頼み直しでは新しい合図を付ける。
    const code = s.link ? await ensureLink() : null
    submit(retryPrompt({ port: info.port, ticket: info.ticket, today: s.today, link: code, lang: await editorLang() }), s.req, () => {})
    await writePending(0)
  }

  // Claudeに頼む（asUser は付けない。Modからの依頼として届ける）。
  // 返るのはClaudeが取りかかったとき、または作業中の番のうしろに並んだとき（だから時刻は仮）。
  // drop か失敗なら帯に理由を出す。r は押した回の番号。古い回の結果は捨てる。
  function submit(text: string, r: number, onStart: (t: number) => void | Promise<void>): void {
    let p: Promise<any>
    try {
      p = Promise.resolve(io.submit(text))
    } catch (e) {
      p = Promise.reject(e)
    }
    p.then(
      async result => {
        if (result && typeof result === 'object' && result.drop) return fail(say('register.askFailed', { why: String(result.drop) }), r)
        if (r === req) await onStart(await now())
      },
      error => fail(say('register.askFailed', { why: errorText(error) }), r),
    ).catch(() => {})
  }

  async function fail(text: string, r: number = req): Promise<void> {
    if (r !== req) return // 古い回の結果
    pressStage = null
    busy = false
    // 頼めなかったので、画面やほかのチャットが「開き直しています」と15分待たないよう、期限を消す。
    if (sent?.req === r) {
      sent = null
      await writePending(0)
    }
    notice = { band: { kind: 'problem', text, button: true }, until: (await now()) + HINT_MS }
    await render()
  }

  // submit が返った時刻は仮に使うだけ。turn.start で番が始まったのを見たら、その時刻で数え直す。
  async function markTurnStarted(s: Sent, t: number, confirmed: boolean): Promise<void> {
    if (s.confirmed) return
    if (!confirmed && s.turnStart) return
    s.turnStart = Math.max(s.turnStart, t)
    s.confirmed = confirmed
    if (sent === s) await writePending(s.turnStart + RETRY_WINDOW_MS)
  }

  // 新しいチャットを案内する帯にして、押した処理を終える（ダウンロードはしない）。
  async function showSuperseded(r: number): Promise<void> {
    if (r !== req) return
    superseded = true
    pressStage = null
    busy = false
    await render()
  }

  async function finishOpening(): Promise<void> {
    if (pressStage !== 'opening') return
    pressStage = null
    busy = false
    await render()
  }

  // 押したあとの処理。ボタンのフックの外（裏の処理）で動く。
  async function pressWork(pressedToday: boolean, r: number): Promise<void> {
    await refreshBase(true)
    if (base?.kind !== 'ok') return fail(say('register.folderUnusable'), r)
    const host = base.host
    try {
      if ((await io.makeStateDir(host)) !== 0) return fail(say('register.stateDirFailed'), r)
      await io.markOpened(host, base.key, { at: await now() })
      // 新しいバージョンのModが入っている、または新しいバージョンに譲ったばかりのときは、ダウンロードしない。
      // 置いてある自分のファイルか、動いている新しいバージョンのサーバーだけを使う。
      let file: string | null = null
      const hold = (await nowSuperseded(host)) || (vaultId !== null && (await handoverHeld(host, vaultId)))
      if (hold) {
        if (!active) {
          const have = await io.installedBinary(host, lang)
          if (typeof have !== 'string') return showSuperseded(r)
          file = have
        }
      } else {
        const got = await io.ensureBinary(host, lang)
        if ('problem' in got) return fail(got.problem, r)
        file = got.bin
      }
      if (file !== null && !(await activate(file))) return fail(say('register.vaultCheckFailed'), r)
      if (r !== req) return
      pressStage = 'starting'
      await render()
      // 押す前から動いていた見張りの1回が終わるのを待つ（その古い結果を使わないため）。
      for (let i = 0; tickBusy && i < 150; i++) await delay(1000)
      if (r !== req) return
      watcher!.reset()
      const limit = (await now()) + RUN_WAIT_MS
      let st: WatchState
      for (;;) {
        st = await watcher!.tick(await now())
        if (r !== req) return
        watchState = st
        afterWatch(st)
        if (superseded && st.kind !== 'running') return showSuperseded(r)
        await render()
        if (st.kind === 'running' || st.kind === 'stopped' || (await now()) >= limit) break
        await delay(1000)
      }
      if (r !== req) return
      watchState = st
      if (st.kind !== 'running') return fail(st.kind === 'stopped' ? st.problem : say('register.serverDidNotStart'), r)
      // 鍵は、その時点の server.json から読む。
      const info = await io.readServerInfo(host, vaultId!)
      // アプリの画面があるチャットだけが、エディターのチャット欄の送り先になる。開くリンクに、このチャットの番号を付ける。
      const chat = (await hasApp()) && takesLink(st.running.version) ? await ensureLink() : null
      const openLang = await editorLang()
      if (r !== req) return
      const text = openPrompt({ port: info?.port ?? st.running.port, ticket: info?.ticket ?? st.running.ticket ?? null, today: pressedToday, link: chat, lang: openLang })
      const at = await now()
      await writePending(at + OPEN_WAIT_MS) // 頼む直前に書く
      if (r !== req) return
      const s: Sent = { text, at, today: pressedToday, turnId: null, turnStart: 0, confirmed: false, retried: false, req: r, link: chat }
      sent = s
      pressStage = 'opening'
      await render()
      submit(text, r, t => markTurnStarted(s, t, false))
    } catch (e) {
      return fail(say('register.openFailed', { why: errorText(e) }), r)
    }
  }

  // Vault別フォルダーの中のファイル。区切りはこのチャットのOSで決める。
  const os = (): Os => (base?.kind === 'ok' ? base.host.os : 'darwin')
  const cf = (dir: string, name: string) => chatFile(os(), dir, name)

  // 画面がターミナルだけのチャットは、エディターのチャット欄の送り先にしない（Claudeアプリやエディター拡張の画面があるときだけ）。
  async function hasApp(use: Io = io): Promise<boolean> {
    try {
      return (await use.surfaces()).some(s => s !== 'terminal')
    } catch {
      return false
    }
  }

  // 結び付けの合図（#s=）を読めるのは、このModと同じか新しいバージョンのサーバーの画面だけ。古い画面は #c= だけの形しか読めない。
  function takesLink(version: unknown): boolean {
    return typeof version === 'string' && VERSION_RE.test(version) && compareVersions(version, mine) >= 0
  }

  // Modを読み込み直したときは、このチャットの結び付けのフォルダーの名前を $.state から戻す（開いているエディターが、そのまま送れるように）。
  function restoreLink(use: Io = io): Promise<void> {
    restoreP ??= (async () => {
      const before = ends
      try {
        const saved = await use.loadLink()
        if (saved && !link && ends === before) link = { hash: saved }
      } catch {
        // 戻せなければ、次に開いたときに新しく作る。
      }
    })()
    return restoreP
  }

  // エディターを開くときに呼ぶ。このチャットの結び付けのフォルダー（名前は推測できない乱数）が無ければ作り、
  // 開くリンクに付ける「結び付けの合図」（一度だけ使える乱数）を作って返す。リンクに載るのは合図だけで、
  // サーバーは合図と引き換えに、そのタブだけの鍵を渡す。合図は使うか15分たつと使えなくなるので、会話の記録に残っても使い回せない。
  async function ensureLink(use: Io = io): Promise<string | null> {
    if (!(await makeLink(use))) return null
    linkOpened = true
    let code: string
    try {
      code = use.randomLink()
      if (!LINK_RE.test(code)) return null
      const t = await now(use)
      binds = [...binds.filter(b => b.until > t), { h: await use.hashLink(code), until: t + OPEN_WAIT_MS }].slice(-BIND_KEEP)
    } catch {
      return null
    }
    await beat(true, use)
    return code
  }

  // このチャットの結び付けのフォルダーを作る（まだ無ければ）。作れたら true。
  // 「ノートを開く」を押していないチャットでも、Vault が分かれば（見張りを始めたら）作り、印を書く（0.1.18、log-077 の 1A）。
  // つながっていない NoteDock のタブが、つなぎ直しの一覧からこのチャットを選べるようにするため。合図（binds）は作らない。
  async function makeLink(use: Io = io): Promise<boolean> {
    await restoreLink(use)
    if (!link) {
      linkP ??= (async () => {
        const before = ends
        const raw = use.randomLink()
        if (!LINK_RE.test(raw)) throw new Error(say('register.linkFailed'))
        const hash = await use.hashLink(raw)
        try {
          await use.saveLink(hash)
        } catch {
          // 覚えられなくても、このModが動いているあいだは使える。
        }
        // 作っているあいだにチャットが終わったら、終わったチャットの印を作らない（4回目のレビュー）。覚えた番号も消す。
        if (ends !== before) {
          await use.saveLink(null).catch(() => {})
          throw new Error('ended')
        }
        link = { hash }
        binds = []
        bindsLoaded = true
        linkStarted = 0
        linkOpened = false
        pickedSeen = -1
        // 新しい結び付けのフォルダーには、まだ何も無い。これから届く頼みは、どれも新しいものとして扱う。
        chatInitFor = hash
        lastAsk = lastSend = lastReplied = 0
        chatInitP = Promise.resolve()
      })().finally(() => (linkP = null))
      try {
        await linkP
      } catch {
        return false
      }
    }
    return true
  }

  // Vault が分かった（見張りを始めた）チャットで、アプリの画面があれば、押さなくても結び付けのフォルダーと印を作る（0.1.18、log-077 の 1A）。
  // ほかの Vault のチャットや Vault の外で始めたチャットは、ここに来ない（active にならない）。
  async function autoLink(): Promise<void> {
    if (chatEnded || stage !== 'screen' || base?.kind !== 'ok' || !vaultId || !(await hasApp())) return
    if (chatEnded || !(await makeLink())) return
    await beat(true)
  }

  // 結び付けのフォルダー。Vaultが分かっていて、フォルダーの名前があるときだけ。
  function myLinkDir(): string | null {
    if (base?.kind !== 'ok' || !vaultId || !link) return null
    return linkDir(base.host.os, vaultDirOf(base.host, vaultId), link.hash)
  }

  // つながっていない NoteDock のタブが、このチャットを選んでつないだら（サーバーが picked.json を書く）、帯に短く知らせる（0.1.18、log-076）。
  // まちがったチャットにつながったときに気づけるようにするため。Modを読み込み直した直後は、前からある印を知らせない。
  async function checkPicked(dir: string, t: number, use: Io = io): Promise<void> {
    const at = Number((await readJson(cf(dir, 'picked.json'), use).catch(() => null))?.at) || 0
    if (pickedSeen < 0) {
      pickedSeen = at
      return
    }
    if (at <= pickedSeen) return
    pickedSeen = at
    notice = { band: { kind: 'problem', text: say('register.tabLinked'), button: false }, until: t + LINKED_NOTE_MS }
    await render()
  }

  // 起動に3回失敗して止まった見張りを、黙って試し直す（0.1.18、log-076）。10分ごとと、番が始まったとき（同じく10分はあける）。
  // 試し直しても失敗したときは、帯は止まったときのまま（もう一度知らせ直さない）。
  function revive(t: number): void {
    if (!active || !watcher || watchState?.kind !== 'stopped' || t - lastRevive < REVIVE_MS) return
    // 押した処理が自分で見張りを回しているあいだ（preparing・starting）は、試し直さない（番の始まりから呼ばれたときも同じ）。
    if (pressStage === 'preparing' || pressStage === 'starting') return
    lastRevive = t
    reviving = watchState.problem
    watcher.reset()
    lastTick = 0
  }

  // 結び付けの印（link.json）を書き直す。サーバーは、この印がある結び付けのタブからだけ、送る文を受け付ける。
  // 印には、まだ使える結び付けの合図のハッシュも書く（合図そのものは書かない）。
  async function beat(force = false, use: Io = io): Promise<void> {
    const dir = myLinkDir()
    const hash = link?.hash
    if (!dir || !hash || base?.kind !== 'ok' || !vaultId) return
    const t = await now(use)
    if (!force && t - lastBeat < OWNER_BEAT_MS) return
    if (!(await hasApp(use))) return
    try {
      if (!(await use.exists(vaultDirOf(base.host, vaultId)))) return
      // Modを読み込み直したあとは、まだ使える合図を link.json から戻す（開く途中だったタブが引き換えられるように）。
      if (!bindsLoaded) {
        bindsLoaded = true
        const savedLink = await readJson(cf(dir, 'link.json'), use)
        if (!linkStarted && Number.isFinite(Number(savedLink?.started)) && Number(savedLink?.started) > 0) linkStarted = Number(savedLink.started)
        // 0.1.17 までの Mod は、開いたチャットにだけ link.json を書き、project も opened も書かない。project が無ければ、開いたチャットとみなす
        // （Mod だけを 0.1.18 に読み込み直しても、会話の表示と返事のリンクを続けるため。4回目のレビュー）。
        if (savedLink?.opened === true || (savedLink && !savedLink.closed && typeof savedLink.project !== 'string')) linkOpened = true
        const saved = savedLink?.binds
        if (Array.isArray(saved)) {
          const known = new Set(binds.map(b => b.h))
          for (const b of saved) if (b && typeof b.h === 'string' && /^[0-9a-f]{64}$/.test(b.h) && Number(b.until) > t && !known.has(b.h)) binds.unshift({ h: b.h, until: Number(b.until) })
          binds = binds.slice(-BIND_KEEP)
        }
      }
      // チャットが終わったあと（番号を捨てたあと）に、古い見回りが印を生き返らせない。
      if (link?.hash !== hash) return
      binds = binds.filter(b => b.until > t)
      if (!linkStarted) linkStarted = t
      // project と started は、つながっていない画面のつなぎ直しの一覧に出す（0.1.18、log-076）。最初に送った文（title）は一覧に出さない。
      await use.write(cf(dir, 'link.json'), JSON.stringify({ at: t, title, binds, project: baseName(base.chat), started: linkStarted, ...(linkOpened ? { opened: true } : {}) }))
      // 書いているあいだにチャットが終わっていたら、「終わった」の印を書き直し、$.state にも戻さない。
      if (link?.hash !== hash) {
        await use.write(cf(dir, 'link.json'), JSON.stringify({ at: 0, closed: true, reason: endedWhy }))
        return
      }
      lastBeat = t
      await checkPicked(dir, t, use)
      // $.state が消えていたら（/clear のあとなど）、覚え直す。
      if ((await use.loadLink().catch(() => hash)) !== hash && link?.hash === hash) await use.saveLink(hash).catch(() => {})
    } catch {
      // 書けなければ、次の見回りで書き直す。
    }
  }

  // チャット欄を使える場所（このチャットの結び付けのフォルダー）。画面のあるチャットで、Vaultが分かっていて、
  // Vault別フォルダーがあり（サーバーが一度動いた）、このチャットの番号があるときだけ。ほかのVault・ほかの番号のファイルは読まない、書かない。
  async function chatReady(): Promise<string | null> {
    if (stage !== 'screen' || base?.kind !== 'ok' || !vaultId) return null
    await restoreLink()
    const vdir = vaultDirOf(base.host, vaultId)
    if (chatDir !== vdir) {
      try {
        if (!(await io.exists(vdir))) return null
      } catch {
        return null
      }
      chatDir = vdir
    }
    const dir = myLinkDir()
    if (!dir || !link) return null
    // 読み込んだときに残っていた頼みは、もう済んだものとみなす。
    if (chatInitFor !== link.hash) {
      chatInitFor = link.hash
      chatInitP = (async () => {
        const state = (await readJson(cf(dir, 'state.json'))) as EditorState | null
        lastAsk = Number(state?.askChat?.at) || 0
        lastSend = Number(state?.sendChat?.at) || 0
        lastReplied = Number((await readJson(cf(dir, 'reply.json')))?.for) || 0
      })()
    }
    await chatInitP
    return dir
  }

  async function failReply(dir: string, at: number, why: string): Promise<void> {
    try {
      await io.write(cf(dir, 'reply.json'), JSON.stringify({ for: at, text: say('register.sendFailed', { why }), failed: true, at: await now() }))
    } catch {
      // 書けなければ、エディターは待つのをやめるボタンで抜けられる。
    }
  }

  // チャット欄に出すスラッシュコマンドの一覧。変わったら log.json を書き直す。
  // 一覧を返さないエンジン（古い版）では空のまま（エディターは一覧を出さない）。
  async function readCommands(t: number, force = false): Promise<ChatCommand[]> {
    if (!force && t - commandsAt < COMMANDS_MS) return commands
    commandsAt = t
    try {
      const list = await io.commandList()
      const next = chatCommands(list)
      builtins = builtinNames(list)
      if (JSON.stringify(next) !== JSON.stringify(commands)) {
        commands = next
        logDirty = true
      }
    } catch {
      // 読めなければ、前の一覧のまま。次の間にもう一度読む。
    }
    return commands
  }

  // チャット欄の見回りの1回分。このチャットの番号に結び付いたエディターとだけやり取りする。
  async function chatStep(t: number): Promise<void> {
    const dir = await chatReady()
    if (!dir || base?.kind !== 'ok') return
    // ターミナルだけのチャットになっていれば、印も書き直さない（40秒たつと、エディターは送れない状態になる）。
    // そのあいだに届いた送る文は、あとで遅れて送らないよう、送れなかったことを返して済ませる。
    if (!(await hasApp())) {
      const waiting = ((await readJson(cf(dir, 'state.json'))) as EditorState | null)?.sendChat
      if (waiting && waiting.at > lastSend) {
        lastSend = waiting.at
        lastReplied = waiting.at
        await failReply(dir, waiting.at, say('register.noScreen'))
      }
      return
    }
    if (working && t - logWritten > LOG_BEAT_MS) logDirty = true
    await beat()
    await readCommands(t)
    // 会話の抜粋（log.json）を書くのは、NoteDock を開いたか、画面がつないだチャットだけ（0.1.18、log-077）。
    // 押していないチャットでも印は書くが、つながるまでは会話の中身をデータフォルダーに書かない。
    if (!linkOpened && pickedSeen <= 0) await checkPicked(dir, t)
    if ((linkOpened || pickedSeen > 0) && logDirty && t - logWritten >= LOG_MIN_MS) {
      logDirty = false
      logWritten = t
      try {
        // Claudeへの「開いて」の頼みには鍵付きのURLが入るので、書く前に鍵と番号を消す（誰の発言でも）。
        const items = summarizeTranscript(await io.messages(), undefined, sentCommands, lang).map(item => ({ ...item, text: hideKeys(item.text) }))
        const project = baseName(base.chat)
        if (!titleFixed) {
          title = titleFrom(items, project, lang)
          titleFixed = title !== project
        }
        await io.write(cf(dir, 'log.json'), JSON.stringify({ working: working?.since ?? 0, items, project, title, at: t, commands }))
      } catch {
        // 書けなくても、次に会話が動いたときにもう一度書く。
      }
    }
    const state = (await readJson(cf(dir, 'state.json'))) as EditorState | null
    if (state?.askChat && state.askChat.at > lastAsk) {
      lastAsk = state.askChat.at
      try {
        await io.fill(quoteForPrompt(String(state.askChat.text ?? '')))
      } catch {
        // 入れられなければ、それまで。
      }
    }
    if (state?.sendChat && state.sendChat.at > lastSend) {
      lastSend = state.sendChat.at
      // 書かれてから時間がたった文は送らない（Modが止まっていたあいだに受け付けた文を、あとで本人の発言として入れないため）。
      if (t - state.sendChat.at > SEND_STALE_MS) {
        lastReplied = state.sendChat.at
        await failReply(dir, state.sendChat.at, say('register.tooLate'))
        return
      }
      const typed = String(state.sendChat.text ?? '').slice(0, MAX_TEXT)
      const at = state.sendChat.at
      // / で始まる文は、$.prompt.submit では送れない（エンジンが断る）。スキルと自分で作ったコマンドだけ、コマンドとして動かす。
      if (typed.startsWith('/')) return runSlash(dir, typed, at, state, t)
      // Modが送る文には、Mod自身の prompt.submit フックが呼ばれない（呼んだプラグインのフックは通らず、context も渡せない）。
      // 打った文の「@場所#L12-18」は、エンジンが読まない（Modが送る文のため）ので、Modが保存したファイルから読んで文の末尾に添える。
      // @ の行の場所は、Claude が読むチャットのフォルダーから見たもの（Vault が上の階層なら、Vault の場所を付けた絶対パスになる）。
      const mentions = await readMentions(typed, state, base.chat, base.host.os, io.read, io.realPath).catch(() => null)
      const text = withNote(typed, mentions)
      pending = { text, at }
      // Claudeが作業中なら、終わってから送られる。
      let p: Promise<any>
      try {
        p = Promise.resolve(io.sendAsUser(text))
      } catch (e) {
        p = Promise.reject(e)
      }
      p.then(
        async result => {
          if (!(result && typeof result === 'object' && result.drop)) return
          if (pending?.at === at) pending = null
          lastReplied = at
          await failReply(dir, at, String(result.drop))
        },
        async error => {
          if (pending?.at === at) pending = null
          lastReplied = at
          await failReply(dir, at, errorText(error))
        },
      ).catch(() => {})
    }
  }

  // チャット欄から送られた「/名前 引数」を、スラッシュコマンドとして動かす。一覧に無い名前（Claude Code に最初からあるもの、
  // MCP のもの、無い名前）と、「/Users/…」のような場所で始まる文は動かさず、送れなかった理由を返す。
  // @ の行は、引数に混ぜず、この番の prompt.submit で context として添える（promptSubmit を見る）。
  async function runSlash(dir: string, typed: string, at: number, state: EditorState, t: number): Promise<void> {
    if (base?.kind !== 'ok') return
    const slash = parseSlash(typed)
    const name = slash ? findCommand(await readCommands(t, true), slash.name, builtins) : null
    if (!slash || !name) {
      lastReplied = at
      const why = slash
        ? say('register.slashUnavailable', { name: slash.name })
        : say('register.slashOnly')
      return failReply(dir, at, why)
    }
    const mentions = await readMentions(slash.args, state, base.chat, base.host.os, io.read, io.realPath).catch(() => null)
    pending = { text: typed, at, command: name, context: mentions }
    // 会話の記録で、この発言だけを「/名前 引数」で出すために覚える（Modを読み込み直すと消え、その発言は隠れる）。
    sentCommands = [...sentCommands, name].slice(-MAX_SENT_COMMANDS)
    let p: Promise<any>
    try {
      p = Promise.resolve(io.runCommand(name, slash.args))
    } catch (e) {
      p = Promise.reject(e)
    }
    p.then(
      async result => {
        // 文で答えるコマンド（ほかのModのコマンドや、別の流れで動くスキル）は、番を待たずにその文を返事にする。
        // スキルや自分で作ったコマンドの多くは何も返さず、そのあと始まる番の返事を chatTurnComplete が渡す。
        const text = result && typeof result === 'object' && typeof result.text === 'string' ? result.text : ''
        if (!text.trim()) return
        if (pending?.at === at) pending = null
        lastReplied = at
        try {
          await io.write(cf(dir, 'reply.json'), JSON.stringify({ for: at, text: hideKeys(text), reason: 'command', at: await now() }))
        } catch {
          // 書けなければ、エディターは待つのをやめるボタンで抜けられる。
        }
      },
      async error => {
        if (pending?.at === at) pending = null
        lastReplied = at
        await failReply(dir, at, errorText(error))
      },
    ).catch(() => {})
  }

  // 送った文で始まった番か。コマンドの番は、始まりの文が <command-name>/名前</command-name> の形になる。
  function startsSent(turnText: string, sent: NonNullable<typeof pending>): boolean {
    return sent.command ? sameCommand(commandOfTurn(turnText), sent.command) : isSentText(turnText, sent.text)
  }

  // 番が始まった。送った文で始まった番を覚える（中身で見分ける）。
  async function chatTurnStart(e: { text: string; turnId: string }): Promise<void> {
    working = { since: await now() }
    logDirty = true
    const dir = await chatReady()
    if (!dir) return
    // 送った文の目印は、Modを読み込み直すと消える。そのときはエディターが書いた送る文と照らし合わせる。
    if (!pending) {
      const asked = ((await readJson(cf(dir, 'state.json'))) as EditorState | null)?.sendChat
      if (asked && asked.at > lastReplied) {
        const text = String(asked.text ?? '').slice(0, MAX_TEXT)
        pending = { text, at: asked.at, command: parseSlash(text)?.name }
      }
    }
    if (!pending) return
    if (startsSent(String(e.text ?? ''), pending)) {
      chatTurn = { turnId: e.turnId, at: pending.at }
      pending = null
    } else if ((await now()) - pending.at > CHAT_RECENT_MS) {
      pending = null
    }
  }

  // 番が終わった。送った文の番なら、返事をエディターへ渡す。
  async function chatTurnComplete(e: { turnId: string; answer?: string; reason?: string }): Promise<void> {
    working = null
    logDirty = true
    const dir = myLinkDir()
    if (!chatTurn || e.turnId !== chatTurn.turnId || !dir) return
    const reply = { for: chatTurn.at, text: hideKeys(e.answer ?? ''), reason: e.reason, at: await now() }
    lastReplied = chatTurn.at
    chatTurn = null
    try {
      await io.write(cf(dir, 'reply.json'), JSON.stringify(reply))
    } catch {
      // 書けなければ、エディターは待つのをやめるボタンで抜けられる。
    }
  }

  // 画面が付いた。続きはフックの外（タイマー）で始める。ダウンロードや起動を、フックの持ち時間に結び付けないため。
  function screenArrived(): void {
    attached = true
    if (stage === 'waitScreen' || stage === 'noScreen') io.after(0, () => void onScreen().catch(() => {}))
  }

  // 裏の処理の1回分。重い処理は待たずに始め、それぞれの印で重ならないようにする。
  async function step(): Promise<void> {
    const t = await now()
    if (queued) {
      const q = queued
      queued = null
      void pressWork(q.today, q.req)
    }
    if (!active && t - lastOpened >= OPENED_MS) {
      lastOpened = t
      void pollOpened().catch(() => {})
    }
    // 押した処理が自分で見張りを回すあいだ（preparing・starting）だけ止める。opening のあいだは続ける。
    const pressing = pressStage === 'preparing' || pressStage === 'starting'
    if (active && !pressing) revive(t)
    // 画面が分かるのが見張りを始めたあとのこともあるので、結び付けがまだ無ければ30秒ごとに作り直しを試す。
    if (active && !link && !linkP && t - lastAutoLink >= AUTO_LINK_MS) {
      lastAutoLink = t
      void autoLink().catch(() => {})
    }
    if (active && !pressing && t - lastTick >= TICK_MS) {
      lastTick = t
      void tick().catch(() => {})
    }
    if (active && toolCtx && !toolsDone && !toolsBusy && t - lastToolTry >= TOOLS_RETRY_MS) {
      void tryTools().catch(() => {})
    }
    if (active && t - lastSettings >= SETTINGS_MS) {
      lastSettings = t
      void readToday().catch(() => {})
    }
    if (t - lastLang >= SETTINGS_MS) {
      lastLang = t
      void refreshLang().catch(() => {})
    }
    if (active && !needBusy && t - lastNeed >= NEED_MS) {
      lastNeed = t
      needBusy = true
      void checkNeed(t)
        .catch(() => {})
        .finally(() => (needBusy = false))
    }
    if (!chatBusy && t - lastChat >= CHAT_MS) {
      lastChat = t
      chatBusy = true
      void chatStep(t)
        .catch(() => {})
        .finally(() => (chatBusy = false))
    }
    // 古いバージョンのフォルダーを消す。消すのは、止める指示が通ったあとの2分と、自分のバージョンが動いているあいだだけ。
    // 消せなければ、消し始めてから2分は10秒おき、そのあとは10分おきに消し直す（Windowsで、ほかのVaultの古いサーバーが
    // ファイルを使い続けていても、PowerShell を何度も起動しない）。
    if (!cleaned && !cleanBusy && (mineRunning || t <= stopWindowUntil)) {
      const gap = cleanSince === 0 ? 0 : t - cleanSince <= CLEAN_RETRY_LIMIT_MS ? CLEAN_RETRY_MS : CLEAN_SLOW_MS
      if (cleanSince === 0 || t - lastClean >= gap) {
        if (cleanSince === 0) cleanSince = t
        lastClean = t
        void clean().catch(() => {})
      }
    }
    if (sent && pressStage === 'opening' && t - sent.at >= OPEN_WAIT_MS) await finishOpening()
    if ((notice && t >= notice.until) || (replaceNote && replaceNote.until !== 0 && t >= replaceNote.until)) await render()
    await renderLinks()
  }

  return {
    // すぐ返る。/note の登録だけをして、残りは裏の処理で行う（最初の発言を待たせない）。
    async sessionStart(given: Io): Promise<void> {
      io = given
      // 読み込み直したとき、前の帯が残らないように、まず消す。
      try {
        await io.setBand(null)
      } catch {
        // 消せなくても続ける。
      }
      // 同じModの中で session.start がもう一度来たときのため、覚えている帯もそろえ、画面があれば描き直す。
      shown = 'null'
      restoreP = null // 読み込み直したときは、このチャットの番号を $.state から戻し直す
      // /clear が clear 以外の理由の session.end で届くことがある。同じModに session.start がまた来たら、チャットは続いているので、
      // つなぎ直しの候補に戻す（新しい結び付けを作る。0.1.18、4回目のレビュー）。名前も新しい会話から付け直す。
      if (chatEnded) {
        chatEnded = false
        lastAutoLink = 0
        title = ''
        titleFixed = false
        logDirty = true
      }
      if (stage === 'screen') {
        try {
          await render()
        } catch {
          // 描けなくても、/note の登録と裏の処理は続ける。次に状態が変わったときに描き直す。
        }
      }
      // 同じ名前があると、例外にならずに置き換わることがある。返ってきた名前も確かめる。
      // コマンドの説明の言語は、Claude Code の language だけで決める（保存フォルダーがまだ分からず、language.json を読めない）。
      const named = (r: any, name: string) => r?.command === name
      lang = await readLang()
      try {
        if (!named(await io.registerNote(lang), 'note')) throw new Error(say('register.renamed', { command: '/note' }))
      } catch {
        try {
          if (!named(await io.registerNotedock(lang), 'notedock')) throw new Error(say('register.renamed', { command: '/notedock' }))
        } catch (e) {
          commandProblem = say('register.commandsFailed', { why: errorText(e) })
        }
      }
      io.after(0, () => {
        void boot().catch(() => {})
      })
    },

    // 画面なしで始まり、あとからアプリで開かれたチャットのため。
    async attach(): Promise<void> {
      screenArrived()
    },

    // ボタン。すぐ preparing にして返る。重い処理は裏の処理が拾う。
    async press(pressedToday: boolean): Promise<void> {
      if (busy || stage !== 'screen') return
      busy = true
      notice = null
      sent = null
      pressStage = 'preparing'
      queued = { today: pressedToday, req: ++req }
      await render()
    },

    // 送った文と同じ文で始まった番を、その頼みの番とみなす。
    async turnStart(e: { text: string; turnId: string; agentId?: string }): Promise<void> {
      if (e.agentId) return
      await chatTurnStart(e).catch(() => {})
      revive(await now())
      if (!sent || sent.turnId) return
      // Modからの頼みは「The notedock plugin sent a message: …」のように包まれて届くことがあるので、含むかで見る。
      if (!e.text.includes(sent.text.trim())) return
      sent.turnId = e.turnId
      await markTurnStarted(sent, await now(), true)
    },

    async turnComplete(e: { turnId: string; agentId?: string; answer?: string; reason?: string }): Promise<void> {
      if (e.agentId) return
      await chatTurnComplete(e).catch(() => {})
      if (!sent || e.turnId !== sent.turnId) return
      await finishOpening()
    },

    // エディターのチャット欄から動かしたスラッシュコマンドの番にだけ、送るときに読んだ @ の行を context として添える。
    // ほかの発言（Claude アプリの入力欄で打った文、別のセッションからのメッセージ、ほかのプラグインのコマンド）には何も添えない。
    async promptSubmit(e: { text?: string; origin?: { kind?: string; name?: string }; command?: { name?: string } }): Promise<string | null> {
      if (io && e.command && e.origin?.kind === 'plugin' && e.origin.name === PLUGIN_NAME) {
        return pending?.command && sameCommand(e.command.name, pending.command) ? (pending.context ?? null) : null
      }
      return null
    },

    // ターミナル版の入力欄で @ から打っているとき、このチャットに結び付いたエディターで選んでいる行を、候補の1行として返す。
    // 選ぶと「@場所#L12-18」が入り、エンジンがその行を読んでClaudeに渡す。
    async autocomplete(e: { token?: string }): Promise<{ text: string; label: string; description: string } | null> {
      if (!io || typeof e.token !== 'string' || !e.token.startsWith('@')) return null
      const dir = await chatReady()
      if (!dir || base?.kind !== 'ok') return null
      const state = (await readJson(cf(dir, 'state.json'))) as EditorState | null
      return state ? lineMention(state, await now(), base.chat, base.host.os, e.token, lang) : null
    },

    // チャットが終わったら、結び付けの印を「終わった」にし、番号を捨てる（エディターは送れない状態になる）。
    // /clear では同じチャットの画面が続く（Modもそのまま）ので、結び付けは残し、名前と会話の記録だけを新しくする。
    async sessionEnd(reason: string | undefined): Promise<void> {
      // どの理由で終わったかを、デバッグのログと「終わった」の印に残す（決まった言葉だけ。ほかは unknown）。
      // 型定義では /clear は reason 'clear' で届くが、Claudeアプリでは別の言葉で届くことがある（2026-11-22、VMで /clear のあと送れなくなった）。
      const why = typeof reason === 'string' && /^[a-z_]{1,32}$/.test(reason) ? reason : 'unknown'
      try {
        void Promise.resolve(io?.debug(`notedock: session.end reason=${why}`)).catch(() => {})
      } catch {
        // 書けなくても続ける。
      }
      if (reason === 'clear') {
        title = ''
        titleFixed = false
        logDirty = true
        return
      }
      const dir = myLinkDir()
      endedWhy = why
      chatEnded = true // 終わったチャットでは、押していないときの結び付けを作り直さない
      ends++
      link = null
      binds = []
      lastBeat = 0
      // 終わりの持ち時間は短いので、送れなくする印を先に書く。会話の抜粋も消す。
      if (dir) {
        try {
          await io.write(cf(dir, 'link.json'), JSON.stringify({ at: 0, closed: true, reason: why }))
          await io.write(cf(dir, 'log.json'), '{}')
        } catch {
          // 書けなくても、40秒たてばエディターは送れない状態になる。
        }
      }
      try {
        await io.saveLink(null)
      } catch {
        // 消せなくても、印を「終わった」にしたので送れない。
      }
    },

    // 道具を使うたびに、会話の記録を書き直す（メインの会話だけ）。
    toolActivity(e: { agentId?: string }): void {
      if (!e.agentId) logDirty = true
    },

    // 4つのツールの呼び出しに答える。登録していない（押していない・画面がない）ときは、何もせずに案内を返す。
    // callIo は、そのツールの呼び出しのフックの $ から作った口（フックの持ち時間は、そのフックの $ を待つあいだだけ止まるため）。
    // open_note も /note と同じ道でリンクを作るが、読み書きは callIo で行う。
    async useTool(which: 'appearance' | 'vault' | 'language' | 'open', input: Record<string, any>, callIo?: Io): Promise<ToolAnswer> {
      const use = callIo ?? io
      if (!use || !toolCtx) return { isError: true, result: MSG_NOT_RUNNING }
      if (which === 'open') return openNoteTool(input, use)
      if (which === 'language') return setLanguage(use, toolCtx, input)
      return which === 'appearance' ? setAppearance(use, toolCtx, input) : setVaultSettings(use, toolCtx, input)
    },

    // 帯を描くときの言語（wire の ui.render が読む）。
    lang(): Lang {
      return lang
    },

    // ツールを登録できなかった理由があれば、/note の返事の最後に添える。
    async note(args: string): Promise<{ text: string }> {
      const answer = await noteText(args)
      return toolProblem ? { text: `${answer.text}\n${toolProblem}` } : answer
    },
  }

  async function noteText(args: string): Promise<{ text: string }> {
    const got = await noteLink((root, os) => notePathFrom(args, root, os), io, '', isRelativeNote(args.trim().replace(/^["']|["']$/g, '')))
    if ('problem' in got) return { text: got.problem }
    const where = got.chat ? say('register.noteChat') : !got.app ? say('register.noteTerminal') : ''
    return {
      text: `${got.path ? say('register.noteLinkPath', { path: got.path }) : say('register.noteLink')}${where}\n${got.url}`,
    }
  }

  // ツール open_note（0.1.15）。/note と同じリンクを作り、ブラウザパネルで開くよう Claude に返す。
  // 開けないときは、/note の返事の代わりに英語の案内を返す（Claude に読ませる文なので）。場所がおかしければ、サーバーを見ずに断る。
  // use は、ツールの呼び出しのフックの $ から作った口（ほかの3つのツールと同じ。フックの持ち時間は、そのフックの $ を待つあいだだけ止まるため）。
  async function openNoteTool(input: Record<string, any>, use: Io): Promise<ToolAnswer> {
    let bad = false
    const got = await noteLink((root, os) => {
      const path = openNotePath(input.path, root, os)
      if (path === null) bad = true
      return path
    }, use, openNoteAnchor(input.path), typeof input.path === 'string' && isRelativeNote(input.path))
    if (bad) return { isError: true, result: MSG_BAD_NOTE_PATH }
    if ('problem' in got) return { isError: true, result: MSG_NOT_RUNNING }
    return { result: openNoteAnswer(got.port, got.url) }
  }

  // /note と open_note が使う、ノートを開くリンク（鍵と、画面のあるチャットならこのチャットの番号つき）。
  // pathOf は Vault の場所と OS から開くノートの場所を返す（'' はノートの指定なし。null は場所がおかしいので、ここで止める）。
  // 開けないときは { problem: 本人向けの文 }（/note の返事にそのまま使う）。
  // use は読み書きの口。/note はこのチャットの口（io）、open_note はツールの呼び出しのフックの $ から作った口を渡す。
  // relative は、渡された場所が相対のとき true（サブフォルダーで始めたチャットで、チャットのフォルダーから探すため）。
  async function noteLink(
    pathOf: (root: string, os: Os) => string | null,
    use: Io = io,
    anchor = '',
    relative = false,
  ): Promise<{ problem: string } | { url: string; path: string; port: number; chat: string | null; app: boolean }> {
    if (!use) return { problem: text('en', 'register.press') }
    // 予備のチャットのフォルダーの取り直しは /note のときだけ（このチャットの口で読む）。ツールが登録されているのは、
    // フォルダーが決まって開いたあとなので、ツールからは決まった判定をそのまま使う。
    if (use === io) await refreshBase(false)
    const b = await getBase()
    if (b.kind === 'skip') return { problem: say('register.noteSkip') }
    if (b.kind === 'problem') return { problem: b.text }
    let path = pathOf(b.root, b.host.os)
    if (path === null) return { problem: say('register.press') }
    // サブフォルダーで始めたチャットで上の階層の Vault を開いているとき、相対の場所は、まずチャットのフォルダーから見た場所を探す（0.1.17、A-004 log-067 の3A）。
    // そこになく Vault のいちばん上から見た場所にあれば、そちらを開く。両方にあればチャットのフォルダーのほう。
    // どちらにもなければチャットのフォルダーから見た場所にし、「作りますか」もそこに作る（0.1.16 と同じ場所。A-004 log-068 の2A）。
    const near = path && relative && b.chat !== b.root ? underChat(path, b.chat, b.root) : null
    if (near) {
      const has = (p: string) => use.exists(joinPath(b.host.os, b.root, ...p.split('/'))).catch(() => false)
      if ((await has(near)) || !(await has(path))) path = near
    }
    if (!vaultId) {
      // ダウンロードはしない。置いてあるファイルだけを使う。
      const have = await use.installedBinary(b.host, lang)
      if (typeof have === 'string') {
        const id = await use.vaultIdOf(have, b.root)
        if (base === b) vaultId = id // 待つあいだに押した側が差し替えていれば、古いフォルダーの ID は使わない
      }
    }
    if (!vaultId) return { problem: say(superseded ? 'register.newerSentence' : 'register.press') }
    // 画面なしで始まり、session.attach なしで画面が付いたチャット：見回りも始める（結び付いても送れない、を防ぐ）。
    if (await hasScreen(use)) screenArrived()
    const running = await use.findRunning(b.host, vaultId)
    if (!running) return { problem: say('register.press') }
    const info = await use.readServerInfo(b.host, vaultId)
    const ticket = info?.ticket ?? running.ticket
    if (!ticket) return { problem: say('register.press') }
    // アプリの画面があるチャットだけが、エディターのチャット欄の送り先になる。リンクに、このチャットの番号を付ける。
    const app = await hasApp(use)
    const chat = app && takesLink(running.version) ? await ensureLink(use) : null
    const port = running.port
    const url = editorUrl({ port, today: false, note: path || undefined, anchor, ticket, link: chat, lang: await editorLang(use) })
    return { url, path, port, chat, app }
  }
}

// フックをつなぐ。テストでは nd を代役にして、つなぎ方だけを確かめる。
export function wire(on: Parameters<Register>[0], nd: ReturnType<typeof createNotedock>): void {
  on('session.start', async ($, e, next) => {
    await nd.sessionStart(ioFor($))
    return next(e)
  })

  on('session.attach', async ($, e, next) => {
    await nd.attach()
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const band = ((await read($, bandAtom)) ?? null) as Band
    if (!band) return next(e)
    return bandTree(
      band,
      $.ui.resolve(e),
      today => {
        void nd.press(today)
      },
      nd.lang(),
    ) as any
  })

  // 返事の中の、Vault の中のノートへのリンクの後ろに「NoteDock」のリンクを足す（0.1.17、BL-069）。デスクトップアプリだけ。
  // 書き換えるのは描き方だけで、保存された返事は変わらない。値（chatLinks）を読むので、値が変われば描き直される。
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const at = ((await read($, linksAtom)) ?? null) as ChatLinks
    if (!at) return next(e)
    const text = addNoteDockLinks(e.props.text, at)
    return text === e.props.text ? next(e) : next({ ...e, props: { ...e.props, text } })
  })

  on('command.run', { command: 'note' }, async (_$, e) => nd.note(e.args ?? ''))
  on('command.run', { command: 'notedock' }, async (_$, e) => nd.note(e.args ?? ''))

  on('turn.start', async ($, e, next) => {
    await nd.turnStart(e)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    await nd.turnComplete(e)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    const note = await nd.promptSubmit(e).catch(() => null)
    return next(note ? { ...e, context: [...(e.context ?? []), note] } : e)
  })

  // ターミナル版の入力欄の @ の候補に「12〜18行目」（行の番号だけ）を足す。エンジンの候補の下に並ぶ。
  // デスクトップアプリの入力欄では、このフックは呼ばれない（2026-11 に実機で確かめた）。窓のチャット欄の @ はエディターの画面が出す。
  on('prompt.autocomplete', { token: /^@/ }, async ($, e, next) => {
    const got = await next(e)
    const row = await nd.autocomplete(e).catch(() => null)
    return row ? { suggestions: [row, ...got.suggestions] } : got
  })

  on('session.end', async ($, e, next) => {
    await nd.sessionEnd(e.reason).catch(() => {})
    return next(e)
  })

  // 4つのツール。名前は mcp__<plugin.json の名前>__<ツールの名前>。
  // 読み書きと問い合わせは、このフックの $ で行う（フックの持ち時間は、自分の $ を待つあいだだけ止まるため）。
  // 失敗や時間切れでも、理由を付けて答える（.catch の持ち時間は1秒なので、何も待たずに返す）。
  on('tool.call', { tool: 'mcp__notedock__set_appearance' }, async ($, e) => (await nd.useTool('appearance', e as unknown as Record<string, any>, ioFor($))) as any).catch(
    () => ({ isError: true, result: TOOL_FAILED }) as any,
  )
  on('tool.call', { tool: 'mcp__notedock__set_vault_settings' }, async ($, e) => (await nd.useTool('vault', e as unknown as Record<string, any>, ioFor($))) as any).catch(
    () => ({ isError: true, result: TOOL_FAILED }) as any,
  )
  on('tool.call', { tool: 'mcp__notedock__set_language' }, async ($, e) => (await nd.useTool('language', e as unknown as Record<string, any>, ioFor($))) as any).catch(
    () => ({ isError: true, result: TOOL_FAILED }) as any,
  )
  on('tool.call', { tool: 'mcp__notedock__open_note' }, async ($, e) => (await nd.useTool('open', e as unknown as Record<string, any>, ioFor($))) as any).catch(
    () => ({ isError: true, result: TOOL_FAILED }) as any,
  )

  on('tool.call', async ($, e, next) => {
    const main = e as unknown as { agentId?: string }
    nd.toolActivity(main)
    const result = await next(e)
    nd.toolActivity(main)
    return result
  })
}

export const register: Register = on => wire(on, createNotedock())
