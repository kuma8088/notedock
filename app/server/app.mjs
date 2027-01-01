import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createAccess, fileKeyOf, sameToken, writeOpenAccess } from './access.mjs'
import { readAppearance, writeNoteWidth } from './appearance.mjs'
import { VAULT_HEADER, VERSION_HEADER, vaultIdOf } from './config.mjs'
import { createBackups } from './backups.mjs'
import { createFolder, moveItem, planMove, trashItem } from './fileops.mjs'
import { createNote, readNote, writeNote } from './notes.mjs'
import { createSettledWriter } from './settled-write.mjs'
import { isHiddenFile } from './platform.mjs'
import { createTaskIndex, createTaskNote } from './tasks.mjs'
import { createBacklinkIndex } from './backlinks.mjs'
import { SEARCH_QUERY_MAX, createSearchIndex } from './search.mjs'
import { TAG_NAME_MAX, createTagIndex } from './tags.mjs'
import { normalizeKey } from '../src/links.mjs'
import { taskDoneChange } from '../src/task-check.mjs'
import { TASK_FOLDER } from '../src/tasks.mjs'
import { TAG_COLORS, isTagColor, tagColorName, withTagColor } from '../src/tag-colors.mjs'
import { HOTKEY_COMMANDS, normalizeHotkey, withHotkey } from '../src/hotkeys.mjs'
import { PERIODS, isValidDate, notePath } from '../src/periodic.mjs'
import { t } from '../src/i18n/index.mjs'
import { dailyLayoutOf, openPeriodic, periodicMonth } from './periodic.mjs'
import { createPolaris, isPeriodName, isPolarisTask, polarisDates } from './polaris.mjs'
import { readPanels, writePanels } from './panels.mjs'
import { addRecent, readRecent } from './recent.mjs'
import { moveTableWidths, readTableWidths, writeTableWidths } from './table-widths.mjs'
import { checkPanels } from '../src/panel-memory.mjs'
import { checkTableWidths } from '../src/table-widths.mjs'
import { NOTE_WIDTHS } from '../src/appearance.mjs'
import { replaceFile } from './durable.mjs'
import { launchRestart, lookUpApp } from './restart.mjs'
import { createUpdater } from './update.mjs'
import { checkVaultSettings, readVaultSettings } from './vault-settings.mjs'
import { resolveAssetPath, resolveNotePath, scanVault } from './paths.mjs'
import { CSP, checkRequest } from './security.mjs'
import { SERVER_VERSION, VERSION_RE, compareVersions } from './version.mjs'
import { watchFile } from './watch.mjs'

const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const MAX_JSON = 20 * 1024 * 1024
const MAX_ATTACHMENT = 25 * 1024 * 1024
// 画像の置き場を決めていないVaultで、貼った画像を入れるフォルダー（Vault直下。なければ作る）。
const DEFAULT_ATTACHMENT_DIR = 'attachments'
const CHAT_IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp'])
const CHAT_IMAGE_MAX = 10 * 1024 * 1024
const CHAT_IMAGE_KEEP_MS = 7 * 24 * 60 * 60 * 1000
const SETTLE_RETRY_MS = 500
const TICKET_MS = 10 * 60 * 1000
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
}

const NEED_TICKET_GAP_MS = 2000
// チャット欄の結び付け。
// - Modは、エディターを開いたチャットごとに結び付けのフォルダー（chats/<推測できない名前>）を作り、link.json を書く。
//   link.json には、開くリンクに付けた「結び付けの合図」（一度だけ使える乱数）のハッシュと期限が入る。
// - 画面は、アドレスの #s=<合図> を POST /api/chat-bind で、このタブだけの鍵と引き換える。合図は一度使うと使えない。
// - そのあと画面は、鍵を x-note-chat で送る。サーバーは鍵そのものを保存せず、ハッシュの名前の目録（chat-tabs/<ハッシュ>.json）
//   からフォルダーを決める。link.json はModだけが書き、サーバーは書かない。
export const CHAT_HEADER = 'x-note-chat'
const CHAT_LINK_RE = /^[A-Za-z0-9_-]{43}$/
const CHAT_FOLDER_RE = /^[0-9a-f]{64}$/
const CHAT_USED_KEEP = 50 // 使い済みの合図のハッシュを、フォルダーごとにいくつ覚えるか
// Modは10秒ごとに link.json の時刻を書き直す。これより古ければ、結び付いたチャットはもう無いとみなす。
export const CHAT_LIVE_MS = 40 * 1000
// 使われなくなった結び付けのフォルダーを片付けるまでの日数（AIの判断）。
const CHAT_KEEP_MS = 7 * 24 * 60 * 60 * 1000

// つながっていないタブのつなぎ直し（0.1.18、log-076）。一覧には結び付けのフォルダーの名前を出さず、この起動のあいだだけ使える番号で返す。
const CHAT_PICK_SALT = crypto.randomBytes(16)
const chatPickId = (name) => crypto.createHmac('sha256', CHAT_PICK_SALT).update(name).digest('hex').slice(0, 32)
const CHAT_PICK_ID_RE = /^[0-9a-f]{32}$/
// 一覧に出すチャットの名前（チャットが動いているフォルダーの名前）。0.1.17 までの Mod は project を書かないので、title の「 · 」の前を使う。
export function chatProjectOf(info) {
  if (typeof info?.project === 'string' && info.project) return info.project.slice(0, 200)
  // 名前は英語なら「名前 · “文”」、日本語なら「名前 ·「文」」の形（Mod の chat.title）。
  if (typeof info?.title === 'string') return info.title.replace(/ ·(?: “|「)[\s\S]*$/, '').slice(0, 200)
  return ''
}

export function chatHashOf(link) {
  return crypto.createHash('sha256').update(link).digest('hex')
}
// 止める指示に 204 を送ったあと、finish も close も来ないときに、止める処理へ進むまでの時間（AIの判断）。
export const SHUTDOWN_FALLBACK_MS = 1_000
// 書き込みの答えを、番号に替えずに待つ長さと、出た答えを取りに来るまで持っている長さ。
const ANSWER_SOON_MS = 50
const ANSWER_KEEP_MS = 60_000

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(Object.assign(new Error('too large'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

// 表示の言語の設定（language.json の language）。auto・en・ja のどれか。ファイルがない・読めない・知らない値なら auto。
const LANGUAGE_SETTINGS = ['auto', 'en', 'ja']
function readLanguage(stateDir) {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(stateDir, 'language.json'), 'utf8'))?.language
    return LANGUAGE_SETTINGS.includes(value) ? value : 'auto'
  } catch {
    return 'auto'
  }
}

export function statusOf(error) {
  if (Number.isInteger(error.status) && error.status >= 400 && error.status <= 599) return error.status
  if (error.message === 'path not allowed') return 400
  if (error.code === 'ENOENT') return 404
  if (error.code === 'EEXIST') return 409
  if (error.message === 'not editable') return 403
  return 500
}

// preferredPort は、--port なしで起動したときにVaultから決まる番号。違う番号で動いたら health の portMoved で知らせる。
// lockNonce はロックと同じ値。起動情報のファイルに書き、どのロックの持ち主が書いたかを分かるようにする。終わってもファイルは消さない。
export function createApp({ root, backupDir, stateDir, vaultDir, publicDir = PUBLIC_DIR, sameAs, noToken = false, ticketMs = TICKET_MS, scanLimits = {}, backlinkOptions = {}, tagOptions = {}, searchOptions = {}, polarisOptions = {}, settleTiming = null, trashRun = null, updateOptions = {}, restartOptions = {}, preferredPort, lockNonce = null, onShutdown = null }) {
  if (!stateDir) throw new Error('stateDir is required')
  if (!vaultDir) throw new Error('vaultDir is required')
  // VaultごとのファイルはvaultDir、全Vault共通の設定（見た目）はstateDirに置く。
  fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 })
  // タブがどのVaultのものか見分ける印。サーバーを起動し直しても同じフォルダーなら変わらない。
  const rootId = vaultIdOf(root)
  const backups = createBackups(backupDir, { vaultId: rootId })
  let actualPort = 0
  let access = null
  let token = null
  let fileKey = null
  // scanLimits はテスト用に件数と深さを小さくするため。一覧に出さないフォルダー（unlisted）は、問い合わせのたびに settings.json から読む。
  const baseScanOptions = { isHidden: (p) => isHiddenFile(p), ...scanLimits }
  const settings = () => readVaultSettings(vaultDir, root)
  // 新しい版の確認とダウンロード。自動の確認は、main.mjs が --watch-parent のときだけ始める。updateOptions はテスト用。
  const updater = createUpdater({ stateDir, ...updateOptions })
  // Claude アプリの開き直し（0.1.19）。restartOptions はテスト用。
  const { look = lookUpApp, launch = launchRestart } = restartOptions
  const scanOptionsOf = (loaded) => ({ ...baseScanOptions, unlisted: loaded.unlisted })
  // タスクのノートの一覧。求められたときに、変わったファイルだけ読み直す。
  const taskIndex = createTaskIndex(root, { isHidden: (p) => isHiddenFile(p), notes: () => notes() })
  // あるノートへのリンクがあるノートの索引。初めて問い合わせが来たときに作り、そのあとは変わったノートだけ読み直す。
  // backlinkOptions はテスト用に、一度に読む件数と、順番を譲るときの待ち（pause）を替えるため。
  const backlinks = createBacklinkIndex(root, { notes: () => notes(), ...backlinkOptions })
  // Vault で使われているタグの索引（# の補完とタグの欄）。tagOptions はテスト用に、待ち・前の答えを使う長さ・一度に読む件数を替えるため。
  const tagIndex = createTagIndex(root, { notes: () => notes(), ...tagOptions })
  // 本文の検索（探す画面）。初めて探したときに本文の写しを作る。searchOptions はテスト用に、一度に読む件数・待ち・上限を替えるため。
  const searchIndex = createSearchIndex(root, { notes: () => notes(), ...searchOptions })
  // ノートの一部を直す書き込み（連動の書き込みと、タスクのチェック）。ほかのアプリで打っている途中でも残るように、時刻を選び、書いたあとを見届ける。
  // settleTiming はテスト用に、待つ時間を替えるため。
  const writer = createSettledWriter(root, { backups, ...(settleTiming ? { timing: settleTiming } : {}) })
  // すぐ答えの出なかった書き込み。番号 → { answer（{ status, body }。まだなら null） }。画面が GET /api/wrote で聞きに来る。
  const waiting = new Map()
  // Polaris Planner と連動するときの読み口。作るだけでは何も読まない。polarisOptions はテスト用に、一度に読む件数と待ちを替えるため。
  const polaris = createPolaris(root, { notes: () => notes(), isHidden: (p) => isHiddenFile(p), isOn: () => Boolean(settings().polarisLink), writer, ...polarisOptions })
  let notesCache = null
  let notesCachedAt = 0
  let notesCacheKey = ''
  // 止める指示のあと、書き終えるのを待つ対象。処理中の要求（長く続く /api/events は除く）と、開いている接続。
  const inflight = new Set()
  const streams = new Set()
  let shuttingDown = false

  function allowed(req, url) {
    if (noToken) return true
    if (!token) return false
    if (sameToken(req.headers['x-note-token'], token)) return true
    // ヘッダーを付けられない接続だけ、それぞれに必要な分をURLで受け取る。
    const route = `${req.method} ${url.pathname}`
    if (route === 'GET /api/events') return sameToken(url.searchParams.get('t'), token)
    if (route === 'GET /api/file' || route === 'GET /api/chat-image') return sameToken(url.searchParams.get('k'), fileKey)
    return false
  }

  // この要求の画面が結び付いているチャットのフォルダー。鍵が無い・形が違う・引き換えたものでない・Modの印が無いときは registered: false。
  function chatOf(req) {
    const cred = req.headers[CHAT_HEADER]
    if (typeof cred !== 'string' || !CHAT_LINK_RE.test(cred)) return { dir: null, registered: false, partner: 'none' }
    const folder = readChatJson(path.join(vaultDir, 'chat-tabs'), `${chatHashOf(cred)}.json`)?.chat
    if (typeof folder !== 'string' || !CHAT_FOLDER_RE.test(folder)) return { dir: null, registered: false, partner: 'none' }
    const dir = path.join(vaultDir, 'chats', folder)
    let info = null
    try { info = JSON.parse(fs.readFileSync(path.join(dir, 'link.json'), 'utf8')) } catch {}
    if (!info || typeof info !== 'object') return { dir: null, registered: false, partner: 'none' }
    const at = Number(info.at) || 0
    const live = !info.closed && Date.now() - at <= CHAT_LIVE_MS
    // goneMs は、印が古くなって gone になってからの時間。画面はこれで待つ長さを数える（チャット欄を開いた時刻からではない）。
    // closed は、つながっていたチャットが終わった（Mod が終わりの印を書いた）とき。印が古いだけのときは false（スリープや Mod の読み込み直しで戻ることがある）。
    return { dir, registered: true, partner: live ? 'live' : 'gone', closed: Boolean(info.closed), goneMs: live || info.closed ? 0 : Math.max(0, Date.now() - at - CHAT_LIVE_MS), title: typeof info.title === 'string' ? info.title.slice(0, 200) : '', project: chatProjectOf(info) }
  }

  const readChatJson = (dir, name) => {
    try { return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')) } catch { return null }
  }

  // 結び付けの合図を、このタブだけの鍵と引き換える。合図は、Modが link.json に書いた期限内のもので、まだ使っていないものだけ。
  async function chatBind(req, res) {
    let bind
    try { bind = JSON.parse(await readBody(req, 1024))?.bind } catch (error) {
      if (error.status) throw error
    }
    if (typeof bind !== 'string' || !CHAT_LINK_RE.test(bind)) return send(res, 400, { error: 'bind' })
    const want = chatHashOf(bind)
    const top = path.join(vaultDir, 'chats')
    let names = []
    try { names = fs.readdirSync(top) } catch {}
    for (const name of names) {
      if (!CHAT_FOLDER_RE.test(name)) continue
      const dir = path.join(top, name)
      const info = readChatJson(dir, 'link.json')
      if (!info || info.closed || !Array.isArray(info.binds)) continue
      if (!info.binds.some((b) => b && b.h === want && Number(b.until) > Date.now())) continue
      const used = readChatJson(dir, 'used.json')
      const list = Array.isArray(used?.binds) ? used.binds : []
      if (list.includes(want)) break
      // 読む→書くを途中で待たずに行う（同じ合図が同時に2回来ても、引き換えるのは1回だけ）。
      replaceFile(path.join(dir, 'used.json'), JSON.stringify({ binds: [...list, want].slice(-CHAT_USED_KEEP) }), { mode: 0o600 })
      const cred = crypto.randomBytes(32).toString('base64url')
      const tabs = path.join(vaultDir, 'chat-tabs')
      fs.mkdirSync(tabs, { recursive: true, mode: 0o700 })
      replaceFile(path.join(tabs, `${chatHashOf(cred)}.json`), JSON.stringify({ chat: name }), { mode: 0o600 })
      return send(res, 200, { cred })
    }
    return send(res, 404, { error: 'bind' })
  }

  // 同じ Vault で動いているチャット（link.json の印が40秒以内で、終わっていないもの）。
  function liveChats() {
    const top = path.join(vaultDir, 'chats')
    let names = []
    try { names = fs.readdirSync(top) } catch {}
    const found = []
    for (const name of names) {
      if (!CHAT_FOLDER_RE.test(name)) continue
      const info = readChatJson(path.join(top, name), 'link.json')
      if (!info || typeof info !== 'object' || info.closed || Date.now() - (Number(info.at) || 0) > CHAT_LIVE_MS) continue
      found.push({ name, id: chatPickId(name), project: chatProjectOf(info), started: Number(info.started) || 0 })
    }
    return found
  }

  // つながっていないタブ（partner が none か gone）に、つなげるチャットの一覧を返す。返すのは番号とフォルダーの名前だけで、
  // 結び付けのフォルダーの名前と、最初に送った文（title）は返さない。同じフォルダーが2つ以上あるときだけ、始めた時刻を添える。
  function chatCandidates(req, res) {
    if (chatOf(req).partner === 'live') return send(res, 200, { chats: [] })
    const chats = liveChats()
    const count = new Map()
    for (const c of chats) count.set(c.project, (count.get(c.project) ?? 0) + 1)
    return send(res, 200, {
      chats: chats
        .sort((a, b) => a.project.localeCompare(b.project) || a.started - b.started)
        .map((c) => ({ id: c.id, name: c.project, ...(count.get(c.project) > 1 && c.started ? { started: c.started } : {}) })),
    })
  }

  // 一覧で選んだ（1つだけなら画面が自分で選んだ）チャットに、このタブをつなぐ。鍵の渡し方は chat-bind と同じ。
  // つないだチャットの Mod が帯で知らせられるよう、そのチャットのフォルダーに picked.json を書く（まちがったチャットにつないだときに気づける）。
  async function chatPick(req, res) {
    let id
    try { id = JSON.parse(await readBody(req, 1024))?.id } catch (error) {
      if (error.status) throw error
    }
    if (typeof id !== 'string' || !CHAT_PICK_ID_RE.test(id)) return send(res, 400, { error: 'id' })
    if (chatOf(req).partner === 'live') return send(res, 409, { error: 'linked' })
    const chat = liveChats().find((c) => c.id === id)
    if (!chat) return send(res, 404, { error: 'id' })
    const cred = crypto.randomBytes(32).toString('base64url')
    const tabs = path.join(vaultDir, 'chat-tabs')
    fs.mkdirSync(tabs, { recursive: true, mode: 0o700 })
    replaceFile(path.join(tabs, `${chatHashOf(cred)}.json`), JSON.stringify({ chat: chat.name }), { mode: 0o600 })
    replaceFile(path.join(vaultDir, 'chats', chat.name, 'picked.json'), JSON.stringify({ at: Date.now() }), { mode: 0o600 })
    return send(res, 200, { cred })
  }

  // 使われなくなった結び付けのフォルダー（link.json が7日より古い）と、そこを指すタブの鍵の目録を片付ける。
  // 前の版の、Vaultに1つだけだったチャット欄のファイルも消す（もう使わない。前の版のModが読んでも、送らない側に倒れる）。
  // 残す結び付けのフォルダーからも、0.1.7 までの「開いているノートを Claude に伝える」の切り替え（share.json）を消す。
  // 開いたままのチャットの 0.1.7 の Mod はこれを読み続けるが、0.1.8 の画面には切り替えがもう無いので、消して添えない側に倒す。
  function pruneChats() {
    for (const old of ['chat-owner.json', 'current-note.json', 'chat-reply.json', 'chat-log.json', 'share-note.json']) {
      try { fs.rmSync(path.join(vaultDir, old), { force: true }) } catch {}
    }
    const top = path.join(vaultDir, 'chats')
    let names = []
    try { names = fs.readdirSync(top) } catch {}
    const alive = new Set()
    for (const name of names) {
      if (!CHAT_FOLDER_RE.test(name)) continue
      const dir = path.join(top, name)
      try {
        if (Date.now() - fs.statSync(path.join(dir, 'link.json')).mtimeMs > CHAT_KEEP_MS) fs.rmSync(dir, { recursive: true, force: true })
        else {
          alive.add(name)
          fs.rmSync(path.join(dir, 'share.json'), { force: true })
        }
      } catch {
        // link.json の無いフォルダーは、Modが書く途中かもしれないので残す。
        alive.add(name)
      }
    }
    const tabs = path.join(vaultDir, 'chat-tabs')
    let tabNames = []
    try { tabNames = fs.readdirSync(tabs) } catch {}
    for (const name of tabNames) {
      const chat = readChatJson(tabs, name)?.chat
      if (typeof chat === 'string' && alive.has(chat)) continue
      try { fs.rmSync(path.join(tabs, name), { force: true }) } catch {}
    }
  }

  function notes() {
    const loaded = settings()
    const key = [...loaded.unlisted].sort().join('\n')
    if (!notesCache || key !== notesCacheKey || Date.now() - notesCachedAt > 10_000) {
      notesCache = scanVault(root, scanOptionsOf(loaded))
      notesCachedAt = Date.now()
      notesCacheKey = key
    }
    return notesCache
  }

  function events(req, res, rel) {
    readNote(root, rel)
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
    })
    res.write(': connected\n\n')
    const file = path.join(root, rel)
    const stop = watchFile(file, ({ exists }) => {
      if (!exists) {
        res.write(`event: removed\ndata: {}\n\n`)
        return
      }
      const publish = (retried) => {
        let note
        try {
          note = readNote(root, rel)
        } catch {
          res.write(`event: removed\ndata: {}\n\n`)
          return
        }
        // 文字の途中で切れた内容を読まないよう、読めなければ少し待ってもう一度だけ読む。
        if (note.reason === 'not-utf8' && !retried) {
          setTimeout(() => publish(true), SETTLE_RETRY_MS)
          return
        }
        res.write(`event: changed\ndata: ${JSON.stringify(note)}\n\n`)
      }
      publish(false)
    })
    const beat = setInterval(() => res.write(': beat\n\n'), 15_000)
    beat.unref?.()
    streams.add(res)
    req.on('close', () => {
      streams.delete(res)
      stop()
      clearInterval(beat)
    })
  }

  async function claim(req, res) {
    const { ticket } = JSON.parse(await readBody(req, 1024))
    const claimed = access?.claim(ticket)
    return claimed ? send(res, 200, { token: claimed }) : send(res, 401, { error: 'ticket' })
  }

  // 画面が合言葉も鍵もないまま開かれたことを、Modへ知らせる。2秒に1回まで。合言葉や鍵には触らない。
  // 画面は ?hadKey=1（鍵付きの場所で、鍵を断られた）か ?hadKey=0（アドレスに鍵が無かった）を付ける。
  // Modは hadKey: true のときだけClaudeに頼み直す。付いていない・知らない値なら、前と同じく時刻だけを書く。
  function needTicket(req, res, url) {
    // この入口は中身を受け取らない。
    if (Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined) {
      return send(res, 413, { error: 'body' })
    }
    const flag = url.searchParams.get('hadKey')
    const hadKey = flag === '1' ? true : flag === '0' ? false : undefined
    const file = path.join(vaultDir, 'need-ticket.json')
    const now = Date.now()
    let last = 0
    let lastHadKey
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'))
      last = Number(saved.at) || 0
      lastHadKey = saved.hadKey
    } catch {}
    // 未来の時刻が残っていたら古いものとして扱う（時計が戻ったあとも書けなくならないように）。
    if (last > now) last = 0
    // 鍵の無い場所を読んだすぐあとに鍵を断られたら、2秒以内でも書き直す（断られた知らせを落とさないため）。
    const upgrade = hadKey === true && lastHadKey === false
    if (now - last >= NEED_TICKET_GAP_MS || upgrade) {
      try {
        fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 })
        // Modは時刻が進んだときだけ読むので、書き直すときは前の時刻より必ずあとにする。
        const at = Math.max(now, last + 1)
        replaceFile(file, JSON.stringify(hadKey === undefined ? { at } : { at, hadKey }), { mode: 0o600 })
      } catch {
        // 書けなくても、場所などを含む理由は返さない。
      }
    }
    // Modが開き直しを頼んでいるあいだは pending: true。画面はこれで文を出し分ける。秘密は返さない。
    let until = 0
    try { until = Number(JSON.parse(fs.readFileSync(path.join(vaultDir, 'open-pending.json'), 'utf8'))?.until) || 0 } catch {}
    return send(res, 200, { pending: until > now })
  }

  // settings.json を今の中身のまま読む。壊れていれば ok: false で理由を返す。
  function loadSettingsFile() {
    let text
    try {
      text = fs.readFileSync(path.join(vaultDir, 'settings.json'), 'utf8')
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return { ok: true, json: {} }
      return { ok: false, errors: [t('server.settings.unreadable', { message: error.message })] }
    }
    let json
    try {
      json = JSON.parse(text)
    } catch {
      return { ok: false, errors: [t('server.settings.brokenJson')] }
    }
    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      return { ok: false, errors: [t('server.settings.notObject')] }
    }
    return { ok: true, json }
  }

  // 置き場が決まっているときだけ、実際に使うデイリーノートの置き方を添える（settings.json に dailyLayout がなければ、置き場の中を見て決めた値。0.1.14）。
  const layoutInUse = (checked) => (checked.periodic ? { dailyLayoutInUse: dailyLayoutOf(root, checked.periodic) } : {})

  async function putSettings(req, res) {
    let body
    try { body = JSON.parse(await readBody(req, MAX_JSON)) } catch (error) {
      if (error.status) throw error
      return send(res, 400, { errors: [t('server.request.notJson')] })
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return send(res, 400, { errors: [t('server.request.notObject')] })
    // 読む→混ぜる→書くを途中で待たずに行う（同時に2件来ても、片方の変更が消えないように）。
    const current = loadSettingsFile()
    if (!current.ok) return send(res, 409, { errors: current.errors })
    const merged = { ...current.json }
    const typeErrors = []
    const isText = (v) => typeof v === 'string'
    if (body.attachmentDir !== undefined) {
      if (body.attachmentDir === null) delete merged.attachmentDir
      else if (isText(body.attachmentDir)) merged.attachmentDir = body.attachmentDir
      else typeErrors.push(t('server.attachmentDir.notText'))
    }
    if (body.unlisted !== undefined) {
      if (body.unlisted === null) delete merged.unlisted
      else merged.unlisted = body.unlisted
    }
    if (body.periodicRoot !== undefined) {
      if (body.periodicRoot === null) delete merged.periodic
      else if (isText(body.periodicRoot)) {
        const old = merged.periodic && typeof merged.periodic === 'object' && !Array.isArray(merged.periodic) ? merged.periodic : {}
        merged.periodic = { ...old, root: body.periodicRoot }
      } else typeErrors.push(t('server.periodicRoot.notText'))
    }
    // デイリーノートの置き方（dailyLayout）と、日付のノートのひな形（periodicTemplates）。0.1.14、A-004 log-048。settings.json では periodic.dailyLayout と periodic.templates。
    // 置き場（periodic）がないと決められない。periodicRoot: null と一緒に送ったときも同じ（null で消すだけなら、消すものがないので何もしない）。
    // dailyLayout: null は項目を消す。消すと、サーバーが置き場の中を見て置き方を決める（periodic.mjs の dailyLayoutOf）。値が使えるかは、下の checkVaultSettings が確かめる。
    // periodicTemplates は種類ごとに混ぜる（{ daily: 'Templates/Daily.md' } はほかの種類のひな形を残す。種類の値を null にすると、その種類だけ消す）。
    // periodicTemplates: null は全部消す。periodicRoot を変えても、置き方とひな形は残る（上の { ...old, root }）。
    if (body.dailyLayout !== undefined || body.periodicTemplates !== undefined) {
      const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
      const sets = (body.dailyLayout !== undefined && body.dailyLayout !== null) || (body.periodicTemplates !== undefined && body.periodicTemplates !== null)
      if (!isObject(merged.periodic)) {
        if (sets) typeErrors.push(t('server.periodic.needsRoot'))
      } else {
        const next = { ...merged.periodic }
        if (body.dailyLayout === null) delete next.dailyLayout
        else if (body.dailyLayout !== undefined) next.dailyLayout = body.dailyLayout
        const ask = body.periodicTemplates
        if (ask === null) delete next.templates
        else if (ask !== undefined && !isObject(ask)) typeErrors.push(t('server.periodicTemplates.notObject'))
        // periodic.templates が手で壊されている（オブジェクトでない）ときは書き換えず、下の checkVaultSettings で理由を返す。
        else if (ask !== undefined && (next.templates === undefined || isObject(next.templates))) {
          const templates = { ...next.templates }
          for (const [period, value] of Object.entries(ask)) {
            if (!PERIODS.includes(period)) typeErrors.push(t('server.periodicTemplates.badKey', { period }))
            else if (value === null) delete templates[period]
            else if (typeof value === 'string' && value) templates[period] = value
            else typeErrors.push(t('server.periodicTemplates.badValue', { period }))
          }
          if (Object.keys(templates).length) next.templates = templates
          else delete next.templates
        }
        merged.periodic = next
      }
    }
    // サイドバーのタスクの「直近」の日数。settings.json では tasks.soonDays。tasks のほかの項目は残す。
    if (body.taskSoonDays !== undefined) {
      const old = merged.tasks && typeof merged.tasks === 'object' && !Array.isArray(merged.tasks) ? merged.tasks : {}
      if (body.taskSoonDays === null) {
        const { soonDays, ...rest } = old
        if (Object.keys(rest).length) merged.tasks = rest
        else delete merged.tasks
      } else if (Number.isInteger(body.taskSoonDays)) merged.tasks = { ...old, soonDays: body.taskSoonDays }
      else typeErrors.push(t('server.tasks.taskSoonDaysNotInteger'))
    }
    // タグの色（0.1.5 M4）。1つのタグの色だけを送る（{ name, color }。color が null なら消す）。settings.json では tags.colors。
    // 色の表を丸ごと送らないのは、左右の枠で同時に変えたときに片方が消えないようにするため。tags のほかの項目と、ほかのタグの色は残す。
    if (body.tagColor !== undefined) {
      const ask = body.tagColor
      const name = ask && typeof ask === 'object' && !Array.isArray(ask) ? tagColorName(ask.name) : null
      if (!name) typeErrors.push(t('server.tagColor.badName'))
      else if (ask.color !== null && !isTagColor(ask.color)) typeErrors.push(t('server.tagColor.badColor', { colors: TAG_COLORS.join(', '), value: String(ask.color) }))
      else {
        const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
        const old = isObject(merged.tags) ? merged.tags : null
        // tags や tags.colors が手で壊されている（オブジェクトでない）ときは書き換えず、下の checkVaultSettings で理由を返す
        // （壊れた値を黙って新しい表で上書きしない）。
        const broken = (merged.tags !== undefined && !old) || (old && old.colors !== undefined && !isObject(old.colors))
        if (!broken) {
          const colors = withTagColor(old?.colors, name, ask.color)
          const { colors: _, ...rest } = old ?? {}
          if (Object.keys(colors).length) merged.tags = { ...rest, colors }
          else if (Object.keys(rest).length) merged.tags = rest
          else delete merged.tags
        }
      }
    }
    // キーの割り当て（0.1.8 BL-044）。1つのコマンドのキーだけを送る（{ command, key }。key が null なら既定に戻す）。settings.json では hotkeys。
    // hotkeys: null は全部を既定に戻す。消すほう（null）は、知らないコマンドの名前でも受け付ける（手で書いた誤りを画面から消せるように）。
    // hotkeys が手で壊されている（オブジェクトでない）ときは、1つずつの変更では書き換えず、下の checkVaultSettings で理由を返す。
    if (body.hotkeys !== undefined) {
      if (body.hotkeys === null) delete merged.hotkeys
      else typeErrors.push(t('server.hotkeys.onlyNull'))
    }
    if (body.hotkey !== undefined) {
      const ask = body.hotkey
      const isObject = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
      const command = isObject(ask) && typeof ask.command === 'string' && ask.command && ask.command.length <= 100 ? ask.command : null
      const key = isObject(ask) && ask.key !== null ? normalizeHotkey(ask.key) : null
      if (!command) typeErrors.push(t('server.hotkey.badCommand'))
      else if (ask.key !== null && !HOTKEY_COMMANDS.some((item) => item.id === command)) typeErrors.push(t('server.hotkey.unknownCommand', { command }))
      else if (ask.key !== null && !key) typeErrors.push(t('server.hotkey.badKey', { key: String(ask.key) }))
      else if (merged.hotkeys === undefined || isObject(merged.hotkeys)) {
        const hotkeys = withHotkey(merged.hotkeys, command, key)
        if (Object.keys(hotkeys).length) merged.hotkeys = hotkeys
        else delete merged.hotkeys
      }
    }
    // Polaris Planner と連動するか。settings.json では polaris.link。オフ（false）は項目ごと消し、空になった polaris も消す（オンにする前の中身に戻す）。
    if (body.polarisLink !== undefined) {
      const { link, ...rest } = merged.polaris && typeof merged.polaris === 'object' && !Array.isArray(merged.polaris) ? merged.polaris : {}
      if (body.polarisLink === true) merged.polaris = { ...rest, link: true }
      else if (body.polarisLink !== false) typeErrors.push(t('server.polaris.linkInvalid', { value: String(body.polarisLink) }))
      else if (Object.keys(rest).length) merged.polaris = rest
      else delete merged.polaris
    }
    const errors = [...typeErrors, ...(typeErrors.length ? [] : checkVaultSettings(merged, root).errors)]
    if (errors.length) return send(res, 400, { errors })
    const file = path.join(vaultDir, 'settings.json')
    // 連動をオフにして何も残らなければ、ファイルごと消す（settings.json がなかった人を、なかった状態に戻す）。
    if (body.polarisLink === false && !Object.keys(merged).length) fs.rmSync(file, { force: true })
    else {
      fs.mkdirSync(vaultDir, { recursive: true, mode: 0o700 })
      replaceFile(file, `${JSON.stringify(merged, null, 2)}\n`, { mode: 0o600 })
    }
    // 一覧に出さないフォルダーが変わると、タグに入れるノートも変わる。タグの色だけの変更は、タグに入れるノートを変えないので読み直させない
    // （大きい Vault で、色を変えるたびにタグの欄が「読み込んでいます」に戻らないように）。
    // キーの割り当て（hotkey・hotkeys）と Polaris Planner との連動も同じく、タグに入れるノートを変えない。
    if (Object.keys(body).some((key) => !['tagColor', 'hotkey', 'hotkeys', 'polarisLink'].includes(key))) tagIndex.invalidate()
    return send(res, 200, { settings: merged, errors: [], ...layoutInUse(checkVaultSettings(merged, root)) })
  }

  // 止める指示。合言葉・x-note-editor: 1（checkRequest）・送った側のほうが新しいバージョン、がそろったときだけ受け付ける。
  // 204を送ってから、処理中の保存を待ち、接続を閉じ、onShutdown（handover.json・ロック・終了）へ進む。
  // 2回目以降の指示は、handle の入口で 503 になるので、ここへは来ない。
  function shutdown(req, res) {
    if (noToken) return send(res, 403, { error: 'no-token' })
    const from = req.headers[VERSION_HEADER]
    if (typeof from !== 'string' || !VERSION_RE.test(from)) return send(res, 400, { error: 'version' })
    if (compareVersions(from, SERVER_VERSION) <= 0) return send(res, 409, { error: 'not newer' })
    shuttingDown = true
    updater.stop() // 確認の答えを待っている要求があると、止まるのが遅れるため
    inflight.delete(res)
    let started = false
    let fallback = null
    // 204 を送り終えた（finish）、接続が先に切れた（close）、どちらも来ない（予備のタイマー）、のいちばん早いもので1回だけ動く。
    // finish だけを待つと、送り終える前に接続が壊れたとき、いつまでも止まらない。
    const stop = async () => {
      if (started) return
      started = true
      clearTimeout(fallback)
      // 受け付けていた保存を書き終える。30秒は、処理中の要求を待つ上限（AIの判断。終わらない要求があっても止まれるように）。
      const deadline = Date.now() + 30_000
      // 途中の書き込みは、残りを待たずに書き切る。その答えを画面が取りに来るのを、1秒まで待つ。
      writer.flush()
      const answered = Date.now() + 1_000
      while ((inflight.size && Date.now() < deadline) || (waiting.size && Date.now() < answered)) await new Promise((resolve) => setTimeout(resolve, 20))
      for (const stream of streams) stream.end()
      streams.clear()
      try {
        await onShutdown?.({ to: from })
      } catch (error) {
        console.error(t('server.cli.shutdownFailed', { message: error.message }))
        process.exit(1)
      }
    }
    fallback = setTimeout(stop, SHUTDOWN_FALLBACK_MS)
    fallback.unref?.()
    res.once('finish', stop)
    res.once('close', stop)
    return send(res, 204, '')
  }

  // 自動の確認の設定と、最後の確認の結果（null はまだ確認していない、'ok'、'failed'）。新しい版があれば health と同じ update も付ける。
  // Polaris Planner と連動しているときの、日付のノートの場所（server/polaris.mjs の linked）。オフなら null で、何も読まない。
  const linkedPlaces = (loaded) => (loaded.polarisLink ? polaris.linked() : null)

  // 連動を切り替えたとき、今日のノートが切り替える前の場所にだけ残っていないか。ノートは動かさない。
  function polarisSwitch(res, params, periodic) {
    const to = params.get('switch')
    const today = params.get('today')
    if (!['on', 'off'].includes(to) || !isValidDate(today)) return send(res, 400, { error: 'switch' })
    const theirs = polaris.daily(today)
    // NoteDock の置き場を決めていない人には、NoteDock の側の場所がない。
    const ours = periodic
      ? { place: notePath(periodic.root, 'daily', today, dailyLayoutOf(root, periodic)), path: openPeriodic(root, { period: 'daily', date: today, now: `${today}T00:00`, dryRun: true }, periodic).path }
      : { place: null, path: null }
    const [from, next] = to === 'on' ? [ours, theirs] : [theirs, ours]
    const left = from.path && next.place && !next.path ? { path: from.path, to: next.place } : null
    return send(res, 200, { left })
  }

  function updateCheck() {
    const update = updater.status()
    return { check: updater.automatic(), result: updater.result(), ...(update ? { update } : {}) }
  }

  // promise（{ status, body }）の答えを返す。later なら、すぐ答えが出ないときは 202 と番号を先に返し、答えは GET /api/wrote で渡す。
  // 書き終わるまで数秒かかることがあり、そのあいだ接続を持ったままにすると、ブラウザーの接続の数の上限で、ほかの保存や読み込みが止まるため。
  async function answerLater(res, later, promise) {
    const caught = promise.catch((error) => ({ status: statusOf(error), body: { error: error.message } }))
    const soon = later ? await Promise.race([caught, new Promise((resolve) => setTimeout(resolve, ANSWER_SOON_MS))]) : await caught
    if (soon) return send(res, soon.status, soon.body)
    const id = crypto.randomUUID()
    const item = { answer: null }
    waiting.set(id, item)
    caught.then((answer) => {
      item.answer = answer
      setTimeout(() => waiting.delete(id), ANSWER_KEEP_MS).unref?.()
    })
    return send(res, 202, { id })
  }

  async function api(req, res, url) {
    if (req.method === 'POST' && url.pathname === '/api/claim') return claim(req, res)
    if (req.method === 'POST' && url.pathname === '/api/need-ticket') return needTicket(req, res, url)
    if (!allowed(req, url)) return send(res, 401, { error: 'token' })
    const rel = url.searchParams.get('path')
    const route = `${req.method} ${url.pathname}`
    const claimed = req.headers['x-note-root'] ?? url.searchParams.get('root')
    if (claimed && claimed !== rootId) return send(res, 412, { error: 'other vault' })
    switch (route) {
      case 'POST /api/shutdown':
        return shutdown(req, res)
      case 'POST /api/chat-bind':
        return chatBind(req, res)
      case 'GET /api/chat-candidates':
        return chatCandidates(req, res)
      case 'POST /api/chat-pick':
        return chatPick(req, res)
      case 'GET /api/health': {
        const update = updater.status()
        return send(res, 200, {
          ok: true,
          root: path.basename(root),
          rootId,
          rootPaths: sameAs ? [root, sameAs] : [root],
          platform: process.platform === 'win32' ? 'win32' : 'darwin',
          portMoved: preferredPort !== undefined && actualPort !== preferredPort,
          settingsErrors: settings().errors,
          ...(fileKey ? { fileKey } : {}),
          ...(update ? { update } : {}),
        })
      }
      case 'GET /api/settings': {
        const current = loadSettingsFile()
        // broken：settings.json を読めない（JSON が壊れているなど）。画面は、キーを既定に戻した理由として出す（0.1.8 BL-044）。
        if (!current.ok) return send(res, 200, { settings: {}, errors: current.errors, broken: true })
        const checked = checkVaultSettings(current.json, root)
        // Polaris Planner と連動しているのに見るだけか止まっているときは、その理由も入れる。Mod はこの errors を Claude に渡す。
        // 画面は broken のときしか errors を使わないので、二重には出ない（画面の理由は GET /api/polaris から出す）。
        const trouble = checked.polarisLink ? polaris.trouble() : null
        return send(res, 200, { settings: current.json, errors: trouble ? [...checked.errors, t(trouble.key, trouble.params)] : checked.errors, ...layoutInUse(checked) })
      }
      case 'PUT /api/settings':
        return putSettings(req, res)
      case 'GET /api/appearance':
        return send(res, 200, readAppearance(stateDir))
      // 設定画面の本文の幅（0.1.18。A-004 log-071 の 3B）。appearance.json の contentWidth を書き、全部の Vault で同じ幅になる。
      case 'PUT /api/note-width': {
        let body
        try { body = JSON.parse(await readBody(req, 1024)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { errors: [t('server.request.notJson')] })
        }
        if (!Object.hasOwn(NOTE_WIDTHS, body?.width)) return send(res, 400, { error: 'width' })
        const look = writeNoteWidth(stateDir, body.width)
        if (!look) return send(res, 409, { errors: [t('server.appearance.broken')] })
        return send(res, 200, look)
      }
      // 表示の言語（0.1.8）。NoteDock 全体で1つ（本人の決定 A-004 log-026）なので、Vault ごとの settings.json ではなく、
      // 見た目（appearance.json）と同じくデータフォルダーの一番上の language.json に置く。ほかの Vault のサーバーも書くので、毎回読む。
      case 'GET /api/language':
        return send(res, 200, { language: readLanguage(stateDir) })
      case 'PUT /api/language': {
        let body
        try { body = JSON.parse(await readBody(req, 1024)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { errors: [t('server.request.notJson')] })
        }
        const value = body?.language
        if (!LANGUAGE_SETTINGS.includes(value)) return send(res, 400, { errors: [t('server.language.invalid', { value: String(value) })] })
        replaceFile(path.join(stateDir, 'language.json'), `${JSON.stringify({ language: value })}\n`, { mode: 0o600 })
        return send(res, 200, { language: value })
      }
      // 新しい版（0.1.19、log-084）。POST は、合言葉なしのサーバーでは断る。ダウンロードは待たずに答え、進み具合は health の update で知らせる。
      case 'POST /api/update':
        if (noToken) return send(res, 403, { error: 'no-token' })
        if (!updater.download()) return send(res, 409, { error: 'no update' })
        return send(res, 202, { update: updater.status() })
      case 'POST /api/update-check':
        if (noToken) return send(res, 403, { error: 'no-token' })
        await updater.check()
        return send(res, 200, updateCheck())
      // Claude アプリを終了して開き直す（Macだけ）。ダウンロード済みの新しい版があるときだけ動く。相手はサーバーが調べ直して決め、画面からは確認した版（今の版と違えば断る）と、表示の言語（小さな窓の文を選ぶ）だけを受け取る。
      case 'POST /api/restart-app': {
        if (noToken) return send(res, 403, { error: 'no-token' })
        let body = null
        try { body = JSON.parse(await readBody(req, 1024)) } catch (error) {
          if (error.status) throw error
        }
        const ready = () => {
          const update = updater.status()
          return Boolean(update) && update.version === body?.version && ['ready', 'notArrived'].includes(update.stage)
        }
        if (!ready()) return send(res, 409, { error: 'no update' })
        const found = await look()
        if (!ready()) return send(res, 409, { error: 'no update' }) // 調べているあいだに、次の版が見つかったか、ファイルがなくなった
        if (found?.count !== 1 || !found.pid || !found.path) return send(res, 409, { error: 'app' })
        updater.rememberRestart()
        launch(found, body?.language === 'ja' ? 'ja' : 'en')
        return send(res, 202, {})
      }
      case 'GET /api/update-check':
        return send(res, 200, updateCheck())
      // 自動で確認するか。言語と同じく NoteDock 全体で1つで、データフォルダーの一番上の update-settings.json に置く。
      case 'PUT /api/update-check': {
        let body
        try { body = JSON.parse(await readBody(req, 1024)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { errors: [t('server.request.notJson')] })
        }
        if (typeof body?.check !== 'boolean') return send(res, 400, { error: 'check' })
        updater.setAutomatic(body.check)
        return send(res, 200, updateCheck())
      }
      // 表の列の幅（0.1.18）も一緒に返す。開いた時点で幅をそろえて描けるように。
      case 'GET /api/note':
        return send(res, 200, { ...readNote(root, rel), tableWidths: readTableWidths(vaultDir, rel) })
      // 表の列の幅を1つの表の分だけ覚える（0.1.18。A-004 log-071 の 2A）。widths が null なら覚えを消す。
      case 'PUT /api/table-widths': {
        let body
        try { body = JSON.parse(await readBody(req, 1024 * 1024)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { errors: [t('server.request.notJson')] })
        }
        resolveNotePath(root, body?.path)
        if (!checkTableWidths(body)) return send(res, 400, { error: 'table widths' })
        const tableWidths = writeTableWidths(vaultDir, body.path, body)
        if (!tableWidths) return send(res, 409, { errors: [t('server.tableWidths.broken')] })
        return send(res, 200, { tableWidths })
      }
      case 'PUT /api/note': {
        const { text, baseHash, today } = JSON.parse(await readBody(req, MAX_JSON))
        // Polaris Planner と連動しているとき、画面は今日の日付（today）も送る。今日のノートなら、保存のあとで行とタスクの完了をそろえる。
        const linked = isValidDate(today) && settings().polarisLink
        // before は、書き換えた元の文。別に読むと、ほかのアプリの保存の途中の、空の中身と比べることがある。
        const { before, ...saved } = writeNote(root, rel, text, baseHash, backups)
        if (!saved.conflict) tagIndex.invalidate()
        const undone = saved.conflict ? [] : writer.saved(rel, before, text)
        if (!saved.conflict && linked) {
          try {
            polaris.settle(rel, before, text, today, undone)
          } catch (error) {
            // 保存はできている。そろえられなくても、保存の失敗にしない。
            console.error(error)
          }
        }
        // hash は、画面が送った文のもの。行も直したときは、ファイルの変わりとして /api/events で届く。
        return send(res, saved.conflict ? 409 : 200, saved)
      }
      case 'POST /api/note': {
        const { text = '' } = JSON.parse(await readBody(req, MAX_JSON))
        const created = createNote(root, rel, text)
        // 作ったノートと、新しくできたフォルダーがすぐ一覧に出るようにする。
        notesCache = null
        tagIndex.invalidate()
        return send(res, 201, created)
      }
      // ファイル欄の操作。どれも一覧の控えを消して、すぐ一覧に出す。
      case 'POST /api/folder': {
        const { path: target } = JSON.parse(await readBody(req, MAX_JSON))
        const created = createFolder(root, target)
        notesCache = null
        return send(res, 201, created)
      }
      case 'POST /api/move/plan': {
        const { from, to } = JSON.parse(await readBody(req, MAX_JSON))
        const { changes, blocked, unreadable, kept, keptProps, keptLocked } = planMove(root, from, to, scanOptionsOf(settings()))
        const brief = (list) => list.map(({ path: note, count }) => ({ path: note, count }))
        return send(res, 200, { changes: brief(changes), blocked: brief(blocked), unreadable, kept: brief(kept), keptProps: brief(keptProps), keptLocked: brief(keptLocked) })
      }
      case 'POST /api/move': {
        const { from, to, relink = false } = JSON.parse(await readBody(req, MAX_JSON))
        const moved = moveItem(root, from, to, { relink: Boolean(relink), backups, scanOptions: scanOptionsOf(settings()) })
        // 覚えた表の列の幅も新しいパスへ移す（0.1.18）。移せなくても、名前を変えたことは失敗にしない（幅が元に戻るだけ）。
        try {
          moveTableWidths(vaultDir, moved.from, moved.to)
        } catch {
          // 幅は元に戻る。
        }
        notesCache = null
        tagIndex.invalidate()
        return send(res, 200, moved)
      }
      case 'POST /api/trash': {
        const { path: target } = JSON.parse(await readBody(req, MAX_JSON))
        // trashRun はテスト用に、Mac のごみ箱（/usr/bin/trash）を呼ぶ代わりの処理を渡すため。Windows では使わない。
        const trashed = trashItem(root, target, trashRun ? { run: trashRun } : undefined)
        notesCache = null
        tagIndex.invalidate()
        return send(res, 200, trashed)
      }
      case 'GET /api/periodic': {
        const loaded = settings()
        const { periodic } = loaded
        const link = linkedPlaces(loaded)
        if (link && !link.stopped) return send(res, 200, periodicMonth(root, url.searchParams.get('month'), null, link))
        if (!periodic) return send(res, 200, { disabled: true })
        return send(res, 200, periodicMonth(root, url.searchParams.get('month'), periodic))
      }
      case 'POST /api/periodic/open': {
        let body
        try {
          body = JSON.parse(await readBody(req, MAX_JSON))
        } catch (error) {
          if (error.status) throw error
          return send(res, 400, { error: 'bad request' })
        }
        const loaded = settings()
        const { periodic } = loaded
        // 連動しているときは、Vault 全体に同じ名前のノートがないかを見てから作るので、一覧を読み直す。
        if (loaded.polarisLink && body?.dryRun !== true) notesCache = null
        const link = linkedPlaces(loaded)
        const linked = link && !link.stopped ? link : null
        if (!periodic && !linked) return send(res, 409, { error: 'no-periodic-root' })
        let opened
        try {
          // 設定のファイルが読めないだけのときは、Polaris Planner の場所に今日のノートがあるか分からない。NoteDock の場所に2枚目を作らない。
          if (link?.stopped?.kind === 'unreadable' && body?.dryRun !== true && !openPeriodic(root, { ...body, dryRun: true }, periodic).exists) return send(res, 409, { error: 'polaris', path: null, refuse: [link.stopped] })
          opened = await openPeriodic(root, body, periodic, linked)
        } catch (error) {
          if (error.body) return send(res, error.status, error.body)
          throw error
        }
        if (body.dryRun === true) return send(res, 200, opened)
        // 連動しているとき：同じ名前のノートがほかの場所にある（elsewhere）か、作れない（refuse）。形は server/polaris.mjs の makeDaily。
        if (opened.path === null) return send(res, 409, { error: 'polaris', ...opened })
        notesCache = null
        tagIndex.invalidate()
        return send(res, opened.created ? 201 : 200, opened)
      }
      case 'GET /api/notes':
        return send(res, 200, notes())
      // 一覧に「直近」の日数を添える（画面はこれで区分ける。settings.json にない・使えないときは3）。
      case 'GET /api/tasks':
        return send(res, 200, { ...taskIndex.list(), soonDays: settings().taskSoonDays })
      // Polaris Planner と連動（読むだけ）。形は3つ。
      // - ?installed=1&today=：設定画面用。{ installed }。オフでも聞ける。オフのとき見るのは manifest の1回だけ。オンなら server/polaris.mjs の status も付ける
      // - ?switch=on|off&today=：トグルを動かしたとき用。{ left }。今日のノートが、切り替える前の場所にだけあれば { path, to }、なければ null。
      //   オフの間は .obsidian を読まないので、on は入れたあと、off は切る前に聞く
      // - ?date=&today=：つながりを出す日と今日（today がなければ date と同じ）。答えの形は server/polaris.mjs の view
      // 連動がオフなら、installed のほかは { on: false } だけを返し、何も読まない。
      case 'GET /api/polaris': {
        const params = url.searchParams
        const loaded = settings()
        if (params.get('installed') === '1') {
          const today = params.get('today')
          return send(res, 200, { installed: polaris.installed(), ...(loaded.polarisLink && isValidDate(today) ? { on: true, ...polaris.status(today) } : {}) })
        }
        if (!loaded.polarisLink) return send(res, 200, { on: false })
        if (params.has('switch')) return polarisSwitch(res, params, loaded.periodic)
        const dates = polarisDates(params)
        if (!dates) return send(res, 400, { error: 'date' })
        return send(res, 200, await polaris.view(dates))
      }
      // 仕事を完了にする、元に戻す。{ id（GET の答えの仕事の id）, done, date（今日） }。できなければ 409 で、理由の { key, params }。
      case 'POST /api/polaris/done': {
        let body
        try { body = JSON.parse(await readBody(req, MAX_JSON)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { error: 'bad request' })
        }
        if (typeof body?.id !== 'string' || typeof body.done !== 'boolean' || !isValidDate(body.date)) return send(res, 400, { error: 'done' })
        if (!settings().polarisLink) return send(res, 409, { error: 'polaris', key: 'polaris.done.off', params: {} })
        return answerLater(res, body.later, polaris.finish(body).then(({ refuse, ...answer }) => (refuse ? { status: 409, body: { error: 'polaris', ...refuse } } : { status: 200, body: answer })))
      }
      // 仕事を足す。形は server/polaris.mjs の add。「仕事を足す」は { title, project, date, today, now }、「タスクにする」は { title, line, today, now }。
      // now は今の時刻（YYYY-MM-DDTHH:MM。今日のノートをテンプレートから作るときに使う）。できなければ 409 で、理由の refuse（[{ key, params }, …]）。
      // タスクは作れて今日のノートの行だけが書けなかったときは、409 に path も付ける。
      // 期間のノートを1枚作る（POST /api/polaris/note）。{ name（2027-W03 など）, today, now }。答えの形は POST /api/periodic/open と同じ。
      // name の代わりに link（本文のリンクに書いた名前）なら、答えに name を足す。期間を指さない名前なら { name: null } だけ。dryRun なら書かない。
      case 'POST /api/polaris/task':
      case 'POST /api/polaris/note': {
        let body
        try { body = JSON.parse(await readBody(req, MAX_JSON)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { error: 'bad request' })
        }
        const task = url.pathname === '/api/polaris/task'
        if (!isValidDate(body?.today) || !/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(body.now) || body.now.slice(0, 10) !== body.today) return send(res, 400, { error: 'today' })
        if (!(task ? isPolarisTask(body) : typeof body.link === 'string' || isPeriodName(body.name))) return send(res, 400, { error: task ? 'task' : 'name' })
        if (!settings().polarisLink) return send(res, 409, { error: 'polaris', path: null, refuse: [{ key: 'polaris.add.off', params: {} }] })
        // Vault 全体に同じ名前のノートがないかを見てから作るので、一覧を読み直す。書いたあとも、次に読むときに読み直させる。
        notesCache = null
        const { path: made = null, ...answer } = await (task ? polaris.add(body) : polaris.make({ ...body, anyway: body.anyway === true, dryRun: body.dryRun === true }))
        notesCache = null
        tagIndex.invalidate()
        if (!answer.refuse && !answer.elsewhere && made === null) return send(res, 200, answer.name === null ? answer : { path: null, ...answer })
        if (answer.refuse || made === null) return send(res, 409, { error: 'polaris', path: made, ...answer })
        return send(res, answer.created === false ? 200 : 201, { path: made, ...answer })
      }
      // このノートへのリンクがあるほかのノート（タスクのノートの「関連」の欄）。Vault の外・.md でないパスは断る（400）。
      // truncated：ノートが多すぎて一覧が途中まで（scanVault の上限）のとき true。そのときは全部を調べていない。
      case 'GET /api/backlinks':
        resolveNotePath(root, rel)
        return send(res, 200, await backlinks.query(rel))
      // Vault のタグ。name がなければ、タグの名前と件数の一覧（{ tags: [{ name, count }] }）。name があれば、そのタグを書いた
      // ノートの一覧（{ name, notes: [パス…] }）。どちらにも truncated（ノートが多すぎて一覧が途中まで）と
      // loading（初めの読み込みか読み直しの途中で、読めた分だけの答え）を付ける。一覧の形には、先頭のプロパティの別名も付ける
      // （aliases: [{ path, aliases }]。0.1.13。探す画面と [[ の候補が使う）。
      case 'GET /api/tags': {
        if (!url.searchParams.has('name')) return send(res, 200, await tagIndex.tags())
        const name = url.searchParams.get('name')
        if (!name.trim() || name.length > TAG_NAME_MAX) return send(res, 400, { error: 'name' })
        return send(res, 200, await tagIndex.notesOf(name))
      }
      // 本文に q を含むノート（探す画面の「本文に含むノート」。0.1.13）。q は1文字以上 SEARCH_QUERY_MAX 文字まで、改行は入れない。
      // 返り値：{ notes: [{ path, line, at, length, cutStart, cutEnd }], more（上限で切った）, truncated（ノートが多すぎて一覧が途中まで） }。
      case 'GET /api/search': {
        const q = url.searchParams.get('q') ?? ''
        if (!q.trim() || q.length > SEARCH_QUERY_MAX || /[\r\n]/.test(q)) return send(res, 400, { error: 'q' })
        return send(res, 200, await searchIndex.search(q))
      }
      // タスクのチェック（どの画面でも開いていないタスク）。{ path, done, baseHash（画面が読んだ文の hash） }。答えの形は PUT /api/note と同じ。
      // 書いても、ほかのアプリに消され続けたときは、409 に lost を付ける。
      case 'POST /api/task-done': {
        let body
        try { body = JSON.parse(await readBody(req, MAX_JSON)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { error: 'bad request' })
        }
        if (typeof body?.path !== 'string' || typeof body.done !== 'boolean') return send(res, 400, { error: 'done' })
        const note = readNote(root, body.path)
        if (note.hash !== body.baseHash) return send(res, 409, { conflict: true, current: note.text, hash: note.hash })
        const mark = (text) => {
          const plan = taskDoneChange(text, body.done)
          return plan.ok ? (plan.text ?? text) : null
        }
        // 連動の仕事と同じ名前にする。同じノートを別の欄から押しても、あとに押したほうにそろうように。
        const key = normalizeKey(body.path)
        const { settled } = writer.write(body.path, mark, { key, whole: true })
        return answerLater(res, body.later, settled.then(async (result) => {
          if (result === 'ok') return { status: 200, body: { conflict: false, hash: readNote(root, body.path).hash } }
          if (result === 'dropped') {
            // 別の画面であとから押した分がそろうのを待って、最後の status を答える。
            await writer.idle(key)
            const last = readNote(root, body.path)
            const plan = [true, false].map((done) => taskDoneChange(last.text, done)).find((item) => item.ok && !item.change)
            return { status: 200, body: { conflict: false, hash: last.hash, status: plan?.status } }
          }
          return { status: result === 'gone' ? 404 : 409, body: { error: result, lost: true } }
        }))
      }
      // すぐ答えの出なかった書き込みの答え。まだなら 202 で、また聞きに来てもらう。
      case 'GET /api/wrote': {
        const id = url.searchParams.get('id')
        const found = waiting.get(id)
        if (!found) return send(res, 404, { error: 'unknown' })
        if (!found.answer) return send(res, 202, { id })
        waiting.delete(id)
        return send(res, found.answer.status, found.answer.body)
      }
      // タスクのノートを Tasks/ に作る。目標のノートへのリンクは画面がエディターの変更として足す（サーバーは書き換えない）。
      case 'POST /api/tasks': {
        let body
        try {
          body = JSON.parse(await readBody(req, MAX_JSON))
        } catch (error) {
          if (error.status) throw error
          return send(res, 400, { error: 'bad request' })
        }
        const created = createTaskNote(root, body, { folder: taskIndex.folderName() ?? TASK_FOLDER })
        notesCache = null
        tagIndex.invalidate()
        return send(res, 201, created)
      }
      case 'GET /api/events':
        return events(req, res, rel)
      case 'GET /api/file': {
        const file = resolveAssetPath(root, rel)
        const bytes = fs.readFileSync(file)
        res.writeHead(200, {
          'content-type': MIME[path.extname(file).toLowerCase()],
          'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
          'cache-control': 'no-cache',
        })
        return res.end(bytes)
      }
      case 'POST /api/backup': {
        const { text } = JSON.parse(await readBody(req, MAX_JSON))
        backups.save(rel, text, 'conflict')
        return send(res, 200, { ok: true })
      }
      case 'GET /api/backups':
        readNote(root, rel)
        return send(res, 200, { backups: backups.list(rel) })
      case 'GET /api/backup': {
        readNote(root, rel)
        const text = backups.read(rel, url.searchParams.get('id'))
        return text === null ? send(res, 404, { error: 'not found' }) : send(res, 200, { text })
      }
      case 'POST /api/attachment': {
        const name = path.basename(url.searchParams.get('name') ?? 'image.png')
        const ext = path.extname(name).toLowerCase()
        const stem = path.basename(name, ext).replace(/[^\p{L}\p{N}_-]+/gu, '-') || 'image'
        const now = new Date()
        const stamp = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().replace(/\D/g, '').slice(0, 14)
        const target = `${settings().attachmentDir ?? DEFAULT_ATTACHMENT_DIR}/${stem}-${stamp}${ext}`
        const file = resolveAssetPath(root, target)
        const bytes = await readBody(req, MAX_ATTACHMENT)
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, bytes, { flag: 'wx' })
        return send(res, 201, { path: target })
      }
      // 開いているノート・引用・送る文は、この画面が結び付いたチャットのフォルダーにだけ書く。
      // 結び付いたチャットが無い画面の状態は、どのチャットにも渡さない（書かない）。送る文と引用は断る。
      case 'PUT /api/state': {
        const state = JSON.parse(await readBody(req, MAX_JSON))
        if (!state || typeof state !== 'object' || Array.isArray(state)) return send(res, 400, { error: 'state' })
        // 選んでいる文字は書かない（0.1.8。読むものがない）。0.1.7 の画面のタブが送ってきても捨てる。
        delete state.selection
        delete state.excerpt
        const chat = chatOf(req)
        const asks = Boolean(state.askChat || state.sendChat)
        if (!chat.registered) return asks ? send(res, 409, { error: 'no-chat' }) : send(res, 200, { ok: true, linked: false })
        if (asks && chat.partner !== 'live') return send(res, 409, { error: 'chat-gone' })
        const file = path.join(chat.dir, 'state.json')
        // Modが読み取る前に次の状態で消えないよう、チャットへ送る文字は残す。
        let { askChat, sendChat } = state
        if (!askChat || !sendChat) {
          const saved = readChatJson(chat.dir, 'state.json')
          askChat ??= saved?.askChat
          sendChat ??= saved?.sendChat
        }
        replaceFile(file, JSON.stringify({ ...state, askChat, sendChat, root, updatedAt: Date.now() }), { mode: 0o600 })
        return send(res, 200, { ok: true, linked: true })
      }
      // チャット欄の試験：Modが書いた最後の返事と、最後に送った文の時刻を返す。
      // 時刻も返すのは、ページを読み込み直しても返事待ちを続けられるようにするため。
      // partner: 'live'（結び付いたチャットが動いている）・'gone'（結び付いたチャットがもう無い）・'none'（結び付いていない）。
      // title は結び付いたチャットの名前（Modが分かる範囲で書いたもの）。
      case 'GET /api/chat-reply': {
        const chat = chatOf(req)
        if (!chat.registered) return send(res, 200, { partner: 'none', sent: 0 })
        const reply = readChatJson(chat.dir, 'reply.json') ?? {}
        const sent = readChatJson(chat.dir, 'state.json')?.sendChat?.at ?? 0
        return send(res, 200, { ...(reply && typeof reply === 'object' ? reply : {}), sent, partner: chat.partner, closed: Boolean(chat.closed), goneMs: chat.goneMs, title: chat.title, project: chat.project })
      }
      // チャット枠の試験：Modが書き出した最近の会話を返す。
      case 'GET /api/chat-log': {
        const chat = chatOf(req)
        return send(res, 200, (chat.registered && readChatJson(chat.dir, 'log.json')) || {})
      }
      // チャット枠に添付した画像は、Vaultに混ぜず、エディターの作業フォルダーに置く。
      case 'POST /api/chat-image': {
        const ext = path.extname(path.basename(url.searchParams.get('name') ?? '')).toLowerCase()
        if (!CHAT_IMAGE_EXT.has(ext)) return send(res, 400, { error: 'image only' })
        const bytes = await readBody(req, CHAT_IMAGE_MAX)
        if (!bytes.length) return send(res, 400, { error: 'empty' })
        const dir = path.join(vaultDir, 'chat-images')
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
        // 古い添付画像は、新しく添付するときに片付ける。
        for (const name of fs.readdirSync(dir)) {
          const old = path.join(dir, name)
          try {
            if (Date.now() - fs.statSync(old).mtimeMs > CHAT_IMAGE_KEEP_MS) fs.rmSync(old)
          } catch {
            // 消せなければ次の機会に。
          }
        }
        const file = path.join(dir, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`)
        fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 })
        return send(res, 201, { path: file })
      }
      // チャット枠の吹き出しに、添付した画像の小さな見本を出す。作業フォルダーの中のファイル名だけを受け付ける。
      case 'GET /api/chat-image': {
        const name = url.searchParams.get('file') ?? ''
        if (!/^\d+-[0-9a-f]{8}\.(png|jpe?g|gif|webp)$/.test(name)) return send(res, 400, { error: 'bad name' })
        try {
          const bytes = fs.readFileSync(path.join(vaultDir, 'chat-images', name))
          const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' }[name.split('.').pop()]
          res.writeHead(200, { 'content-type': type, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' })
          return res.end(bytes)
        } catch {
          return send(res, 404, { error: 'not found' })
        }
      }
      // 最近開いたノート（recent.mjs）。何も開いていないときの画面と、ノートを探す画面が使う。
      case 'GET /api/recent':
        return send(res, 200, { notes: readRecent(vaultDir) })
      case 'POST /api/recent': {
        let body
        try { body = JSON.parse(await readBody(req, 64 * 1024)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { errors: [t('server.request.notJson')] })
        }
        // Vault の外や .md でないパスは覚えない（断ったときは 400）。
        resolveNotePath(root, body?.path)
        return send(res, 200, { notes: addRecent(vaultDir, body.path) })
      }
      // 右の列を隠したかと、パネルのボタンのオンとオフ（panels.mjs）。変えた項目だけを、変えた時刻と一緒に受け取る。読むのは index.html の <body data-panels>（page）。
      case 'PUT /api/panels': {
        let body
        try { body = JSON.parse(await readBody(req, 1024)) } catch (error) {
          if (error.status) throw error
          return send(res, 400, { errors: [t('server.request.notJson')] })
        }
        if (!checkPanels(body?.panels)) return send(res, 400, { error: 'panels' })
        writePanels(vaultDir, body.panels)
        return send(res, 200, { ok: true })
      }
      case 'GET /api/state': {
        const chat = chatOf(req)
        return send(res, 200, (chat.registered && readChatJson(chat.dir, 'state.json')) || {})
      }
      default:
        return send(res, 404, { error: 'not found' })
    }
  }

  function page(req, res, url) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method' })
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1))
    const file = path.normalize(path.join(publicDir, rel))
    if (!file.startsWith(publicDir + path.sep)) return send(res, 400, { error: 'path' })
    let bytes
    try {
      bytes = fs.readFileSync(file)
    } catch {
      return send(res, 404, { error: 'not found' })
    }
    // 全体の表示の言語を、画面が文字を書く前に読めるように渡す（src/i18n/index.mjs の startInBrowser。リンクに lang がないときに使う）。
    // 値は auto・en・ja のどれかなので、そのまま属性に書ける。
    // 右の列とパネルの覚えた値も、同じ理由で渡す（src/panel-memory.mjs）。中身は決まった項目の true・false・null と時刻の数だけなので、' で囲んで書ける。
    const index = file === path.join(publicDir, 'index.html')
    if (index) {
      bytes = String(bytes)
        .replace('<html', `<html data-language-setting="${readLanguage(stateDir)}"`)
        .replace('<body', `<body data-vault="${rootId}" data-panels='${JSON.stringify(readPanels(vaultDir))}'`)
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file)] ?? 'application/octet-stream',
      'content-security-policy': CSP,
      'x-content-type-options': 'nosniff',
      // index.html には覚えた値が入るので、ブラウザーに残さない（no-cache だと、「戻る」で前の中身が使われ、ほかのアプリの窓で変えた分が古く見える）。
      'cache-control': index ? 'no-store' : 'no-cache',
    })
    return res.end(bytes)
  }

  async function handle(req, res) {
    // 断るときも含めて、どの応答にも付ける。起動するとき、このポートにいるのが同じVaultのサーバーか確かめるのに使う。
    res.setHeader(VAULT_HEADER, rootId)
    res.setHeader(VERSION_HEADER, SERVER_VERSION)
    const check = checkRequest(req, actualPort)
    if (!check.ok) return send(res, 403, { error: check.reason })
    const url = new URL(req.url, `http://127.0.0.1:${actualPort}`)
    // 止める指示を受け付けたあとに来た、書き込みを伴う要求は受け付けない（処理中のものだけ書き終える）。
    if (shuttingDown && req.method !== 'GET' && req.method !== 'HEAD') return send(res, 503, { error: 'shutting down' })
    // 長く続く接続（events）以外は、終わるまで数える。止める前に、受け付けた保存を書き終えるため。
    const counted = !(req.method === 'GET' && url.pathname === '/api/events')
    if (counted) {
      inflight.add(res)
      res.once('close', () => inflight.delete(res))
    }
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, res, url)
      return page(req, res, url)
    } catch (error) {
      if (res.headersSent) return res.end()
      return send(res, statusOf(error), { error: error.message })
    }
  }

  return {
    backups,
    updater,
    writer,
    // 127.0.0.1 と ::1 の両方で待ち受ける。呼ぶたびに新しく作るので、ふさがっていたら次の番号で呼び直せる。
    listen(port) {
      return new Promise((resolve, reject) => {
        const server = http.createServer(handle)
        // localhostは::1に向くことがある。空けておくと、同じ番号を別のプログラムに取られ、リンクの鍵を読まれる。
        const seat6 = http.createServer(handle)
        server.once('error', reject)
        server.listen(port, '127.0.0.1', () => {
          actualPort = server.address().port
          const finish = () => {
            server.once('close', () => {
              seat6.closeAllConnections()
              seat6.close()
              access?.stop()
            })
            try {
              if (noToken) {
                writeOpenAccess(vaultDir, actualPort, root, lockNonce)
              } else {
                access = createAccess(vaultDir, actualPort, root, ticketMs, lockNonce)
                token = access.token
                fileKey = fileKeyOf(token)
              }
            } catch (error) {
              server.close()
              reject(error)
              return
            }
            backups.prune()
            pruneChats()
            const pruner = setInterval(() => {
              backups.prune()
              pruneChats()
            }, 60 * 60 * 1000)
            pruner.unref?.()
            server.once('close', () => clearInterval(pruner))
            resolve(server)
          }
          seat6.once('error', (error) => {
            // IPv6が使えない環境では取らなくてよい。番号を決めて待ち受けたのに取られているときは、両方を閉じて失敗する（次の番号へ進むため）。
            if (error.code === 'EADDRINUSE' && port !== 0) {
              server.close(() => reject(error))
              return
            }
            finish()
          })
          seat6.listen(actualPort, '::1', finish)
        })
      })
    },
  }
}
