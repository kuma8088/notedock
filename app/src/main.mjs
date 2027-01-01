import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, startCompletion } from '@codemirror/autocomplete'
import { defaultKeymap, deleteLine, history, historyKeymap, indentWithTab, insertNewline, isolateHistory, toggleComment, undoDepth } from '@codemirror/commands'
import { deleteMarkupBackward } from '@codemirror/lang-markdown'
import {
  HighlightStyle,
  foldAll,
  foldEffect,
  foldGutter,
  foldKeymap,
  foldable,
  indentUnit,
  syntaxHighlighting,
  syntaxTree,
  unfoldAll,
} from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { openSearchPanel, search, searchKeymap, selectNextOccurrence } from '@codemirror/search'
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView, crosshairCursor, drawSelection, dropCursor, hoverTooltip, keymap, rectangularSelection } from '@codemirror/view'
import { tags } from '@lezer/highlight'

import { bindChatCode, rememberChatLink, CHAT_PARTNER_TEXT, chatImageUrl, chatLinkFromHash, fileUrl, keepChatDraft, keepChatImages, markKeyRefused, needTicketUrl, recalledChatLink, sendFailText, setFileKey, stashBindCode, takeChatDraft, takeChatDraftChips, takeChatImages, takeKeyRefused, ticketFromHash, tokenFromHash } from './access.mjs'
import { appearanceVars, noteWidthChoice } from './appearance.mjs'
import { pickTableEntry, rememberTableWidths, tableTotalFor, tableWidthsFor } from './table-widths.mjs'
import { findHeading, hashKeys, hashMarkField, hashTooltipClass, headingsOf, linkCompletion, tagCompletion, wikiLinkCompletion } from './complete.mjs'
import { calendarModel, shiftMonth } from './calendar.mjs'
import { createTimelineSide } from './timeline-side.mjs'
import { isPlanNote, panelKey, periodLinkName, periodicPanelAfterChange, periodicPanelShown, periodicPlaceOf, periodInfo, todayButtonHidden, isValidDate } from './periodic.mjs'
import { createPolarisCheck, withDone } from './polaris/check.mjs'
import { convertChanges, convertLine, convertStop, convertUndo, isDayRow, linkCount } from './polaris/convert.mjs'
import { addedNotice, hrefOf, offersBlock, onPolarisPart, projectChoices } from './polaris/widget.mjs'
import { createPanelMemory, savedPanels } from './panel-memory.mjs'
import { PRODUCT } from './product.mjs'
import { askChoice, askConfirm, askNewNote, askNewTask, askPlace, askPolarisTask, askRestart, askText, showCopyable, showMessage } from './dialogs.mjs'
import { copyText } from './copy.mjs'
import { IS_MAC, isBodyKey, isChatSendKey, keyLabel, localizeKeyHints } from './keys.mjs'
import { HOTKEY_COMMANDS, applyHotkeyHints, builtinKeys, hotkeyMarks, hotkeyProblem, resolveHotkeys, sameHotkeyMarks, sameHotkeys, saveHotkey, writtenHotkeys } from './hotkeys.mjs'
import { openHotkeySettings } from './hotkey-settings.mjs'
import { formatDateTime, knowsAutoLanguage, language, languageSettingOf, saveLanguageSetting, t, tn } from './i18n/index.mjs'
import './html-text.mjs'
import { isExternal, normalizeKey, relativeHref, resolveHref, wikiLinkOf } from './links.mjs'
import { absolutePath, ancestorsOf, buildTree, checkNewNote, childFolders, defaultNoteDir, newNotePath, noteFolders, planFailure, rememberPlace, resolvePasted, searchFolders, trashQuestion } from './files.mjs'
import { alphaChildEnter, alphaListEnter } from './alpha-list.mjs'
import { continueListMarkup } from './list-enter.mjs'
import { foldedLines, foldsChanged, listMarkerFold } from './folds.mjs'
import { hangingIndent } from './hanging.mjs'
import { noteMarkdown } from './markdown-ext.mjs'
import { MSG, createReplyWaiters, draftKey, isPaneMessage, pickDraft, strandedDrafts, targetPane } from './pane.mjs'
import { minimalChange } from './merge.mjs'
import { editableExtensions, endQuietAfterClick, focusEndsQuiet, frontmatterEnd, frontmatterGuard, frontmatterRepair, partCursor, partKind, pasteOpensNote, pastePlace, pressedPart, propsBlankAt, refocusesBody } from './modes.mjs'
import { cursorQuiet, keyEndsQuiet, hrefAt, madeTaskLine, noteContext, noteMode, polarisField, previewField, setComposing, setCursorQuiet, setMode, setNoteBusy, setPolaris, setTagColors, setTaskRelated, setTaskTable, tagColorsField, taskRelatedField, taskTableField, togglePropsPanel, typingStart, todayBlocks } from './preview.mjs'
import { sameTagColors, tagColorOf, tagColorTableOf } from './tag-colors.mjs'
import { createSaver } from './save.mjs'
import { createSplit } from './split.mjs'
import { calloutSpec, checklistSpec, codeBlockSpec, commentSpec, currentFormat, headingSpec, horizontalRuleSpec, inlineSpec, lineKindSpec, linkSpec, tableSpec } from './toolbar.mjs'
import { createConnectionWatch, createUpdateNotice, createVersionWatch } from './connection.mjs'
import { richText } from './rich-text.mjs'
import { excerptFrom, linesFrom, pickedLines, selectedExcerpt, selectedLines } from './lines.mjs'
import { aliasHits, bodyHits, lineParts } from './switcher-search.mjs'
import { applyMention, headingTarget, mentionCandidates, mentionQuery, sectionsOf, unwritableCount, writablePath } from './mention.mjs'
import { CHAT_TEXT_MAX, chipFromToken, chipLabel, chipToken, createChipOff, splitChips, tooLongBy, uniqueChips, withChips } from './chat-chips.mjs'
import { RESUME_GAP_MS, createLogTurns, reconnectPlan, waitingForPartner } from './chat-reconnect.mjs'
import { slashCandidates, slashQuery } from './slash.mjs'
import { beginTableCell, historyStep, showMenu } from './widgets.mjs'
import { TASK_FOLDER, frontmatterBlock, isTaskItems, isTaskNote } from './tasks.mjs'
import { nextRelatedLinks, relatedView } from './task-related.mjs'
import { outlineLinksView } from './outline-links.mjs'
import { checkNewTask, dailyDateOf } from './task-buckets.mjs'
import { createTaskSide } from './task-side.mjs'
import { createTagSide, tagsShownAtStart } from './tag-side.mjs'
import { SPLIT_PANELS, chatDragWidth, chatFoldAtStart, chatSideWidth, dragCascade, dragPair, mergeSplit, parseSplit, sharesFor, sharesFromSizes, splitRange } from './side-split.mjs'
import { collectDescendants, confirmedChildren, deleteChoices, deleteQuestion, deletedText, findTask, isUnderTaskFolder, pathKey, planUnlinkInNote, relocateLink, sameOpenNote, propLinkTarget, sourceLinkNote, sourceNoteOf, taskTitleOf, trashFailedNotice, unlinkedTrashCheck, unlinkRange, unsavedBlockText } from './task-delete.mjs'
import { keptLinesText } from './relink.mjs'
import { canUndoDirectly, checkboxLeftOut, createFailedText, createLostText, createdText, expectedTaskPath, leftoverText, linkRemoval, menuForLine, menuHint, moveChanges, moveUndoChange, movedBody, notLinkedText, periodicRootOf, planAfterCreate, reasonText, sameLineAfterWait, selectedAt, taskForDocLine, taskRequestBody, historyLinkChange, taskLinkCount, goneFromList, trashedWith, undoFailedText, undoneText } from './task-convert.mjs'
import { checkboxOf } from './task-line.mjs'
import { buildTaskTable, createLatestLoader, createTaskView, mayBeAmong, noteRelation, optimisticStatus, taskOfList } from './task-check.mjs'
import { TASK_APPLY_MS, TASK_CHECK_FAILED, TASK_SAVE_MS, answerApplyRequest, answerCheckRequest, applyTaskDoneInEditor, chooseTaskWrite, createRightAsker, writeClosedTask } from './task-write.mjs'
import { backCandidates, openReturn, pushTrail, returnCandidates, runBack, stillOnGone, trailAfterPop, trailAfterReturn } from './note-trail.mjs'
import { parseFrontmatter, setProperty } from './yaml-lite.mjs'
import { fillIcons, showHeadingButton, showSplitButton, showThemeButton } from './icons.mjs'
import { buildStart, startItems } from './start.mjs'
import { setupTips } from './tip.mjs'
import { setupToast } from './toast.mjs'
import { oneRow } from './bar-fit.mjs'
import { createSideColumn, watchPanelToggles } from './panel-toggles.mjs'

const $ = (id) => document.getElementById(id)

// 左右に並べたときの右の枠は、同じページを ?pane=right で開く。右の枠では、上のボタン列と右端の一覧を使わない。
const PANE = new URLSearchParams(location.search).get('pane') === 'right' ? 'right' : 'left'
document.body.dataset.pane = PANE
// 右の枠への連絡の送り先。右の枠からは、いつも同じアドレスの左（親のページ）へ送る。
const toLeft = (message) => parent.postMessage(message, location.origin)
// 右の枠は全体の半分ほどの幅なので、自分の幅では決めず、いつも「狭くない」として扱う。
function isNarrow() {
  return PANE !== 'right' && matchMedia('(max-width: 640px)').matches
}
// 右の枠が開いているか（左の枠で使う）。一時保存を戻すときに見る。
let rightOpen = false
function setRightOpen(open) {
  rightOpen = Boolean(open)
}
// 右の枠が操作中か（右の枠で使う）。左から ACTIVE で知らされる。
let paneActive = false
// 左の枠で使う。右の枠から OPENED と STATE で知らされた、右の枠のノートの様子。
let rightState = { path: null, dirty: false, headings: null, lines: null, pick: 0, excerpt: '', related: false }
// この枠で行を選び直すたびに変わる数（pickedLines）。送った行のチップを、選び直すまで出さないために使う（0.1.19）。
// 右の枠を開き直しても前と同じ数にならないように、時刻から始める。
let pickCount = Date.now()
// 右の枠の準備ができたら開いてもらうノート。分けた直後や、分けてすぐ右で開くときに使う。
let rightWant = null
// 右の枠が最後に知らせてきた、開いているノート。同じノートの OPENED は見出しの更新として扱う。
let rightShown = null
// 画面を左右に分ける係。右の枠の中では使わない。
const split = PANE === 'right' ? null : createSplit({ layout: $('layout'), editor: $('editor'), onMessage: receiveFromRight, onActiveChange: activeChanged })
const rightActive = () => split?.active() === 'right'
const activePane = () => split?.active() ?? 'left'
const external = Annotation.define()
// チェックボックス（ほかのノート・サイドバー）から、開いているタスクのノートの status を書き換えた変更の印（K3、設計12）。
// external と違い、保存は頼む（onUpdate）。元に戻すの履歴には積まない。
const taskCheckEdit = Annotation.define()
const contextSlot = new Compartment()
const editableSlot = new Compartment()
// キーの割り当て（0.1.8 BL-044）。settings.json の hotkeys を読んだら、開いているエディターのキーをここで差し替える（読み込み直さない）。
const keysSlot = new Compartment()

// 編集できない理由 → 文字の表のキー。知らない理由は main.reason.unknown。
const REASONS = {
  'mixed-eol': 'main.reason.mixedEol',
  bom: 'main.reason.bom',
  'not-utf8': 'main.reason.notUtf8',
  excalidraw: 'main.reason.excalidraw',
}
const reasonBanner = (reason) => t(Object.hasOwn(REASONS, reason) ? REASONS[reason] : 'main.reason.unknown')
// 状態 → 文字の表のキー（文字は i18n/main.mjs の main.status.*）。
const STATUS_TEXT = {
  // ふだん出る短い状態は、前より幅が狭くなるときだけ短い言葉にする（0.1.6）。saved・saving は日本語の表示でも英語のまま。
  // 保存できなかったときなど、何かをしてほしい知らせは表示の言語で出す。
  saved: 'main.status.saved',
  updated: 'main.status.updated',
  dirty: 'main.status.dirty',
  saving: 'main.status.saving',
  // 帯（#banner）に全文が出る知らせは、上の段には短い見出しだけを出す。「入力は続けられます」は帯の文にある。
  offline: 'main.status.offline',
  gone: 'main.status.offline',
  'save-failed': 'main.status.saveFailed',
  conflict: 'main.status.paused',
  removed: 'main.status.removed',
  blocked: 'main.status.readonly',
  elsewhere: 'main.status.paused',
  readonly: 'main.status.readonly',
}

const storage = {
  get(key, fallback = null) {
    try {
      const value = localStorage.getItem(key)
      return value === null ? fallback : JSON.parse(value)
    } catch {
      return fallback
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // 保存領域が使えなくても編集は続ける。
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key)
    } catch {
      // 同上
    }
  },
}

// 右の列を隠したかと、パネルのボタンのオンとオフ。サーバーにも覚える（panel-memory.mjs）。読むのは storage から。
// 送ってすぐ画面を閉じても届くように、keepalive を付ける。
const panelMemory = createPanelMemory({
  storage,
  saved: PANE === 'right' ? {} : savedPanels(document.body.dataset.panels),
  vault: document.body.dataset.vault,
  send: (body) => request('/api/panels', { method: 'PUT', body: JSON.stringify(body), keepalive: true }),
})

// タブを閉じる途中の送信は、keepaliveを付けないと捨てられる。付けられるのは64KBまで。
const KEEPALIVE_LIMIT = 60_000
let unloading = false
let rootId = ''
const TOKEN_KEY = 'access-token'
let accessToken = storage.get(TOKEN_KEY, '')
let tokenRefused = false
// 鍵付きの場所で開かれ、その鍵をサーバーに断られた（期限切れ・使用済み）。開けない画面は、これを need-ticket に付けて送る。
// 鍵を断られたあとに読み込み直したときは、タブの中の印から引き継ぐ。
const sessionStore = (() => {
  try {
    return window.sessionStorage
  } catch {
    return undefined
  }
})()
let keyRefused = takeKeyRefused(sessionStore)
// チャット欄の送り先。chatLink は、このタブだけの鍵（サーバーが結び付けの合図と引き換えて渡したもの）。タブの中に覚え、読み込み直しても使う。
// アドレスの #s= は、エディターを開いたチャットのModが作った、一度だけ使える結び付けの合図。合言葉や鍵がアドレスから消される前に読む。
let chatLink = recalledChatLink(sessionStore)
// 合図は、アドレスから消す前にタブの中へ退避し、引き換えが済むまで残す（bindChatCode）。
function takeChatBindCode() {
  const code = chatLinkFromHash(location.hash)
  if (!code) return false
  stashBindCode(sessionStore, code)
  // 合言葉も鍵も無い形（#s= だけ）なら、ここでアドレスから消す。
  if (!tokenFromHash(location.hash) && !ticketFromHash(location.hash)) {
    window.history.replaceState(window.history.state, '', `${location.pathname}${location.search}`)
  }
  return true
}
takeChatBindCode()

// 返事を見たか・このタブから送ったかの印。送り先はタブごとに違うので、タブの中（sessionStorage）に覚える。
const tabFlags = {
  get(key) {
    try {
      return Number(sessionStore?.getItem(`notedock-${key}`)) || 0
    } catch {
      return 0
    }
  },
  set(key, value) {
    try {
      sessionStore?.setItem(`notedock-${key}`, String(value))
    } catch {
      // 保存領域が使えなければ、覚えない。
    }
  },
}

// 退避した結び付けの合図を、このタブだけの鍵と引き換える。合言葉が要る。引き換えられたらtrueを返す。
// 起動時に合言葉が無く開けない画面（locked）になったタブでも送れるよう、request ではなく fetch で直接送る。
async function bindChat() {
  const cred = await bindChatCode({ store: sessionStore, fetchImpl: (url, init) => fetch(url, init), token: accessToken })
  if (!cred) return false
  chatLink = cred
  return true
}

// 合言葉がURLに残らないよう、受け取ったらすぐ消す。変わっていればtrueを返す。
function takeToken() {
  const token = tokenFromHash(location.hash)
  if (!token) return false
  window.history.replaceState(window.history.state, '', `${location.pathname}${location.search}`)
  const changed = token !== accessToken
  accessToken = token
  storage.set(TOKEN_KEY, token)
  return changed
}

// チャットのリンクの鍵を合言葉に引き換える。鍵は一度しか使えないので、すぐURLから消す。変わっていればtrueを返す。
async function takeTicket() {
  const ticket = ticketFromHash(location.hash)
  if (!ticket) return false
  window.history.replaceState(window.history.state, '', `${location.pathname}${location.search}`)
  let response
  try {
    response = await fetch('/api/claim', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-note-editor': '1' },
      body: JSON.stringify({ ticket }),
    })
  } catch {
    return false
  }
  // 期限切れのリンクでも、覚えているものが合っていれば開けるので、ここでは止めない。
  if (response.status === 401) keyRefused = true
  if (!response.ok) return false
  keyRefused = false // 引き換えられたので、前に断られたことは忘れる（古い「断られた」を送らない）
  const { token } = await response.json()
  const changed = token !== accessToken
  accessToken = token
  storage.set(TOKEN_KEY, token)
  return changed
}

const tokenHeader = () => (accessToken ? { 'x-note-token': accessToken } : {})

// 開けない画面を出すときに、Modへ「鍵のリンクがほしい」と知らせる。1回目と、その3秒後の2回目だけ。
// どちらも、鍵を断られたかどうか（keyRefused）を付ける。Modは断られたときだけClaudeに頼み直す。
// 返事の pending（Modが開き直しを頼んでいるか）で、画面の文を出し分ける。返事が来なければ、初めの文のまま。
// 開き直しを待つのは最長150秒。それでも開かなければ、「ノートを開く」の案内に戻す。
const LOCKED_RETRY_MS = 3000
const LOCKED_PENDING_MAX_MS = 150 * 1000
let ticketAsked = false
function askForTicket() {
  if (ticketAsked) return
  ticketAsked = true
  const title = $('locked-title')
  const body = $('locked-body')
  const defaults = [title.textContent, body.textContent]
  const draw = (pending) => {
    ;[title.textContent, body.textContent] = pending ? [t('main.locked.reopening'), t('main.locked.afterClaude')] : defaults
  }
  let giveUp = 0
  const url = needTicketUrl(keyRefused)
  const ask = () => fetch(url, { method: 'POST', headers: { 'x-note-editor': '1' } })
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      if (document.body.dataset.locked !== 'true') return
      if (!data) return
      draw(data.pending === true)
      if (data.pending === true && !giveUp) giveUp = setTimeout(() => draw(false), LOCKED_PENDING_MAX_MS)
    })
    .catch(() => {})
  ask().then(() => setTimeout(ask, LOCKED_RETRY_MS))
  // 同じ場所の別のタブが開けたら、こちらも読み込み直して開く。
  window.addEventListener('storage', (event) => {
    if (event.key === TOKEN_KEY && event.newValue) location.reload()
  })
}

function refuseToken() {
  tokenRefused = true
  if (view) otherVault()
  else {
    document.body.dataset.locked = 'true'
    askForTicket()
  }
}

function otherVault() {
  if (saver) saver.elsewhere()
  else if ($('status').dataset.state !== 'elsewhere') setStatus('elsewhere')
}

async function request(url, options = {}) {
  // 開けない画面のあいだは、どうせ断られる問い合わせを送らない。
  if (document.body.dataset.locked) return { status: 0, ok: false, data: null }
  const response = await fetch(url, {
    ...options,
    keepalive: options.keepalive === true || unloading && (options.body?.length ?? 0) * 3 < KEEPALIVE_LIMIT,
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      'x-note-editor': '1',
      ...(rootId ? { 'x-note-root': rootId } : {}),
      ...tokenHeader(),
      ...(chatLink ? { 'x-note-chat': chatLink } : {}),
      ...options.headers,
    },
  })
  if (response.status === 412) otherVault()
  if (response.status === 401) refuseToken()
  const data = response.headers.get('content-type')?.includes('json') ? await response.json() : null
  return { status: response.status, ok: response.ok, data, version: response.headers.get(VERSION_HEADER) }
}

// ノートの一部を直してもらう。ほかのアプリで打っている途中でも残るように書くので、終わるまで数秒かかることがある。
// すぐ終わらなければ番号（202）が返るので、終わるまで短く聞きに行く。答えの形は request と同じ。頼んだあとの答えを受け取れなかったときは { ok: false, unknown: true }。
const WROTE_POLL_MS = 200
async function requestWrite(url, body) {
  let result = await request(url, { method: 'POST', body: JSON.stringify({ ...body, later: true }) })
  while (result.status === 202) {
    await new Promise((resolve) => setTimeout(resolve, WROTE_POLL_MS))
    result = await request(`/api/wrote?id=${encodeURIComponent(result.data.id)}`).catch(() => ({ status: 404 }))
    if (result.status === 404) return { ok: false, unknown: true }
  }
  return result
}

const noteUrl = (path) => `/api/note?path=${encodeURIComponent(path)}`
const api = {
  async read(path) {
    const result = await request(noteUrl(path))
    if (!result.ok) throw Object.assign(new Error(result.data?.error ?? 'read failed'), { status: result.status })
    return result.data
  },
  async write(path, text, baseHash) {
    // Polaris Planner と連動しているときだけ、今日の日付も送る（今日のノートなら、サーバーが行とタスクの完了をそろえる）。
    const result = await request(noteUrl(path), { method: 'PUT', body: JSON.stringify({ text, baseHash, ...(polarisOn ? { today: todayText() } : {}) }) })
    if (result.status === 409) return result.data
    if (!result.ok) throw Object.assign(new Error(result.data?.error ?? 'save failed'), { status: result.status })
    if (isTaskFolderPath(path)) tasksSaved()
    else noteSaved()
    return result.data
  },
  // 開いていないタスクのチェック。書く中身はサーバーが、読み直した文から作る。
  async check(path, done, baseHash) {
    const result = await requestWrite('/api/task-done', { path, done, baseHash })
    if (result.unknown) return { unknown: true }
    if (result.status === 409) return result.data
    if (!result.ok) throw Object.assign(new Error(result.data?.error ?? 'save failed'), { status: result.status })
    tasksSaved()
    return result.data
  },
  async backup(path, text) {
    await request(`/api/backup?path=${encodeURIComponent(path)}`, { method: 'POST', body: JSON.stringify({ text }) })
  },
}

// テスト用のコピーと実際のVaultで同じパスの下書きが混ざらないよう、Vaultごとの印で分ける。
let vaultName = ''
// 右の枠は、同じノートの左の一時保存を消さないよう、別の名前で残す。
const drafts = {
  set: (path, draft) => storage.set(draftKey(vaultName, path, PANE), draft),
  remove: (path) => storage.remove(draftKey(vaultName, path, PANE)),
  get: (path) => storage.get(draftKey(vaultName, path, PANE)),
}

const highlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.processingInstruction, color: 'var(--muted)' },
  { tag: tags.contentSeparator, color: 'var(--muted)' },
  { tag: tags.monospace, fontFamily: 'var(--mono)' },
  { tag: tags.keyword, color: 'var(--code-keyword)' },
  { tag: [tags.string, tags.special(tags.string)], color: 'var(--code-string)' },
  { tag: tags.comment, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: [tags.number, tags.bool, tags.null], color: 'var(--code-number)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--code-function)' },
  { tag: [tags.typeName, tags.className], color: 'var(--code-type)' },
])

let view = null
let saver = null
let events = null
let notes = []
let known = null
// ノートの一覧（known）が途中まで（ノートが多すぎるとき）か。GET /api/notes の truncated。
let notesTruncated = false
// Vault の中の画像（GET /api/notes の assets）。![[画像.png]] を名前から探すのに使う。
let assets = null
// 前に受け取った assets を1つの文字にしたもの。変わったときだけ表示を作り直す。
let assetsText = ''
let currentPath = null
// この枠で開いたノートの順番（0.1.5 J。タスクを削除したあとの戻り先に使う）。メモリーの中だけ。左右の枠は別のページなので、枠ごとに別。
let noteTrail = []
// ノートは編集の表示（live）で開く。上の「ソース」で Markdown の文字のままの表示（source）に切り替えられる。
let mode = 'live'
// ノートを開いた回の番号（openNote で中身を入れ替えるたびに1つ増やす）。
let openRound = 0
let rootPaths = []
let platform = 'darwin'
let vaultLabel = ''
let allNotes = []
// ファイル欄に出すフォルダー。中身のないフォルダーも入る。
let folders = []
let sourceOnly = false
let editable = true
let hoverWithMeta = false
let stateTimer = null

const CHECK_TIMEOUT_MS = 4000
// サーバーが応答に付ける、自分のバージョン（server/config.mjs の VERSION_HEADER と同じ名前）。
const VERSION_HEADER = `x-${PRODUCT.toLowerCase()}-version`
let connectionWatch = null
let versionWatch = null
let currentReason = null

// 何か応答があればつながっている。401・412も、今の処理に任せてつながっている扱いにする。
// 応答のバージョンが、画面を読み込んだときと違えば（新しいバージョンに入れ替わった）、つながった知らせのあとで確かめる。
async function checkConnection() {
  if (document.hidden) return 'skip'
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
  try {
    const { version, data } = await request('/api/health', { signal: controller.signal })
    if (PANE !== 'right' && (data?.update || updateState.update)) setTimeout(() => syncUpdate().catch(() => {}), 0)
    if (versionWatch && version) setTimeout(() => versionWatch.seen(version).catch(() => {}), 0)
    if (languageWatch) setTimeout(() => syncLanguage().catch(() => {}), 0)
    return 'up'
  } catch {
    return 'down'
  } finally {
    clearTimeout(timer)
  }
}

function connectionChanged(next) {
  const current = $('status').dataset.state
  if (next === 'online') {
    if (current !== 'offline' && current !== 'gone') return
    restoreBanner()
    if (currentPath) connectEvents(currentPath)
    if (saver) saver.save()
    else setStatus('saved')
    return
  }
  // ぶつかった・消えた・編集できないなど、もっと大事な表示を上書きしない。
  if (['conflict', 'removed', 'blocked', 'elsewhere', 'readonly'].includes(current)) return
  setStatus(next)
}

// つながったら、つながらない表示を消し、開いているノート本来の案内に戻す。
function restoreBanner() {
  const banner = $('banner')
  if (!editable) {
    banner.hidden = false
    banner.textContent = reasonBanner(currentReason)
  } else if (sourceOnly) {
    banner.hidden = false
    banner.textContent = t('main.sourceOnly')
  } else {
    banner.hidden = true
  }
}

// 読み込み直す前に、左と右の枠の書きかけを保存しきる。保存しきれなければ、下書きを書き直して読み込み直さない。
async function saveBeforeReload() {
  commitOpenField()
  await saver?.flush()
  const state = $('status').dataset.state
  if (saver && state === 'conflict') return 'conflict'
  if (saver && !CLEAN_STATES.has(state)) {
    saver.keepDraft()
    return 'failed'
  }
  if (split?.isOpen() && (await split.save()).dirty) return 'failed'
  return 'saved'
}

// 版や言語が変わって読み込み直すとき、チャット欄に送らずに残していた文と、@ で選んだ札と、添付した画像を退避する。チャット欄を組むとき（setupChatBox）に戻す（0.1.9 のレビュー。画像は 0.1.19）。
function reloadKeepingChat() {
  keepChatDraft(sessionStore, $('chat-input').value, pinnedChips())
  keepChatImages(sessionStore, chatImages())
  location.reload()
}

// 右の枠は左のページの中にあるので、読み込み直すのは左だけ（右も一緒に読み込み直される）。
function startVersionWatch(loaded) {
  if (PANE === 'right' || versionWatch) return
  versionWatch = createVersionWatch({
    loaded,
    save: saveBeforeReload,
    reload: reloadKeepingChat,
    notify: () => showNotice(t('main.notice.versionConflict', { product: PRODUCT })),
  })
}

// 表示の言語の設定（language.json）が、読み込んだときから変わったら、書きかけを保存してから読み込み直す（0.1.9。A-004 log-029）。
// 変えるのは、この画面の設定画面、Claude のツール（PUT /api/language）、ほかの Vault のサーバーのどれでもよい。つながりの確かめ（5秒ごと）のたびに読む。
// 比べる元は、読み込んだときにサーバーが <html data-language-setting> に書いた値。読み込み直すのは版の入れ替わりと同じく左だけ。
let languageWatch = null
function startLanguageWatch() {
  if (PANE === 'right' || languageWatch) return
  languageWatch = createVersionWatch({
    loaded: languageSettingOf({ language: document.documentElement.dataset.languageSetting }),
    save: saveBeforeReload,
    reload: reloadKeepingChat,
    notify: () => showNotice(t('main.notice.languageConflict')),
  })
}

async function syncLanguage() {
  const { ok, data } = await request('/api/language')
  if (ok) await languageWatch?.seen(languageSettingOf(data))
}

// ---- 新しい版の知らせ（0.1.19。A-004 log-084） ----
// health の update で新しい版があると分かったら、確認の設定も一緒に GET /api/update-check で読み、画面の上の知らせと設定の「新しい版」の欄に出す。
// ダウンロードのあいだは、進み具合を出すために短い間隔で読む。右の枠では出さない。
const UPDATE_POLL_MS = 500
const UPDATE_TEXT = {
  available: 'main.update.available',
  downloading: 'main.update.downloading',
  ready: 'main.update.ready',
  manual: 'main.update.manual',
  notArrived: 'main.update.notArrived',
  failed: 'main.update.failed',
  later: 'main.update.later',
}
const UPDATE_BUTTON = {
  update: ['main.update.action.update', startUpdate],
  retry: ['main.update.action.retry', startUpdate],
  restart: ['main.update.action.restart', openRestart],
  later: ['main.update.action.later', putOffUpdate],
  close: ['main.close', putOffUpdate],
}
const RESTART_TEXT = {
  saveFailed: 'main.restart.saveFailed',
  quitting: 'main.restart.quitting',
  asking: 'main.restart.asking',
  waiting: 'main.restart.waiting',
  notFound: 'main.restart.notFound',
  offline: 'main.banner.offline',
}
// この画面を読み込んだときのサーバーのバージョン。
let currentVersion = ''
let updateState = { check: true, result: null }
let updateTurn = 0
let updateTimer = null

// 保存できていないノートの下書きが残っていれば、その注意。アプリを終了すると下書きは消える。残っていなければ null。
// 左右に分けているときは、下書きが戻る枠も書く（書いた枠で開かないと戻らないため）。
function draftsLeft() {
  let keys = []
  try {
    keys = Object.keys(localStorage)
  } catch {
    // 保存領域を読めなければ、下書きもない。
  }
  const open = Boolean(split?.isOpen())
  const left = strandedDrafts(keys, vaultName, { left: canSave() ? currentPath : null, right: open && rightState.canSave ? rightState.path : null })
  return [...new Set(left.map(({ path, pane }) => (open ? t(pane === 'right' ? 'main.restart.draftRight' : 'main.restart.draftLeft', { path }) : path)))]
}

function draftWarning(names) {
  if (!names.length) return null
  const box = document.createElement('div')
  box.className = 'rich-warn'
  const text = document.createElement('p')
  text.textContent = t('main.restart.drafts')
  const list = document.createElement('ul')
  list.append(...names.map((name) => Object.assign(document.createElement('li'), { textContent: name })))
  box.append(text, list)
  return box
}

// 段階の表示（connection.mjs の updateView）を、文とボタンにして box に入れる。同じ内容なら触らない（選んでいるボタンとスクロールの位置を残すため）。
// 自分で終了する手順（manual）には、残っている下書きの注意も入れる。再起動の確認の画面では、そこに出す（openRestart）。
function drawUpdate(box, view) {
  const drafts = view?.stage === 'manual' ? draftsLeft() : []
  const shown = view ? JSON.stringify([view.version, view.stage, view.percent, drafts]) : ''
  if (box.dataset.shown === shown) return
  box.dataset.shown = shown
  box.dataset.stage = view?.stage ?? ''
  box.hidden = !view
  if (!view) return box.replaceChildren()
  const buttons = document.createElement('div')
  buttons.className = 'update-actions'
  buttons.append(...view.actions.map((action) => bannerButton(t(UPDATE_BUTTON[action][0]), UPDATE_BUTTON[action][1])))
  // 先頭が主なボタン。「閉じる」だけのときは控えの見た目にする。
  if (view.actions.length > 1) buttons.firstChild.className = 'primary'
  const text = richText(t(UPDATE_TEXT[view.stage], { version: view.version, percent: view.percent, current: currentVersion }))
  const warning = draftWarning(drafts)
  if (warning) text.firstChild.after(warning)
  box.replaceChildren(text, ...(view.actions.length ? [buttons] : []))
}

const updateNotice = createUpdateNotice({ store: sessionStore, show: (view) => drawUpdate($('update-notice'), view) })

function takeUpdate(state) {
  updateTurn += 1
  updateState = state
  updateNotice.seen(state)
  hotkeySettings?.refreshUpdates()
  clearTimeout(updateTimer)
  if (state.update?.stage === 'downloading') updateTimer = setTimeout(() => syncUpdate().catch(() => {}), UPDATE_POLL_MS)
}

async function syncUpdate() {
  const turn = updateTurn
  const { ok, data } = await request('/api/update-check')
  // 読んでいるあいだに、確認や設定の答えが先に届いていたら、古い答えを使わない。
  if (ok && turn === updateTurn) takeUpdate(data)
}

async function startUpdate() {
  const { ok, data } = await request('/api/update', { method: 'POST' }).catch(() => ({ ok: false }))
  if (ok) takeUpdate({ ...updateState, update: data.update })
  else await syncUpdate().catch(() => {})
}

// 「あとで」と「閉じる」。設定の画面で押したときは、どこから続けられるかの文が見えるように、設定の画面も閉じる。
function putOffUpdate() {
  updateNotice.later()
  hotkeySettings?.close()
}

async function openRestart() {
  const { version } = updateState.update // 確認の画面を開いたときの版。開いているあいだに次の版が見つかったら、サーバーが断る
  await askRestart({
    version,
    unsent: Boolean($('chat-input').value.trim() || pinnedChips().length || chatImages().length),
    drafts: draftWarning(draftsLeft()),
    save: saveBeforeReload,
    restart: async () => {
      const { status, data } = await request('/api/restart-app', { method: 'POST', body: JSON.stringify({ version, language: language() }) })
      return status === 202 ? 'quitting' : data?.error === 'app' ? 'notFound' : 'stale'
    },
    text: (stage) => t(RESTART_TEXT[stage]),
  })
  await syncUpdate().catch(() => {})
}

// 設定の「新しい版」の欄（hotkey-settings.mjs の updateSection の形）。
const updateChoice = {
  get current() {
    return currentVersion
  },
  state: () => updateState,
  draw: drawUpdate,
  check: async () => {
    const { ok, data } = await request('/api/update-check', { method: 'POST' }).catch(() => ({ ok: false }))
    takeUpdate(ok ? data : { ...updateState, result: 'failed' })
  },
  setAutomatic: async (check) => {
    const { ok, data } = await request('/api/update-check', { method: 'PUT', body: JSON.stringify({ check }) }).catch(() => ({ ok: false }))
    if (ok) takeUpdate(data)
    return ok ? { ok } : { ok, why: t('main.status.offline') }
  },
}

function startConnectionWatch() {
  if (connectionWatch) return
  connectionWatch = createConnectionWatch({ check: checkConnection, onChange: connectionChanged })
  connectionWatch.start()
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) connectionWatch.poke()
  })
}

// タブを開いている間に1回だけ出すための印。中身は今までどおり notedock.portMovedShown。
const PORT_MOVED_KEY = `${PRODUCT.toLowerCase()}.portMovedShown`

function showPortMovedOnce(health) {
  if (!health.portMoved) return
  try {
    if (sessionStorage.getItem(PORT_MOVED_KEY)) return
  } catch {
    // 覚えられなくても、出すだけは出す。
  }
  showNotice(t('main.notice.portMoved'))
  try {
    sessionStorage.setItem(PORT_MOVED_KEY, '1')
  } catch {
    // 同上。
  }
}

// 閉じるボタン付きのお知らせを、画面の上に出す。
function showNotice(text) {
  const notice = $('port-moved-notice')
  notice.replaceChildren(document.createTextNode(text), bannerButton(t('main.close'), () => { notice.hidden = true }))
  notice.hidden = false
}

function setStatus(state, detail = {}) {
  // つながらない間は、保存側の「未保存」「保存中」などでつながらない表示を消さない。
  const watched = connectionWatch?.state()
  if (watched && watched !== 'online' && ['saved', 'updated', 'dirty', 'saving', 'offline'].includes(state)) state = watched
  // 文字と状態が前と同じなら書き換えない（打つたびに同じ表示を書き直さない）。
  const box = $('status')
  const text = Object.hasOwn(STATUS_TEXT, state) ? t(STATUS_TEXT[state]) : ''
  if (box.textContent !== text) box.textContent = text
  if (box.dataset.state !== state) box.dataset.state = state
  scheduleState()
  const banner = $('banner')
  if (state === 'conflict') {
    banner.hidden = false
    banner.replaceChildren(
      document.createTextNode(t('main.banner.conflict')),
      bannerButton(t('main.banner.compare'), () => compare(detail.theirs)),
      bannerButton(t('main.banner.useTheirs'), () => saver.resolve('theirs')),
      bannerButton(t('main.banner.useMine'), () => saver.resolve('mine')),
    )
  } else if (state === 'removed') {
    banner.hidden = false
    banner.textContent = t('main.banner.removed')
  } else if (state === 'blocked') {
    banner.hidden = false
    banner.textContent = t('main.banner.blocked')
  } else if (state === 'elsewhere') {
    banner.hidden = false
    banner.replaceChildren(
      document.createTextNode(tokenRefused
        ? t('main.banner.tokenRefused')
        : t('main.banner.otherFolder')),
      bannerButton(t('main.banner.reopen'), () => location.reload()),
    )
  } else if (state === 'save-failed') {
    banner.hidden = false
    banner.textContent = t('main.banner.saveFailed')
  } else if (state === 'offline') {
    banner.hidden = false
    banner.textContent = t('main.banner.offline')
  } else if (state === 'gone') {
    banner.hidden = false
    banner.textContent = t('main.banner.gone')
  } else if (state !== 'readonly') {
    banner.hidden = true
  }
}

function bannerButton(label, run) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  button.addEventListener('click', run)
  return button
}

function compare(theirs) {
  $('compare-mine').textContent = view.state.doc.toString()
  $('compare-theirs').textContent = theirs ?? ''
  $('compare').showModal()
}

function softBreak(target) {
  const { state } = target
  const line = state.doc.lineAt(state.selection.main.head)
  const match = line.text.match(/^(\s*)(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/)
  if (!match) return insertNewline(target)
  const indent = ' '.repeat(match[0].length)
  target.dispatch(state.replaceSelection(`\n${indent}`), { scrollIntoView: true })
  return true
}

function runSpec(make) {
  return (target) => {
    if (target.state.readOnly) return false
    const spec = make(target.state)
    // 何もしないとき（コードの中の Cmd+/）は、次の割り当てにキーを渡す。
    if (!spec) return false
    // ボタン1回を、Cmd+Zの1回にする。
    target.dispatch(spec, { annotations: isolateHistory.of('full') })
    target.focus()
    return true
  }
}

function insertTable(target) {
  if (target.state.readOnly) return false
  const { from, spec } = tableSpec(target.state)
  target.dispatch(spec, { annotations: isolateHistory.of('full') })
  target.focus()
  beginTableCell(target, from, 0, 0)
  return true
}

async function insertLink(target) {
  if (target.state.readOnly) return false
  const { from, to } = target.state.selection.main
  const label = from === to ? await askText(t('main.askLinkText')) : target.state.sliceDoc(from, to)
  if (!label?.trim()) {
    target.focus()
    return true
  }
  target.dispatch(linkSpec(target.state, label.trim()))
  target.focus()
  startCompletion(target)
  return true
}

// 名前は押したときに表から引く（t() はモジュールの一番上で呼ばない）。
const HEADING_MENU = [['main.heading.body', 0], ['main.heading.h1', 1], ['main.heading.h2', 2], ['main.heading.h3', 3]]
const CALLOUT_MENU = [
  ['main.callout.note', 'NOTE'],
  ['main.callout.tip', 'TIP'],
  ['main.callout.important', 'IMPORTANT'],
  ['main.callout.warning', 'WARNING'],
  ['main.callout.caution', 'CAUTION'],
]

function menuBelow(button, items) {
  const rect = button.getBoundingClientRect()
  showMenu({ clientX: rect.left, clientY: rect.bottom + 2 }, items)
}

const TOOLBAR_ACTIONS = {
  heading: (button) => menuBelow(button, HEADING_MENU.map(([key, level]) => ({ label: t(key), run: () => runSpec((state) => headingSpec(state, level))(view) }))),
  bold: () => runSpec((state) => inlineSpec(state, 'bold'))(view),
  italic: () => runSpec((state) => inlineSpec(state, 'italic'))(view),
  strike: () => runSpec((state) => inlineSpec(state, 'strike'))(view),
  code: () => runSpec((state) => inlineSpec(state, 'code'))(view),
  bullet: () => runSpec((state) => lineKindSpec(state, 'bullet'))(view),
  number: () => runSpec((state) => lineKindSpec(state, 'number'))(view),
  task: () => toggleChecklist(view),
  quote: () => runSpec((state) => lineKindSpec(state, 'quote'))(view),
  link: () => insertLink(view),
  image: () => $('toolbar-image').click(),
  table: () => insertTable(view),
  rule: () => runSpec(horizontalRuleSpec)(view),
  codeblock: () => runSpec(codeBlockSpec)(view),
  callout: (button) => menuBelow(button, CALLOUT_MENU.map(([key, kind]) => ({ label: t(key), run: () => runSpec((state) => calloutSpec(state, kind))(view) }))),
  maketask: () => makeTaskAtCursor(),
}

// 変換中と、表のマスやノートの情報の欄を編集している間は、押しても何もしない。
function toolbarBusy() {
  return Boolean(view?.composing || view?.compositionStarted || document.activeElement?.closest?.('.cm-cell-editing, .cm-props'))
}

function syncToolbar() {
  const bar = $('toolbar')
  bar.hidden = !currentPath || !editable
  if (bar.hidden || !view) return
  const busy = toolbarBusy()
  const format = currentFormat(view.state)
  const pressed = {
    heading: format.heading > 0,
    bold: format.inline.has('bold'),
    italic: format.inline.has('italic'),
    strike: format.inline.has('strike'),
    code: format.inline.has('code'),
    bullet: format.line === 'bullet',
    number: format.line === 'number',
    task: format.line === 'task',
    quote: format.quote,
  }
  for (const button of bar.querySelectorAll('button')) {
    button.setAttribute('aria-disabled', String(busy))
    if (button.dataset.action in pressed) button.setAttribute('aria-pressed', String(pressed[button.dataset.action]))
  }
  // 見出しのボタンは、カーソルの行の見出しの大きさを、絵（H1〜H6）と名前で見せる。
  showHeadingButton(bar.querySelector('[data-action="heading"]'), format.heading)
}

function bindToolbar() {
  const bar = $('toolbar')
  // 押してもエディターのカーソルと選択を保つ。
  bar.addEventListener('mousedown', (event) => event.preventDefault())
  bar.addEventListener('click', (event) => {
    const button = event.target.closest('button')
    if (!button || !view || toolbarBusy()) return
    TOOLBAR_ACTIONS[button.dataset.action]?.(button)
  })
  $('toolbar-image').addEventListener('change', (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (file && view && !view.state.readOnly) uploadImage(file, view)
  })
  $('editor').addEventListener('focusin', syncToolbar)
  $('editor').addEventListener('focusout', () => setTimeout(syncToolbar, 0))
}

function addProperty(target) {
  askText(t('main.askPropertyName')).then((name) => applyNewProperty(target, name))
  return true
}

function applyNewProperty(target, name) {
  if (!name?.trim()) return
  // 欄の見分け方は、欄を守る決まりと同じ（modes.mjs の frontmatterEnd。--- の行の後ろの空白も許す）。
  const end = frontmatterEnd(target.state.doc)
  if (end !== null) {
    target.dispatch({ changes: { from: 0, to: end, insert: setProperty(target.state.sliceDoc(0, end), name.trim(), '') } })
  } else {
    target.dispatch({ changes: { from: 0, insert: `---\n${name.trim()}:\n---\n` } })
  }
  target.dispatch({ effects: togglePropsPanel.of(true) })
}

// Cmd+L と書式の段のチェックのボタン（0.1.7、本人の決定 A-004 log-020）。Obsidian の Cmd+L と同じく、押すたびに空の箱と [x] を入れ替える（toolbar.mjs の checklistSpec）。
// 「タスクにする」で作った行は書き換えない（タスクの完了は行の頭の箱を押して変える）。変えなかったときは、知らせで理由を出す。
// ソースの表示では行の頭の箱が出ないので、編集の表示で押すように書く。
function toggleChecklist(target) {
  if (target.state.readOnly) return false
  const { spec, skipped } = checklistSpec(target.state, (line) => madeTaskLine(target.state, line))
  // ボタン1回を、Cmd+Zの1回にする（runSpec と同じ）。
  if (spec) target.dispatch(spec, { annotations: isolateHistory.of('full') })
  if (skipped > 0) hint(t(mode === 'source' ? 'main.taskLine.hintSource' : 'main.taskLine.hint'))
  target.focus()
  return true
}

// Option+Enter（WindowsはAlt+Enter）。カーソルのあるリンクを、押したときと同じ開き方で開く。リンクがなければ何もしない（改行も入れない）。
function followLinkAtCursor(target) {
  const href = hrefAt(target.state, target.state.selection.main.head)
  if (href) openHref(href, false)
  return true
}

function saveNow() {
  saver?.save()
  return true
}

// 変えられるコマンド（hotkeys.mjs の HOTKEY_COMMANDS）が押されたときの動き。キーは settings.json の hotkeys で変えられる（0.1.8 BL-044）。
// 既定のキーは hotkeys.mjs にある。Obsidian と同じキー（0.1.7）の Mod-d・Mod-/ は、CodeMirror の最初からの Mod-d（次の同じ語も選ぶ）と
// Mod-/（HTML のコメント）より先に置くので、下の editorKeysFor で CodeMirror のキーの表より前に入れる。
// 使えなくなった CodeMirror の2つは、別のキーに移した（0.1.7、本人の決定 A-004 log-020）。
// Mod-/ のほうは、コードのかたまりの中身の行でだけ、今も Mod-/ で届く（toolbar.mjs の commentSpec が null を返し、下の defaultKeymap に渡る）。
// 次の同じ語も選ぶ：Cmd+Option+D は macOS の Dock を出す・隠すキーでページまで届かないので、Cmd+Option+X にした
// （O は「ノートを探す」の見張りが Windows の Ctrl+Alt+O でも動き、E は Mac の Option+E がアクセントの入力に使われるので避けた）。
const HOTKEY_RUNS = {
  bold: runSpec((state) => inlineSpec(state, 'bold')),
  italic: runSpec((state) => inlineSpec(state, 'italic')),
  link: (target) => { insertLink(target); return true },
  checklist: toggleChecklist,
  comment: runSpec(commentSpec),
  deleteLine,
  followLink: followLinkAtCursor,
  selectNext: selectNextOccurrence,
  htmlComment: toggleComment,
  table: insertTable,
  makeTask: () => makeTaskAtCursor(),
  addProperty,
  foldAll: (target) => foldAll(target),
  unfoldAll: (target) => unfoldAll(target),
}

// keys はコマンド → キーの Map（hotkeys.mjs の resolveHotkeys の keys）。
function editorKeysFor(keys) {
  return keymap.of([
    // # の候補だけ、最初は何も選ばない（M2）。印がないときは何もせず、次の completionKeymap に渡す。
    ...hashKeys(),
    ...completionKeymap,
    // 「a. 」「b. 」の英字の項目は先に見る（alpha-list.mjs）。次に英字の項目の下の子。そうでなければ Markdown の標準の続け方
    // （list-enter.mjs。空の項目では空行を入れずに1段戻り、スペースで字下げしたリストでも行を壊さない）。
    { key: 'Enter', run: alphaListEnter },
    { key: 'Enter', run: alphaChildEnter },
    { key: 'Enter', run: continueListMarkup },
    { key: 'Backspace', run: deleteMarkupBackward },
    { key: 'Shift-Enter', run: softBreak },
    { key: 'Mod-s', run: saveNow, preventDefault: true },
    { key: 'Mod-Alt-f', run: openSearchPanel, preventDefault: true },
    ...HOTKEY_COMMANDS.map(({ id }) => ({ key: keys.get(id), run: HOTKEY_RUNS[id], preventDefault: true })),
    ...closeBracketsKeymap,
    ...searchKeymap,
    ...foldKeymap,
    ...historyKeymap,
    ...defaultKeymap,
    indentWithTab,
  ])
}

// 変えたキーが、CodeMirror の最初からのキーとぶつかるかを見るための一覧（この OS で働くもの）。
const BUILTIN_KEYS = builtinKeys([completionKeymap, closeBracketsKeymap, searchKeymap, foldKeymap, historyKeymap, defaultKeymap, [indentWithTab]], IS_MAC)

// 今のキーの割り当て（resolveHotkeys の返り値。errors は settings.json の hotkeys で使えなかった項目の理由）。読むまでは既定。
let hotkeys = { ...resolveHotkeys(undefined), written: writtenHotkeys(undefined) }

// CodeMirror の検索・折りたたみの言葉 → 文字の表のキー（en の表は CodeMirror の元の言葉）。
const CM_PHRASES = {
  Find: 'main.cm.find',
  Replace: 'main.cm.replaceField',
  next: 'main.cm.next',
  previous: 'main.cm.previous',
  all: 'main.cm.all',
  'match case': 'main.cm.matchCase',
  'by word': 'main.cm.byWord',
  regexp: 'main.cm.regexp',
  replace: 'main.cm.replace',
  'replace all': 'main.cm.replaceAll',
  close: 'main.cm.close',
  'current match': 'main.cm.currentMatch',
  'on line': 'main.cm.onLine',
  'Folded lines': 'main.cm.foldedLines',
  'Unfolded lines': 'main.cm.unfoldedLines',
  'Fold line': 'main.cm.foldLine',
  'Unfold line': 'main.cm.unfoldLine',
  'folded code': 'main.cm.foldedCode',
  unfold: 'main.cm.unfold',
}
const cmPhrases = () => Object.fromEntries(Object.entries(CM_PHRASES).map(([phrase, key]) => [phrase, t(key)]))

// 「**」と打つと閉じる側も入れる。閉じる側を自分で打ったときは重ねずに先へ進む。
const boldAutoPair = EditorView.inputHandler.of((target, from, to, text) => {
  if (text !== '*' || from !== to) return false
  const doc = target.state.doc
  const after = doc.sliceString(to, to + 1)
  if (after === '*') {
    target.dispatch({ selection: { anchor: from + 1 } })
    return true
  }
  const before = doc.sliceString(Math.max(0, from - 2), from)
  if (!before.endsWith('*') || before === '**') return false
  target.dispatch({ changes: { from, insert: '***' }, selection: { anchor: from + 1 } })
  return true
})

const editorEvents = EditorView.domEventHandlers({
  compositionstart(_, target) {
    target.dispatch({ effects: setComposing.of(true) })
    syncToolbar()
    return false
  },
  compositionend(_, target) {
    setTimeout(() => {
      // 確定と同時に次の変換が始まっていたら、その変換が終わるまで待つ。
      if (target.compositionStarted) return
      // 変換で入った文字がノートの情報の欄を壊していたら、同じ変更で取り消す（modes.mjs の frontmatterRepair）。
      target.dispatch({ ...(frontmatterRepair(target.state) ?? {}), effects: setComposing.of(false) })
      saver?.compositionEnded()
      syncToolbar()
    }, 0)
    return false
  },
  blur(_, target) {
    if (target.state.field(previewField).composing) target.dispatch({ ...(frontmatterRepair(target.state) ?? {}), effects: setComposing.of(false) })
    return false
  },
  // 箇条書きの記号（•）や番号を押すと、その項目の子を開閉する。たためない項目では何もせず、今までどおりカーソルを置く。
  mousedown(event, target) {
    if (event.button !== 0 || event.altKey || event.shiftKey || event.metaKey || event.ctrlKey) return false
    const marker = event.target.closest?.('.cm-bullet, .cm-list-number')
    if (!marker || !target.contentDOM.contains(marker)) return false
    const effect = listMarkerFold(target.state, target.posAtDOM(marker))
    if (!effect) return false
    event.preventDefault()
    target.dispatch({ effects: effect })
    return true
  },
  paste(event, target) {
    const file = [...(event.clipboardData?.files ?? [])].find((item) => item.type.startsWith('image/'))
    if (!file || target.state.readOnly) return false
    event.preventDefault()
    uploadImage(file, target)
    return true
  },
})

// 開いた直後の印（記号を出さない）を、本人がエディターをクリックするかキーを押したら外す。
// 選択が変わる操作では、その変更で印が外れる（preview.mjs の quietAfter）。ここで外すのは、選択が変わらない場合の分。
// フォーカスがあるときに、今のカーソルと同じ位置（開いた直後の本文の先頭）をクリックしても選択は変わらない。
const quietEnders = EditorView.domEventObservers({
  keydown(event, target) {
    if (cursorQuiet(target.state) && keyEndsQuiet(event)) target.dispatch({ effects: setCursorQuiet.of(false) })
  },
  // 本文にフォーカスが入ったら、必ず印を外す（Tab、Cmd+E、新しく作ったノート、「編集」「ソース」のボタンのあと、表のマスなど）。
  // 印があるとカーソルの行の記号が隠れたままなので、打った文字やEnter・Backspaceが、見た目と違う所に効く（見出しの # が消えるなど）。
  // マウスで押したときは、押した位置にカーソルが動いてから外す。先に外すと、押した位置がずれる。上の mousedown が先に予約した処理
  // （部品を押したときのカーソルの移動）のあとに動くよう、同じ待ち方で予約する。mousedown が届かない押し方でも、これで外れる。
  // focusin は、表のマスなど本文の中の場所にフォーカスが入ったときにも届く（focus は本文そのものだけ）。
  focusin(event, target) {
    if (!cursorQuiet(target.state)) return
    if (focusEndsQuiet({ quiet: true, pressing: pressingEditor })) target.dispatch({ effects: setCursorQuiet.of(false) })
    else endQuietAfterClick(target, () => openRound)
  },
})

// 本文を押したときに、開いた直後の印を外す。エディターがクリックの位置を決めてから外す。その間に別のノートを開いていたら外さない（modes.mjs）。
// 本文の中の部品（コールアウトの題名、表、チェックボックス、箇条書きの記号など）を押したときは、本文にフォーカスが入ったときだけ外す。
// そのときカーソルが開いたときの1行目のままなら、押した部品の所へ動かす（modes.mjs の endQuietAfterClick と partCursor）。
// エディターは、押した操作を受け取らない部品（コールアウトの題名、表）では mousedown をこちらに回さないので、エディターの外（document）で受ける。
// リンクは押した時点で開くので（bindChrome）、ここでは何もしない。
document.addEventListener(
  'mousedown',
  (event) => {
    if (event.button !== 0 || !view || !view.contentDOM.contains(event.target)) return
    if (event.target.closest?.('[data-href]')) return
    // 「今日」のブロックの部品のボタンやチェックを押したときは、本文にカーソルを入れない（入れると、部品が元の文字に戻る）。
    if (onPolarisPart(event.target)) return
    // プロパティ欄の goal・parent のリンクの箱で、リンクと「直す」の外（ないノートの押せない文字など）を押したときは、何もしない（N1）。
    // ブラウザーに任せると本文にフォーカスが入り、カーソルが本文の1行目へ動いて、そのまま打つと本文に文字が入るため。
    if (event.target.closest?.('.cm-props-linkbox') && !event.target.closest('button')) {
      event.preventDefault()
      return
    }
    const target = view
    const part = pressedPart(event.target, target.contentDOM)
    // ノートの情報の欄の何もない所を押したときは、印があってもなくても、本文の最初の行（閉じの --- の次の行）の typingStart へカーソルを置く。
    // エディターに任せると、閉じの --- の行やその前に置かれることがあり、そこで Backspace などを押すと欄が壊れる（modes.mjs の partCursor）。
    if (part && partKind(part) === 'props' && propsBlankAt(event.target) && target.state.facet(EditorView.editable)) {
      const anchor = partCursor(target.state, { pos: target.posAtDOM(part), kind: 'props' })
      if (anchor !== null) {
        event.preventDefault()
        target.dispatch({ selection: { anchor }, effects: setCursorQuiet.of(false) })
        target.focus()
        return
      }
    }
    if (!cursorQuiet(target.state)) return
    if (!part) {
      endQuietAfterClick(target, () => openRound)
      return
    }
    const kind = partKind(part)
    endQuietAfterClick(target, () => openRound, setTimeout, {
      focus: () => {
        const active = document.activeElement
        if (active === target.contentDOM) return 'body'
        return target.contentDOM.contains(active) ? 'inside' : null
      },
      cursor: (state, focus) => {
        if (!target.contentDOM.contains(part)) return null
        // 本文の中の入力の場所（表のマス、ノートの情報の欄の入力など）に入ったときは、表のときだけ表のすぐ後ろへ動かす（表には触れないので、マスの編集は続く）。
        if (focus !== 'body' && kind !== 'table') return null
        const box = kind === 'table' ? part.closest('.cm-table-wrap') : part
        const pos = target.posAtDOM(box)
        const length = box.noteSource?.length ?? 0
        const at = partCursor(state, { pos, kind, length })
        // 表の外にカーソルを置ける所がなく、今のカーソルが表に触れているときは、印を残す（外すと表が文字に戻って、マスの編集が終わる）。
        // カーソルは表の終わり（最後の行の後ろ）へ動かす。表の頭のままだと、マスを出たあとに打った文字で見出しの行が壊れるため。
        const head = state.selection.main.head
        if (at === null && kind === 'table' && head >= pos && head <= pos + length) return { anchor: pos + length, quiet: true }
        return at
      },
    })
  },
  true,
)

// エディターの中をマウスや指で押している最中か。押したときのフォーカスは、押した位置が決まる前に入るので、上の focus で印を外さない。
// フォーカスは押したのと同じ流れの中で入るので、次の処理の順番が来たら戻す。
let pressingEditor = false
document.addEventListener(
  'pointerdown',
  (event) => {
    if (!$('editor')?.contains(event.target)) return
    pressingEditor = true
    setTimeout(() => {
      pressingEditor = false
    }, 0)
  },
  true,
)

async function uploadImage(file, target) {
  const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg').replace('svg+xml', 'svg') ?? 'png'
  const name = file.name && file.name.includes('.') ? file.name : `image.${ext}`
  const response = await fetch(`/api/attachment?name=${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'x-note-editor': '1', 'x-note-root': rootId, ...tokenHeader() },
    body: file,
  })
  if (response.status === 412) otherVault()
  if (response.status === 401) refuseToken()
  if (!response.ok) {
    showMessage(t('main.imageSaveFailed'))
    return
  }
  const { path } = await response.json()
  target.dispatch(target.state.replaceSelection(`![](${relativeHref(currentPath, path)})`))
}

function linkAt(state, pos, side) {
  // [[ ]]は1つの部品として表示するので、位置は端に来る。マウスのある側を見る。
  let node = syntaxTree(state).resolveInner(pos, side)
  while (node && node.name !== 'Link' && node.name !== 'WikiLink' && node.name !== 'NoteEmbed' && node.name !== 'Document') node = node.parent
  if (node?.name === 'WikiLink' || node?.name === 'NoteEmbed') {
    // ![[ノート]]（NoteEmbed）は頭の「!」の分だけ中身がずれる。
    const inner = node.name === 'NoteEmbed' ? 3 : 2
    const link = wikiLinkOf(state.doc.sliceString(node.from + inner, node.to - 2), state.facet(noteContext))
    return link?.href ? { href: link.href, from: node.from, to: node.to } : null
  }
  if (!node || node.name !== 'Link') return null
  const url = node.getChild('URL')
  return url ? { href: state.doc.sliceString(url.from, url.to), from: node.from, to: node.to } : null
}

const hoverPreview = hoverTooltip(
  async (target, pos, side) => {
    if (!hoverWithMeta) return null
    const link = linkAt(target.state, pos, side)
    if (!link || isExternal(link.href)) return null
    const resolved = resolveHref(currentPath, link.href)
    if (!resolved?.path.endsWith('.md')) return null
    let note
    try {
      note = await api.read(resolved.path)
    } catch {
      return null
    }
    return {
      pos: link.from,
      end: link.to,
      above: true,
      create() {
        const dom = document.createElement('div')
        dom.className = 'note-hover'
        const inner = new EditorView({
          parent: dom,
          state: EditorState.create({
            doc: note.text.slice(0, 20000),
            extensions: [
              noteMarkdown(languages),
              noteContext.of({ path: resolved.path, known, assets, isTooltip: true }),
              // 小窓でも、タスクへのリンクは押せないチェックボックスで出す（K2）。
              taskTableField.init(() => taskTable),
              tagColorsField.init(() => tagColors),
              previewField,
              EditorView.editable.of(false),
              EditorState.readOnly.of(true),
              EditorView.lineWrapping,
              syntaxHighlighting(highlight),
            ],
          }),
        })
        inner.dispatch({ effects: setMode.of('reading') })
        return { dom, destroy: () => inner.destroy() }
      },
    }
  },
  { hoverTime: 250 },
)

function extensionsFor(path, canEdit) {
  return [
    history(),
    drawSelection(),
    dropCursor(),
    rectangularSelection(),
    crosshairCursor({ key: 'Alt' }),
    EditorState.allowMultipleSelections.of(true),
    EditorView.clickAddsSelectionRange.of((event) => event.altKey),
    EditorState.tabSize.of(4),
    indentUnit.of('\t'),
    EditorView.lineWrapping,
    EditorState.phrases.of(cmPhrases()),
    closeBrackets(),
    boldAutoPair,
    search({ top: true }),
    foldGutter({ openText: '▾', closedText: '▸' }),
    autocompletion({
      override: [
        linkCompletion({ notes: () => notes, currentPath: () => currentPath }),
        wikiLinkCompletion({ notes: () => notes, known: () => known, currentPath: () => currentPath, aliases: () => aliasList, noteHeadings }),
        tagCompletion({ tags: () => tagList }),
      ],
      icons: false,
      defaultKeymap: false,
      tooltipClass: hashTooltipClass,
    }),
    hashMarkField,
    syntaxHighlighting(highlight),
    noteMarkdown(languages),
    contextSlot.of(noteContextFor(path, canEdit)),
    // タスクの照合の表（K2）。ノートを開くたびに状態を作り直すので、今の表を最初から入れる。
    taskTableField.init(() => taskTable),
    // タグの色の表（M4）。同じく、今の表を最初から入れる。
    tagColorsField.init(() => tagColors),
    // タスクのノートの「関連」の欄（N2b）。開いた直後は空で、openNoteNow の refreshRelated がすぐ中身を入れる。
    taskRelatedField,
    // Polaris Planner と連動しているときの答え。届いているものを最初から入れる（ノートを開くたびに、一瞬コードで見えないように）。
    polarisField.init(() => polarisFor(path)),
    previewField,
    frontmatterGuard,
    hangingIndent,
    editableSlot.of(editableExtensions(canEdit)),
    keysSlot.of(editorKeysFor(hotkeys.keys)),
    editorEvents,
    quietEnders,
    hoverPreview,
    EditorView.updateListener.of(onUpdate),
    EditorView.contentAttributes.of({ spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
  ]
}

// リンクの解決などに使う、開いているノートの情報。作り直すとき（タスクを作ったあと）も同じ中身にする。
// onTaskCheck：タスクへのリンクのチェックボックスを押したとき（K3）。小窓の noteContext には入れない（押せないまま）。
// onCodeCopy：コードのかたまりのコピーのボタンを押したとき（0.1.7）。小窓には入れない（ボタンを出さない）。
// polaris：「今日」のブロックの部品を押したときの操作（polarisActions）。小窓には入れない（部品にしない）。
// tableWidths：表の列の幅（0.1.18）。get は覚えた幅、save は1つの表の幅を覚える（null なら元に戻す）。小窓とチャットの吹き出しには入れない（つまみを出さない）。
function noteContextFor(path, canEdit) {
  return noteContext.of({ path, known, assets, newNoteDir: defaultNoteDir(path, noteFolders(notes)), api, editable: canEdit, onTaskCheck: checkTask, onCodeCopy: copyCode, tableWidths: tableWidthsOf(path), polaris: polarisActions })
}

// ---- 表の列の幅（0.1.18。A-004 log-071 の 1A・2A） ----
// ノートを開いたときにサーバーから一緒に届いた幅（GET /api/note の tableWidths）を、ノートのパスごとに持つ。
// 変えたら、ここをすぐ直してから（書き直した表もすぐ同じ幅で描くため）、サーバーに1つの表の分だけ送る。
const tableWidthCache = new Map()
const tableWidthKey = (path) => path.normalize('NFC')

// key は表の見分け { index, nth, head, present }（preview.mjs が数える。table-widths.mjs）。
function tableWidthsOf(path) {
  return {
    get: (key) => tableWidthsFor(tableWidthCache.get(tableWidthKey(path)), key, key.present),
    total: (key) => tableTotalFor(tableWidthCache.get(tableWidthKey(path)), key, key.present),
    save: (key, widths, total) => saveTableWidths(path, key, widths, total),
  }
}

async function saveTableWidths(path, key, widths, total = null) {
  const cacheKey = tableWidthKey(path)
  const entries = tableWidthCache.get(cacheKey)
  // 見出しを直した・列を足した前の覚えが当たっていたら、それも差し替える（同じ表の覚えを2つ残さない）。
  const picked = pickTableEntry(entries, key, key.present)
  const from = picked ? { head: picked.head, nth: picked.nth ?? 0 } : null
  const { index, nth, head } = key
  tableWidthCache.set(cacheKey, rememberTableWidths(entries, key, widths, from, total))
  let result = null
  try {
    result = await request('/api/table-widths', { method: 'PUT', body: JSON.stringify({ path, index, nth, head, widths, from, total }) })
  } catch {
    // 下で知らせる。
  }
  if (result?.ok && Array.isArray(result.data?.tableWidths)) tableWidthCache.set(cacheKey, result.data.tableWidths)
  else showMessage(result?.data?.errors?.[0] ?? t('main.tableWidthsFailed'))
}

function onUpdate(update) {
  if (update.docChanged) {
    const fromOutside = update.transactions.some((tr) => tr.annotation(external))
    if (!fromOutside) saver?.changed()
    scheduleOutline()
    if (PANE === 'right' && paneActive) schedulePaneOutline()
    scheduleTimelineText()
  }
  if (pickedLines(update)) pickCount += 1
  if (update.docChanged || update.selectionSet) {
    scheduleState()
    syncToolbar()
  }
  if (foldsChanged(update)) rememberFolds()
  if (update.docChanged) taskNoticeAfterHistory(update)
}

// 履歴の undo・redo（Cmd+Z・Cmd+Shift+Z）のあとに、タスクの知らせを文書に合わせる。履歴の深さではなく、足したリンクがあるかで決める。
// 見るのは、このノートで作ったタスク全部（madeTasks）。最後に作ったタスク（lastTask）だけを見ると、2つ作ったあとに Cmd+Z を重ねたとき、
// 1つ目のタスクを作る前まで戻っても知らせが出ないため（0.1.5）。
// - undo で「タスクにする」の変更まで戻った（リンクが消えた）：そのタスクが「取り消す」の相手なら忘れて、取り消したあとの知らせ
//   （「取り消す」のボタンと同じ中身。タスクのノートが Tasks に残ること）を出す。作ったときの知らせが出ていなくても（「閉じる」で閉じた、
//   ほかのタスクを作った・削除したなどでほかの知らせに変わった、やり直したあとにもう一度戻した）出す。黙っていると、タスクのノートが
//   残ったことが分からないため（0.1.5）。
// - 取り消したあとの知らせが出ている間に、undo か redo でそのタスクのリンクが戻った（行が移った状態に戻った）：その知らせを閉じる。
// どちらも、作ったノートを開いているときだけ（エディターはノートを切り替えても同じ画面を使い回すため）。
function taskNoticeAfterHistory(update) {
  const undo = update.transactions.some((tr) => tr.isUserEvent('undo'))
  const redo = update.transactions.some((tr) => tr.isUserEvent('redo'))
  if (!undo && !redo) return
  const sameNote = (task) => Boolean(task) && update.view === task.view && task.path === currentPath
  const tasks = madeTasks.filter(sameNote)
  if (!tasks.length) return
  const step = { undo, redo, before: update.startState.doc.toString(), after: update.state.doc.toString() }
  const undone = taskNotice?.kind === 'undone' ? taskNotice.task : null
  for (const task of tasks) {
    const change = historyLinkChange(task.taskPath, task.path, { ...step, link: task.made?.link })
    // ほかの所（右の枠、ほかのアプリなど）でゴミ箱へ移したタスクのノートは、一覧にないので「Tasks に残っています」とは言わない。
    // 「作りました」の知らせが出ていれば、その「取り消す」はもう使えないので閉じる。一覧が途中までのときは、ないのが上限で切れたためかも
    // しれないので、ゴミ箱へ移したとは見なさず、ふつうの取り消しの知らせを出す。
    if (change === 'removed' && goneFromList(normalizeKey(task.taskPath), known, { truncated: notesTruncated })) {
      if (lastTask === task) {
        lastTask = null
        if (taskNotice?.kind === 'created') hideTaskNotice()
      }
      continue
    }
    if (change === 'removed') {
      if (lastTask === task) lastTask = null
      showTaskNotice(undoneNotice(task), { undo: false, task })
      return
    }
    if (change === 'restored' && undone && undone.taskPath === task.taskPath && undone.path === task.path) {
      hideTaskNotice()
      return
    }
  }
}

function rememberFolds() {
  if (!view || !currentPath) return
  storage.set(`folds:${vaultName}:${currentPath}`, foldedLines(view.state))
}

function restoreFolds(path) {
  const effects = []
  for (const number of storage.get(`folds:${vaultName}:${path}`, [])) {
    if (number > view.state.doc.lines) continue
    const line = view.state.doc.line(number)
    const range = foldable(view.state, line.from, line.to)
    if (range) effects.push(foldEffect.of(range))
  }
  if (effects.length) view.dispatch({ effects })
}

function applyMode(requested) {
  // 古い呼び出しや右の枠への連絡で 'reading' などが来ても、編集の表示として扱う。
  const next = noteMode(requested)
  if (sourceOnly && next !== 'source') return
  mode = next
  showPasteHint(false)
  for (const button of $('modes').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode))
  }
  document.body.dataset.mode = mode
  if (view) {
    view.dispatch({ effects: [setMode.of(mode), editableSlot.reconfigure(editableExtensions(editable))] })
  }
  syncToolbar()
  // ソースの表示では「関連」の欄が本文に出ないので、目次の下のバックリンクの欄を出し直す（右の枠は左へ知らせる）。
  // 右の枠は、ノートを開いているときだけ知らせる（起動したときの呼び出しで、開いていないことを左へ伝えて、開き直すノートを消さないため）。
  if (PANE === 'right') {
    if (view && currentPath) postOpened()
  } else {
    drawOutlineLinks()
  }
}

const CLEAN_STATES = new Set(['saved', 'updated', 'readonly'])
// 開いているノートを、このまま保存できるか（書いている途中でも、止まっていなければ保存できる）。
const canSave = () => Boolean(saver) && ['saved', 'updated', 'dirty', 'saving'].includes($('status').dataset.state)

const CHAT_POLL_MS = 1500
// つなぎ直したときの「〇〇につなぎました」をチャット欄に出しておく長さ（0.1.18。AI の判断。読み終えられる長さ）。
const CHAT_CONNECTED_NOTE_MS = 15_000
const CHAT_WAIT_MS = 30 * 60 * 1000
// 見出しをつかんでから、これだけ動かしたら移動を始める（px）。
const CHAT_DRAG_START = 5
const CHAT_DOCKS = ['top-left', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']
const CHAT_MAX_IMAGES = 5
const CHAT_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const CHAT_IMAGE_MAX = 10 * 1024 * 1024
// 作業中の印がこれより長く書き直されていなければ、Claudeが止まったとみなして出さない。
const CHAT_STALE_MS = 20 * 1000

// ドロップした場所に近い置き場所を選ぶ。上は左右の2か所、下は左・中央・右の3か所。
function chatDockAt(x, y, width, height) {
  if (y < height / 2) return x < width / 2 ? 'top-left' : 'top-right'
  if (x < width / 3) return 'bottom-left'
  return x < (width * 2) / 3 ? 'bottom-center' : 'bottom-right'
}

// Claude に送る画像の案内（0.1.8 から英語。本人「本人が読まないのであれば英語でいいよ。」A-004 log-024）。表示の言語では変えない。
const CHAT_IMAGE_NOTE = 'Attached images (open them with Read):'
// 文を書かずに画像だけ送ったときの本文。
const CHAT_IMAGE_ONLY = 'Please look at the attached images.'
// 0.1.7 までに送った文も会話の記録に残っているので、古い日本語の案内も同じに読む。
const CHAT_IMAGE_NOTES = [CHAT_IMAGE_NOTE, '添付した画像（Readで開いて見てください）:']
const CHAT_IMAGE_ONLY_BODIES = [CHAT_IMAGE_ONLY, '添付した画像を見てください。']

// 送った文の最後に付けた画像の場所を外し、本文と画像のファイル名に分ける。
export function splitChatImages(text) {
  const found = CHAT_IMAGE_NOTES.map((note) => ({ note, at: text.indexOf(note) })).filter(({ at }) => at >= 0).sort((a, b) => a.at - b.at)[0]
  if (!found) return { body: text, images: [] }
  const { note, at } = found
  const images = text
    .slice(at + note.length)
    .split('\n')
    .map((line) => line.replace(/^- /, '').trim())
    .filter(Boolean)
    .map((path) => path.split('/').pop())
  return { body: text.slice(0, at).trim(), images }
}

function elapsedText(since) {
  const seconds = Math.max(0, Math.floor((Date.now() - since) / 1000))
  const minutes = Math.floor(seconds / 60)
  return minutes ? t('main.chat.elapsedMinutes', { minutes, seconds: seconds % 60 }) : t('main.chat.elapsedSeconds', { seconds })
}

function readerView(parent, text) {
  const reader = new EditorView({
    parent,
    state: EditorState.create({
      doc: text,
      extensions: [
        noteMarkdown(languages),
        noteContext.of({ path: currentPath ?? '', known, assets, isTooltip: true, localImagesOnly: true }),
        tagColorsField.init(() => tagColors),
        previewField,
        EditorView.editable.of(false),
        EditorState.readOnly.of(true),
        EditorView.lineWrapping,
        syntaxHighlighting(highlight),
      ],
    }),
  })
  reader.dispatch({ effects: setMode.of('reading') })
  return reader
}

// 窓のチャット欄の @ の候補。打っている語に合わせて一覧を出し、選んだら @場所#L12-18 か @場所 を入れる。
// 選んでいる行と見出しの節の行は、Mod が送るときに保存したファイルから読んで文に添える。
const MENTION_FRESH_MS = 5000
function editorForMention() {
  // 右の枠で、左とは別のノートの行を選んでいるときだけ、候補にノートの名前を添える（other）。
  if (rightActive()) return { path: rightState.path, lines: rightState.lines, pane: 'right', pick: rightState.pick, dirty: rightState.dirty, excerpt: rightState.excerpt, other: rightState.path !== currentPath }
  if (!currentPath || !view) return { path: null, lines: null, dirty: false }
  return { path: currentPath, lines: selectedLines(view.state), pane: 'left', pick: pickCount, dirty: !CLEAN_STATES.has($('status').dataset.state), excerpt: selectedExcerpt(view.state), other: false }
}
function noteIsDirty(path) {
  if (!path) return false
  if (path === rightState.path && rightState.dirty) return true
  return path === currentPath && Boolean(view) && !CLEAN_STATES.has($('status').dataset.state)
}
// commandsOf は、Mod が渡したスラッシュコマンドの一覧を返す（文の先頭で / を打ったときの候補）。
// onPick は、@ でノートや行を選んだときに呼ぶ（0.1.18、log-076）。入力欄には場所を入れず、チャット欄が札にする。
function setupMentions(input, commandsOf, onPick = null) {
  const list = $('chat-mentions')
  const saved = new Map() // 場所 → { at, sections }。見出しの行は保存した中身から数える。
  let items = []
  let hidden = 0
  let active = 0
  let at = null
  let seq = 0
  let closed = 0 // 閉じた回数。閉じる前に出した読み込みの中身は覚えない
  const hide = () => {
    list.hidden = true
    list.replaceChildren()
    items = []
    at = null
    input.removeAttribute('aria-activedescendant')
    input.setAttribute('aria-expanded', 'false')
  }
  const close = () => {
    // 待っている読み込みの結果で、閉じた一覧を出し直さない。保存した中身も次に開くときに読み直す。
    seq += 1
    closed += 1
    saved.clear()
    hide()
  }
  const sectionsFor = async (path) => {
    const mine = closed
    const got = saved.get(path)
    if (got && Date.now() - got.at < MENTION_FRESH_MS) return got.sections
    try {
      const data = await api.read(path)
      const sections = sectionsOf(data?.text ?? '')
      // 閉じたあとに届いた中身は覚えない（閉じるときに消したものを書き戻さない）。
      if (mine === closed) saved.set(path, { at: Date.now(), sections })
      return sections
    } catch {
      return null
    }
  }
  const choose = (index) => {
    const item = items[index]
    // 打ち進めたあとでも合うよう、語の場所はその場で取り直す。
    const here = slashQuery(input.value, input.selectionStart ?? 0) ?? mentionQuery(input.value, input.selectionStart ?? 0) ?? at
    if (!item || !here) return
    const chip = onPick && MENTION_CHIP_KINDS.has(item.kind) ? chipFromToken(item.insert) : null
    if (chip) {
      // 打っていた「@…」は消し、選んだものは入力欄の上の札にする。
      input.focus()
      input.setSelectionRange(here.from, here.to)
      if (!document.execCommand?.('delete')) {
        input.value = input.value.slice(0, here.from) + input.value.slice(here.to)
        input.dispatchEvent(new Event('input'))
      }
      input.setSelectionRange(here.from, here.from)
      onPick({ ...chip, ...(item.kind === 'heading' ? { label: item.label } : {}) })
      close()
      return
    }
    const next = applyMention(input.value, here, item.insert)
    input.focus()
    // 取り消し（Cmd+Z）で戻せるよう、打ったのと同じ形で入れる。使えなければ値を直接替える。
    input.setSelectionRange(here.from, here.to)
    const added = next.value.slice(here.from, next.value.length - (input.value.length - here.to))
    // insertText が使えないときは input が起きないので、高さを合わせるために自分で知らせる。
    if (!document.execCommand?.('insertText', false, added)) {
      input.value = next.value
      input.dispatchEvent(new Event('input'))
    }
    input.setSelectionRange(next.caret, next.caret)
    close()
  }
  const mark = () => {
    list.querySelectorAll('[role="option"]').forEach((row, index) => {
      const on = index === active
      row.setAttribute('aria-selected', String(on))
      if (on) {
        input.setAttribute('aria-activedescendant', row.id)
        row.scrollIntoView({ block: 'nearest' })
      }
    })
  }
  // 一覧の高さは、入力欄の上（枠が上にあるときは下）に画面の中で残っている分まで。
  const fit = () => {
    const box = input.getBoundingClientRect()
    const below = $('chat-panel').dataset.dock?.startsWith('top')
    list.dataset.side = below ? 'below' : 'above'
    const room = below ? innerHeight - box.bottom - 16 : box.top - 16
    list.style.maxHeight = `${Math.max(80, Math.min(280, room))}px`
  }
  const render = () => {
    if (!items.length && !hidden) {
      // 見出しを待っているあいだは、読み込みを止めずに隠すだけにする。
      hide()
      return
    }
    // 場所に空白や # @ : \ があるノートは、@ のあとに1語で書けない（# は行の指定と紛れる）ので出さず、理由だけ添える。
    const note = document.createElement('p')
    note.className = 'chat-mention-hidden'
    note.textContent = tn('main.chat.mentionHidden', hidden)
    list.replaceChildren(
      ...items.map((item, index) => {
        const row = document.createElement('div')
        row.id = `chat-mention-${index}`
        row.setAttribute('role', 'option')
        row.className = `chat-mention chat-mention-${item.kind}`
        const label = document.createElement('span')
        label.className = 'chat-mention-label'
        label.textContent = item.label
        row.append(label)
        if (item.detail) {
          const detail = document.createElement('span')
          detail.className = item.warn ? 'chat-mention-detail chat-mention-warn' : 'chat-mention-detail'
          detail.textContent = item.detail
          row.append(detail)
        }
        // 押したときに入力欄から目が離れないよう、mousedown で選ぶ。
        row.addEventListener('mousedown', (event) => {
          event.preventDefault()
          choose(index)
        })
        row.addEventListener('mousemove', () => {
          if (active === index) return
          active = index
          mark()
        })
        return row
      }),
      ...(hidden ? [note] : []),
    )
    list.hidden = false
    input.setAttribute('aria-expanded', 'true')
    fit()
    mark()
  }
  const refresh = async () => {
    const mine = ++seq
    const slash = slashQuery(input.value, input.selectionStart ?? 0)
    if (slash && input.selectionStart === input.selectionEnd) {
      // 打った文字が変わったら、いちばん合うもの（先頭）を選ぶ。変わらなければ（一覧の読み直し）選んでいたものを残す。
      const before = at?.query === slash.query ? items[active]?.insert : null
      at = slash
      items = slashCandidates(slash.query, commandsOf())
      hidden = 0
      const keep = items.findIndex((item) => item.insert === before)
      active = keep >= 0 ? keep : 0
      render()
      return
    }
    const found = mentionQuery(input.value, input.selectionStart ?? 0)
    if (!found || input.selectionStart !== input.selectionEnd) {
      close()
      return
    }
    const editor = editorForMention()
    const target = headingTarget({ query: found.query, editor, notes })
    const show = (sections) => {
      const before = items[active]?.insert
      at = found
      items = mentionCandidates({
        query: found.query,
        editor,
        notes,
        headings: target && sections ? { path: target, sections, dirty: noteIsDirty(target) } : null,
      })
      hidden = unwritableCount(found.query, notes)
      const keep = items.findIndex((item) => item.insert === before)
      active = keep >= 0 ? keep : 0
      render()
    }
    // 先にノートの候補を出し、見出しは読めたら足す。
    const cached = target ? saved.get(target) : null
    show(cached && Date.now() - cached.at < MENTION_FRESH_MS ? cached.sections : null)
    if (!target || (cached && Date.now() - cached.at < MENTION_FRESH_MS)) return
    const sections = await sectionsFor(target)
    // 待っているあいだに打ち進めたり閉じたりしていたら、古い結果は捨てる。
    if (mine !== seq) return
    const again = mentionQuery(input.value, input.selectionStart ?? 0)
    if (!again || again.from !== found.from || again.query !== found.query) return
    show(sections)
  }
  // 一覧のスクロールバーを押しても、入力欄から目が離れて閉じないようにする。
  list.addEventListener('mousedown', (event) => event.preventDefault())
  input.setAttribute('aria-controls', 'chat-mentions')
  input.setAttribute('aria-autocomplete', 'list')
  input.setAttribute('aria-expanded', 'false')
  // IME の変換中は何もしない。確定したら（compositionend のあとの input で）読み直す。
  input.addEventListener('input', (event) => {
    if (event.isComposing) return
    refresh()
  })
  input.addEventListener('compositionend', () => refresh())
  input.addEventListener('click', () => refresh())
  input.addEventListener('blur', () => close())
  // チャット欄のほかの keydown（Enter で送る）より先に呼ばれるよう、先に付ける。
  input.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return
    if (list.hidden) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') setTimeout(refresh)
      return
    }
    const take = () => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    if (!items.length && event.key !== 'Escape') return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      take()
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
      mark()
    } else if ((event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) || (event.key === 'Tab' && !event.shiftKey)) {
      take()
      choose(active)
    } else if (event.key === 'Escape') {
      take()
      close()
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Home' || event.key === 'End') {
      setTimeout(refresh)
    } else if (event.key === 'Enter') {
      close()
    }
  })
  // 候補が出ていて、Enter で選べるか（チャット欄の Enter で送る処理が見る）。
  return { close, open: () => !list.hidden && items.length > 0 }
}

// 会話を広げる・たたむボタンのアイコン。会話の記録が開く向きを指す山形にする（枠が下にあれば上へ、上にあれば下へ開く）。
const CHEVRON_UP = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10 8 5.5 12.5 10"/></svg>'
const CHEVRON_DOWN = '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 6 8 10.5 12.5 6"/></svg>'

// 設定画面の「Claude に頼める設定」の例を、エディターのチャット欄に入れる（0.1.15）。setupChatBox が作る。
let putInChat = null
// 入力欄の上の札を、エディターで選んでいる行に合わせて描き直す（0.1.18）。setupChatBox が作る。
let refreshChatChips = null
// @ で選んだ札。読み込み直す前に退避する（reloadKeepingChat）。setupChatBox が作る。
let pinnedChips = () => []
// 添付した画像。退避と、読み込み直したあとに戻す処理（0.1.19）。setupChatBox が作る。
let chatImages = () => []
let restoreChatImages = () => {}
// @ の候補のうち、札にするもの（選んでいる行・開いているノート・ほかのノート・見出し）。スラッシュコマンドは今までどおり入力欄に入れる。
const MENTION_CHIP_KINDS = new Set(['selection', 'current', 'note', 'heading'])

// 札1つ（入力欄の上と吹き出しで同じ見た目）。onRemove があれば × を付ける。
function chipElement(chip, current, onRemove = null) {
  const node = document.createElement('span')
  node.className = 'chat-chip'
  const label = document.createElement('span')
  label.className = 'chat-chip-label'
  label.textContent = chipLabel(chip, current)
  node.title = label.textContent
  node.append(label)
  if (onRemove) {
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'chat-chip-remove'
    remove.setAttribute('aria-label', t('chat-chips.remove'))
    remove.title = t('chat-chips.remove')
    remove.textContent = '×'
    remove.addEventListener('mousedown', (event) => event.preventDefault())
    remove.addEventListener('click', onRemove)
    node.append(remove)
  }
  return node
}

// チャット枠はいつも出す。前は ?chat=1 のときだけ出していたが、開き方によっては付かず、枠が消えていた（2026-11-08）。
// チャット欄の置き場所を右の列に合わせ直す。setupChatBox を呼ぶまでは何もしない。
let syncChatSide = () => {}

function setupChatBox() {
  const panel = $('chat-panel')
  const opener = $('chat-open')
  const box = $('chat-box')
  const input = $('chat-input')
  const wait = $('chat-wait')
  const notice = $('chat-notice')
  const log = $('chat-log')
  const expand = $('chat-expand')
  const files = $('chat-files')
  // 入力欄の高さを打った量に合わせる。上限（CSS の max-height）を超えたら、欄の中でスクロールする。
  // @ の候補より先に付け、候補の一覧の位置を測るときには、もう新しい高さになっているようにする。
  // 日本語の変換中も、変換中の文字の分だけ伸ばす（変換の窓が欄の外へずれないように、高さは変換中も合わせる）。
  const sizeInput = () => {
    input.style.height = 'auto'
    const max = parseFloat(getComputedStyle(input).maxHeight) || Infinity
    const want = input.scrollHeight + (input.offsetHeight - input.clientHeight)
    input.style.height = `${Math.min(want, max)}px`
    input.style.overflowY = want > max ? 'auto' : 'hidden'
  }
  input.addEventListener('input', sizeInput)
  // 版や言語が変わって読み込み直す前に退避した文を戻す（reloadKeepingChat）。添付した画像は、見本を読む鍵が届いてから戻す（restoreChatImages）。
  const draft = takeChatDraft(sessionStore)
  if (draft && !input.value) {
    input.value = draft
    sizeInput()
  }
  // 窓の高さが変わると上限（40vh）も変わるので、合わせ直す。
  window.addEventListener('resize', sizeInput)
  // 枠の幅が変わると折り返しが変わるので、幅が変わったときも合わせる（高さの変化では呼ばない）。
  let inputWidth = 0
  new ResizeObserver(() => {
    if (input.clientWidth === inputWidth) return
    inputWidth = input.clientWidth
    sizeInput()
  }).observe(input)
  let commands = [] // Mod が log.json に入れたスラッシュコマンドの一覧（古い Mod なら空）
  // 入力欄の上の札（0.1.18、log-076）。エディターで選んでいる行は自分で札になり、× で外せる。
  // 送ったときも外す（0.1.19、log-081 の 2A）。外した札は、行を選び直すまで出さない（createChipOff）。
  // @ で選んだノートや行も札にする。送るときに、札の場所を文の頭に付ける（withChips）。
  const chipsBox = $('chat-chips')
  // 読み込み直す前に退避した札を戻す。退避するのは @ で選んだ札だけ。選んでいる行の札と × で外した印は、読み込み直すとエディターの選択が消えるので覚えない。
  let pinned = takeChatDraftChips(sessionStore)
  pinnedChips = () => pinned
  const chipOff = createChipOff()
  const autoChip = () => {
    const editor = editorForMention()
    if (!editor.path || !editor.lines || !writablePath(editor.path)) return null
    return { path: editor.path, from: editor.lines.from, to: editor.lines.to, auto: true, pane: editor.pane, pick: editor.pick }
  }
  const currentChips = () => {
    const auto = autoChip()
    return uniqueChips([...(chipOff.shown(auto) ? [auto] : []), ...pinned])
  }
  const drawChips = () => {
    const list = currentChips()
    chipsBox.replaceChildren(
      ...list.map((chip) =>
        chipElement(chip, currentPath, () => {
          const key = chipToken(chip)
          pinned = pinned.filter((other) => chipToken(other) !== key)
          const auto = autoChip()
          if (auto && chipToken(auto) === key) chipOff.hide(auto)
          drawChips()
          input.focus()
        }),
      ),
    )
    chipsBox.hidden = !list.length
    recheckLength()
  }
  // 送る文。札の場所（@場所#L10 など）を文の頭に付ける。Claude に届く中身は、0.1.17 で @ を入力欄に入れたときと同じ。
  const outgoing = () => {
    let text = withChips(currentChips(), input.value.trim())
    if (images.length) {
      text = `${text || CHAT_IMAGE_ONLY}\n\n${CHAT_IMAGE_NOTE}\n${images.map((image) => `- ${image.path}`).join('\n')}`
    }
    return text
  }
  // 長すぎて送れないときは、何文字減らせばよいかを出す（0.1.18）。文・札・画像を変えたら数を書き直し、送れる長さになったら消す。
  let longNote = ''
  const sayTooLong = (text) => {
    const over = tooLongBy(text)
    if (over) say((longNote = tn('main.chat.tooLong', over, { max: CHAT_TEXT_MAX })))
    else if (longNote && wait.textContent === longNote) say('')
    return over > 0
  }
  const recheckLength = () => {
    if (longNote && wait.textContent === longNote) sayTooLong(outgoing())
  }
  input.addEventListener('input', recheckLength)
  refreshChatChips = drawChips
  const mentions = setupMentions(input, () => commands, (chip) => {
    pinned = uniqueChips([...pinned, chip])
    drawChips()
  })
  drawChips()
  let waiting = 0
  let timer = 0
  let lastFor = 0
  let logStamp = -1
  let working = 0
  let shown = []
  const logTurns = createLogTurns(() => chatLink)
  let images = []
  const say = (text) => {
    wait.textContent = text
  }
  // このタブを開いたチャット（サーバーが partner: 'live' と答えるあいだ）にだけ送る。つながっていなければ送れない。
  let noPartner = true
  let partner = 'none'
  let sending = false
  const syncSend = () => {
    $('chat-send').disabled = Boolean(waiting) || sending || noPartner
  }
  const readOwner = (got) => {
    partner = got?.partner === 'live' || got?.partner === 'gone' ? got.partner : 'none'
    noPartner = partner !== 'live'
    // つながっていたチャットの印が古いだけのとき（closed でない gone）は、戻るのを待つ案内を出す。押し直しは勧めない。
    // 60秒たって一覧を出すときは、案内をしまって一覧の見出しに替える。一覧に出すチャットも無ければ「ノートを開く」の案内に戻す。
    if (noPartner) {
      const coming = waitingForPartner({ partner, closed: Boolean(got?.closed), goneMs: Number(got?.goneMs) || 0, resumedAt })
      $('chat-owner').textContent = coming ? t('main.chat.waitingPartner') : CHAT_PARTNER_TEXT[partner]
    }
    // 見出しは、チャットが動いているフォルダーの名前だけ（0.1.18、log-076。「Claude」と最初に送った文は出さない）。
    if (partner === 'none') {
      $('chat-title').textContent = t('main.chat.notConnected')
      $('chat-title').title = $('chat-title').textContent
      delete $('chat-title').dataset.fromLog
    } else if (!$('chat-title').dataset.fromLog) {
      // index.html の見出しは空（読み込みの一瞬に「Claude」と出さない。log-076）。名前の分からないチャットにつながっても、空や「つながっていません」のまま残さない。
      // 終わったチャットの印に名前がないときは、出ていた名前のままにする。
      const name = got?.project || (partner === 'live' || !$('chat-title').textContent ? t('main.chat.pickNoName') : '')
      if (name) {
        $('chat-title').textContent = name
        $('chat-title').title = name
      }
    }
    // つないだ相手がもう答えないのに「〇〇 につなぎました」を残さない。
    if (noPartner && connectedNote && wait.textContent === connectedNote) say('')
    if (noPartner) void offerChats(got)
    else drawPicker([]) // 隠すだけにすると、次に同じ一覧が要るときに「もう出した」とみなして出ない
    // 一覧を出しているあいだは、「ノートを開く」を押す案内をしまう（1.5秒ごとの読み直しで出したり消したりしない）。
    $('chat-owner').hidden = !noPartner || !pick.hidden
    syncSend()
  }
  // つながっていないとき（partner が none か gone）のつなぎ直し（0.1.18、log-076）。決め方は chat-reconnect.mjs の reconnectPlan。
  // 一覧の番号はサーバーがこの起動のあいだだけ使えるように作ったもので、結び付けのフォルダーの名前ではない。
  const pick = $('chat-pick')
  const autoTried = new Set()
  let offerBusy = false
  let lastOffer = 0
  let resumedAt = 0 // スリープなどで止まっていたこのページが動き出した時刻
  let lastRound = Date.now()
  let pickShown = ''
  let pickedTimer = 0
  let connectedNote = '' // 出している「〇〇 につなぎました」
  const connectTo = async (chat) => {
    const result = await request('/api/chat-pick', { method: 'POST', body: JSON.stringify({ id: chat.id }) }).catch(() => null)
    const cred = result?.data?.cred
    if (!result?.ok || typeof cred !== 'string') return false
    chatLink = cred
    rememberChatLink(sessionStore, cred)
    refreshLog()
    drawPicker([])
    delete $('chat-title').dataset.fromLog
    // 返事を待っていた文は前のチャットに送ったもので、その返事はもうこのタブに届かない。待つのをやめ、次の文を送れるようにする。
    const lost = Boolean(waiting)
    if (lost) stopWaiting()
    await refreshOwner()
    void sendState()
    // 本人が見ているチャット欄にも、どこにつないだかを出す（チャットの帯は Claude アプリの側にしか出ないため）。
    const name = chat.name || t('main.chat.pickNoName')
    const note = lost ? t('main.chat.connectedLost', { name }) : t('main.chat.connectedTo', { name })
    say(note)
    connectedNote = lost ? '' : note
    clearTimeout(pickedTimer)
    // 返事を受け取れないことは、見逃さないよう、次の知らせが出るまで残す。
    if (lost) return true
    pickedTimer = setTimeout(() => {
      if (wait.textContent === note) say('')
    }, CHAT_CONNECTED_NOTE_MS)
    return true
  }
  const drawPicker = (chats) => {
    const key = JSON.stringify(chats)
    if (key === pickShown) return
    pickShown = key
    pick.hidden = !chats.length
    $('chat-owner').hidden = chats.length > 0 || !noPartner
    if (!chats.length) {
      pick.replaceChildren()
      return
    }
    const head = document.createElement('p')
    head.className = 'chat-pick-head'
    head.textContent = t('main.chat.pickTitle')
    const buttons = chats.map((chat) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'chat-pick-item'
      const time = chat.started ? new Date(chat.started).toLocaleTimeString(language() === 'ja' ? 'ja-JP' : 'en-US', { hour: 'numeric', minute: '2-digit' }) : ''
      button.textContent = time ? t('main.chat.pickStarted', { name: chat.name || t('main.chat.pickNoName'), time }) : chat.name || t('main.chat.pickNoName')
      button.addEventListener('click', async () => {
        button.disabled = true
        if (!(await connectTo(chat))) {
          button.disabled = false
          say(t('main.chat.pickFailed'))
        }
      })
      return button
    })
    pick.replaceChildren(head, ...buttons)
  }
  const offerChats = async (got) => {
    const closed = Boolean(got?.closed)
    if (offerBusy || Date.now() - lastOffer < CHAT_POLL_MS / 2) return
    offerBusy = true
    lastOffer = Date.now()
    try {
      const result = await request('/api/chat-candidates').catch(() => null)
      const chats = Array.isArray(result?.data?.chats) ? result.data.chats : []
      if (!noPartner) return
      const plan = reconnectPlan({ partner, closed, goneMs: Number(got?.goneMs) || 0, resumedAt, chats, tried: autoTried })
      if (plan.auto) {
        autoTried.add(plan.auto)
        if (await connectTo(chats.find((chat) => chat.id === plan.auto))) return
        drawPicker(chats)
        return
      }
      drawPicker(plan.list)
    } finally {
      offerBusy = false
    }
  }
  // つなぎ替える前に頼んだ答えがあとから届いても、新しい相手の様子として読まない（link で見分ける）。
  const refreshOwner = () => {
    if (document.body.dataset.locked || panel.hidden) return Promise.resolve()
    const link = chatLink
    return request('/api/chat-reply').then(({ data }) => {
      if (link === chatLink) readOwner(data)
    }).catch(() => {})
  }
  refreshOwner()
  setInterval(() => {
    if (Date.now() - lastRound > RESUME_GAP_MS) resumedAt = Date.now()
    lastRound = Date.now()
    if (!document.hidden) refreshOwner()
  }, CHAT_POLL_MS)

  // 置き場所・広げたか・たたんだかは、次に開いたときも同じにする。
  const dockOf = () => (CHAT_DOCKS.includes(storage.get('chat-dock')) ? storage.get('chat-dock') : 'bottom-right')
  const place = (dock) => {
    panel.dataset.dock = dock
    opener.dataset.dock = dock
    storage.set('chat-dock', dock)
    drawExpand()
    document.body.classList.toggle('chat-on', dock.startsWith('bottom'))
    syncPad()
  }
  // 右の列（と目次）が出ているあいだは、チャット欄とたたんだときのボタンをその左（本文の側）に置き、右の列に重ねない（0.1.16、BL-063、A-004 log-059）。
  // 右の列が窓の右から占める幅を --chat-side に入れる（style.css の [data-dock] と #chat-panel の幅が使う）。右の列の幅を変えたとき、出し入れしたとき、窓の大きさが変わったときに測り直す。
  // 本文の側が狭すぎるときは 0 になり、0.1.15 と同じく窓の端から置く（side-split.mjs の CHAT_ROOM_MIN）。
  const columns = [$('side'), $('outline')]
  let chatSide = 0
  const syncSide = () => {
    const rects = columns.filter((column) => !column.hidden && !sideColumn.isOff()).map((column) => column.getBoundingClientRect())
    chatSide = chatSideWidth(innerWidth, rects)
    document.body.style.setProperty('--chat-side', `${chatSide}px`)
  }
  const sideWatch = new ResizeObserver(syncSide)
  for (const column of columns) sideWatch.observe(column)
  window.addEventListener('resize', syncSide)
  // 列をまとめて隠しても列の大きさは変わらず、上の見張りは動かないので、隠した・戻したときに呼んでもらう。
  syncChatSide = syncSide
  syncSide()
  // 右上と左上に置いたチャット欄とたたんだときのボタンは、書式のボタンの段より下に置く（0.1.17、A-004 log-064・log-065、左上は log-067）。右上は 0.1.16 で右の列の左へ動かしたため段の右の端のボタンを、左上は段の左の端のボタンを隠していた。
  // 段は幅が狭いと折り返して高くなるので、下の端を測って --chat-top に入れる（style.css の [data-dock='top-left'] と [data-dock='top-right']）。段が隠れていて上の段が1段のときは 0.1.16 と同じ 56px。
  // 本文の検索の欄（Cmd+F。CodeMirror の .cm-panels-top、段のすぐ下に出る）が出ているあいだは、その下の端から置く（A-004 log-068 の1A）。
  // 検索の欄は z-index 300 でチャット欄（40）より上にあり、段の下に置いたボタンやチャット欄の上の部分を隠していたため。
  const toolbar = $('toolbar')
  const syncTop = () => {
    const search = $('editor').querySelector('.cm-panels-top')
    const bottom = Math.max(toolbar.hidden ? 0 : toolbar.getBoundingClientRect().bottom, search?.offsetHeight ? search.getBoundingClientRect().bottom : 0)
    // 書式の段がない始めの画面でも、狭い窓では上の段が折り返して 56px より下まで来るので、上の段の下の端よりも下に置く（A-004 log-096）。
    const top = Math.ceil(Math.max(bottom, $('bar').getBoundingClientRect().bottom)) + 8
    document.body.style.setProperty('--chat-top', top > 56 ? `${top}px` : '')
  }
  // 窓の大きさを変えずに段や検索の欄の位置が変わるのは、本文より上に並ぶ部品の高さが変わったとき（上の段の折り返し、段のすぐ上の新しい版の知らせ、
  // 段の折り返し、段の下の3つの知らせ。段の下の知らせが出ると、段は動かずに検索の欄だけが下がる）と、検索の欄そのものの高さが変わったとき
  // （右の列や目次の出し入れで幅が変わって折り返す）。body は高さの決まった縦並びなので、上の部品が変われば #layout の高さも変わる。
  const topWatch = new ResizeObserver(syncTop)
  for (const id of ['bar', 'update-notice', 'toolbar', 'banner', 'port-moved-notice', 'task-notice', 'layout']) topWatch.observe($(id))
  // 検索の欄は、開くと .cm-editor の最初の子に足され、閉じると外される。ノートを開き直すと .cm-editor が入れ替わることがあるので、#editor の子も見る。
  // 子だけを見る（subtree にしない）ので、打つたびには呼ばれない。出ている検索の欄は、その大きさも見る。
  let searchSeen = null
  const followSearch = () => {
    const search = $('editor').querySelector('.cm-panels-top')
    if (search !== searchSeen) {
      if (searchSeen) topWatch.unobserve(searchSeen)
      if (search) topWatch.observe(search)
      searchSeen = search
    }
    syncTop()
  }
  const searchWatch = new MutationObserver(followSearch)
  const watchSearch = () => {
    searchWatch.disconnect()
    const cm = [...$('editor').children].filter((child) => child.classList.contains('cm-editor')).pop()
    if (cm) searchWatch.observe(cm, { childList: true })
    followSearch()
  }
  new MutationObserver(watchSearch).observe($('editor'), { childList: true })
  watchSearch()
  window.addEventListener('resize', syncTop)
  // 本文の下の余白（style.css の --chat-pad）を、下に置いたチャット欄の実際の高さに合わせる（0.1.16、A-004 log-060）。本文を一番下までスクロールすれば、最後の行がチャット欄の上に出る。
  // たたんでいるあいだは吹き出しのボタンの上の端まで（ボタンの高さと窓の下の端からの間で約 52px）の余白をとり、最後の行がボタンにかからない所まで出せるようにする（A-004 log-061）。
  // 会話を広げた、入力欄が伸びた、高さを変えたとき（チャット欄の大きさが変わる）と、窓の大きさが変わったとき、置き場所を変えたとき、開いたとき・たたんだときに合わせ直す。
  const syncPad = () => {
    const folded = panel.hidden
    const box = (folded ? opener : panel).getBoundingClientRect()
    document.body.style.setProperty('--chat-pad', `${Math.ceil($('editor').getBoundingClientRect().bottom - box.top) + (folded ? 0 : 16)}px`)
    view?.requestMeasure()
  }
  const padWatch = new ResizeObserver(syncPad)
  padWatch.observe(panel)
  padWatch.observe(opener)
  window.addEventListener('resize', syncPad)
  // 読み上げのラベルは「会話」で固定し、開いているかは aria-expanded で伝える（ラベルも切り替えると二重に読まれる）。
  // マウスを乗せたときの説明（title）は、押すと何が起きるかを書く。
  const drawExpand = () => {
    const open = !log.hidden
    const top = panel.dataset.dock?.startsWith('top')
    expand.innerHTML = open === Boolean(top) ? CHEVRON_UP : CHEVRON_DOWN
    expand.title = t(open ? 'main.chat.collapse' : 'main.chat.expand')
  }
  const setExpanded = (open) => {
    log.hidden = !open
    expand.setAttribute('aria-expanded', String(open))
    // 文字のボタンは幅が狭いと2行に折り返すので、山形のアイコンにする（drawExpand）。
    drawExpand()
    storage.set('chat-expanded', open)
    if (open) {
      markSeen()
      logStamp = -1
      refreshLog()
    }
  }
  // remember: false は、開いたときに狭い窓でたたむときだけ（覚えた値は書き換えない。右の列と同じ）。
  const setFolded = (folded, focus = false, remember = true) => {
    panel.hidden = folded
    opener.hidden = !folded
    if (remember) storage.set('chat-folded', folded)
    syncPad()
    if (!folded) refreshOwner()
    if (!folded && focus) input.focus()
  }
  // たたんでいれば開き、文を入れて、送る前に直せるようにカーソルを文の終わりに置く。送らない。
  // 書きかけの文があれば消さず、次の行に足す。
  putInChat = (text) => {
    setFolded(false)
    const before = input.value.replace(/\s+$/, '')
    input.value = before ? `${before}\n${text}` : text
    sizeInput()
    recheckLength()
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }
  $('chat-fold').addEventListener('click', () => setFolded(true))
  opener.addEventListener('click', () => {
    setFolded(false, true)
    if (opener.classList.contains('unread')) setExpanded(true)
    opener.classList.remove('unread')
  })
  expand.addEventListener('click', () => setExpanded(log.hidden))

  // 見出しの部分をつかんで動かし、離した場所に近い置き場所へ収める。
  // 押しただけで動かさなければ何もしない。押した瞬間に枠が画面の上へ跳ねたり、置き場所が変わったりしないようにする（11/08）。
  const head = $('chat-head')
  head.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || event.target.closest('button')) return
    event.preventDefault()
    const box = panel.getBoundingClientRect()
    const dx = event.clientX - box.left
    const dy = event.clientY - box.top
    head.setPointerCapture(event.pointerId)
    let started = false
    const move = (moved) => {
      if (!started) {
        if (Math.hypot(moved.clientX - event.clientX, moved.clientY - event.clientY) < CHAT_DRAG_START) return
        started = true
        panel.dataset.dragging = 'true'
      }
      panel.style.left = `${Math.min(Math.max(0, moved.clientX - dx), innerWidth - box.width)}px`
      panel.style.top = `${Math.min(Math.max(0, moved.clientY - dy), innerHeight - 40)}px`
    }
    const drop = (ended) => {
      head.removeEventListener('pointermove', move)
      head.removeEventListener('pointerup', drop)
      head.removeEventListener('pointercancel', drop)
      head.removeEventListener('lostpointercapture', drop)
      if (!started || !panel.dataset.dragging) return
      delete panel.dataset.dragging
      panel.style.left = ''
      panel.style.top = ''
      if (ended.type === 'pointerup') place(chatDockAt(ended.clientX, ended.clientY, innerWidth, innerHeight))
    }
    head.addEventListener('pointermove', move)
    head.addEventListener('pointerup', drop)
    head.addEventListener('pointercancel', drop)
    head.addEventListener('lostpointercapture', drop, { once: true })
  })

  // 枠の大きさを、端や角をドラッグして変える。置き場所の反対側の端をつかむ。
  const applySize = () => {
    const size = storage.get('chat-size', null)
    panel.style.setProperty('--chat-width', size?.width ? `${size.width}px` : '')
    panel.style.setProperty('--chat-log-height', size?.height ? `${size.height}px` : '')
  }
  applySize()
  for (const grip of panel.querySelectorAll('.chat-resize')) {
    grip.addEventListener('dblclick', () => {
      storage.remove('chat-size')
      applySize()
    })
    grip.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const axis = grip.dataset.axis
      const dock = panel.dataset.dock
      const startX = event.clientX
      const startY = event.clientY
      const width0 = panel.getBoundingClientRect().width
      const height0 = log.getBoundingClientRect().height || 0
      // 右に置いた枠は左の端を、左に置いた枠は右の端を引く。真ん中の枠は左右に同じだけ広がる。
      const xSign = dock.endsWith('right') ? -1 : dock === 'bottom-center' ? 2 : 1
      const ySign = dock.startsWith('top') ? 1 : -1
      grip.setPointerCapture(event.pointerId)
      panel.dataset.resizing = 'true'
      const move = (moved) => {
        const size = { ...storage.get('chat-size', {}) }
        if (axis.includes('x')) {
          size.width = chatDragWidth(width0 + xSign * (moved.clientX - startX), innerWidth, chatSide)
        }
        if (axis.includes('y') && !log.hidden) {
          size.height = Math.round(Math.min(Math.max(120, height0 + ySign * (moved.clientY - startY)), innerHeight - 220))
        }
        storage.set('chat-size', size)
        applySize()
      }
      const done = () => {
        grip.removeEventListener('pointermove', move)
        grip.removeEventListener('pointerup', done)
        grip.removeEventListener('lostpointercapture', done)
        delete panel.dataset.resizing
      }
      grip.addEventListener('pointermove', move)
      grip.addEventListener('pointerup', done)
      grip.addEventListener('lostpointercapture', done)
    })
  }

  // 会話の表示。Modが書き出した最近の会話を並べ、作業中は経過時間を出す。
  const showWorking = () => {
    $('chat-state').textContent = working ? elapsedText(working) : ''
  }
  setInterval(showWorking, 1000)
  // 前と同じ項目は残し、変わったところから後ろだけ作り直す。読んでいる場所や選んだ文字が消えないようにする。
  const renderLog = (items) => {
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40
    // 古い項目が押し出されて先頭がずれた分は、先に外して並びを合わせる。
    const key = (item) => `${item.kind}\n${item.text}`
    if (items.length && shown.length && key(shown[0]) !== key(items[0])) {
      const at = shown.findIndex((old) => key(old) === key(items[0]))
      const drop = at > 0 ? at : shown.length
      for (const old of shown.slice(0, drop)) {
        old.reader?.destroy()
        old.row.remove()
      }
      shown = shown.slice(drop)
    }
    let same = 0
    while (same < items.length && same < shown.length && shown[same].kind === items[same].kind && shown[same].text === items[same].text) same += 1
    if (same === items.length && same === shown.length) return
    for (const old of shown.slice(same)) {
      old.reader?.destroy()
      old.row.remove()
    }
    log.querySelector('.chat-empty')?.remove()
    shown = shown.slice(0, same)
    for (const item of items.slice(same)) {
      const row = document.createElement('div')
      row.className = `chat-item chat-${item.kind}`
      const reader = item.kind === 'assistant' ? readerView(row, item.text) : null
      if (item.kind === 'user') {
        // 添付した画像は、場所の文字ではなく小さな見本で見せる。
        const { body: withPlaces, images: names } = splitChatImages(item.text)
        // 頭の1行の場所（チャット欄の札から付けたもの）は、入力欄の上と同じ札で見せる（0.1.18、log-076）。
        const { chips, body } = splitChips(withPlaces)
        if (chips.length) {
          const strip = document.createElement('div')
          strip.className = 'chat-bubble-chips'
          strip.append(...chips.map((chip) => chipElement(chip, currentPath)))
          row.append(strip)
        }
        if (body && !CHAT_IMAGE_ONLY_BODIES.includes(body)) row.append(body)
        if (names.length) {
          const strip = document.createElement('div')
          strip.className = 'chat-bubble-images'
          for (const name of names) {
            const image = document.createElement('img')
            image.src = chatImageUrl(name)
            image.alt = t('main.chat.imageAlt')
            image.addEventListener('error', () => image.replaceWith(t('main.chat.imageBroken')))
            strip.append(image)
          }
          row.append(strip)
        }
      } else if (!reader) row.textContent = item.text
      log.append(row)
      shown.push({ ...item, row, reader })
    }
    if (!shown.length) {
      const empty = document.createElement('p')
      empty.className = 'chat-empty'
      empty.textContent = t('main.chat.empty')
      log.append(empty)
    }
    if (nearBottom || logStamp <= 0) log.scrollTop = log.scrollHeight
  }
  const selectingInLog = () => {
    const selection = getSelection()
    return selection && !selection.isCollapsed && log.contains(selection.anchorNode)
  }
  // つなぎ替えたら、前のチャットの会話とコマンドを消す（見出しは connectTo と readOwner が替える）。
  const clearLog = () => {
    commands = []
    working = 0
    showWorking()
    renderLog([])
    logStamp = -1
  }
  const refreshLog = async () => {
    const turn = logTurns.start()
    if (turn.switched) clearLog()
    try {
      const { data } = await request('/api/chat-log')
      // 遅れて届いた古い応答や、つなぎ替える前のチャットの会話で、新しい表示を上書きしない。
      if (!data || !turn.fresh()) return
      commands = Array.isArray(data.commands) ? data.commands : []
      working = data.working && Date.now() - (data.at ?? 0) < CHAT_STALE_MS ? data.working : 0
      showWorking()
      // つながっているチャットの名前を出す（Modが分かる範囲で書いたもの）。まだ読めていなければ、プロジェクトの名前を出す。
      if (partner !== 'none' && data.project) {
        const name = data.project
        $('chat-title').textContent = name
        $('chat-title').title = name
        $('chat-title').dataset.fromLog = '1'
      }
      if (log.hidden || (data.at ?? 0) === logStamp || selectingInLog()) return
      renderLog(data.items ?? [])
      logStamp = data.at ?? 0
    } catch {
      // 次に読むときにもう一度試す。
    }
  }
  refreshLog()
  setInterval(() => {
    if (!document.hidden) refreshLog()
  }, CHAT_POLL_MS)

  // 返事が届いたことを知らせる。会話を広げていれば、そこに出るので知らせない。
  const markSeen = () => {
    if (lastFor) tabFlags.set('chat-reply-seen', lastFor)
    notice.hidden = true
    opener.classList.remove('unread')
  }
  notice.addEventListener('click', () => setExpanded(true))
  const arrived = (got, unread = true) => {
    lastFor = got.for
    stopWaiting()
    // 送れなかった知らせは、返事としては扱わず、その場の一言だけにする。
    if (got.failed) {
      if (unread) say(got.text)
      markSeen()
      return
    }
    const visible = !panel.hidden && !log.hidden
    if (!unread || visible) {
      if (visible) markSeen()
      return
    }
    notice.hidden = false
    notice.textContent = t('main.chat.replyArrived')
    opener.classList.add('unread')
  }
  const stopWaiting = () => {
    waiting = 0
    clearTimeout(timer)
    say('')
    syncSend()
    $('chat-cancel').hidden = true
  }
  $('chat-cancel').addEventListener('click', () => {
    stopWaiting()
    say(t('main.chat.stopped'))
  })
  const poll = async () => {
    if (!waiting) return
    const mine = waiting
    if (Date.now() - waiting > CHAT_WAIT_MS) {
      stopWaiting()
      say(t('main.chat.noReply'))
      return
    }
    try {
      const { data: got } = await request('/api/chat-reply')
      if (waiting !== mine) return // 読んでいるあいだに、待つのをやめた（つなぎ替えた）
      if (got?.for === waiting) {
        arrived(got)
        return
      }
      if (got) readOwner(got)
      if (got && got.partner !== 'live') {
        say(t('main.chat.partnerLost'))
      } else if (wait.textContent === t('main.chat.partnerLost')) {
        say(t('main.chat.waiting'))
      }
    } catch {
      // 次に読むときにもう一度試す。
    }
    timer = setTimeout(poll, CHAT_POLL_MS)
  }
  const startWaiting = (at) => {
    waiting = at
    syncSend()
    notice.hidden = true
    $('chat-cancel').hidden = false
    say(t('main.chat.waiting'))
    clearTimeout(timer)
    timer = setTimeout(poll, CHAT_POLL_MS)
  }

  // 画像の添付。Vaultには入れず、エディターの作業フォルダーに置いて、その場所を文に添える。
  const showImages = () => {
    files.hidden = images.length === 0
    files.replaceChildren(
      ...images.map((image) => {
        const chip = document.createElement('span')
        chip.className = 'chat-file'
        const thumb = document.createElement('img')
        thumb.src = image.preview
        thumb.alt = image.name
        const remove = document.createElement('button')
        remove.type = 'button'
        remove.textContent = '×'
        remove.title = t('main.chat.removeImage')
        remove.addEventListener('click', () => {
          images = images.filter((other) => other !== image)
          showImages()
        })
        chip.append(thumb, remove)
        return chip
      }),
    )
    recheckLength()
  }
  chatImages = () => images
  restoreChatImages = () => {
    images = [...takeChatImages(sessionStore), ...images]
    showImages()
  }
  const addImages = async (list) => {
    for (const file of list) {
      if (!CHAT_IMAGE_TYPES.has(file.type)) continue
      if (file.size > CHAT_IMAGE_MAX) {
        say(t('main.chat.imageTooLarge'))
        continue
      }
      if (images.length >= CHAT_MAX_IMAGES) {
        say(tn('main.chat.imageLimit', CHAT_MAX_IMAGES))
        break
      }
      const ext = file.type.split('/')[1].replace('jpeg', 'jpg')
      try {
        const { ok, data } = await request(`/api/chat-image?name=image.${ext}`, {
          method: 'POST',
          body: file,
          headers: { 'content-type': file.type },
        })
        if (!ok || !data?.path) throw new Error('upload')
        const preview = await new Promise((resolve) => {
          const reader = new FileReader()
          reader.onload = () => resolve(reader.result)
          reader.onerror = () => resolve('')
          reader.readAsDataURL(file)
        })
        images.push({ path: data.path, name: file.name || `image.${ext}`, preview })
      } catch {
        say(t('main.chat.attachFailed'))
      }
    }
    showImages()
  }
  $('chat-add').addEventListener('click', () => $('chat-file').click())
  $('chat-file').addEventListener('change', (event) => {
    addImages([...event.target.files])
    event.target.value = ''
  })
  input.addEventListener('paste', (event) => {
    const pasted = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith('image/'))
    if (!pasted.length) return
    event.preventDefault()
    addImages(pasted)
  })
  panel.addEventListener('dragover', (event) => {
    if ([...(event.dataTransfer?.types ?? [])].includes('Files')) event.preventDefault()
  })
  panel.addEventListener('drop', (event) => {
    const dropped = [...(event.dataTransfer?.files ?? [])]
    if (!dropped.length) return
    event.preventDefault()
    addImages(dropped)
  })

  box.addEventListener('submit', async (event) => {
    event.preventDefault()
    if ((!input.value.trim() && !images.length) || waiting || sending || noPartner) return
    // 長すぎるときは、切って送らずに知らせる。文・札・画像は残す。
    const text = outgoing()
    if (sayTooLong(text)) return
    const sentLines = autoChip()
    const at = Date.now()
    sending = true
    syncSend()
    // 送れたことを確かめてから入力欄を空にする。送れなければ、書いた文も画像もそのまま残す。
    const sent = await sendState({ sendChat: { text, at } })
    sending = false
    syncSend()
    if (!sent?.ok) {
      // 文はそのまま残す。相手の様子を読み直してから、サーバーが断った理由に合わせた案内を出す。
      await refreshOwner()
      // 相手がいない案内がすでに出ていれば、同じ文を重ねて出さない。
      say(noPartner ? t('main.chat.sendFailed') : sendFailText(sent, partner))
      return
    }
    // このブラウザから送ったことを覚えておく。ほかのブラウザで送った文の返事は、読み込み直しても知らせない。
    tabFlags.set('chat-last-sent', at)
    input.value = ''
    sizeInput()
    mentions.close()
    pinned = []
    chipOff.hide(sentLines)
    drawChips()
    images = []
    showImages()
    startWaiting(at)
  })
  input.addEventListener('keydown', (event) => {
    event.stopPropagation()
    // Enter で送り、Shift+Enter は改行。送れないとき（つながっていない、返事を待っている、空）も改行は入れない（submit が何もしない）。
    if (isChatSendKey(event, mentions.open())) {
      event.preventDefault()
      box.requestSubmit()
    }
  })
  place(dockOf())
  // 640px 以下の窓では、チャット欄が本文の下を隠すので、たたんで始める（A-004 log-058）。広い窓で開いていたことは覚えたまま。
  // 自分で開いたり、たたんだりしたときは、どの幅でも覚える（右の列の上の段のボタンと同じ）。
  const start = chatFoldAtStart(isNarrow(), storage.get('chat-folded', false))
  setFolded(start.folded, false, start.remember)
  setExpanded(storage.get('chat-expanded', false))
  // 読み込み直したときは、送ったまま返事がまだの文を待ち続け、届いていて見ていない返事は知らせる。
  const firstLink = chatLink
  request('/api/chat-reply')
    .then(({ data }) => {
      if (waiting || !data || firstLink !== chatLink) return // つなぎ替える前のチャットの返事は、待たないし知らせない
      if (data.sent && data.for !== data.sent && Date.now() - data.sent < CHAT_WAIT_MS) startWaiting(data.sent)
      else if (data.for && data.text) arrived(data, data.for > tabFlags.get('chat-reply-seen') && data.for === tabFlags.get('chat-last-sent'))
    })
    .catch(() => {})
}

// 送れたかどうかを返す。チャット枠は結果を見て、送れなかったら入力を残す。
function sendState(extra = {}) {
  if ($('status').dataset.state === 'elsewhere') return Promise.resolve(null)
  // Claudeに知らせるのは左の枠だけ。右の枠は同じ中身を左へ渡す。
  if (PANE === 'right') {
    const open = Boolean(currentPath && view)
    toLeft({
      type: MSG.STATE,
      path: open ? currentPath : null,
      lines: open ? selectedLines(view.state) : null,
      pick: pickCount,
      excerpt: open ? selectedExcerpt(view.state) : '',
      dirty: open && !CLEAN_STATES.has($('status').dataset.state),
      canSave: open && canSave(),
      ...(extra.askChat ? { askChat: extra.askChat } : {}),
    })
    return Promise.resolve(null)
  }
  // 右の枠が操作中なら、右の枠から知らされた中身を知らせる。左にノートがなく右だけ開いているときも、これで送れる。
  if (rightActive()) return putRightState(extra)
  // ノートを開いていなくても、チャット枠からは送れるようにする（帯やDev serversから開くと、ノートを開く前の画面になるため）。
  if (!currentPath || !view) {
    if (!extra.sendChat) return Promise.resolve(null)
    return request('/api/state', {
      method: 'PUT',
      body: JSON.stringify({ path: null, dirty: false, ...extra }),
    }).catch(() => null)
  }
  return request('/api/state', {
    method: 'PUT',
    body: JSON.stringify({ path: currentPath, lines: selectedLines(view.state), dirty: !CLEAN_STATES.has($('status').dataset.state), ...extra }),
  }).catch(() => null)
}

// 右の枠が操作中のときに、右の枠から知らされた中身でClaudeに知らせる。/api/state を呼ぶのは左だけ。
function putRightState(extra = {}) {
  if ($('status').dataset.state === 'elsewhere') return Promise.resolve(null)
  return request('/api/state', {
    method: 'PUT',
    body: JSON.stringify({ path: rightState.path, lines: rightState.lines, dirty: rightState.dirty, ...extra }),
  }).catch(() => null)
}

function scheduleState() {
  clearTimeout(stateTimer)
  refreshChatChips?.()
  stateTimer = setTimeout(sendState, 400)
}

// 右の枠が操作中の間は、書いている見出しの一覧を、目次と同じく少し間を置いて左へ送る。
let paneOutlineTimer = null
function schedulePaneOutline() {
  clearTimeout(paneOutlineTimer)
  paneOutlineTimer = setTimeout(postOpened, 300)
}

function headingsForPane() {
  return headingsOf(view.state).map(({ level, text, from }) => ({ level, text, from }))
}

function postOpened() {
  // related：「関連」の欄が出ているタスクのノートか（左の目次の下にバックリンクの欄を出さないため）。
  toLeft({ type: MSG.OPENED, path: currentPath, headings: paneActive && view ? headingsForPane() : null, related: relatedInBody() })
}

let outlineTimer = null
function scheduleOutline() {
  if ($('outline').hidden) return
  clearTimeout(outlineTimer)
  outlineTimer = setTimeout(renderOutline, 300)
}

// ---- 目次の列の下の「バックリンク」の欄（0.1.11。A-004 log-038 の5番） ----
// 目次が見せているノート（右の枠が操作中なら右のノート）へのリンクがあるノート。問い合わせは「関連」の欄と同じ GET /api/backlinks。
// 返事には問い合わせたパスを付け、今の目次のノートについてのものだけ使う（nextRelatedLinks）。
let outlineLinks = null
let outlineLinksSeq = 0
let outlineLinksFailed = null
let outlineLinksAsked = 0
// 最後に問い合わせたノート。目次のノートが変わったときだけ問い合わせる（打つたびの描き直しでは問い合わせない）。
let outlineLinksFor = null
const outlinePath = () => (rightActive() ? rightState.path : currentPath)
const outlineLinksLoader = createLatestLoader(
  async () => {
    const path = outlinePath()
    if (!path) return null
    const result = await request(`/api/backlinks?path=${encodeURIComponent(path)}`)
    return result.ok ? { ...result.data, path } : null
  },
  { accept: (data) => Array.isArray(data?.notes) && typeof data.path === 'string' },
)

// 本文に「関連」の欄が出ているか（タスクのノートで、ソースの表示でないとき。preview.mjs はソースの表示では欄を出さない）。
const relatedInBody = () => Boolean(view && mode !== 'source' && relatedNow())

// 持っているものだけで欄を描く（問い合わせない）。目次を閉じているとき・ノートがないとき・タスクのノートでは出さない。
function drawOutlineLinks() {
  const box = $('outline-links')
  const right = rightActive()
  const related = right ? rightState.related : relatedInBody()
  const model = $('outline').hidden || (!right && !view) ? null : outlineLinksView(outlinePath(), { links: outlineLinks, failed: outlineLinksFailed, related })
  box.hidden = !model
  if (!model) return box.replaceChildren()
  const title = document.createElement('h2')
  title.className = 'outline-links-title'
  title.textContent = t('main.outline.links')
  if (model.state === 'ok') {
    const count = document.createElement('span')
    count.className = 'outline-links-count'
    count.textContent = String(model.notes.length)
    title.append(' ', count)
  }
  const rows = [title]
  const line = (key) => {
    const p = document.createElement('p')
    p.className = 'outline-empty'
    p.textContent = t(key)
    rows.push(p)
  }
  if (model.state === 'loading') line('main.outline.linksLoading')
  else if (model.state === 'failed') line('main.outline.linksFailed')
  else if (!model.notes.length) line('main.outline.linksNone')
  for (const note of model.notes) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = 'outline-item outline-link'
    item.title = note.path
    item.textContent = note.label
    if (note.folder !== null) {
      const folder = document.createElement('span')
      folder.className = 'outline-link-folder'
      folder.textContent = note.folder || '/'
      item.append(' ', folder)
    }
    item.addEventListener('click', (event) => {
      openIn(targetPane({ meta: event.metaKey || event.ctrlKey, from: 'sidebar', active: activePane() }), note.path)
      if (isNarrow()) $('outline').hidden = true
    })
    rows.push(item)
  }
  if (model.truncated) line('main.outline.linksTruncated')
  box.replaceChildren(...rows)
}

// 問い合わせて、届いたら描き直す。きっかけは、目次のノートが変わったとき・目次を開いたとき・refreshTasks（60秒ごと、保存、画面に戻ったとき）。
async function refreshOutlineLinks() {
  const path = outlinePath()
  if (PANE === 'right' || $('outline').hidden || !path) return
  outlineLinksFor = path
  const seq = ++outlineLinksAsked
  const answer = await outlineLinksLoader.load()
  const now = outlinePath()
  if (!now) return
  const state = { links: outlineLinks, linksSeq: outlineLinksSeq, failed: outlineLinksFailed }
  const next = nextRelatedLinks(state, { ...answer, seq }, now)
  outlineLinks = next.links
  outlineLinksSeq = next.linksSeq
  outlineLinksFailed = next.failed
  drawOutlineLinks()
}

function renderOutline() {
  const box = $('outline')
  // 右の枠が操作中なら、右の枠から知らされた見出しを出し、押したら右の枠をその見出しへ動かす。
  const right = rightActive()
  drawOutlineLinks()
  if (!box.hidden && outlinePath() !== outlineLinksFor) refreshOutlineLinks().catch(() => {})
  if (box.hidden || (!right && !view)) return
  const heads = $('outline-heads')
  heads.replaceChildren()
  const headings = right ? (rightState.headings ?? []) : headingsOf(view.state)
  const path = right ? rightState.path : currentPath
  if (!headings.length) {
    const empty = document.createElement('p')
    empty.className = 'outline-empty'
    empty.textContent = t(path ? 'main.outline.noHeadings' : 'main.outline.noNote')
    heads.append(empty)
    return
  }
  for (const heading of headings) {
    const item = document.createElement('button')
    item.type = 'button'
    item.className = `outline-item outline-${heading.level}`
    item.textContent = heading.text || t('main.outline.untitled')
    item.addEventListener('click', () => {
      if (right) split.post({ type: MSG.JUMP, from: heading.from })
      else jumpTo(heading.from)
      // 狭い幅では目次が本文に重なるので、閉じて移動先を見せる。
      if (isNarrow()) box.hidden = true
    })
    heads.append(item)
  }
}

// 目次と一覧は同じ場所に出る。目次を閉じたら、開く前に一覧が出ていれば一覧に戻す。
// 開く前の状態に戻すためなので、次回の表示の設定は変えない。
let filesUnderOutline = false
let calendarUnderOutline = false
let timelineUnderOutline = false
let tasksUnderOutline = false
let tagsUnderOutline = false
function closeOutline() {
  const box = $('outline')
  if (box.hidden) return
  box.hidden = true
  if (calendarUnderOutline) {
    $('calendar').hidden = false
    drawCalendar()
  }
  if (timelineUnderOutline) {
    $('timeline').hidden = false
    timelineSide.shown()
  }
  if (tasksUnderOutline) {
    $('tasks-side').hidden = false
    refreshTaskSide()
  }
  if (tagsUnderOutline) {
    $('tags-side').hidden = false
    refreshTagSide()
  }
  if (filesUnderOutline) {
    $('files').hidden = false
    drawFiles()
  }
  calendarUnderOutline = false
  timelineUnderOutline = false
  tasksUnderOutline = false
  tagsUnderOutline = false
  filesUnderOutline = false
}

function toggleOutline() {
  const box = $('outline')
  if (box.hidden) {
    filesUnderOutline = !$('files').hidden
    calendarUnderOutline = !$('calendar').hidden
    timelineUnderOutline = !$('timeline').hidden
    tasksUnderOutline = !$('tasks-side').hidden
    tagsUnderOutline = !$('tags-side').hidden
    $('files').hidden = true
    $('calendar').hidden = true
    $('timeline').hidden = true
    $('tasks-side').hidden = true
    $('tags-side').hidden = true
    box.hidden = false
    // 閉じているあいだに増えた・減ったリンクも出すよう、開くたびに問い合わせる。
    outlineLinksFor = null
    renderOutline()
  } else {
    closeOutline()
  }
}

// 狭い幅では右の列が本文に重なる。ノートを開いたら、一覧もカレンダーも閉じる（次回の表示の設定は変えない）。
// 右の列（カレンダーとファイルの一覧、目次）の幅を、左の端をドラッグして変える。幅はブラウザが覚える。
const SIDE_MIN = 200
const SIDE_MAX = 640
const EDITOR_MIN = 320

function clampSideWidth(width) {
  const room = $('layout').getBoundingClientRect().width - EDITOR_MIN
  return Math.round(Math.max(SIDE_MIN, Math.min(SIDE_MAX, room, width)))
}

function applySideWidth() {
  const saved = storage.get('side-width', null)
  if (typeof saved === 'number') $('layout').style.setProperty('--side-width', `${clampSideWidth(saved)}px`)
  else $('layout').style.removeProperty('--side-width')
}

function setupSideResize() {
  const grip = $('side-resize')
  applySideWidth()
  window.addEventListener('resize', applySideWidth)
  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return
    event.preventDefault()
    grip.setPointerCapture(event.pointerId)
    document.body.classList.add('side-resizing')
    const right = $('layout').getBoundingClientRect().right
    let width = null
    const move = (e) => {
      width = clampSideWidth(right - e.clientX)
      $('layout').style.setProperty('--side-width', `${width}px`)
    }
    const end = () => {
      grip.removeEventListener('pointermove', move)
      grip.removeEventListener('pointerup', end)
      grip.removeEventListener('pointercancel', end)
      document.body.classList.remove('side-resizing')
      if (width !== null) storage.set('side-width', width)
    }
    grip.addEventListener('pointermove', move)
    grip.addEventListener('pointerup', end)
    grip.addEventListener('pointercancel', end)
  })
  grip.addEventListener('dblclick', () => {
    storage.remove('side-width')
    applySideWidth()
  })
}

function closeSideIfNarrow() {
  if (!isNarrow()) return
  $('calendar').hidden = true
  $('timeline').hidden = true
  $('tasks-side').hidden = true
  $('tags-side').hidden = true
  $('files').hidden = true
}

// 一覧もカレンダーもタスクもタグも隠れたら、右の列ごと隠す。欄を出し隠ししたら、欄の境目と高さの割合も合わせ直す。
function syncSide() {
  $('side').hidden = $('calendar').hidden && $('timeline').hidden && $('tasks-side').hidden && $('tags-side').hidden && $('files').hidden
  applyPanelSplit()
}

// ---- 右の列の欄の境目（0.1.5 M3） ----
// タスク・タグ・ファイルの一覧の間の境目をドラッグして、欄の高さを変える。カレンダーは変えない。
// 0.1.7 から時間割の下の境目も動かせる。時間割を広げるときは、下の欄を近い順にいちばん小さい高さ（タスクとタグの欄は見出しだけ、ファイルの一覧は1行）まで押し縮める（本人「時間割は広げるようにしたいです。縦に広げる。他のものを閉じてでも開きたい人はいるはず。」、A-004 log-018）。
// 覚えるのは欄どうしの割合で、Vault ごとにブラウザーの保存領域に置く（side-split:<Vault>）。計算は side-split.mjs。
// 覚えた割合がないときは何も足さず、欄の高さは今までどおり style.css の決め方で決まる。
const PANEL_IDS = { timeline: 'timeline', tasks: 'tasks-side', tags: 'tags-side', files: 'files' }
// 欄の名前（境目の読み上げ）→ 文字の表のキー。
const PANEL_NAMES = { timeline: 'main.panel.timeline', tasks: 'main.panel.tasks', tags: 'main.panel.tags', files: 'main.panel.files' }
const SPLIT_STEP = 24

const splitKey = () => `side-split:${vaultName}`
const panelShown = (key) => !$(PANEL_IDS[key]).hidden
const savedSplit = () => (vaultName ? parseSplit(storage.get(splitKey(), null)) : null)

function setPanelShares(shares) {
  $('side-panels').classList.toggle('panels-sized', Boolean(shares))
  for (const key of SPLIT_PANELS) {
    const el = $(PANEL_IDS[key])
    const shared = Boolean(shares) && shares[key] !== undefined
    if (shared) el.style.setProperty('--share', String(shares[key] * 1000))
    else el.style.removeProperty('--share')
    // 時間割は、割合を当てたときだけ割合で高さを決める（style.css の .panel-shared）。
    el.classList.toggle('panel-shared', shared)
  }
}

// 境目の上と下の欄（出ている欄のうち、すぐ上とすぐ下）。どちらかがなければ null。
function splitPair(grip) {
  const keyOf = (el) => SPLIT_PANELS.find((key) => PANEL_IDS[key] === el.id)
  let up = grip.previousElementSibling
  while (up && !(keyOf(up) && !up.hidden)) up = up.previousElementSibling
  let down = grip.nextElementSibling
  while (down && !(keyOf(down) && !down.hidden)) down = down.nextElementSibling
  return up && down ? { upper: keyOf(up), lower: keyOf(down) } : null
}

// 出ている欄に合わせて、境目を出し隠しし、覚えた割合で高さを決める。
function applyPanelSplit() {
  const visible = SPLIT_PANELS.filter(panelShown)
  for (const grip of document.querySelectorAll('#side-panels > .panel-split')) {
    const pair = splitPair(grip)
    // つまみの上の欄（時間割・タスクの欄・タグの欄）が出ていて、その下にも出ている欄があるときだけ出す。
    const show = Boolean(pair) && pair.upper === grip.dataset.split
    if (grip.hidden !== !show) grip.hidden = !show
    if (show) grip.setAttribute('aria-label', t('main.panel.divider', { upper: t(PANEL_NAMES[pair.upper]), lower: t(PANEL_NAMES[pair.lower]) }))
  }
  setPanelShares(sharesFor(savedSplit(), visible))
  scheduleSplitValues()
}

// skip：測らない欄（割合に入れない欄）。
function measurePanels(skip = null) {
  const sizes = {}
  const fixed = {}
  const mins = {}
  for (const key of SPLIT_PANELS) {
    if (!panelShown(key) || key === skip) continue
    const el = $(PANEL_IDS[key])
    const style = getComputedStyle(el)
    sizes[key] = el.getBoundingClientRect().height
    fixed[key] = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, name) => sum + (parseFloat(style[name]) || 0), 0)
    mins[key] = parseFloat(style.minHeight) || 0
  }
  return { sizes, fixed, mins }
}

// 読み上げの値（aria-valuenow・valuemin・valuemax）を、出ている全部の境目で今の高さに合わせる。単位は、上下2つの欄の合計に対する
// 上の欄の割合（%。時間割の境目は、時間割と下の欄全部の合計に対する割合）。min・max は、実際に動かせる範囲（どちらの欄も見出しだけの高さまで）。
function splitMins() {
  const box = $('side-panels')
  const sized = box.classList.contains('panels-sized')
  // 動かすときの最小（覚えた割合の決め方の min-height）を読む。切り替えて読むだけで、描き直す前に戻す。
  if (!sized) box.classList.add('panels-sized')
  const mins = Object.fromEntries(SPLIT_PANELS.filter(panelShown).map((key) => [key, parseFloat(getComputedStyle($(PANEL_IDS[key])).minHeight) || 0]))
  if (!sized) box.classList.remove('panels-sized')
  return mins
}

function updateSplitValues() {
  const grips = [...document.querySelectorAll('#side-panels > .panel-split')].filter((grip) => !grip.hidden)
  if (grips.length === 0) return
  const mins = splitMins()
  const order = SPLIT_PANELS.filter(panelShown)
  const sizes = Object.fromEntries(order.map((key) => [key, $(PANEL_IDS[key]).getBoundingClientRect().height]))
  for (const grip of grips) {
    const pair = splitPair(grip)
    if (!pair) continue
    // 時間割の境目は、時間割と下の欄全部の合計に対する割合（下の欄を順に押し縮めるため。splitRange）。
    const range = splitRange(sizes, mins, order, pair.upper, pair.lower)
    if (!range) continue
    grip.setAttribute('aria-valuenow', String(range.now))
    grip.setAttribute('aria-valuemin', String(range.min))
    grip.setAttribute('aria-valuemax', String(range.max))
  }
}

// 高さが変わったあとに1回だけ合わせる（続けて呼ばれても、次に描くときに1回）。
let splitValuesFrame = 0
function scheduleSplitValues() {
  if (splitValuesFrame) return
  splitValuesFrame = requestAnimationFrame(() => {
    splitValuesFrame = 0
    updateSplitValues()
  })
}

// 動かし始め：今の高さをそのまま割合にして、覚えた割合の決め方に切り替える（見た目は変わらない）。
// 最小の高さは、切り替えたあとの min-height（見出しだけの高さ）を読む。
function beginPanelSplit(grip) {
  const pair = splitPair(grip)
  if (!pair) return null
  // 時間割の割合をまだ覚えていないときは、ほかの境目を動かしても時間割は割合に入れない（時間割は今までどおりの高さのまま。sharesFor と同じ決まり）。
  const skip = pair.upper !== 'timeline' && !(savedSplit()?.timeline > 0) ? 'timeline' : null
  const start = measurePanels(skip)
  // 今までどおりの決め方では、タスクとタグの欄は中身より大きくならないので、ファイルの一覧を隠していると、
  // 欄の下が空いていることがある。覚えた割合の決め方では欄が下まで広がるので、空いている分をいちばん下の欄に足してから
  // 割合にする（足さないと、押した瞬間に欄が広がり、つまみがポインターから離れる）。
  const box = $('side-panels')
  const used = [...box.children].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0)
  const gap = box.clientHeight - used
  const last = SPLIT_PANELS.filter((key) => key in start.sizes).at(-1)
  if (gap > 0.5 && last) start.sizes[last] += gap
  setPanelShares(sharesFromSizes(start.sizes, start.fixed))
  const { mins } = measurePanels(skip)
  return { pair, sizes: start.sizes, fixed: start.fixed, mins }
}

// delta 動かしたあとの割合。上の欄の高さが変わらない（最小で止まっている）ときは null。
// 時間割の下の境目は、下の欄を近い順に押し縮める（dragCascade）。ほかの境目は、上下の2つの欄だけを入れ替える（dragPair）。
function movePanelSplit(drag, delta) {
  const sizes = drag.pair.upper === 'timeline'
    ? dragCascade(drag.sizes, drag.mins, Object.keys(drag.sizes), 'timeline', delta)
    : dragPair(drag.sizes, drag.mins, drag.pair.upper, drag.pair.lower, delta)
  const shares = sharesFromSizes(sizes, drag.fixed)
  if (shares) setPanelShares(shares)
  return Math.abs(sizes[drag.pair.upper] - drag.sizes[drag.pair.upper]) > 0.5 ? shares : null
}

function savePanelSplit(shares) {
  if (!shares || !vaultName) return
  storage.set(splitKey(), mergeSplit(savedSplit(), shares))
}

// ドラッグを始めるのは、押してからこれだけ動いたとき（それより小さい動きはクリックとして扱い、高さを覚えない）。
const SPLIT_DRAG_START = 4

function setupPanelSplit() {
  for (const grip of document.querySelectorAll('#side-panels > .panel-split')) {
    grip.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !splitPair(grip)) return
      event.preventDefault()
      grip.setPointerCapture(event.pointerId)
      const y0 = event.clientY
      let drag = null
      let shares = null
      let done = false
      const samePair = () => {
        const pair = splitPair(grip)
        return !grip.hidden && pair && pair.upper === drag.pair.upper && pair.lower === drag.pair.lower
      }
      // 終わり（離した・取り消された・ポインターを失った）。動かしていて、上下の欄の組み合わせが変わっていなければ覚える。
      // 途中で欄を出し隠しして組み合わせが変わったときは、覚えずに、覚えていた高さに戻す。
      const finish = () => {
        if (done) return
        done = true
        grip.removeEventListener('pointermove', move)
        grip.removeEventListener('pointerup', finish)
        grip.removeEventListener('pointercancel', finish)
        grip.removeEventListener('lostpointercapture', finish)
        if (grip.hasPointerCapture?.(event.pointerId)) grip.releasePointerCapture(event.pointerId)
        grip.classList.remove('dragging')
        document.body.classList.remove('panel-resizing')
        if (drag && shares && samePair()) savePanelSplit(shares)
        applyPanelSplit()
        updateSplitValues()
      }
      const move = (e) => {
        const delta = e.clientY - y0
        if (!drag) {
          if (Math.abs(delta) < SPLIT_DRAG_START) return
          drag = beginPanelSplit(grip)
          if (!drag) return finish()
          grip.classList.add('dragging')
          document.body.classList.add('panel-resizing')
        }
        if (!samePair()) {
          shares = null
          return finish()
        }
        // 少し動かして元の場所に戻したときは null（覚えない）。
        shares = movePanelSplit(drag, delta)
      }
      grip.addEventListener('pointermove', move)
      grip.addEventListener('pointerup', finish)
      grip.addEventListener('pointercancel', finish)
      grip.addEventListener('lostpointercapture', finish)
    })
    // つまみにフォーカスして上下の矢印で動かす（Shift を押しながらなら大きく）。高さが変わらない（最小で止まっている）ときは覚えない。
    grip.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      event.preventDefault()
      event.stopPropagation()
      const drag = beginPanelSplit(grip)
      if (!drag) return
      const step = (event.shiftKey ? 4 : 1) * SPLIT_STEP
      savePanelSplit(movePanelSplit(drag, event.key === 'ArrowUp' ? -step : step))
      applyPanelSplit()
      updateSplitValues()
    })
    grip.addEventListener('focus', () => updateSplitValues())
    // ダブルクリックで、覚えた割合を消して今までどおりの高さに戻す（全部の境目）。
    grip.addEventListener('dblclick', () => {
      if (vaultName) storage.remove(splitKey())
      applyPanelSplit()
      updateSplitValues()
    })
  }
  window.addEventListener('resize', scheduleSplitValues)
}
new MutationObserver(syncSide).observe($('calendar'), { attributes: true, attributeFilter: ['hidden'] })
new MutationObserver(syncSide).observe($('timeline'), { attributes: true, attributeFilter: ['hidden'] })
new MutationObserver(syncSide).observe($('tasks-side'), { attributes: true, attributeFilter: ['hidden'] })
// タグの欄を隠したら（どの道で隠しても）、loading の間の読み直しの予約も消す。
new MutationObserver(() => {
  syncSide()
  if ($('tags-side').hidden) tagSide.stop()
}).observe($('tags-side'), { attributes: true, attributeFilter: ['hidden'] })
new MutationObserver(syncSide).observe($('files'), { attributes: true, attributeFilter: ['hidden'] })
watchPanelToggles($)
// 右の列をまとめて隠したかどうかは、次に開いたときのために覚える。
const sideColumn = createSideColumn($, {
  body: document.body,
  off: storage.get('side-off', false) === true,
  emptyHint: t('main.side.empty'),
  onChange: (off) => {
    panelMemory.set('side-off', off)
    syncChatSide()
  },
})

function jumpTo(pos) {
  view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 20 }) })
}

// 見出しの位置まで見せるだけで、カーソルは動かさない（開いた直後の印も外さないので、先頭の見出しの # も出ない）。
function jumpToAnchor(anchor) {
  if (!anchor) return
  const heading = findHeading(headingsOf(view.state), anchor)
  if (heading) jumpTo(heading.from)
}

const RECONNECT_MS = 3000

function connectEvents(path) {
  events?.close()
  events = new EventSource(`/api/events?path=${encodeURIComponent(path)}&root=${rootId}${accessToken ? `&t=${accessToken}` : ''}`)
  // 別のVaultのサーバーに断られると再接続されないので、断られたのかを確かめる。
  events.onerror = async () => {
    connectionWatch?.poke()
    try {
      const { ok } = await request('/api/health')
      // ファイルが消えている間につながり直すと断られ、自動では再接続されない。
      if (ok && events?.readyState === EventSource.CLOSED) {
        setTimeout(() => {
          if (path === currentPath && events?.readyState === EventSource.CLOSED) connectEvents(path)
        }, RECONNECT_MS)
      }
    } catch {
      // サーバーが止まっている間は、ブラウザが自動でつなぎ直す。
    }
  }
  const receive = (note) => {
    if (saver && note.editable) saver.applyExternal(note.text, note.hash)
    else if (saver) saver.blocked()
    else docAdapter.set(note.text)
  }
  events.addEventListener('changed', (event) => receive(JSON.parse(event.data)))
  events.addEventListener('removed', () => saver?.removed())
  // つながるまでの間やつながり直すまでの間の変更は知らせが来ないので、読み直して確かめる。
  events.onopen = async () => {
    if (path !== currentPath) return
    try {
      const note = await api.read(path)
      if (path === currentPath) receive(note)
    } catch (error) {
      if (error.status === 404) saver?.removed()
    }
    if (['offline', 'save-failed'].includes($('status').dataset.state)) saver?.save()
  }
}

const docAdapter = {
  get: () => view.state.doc.toString(),
  set(text) {
    const change = minimalChange(view.state.doc.toString(), text)
    if (!change) return
    view.dispatch({ changes: change, annotations: [external.of(true), Transaction.addToHistory.of(false)] })
  },
  // 表のマスやノートの情報の欄を編集している間も、外からの変更で入力中の内容が消えないよう待つ。
  composing: () => view.composing || view.compositionStarted || Boolean(document.activeElement?.closest?.('.cm-cell-editing, .cm-props')),
  // 変換の途中の文字は保存しない。マスの編集中でも、本文に書き戻した分は保存してよい。
  holdSave: () => view.composing || view.compositionStarted,
}

// 編集中のマスや入力欄は、外へ出たときに本文へ書き戻される。
function commitOpenField() {
  const field = document.activeElement
  if (field?.closest?.('.cm-cell-editing, .cm-props')) field.blur()
}

let openRequest = 0

// focus：新しく作ったノートのときだけ true。本文にフォーカスを入れて、すぐ打てるようにする。
// 既にあるノートは入れない。開いた直後のキーが本文に届くと、隠れた記号の前後で打った文字が見た目と違う所に入るため（見出しの # が消えるなど）。
// push：true ならブラウザーの履歴に積む。'replace' なら今の履歴を置き換える（削除したあとに戻ったとき）。false なら履歴は変えない。
// 開いている途中の openNote の数（右の枠で消したと左が知ったときに、本人がもう別のノートを開きにいっているかを見る）。
let openingCount = 0
// ノートがあるか。ない（404）ときだけ false。読めないなどほかの失敗は true にして、今までどおり開く処理に任せる。
async function noteExists(path) {
  return api.read(path).then(
    () => true,
    (error) => error.status !== 404,
  )
}

async function openNote(path, options) {
  openingCount += 1
  try {
    return await openNoteNow(path, options)
  } finally {
    openingCount -= 1
  }
}

// trail：開いたノートの順番（noteTrail）の扱い（0.1.5 N3、設計3-2・3-3）。'push' は末尾に足す（今まで）、
// 'back' は上の帯の「戻る」で開いたとき（戻り先の所で切る）、'pop' はブラウザーの「戻る」「進む」で開いたとき（trailAfterPop）。
// missing：'skip' なら、ノートがない（404）ときに「新しく作りますか」と聞かずに、何も開かずに戻る（「戻る」で、エディターの外で消したノートを飛ばすため）。
async function openNoteNow(path, { push = true, anchor = '', startMode = 'live', focus = false, trail = 'push', missing = 'ask' } = {}) {
  openRequest += 1
  const thisRequest = openRequest
  let note
  try {
    note = await api.read(path)
  } catch (error) {
    if (error.status === 404 && missing === 'skip') return
    if (error.status === 404 && (await askConfirm(t('main.open.askCreate', { path }), t('main.create')))) {
      const created = await request(noteUrl(path), { method: 'POST', body: JSON.stringify({ text: '' }) })
      if (created.ok) {
        await refreshNotes()
        return openNote(path, { push, anchor, startMode: 'live', focus: true, trail })
      }
      showMessage(t('main.cantCreate'))
      return
    }
    if (error.status === 400) showMessage(t('main.cantOpenFile'))
    return
  }
  // 続けて開いたときは、最後に頼まれたノートを開く。
  if (thisRequest !== openRequest) return
  commitOpenField()
  await saver?.flush()
  if (thisRequest !== openRequest) return
  saver?.close()
  saver = null
  currentPath = path
  if (trail === 'back') noteTrail = trailAfterReturn(noteTrail, path)
  else if (trail === 'pop') noteTrail = trailAfterPop(noteTrail, path)
  else noteTrail = pushTrail(noteTrail, path)
  // 右の枠でゴミ箱へ移したノートの代わりに別のノートを開いたので、右の枠を閉じても読み込み直さない。
  reloadAfterSplit = false
  lastTask = null
  madeTasks = []
  hideTaskNotice()
  // 右の枠では、カレンダーとファイルの一覧を使わない（左の一覧の開閉の記録も書き換えない）。
  if (PANE !== 'right') renderCalendar()
  sourceOnly = note.sourceOnly
  editable = note.editable
  const nextMode = sourceOnly ? 'source' : noteMode(startMode)
  mode = nextMode
  // YAMLの中にカーソルを置くと文字で見えてしまうので、本文の先頭から始める。本文の行がないときは閉じの --- のすぐあと（modes.mjs の partCursor と同じ）。
  tableWidthCache.set(tableWidthKey(path), Array.isArray(note.tableWidths) ? note.tableWidths : [])
  let state = EditorState.create({ doc: note.text, extensions: extensionsFor(path, editable) })
  const front = frontmatterEnd(state.doc)
  if (front !== null) state = state.update({ selection: { anchor: Math.min(front + 1, state.doc.length) }, annotations: Transaction.addToHistory.of(false) }).state
  // 本文の最初の行が見出しの # や箇条書きの - などで始まるなら、その記号のあとから始める（開いた直後は記号を隠すので、見た目の位置にそろえる）。
  const start = typingStart(state, state.selection.main.head)
  if (start !== state.selection.main.head) state = state.update({ selection: { anchor: start }, annotations: Transaction.addToHistory.of(false) }).state
  // 開いた回を数える。クリックのあとで印を外す処理が、次に開いたノートの印を外さないように使う。
  openRound += 1
  if (view) view.setState(state)
  else view = new EditorView({ state, parent: $('editor') })
  $('start')?.remove()
  // 開いた直後は、カーソルが先頭にあっても記号を出さない（本人が本文をクリックするまで。マウス以外で本文にフォーカスが入ったときも外す）。
  view.dispatch({ effects: setCursorQuiet.of(true) })
  applyMode(nextMode)
  // タスクのノートは、開いたらすぐステータスや期日を直せるように、プロパティ欄を開いておく。
  if (isTaskNote(note.text)) view.dispatch({ effects: togglePropsPanel.of(true) })
  // タスクのノートなら「関連」の欄を出す（一覧はもう持っているものですぐ出し、リンクは問い合わせる。N2b）。
  refreshRelated().catch(() => {})
  renderCrumbs(path)
  // 日のノートか、「今日」のブロックがあれば、その日の目標と仕事を読む。
  if (polarisOn) refreshPolaris().catch(() => {})
  $('copy-path').disabled = false
  document.title = path.split('/').at(-1).replace(/\.md$/i, '')
  if (push) pushNoteUrl(path, anchor, { replace: push === 'replace' })
  rememberRecent(path)
  const banner = $('banner')
  banner.hidden = true
  currentReason = editable ? null : note.reason
  let restored = false
  if (editable) {
    saver = createSaver({ doc: docAdapter, api, path, baseText: note.text, baseHash: note.hash, onStatus: ({ state: s, ...d }) => setStatus(s, d), drafts })
    setStatus('saved')
    // 右の枠が閉じていて左の一時保存がなければ、右の枠に残った一時保存を左で戻す。
    const picked = pickDraft({
      pane: PANE,
      left: storage.get(draftKey(vaultName, path, 'left')),
      right: storage.get(draftKey(vaultName, path, 'right')),
      rightOpen,
    })
    // 右の一時保存を左へ移すときは、先に左に書いてから右を消す。どちらにも残っていない間を作らない。
    if (picked.removeRight) {
      drafts.set(path, picked.draft)
      storage.remove(draftKey(vaultName, path, 'right'))
    }
    restored = saver.restoreDraft(picked.draft)
  } else {
    setStatus('readonly')
    banner.hidden = false
    banner.textContent = reasonBanner(note.reason)
  }
  if (sourceOnly && editable) {
    banner.hidden = false
    banner.textContent = t('main.sourceOnly')
  }
  connectEvents(path)
  restoreFolds(path)
  renderOutline()
  if (PANE !== 'right') revealInFiles(path)
  jumpToAnchor(anchor)
  sendState()
  if (PANE === 'right') postOpened()
  syncBackButton()
  // エディターの外で作ったばかりのノートは、一覧にまだない。そのままだと「戻る」がこのノートを戻り先とみなさないので、
  // 一覧を読み直す（待たない。読み終わると refreshNotes が「戻る」を押せるかを決め直す）。
  if (!known?.has(normalizeKey(path))) refreshNotes().catch(() => {})
  // 既にあるノートでは、本文をクリックしてから書き始める。view は使い回すので、前のノートで本文（や表のマスなど）にフォーカスがあると、
  // そのまま残って開いた直後のキーが届く。残っていたら外す（リンクを押したとき、「探す」を閉じたとき、戻るボタンなど）。
  if (focus) view.focus()
  else if ($('editor').contains(document.activeElement)) document.activeElement.blur()
  if (restored && saver.isStopped() !== 'conflict') {
    showMessage(t('main.restoredDraft'))
  }
  return undefined
}

// replace：今の履歴を置き換える（削除したあとに戻ったとき。ブラウザーの「戻る」でゴミ箱のノートへ行き、「新しく作りますか」と聞かれるのを減らす）。
function pushNoteUrl(path, anchor, { replace = false } = {}) {
  const url = `/?note=${encodeURIComponent(path)}${anchor ? `#${encodeURIComponent(anchor)}` : ''}`
  // 右の枠で開いたノートを、ブラウザの「戻る」の履歴に積まない。
  // アドレスは /?pane=right のままにする。?note= に変えると、右の枠を読み込み直したときに左として開いてしまう。
  if (PANE === 'right') window.history.replaceState({ path }, '', '/?pane=right')
  else if (replace) window.history.replaceState({ path }, '', url)
  else window.history.pushState({ path }, '', url)
}

// タスクのノート（fromPath）をゴミ箱へ移したあと、この枠で前に開いていたノートへ戻る（0.1.5 J、設計9）。
// gone：一緒にゴミ箱へ移したノート。前のノートがなければ fallback（リンク元のノート）を開く。
// 開けたら true。どれも開けなければ（ない・読めない・「新しく作りますか」でやめた）false で、呼んだ側が今までどおりに片付ける。
// start：ゴミ箱へ移し始める前の openRequest（呼んだ側が trashTaskNotes の前に覚えて渡す）。そのあと本人が別のノートを開いたら、
// 戻り先を開くのをやめる（本人の操作を上書きしない。右の枠の askLeftToSave の待ちや trash の通信の間に押したときも）。
async function openAfterTrash(fromPath, gone, fallback = null, start = openRequest) {
  const goneAll = [fromPath, ...(Array.isArray(gone) ? gone : [])]
  // 本人がもう別のノートを開き終えていれば、何も開かない。
  if (!stillOnGone(currentPath, goneAll)) return true
  // 移したノートを一覧から外してから選ぶ（もうないノートへ戻って「新しく作りますか」と聞かれないように）。
  await refreshNotes().catch(() => {})
  const before = noteTrail
  const tries = returnCandidates(before, { gone: goneAll, exists: (path) => Boolean(known?.has(normalizeKey(path))), fallback })
  // 開けなかったときは、openNote は今のノートを開いたままにする。別のノートが開けたら、そこで終える。
  const { opened, target } = await openReturn(tries, {
    fromPath,
    start,
    open: (next) => openNote(next.path, { push: 'replace' }),
    request: () => openRequest,
    current: () => currentPath,
  })
  // 前のノートへ戻れたら、開く前の順番を戻り先の所で切る（リンク元のノートを開いたときは、そのまま末尾に足したまま）。
  if (target && target.index !== null && currentPath && pathKey(currentPath) === pathKey(target.path)) noteTrail = trailAfterReturn(before, target.path)
  // 打ち切ったのに、消したノートが開いたまま（本人の押したノートがまだ開いていない・開けなかった）なら、打てないようにする。
  // 本人の押したノートが開けば、openNote が作り直すので元に戻る。
  if (opened && !target && stillOnGone(currentPath, goneAll)) lockGoneNote()
  syncBackButton()
  return opened
}

// この枠で、上の帯の「戻る」で戻れるノート（0.1.5 N3）。今のノートと、一覧にないノートを飛ばす。
function backTries() {
  return backCandidates(noteTrail, { current: currentPath, exists: (path) => Boolean(known?.has(normalizeKey(path))) })
}

// 「戻る」を押せるか。戻れるノートがなければ薄くする。
function syncBackButton() {
  const button = $('go-back')
  if (button) button.disabled = backTries().length === 0
}

// 上の帯の「戻る」（0.1.5 N3、設計3-2）。この枠で開いたノートの順番を1つさかのぼり、さかのぼった分は順番から外す（openNoteNow の trail: 'back'）。
// 一覧を読み直してから選ぶ（エディターの外で消したノートを候補にしない）。開けなかった候補（読めない・読み直しのあとに消えた）は飛ばす。
// 押している間にもう一度押したときは、何もしない（1回目が開き終わる前に、古い「今のノート」で2回目の候補を選ばないため）。
// ほかのノートを開いている途中に押したときも、何もしない（削除の戻りと同じく start を -1 にする。開き終わったノートを「戻る」が上書きしたり、
// 押した時のノートを開き直したのを「開けなかった」とみなして2つ前へ飛んだりしないため）。
let backRunning = false
async function goBack() {
  if (backRunning) return
  // ほかのノートを開いている途中に押したときは、押したことが伝わるよう、短い知らせを出して何もしない。
  if (openingCount > 0) {
    hint(t('main.opening'))
    return
  }
  backRunning = true
  let opened = true
  try {
    ;({ opened } = await runBack({
      start: openingCount > 0 ? -1 : openRequest,
      from: currentPath,
      refresh: () => refreshNotes(),
      candidates: backTries,
      open: (next) => openNote(next.path, { push: 'replace', trail: 'back', missing: 'skip' }),
      request: () => openRequest,
      current: () => currentPath,
    }))
  } finally {
    backRunning = false
    syncBackButton()
  }
  if (opened) return
  showMessage(t('main.noBack'))
  // 一覧にはあっても開けなかった（読めない、サーバーの一覧が古い）ときも薄くする。次に開いたときや一覧を読み直したときに決め直す。
  if ($('go-back')) $('go-back').disabled = true
}

// ゴミ箱へ移したノートが開いたままのとき、保存を止めて打てないようにする（打った文字が黙って消えないように）。
// 止める前に打った分は、saver.close() が一時保存に残す。
function lockGoneNote() {
  saver?.close()
  saver = null
  editable = false
  view?.dispatch({ effects: [editableSlot.reconfigure(editableExtensions(false)), setNoteBusy.of(true)] })
  const banner = $('banner')
  banner.hidden = false
  banner.textContent = t('main.trashedHere')
}

// 最近開いたノートは、サーバーの Vault 別フォルダーに覚える（server/recent.mjs。アプリを開き直しても残るように）。
// 手元の写しはすぐ書き換え、サーバーへは待たずに送る。送れなくてもノートを開く邪魔はしない。20件はサーバーの RECENT_MAX と同じ。
let recentNotes = []
function rememberRecent(path) {
  recentNotes = [path, ...recentNotes.filter((item) => item !== path)].slice(0, 20)
  request('/api/recent', { method: 'POST', body: JSON.stringify({ path }) }).catch(() => {})
}

async function loadRecent() {
  try {
    const result = await request('/api/recent')
    if (result.ok && Array.isArray(result.data?.notes)) recentNotes = result.data.notes
  } catch {
    // サーバーが止まっている間は、手元の写しのまま。
  }
}

// 何も開いていないときの画面（start.mjs）。空のエディターの上に重ねて出し、ノートを開いたら消す。
// 一覧が変わったときだけ描き直す（60秒ごとの読み直しで、ボタンのフォーカスが外れないように）。
function renderStart() {
  const old = $('start')
  if (currentPath) {
    old?.remove()
    return
  }
  const items = startItems(recentNotes, notes)
  const key = JSON.stringify(items)
  if (old?.dataset.items === key) return
  const box = buildStart(document, {
    items,
    labels: {
      newNote: t('html.new-note.label'),
      find: t('html.open-note.label'),
      guide: keyLabel(t('main.start.guide')),
      recent: t('main.start.recent'),
    },
    onNew: () => newNoteFromButton(),
    onFind: () => openSwitcher(),
    onOpen: (path, event) => openIn(targetPane({ meta: event.metaKey || event.ctrlKey, from: 'sidebar', active: activePane() }), path),
  })
  box.id = 'start'
  box.dataset.items = key
  fillIcons(box)
  if (old) old.replaceWith(box)
  else $('editor').append(box)
}

// propLink：プロパティ欄の goal・parent のリンク（widgets.mjs の propLinkBox の data-prop-link）。開く前にノートがあるかを確かめ、
// なければ「新しく作りますか」と聞かずに「このノートは見つかりません」と知らせるだけにする（N1、設計1-3）。
// 空のノートを作ると、タスクが空のノートにつながって「リンクが外れたタスク」に出なくなるため。Cmd を押しながら押したときも同じ。
async function openHref(href, newTab, { propLink = false } = {}) {
  if (isExternal(href)) {
    if (/^https?:|^mailto:/i.test(href)) window.open(href, '_blank', 'noopener')
    return
  }
  const target = resolveHref(currentPath, href)
  if (!target) {
    showMessage(t('main.outsideVault'))
    return
  }
  if (target.path === currentPath) {
    jumpToAnchor(target.anchor)
    return
  }
  if (!target.path.toLowerCase().endsWith('.md')) {
    if (/\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(target.path)) {
      window.open(fileUrl(target.path), '_blank', 'noopener')
    } else {
      showMessage(t('main.cantOpenInEditor', { path: target.path }))
    }
    return
  }
  let focus = false
  if (!propLink && polarisOn && !polarisStopped && !known?.has(normalizeKey(target.path))) {
    const made = await periodLinkNote(target.path)
    if (!made) return
    target.path = made.path
    focus = made.created
  }
  if (propLink && !(await noteExists(target.path))) {
    showMessage(t('main.noteNotFound'))
    return
  }
  if (newTab && PANE === 'right') {
    toLeft({ type: MSG.OPEN, path: target.path, anchor: target.anchor })
    return
  }
  // Cmd+クリックは、ブラウザの別のタブではなく、反対側（右）の枠で開く。
  if (newTab) {
    openIn(targetPane({ meta: true, from: 'left', active: activePane() }), target.path, { anchor: target.anchor, focus })
    return
  }
  openNote(target.path, { anchor: target.anchor, focus })
}

// Polaris Planner と連動しているとき、本文の期間リンク（[[2027-W05]] など）で、まだないノート path を開く前に、カレンダーから作るのと同じ場所と型で作る。
// 返り値は開くノート { path, created }。期間のリンクでなければ path のまま。作らなければ null。
async function periodLinkNote(path) {
  clearLinkedNotice()
  const link = periodLinkName(path, defaultNoteDir(currentPath, noteFolders(notes)))
  const post = (extra) => request('/api/polaris/note', { method: 'POST', body: JSON.stringify({ link, today: todayText(), now: nowText(), ...extra }) })
  try {
    const seen = await post({ dryRun: true })
    if (seen.ok && seen.data.name === null) return { path, created: false }
    if (seen.ok && seen.data.path) return { path: seen.data.path, created: false }
    if (!seen.ok && seen.data?.error !== 'polaris') throw new Error('refused')
    const name = seen.data.name ?? link
    if (!seen.ok && (await askLinked(name, seen.data, PANE)) !== 'make') return null
    if (seen.ok && !(await askConfirm(t('main.periodic.askCreate', { name }), t('main.create')))) return null
    if (!(await savePlans())) {
      showMessage(t('polaris.make.unsaved'))
      return null
    }
    const { ok, data } = await post(seen.ok ? {} : { anyway: true })
    if (!ok) {
      if (data?.error !== 'polaris') throw new Error('refused')
      await askLinked(name, data, PANE)
      return null
    }
    await polarisWrote()
    return data
  } catch {
    showMessage(t('main.cantCreate'))
    return null
  }
}

// 左右どちらかの枠でノートを開く。右に開くときは、分けていなければ先に分ける。
async function openIn(pane, path, { anchor = '', startMode = 'live', focus = false } = {}) {
  // 狭い画面では分けないので、左で開く。
  if (pane !== 'right' || !split || isNarrow()) return openNote(path, { anchor, startMode, focus })
  if (!split.isOpen()) {
    // 右の枠の準備ができたら開いてもらう（READY のところで送る）。
    rightWant = { path, anchor, startMode, focus }
    await openSplit()
    return undefined
  }
  split.post({ type: MSG.OPEN, path, anchor, startMode, focus })
  return undefined
}

// タグの一覧（# の補完の候補。GET /api/tags の tags）。refreshNotes と同じきっかけで読み直す（右の枠も同じ）。
// 答えに loading: true が付いているあいだ（サーバーがまだ全部のノートを読み終えていない）は、TAGS_RETRY_MS ごとに読み直し、
// loading が消えたら止める。読み直しの途中に呼ばれたら、重ねて問い合わせずに印を付け、終わったあとにもう1回読む
// （途中の問い合わせが、そのきっかけより前の一覧を返していることがあるため）。断られたとき・読めなかったときは、loading の読み直しを止める。
let tagList = []
// 先頭のプロパティの別名（GET /api/tags の aliases。[[ の候補と「探す」の画面が使う。0.1.13）。
let aliasList = []
let tagsTimer = null
let tagsReading = false
let tagsAgain = false
const TAGS_RETRY_MS = 400

async function refreshTags() {
  if (tagsReading) {
    tagsAgain = true
    return
  }
  clearTimeout(tagsTimer)
  tagsTimer = null
  tagsReading = true
  let again = false
  try {
    const result = await request('/api/tags')
    if (!result.ok || !Array.isArray(result.data?.tags)) return
    tagList = result.data.tags
    if (Array.isArray(result.data.aliases)) aliasList = result.data.aliases
    again = result.data.loading === true
  } catch {
    // 読めなかったときは、前の一覧のまま。次のきっかけで読み直す。
  } finally {
    tagsReading = false
    if (tagsAgain) {
      tagsAgain = false
      refreshTags()
    } else if (again) tagsTimer = setTimeout(() => refreshTags(), TAGS_RETRY_MS)
  }
}

// [[ノート# の候補に出す、別のノートの見出し（0.1.13）。保存した中身から拾い、NOTE_HEADINGS_FRESH_MS の間は覚えたものを使う
// （打つたびに読み直さないため）。読めなければ null（候補を出さない）。
const NOTE_HEADINGS_FRESH_MS = 5000
const noteHeadingsSaved = new Map()
async function noteHeadings(path) {
  const got = noteHeadingsSaved.get(path)
  if (got && Date.now() - got.at < NOTE_HEADINGS_FRESH_MS) return got.list
  try {
    const data = await api.read(path)
    const list = sectionsOf(data?.text ?? '').map(({ level, text }) => ({ level, text }))
    noteHeadingsSaved.set(path, { at: Date.now(), list })
    return list
  } catch {
    return null
  }
}

async function refreshNotes() {
  refreshTags()
  const result = await request('/api/notes')
  if (!result.ok) return
  notes = result.data.notes
  allNotes = result.data.known
  folders = result.data.folders ?? []
  $('files-notice').hidden = !result.data.truncated
  const changed = JSON.stringify([result.data.notes, folders]) !== filesRendered
  known = new Set(result.data.known.map(normalizeKey))
  assets = new Set((result.data.assets ?? []).map(normalizeKey))
  // Obsidian で貼った画像のように、エディターの外で足された画像を、開いたままのノートでも出す（一覧は60秒ごとにも読み直す）。
  const nextAssetsText = (result.data.assets ?? []).join('\n')
  const assetsChanged = nextAssetsText !== assetsText
  assetsText = nextAssetsText
  notesTruncated = result.data.truncated === true
  // 変わっていなければ描き直さない。キーボードの位置が外れないようにする。
  if (changed && PANE !== 'right') renderFiles()
  if (assetsChanged) redrawLinks()
  // 一覧が変わると、「戻る」で戻れるノートも変わる（ゴミ箱へ移した・エディターの外で消した・作ったノート）。
  syncBackButton()
  // 何も開いていないときの画面の「最近開いたノート」から、消えたノートを外す。
  if ($('start')) renderStart()
}

const NARROW_WIDTH = 860
let filesOpen = new Set()
let filesRendered = ''

function saveFilesOpen() {
  storage.set(`files-open:${vaultName}`, [...filesOpen])
}

function renderFiles() {
  const box = $('files')
  if (box.hidden) return
  const scroll = box.scrollTop
  const rows = []
  const more = (row) => {
    // ボタンの中に置くので、押したときに行のほうの動き（開く）が起きないようにする。
    const dots = document.createElement('span')
    dots.className = 'files-more'
    dots.textContent = '…'
    dots.title = t('main.files.menu')
    dots.addEventListener('click', (event) => {
      event.stopPropagation()
      const rect = dots.getBoundingClientRect()
      openFilesMenu(row, rect.left, rect.bottom)
    })
    return dots
  }
  const walk = (folder, depth) => {
    for (const child of folder.folders) {
      const open = filesOpen.has(child.path)
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'files-row files-folder'
      row.style.setProperty('--depth', String(depth))
      row.setAttribute('aria-expanded', String(open))
      row.title = child.path
      row.dataset.path = child.path
      row.dataset.kind = 'folder'
      row.draggable = true
      const arrow = document.createElement('span')
      arrow.className = 'files-arrow'
      arrow.textContent = open ? '▾' : '▸'
      const name = document.createElement('span')
      name.className = 'files-name'
      name.textContent = child.name
      row.append(arrow, name, more(row))
      row.addEventListener('click', () => {
        if (filesOpen.has(child.path)) filesOpen.delete(child.path)
        else filesOpen.add(child.path)
        saveFilesOpen()
        renderFiles()
      })
      rows.push(row)
      if (open) walk(child, depth + 1)
    }
    for (const file of folder.files) {
      const row = document.createElement('button')
      row.type = 'button'
      row.className = 'files-row files-note'
      row.style.setProperty('--depth', String(depth))
      row.title = file.path
      row.dataset.path = file.path
      row.dataset.kind = 'note'
      row.draggable = true
      if (file.path === currentPath) row.setAttribute('aria-current', 'true')
      const name = document.createElement('span')
      name.className = 'files-name'
      name.textContent = file.name
      row.append(name, more(row))
      row.addEventListener('click', (event) => {
        openIn(targetPane({ meta: event.metaKey || event.ctrlKey, from: 'sidebar', active: activePane() }), file.path)
        // 狭い幅で自動で閉じるだけなので、次回の表示の設定は変えない。
        if (PANE !== 'right' && innerWidth < NARROW_WIDTH) $('files').hidden = true
        closeSideIfNarrow()
      })
      rows.push(row)
    }
  }
  walk(buildTree(notes, folders), 0)
  filesRendered = JSON.stringify([notes, folders])
  box.replaceChildren(...rows)
  box.scrollTop = scroll
}

// ---- ファイル欄の操作（右クリックと「…」のメニュー、ドラッグで動かす） ----

const baseOf = (path) => path.slice(path.lastIndexOf('/') + 1)
const dirOf = (path) => path.split('/').slice(0, -1).join('/')
const joinDir = (dir, name) => (dir ? `${dir}/${name}` : name)
const inside = (path, folder) => path === folder || path.startsWith(`${folder}/`)

// 置き場所を選ぶ画面に出すフォルダー。ファイル欄と同じく、中身のないフォルダーも入れる。
function placeFolders() {
  return [...new Set([...folders, ...noteFolders(notes)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'ja', { numeric: true }))
}

const recentPlacesKey = () => `recent-places:${vaultName}`

function closeFilesMenu() {
  document.querySelector('.files-menu')?.remove()
}

function openFilesMenu(row, x, y) {
  closeFilesMenu()
  const path = row?.dataset.path ?? ''
  const kind = row?.dataset.kind ?? 'top'
  const items = []
  if (kind !== 'note') {
    items.push([t('main.files.newNote'), () => newNoteIn(path)], [t('main.files.newFolder'), () => newFolderIn(path)])
  }
  if (kind !== 'top') {
    items.push([t('main.files.rename'), () => renameItem(path, kind)], [t('main.files.move'), () => moveItemTo(path, kind)], [t('main.files.trash'), () => trashItem(path, kind)])
  }
  const menu = document.createElement('div')
  menu.className = 'files-menu'
  menu.setAttribute('role', 'menu')
  for (const [label, run] of items) {
    const item = document.createElement('button')
    item.type = 'button'
    item.setAttribute('role', 'menuitem')
    item.textContent = label
    item.addEventListener('click', () => {
      closeFilesMenu()
      run()
    })
    menu.append(item)
  }
  document.body.append(menu)
  const width = menu.offsetWidth
  const height = menu.offsetHeight
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - width - 4))}px`
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - height - 4))}px`
  menu.querySelector('button')?.focus()
}

function newNoteIn(dir) {
  newNoteFromButton(dir)
}

async function newFolderIn(dir) {
  const name = (await askText(t('main.files.askFolderName', { dir: dir || vaultLabel || t('main.files.top') })))?.trim()
  if (!name) return
  if (name.includes('/') || name.startsWith('.')) {
    showMessage(t('main.files.badFolderName'))
    return
  }
  const path = joinDir(dir, name)
  const made = await request('/api/folder', { method: 'POST', body: JSON.stringify({ path }) })
  if (!made.ok) {
    showMessage(t(made.status === 409 ? 'main.files.exists' : 'main.files.folderFailed'))
    return
  }
  for (const folder of [...ancestorsOf(`${path}/x`)]) filesOpen.add(folder)
  saveFilesOpen()
  await refreshNotes()
  showFiles(true)
}

async function renameItem(path, kind) {
  const old = kind === 'note' ? baseOf(path).replace(/\.md$/i, '') : baseOf(path)
  const name = (await askText(t('main.files.askNewName'), old))?.trim()
  if (!name || name === old) return
  if (name.includes('/') || name.startsWith('.')) {
    showMessage(t('main.files.badName'))
    return
  }
  // 新しいノートを作るときと同じく、「\」と「:」は「-」に置き換える。
  const clean = name.replace(/[\\:]/g, '-')
  const to = joinDir(dirOf(path), kind === 'note' ? `${clean.replace(/\.md$/i, '')}.md` : clean)
  doMove(path, to, true)
}

async function moveItemTo(path, kind) {
  const dir = await askPlace({
    title: t('main.files.moveTitle', { name: baseOf(path) }),
    folders: placeFolders(),
    start: dirOf(path),
    topLabel: vaultLabel || t('main.files.folder'),
    recent: storage.get(recentPlacesKey(), []),
    childFolders,
    searchFolders,
    exclude: (folder) => kind === 'folder' && inside(folder, path),
  })
  if (dir === null || dir === dirOf(path)) return
  doMove(path, joinDir(dir, baseOf(path)))
}

// 確かめの文に並べる名前（3つまで。それより多ければ「など」を付ける）。
const someNames = (names) => {
  const shown = names.slice(0, 3).join(t('main.list.separator'))
  return names.length > 3 ? t('main.list.more', { names: shown }) : shown
}

// 動かす前に、ほかのノートのリンクを数えて、書き換えるかを聞く。開いているノートは先に保存する。
// confirm を付けると、リンクがなくても動かしてよいかを聞く（フォルダーをドラッグしたときなど）。
async function doMove(from, to, rename = false, confirm = false) {
  if (to === from) return
  commitOpenField()
  await saver?.flush()
  const plan = await request('/api/move/plan', { method: 'POST', body: JSON.stringify({ from, to }) })
  // 名前を変えるときの確かめの画面には、Obsidian の Canvas の中は書き換えないことを1行足す（A-004 proposals.md の23）。
  // .canvas があるかはノートの一覧（GET /api/notes）では分からないので、いつも出す。
  const canvasNote = rename ? [t('main.move.canvas')] : []
  let relink = false
  let skipPlan = false
  if (!plan.ok) {
    const reason = planFailure(plan.status, plan.data)
    if (reason !== 'truncated') {
      showMessage(t(reason === 'exists' ? 'main.move.exists' : 'main.move.failed'))
      return
    }
    // 一覧が途中までなので、リンクは確かめられない。書き換えずに動かすかだけを聞く。
    const choice = await askChoice([t('main.move.truncated'), ...canvasNote].join('\n'), [{ label: t('main.move.withoutLinks'), value: 'move', primary: true }])
    if (!choice) return
    skipPlan = true
  }
  const changes = skipPlan ? [] : plan.data.changes ?? []
  const blocked = skipPlan ? [] : plan.data.blocked ?? []
  const unreadable = skipPlan ? [] : plan.data.unreadable ?? []
  // 書き換えられないので残す [[ ]] のリンクと、書き直せないので残す goal・parent と、それが編集できないノートにあるもの（relink.mjs の keptLinesText）。
  const kept = skipPlan ? [] : plan.data.kept ?? []
  const keptProps = skipPlan ? [] : plan.data.keptProps ?? []
  const keptLocked = skipPlan ? [] : plan.data.keptLocked ?? []
  const what = rename ? t('main.move.renameWhat', { from: baseOf(from), to: baseOf(to) }) : t('main.move.moveWhat', { from, to: dirOf(to) || vaultLabel || t('main.files.top') })
  if (changes.length || blocked.length || unreadable.length || kept.length || keptProps.length || keptLocked.length) {
    const links = changes.reduce((sum, change) => sum + change.count, 0)
    const list = changes.slice(0, 5).map((change) => t('main.move.listItem', { path: change.path })).join('\n')
    const lines = [what]
    if (changes.length) lines.push(tn('main.move.links', changes.length, { links: tn('main.move.linkCount', links) }), `${list}${changes.length > 5 ? '\n…' : ''}`)
    // 改行の形などが違って、このエディターでは書き換えられないノートも知らせる。
    if (unreadable.length) lines.push(tn('main.move.unreadable', unreadable.length, { names: someNames(unreadable) }))
    if (blocked.length) lines.push(tn('main.move.blocked', blocked.length, { names: someNames(blocked.map((change) => change.path)) }))
    lines.push(...keptLinesText(kept, keptProps, keptLocked), ...canvasNote)
    const choice = await askChoice(lines.join('\n'), [
      { label: t(rename ? 'main.move.renameOnly' : 'main.move.moveOnly'), value: 'move' },
      ...(changes.length ? [{ label: t(rename ? 'main.move.renameRelink' : 'main.move.moveRelink'), value: 'relink', primary: true }] : []),
    ])
    if (!choice) return
    relink = choice === 'relink'
  } else if (confirm && !skipPlan && !(await askConfirm(what, t('main.move.confirm')))) {
    return
  }
  // 確かめている間の入力も、動かす直前にもう一度保存する。動かし終わるまでは入力できないようにする。
  commitOpenField()
  const holdsCurrent = currentPath && inside(currentPath, from)
  // 右の枠で開いているノート（またはそれを含むフォルダー）を動かすときは、右の書きかけも動かす直前に保存する。
  const rightPath = split?.isOpen() && rightState.path && inside(rightState.path, from) ? rightState.path : null
  // 動かしている間は、プロパティ欄（タスクのステータス・日付）も止める。戻すときは欄を作り直す。
  const lock = (locked) =>
    view?.dispatch({ effects: [editableSlot.reconfigure(editableExtensions(locked ? false : editable)), setNoteBusy.of(locked)] })
  if (holdsCurrent) lock(true)
  let moved
  try {
    await saver?.flush()
    // 保存しきれていない変更があるときは、古い場所に取り残さないよう、動かさずに止める。
    if (holdsCurrent && saver && !CLEAN_STATES.has($('status').dataset.state)) {
      showMessage(t('main.move.unsaved'))
      return
    }
    // 確かめる画面を出している間にも、右の枠では書けるので、ここで保存してもらう。
    // 右の枠も保存しきれなければ、左と同じく、古い場所に取り残さないよう動かさずに止める。
    if (rightPath && (await split.save()).dirty) {
      showMessage(t('main.move.unsaved'))
      return
    }
    moved = await request('/api/move', { method: 'POST', body: JSON.stringify({ from, to, relink }) })
  } catch {
    moved = { ok: false }
  } finally {
    // うまく動いたときは開き直すので、ここで入力を戻すのはそれ以外のときだけ。
    if (holdsCurrent && !moved?.ok) lock(false)
  }
  if (!moved?.ok) {
    await refreshNotes()
    if (moved) showMessage(t('main.move.failed'))
    return
  }
  if (filesOpen.has(from)) {
    filesOpen.delete(from)
    filesOpen.add(to)
    saveFilesOpen()
  }
  await refreshNotes()
  // タスクのノートや、goal・parent のノートを動かすと、タスクの一覧（リンクが外れたか）も変わる。
  tasksSaved()
  if (holdsCurrent) {
    // 古い場所へ保存しに行かないよう、開き直す前に保存の仕組みを閉じる。
    saver?.close()
    saver = null
    openNote(`${to}${currentPath.slice(from.length)}`)
  } else {
    renderFiles()
  }
  // 右の枠は、古い場所へ保存しに行かないよう、新しい場所で開き直してもらう。
  if (rightPath && split.isOpen()) split.post({ type: MSG.OPEN, path: `${to}${rightPath.slice(from.length)}`, reopen: true })
  const missed = [...(moved.data.skipped ?? []), ...(moved.data.failed ?? [])]
  if (missed.length) showMessage(tn(rename ? 'main.move.renamedPartial' : 'main.move.movedPartial', missed.length, { list: missed.slice(0, 5).map((path) => t('main.move.listItem', { path })).join('\n') }))
}

async function trashItem(path, kind) {
  const count = kind === 'folder' ? allNotes.filter((note) => note.startsWith(`${path}/`)).length : 0
  if (!(await askConfirm(trashQuestion(path, kind, count, platform), t('main.files.trash')))) return
  const holdsCurrent = currentPath && inside(currentPath, path)
  if (holdsCurrent) {
    commitOpenField()
    await saver?.flush()
  }
  // 右の枠で開いているノートがなくなるときは、右の書きかけを保存してから右の枠を閉じる。
  if (split?.isOpen() && rightState.path && inside(rightState.path, path)) await closeSplit()
  const done = await request('/api/trash', { method: 'POST', body: JSON.stringify({ path }) })
  if (!done.ok) {
    showMessage(t('main.trash.failed'))
    return
  }
  // 「タスクにする」で作ったタスクのノートもゴミ箱へ移ったら、trashTaskNotes と同じく、「取り消す」の相手と Cmd+Z で見る相手から外す。
  // そのタスクの「作りました」の知らせが出ていれば、「取り消す」はもう使えないので閉じる。
  if (lastTask && trashedWith(lastTask.taskPath, path)) {
    lastTask = null
    if (taskNotice?.kind === 'created') hideTaskNotice()
  }
  madeTasks = madeTasks.filter((task) => !trashedWith(task.taskPath, path))
  if (holdsCurrent) {
    // 開いていたノートがなくなったので、何も開いていない画面に戻す。
    saver?.close()
    saver = null
    location.href = '/'
    return
  }
  await refreshNotes()
  // 消したノートがタスク（または goal・parent のノート）なら、タスクの一覧から消す（外れたかも変わる）。
  tasksSaved()
}

function bindFilesPanel() {
  const box = $('files')
  box.addEventListener('contextmenu', (event) => {
    event.preventDefault()
    openFilesMenu(event.target.closest('.files-row'), event.clientX, event.clientY)
  })
  // ドラッグで動かす。フォルダーの上に落とすとその中へ、空いている所に落とすと一番上へ。
  let dragging = null
  box.addEventListener('dragstart', (event) => {
    const row = event.target.closest?.('.files-row')
    if (!row) return
    dragging = { path: row.dataset.path, kind: row.dataset.kind }
    event.dataTransfer.effectAllowed = 'move'
    // 本文に落としたときにパスが文字として入らないよう、エディター専用の種類だけで渡す。
    event.dataTransfer.setData('application/x-note-editor-path', row.dataset.path)
  })
  const targetOf = (event) => {
    const row = event.target.closest?.('.files-row')
    if (!row) return ''
    return row.dataset.kind === 'folder' ? row.dataset.path : dirOf(row.dataset.path)
  }
  const allowed = (item, dir) => item && dir !== dirOf(item.path) && !(item.kind === 'folder' && inside(dir, item.path))
  box.addEventListener('dragover', (event) => {
    if (!dragging) return
    const dir = targetOf(event)
    box.querySelectorAll('.files-drop').forEach((row) => row.classList.remove('files-drop'))
    if (!allowed(dragging, dir)) return
    event.preventDefault()
    const row = event.target.closest?.('.files-folder')
    if (row) row.classList.add('files-drop')
  })
  box.addEventListener('dragleave', () => box.querySelectorAll('.files-drop').forEach((row) => row.classList.remove('files-drop')))
  box.addEventListener('drop', (event) => {
    box.querySelectorAll('.files-drop').forEach((row) => row.classList.remove('files-drop'))
    if (!dragging) return
    const dir = targetOf(event)
    const item = dragging
    dragging = null
    if (!allowed(item, dir)) return
    event.preventDefault()
    // フォルダーは中身ごと動くので、落としたときは必ず確かめる。
    doMove(item.path, joinDir(dir, baseOf(item.path)), false, item.kind === 'folder')
  })
  box.addEventListener('dragend', () => {
    dragging = null
  })
  document.addEventListener('click', (event) => {
    if (!event.target.closest?.('.files-menu')) closeFilesMenu()
  })
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeFilesMenu()
  })
}

// ---- パンくずリスト ----

// 開いているノートの場所を、押せるパンくずにする。フォルダーを押すと、ファイル欄がそこへ動く。
function renderCrumbs(path) {
  const box = $('note-path')
  const parts = path.split('/')
  const nodes = []
  const sep = () => {
    const node = document.createElement('span')
    node.className = 'crumb-sep'
    node.textContent = '›'
    return node
  }
  const folderButton = (label, target) => {
    const node = document.createElement('button')
    node.type = 'button'
    node.className = 'crumb'
    node.textContent = label
    // 右の枠にはファイル欄がないので、押しても何もしない。
    if (PANE !== 'right') {
      node.title = target ? t('main.crumb.reveal', { target }) : t('main.crumb.revealTop')
      node.addEventListener('click', () => revealFolder(target))
    }
    return node
  }
  nodes.push(folderButton(vaultLabel || 'Vault', ''))
  parts.slice(0, -1).forEach((part, index) => {
    nodes.push(sep(), folderButton(part, parts.slice(0, index + 1).join('/')))
  })
  const name = document.createElement('span')
  name.className = 'crumb-note'
  name.textContent = parts.at(-1)
  // 場所の全体は、ノートの名前にマウスを乗せるか、Tab で移ると札で出る（tip.mjs）。フォルダーを隠しているときも、これで場所が分かる。
  // マウスを乗せて出すのは本人の決定（A-004 log-011「フォルダーの部分はマウスを乗せると出す」）。Tab で移れるようにして出すのは、実装役が決めた。
  name.tabIndex = 0
  name.setAttribute('aria-label', [vaultLabel || 'Vault', ...parts].join(' › '))
  nodes.push(sep(), name)
  box.replaceChildren(...nodes)
}

// ---- 上の段を1段に収める（0.1.6） ----
// 本人の決定（A-004 log-011）は「狭い幅では、パンくずをノートの名前だけにする（右の枠と同じやり方）」。
// 次の決め方は、実装役が決めた：幅の境目は使わず、上の段が1段に収まらないとき、またはパンくずが幅（45%）に入らずに
// 切れるときだけ、フォルダーを隠してノートの名前だけにする（body.crumbs-short）。このため広い画面でも、長いパスなら名前だけになる。
// 広い画面でも長いパスなら名前だけにすることは、あとで本人が認めた（A-004 log-012）。
// 幅の境目で決めないのは、収まるかどうかが Vault の名前、パスの深さ、今日のノートのボタンで変わるため。
// 状態の表示の長さは判断に入れない（style.css で最小の幅として並べ、入らない分は状態の表示の末尾を「…」で切る）。
// 状態の表示に出るのは保存の状態の短い言葉と、帯に全文が出る知らせの見出しだけ（一時的な案内は小さな画面で出す。本人の決定 A-004 log-012）。
// それでも本人が決めた「saved（外の変更を反映）」は長いので、出たり消えたりするたびにパンくずとコピーのボタンが動かないよう、判断に入れない。
// 名前だけでも入らないときは、名前の末尾を「…」で切る。640px 以下は、場所を2段目に出す作りのまま。
function barRects(bar) {
  return [...bar.children].flatMap((el) => (el.id === 'path-row' ? [...el.children] : [el])).map((el) => el.getBoundingClientRect())
}

function fitBar() {
  const body = document.body
  const short = body.classList.contains('crumbs-short')
  if (PANE === 'right' || isNarrow()) {
    if (short) body.classList.remove('crumbs-short')
    return
  }
  // 外して測り、収まらなければ付け直す。同じ処理の中で付け直すので、画面には出ない。
  body.classList.remove('crumbs-short')
  const path = $('note-path')
  if (!oneRow(barRects($('bar'))) || path.scrollWidth > path.clientWidth + 1) body.classList.add('crumbs-short')
}

// 測り直しを次の描画の前に1回だけ行う。watchBarFit を呼ぶまでは何もしない（右の枠では使わない）。
let scheduleBarFit = () => {}

function watchBarFit() {
  let frame = 0
  scheduleBarFit = () => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      fitBar()
    })
  }
  // パンくずとボタンの出し入れ（今日のノート、右に分ける）が変わったとき。状態の表示（#status）の中の変化では測り直さない。
  new MutationObserver((records) => {
    const status = $('status')
    if (records.some((record) => !status.contains(record.target))) scheduleBarFit()
  }).observe($('bar'), { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] })
  // 窓の幅が変わったとき、フォントがあとから読み込まれたとき。見た目の設定で UI のフォントが変わったときは applyAppearance から呼ぶ。
  window.addEventListener('resize', scheduleBarFit)
  document.fonts?.ready?.then(scheduleBarFit)
  document.fonts?.addEventListener?.('loadingdone', scheduleBarFit)
  scheduleBarFit()
}

// ファイルの一覧（#files）の中だけを動かして、row を見せる（block: 'start' なら一覧の上の端に、'nearest' なら一覧の外にあるときだけ見えるところまで）。
// row.scrollIntoView は、#files の外の枠（右の列など）まで動かすことがあるため使わない（0.1.5 M3 のレビューの指摘A）。
// 右の列はスクロールしない作り（style.css の #side-panels）なので、#files の中に見えていれば窓の中にも見えている。
function scrollInFiles(row, block) {
  const box = $('files')
  const at = row.getBoundingClientRect()
  const top = box.getBoundingClientRect().top + box.clientTop
  const bottom = top + box.clientHeight
  if (block === 'start' || at.top < top) box.scrollTop += at.top - top
  else if (at.bottom > bottom) box.scrollTop += at.bottom - bottom
}

function revealFolder(folder) {
  if (folder) {
    for (const item of [...ancestorsOf(`${folder}/x`)]) filesOpen.add(item)
    saveFilesOpen()
  }
  sideColumn.bring()
  showFiles(true)
  renderFiles()
  // 使う人がパンくずで一覧を動かしたので、待っている見せ直し（revealAfterPanels）は取り消す。上の showFiles が開いたノートの行を
  // 見せ直す行に入れ直すので、ここで消す（先頭で消しても戻ってしまう）。まとめての再レビューの指摘1。
  revealAfterPanels = null
  const box = $('files')
  const row = folder ? [...box.querySelectorAll('.files-folder')].find((item) => item.dataset.path === folder) : null
  if (row) {
    scrollInFiles(row, 'start')
    row.classList.add('files-flash')
    setTimeout(() => row.classList.remove('files-flash'), 1500)
  } else {
    box.scrollTop = 0
  }
}

// 開いたノートの場所が見えるように、上のフォルダーを開いてそこまで動かす。
function revealInFiles(path) {
  let changed = false
  for (const folder of ancestorsOf(path)) {
    if (!filesOpen.has(folder)) {
      filesOpen.add(folder)
      changed = true
    }
  }
  if (changed) saveFilesOpen()
  renderFiles()
  for (const row of $('files').querySelectorAll('.files-note')) {
    if (row.dataset.path === path) {
      scrollInFiles(row, 'nearest')
      // タスクとタグの欄の中身がまだ届いていなければ（起動したとき・欄を出したとき）、届いたときに1回だけ見せ直す（revealAfterPanelsLoad）。
      if (panelsLoading) revealAfterPanels = path
      break
    }
  }
}

// 待っているタスクとタグの欄の読み込み（起動したときに出ている欄と、あとから出した欄。全部届いたら null）。中身が届くと欄が高くなり、
// ファイルの一覧が縮んで、先に見せた行が一覧の下に隠れることがある（0.1.5 M3 の右の列のやり直しのレビューの指摘A、まとめてのレビューの指摘1・2）。
// タグの欄は、loading の付かない答えが届くまで（読めなかったとき・欄を隠したときはそこまで）待つ（tagSide.settled）。
let panelsLoading = null
// 欄の中身が届く前に見せた行のパス。届いたときに1回だけ見せ直す。使う人がファイルの一覧を触ったら忘れる（bindLeftChrome）。
let revealAfterPanels = null

// load（欄の読み込み）が届くのを待つ。ほかにも待っている読み込みがあれば、それも全部届いてから、revealAfterPanels の行を1回だけ見せ直す。
// path を渡したときは、その行を見せ直す行にする。右の列を見張る仕組みは使わない。
function revealAfterLoad(load, path = null) {
  if (path) revealAfterPanels = path
  const mine = Promise.all([panelsLoading, load]).then(() => {
    if (panelsLoading !== mine) return
    panelsLoading = null
    revealAfterPanelsLoad()
  })
  panelsLoading = mine
}

// 欄を出す前に、開いたノートの行がファイルの一覧（#files）の中に見えていれば、その行。出したあとに見せ直すため（指摘2）。
// 見えていなかった行（使う人がスクロールして外した行）は、出したあとも動かさない。
function openRowInView() {
  const box = $('files')
  if ($('side').hidden || box.hidden || !currentPath) return null
  const row = [...box.querySelectorAll('.files-note')].find((item) => item.dataset.path === currentPath)
  if (!row) return null
  const at = row.getBoundingClientRect()
  const top = box.getBoundingClientRect().top + box.clientTop
  const bottom = top + box.clientHeight
  return at.top >= top - 1 && at.bottom <= bottom + 1 ? row : null
}

// タスクとタグの欄の最初の読み込みが終わったとき。そのあと開いたノートが変わっていなければ、ファイルの一覧の中だけを動かして
// 行を見せ直す。'nearest' なので、行が一覧の中に見えていれば動かさない。右の列を見張る仕組みは使わない（起動したときの1回だけ）。
function revealAfterPanelsLoad() {
  const path = revealAfterPanels
  revealAfterPanels = null
  if (!path || path !== currentPath || $('files').hidden) return
  const row = [...$('files').querySelectorAll('.files-note')].find((item) => item.dataset.path === path)
  if (row) scrollInFiles(row, 'nearest')
}

// 今日のノートとカレンダー。日付はこのブラウザの現地時刻で決める。
const pad2 = (n) => String(n).padStart(2, '0')
function todayText() {
  const d = new Date()
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}
function nowText() {
  const d = new Date()
  return `${todayText()}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

let calMonth = todayText().slice(0, 7)
let periodicState = null
let periodicStateMonth = null
let calendarRequest = 0

async function openPeriodicNote(period, date, { ask = false, from = 'sidebar', meta = false } = {}) {
  if (periodicState?.disabled) return
  clearLinkedNotice()
  try {
    const name = periodInfo(period, date).name
    const post = (extra) => request('/api/periodic/open', { method: 'POST', body: JSON.stringify({ period, date, now: nowText(), ...extra }) })
    const refuse = (result) => {
      if (result.status === 409 && result.data?.error === 'no-periodic-root') {
        periodicState = { disabled: true }
        $('today-note').hidden = true
        renderCalendar()
        return
      }
      showMessage(result.status === 409 ? (result.data?.message ?? t('main.periodic.unreadable')) : t('main.cantCreate'))
    }
    let anyway = false
    if (ask) {
      // 先に、決まった場所にあるかを調べる。ないときだけ聞く。
      const probe = await post({ dryRun: true })
      if (!probe.ok) return refuse(probe)
      if (!probe.data.exists) {
        const answer = await askLinked(name, probe.data, from, meta)
        if (answer === 'stop') return
        anyway = answer === 'make'
        if (!anyway && !(await askConfirm(t('main.periodic.askCreate', { name }), t('main.create')))) return
        if (polarisOn && !polarisStopped && period !== 'daily' && !(await savePlans())) return showMessage(t('polaris.make.unsaved'))
      }
    }
    let result = await post(anyway ? { anyway } : {})
    if (result.data?.error === 'polaris') {
      if ((await askLinked(name, result.data, from, meta)) !== 'make') return
      result = await post({ anyway: true })
    }
    if (!result.ok) return refuse(result)
    const { path, created } = result.data
    if (created) {
      await refreshNotes()
      // ひな形から作ったノートにはタグが入っていることがあるので、タグの欄も読み直す（0.1.5 M3 のレビューの指摘E）。
      refreshTagSide()
    }
    // 今作ったノートだけ、すぐ打てるように本文にフォーカスを入れる。
    await openIn(targetPane({ meta, from, active: activePane() }), path, { focus: created === true })
    drawCalendar()
  } catch {
    showMessage(t('main.cantCreate'))
  }
}

// Polaris Planner と連動しているときに、サーバーが黙って作らなかった理由（server/polaris.mjs の makeDaily の elsewhere と refuse）を見せる。
// 'make' は「ここに作る」を選んだ、'stop' はここで終わり、null は止める理由がない（連動していないときも）。
let linkedNotice = ''
// 前に押したときの、作らなかった理由の知らせが残っていれば閉じる（ほかの知らせは閉じない）。
function clearLinkedNotice() {
  if (linkedNotice && $('port-moved-notice').textContent.startsWith(linkedNotice)) $('port-moved-notice').hidden = true
}
async function askLinked(name, { elsewhere, refuse }, from, meta) {
  if (refuse) {
    linkedNotice = sayRefused(refuse)
    showNotice(linkedNotice)
    return 'stop'
  }
  if (!elsewhere) return null
  const { path, place } = elsewhere
  const text = [t('main.polaris.elsewhere', { name, path }), t(place ? 'main.polaris.makeHere' : 'main.polaris.cantMakeHere', { place })].join('\n\n')
  const choice = await askChoice(text, [...(place ? [{ label: t('main.polaris.make'), value: 'make' }] : []), { label: t('main.polaris.open'), value: 'open', primary: true }])
  if (choice === 'open') {
    await openIn(targetPane({ meta, from, active: activePane() }), path)
    drawCalendar()
  }
  return choice === 'make' ? 'make' : 'stop'
}

// 右の枠はカレンダーを描かない（periodicState が null のまま）ので、日付のノートの置き場だけを別に問い合わせて覚える。
// undefined はまだ分からない、null は置き場がない（聞き直さない。60秒ごとの読み直しで、左のカレンダーと同じく追いつく）。
let rightPeriodicRoot
let rightRootLoad = null

async function loadRightPeriodicRoot() {
  try {
    const result = await request(`/api/periodic?month=${todayText().slice(0, 7)}`)
    if (result.ok) rightPeriodicRoot = periodicPlaceOf(result.data)
  } catch {
    // 問い合わせられないときは、分からないままにして、次のきっかけでもう一度試す。
  }
}

// まだ分からないときだけ聞く。同時に頼まれても1回にまとめる。
function ensureRightPeriodicRoot() {
  if (rightPeriodicRoot !== undefined) return null
  rightRootLoad ??= loadRightPeriodicRoot().finally(() => {
    rightRootLoad = null
  })
  return rightRootLoad
}

// Polaris Planner との連動を切り替えると置き場が変わるので、右の枠が覚えた置き場を捨てて聞き直す。
// 切り替える前に頼んだ問い合わせが残っていれば、その古い答えも使わない。
async function renewRightPeriodicRoot() {
  rightPeriodicRoot = undefined
  if (rightRootLoad) {
    await rightRootLoad
    rightPeriodicRoot = undefined
  }
  await ensureRightPeriodicRoot()
}

// 開いているノートがデイリーノートなら、その日付。場所は3つ（<periodicRoot>/<年>/Daily/<月>/、0.1.13 までの <periodicRoot>/<年>/Daily/、
// 直下に並べる形の <periodicRoot>/）のどれでもよい（dailyDateOf）。
function openDateOf(path = currentPath) {
  return dailyDateOf(path, periodicPlaceOf(periodicState) ?? (PANE === 'right' ? (rightPeriodicRoot ?? null) : null))
}

// タスクのノート（Tasks/ の下）を保存し終えたら、サイドバーのタスクの一覧を読み直す（右の枠なら左に頼む）。
function isTaskFolderPath(path) {
  return typeof path === 'string' && path.toLowerCase().startsWith(`${TASK_FOLDER.toLowerCase()}/`)
}

// 反対の枠でタスクが作られた・保存されたとき。ファイル一覧を読み直してから、リンクの解決に使う情報を作り直す
// （新しいタスクへのリンクが、ないノートへのリンクとして描かれたままにならないように）。
async function refreshAfterTasks() {
  await refreshNotes()
  redrawLinks()
  refreshTaskSide()
  // 右の枠で Tasks/ の下のノートを保存した・タスクを作った・ゴミ箱へ移したときも、タグの欄を読み直す（0.1.5 M3 のレビューの指摘2・5）。
  refreshTagSide()
}

// リンクの解決に使う情報を作り直し、表示も作り直す。previewField は setMode・文書の変更・選択の変更でしか描き直さないので、
// 今の表示の setMode を添える（リンクが「ないノート」の見た目のまま残らないように）。
function redrawLinks() {
  if (view && currentPath) view.dispatch({ effects: [contextSlot.reconfigure(noteContextFor(currentPath, editable)), setMode.of(mode)] })
}

// タスクの一覧が変わったとき。タグの欄も読み直す（0.1.5 M3 のレビューの指摘2・5）。Tasks/ の下のノートの保存は noteSaved ではなく
// ここを通る。ゴミ箱へ移したとき・名前を変えたとき（動かしたとき）、タスクを作った・消したときも、refreshNotes のあとにここを通る。
// 右の枠では、タグの欄は隠れているので読まず、左に MSG.TASKS で知らせる（左は refreshAfterTasks で読み直す）。
function tasksSaved() {
  refreshTaskSide()
  refreshTagSide()
  if (PANE === 'right') toLeft({ type: MSG.TASKS })
  else if (split?.isOpen()) split.post({ type: MSG.TASKS })
}

// ---- 「タスクにする」（段階1-C2） ----

// 開いているノートの日付のノートの置き場。左はカレンダーの問い合わせ、右は B で覚えた置き場を使う。
// { known, root }：分かった（root が文字）・ないと分かった（root が null）・まだ分からない・読めなかった（known が false）。
function periodicRootNow() {
  return periodicRootOf({ pane: PANE, left: periodicState, right: rightPeriodicRoot })
}

// 置き場がまだ分からない・読めなかったときだけ、問い合わせて待つ。左はカレンダーの読み直し（失敗しても投げない）、右は B の問い合わせ。
async function ensurePeriodicRootNow() {
  if (periodicRootNow().known) return
  if (PANE === 'right') await ensureRightPeriodicRoot()
  else await drawCalendar().catch(() => {})
}

// 今の文書の、1から数えた行がタスクにできるか。
function taskAtLine(lineNumber) {
  if (!view || !currentPath) return { ok: false, reason: 'no-source' }
  const root = periodicRootNow()
  return taskForDocLine(view.state.doc, lineNumber, { path: currentPath, periodicRoot: root.root, periodicUnknown: !root.known, known, taskFolder: polarisTaskFolder })
}

// 書き換えてよい状態か（編集できるノートで、保存が止まっていない。変換中でない）。
function canConvertNow() {
  return Boolean(view && currentPath && editable && saver && !saver.isStopped() && !view.composing && !view.compositionStarted)
}

// 「タスクにする」が使える行の上だけ、自前のメニューを出す（ふつうのノートの画像の上などは除く。menuForLine）。ほかの場所はブラウザーの標準のメニューのまま。
// チェックボックスや箇条書きの記号などの部品の上でも出すよう、エディターの handlers ではなく本文の DOM で受ける
// （部品の中の出来事は CodeMirror の handlers に届かない）。表のマスは自分のメニューを出すので（defaultPrevented）、ここでは何もしない。
function bindTaskContextMenu() {
  $('editor').addEventListener('contextmenu', (event) => {
    // Shift を押しながらの右クリックは、いつものブラウザーのメニューにする。
    if (event.shiftKey || !view || !view.contentDOM.contains(event.target)) return
    // プロパティ欄・表・タスクの「関連」の欄（N2b）の上では、ブラウザーのいつものメニューにする。
    if (event.target.closest?.('.cm-props, .cm-table-wrap, .cm-task-related')) return
    // タスクのノートへのリンクの上なら「タスクを削除」。そうでなければ「タスクにする」が使える行か見る。
    if (taskLinkContextMenu(event, view)) return
    taskContextMenu(event, view)
  })
  // タスクのノートのプロパティ欄の「このタスクを削除」。
  // 開いているノートのエディターから来たものだけ受ける（ホバーの小窓などは別の部品なので、念のため確かめる）。
  $('editor').addEventListener('note-trash-task', (event) => {
    if (view?.dom.contains(event.target)) deleteThisTask()
  })
}

function taskContextMenu(event, target) {
  if (event.defaultPrevented || target !== view || !canConvertNow()) return false
  // 置き場がまだ分からなければ、問い合わせを始めておく（メニューは待たずに出し、選んだあとで待つ）。
  if (!periodicRootNow().known) ensurePeriodicRootNow()
  const pos = target.posAtCoords({ x: event.clientX, y: event.clientY })
  if (pos == null) return false
  const lineNumber = target.state.doc.lineAt(pos).number
  const onMedia = Boolean(event.target.closest?.('img, video, audio, iframe, .cm-image-box'))
  // 選んだ文字の上で右クリックしたときだけ「選んでいる」とする（selectedAt）。選んだまま別の行を右クリックしたときは選んでいないものとする。
  const range = target.state.selection.main
  const selected = selectedAt(range, pos, target.state.doc)
  const selection = selected ? target.state.sliceDoc(range.from, range.to) : ''
  // ふつうのノートでは、文字を選んでいるときと、ただの文の行では出さない（menuForLine）。
  if (!menuForLine(taskAtLine(lineNumber), { onMedia, selected })) return false
  event.preventDefault()
  const items = [{ label: t('main.menu.makeTask'), run: () => makeTask(lineNumber) }]
  // 自前のメニューを出すと標準のメニューが出ないので、選んだ文字の上で右クリックしたときだけ「コピー」も置く。
  if (selected) items.push('-', { label: t('main.menu.copy'), run: () => copyText(selection, { clipboard: navigator.clipboard, execCopy }) })
  showMenu(event, items)
  addMenuHint()
  return true
}

// 右クリックした場所の、Tasks の下にあるノートへのリンク。{ from, to, linkText, taskPath } か null。
// [[…]] は1つの部品として描くので、部品の要素から位置を取る（posAtCoords は部品の端に来る）。ソースの表示では位置から探す。
function taskLinkAtEvent(event, target) {
  const state = target.state
  let link = null
  const anchor = event.target.closest?.('.cm-link')
  if (anchor && target.contentDOM.contains(anchor)) {
    try {
      const pos = target.posAtDOM(anchor)
      link = linkAt(state, pos, 1) ?? linkAt(state, Math.min(pos + 1, state.doc.length), -1)
    } catch {
      link = null
    }
  }
  if (!link) {
    const pos = target.posAtCoords({ x: event.clientX, y: event.clientY })
    if (pos != null) link = linkAt(state, pos, 1) ?? linkAt(state, pos, -1)
  }
  if (!link?.href || isExternal(link.href)) return null
  const resolved = resolveHref(currentPath, link.href)
  if (!resolved?.path || !isUnderTaskFolder(resolved.path) || !known?.has(normalizeKey(resolved.path))) return null
  return { from: link.from, to: link.to, linkText: state.sliceDoc(link.from, link.to), taskPath: resolved.path }
}

// タスクのノートへのリンクの上だけ、自前のメニューに「タスクを削除」を出す。type: task かは選んだあとに一覧で確かめる。
function taskLinkContextMenu(event, target) {
  if (event.defaultPrevented || target !== view || !canConvertNow()) return false
  const info = taskLinkAtEvent(event, target)
  if (!info) return false
  event.preventDefault()
  // 「コピー」は taskContextMenu と同じく、選んだ文字の上で右クリックしたときだけ置く（selectedAt）。
  const pos = target.posAtCoords({ x: event.clientX, y: event.clientY })
  const range = target.state.selection.main
  const selection = selectedAt(range, pos, target.state.doc) ? target.state.sliceDoc(range.from, range.to) : ''
  const items = [{ label: t('main.menu.deleteTask'), run: () => deleteTaskFromLink(info) }]
  if (selection) items.push('-', { label: t('main.menu.copy'), run: () => copyText(selection, { clipboard: navigator.clipboard, execCopy }) })
  showMenu(event, items)
  addMenuHint()
  return true
}

// 自前のメニューの下に、いつものメニューの出し方を小さく出す。足した分だけ下や右にはみ出したら、内側へずらす。
function addMenuHint() {
  const menu = [...document.querySelectorAll('.note-menu')].at(-1)
  if (!menu) return
  const hint = document.createElement('p')
  hint.className = 'note-menu-hint'
  hint.textContent = menuHint()
  menu.append(hint)
  const rect = menu.getBoundingClientRect()
  if (rect.bottom > innerHeight) menu.style.top = `${Math.max(4, innerHeight - rect.height - 4)}px`
  if (rect.right > innerWidth) menu.style.left = `${Math.max(4, innerWidth - rect.width - 4)}px`
}

// ツールバーのボタンとキー（Cmd+Option+T）。カーソルのある行をタスクにする。
function makeTaskAtCursor() {
  if (!view || !currentPath) return true
  if (!editable) {
    showMessage(t('main.task.readonly'))
    return true
  }
  const lineNumber = view.state.doc.lineAt(view.state.selection.main.head).number
  const found = taskAtLine(lineNumber)
  // 置き場がまだ分からないだけなら、makeTask が問い合わせて待つ。
  if (!found.ok && found.reason !== 'periodic-unknown') {
    showMessage(reasonText(found.reason))
    return true
  }
  makeTask(lineNumber)
  return true
}

let taskBusy = false
// 最後に作ったタスクの「取り消す」に使う。{ view, path, taskPath, doc, depth, removedText, checkbox }
// doc・depth は作った直後の文書と履歴の深さ（「取り消す」で履歴の undo をそのまま使えるかを見るため）。
// removedText：タスクのノートへ移した子の行（元のノートから消した文字。先頭の改行を含む）。移していなければ null。
// checkbox：行から外したチェックボックスの文字（例 '[ ] '）。なければ ''。
let lastTask = null
// このノートで「タスクにする」で作ったタスク（lastTask と同じ形）。新しく作っても前のものを残す。Cmd+Z・Cmd+Shift+Z で、どれかのタスクを
// 作る前まで戻ったかを見るため（taskNoticeAfterHistory）。ノートを開き直すと空にし、ゴミ箱へ移したタスクは外す。
let madeTasks = []
// 出ているタスクの知らせ（#task-notice）の種類。'created'（作ったとき。「取り消す」あり）・'undone'（取り消したあと）・
// 'deleted'（タスクを削除したあと）。閉じていれば null。undone のときは、取り消したタスク（task: { view, path, taskPath }）も覚える
// （undo・redo でリンクが戻ったら閉じるため）。
let taskNotice = null

async function makeTask(lineNumber) {
  if (taskBusy) return
  if (!canConvertNow()) {
    showMessage(t(editable ? 'main.task.busy' : 'main.task.readonly'))
    return
  }
  let found = taskAtLine(lineNumber)
  if (!found.ok && found.reason !== 'periodic-unknown') {
    showMessage(reasonText(found.reason))
    return
  }
  taskBusy = true
  // Polaris Planner と連動しているときの答え（GET /api/polaris）。連動していない、または止まっているなら null で、今までどおりに作る。
  let planner = null
  if (!found.ok || polarisOn) {
    // 日付のノートの置き場がまだ分からない：問い合わせて待ち、そのあとで行を調べ直す（待っている間にノートや行が変わることがある）。
    const before = { path: currentPath, view, lineNumber, text: view.state.doc.line(lineNumber).text }
    try {
      await ensurePeriodicRootNow()
    } catch {
      // 問い合わせられなければ、下の調べ直しで「分からない」のまま知らせる。
    }
    if (polarisOn) {
      const { ok, data } = await request(`/api/polaris?date=${todayText()}&today=${todayText()}`).catch(() => ({ ok: false }))
      const stop = ok ? convertStop(data) : null
      if (!ok || stop) {
        taskBusy = false
        showMessage(ok ? `${t(stop.key, stop.params)}\n${t('polaris.convert.refused')}` : t('task-convert.createFailed'))
        return
      }
      if (!data.on) {
        // 反対の枠などでオフにされたばかり。置き場を NoteDock のものに読み直してから、今までどおりに作る。
        await loadTagColors()
        if (PANE !== 'right') await drawCalendar().catch(() => {})
        await ensurePeriodicRootNow()
      }
      planner = data.active ? data : null
      polarisTaskFolder = planner ? planner.folders.tasks.slice(0, -1) : ''
    }
    if (!sameLineAfterWait(before, { path: currentPath, view, doc: view?.state.doc }) || !canConvertNow()) {
      taskBusy = false
      showMessage(t('main.task.changed'))
      return
    }
    found = taskAtLine(lineNumber)
    if (!found.ok) {
      taskBusy = false
      showMessage(reasonText(found.reason))
      return
    }
  }
  if (planner) {
    try {
      await makePolarisTask(found, planner)
    } finally {
      taskBusy = false
    }
    return
  }
  let taskPath = null
  // リンクを足し終えたか。足したあとの失敗（一覧の読み直しがつながらないなど）を、リンクを足せなかったと知らせないため。
  let linked = false
  // 下の行をタスクのノートの本文に入れて送ったか（失敗の知らせで、本文に同じ行が入っていることを書くため）。
  let moving = false
  const path = currentPath
  const target = view
  try {
    commitOpenField()
    // 入れ子の子の行があれば、タスクのノートの本文にする（字下げを外し、リンクを新しい場所から直したもの）。
    // 本文のリンクを直すのに使うのは予想のパス。行に足すリンクには、サーバーが返した実際のパスを使う。
    const day = todayText()
    const text = found.children ? movedBody(found, { notePath: path, taskPath: normalizeKey(expectedTaskPath(found, day)), known }) : ''
    moving = Boolean(text)
    const created = await request('/api/tasks', { method: 'POST', body: JSON.stringify(taskRequestBody(found, day, text)) })
    if (!created.ok || typeof created.data?.path !== 'string') {
      showMessage(createFailedText(created.status, created.data?.error))
      return
    }
    taskPath = created.data.path
    const plan = planAfterCreate({ sameNote: path === currentPath && target === view, canWrite: canConvertNow(), doc: view?.state.doc, found })
    if (plan.action === 'trash') {
      // リンクを足さないときは、作ったノートをゴミ箱へ移す。
      const trashed = await request('/api/trash', { method: 'POST', body: JSON.stringify({ path: taskPath }) })
      showMessage(notLinkedText(plan.reason, { trashed: trashed.ok, taskPath, moved: moving }))
      await refreshNotes()
      tasksSaved()
      return
    }
    // 新しいノートを known に足してから、リンクの解決に使う情報を作り直す。同じ1回の変更にして、リンクがすぐ解決済みとして描かれるようにする。
    known = new Set(known ?? [])
    known.add(normalizeKey(taskPath))
    // リンクを足すことと子の行を消すことを1回の変更にする（Cmd+Z 1回で両方が戻る）。plan.children は今の文書での子の行の位置。
    view.dispatch({
      changes: moveChanges(plan.at, taskPath, plan.children, path),
      // リンクを足した行を見える所へ出す（右クリックした行が画面の外へずれていることがあるため）。
      // 狭いペインでは下半分にチャットの欄が重なるので、真ん中ではなく上のほうに出す。
      effects: [contextSlot.reconfigure(noteContextFor(currentPath, editable)), EditorView.scrollIntoView(plan.at.from, { y: 'start', yMargin: 60 })],
      annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.task')],
    })
    linked = true
    lastTask = { view, path, taskPath, doc: view.state.doc, depth: undoDepth(view.state), removedText: plan.children?.text ?? null, checkbox: checkboxOf(plan.at.lineText)?.text ?? '' }
    madeTasks.push(lastTask)
    saver?.save()
    showTaskNotice(createdText(created.data.due ?? found.due, { moved: plan.children ? found.children.count : 0, checkbox: Boolean(lastTask.checkbox) }))
    await refreshNotes()
    tasksSaved()
  } catch {
    // リンクを足したあとの失敗（一覧の読み直しなど）は、次の読み直しで追いつくので知らせない。
    // ノートを作ったあと、リンクを足す前の失敗なら、ノートが残っていることを知らせる。
    // 作る問い合わせの応答が届かなかったとき（taskPath がない）は、ノートができているかもしれない。
    if (!linked) showMessage(taskPath ? leftoverText(taskPath, { moved: moving }) : createLostText({ moved: moving }))
  } finally {
    taskBusy = false
  }
}

// Polaris Planner と連動しているときの「タスクにする」。Polaris Planner の形のタスクを作り、行を「- [ ] [[名前]]」に変える（polaris/convert.mjs）。
// 予定日とチェックボックスは、その日のノートの「デイリータスクの選択」と予定の行のときだけ書く。ほかの行は、その場でリンクに変えるだけ。
async function makePolarisTask(found, planner) {
  commitOpenField()
  const [path, target] = [currentPath, view]
  const day = openDateOf(path)
  let made = convertLine(found, true)
  const row = day && isDayRow(view.state.doc.toString(), found.line - 1, made, planner.daily)
  if (!row) made = convertLine(found, false)
  const body = movedBody({ children: { lines: made.lines } }, { notePath: path, taskPath: normalizeKey(`${planner.folders.tasks}${made.name}.md`), known })
  const line = { due: found.due, date: row ? day : '', done: /^x$/i.test(found.checkbox?.symbol ?? ''), body }
  const answer = await request('/api/polaris/task', { method: 'POST', body: JSON.stringify({ title: made.name, line, today: todayText(), now: nowText() }) }).catch(() => null)
  if (!answer) return showMessage(t('polaris.convert.unknown'))
  const { ok, data } = answer
  if (!ok) return showMessage(data?.refuse ? `${sayRefused(data.refuse)}\n${t('polaris.convert.refused')}` : t('task-convert.createFailed'))
  const plan = planAfterCreate({ sameNote: path === currentPath && target === view, canWrite: canConvertNow(), doc: view?.state.doc, found })
  if (plan.action === 'trash') {
    const trashed = await request('/api/trash', { method: 'POST', body: JSON.stringify({ path: data.path }) }).catch(() => ({ ok: false }))
    showMessage(t(trashed.ok ? 'polaris.convert.trashed' : 'polaris.convert.left', { path: data.path }))
    return polarisWrote()
  }
  known = new Set(known ?? []).add(normalizeKey(data.path))
  view.dispatch({
    changes: convertChanges(plan.at, made, plan.children),
    effects: [contextSlot.reconfigure(noteContextFor(currentPath, editable)), EditorView.scrollIntoView(plan.at.from, { y: 'nearest', yMargin: 60 })],
    annotations: [isolateHistory.of('full'), Transaction.userEvent.of('input.task')],
  })
  lastTask = { view, path, taskPath: data.path, doc: view.state.doc, depth: undoDepth(view.state), removedText: plan.children?.text ?? null, checkbox: '', made }
  madeTasks.push(lastTask)
  showTaskNotice(t(plan.children ? 'polaris.convert.moved' : 'polaris.convert.made', { name: made.name, path: data.path }))
  // 行を保存してから読み直す（先に読むと、今日の仕事にまだ出ないため）。
  await saver?.flush().catch(() => {})
  await polarisWrote()
}

// 取り消したあとの知らせ。
const undoneNotice = (task, checkboxKept = false) => (task.made ? t('polaris.convert.undone', { path: task.taskPath }) : undoneText({ moved: Boolean(task.removedText), checkboxKept }))

// 「取り消す」：足したリンクを外し、移した子の行を戻す。ノートは Tasks に残る。
function undoLastTask() {
  const last = lastTask
  hideTaskNotice()
  if (!last || last.view !== view || last.path !== currentPath) {
    showMessage(t('main.task.cantUndo'))
    return
  }
  // 代わりの「取り消す」で、外したチェックボックスを戻せなかったか（知らせに書く）。
  let checkboxKept = false
  if (canUndoDirectly(last, { doc: view.state.doc, depth: undoDepth(view.state) })) {
    historyStep(view, 0)
  } else {
    // あとで打った文字があるときは、それを消さないよう、足したリンクの文字だけを外し、移した子の行をその行の下へ戻す。
    const text = view.state.doc.toString()
    // 外したチェックボックスも、その行へ戻す（行がもう箇条書きでない・もうチェックボックスがあるときは、リンクだけを外す）。
    const change = last.made ? convertUndo(text, last.made, last.removedText) : last.removedText ? moveUndoChange(text, last.taskPath, last.path, last.removedText, last.checkbox) : linkRemoval(text, last.taskPath, last.path, last.checkbox)
    if (!change) {
      // 見つからないときと、行を写したなどで2つ以上あるときで、知らせを分ける。どちらもノートは変えていない。
      showMessage(undoFailedText(last.made ? linkCount(text, last.made) : taskLinkCount(text, last.taskPath, last.path), { moved: Boolean(last.removedText), checkbox: Boolean(last.checkbox) }))
      return
    }
    checkboxKept = checkboxLeftOut(text, last.taskPath, last.path, last.checkbox)
    view.dispatch({ changes: change, annotations: [isolateHistory.of('full'), Transaction.userEvent.of('delete.task')] })
  }
  lastTask = null
  saver?.save()
  tasksSaved()
  // 取り消してもタスクのノートは残る（移した行も入ったまま）ので、消し方といっしょに知らせる。
  showTaskNotice(undoneNotice(last, checkboxKept), { undo: false, task: last })
}

// undo: false なら「取り消す」のボタンを出さない（取り消したあとの知らせ）。そのときの task は、取り消したタスク。
function showTaskNotice(text, { undo = true, task = null } = {}) {
  taskNotice = undo ? { kind: 'created' } : { kind: 'undone', task: task && { view: task.view, path: task.path, taskPath: task.taskPath } }
  const notice = $('task-notice')
  notice.replaceChildren(
    document.createTextNode(text),
    ...(undo ? [bannerButton(t('main.undo'), undoLastTask)] : []),
    bannerButton(t('main.close'), hideTaskNotice),
  )
  notice.hidden = false
}

function hideTaskNotice() {
  taskNotice = null
  $('task-notice').hidden = true
}

// ---- 「タスクを削除」（段階1-E1） ----

// タスクの照合の表（task-check.mjs の buildTaskTable）。タスクへのリンクを、タスクの状態どおりのチェックボックスとして出すのに使う（K2）。
// まだ読めていなければ null（チェックボックスを出さない）。読めなかったときは、前の表を残す。
let taskTable = null
// タグの色の表（tag-colors.mjs の tagColorTable。0.1.5 M4）。読めていないときは null。
let tagColors = null

// タスクのノートの「関連」の欄（0.1.5 N2b。refreshRelated）が持つもの。
// タスクの一覧が、一度も読めていないうちに読めなかったか（欄に「タスクの一覧を読めませんでした」と出す）。
let taskListFailed = false
// このノートへのリンクがあるノート（GET /api/backlinks の返事に、問い合わせたパスを付けたもの）。読めなかったときは前の中身を残す。
let relatedLinks = null
// リンクを読めなかったノートのパス（前の中身がないときだけ「読めませんでした」と出す）。
let relatedLinksFailed = null
// 使っているリンクの返事を頼んだ順の番号と、これまでに頼んだ数（古い返事で新しい中身を上書きしないため）。
let relatedLinksSeq = 0
let relatedAsked = 0
// 問い合わせは、呼んだときに開いていたノートについて聞き、返事にそのパスを付ける。
// 成功は、今のノートについてのものなら最後に頼んだものでなくても使い、失敗は最後に頼んだものだけを見る（nextRelatedLinks）。
const relatedLoader = createLatestLoader(
  async () => {
    const path = currentPath
    if (!path) return null
    const result = await request(`/api/backlinks?path=${encodeURIComponent(path)}`)
    return result.ok ? { ...result.data, path } : null
  },
  { accept: (data) => Array.isArray(data?.notes) && typeof data.path === 'string' },
)


// 一覧（GET /api/tasks の tasks）から表を作り、開いているエディターへ渡す。見た目が同じ表なら、エディターは描き直さない（taskTableField）。
function applyTaskTable(tasks) {
  const next = buildTaskTable(tasks)
  if (!next) return
  taskTable = next
  view?.dispatch({ effects: setTaskTable.of(next) })
  // 押してすぐ変えた見た目（サブタスクの取り消し線）も、「関連」の欄にそろえる。問い合わせはしない。
  showRelated()
}

// タスクの一覧の読み込み（K3）。サイドバー、チェックボックスの表、日付の区分は、どれもこの1つの読み込みを使う。
// 左右の枠のどちらでも、サイドバーを隠していても読む（チェックボックスの表に要るため）。
// 最後に頼んだものの返事だけを表とサイドバーに使う。読めなかったときは前の一覧を残す。
const taskLoader = createLatestLoader(async () => {
  const result = await request('/api/tasks')
  return result.ok ? result.data : null
})
// サーバーの一覧と、押したばかりで書き終わっていないタスクの状態。見せるのは taskView.shown()。
const taskView = createTaskView()

// 読み直す。頼んだ人には自分の返事（{ tasks, truncated, soonDays }。読めなければ null）を返す。
// きっかけ：起動、60秒ごと、画面に戻ったとき、タスクを作った・消した・Tasks の下を保存したとき、チェックを書いたあと、
// 反対の枠からの知らせ、ほかのノートを保存したとき（リンクを手で消すと「外れた」に変わるため。少し待ってまとめる）。
async function refreshTasks() {
  const finishSide = PANE === 'right' ? null : taskSide.start()
  const { data, latest } = await taskLoader.load()
  if (!latest) return data
  if (data) {
    taskView.setServer(data)
    taskListFailed = false
    applyTaskTable(taskView.shown().tasks)
  } else if (!taskView.shown()) {
    taskListFailed = true
  }
  finishSide?.(data ? taskView.shown() : null)
  // 「関連」の欄も読み直す（60秒ごと・画面に戻ったとき・保存したとき・反対の枠からの知らせが、どれもここを通る。設計2-7）。
  refreshRelated().catch(() => {})
  refreshOutlineLinks().catch(() => {})
  return data
}

// ---- タスクのノートの「関連」の欄（0.1.5 N2b） ----

// 今のノートがタスクのノートなら、その「関連」の欄の中身。タスクのノートでなければ null。
function relatedNow() {
  if (!view || !currentPath) return null
  const front = frontmatterBlock(view.state.doc.sliceString(0, Math.min(view.state.doc.length, 20000)))
  const items = front ? parseFrontmatter(front).items : null
  if (!items || !isTaskItems(items)) return null
  // 親は、プロパティ欄のリンクと同じ解き方で解いたものを渡す（一覧の parentPath が決まらないときに使う。設計1-1）。
  const parents = items.filter((item) => item.key === 'parent')
  const parentLink = parents.length === 1 ? propLinkTarget({ notePath: currentPath, key: 'parent', value: parents[0].value, known }) : null
  const same = (data) => data && pathKey(data.path) === pathKey(currentPath)
  return relatedView(currentPath, {
    taskList: taskView.shown(),
    taskFailed: taskListFailed,
    links: same(relatedLinks) ? relatedLinks : null,
    linksFailed: relatedLinksFailed !== null && pathKey(relatedLinksFailed) === pathKey(currentPath),
    parentLink,
  })
}

// 持っているものだけで欄を組み立て直す（問い合わせない）。
function showRelated() {
  view?.dispatch({ effects: setTaskRelated.of(relatedNow()) })
}

// 欄を組み立て直してから、リンクを問い合わせ、届いたらもう一度組み立てる。タスクのノートでなければ問い合わせない。
// タスクの一覧とリンクのどちらが先に届いても、届いたほうから出す。返事は、今のノートについてのものだけ使う。
async function refreshRelated() {
  showRelated()
  if (!view?.state.field(taskRelatedField, false)) return
  const seq = ++relatedAsked
  const answer = await relatedLoader.load()
  if (!currentPath) return
  const state = { links: relatedLinks, linksSeq: relatedLinksSeq, failed: relatedLinksFailed }
  const next = nextRelatedLinks(state, { ...answer, seq }, currentPath)
  if (next === state && !answer.latest) return
  relatedLinks = next.links
  relatedLinksSeq = next.linksSeq
  relatedLinksFailed = next.failed
  showRelated()
}

// サーバーのタスクの一覧（GET /api/tasks の tasks）。読めなければ null。表とサイドバーも、この返事でそろえる。
async function loadTaskList() {
  const data = await refreshTasks()
  return data ? data.tasks : null
}

// 押してすぐ変えた見た目（または戻した見た目）を、表とサイドバーに出す。
function showTaskView() {
  const shown = taskView.shown()
  if (!shown) return
  applyTaskTable(shown.tasks)
  if (PANE !== 'right') taskSide.update(shown)
}

// タスクのチェックボックス（ほかのノートのリンク・サイドバー）を押した（K3、設計10）。done：押したあとの状態（true なら完了にする）。
// すぐ見た目を変え、書けなければ一覧の状態に戻して知らせる。書くのはタスクのノート1つだけ。道を選ぶのは左の枠（右は左に頼む）。
async function checkTask(path, done) {
  if (typeof path !== 'string' || !path) return
  const task = taskOfList(taskView.shown()?.tasks, path)
  // 書いている途中に同じ向きで押したときは、何もしない。反対に押したら、あとの分だけを見せる（サーバーも、前の分をやめる）。
  const press = taskView.begin(path, optimisticStatus(task, done), done)
  if (!press) return
  showTaskView()
  let outcome
  try {
    outcome = PANE === 'right' ? await askLeftToCheck(path, done) : await setTaskDone(path, done)
  } catch {
    outcome = { ok: false, message: TASK_CHECK_FAILED(done) }
  }
  if (!taskView.isLast(path, press)) return
  if (outcome.ok) taskView.succeed(path, outcome.status)
  else taskView.fail(path)
  showTaskView()
  if (!outcome.ok && outcome.message) showMessage(outcome.message)
  refreshTasks().catch(() => {})
}

// 今見せている一覧の照合の表（開いているノートが押したタスクかを見るとき用。中1）。一覧がまだなければ null。
const shownTaskTable = () => buildTaskTable(taskView.shown()?.tasks)

// タスクのノートに入れる変更の印。「元に戻す」の履歴には積まない（設計12）。
const taskCheckAnnotations = () => [taskCheckEdit.of(true), Transaction.addToHistory.of(false)]

// この枠のエディターを、task-write.mjs の applyTaskDoneInEditor に渡す受け口。
const taskEditor = {
  path: () => (view ? currentPath : null),
  table: shownTaskTable,
  // 表のマスやプロパティ欄を編集している最中は、打っている文字とぶつからないよう書き換えない。
  // 右の枠（iframe）は、フォーカスが左へ移っても activeElement が最後の欄のまま残るので、この枠にフォーカスがあるときだけ見る。
  busy: () => !canConvertNow() || Boolean(document.hasFocus() && document.activeElement?.closest?.('.cm-cell-editing, .cm-props')),
  text: () => view.state.doc.toString(),
  session: () => ({ view, path: currentPath, saver }),
  same: (session) => session.view === view && session.path === currentPath,
  insert(change) {
    const target = view
    const notePath = currentPath
    const tr = view.state.update({ changes: change, annotations: taskCheckAnnotations() })
    if (!tr.docChanged) return null
    view.dispatch(tr)
    const after = view.state.doc
    return {
      revert() {
        if (target !== view || notePath !== currentPath || view.state.doc !== after) return false
        view.dispatch({ changes: tr.changes.invert(tr.startState.doc), annotations: taskCheckAnnotations() })
        return true
      },
    }
  },
  flush: async (session) => {
    await session.saver?.flush()
  },
  savedClean: () => savedClean(),
  read: (path) => api.read(path),
  confirm: (path, done) => writeClosedTask(path, done, { read: api.read, write: checkOnServer }),
}

const checkOnServer = (path, _text, hash, done) => api.check(path, done, hash)

// 左の枠で、タスクのノートの status を書き換える道を選ぶ（設計12。道の選び方は task-write.mjs）。返り値：{ ok, status, message }。
const lastTaskPress = new Map() // タスクのパス → 最後に押した分の印
function setTaskDone(path, done) {
  const press = {}
  lastTaskPress.set(path, press)
  return chooseTaskWrite(path, done, {
    table: shownTaskTable,
    leftPath: () => (view ? currentPath : null),
    rightPath: () => (split?.isOpen() ? rightState.path : null),
    applyLeft: (target, value) => applyTaskDoneInEditor(target, value, taskEditor),
    askRight: (target, value) => askRightToApply(target, value),
    read: (target) => api.read(target),
    write: checkOnServer,
    last: () => lastTaskPress.get(path) === press,
  })
}

const rightApplyWaiters = createReplyWaiters()
const askRightToApply = createRightAsker({ waiters: rightApplyWaiters, post: (message) => split.post(message), type: MSG.TASK_APPLY })

// 右の枠で：左から頼まれた変更を入れる。期限を過ぎていれば入れずに捨てる。
function applyForLeft(data) {
  return answerApplyRequest(data, {
    apply: (path, done) => applyTaskDoneInEditor(path, done, taskEditor),
    reply: (answer) => toLeft({ type: MSG.TASK_APPLIED, ...answer }),
  })
}

// 右の枠から左へ：チェックを書いてもらう（道は左が選ぶ）。左が右に頼み直して、保存を待つ分も含めて待つ。
const leftCheckWaiters = createReplyWaiters()
function askLeftToCheck(path, done) {
  const { id, promise } = leftCheckWaiters.wait(TASK_APPLY_MS + TASK_SAVE_MS + 10_000, {
    ok: false,
    message: t('main.task.checkUnknown'),
  })
  toLeft({ type: MSG.TASK_CHECK, id, path, done: done === true })
  return promise
}

// 左の枠で：右の枠から頼まれたチェックを書き、結果を返す。
function checkForRight(data) {
  return answerCheckRequest(data, { setTaskDone, reply: (answer) => split?.post({ type: MSG.TASK_CHECKED, ...answer }) })
}

// 保存し終えて、書きかけが残っていないか。
function savedClean() {
  return Boolean(saver) && !saver.isStopped() && CLEAN_STATES.has($('status').dataset.state)
}

// タスクのノートを順にゴミ箱へ移す。先頭（消すタスク）を移せなければ、子は移さない。
// 右の枠でそのノートを開いていれば、先に右の書きかけを保存して右の枠を閉じる（trashItem と同じ流れ）。
// open：右の枠から移したとき、左でそのどれかを開いていれば左で開き直すノート（リンク元。なければ null で何も開いていない画面）。
// tasks：移す前に読んだタスクの一覧。開いているノートが移すノートかを、照合の表で決める（大文字小文字だけ違う別のタスクと取り違えない。小2・小3）。
async function trashTaskNotes(paths, { open = null, tasks = null } = {}) {
  const table = buildTaskTable(tasks)
  if (PANE !== 'right' && split?.isOpen() && rightState.path && mayBeAmong(rightState.path, paths, table)) await closeSplit()
  // 右の枠から移すときは、左で同じノートを開いていれば、先に左の書きかけを保存してもらう（ゴミ箱のノートに入れるため）。
  // 保存しきれなかったときは、左の一時保存に残る（打った文字をなくさない）。
  if (PANE === 'right') await askLeftToSave(paths)
  const moved = []
  const failed = []
  for (const [index, path] of paths.entries()) {
    const done = await request('/api/trash', { method: 'POST', body: JSON.stringify({ path }) }).catch(() => ({ ok: false }))
    if (done.ok) moved.push(path)
    else if (index === 0) {
      failed.push(...paths)
      break
    } else failed.push(path)
  }
  // 「取り消す」の相手がゴミ箱へ行ったら、もう取り消せないので知らせを閉じる。
  if (lastTask && mayBeAmong(lastTask.taskPath, moved, table)) {
    lastTask = null
    hideTaskNotice()
  }
  // ゴミ箱へ移したタスクは、Cmd+Z で作る前まで戻っても「Tasks に残っています」とは言えないので、見るのをやめる。
  madeTasks = madeTasks.filter((task) => !mayBeAmong(task.taskPath, moved, table))
  // 左が、開いているノートが移したノートかを移す前の表で決められるよう、移す前の一覧のパスも渡す。
  const taskPaths = Array.isArray(tasks) ? tasks.map((task) => task?.path).filter((path) => typeof path === 'string') : null
  if (PANE === 'right' && moved.length) toLeft({ type: MSG.TRASHED, paths: moved, open, taskPaths })
  return { moved, failed }
}

// 右の枠でゴミ箱へ移したノートを左で開いていたら、保存を止めて（消えたノートを書き戻さないように）開き直す。
// 開き直すノートがないときは、何も開いていない画面に戻す。右の枠が知らせを見せている間は、枠が閉じるまで待つ
// （すぐ読み込み直すと、右の枠の知らせごと消えるため）。
let reloadAfterSplit = false
async function trashedElsewhere({ paths, open, taskPaths }) {
  if (PANE === 'right' || !Array.isArray(paths)) return
  // 左のファイル一覧・サイドバー・リンクの見た目は、開いているノートに関係なく読み直す。
  refreshAfterTasks().catch(() => {})
  // 比べるのは、右の枠が移す前に読んだ一覧の表（なければ表なし。大文字小文字だけ違うときは、前と同じく同じノートとみなす）。
  const table = Array.isArray(taskPaths) ? buildTaskTable(taskPaths.map((path) => ({ path }))) : null
  if (!currentPath || !mayBeAmong(currentPath, paths.filter((path) => typeof path === 'string'), table)) return
  // 本人が左でもう別のノートを開きにいっていれば（右でゴミ箱へ移している間に押した）、戻り先は開かない（-1 で始めると、すぐやめる）。
  const start = openingCount > 0 ? -1 : openRequest
  saver?.close()
  saver = null
  // 左で前に開いていたノートを優先し、なければ右から渡されたリンク元のノートを開く（0.1.5 J）。
  if (await openAfterTrash(currentPath, paths, typeof open === 'string' ? open : null, start)) return
  if (split?.isOpen()) {
    reloadAfterSplit = true
    // 枠が閉じるまでの間に打った文字は、保存も一時保存もされないので、打てないようにしておく。
    // 別のノートを開けば（openNote）、読み込み直しはやめる。
    editable = false
    view?.dispatch({ effects: [editableSlot.reconfigure(editableExtensions(false)), setNoteBusy.of(true)] })
    const banner = $('banner')
    banner.hidden = false
    banner.textContent = t('main.trashedRight')
  } else location.href = '/'
}

// 右の枠から：左で paths のどれかを開いていれば、左に書きかけを保存してもらう。返事は { dirty }（5秒たっても返事がなければ dirty）。
// 頼みごとに id を付け、返事は同じ id の待ちだけを解く（切れたあとに遅れて来た返事で、次の待ちを解かないように）。
const leftSaveWaiters = createReplyWaiters()
function askLeftToSave(paths) {
  const { id, promise } = leftSaveWaiters.wait(5_000, { dirty: true })
  toLeft({ type: MSG.SAVE_LEFT, id, paths })
  return promise
}

// 左の枠で：右の枠から頼まれたら、開いているノートが paths のどれかのときだけ保存して返事をする。
async function saveForRight({ id, paths }) {
  let dirty = false
  try {
    if (currentPath && Array.isArray(paths) && paths.some((path) => typeof path === 'string' && pathKey(path) === pathKey(currentPath))) {
      commitOpenField()
      await saver?.flush()
      dirty = Boolean(saver) && !CLEAN_STATES.has($('status').dataset.state)
    }
  } finally {
    split?.post({ type: MSG.LEFT_SAVED, id, dirty })
  }
}

// 移したあと：知らせ、両方の枠のファイル一覧・サイドバー・リンクの見た目を読み直す。読み直しの失敗は、次の読み直しで追いつくので知らせない。
async function afterTaskTrash({ title, rootPath, result, undo, unlinked, sourceName = '' }) {
  const rootMoved = result.moved.some((path) => pathKey(path) === pathKey(rootPath))
  if (rootMoved) showDeleteNotice(deletedText({ title, movedChildren: result.moved.length - 1, undo, unlinked, sourceName, keyLabel }))
  if (result.failed.length) showMessage(trashFailedNotice({ failed: result.failed, rootMoved, unlinked, undo, sourceName, keyLabel }))
  try {
    await refreshNotes()
    redrawLinks()
    tasksSaved()
  } catch {
    // 何もしない
  }
}

function showDeleteNotice(text) {
  taskNotice = { kind: 'deleted' }
  const notice = $('task-notice')
  notice.replaceChildren(document.createTextNode(text), bannerButton(t('main.close'), hideTaskNotice))
  notice.hidden = false
}

// 月のノートなどの行のリンク（→タスク）から削除する。リンクを外す変更（履歴に積む）→ すぐ保存 → ゴミ箱へ。
async function deleteTaskFromLink(info) {
  if (taskBusy) return
  if (!canConvertNow()) {
    showMessage(t('main.del.busy'))
    return
  }
  taskBusy = true
  const path = currentPath
  const target = view
  try {
    const list = await loadTaskList()
    if (!list) {
      showMessage(t('main.del.noList'))
      return
    }
    const task = findTask(list, info.taskPath)
    if (!task) {
      showMessage(t('main.del.notTask'))
      return
    }
    const children = collectDescendants(list, task.path)
    const title = taskTitleOf(task)
    // 開いているノートがリンク元（parent があれば親、なければ goal）でなければ、参照として書いたリンクから消している。
    // そのときは、リンク元の中のリンクも「このタスクを削除」と同じ手順で外す（外せないときは理由を確認の文に書く）。
    const own = sourceNoteOf(task, known)
    const extra = own && !sameOpenNote(currentPath, own.path, known) ? await sourceUnlinkPlan(task, list) : null
    const also = extra && extra.unlink !== 'none-source' ? extra : null
    const choice = await askChoice(deleteQuestion({ title, childCount: children.length, unlink: 'line', also }), deleteChoices(children.length))
    if (!choice) return
    if (path !== currentPath || target !== view || !canConvertNow()) {
      showMessage(t('main.del.changed'))
      return
    }
    if (!relocateLink(view.state.doc.toString(), info, { notePath: currentPath, taskPath: task.path, known, tasks: list })) {
      showMessage(t('main.del.linkMissing'))
      return
    }
    // 先にリンク元のリンクを外す（外せなければ、何も変えずにやめる）。
    let sourceUnlinked = ''
    if (also?.unlink === 'source') {
      if (!(await unlinkInSource(also.source, task, also.sourceName, list))) return
      sourceUnlinked = also.sourceName
      if (path !== currentPath || target !== view || !canConvertNow()) {
        showMessage(t('main.del.sourceThenChanged', { name: sourceUnlinked }))
        return
      }
    }
    const at = relocateLink(view.state.doc.toString(), info, { notePath: currentPath, taskPath: task.path, known, tasks: list })
    if (!at) {
      showMessage(sourceUnlinked
        ? t('main.del.sourceThenLineMissing', { name: sourceUnlinked })
        : t('main.del.linkMissing'))
      return
    }
    const range = unlinkRange(at.lineText, at.lineFrom, at.from, at.to)
    commitOpenField()
    view.dispatch({ changes: { ...range, insert: '' }, annotations: [isolateHistory.of('full'), Transaction.userEvent.of('delete.task')] })
    await saver?.flush()
    if (!savedClean()) {
      showMessage(t('main.del.notSaved') + sourceLinkNote(sourceUnlinked))
      return
    }
    const paths = [task.path, ...(choice === 'all' ? children.map((child) => child.path) : [])]
    const result = await trashTaskNotes(paths, { open: path, tasks: list })
    await afterTaskTrash({ title, rootPath: task.path, result, undo: true, unlinked: true, sourceName: sourceUnlinked })
  } catch {
    showMessage(t('main.del.failed'))
  } finally {
    taskBusy = false
  }
}

// リンク元のノート（parent があれば親、なければ goal）の中のリンクを外せるか調べる。
// unlink：'source'（ちょうど1つあるので外せる）・'none-count'（0 か 2つ以上）・'none-editable'（編集できない）・'none-missing'（見つからない）・'none-source'（goal も parent もない）。
// list：タスクの一覧（リンクがこのタスクを指すかを、一覧で1つに決まるときだけ大文字小文字を問わずに見るため）。
async function sourceUnlinkPlan(task, list) {
  const source = sourceNoteOf(task, known)
  const sourceName = source ? source.path.split('/').at(-1).replace(/\.md$/i, '') : ''
  let unlink = source ? 'none-missing' : 'none-source'
  let linkCount = 0
  if (source?.exists) {
    const note = await api.read(source.path).catch(() => null)
    if (note && !note.editable) unlink = 'none-editable'
    else if (note) {
      const plan = planUnlinkInNote(note.text, source.path, task.path, known, list)
      linkCount = plan.count
      unlink = plan.change ? 'source' : 'none-count'
    }
  }
  return { source, sourceName, unlink, linkCount }
}

// リンク元のノートの中のリンクを、今の保存の経路（PUT /api/note のハッシュ照合）で外す。外せなければ知らせて false。
// 確かめている間に変わっていてもよいよう、読み直してから外す。ハッシュが合わなければ（書き換えられた）外さない。
async function unlinkInSource(source, task, sourceName, list) {
  const fresh = await api.read(source.path).catch(() => null)
  const plan = fresh?.editable ? planUnlinkInNote(fresh.text, source.path, task.path, known, list) : null
  if (!plan?.change) {
    showMessage(t('main.del.sourceGone', { name: sourceName }))
    return false
  }
  const next = fresh.text.slice(0, plan.change.from) + fresh.text.slice(plan.change.to)
  const saved = await api.write(source.path, next, fresh.hash).catch(() => null)
  if (!saved || saved.conflict) {
    showMessage(t('main.del.sourceConflict', { name: sourceName }))
    return false
  }
  return true
}

// 開いているタスクのノートを削除する（プロパティ欄の「このタスクを削除」）。
// リンクを外す相手は parent があれば親のノート、なければ goal のノート。その中でこのタスクを指すリンクがちょうど1つなら外す。
// 開いていないノートなので、今の保存の経路（PUT /api/note のハッシュ照合）で書き換える。
// expected：「リンクが外れたタスク」から渡されたときの、そのタスクのパス。開いているノートが一覧でそのタスクでなければやめる（中1）。
async function deleteThisTask(expected = null) {
  if (taskBusy) return
  if (!view || !currentPath || !editable || !saver || saver.isStopped()) {
    showMessage(t('main.del.cantNow'))
    return
  }
  taskBusy = true
  const taskPath = currentPath
  try {
    commitOpenField()
    await saver.flush()
    const list = await loadTaskList()
    const task = list ? findTask(list, taskPath) : null
    if (!task) {
      showMessage(t(list ? 'main.del.notInList' : 'main.del.noList'))
      return
    }
    if (typeof expected === 'string' && task.path !== expected) {
      showMessage(t('main.del.otherNote'))
      return
    }
    const children = collectDescendants(list, task.path)
    const title = taskTitleOf(task)
    const { source, sourceName, unlink, linkCount } = await sourceUnlinkPlan(task, list)
    const choice = await askChoice(deleteQuestion({ title, childCount: children.length, unlink, sourceName, linkCount }), deleteChoices(children.length))
    if (!choice) return
    if (taskPath !== currentPath) {
      showMessage(t('main.del.openedOther'))
      return
    }
    // これより後（リンクを外す・保存する・ゴミ箱へ移す間）に本人が別のノートを押したら、戻り先は開かない。
    // 本人がもう別のノートを開いている途中なら（openingCount）、すぐやめる（右の知らせを受けたときと同じ。小5）。
    const start = openingCount > 0 ? -1 : openRequest
    let unlinked = false
    if (unlink === 'source') {
      if (!(await unlinkInSource(source, task, sourceName, list))) return
      unlinked = true
    }
    commitOpenField()
    await saver?.flush()
    const paths = [task.path, ...(choice === 'all' ? children.map((child) => child.path) : [])]
    const result = await trashTaskNotes(paths, { open: source?.exists ? source.path : null, tasks: list })
    if (result.moved.some((path) => pathKey(path) === pathKey(task.path))) {
      // 開いていたノートがなくなったので、この枠でその前に開いていたノートへ戻る。なければリンク元のノートを開く
      // （0.1.5 J。openNote が今の保存の仕組みを閉じる）。どちらも開けなければ、左は知らせを見せてから何も開いていない画面に戻し、
      // 右の枠は枠を閉じてもらう。
      if (!(await openAfterTrash(task.path, result.moved, source?.exists ? source.path : null, start))) {
        // 移せなかったサブタスクがあれば、同じ知らせに書き添える（このあと画面を移るので、afterTaskTrash は通らない）。
        const failed = result.failed.length ? '\n' + trashFailedNotice({ failed: result.failed, rootMoved: true, keyLabel }) : ''
        await showMessage(deletedText({ title, movedChildren: result.moved.length - 1, undo: false, unlinked, keyLabel }) + failed)
        saver?.close()
        saver = null
        // 右の枠は、開いていたノートがなくなったので枠を閉じてもらう。左は何も開いていない画面に戻す。
        if (PANE === 'right') toLeft({ type: MSG.CLOSE })
        else location.href = '/'
        return
      }
    }
    await afterTaskTrash({ title, rootPath: task.path, result, undo: false, unlinked })
  } catch {
    showMessage(t('main.del.failed'))
  } finally {
    taskBusy = false
  }
}

// ---- サイドバーの「タスク」（段階1-E2）。左の枠だけで使う ----

// 部品と右の列を押したときの操作。add（仕事を足す）、make(期間の名前)（ノートを1枚作る）、check(仕事の id, 終わったか) は、入れた分だけ画面に出る・押せるようになる。
const polarisActions = {
  open: (path, event) => openHref(hrefOf(path), event.metaKey || event.ctrlKey, { propLink: true }),
  add: () => addPolarisTask(),
  make: (name) => makePolarisNote(name),
  check: (id, done) => polarisCheck.press(id, done),
}

function openFromTaskSide(path, event) {
  openIn(targetPane({ meta: event.metaKey || event.ctrlKey, from: 'sidebar', active: activePane() }), path)
  // 狭い幅では右の列が本文に重なるので閉じる（次回の表示の設定は変えない）。
  closeSideIfNarrow()
}

const taskSide = createTaskSide({
  box: $('tasks-side'),
  store: storage,
  keyOf: (name) => `${name}:${vaultName}`,
  today: todayText,
  onOpen: (path, event) => openFromTaskSide(path, event),
  onTrash: (path) => trashUnlinkedTask(path),
  onCreate: () => createTaskFromSide(),
  onCheck: (path, done) => checkTask(path, done),
  polarisAct: { ...polarisActions, open: (path, event) => openFromTaskSide(path, event), insert: () => insertTodayBlock() },
  // 「直近」の日数を Vault の設定（settings.json の tasks.soonDays）に保存する。サイドバーは左の枠にしかないので、右には知らせない。
  onSoonDays: async (days) => {
    const result = await request('/api/settings', { method: 'PUT', body: JSON.stringify({ taskSoonDays: days }) })
    // 日数を知らない古いサーバーは、項目を捨てて 200 を返す。書いた中身に日数が入っていなければ、保存できなかったとする。
    return result.ok && result.data?.settings?.tasks?.soonDays === days
  },
})

// サイドバーとチェックボックスの表の読み直し（refreshTasks。サイドバーを隠していても、右の枠でも読む）。
// 返すのは、読み終わって描き直したときに終わる promise（起動したときの見せ直しで待つ。revealAfterPanelsLoad）。
function refreshTaskSide() {
  // タグの色も同じきっかけで読み直す（タグの欄を隠していても、右の枠でも。エディターの中のタグの色に要るため。M4）。
  loadTagColors().catch(() => {})
  return refreshTasks().catch(() => {}).then(scheduleSplitValues)
}

// ---- Polaris Planner と連動しているときの、本文の「今日」の部品と右の列（polaris/widget.mjs、polaris/side.mjs） ----
// 読み直すきっかけはタスクの一覧と同じ（refreshTaskSide の GET /api/settings のあと）と、ノートを開いたとき。
// 答えが前と同じなら、エディターも右の列も描き直さない（polarisField、task-side.mjs の draw）。

// 連動がオンか（settings.json の polaris.link）。
let polarisOn = false
// 日付 → GET /api/polaris?date= の答え。今日が変わったら捨てる。
const polarisViews = new Map()
let polarisToday = ''
// 連動が止まっている理由（Polaris Planner を外した、設定のファイルが読めない）。あるあいだは、オフと同じ画面にする。
let polarisStopped = null
let polarisAsked = 0
// タスクのフォルダー（「03_タスク」。Vault のいちばん上なら空）。連動していなければ空。その中へのリンクがある行は「タスクにする」で選べない。
let polarisTaskFolder = ''

// ノートの種類を見分ける、場所の決まり（答えの places）。まだ分からなければ null。
let polarisPlaces = null

// 部品に出す日。日のノートと、名前が日付のノートではその日、ほかのノートでは今日（Polaris Planner と同じ）。
function polarisDateOf(path) {
  const day = dailyDateOf(path, polarisPlaces)
  if (day) return day
  const name = path.split('/').at(-1).replace(/\.md$/i, '')
  return isValidDate(name) ? name : todayText()
}

// エディターの polarisField に入れるもの。
function polarisFor(path) {
  if (!polarisOn || polarisStopped || !path) return null
  const seen = polarisCheck.shown(polarisViews.get(polarisDateOf(path)) ?? null)
  // 目標の枠を出すかはサーバーが決める。開いているのが、その日のノートのときだけ。
  return { view: seen, frame: Boolean(seen?.daily.frame) && pathKey(seen.daily.path) === pathKey(path) }
}

// 仕事のチェックを押したとき（polaris/check.mjs）。
const polarisCheck = createPolarisCheck({
  save: (id) => saveBeforeCheck([id, polarisViews.get(polarisToday)?.daily.path]),
  send: (id, done) => requestWrite('/api/polaris/done', { id, done, date: todayText() }),
  accept(marks) {
    for (const [date, answer] of polarisViews) polarisViews.set(date, withDone(answer, marks))
  },
  show: () => showPolaris(),
  // 目標と仕事はすぐ、ほかの欄（時間割など）と反対の枠は、保存のあとと同じ道で読み直す。
  refresh() {
    refreshPolaris().catch(() => {})
    noteSaved()
  },
  tell: (key, params) => showMessage(t(key, params)),
})

// この枠で開いているノートの書きかけと、反対の枠で開いている paths のノートの書きかけを保存する。保存しきれなければ false。
async function saveBeforeCheck(paths) {
  commitOpenField()
  // 保存の途中に、ほかのアプリの変更と合わせたり、続きを打ったりすると、もう一度保存が要る。
  for (let i = 0; i < 3 && saver && !savedClean() && !saver.isStopped(); i += 1) await saver.flush()
  if (saver && !savedClean()) return false
  const others = paths.filter((path) => typeof path === 'string')
  if (PANE === 'right') return !(await askLeftToSave(others)).dirty
  if (!split?.isOpen() || !others.some((path) => pathKey(path) === pathKey(rightState.path))) return true
  return !(await split.save()).dirty
}

const sayRefused = (refuse) => refuse.map(({ key, params }) => t(key, params)).join('\n')

// 「仕事を足す」。書くのはサーバーだけで、今日のノートの行も、ファイルの変わりとしてエディターに届く。
async function addPolarisTask() {
  const seen = polarisViews.get(todayText())
  if (!seen) return void refreshPolaris().catch(() => {}) // 日付が変わったところ
  let left = ''
  let path = ''
  const added = await askPolarisTask({
    choices: projectChoices(seen.projects),
    date: todayText(),
    async submit(values) {
      if (!(await saveBeforeCheck([seen.daily.path]))) return t('polaris.form.unsaved')
      const { ok, data } = await request('/api/polaris/task', { method: 'POST', body: JSON.stringify({ ...values, today: todayText(), now: nowText() }) }).catch(() => ({ ok: false }))
      path = data?.path ?? ''
      if (ok) return null
      if (!data?.refuse) return t('polaris.form.unreached')
      if (!data.path) return sayRefused(data.refuse)
      left = sayRefused(data.refuse) // タスクは作れたので、画面を閉じてから、残ったことを知らせる
      return null
    },
  })
  if (!added) return
  await polarisWrote()
  if (left) return showMessage(left)
  // 今日の仕事なら、押したすぐ下に出る。ほかの日の分は、右の列を閉じていると見えないので知らせる。
  if (added.date !== todayText()) await refreshPolaris().catch(() => {})
  const notice = addedNotice(polarisViews.get(polarisToday), path, added, todayText())
  if (notice) showNotice(t(notice.key, notice.params))
}

// 期間のノートを作る前に、写す元になる計画のノートの書きかけを、反対の枠のものも保存する。保存しきれなければ false。
function savePlans() {
  const folder = polarisViews.values().next().value?.folders.sheets ?? ''
  return saveBeforeCheck([...(known ?? [])].filter((path) => path.startsWith(folder) || isPlanNote(polarisPlaces, path)))
}

// 部品の「作る」：期間のノートを1枚作り、目標を書けるように開く。作れないときの見せ方は、カレンダーから作るときと同じ（askLinked）。
let polarisMaking = false
async function makePolarisNote(name) {
  if (polarisMaking) return
  polarisMaking = true
  try {
    // 上の期間のノートに書きかけがあれば、新しいノートに写すものに入るように、先に保存する。
    if (!(await savePlans())) return showMessage(t('polaris.make.unsaved'))
    const { ok, data } = await request('/api/polaris/note', { method: 'POST', body: JSON.stringify({ name, today: todayText(), now: nowText() }) })
    if (ok) {
      await polarisWrote()
      await openIn(PANE, data.path, { focus: true })
    } else if (data?.error !== 'polaris') showMessage(t('main.cantCreate'))
    else await askLinked(name, data, PANE)
  } catch {
    showMessage(t('main.cantCreate'))
  } finally {
    polarisMaking = false
  }
}

// ノートを作ったあとの読み直し。一覧が先（新しいノートへのリンクが、ないノートの見た目にならないように）。
async function polarisWrote() {
  refreshPolaris().catch(() => {})
  await refreshNotes().catch(() => {})
  redrawLinks()
  tasksSaved()
  if (PANE === 'right') return
  drawCalendar().catch(() => {})
  if (timelineOn()) timelineSide.refresh()
}

// 聞く日。左の枠では今日（右の列に出す）と、開いているのが日のノートか、「今日」のブロックのあるノートなら、その日。
function polarisDates(today) {
  const shown = view && currentPath && (dailyDateOf(currentPath, polarisPlaces) || todayBlocks(view.state).length)
  return [...new Set([...(PANE === 'right' && polarisPlaces ? [] : [today]), ...(shown ? [polarisDateOf(currentPath)] : [])])]
}

async function refreshPolaris() {
  const asked = ++polarisAsked
  const today = todayText()
  if (today !== polarisToday) polarisViews.clear()
  polarisToday = today
  if (!polarisOn) {
    polarisTaskFolder = ''
    polarisStopped = null
    polarisPlaces = null
    polarisViews.clear()
    showPolaris()
    return
  }
  const seen = new Set()
  // 開いているノートの日は、場所の決まりが届いてから分かることがあるので、そのときはもう1回聞く。
  for (;;) {
    const dates = polarisDates(today).filter((date) => !seen.has(date))
    if (!dates.length) break
    for (const date of dates) seen.add(date)
    const answers = await Promise.all(dates.map(async (date) => {
      const { ok, data } = await request(`/api/polaris?date=${date}&today=${today}`).catch(() => ({ ok: false }))
      return ok ? { date, data } : null
    }))
    if (asked !== polarisAsked) return
    // 読めなかった日は、前の答えのまま。
    for (const answer of answers) {
      if (!answer?.data.on) continue
      polarisStopped = answer.data.active ? null : answer.data.notices[0]
      polarisTaskFolder = answer.data.active ? answer.data.folders.tasks.slice(0, -1) : ''
      polarisPlaces = answer.data.places ?? null
      if (answer.data.active) polarisViews.set(answer.date, answer.data)
    }
  }
  showPolaris()
}

function showPolaris() {
  view?.dispatch({ effects: setPolaris.of(polarisFor(currentPath)) })
  if (PANE === 'right') return
  const today = polarisOn && !polarisStopped ? polarisCheck.shown(polarisViews.get(polarisToday)) : null
  taskSide.setPolaris(today ? { view: today, noBlock: lacksTodayBlock(today) } : null)
  showPolarisStopped()
}

// 止まった理由の帯は、同じ理由では1回だけ出す（ブラウザーが覚える）。元に戻ったら忘れて、次に止まったときにまた出す。
function showPolarisStopped() {
  const key = `polaris-stopped:${vaultName}`
  const notice = $('polaris-notice')
  const why = polarisStopped ? t(polarisStopped.key, polarisStopped.params) : ''
  if (!why) {
    notice.hidden = true
    storage.remove(key)
    return
  }
  const reason = JSON.stringify(polarisStopped)
  if (storage.get(key, '') === reason) return
  storage.set(key, reason)
  notice.replaceChildren(document.createTextNode(why), bannerButton(t('main.close'), () => { notice.hidden = true }))
  notice.hidden = false
}

// 左で開いているのが、書き換えられる今日のノートで、「今日」のブロックも目標の枠もないか。
function lacksTodayBlock(today) {
  return canConvertNow() && offersBlock(today.daily) && pathKey(currentPath) === pathKey(today.daily.path) && !todayBlocks(view.state).length
}

// 右の列の「入れる」。今日のノートの本文の先頭に「今日」のブロックを入れる。ふつうの書き換えなので、Cmd+Z で戻せる。
function insertTodayBlock() {
  const today = polarisViews.get(polarisToday)
  if (!today || !lacksTodayBlock(today)) return
  const { state } = view
  const end = frontmatterEnd(state.doc)
  const from = end === null ? 0 : Math.min(end + 1, state.doc.length)
  const lead = end !== null && end === state.doc.length ? '\n' : ''
  const changes = state.changes({ from, insert: `${lead}\`\`\`polaris-planner\n今日\n\`\`\`\n\n` })
  view.dispatch({
    changes,
    // カーソルが入れる所にあっても、ブロックの後ろに残す（中や前に触れていると、部品にならず元の文字が見えるため）。
    selection: state.selection.map(changes, 1),
    effects: [setCursorQuiet.of(cursorQuiet(state)), EditorView.scrollIntoView(from, { y: 'nearest' })],
    userEvent: 'input',
  })
  showPolaris()
}

// ---- サイドバーの「タグ」（0.1.5 M3）。左の枠だけで使う ----

// 問い合わせが届かなかったとき（つながらないなど）は null にして、欄は前の一覧のままにする。
async function tagSideRequest(url) {
  try {
    const result = await request(url)
    return result.ok ? result.data : null
  } catch {
    return null
  }
}

const tagSide = createTagSide({
  box: $('tags-side'),
  store: storage,
  keyOf: (name) => `${name}:${vaultName}`,
  loadTags: () => tagSideRequest('/api/tags'),
  loadNotes: (name) => tagSideRequest(`/api/tags?name=${encodeURIComponent(name)}`),
  onOpen: (path, event) => openTagNote(path, event),
  // タグを右クリックしたときの色のメニュー（0.1.5 M4）。タグの欄は左の枠にしかないので、色を変えるのも左だけ。
  openMenu: (point, items, options) => showMenu(point, items, options),
  onColor: (name, color) => changeTagColor(name, color),
})

// ---- タグの色（0.1.5 M4、設計22） ----
// 色は Vault の settings.json の tags.colors にある。左右の枠のどちらでも、GET /api/settings で読む（refreshTaskSide のたび。
// 起動、60秒ごと、画面に戻ったとき、保存したとき、反対の枠からの知らせ）。色を変えるのは左のタグの欄だけで、変えたら右へ MSG.TAG_COLORS で知らせ、
// 右はすぐ読み直す（知らせが届かなくても、次の読み直しで追いつく）。

// 色を変える PUT を送るたび・終わるたびに1つ増やす。GET を送ったときと答えが届いたときで違えば、その GET の答えは捨てる
// （PUT より前に送った GET の古い答えで、変えたばかりの色を次の読み直しまで戻さないため）。
let tagColorEpoch = 0
let tagColorWrites = 0
let tagColorAsked = 0

// 持っている表と違えば、開いているエディターとタグの欄を描き直す（同じ中身なら、どちらも描き直さない）。
function applyTagColors(table) {
  if (sameTagColors(tagColors, table)) return
  tagColors = table
  view?.dispatch({ effects: setTagColors.of(table) })
  tagSide.setColors(table)
  timelineSide.setColors(table)
}

// 色を読み直す。読めなかったときは前の色のまま。
async function loadTagColors() {
  const asked = ++tagColorAsked
  const epoch = tagColorEpoch
  let result = null
  try {
    result = await request('/api/settings')
  } catch {
    result = null
  }
  if (!result?.ok) return
  // あとから送った GET がある・この GET のあとに PUT を送った（または送っている途中）なら、この答えは使わない。
  if (asked !== tagColorAsked || epoch !== tagColorEpoch || tagColorWrites > 0) return
  applyTagColors(tagColorTableOf(result.data?.settings))
  // キーの割り当ても同じ答えから読む（0.1.8 BL-044）。settings.json を読めないときは、既定のキーに戻して理由を出す。
  applyHotkeys(result.data?.settings?.hotkeys, result.data?.broken ? result.data.errors : [])
  // Polaris Planner と連動しているかも同じ答えから読み、目標と仕事を読み直す。オフなら、ここから先は何も聞かない。
  const linked = result.data?.settings?.polaris?.link === true
  if (linked || polarisOn) {
    const switched = linked !== polarisOn
    polarisOn = linked
    await Promise.all([refreshPolaris(), ...(switched && PANE === 'right' ? [renewRightPeriodicRoot()] : [])])
  }
}

// タグの欄のメニューで選んだ色を保存する。name はタグの名前、color は色の名前か null（色なし）。
// 保存できたかは返事の中身で見る（PUT の返事の settings に、選んだ色が入っているか。色なしなら入っていないか）。
// 断られたとき（settings.json のほかの項目に誤りがある、壊れているなど）は、サーバーの理由をそのまま知らせる。
async function changeTagColor(name, color) {
  tagColorEpoch += 1
  tagColorWrites += 1
  let result = null
  try {
    result = await request('/api/settings', { method: 'PUT', body: JSON.stringify({ tagColor: { name, color } }) })
  } catch {
    result = null
  } finally {
    tagColorWrites -= 1
    tagColorEpoch += 1
  }
  const table = result?.ok ? tagColorTableOf(result.data?.settings) : null
  if (!table || tagColorOf(table, name) !== color) {
    const errors = Array.isArray(result?.data?.errors) ? result.data.errors.filter((e) => typeof e === 'string' && e) : []
    const why = errors.length ? errors.join('\n') : result ? t('hotkeys.save.refused', { status: result.status }) : t('hotkeys.save.offline')
    showMessage(t('main.tagColorFailed', { why }))
    return
  }
  applyTagColors(table)
  if (split?.isOpen()) split.post({ type: MSG.TAG_COLORS })
}

// ---- キーの割り当て（0.1.8 BL-044。本人の決定 A-004 log-022） ----
// キーは Vault の settings.json の hotkeys にある。タグの色と同じ GET /api/settings で、同じきっかけに左右の枠のどちらでも読む（loadTagColors）。
// 変えたら反対の枠へ MSG.HOTKEYS で知らせ、反対の枠はすぐ読み直す。GET の古い答えを捨てる守りは、タグの色の数（tagColorEpoch・tagColorWrites）を一緒に使う。

// 最後に出した、キーを既定に戻した理由（60秒ごとの読み直しで、同じ知らせを出し直さないため）。
let hotkeyNotice = ''
// 開いているキーの設定画面（hotkey-settings.mjs。左の枠の上の段の #open-hotkeys で開く）。閉じていれば null。
let hotkeySettings = null
// 表示の言語の設定（auto・en・ja。NoteDock 全体で1つ）。ほかのフォルダーのエディターで変えることもあるので、設定の画面を開くたびに読み直す（openHotkeys）。
// 保存できたら、上の languageWatch に渡して、書きかけを保存してから読み込み直す（0.1.9）。switching はその答え（hotkey-settings.mjs の SWITCH_TEXT）。
let languageSetting = 'auto'
const languageChoice = {
  current: () => languageSetting,
  knowsAuto: knowsAutoLanguage,
  save: async (value) => {
    const saved = await saveLanguageSetting(request, value)
    if (!saved.ok) return saved
    languageSetting = value
    return { ok: true, switching: languageWatch ? await languageWatch.seen(value) : 'same' }
  },
}

// settings.json の hotkeys（value）を読んで、開いているエディターのキーと、ボタンの札のキーを差し替える。fileErrors は settings.json を読めなかった理由。
function applyHotkeys(value, fileErrors = []) {
  const next = resolveHotkeys(value, { mac: IS_MAC, builtins: BUILTIN_KEYS })
  const errors = [...fileErrors.filter((e) => typeof e === 'string' && e), ...next.errors]
  showHotkeyErrors(errors)
  if (sameHotkeys(hotkeys.keys, next.keys)) {
    const before = hotkeys
    hotkeys = { keys: hotkeys.keys, errors, clashes: next.clashes, written: writtenHotkeys(value) }
    // キーが同じでも、重複の印・まとめ・「既定に戻す」は変わることがある（開いている間に settings.json を外から変えたとき。0.1.9 のレビュー）。
    if (!sameHotkeyMarks(before, hotkeys)) hotkeySettings?.refresh()
    return
  }
  hotkeys = { keys: next.keys, errors, clashes: next.clashes, written: writtenHotkeys(value) }
  view?.dispatch({ effects: keysSlot.reconfigure(editorKeysFor(hotkeys.keys)) })
  applyHotkeyHints(document, hotkeys.keys, IS_MAC)
  hotkeySettings?.refresh()
}

// Polaris Planner と連動しているか（設定画面の欄）。{ installed, on, stopped, folder, problem }。設定画面を開くたびと、切り替えたあとに読み直す。
let polarisState = { installed: false, on: false }
async function readPolarisState() {
  try {
    const { ok, data } = await request(`/api/polaris?installed=1&today=${todayText()}`)
    if (ok) polarisState = { on: false, ...data }
  } catch {
    // 読めなければ、前に読んだ値のまま。
  }
}

// 連動を切り替える。今日のノートが切り替える前の場所にだけ残っていないかも聞く。サーバーが答えられるのはオンのあいだだけなので、オンは保存のあと、オフは保存の前に聞く。
async function savePolarisLink(on) {
  const askLeft = async () => {
    try {
      return (await request(`/api/polaris?switch=${on ? 'on' : 'off'}&today=${todayText()}`)).data?.left ?? null
    } catch {
      return null
    }
  }
  let left = on ? null : await askLeft()
  let result
  try {
    result = await request('/api/settings', { method: 'PUT', body: JSON.stringify({ polarisLink: on }) })
  } catch {
    return { ok: false, why: t('main.polaris.failed') }
  }
  if (!result.ok) return { ok: false, why: result.data?.errors?.join('\n') || t('main.polaris.failed') }
  polarisState = { ...polarisState, on }
  if (on) left = await askLeft()
  // 本文の部品と右の列もすぐ切り替える。右の枠は、GET /api/settings を読み直す知らせで追いつく。
  loadTagColors().catch(() => {})
  if (split?.isOpen()) split.post({ type: MSG.TAG_COLORS })
  await Promise.all([drawCalendar().catch(() => {}), readPolarisState()])
  applyPeriodicPanels()
  if (timelineOn()) timelineSide.refresh()
  return { ok: true, left }
}

async function openHotkeys() {
  if (hotkeySettings) return
  try {
    const { ok, data } = await request('/api/language')
    if (ok) languageSetting = languageSettingOf(data)
  } catch {
    // 読めなければ、前に読んだ値のまま開く。
  }
  await syncUpdate().catch(() => {})
  // デイリーノートの置き場の欄に出す、今の置き場（A-004 log-038）。
  await Promise.all([drawCalendar().catch(() => {}), readPolarisState()])
  if (hotkeySettings) return
  const periodic = {
    current: () => (typeof periodicState?.periodicRoot === 'string' ? periodicState.periodicRoot : null),
    layout: () => periodicState?.dailyLayout,
    choose: choosePeriodicRoot,
    linked: () => (polarisState.on && !polarisState.stopped ? polarisState : null),
  }
  const polaris = polarisState.installed || polarisState.on ? { state: () => polarisState, save: savePolarisLink } : null
  hotkeySettings = openHotkeySettings({ current: currentHotkeys, check: checkHotkey, change: changeHotkey, mac: IS_MAC, language: languageChoice, updates: updateChoice, noteWidth: noteWidthSetting, periodic, polaris, ask: (text) => putInChat?.(text), onClose: () => { hotkeySettings = null } })
}

// 使えなかったキーの理由を、閉じるボタン付きのお知らせで出す。文が前と同じなら出し直さない。右の枠では出さない（左が同じ設定を読んで出す）。
// 直って理由がなくなったら、出していたこの知らせを閉じる（ほかの知らせは閉じない）。
function showHotkeyErrors(errors) {
  const text = errors.join('\n')
  if (text === hotkeyNotice) return
  hotkeyNotice = text
  if (PANE === 'right') return
  if (text) showNotice(`${t('main.hotkeyNotice')}\n${text}`)
  else if ($('port-moved-notice').textContent.startsWith(t('main.hotkeyNotice'))) $('port-moved-notice').hidden = true
}

// 設定画面（hotkey-settings.mjs）が呼ぶもの。
// 今のキー：コマンド → キーの Map と、使えなかった理由。
function currentHotkeys() {
  return { keys: new Map(hotkeys.keys), errors: [...hotkeys.errors], marks: hotkeyMarks(hotkeys.keys, hotkeys.clashes, { mac: IS_MAC, builtins: BUILTIN_KEYS }), written: hotkeys.written }
}

// 1つのコマンドに key を選んだときに選べるか（null、invalid、conflict、unreachable。hotkeys.mjs の hotkeyProblem）。
function checkHotkey(id, key) {
  return hotkeyProblem(hotkeys.keys, id, key, { mac: IS_MAC, builtins: BUILTIN_KEYS })
}

// 1つのコマンドのキーを保存して、すぐ効かせる。key が null なら既定に戻す。id が null なら全部を既定に戻す。
// 使えないキー・ぶつかるキーは送らない。既定に戻すときも、既定のキーをほかのコマンドに移していればぶつかるので送らない。
// 返り値：{ ok: true, warning }（warning は届かないキーの知らせ、なければ null）か { ok: false, why }。
async function changeHotkey(id, key) {
  const problem = id !== null ? checkHotkey(id, key) : null
  if (problem && problem.kind !== 'unreachable') return { ok: false, why: problem.text }
  tagColorEpoch += 1
  tagColorWrites += 1
  let saved
  try {
    saved = await saveHotkey(request, id, key)
  } finally {
    tagColorWrites -= 1
    tagColorEpoch += 1
  }
  if (!saved.ok) return saved
  applyHotkeys(saved.hotkeys)
  if (PANE === 'right') toLeft({ type: MSG.HOTKEYS })
  else if (split?.isOpen()) split.post({ type: MSG.HOTKEYS })
  return { ok: true, warning: problem?.text ?? null }
}

// タグの欄のノートを開く。読み直すまでの間に消えたノートは、「新しく作りますか」と聞かずに知らせ、欄を読み直す
// （タグを書いたノートを押したのに、空のノートを作ることになるため）。Cmd キーを押しながらなら右の枠（タスクの欄と同じ）。
async function openTagNote(path, event) {
  const meta = Boolean(event?.metaKey || event?.ctrlKey)
  if (!(await noteExists(path))) {
    showMessage(t('main.noteNotFound'))
    refreshTagSide()
    return
  }
  openIn(targetPane({ meta, from: 'sidebar', active: activePane() }), path)
  // 狭い幅では右の列が本文に重なるので閉じる（次回の表示の設定は変えない）。
  closeSideIfNarrow()
}

// タグの欄の読み直し。隠しているときは読まない（tag-side.mjs が見る）。きっかけはタスクの欄と同じ
// （60秒ごと、画面に戻ったとき、ノートを保存したとき、欄を出したとき）。
function refreshTagSide() {
  return tagSide.refresh().catch(() => {}).then(scheduleSplitValues)
}

let noteSavedTimer = null
function noteSaved() {
  if (PANE === 'right') {
    toLeft({ type: MSG.NOTE_SAVED })
    return
  }
  clearTimeout(noteSavedTimer)
  // 右の枠にも知らせる（右で開いているタスクのノートの「関連」の欄を読み直すため。設計2-7）。右は読み直すだけで、送り返さない。
  noteSavedTimer = setTimeout(() => {
    refreshTaskSide()
    refreshTagSide()
    if (timelineOn()) timelineSide.refresh()
    if (split?.isOpen()) split.post({ type: MSG.NOTE_SAVED })
  }, 500)
}

// 「新しいタスク」：題名と期日を聞いて、goal も parent もないタスクのノートを作り、開く。
async function createTaskFromSide() {
  const input = await askNewTask(checkNewTask)
  if (!input) return
  const created = await request('/api/tasks', { method: 'POST', body: JSON.stringify({ title: input.title, due: input.due, created: todayText() }) }).catch(() => ({ ok: false }))
  if (!created.ok || typeof created.data?.path !== 'string') {
    showMessage(createFailedText(created.status, created.data?.error))
    return
  }
  await refreshNotes()
  tasksSaved()
  await openIn(targetPane({ meta: false, from: 'sidebar', active: activePane() }), created.data.path, { focus: true })
  closeSideIfNarrow()
}

// 開いているノート（左と、右の枠）の書きかけを保存してみる。返り値：保存しきれなかったノート [{ pane, path }]。
// 止めるかどうかは、そのノートが判定に関わるかで決める（unsavedBlockText）。
async function saveOpenNotes() {
  const stuck = []
  commitOpenField()
  await saver?.flush()
  if (saver && currentPath && !CLEAN_STATES.has($('status').dataset.state)) stuck.push({ pane: 'left', path: currentPath })
  if (split?.isOpen() && rightState.path && (await split.save()).dirty) stuck.push({ pane: 'right', path: rightState.path })
  return stuck
}

// 「リンクが外れたタスク」の「ゴミ箱へ」。外れたリンクはないので、リンクは外さずにノートをゴミ箱へ移す。
// 子がいれば一緒に移すか聞く。開いていて書き換えられるノートなら「このタスクを削除」と同じ流れにする。
async function trashUnlinkedTask(path) {
  if (taskBusy) return
  taskBusy = true
  let handOff = null
  try {
    // 判定はサーバーのファイルで決まるので、開いているノート（左と右）の書きかけを先に保存する。
    // 判定に関わるノート（このタスクと移すサブタスク、その goal・parent のノート）を保存しきれなければやめる。
    const stuck = await saveOpenNotes()
    const list = await loadTaskList()
    const checked = unlinkedTrashCheck(list, path)
    if (!checked.ok) {
      showMessage(checked.message)
      refreshTaskSide()
      return
    }
    const { task } = checked
    const children = collectDescendants(list, task.path)
    // 左で開いているノートで、書き換えられるなら「このタスクを削除」と同じ流れにする。編集できない（BOM つきなど）ときは、
    // 開いていないノートと同じ流れで移す（移したあとは何も開いていない画面に戻す）。
    // 開いているノートがこのタスクかは、一覧の表で決める（A.md を開いたまま a.md を押したときに、A.md を消さないように。中1）。
    // 大文字小文字だけ違い、表で同じとも別とも決まらないときは、開いているかもしれないノートを裏から移さないよう、やめる。
    const relation = currentPath ? noteRelation(currentPath, task.path, buildTaskTable(list)) : 'other'
    if (relation === 'maybe') {
      showMessage(t('main.del.maybeSame'))
      return
    }
    const handing = relation === 'same' && editable && saver && !saver.isStopped()
    // サブタスクは、ふだんは移すと決めてから（確認のあとで）確かめる。「このタスクを削除」へ渡すときは、そちらでは確かめないのでここで。
    const blocked = unsavedBlockText(stuck, { paths: [task.path, ...(handing ? children.map((child) => child.path) : [])], task, known, split: Boolean(split?.isOpen()) })
    if (blocked) {
      showMessage(blocked)
      return
    }
    if (handing) {
      handOff = task.path
      return
    }
    const title = taskTitleOf(task)
    const source = sourceNoteOf(task, known)
    const sourceName = source ? source.path.split('/').at(-1).replace(/\.md$/i, '') : ''
    const unlink = source?.exists ? 'none-count' : 'none-missing'
    const choice = await askChoice(deleteQuestion({ title, childCount: children.length, unlink, sourceName, linkCount: 0 }), deleteChoices(children.length))
    if (!choice) return
    // 確かめている間に書いた分も保存してから、まだ外れているかを確かめ直す（リンクを戻したのに移さないように）。
    const stuckAgain = await saveOpenNotes()
    const fresh = await loadTaskList()
    const again = unlinkedTrashCheck(fresh, path)
    if (!again.ok) {
      showMessage(again.message)
      refreshTaskSide()
      return
    }
    // 移すサブタスクは、確認の文で数えたもののうち、今もこのタスクの下にあるものだけ（確認の間に増えたものは移さない）。
    const moving = choice === 'all' ? confirmedChildren(children, collectDescendants(fresh, again.task.path)) : []
    const paths = [again.task.path, ...moving.map((child) => child.path)]
    const blockedAgain = unsavedBlockText(stuckAgain, { paths, task: again.task, known, split: Boolean(split?.isOpen()) })
    if (blockedAgain) {
      showMessage(blockedAgain)
      return
    }
    // 左で開いているノートを一緒に移すときは、移したあとは何も開いていない画面に戻す（保存は上で済ませた）。
    // 比べるのは、移す前の一覧（fresh）の表（移したあとの一覧では、消えた方がもう一方に引かれてしまう。小2）。
    const freshTable = buildTaskTable(fresh)
    const openGoes = Boolean(currentPath) && mayBeAmong(currentPath, paths, freshTable)
    const result = await trashTaskNotes(paths, { tasks: fresh })
    if (openGoes && mayBeAmong(currentPath, result.moved, freshTable)) {
      // 移せなかったサブタスクがあれば、同じ知らせに書き添える（このあと画面を移るので、afterTaskTrash は通らない）。
      const failed = result.failed.length ? '\n' + trashFailedNotice({ failed: result.failed, rootMoved: true, keyLabel }) : ''
      await showMessage(deletedText({ title, movedChildren: result.moved.length - 1, undo: false, unlinked: false }) + failed)
      saver?.close()
      saver = null
      location.href = '/'
      return
    }
    await afterTaskTrash({ title, rootPath: task.path, result, undo: false, unlinked: false })
  } catch {
    showMessage(t('main.del.trashFailed'))
  } finally {
    taskBusy = false
    // 「このタスクを削除」は taskBusy が立っていると何もしないので、下ろしてからすぐ渡す（間に await を挟まない）。
    if (handOff) deleteThisTask(handOff)
  }
}

async function drawCalendar() {
  const mine = ++calendarRequest
  const month = calMonth
  let result
  try {
    result = await request(`/api/periodic?month=${month}`)
  } catch {
    return
  }
  if (mine !== calendarRequest) return
  periodicState = result.ok ? result.data : null
  periodicStateMonth = month
  // 今日のノートの置き場が決まっていないVaultでは、ボタンも出さない（カレンダーの場所に案内を出す）。
  $('today-note').hidden = todayButtonHidden(periodicState)
  if (result.ok) {
    // 置き場が決まった・外れたと分かったら、カレンダーと時間割の欄の出し隠しを合わせ直す（設定画面で選んだとき、チャットで変えたあとの読み直し）。
    const before = noPeriodicRoot
    noPeriodicRoot = periodicState?.disabled === true
    if (before !== null && before !== noPeriodicRoot) applyPeriodicPanels()
  }
  renderCalendar()
}

function renderCalendar() {
  const box = $('calendar')
  if (box.hidden) return
  if (periodicState?.disabled) {
    const notice = document.createElement('p')
    notice.id = 'calendar-notice'
    notice.textContent = t('main.calendar.noRoot')
    const choose = document.createElement('button')
    choose.type = 'button'
    choose.id = 'calendar-choose'
    choose.textContent = t('main.calendar.chooseRoot')
    choose.addEventListener('click', () => choosePeriodicRoot())
    box.replaceChildren(notice, choose)
    return
  }
  // 今開いている日の印は、操作中の枠のノートに付ける。
  const model = calendarModel(calMonth, todayText(), openDateOf(rightActive() ? rightState.path : currentPath), periodicStateMonth === calMonth ? (periodicState ?? {}) : {})
  const part = (tag, className, text, extra = {}) => {
    const el = document.createElement(tag)
    if (className) el.className = className
    if (text !== undefined) el.textContent = text
    if (tag === 'button') el.type = 'button'
    Object.assign(el, extra)
    return el
  }
  const act = (el, handler) => {
    el.addEventListener('click', handler)
    return el
  }
  const open = (period, date) => async (event) => {
    await openPeriodicNote(period, date, { ask: !(period === 'daily' && date === todayText()), from: 'sidebar', meta: event.metaKey || event.ctrlKey })
    closeSideIfNarrow()
  }
  const go = (month) => () => {
    calMonth = month
    drawCalendar()
  }
  const mark = (el, has) => {
    if (has) el.classList.add('cal-has')
    return el
  }
  const head = part('div', 'cal-head')
  // 左に「2026年11月」、右に前後の月への矢印と「今日」を並べる（Obsidianのカレンダーと同じ並び）。
  head.append(
    act(mark(part('button', 'cal-title', model.title, { title: t('main.calendar.open', { name: model.title }) }), model.hasMonth), open('monthly', model.monthDate)),
    act(part('button', '', '‹', { title: t('main.calendar.prev') }), go(shiftMonth(calMonth, -1))),
    act(part('button', '', t('main.calendar.today'), { title: t('main.calendar.thisMonth') }), go(todayText().slice(0, 7))),
    act(part('button', '', '›', { title: t('main.calendar.next') }), go(shiftMonth(calMonth, 1))),
  )
  const grid = part('div', 'cal-grid')
  grid.append(part('span', 'cal-dow', 'W'))
  for (const dow of ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) grid.append(part('span', 'cal-dow', dow))
  for (const week of model.weeks) {
    grid.append(act(mark(part('button', 'cal-week', week.label, { title: t('main.calendar.open', { name: week.name }) }), week.hasNote), open('weekly', week.date)))
    for (const day of week.days) {
      const button = part('button', '', String(day.day))
      if (!day.inMonth) button.classList.add('cal-out')
      if (day.isToday) button.classList.add('cal-today')
      if (day.isOpen) button.classList.add('cal-open')
      mark(button, day.hasNote)
      if (day.isOpen) button.setAttribute('aria-current', 'date')
      button.title = day.date
      grid.append(act(button, open('daily', day.date)))
    }
  }
  box.replaceChildren(head, grid)
}

// ---- 時間割（0.1.7、BL-043） ----
// 今日のデイリーノートの「Today」の下の時刻の行を、右の列に縦の帯で出す。描くのは timeline-side.mjs、計算は timeline.mjs。
// 出す・隠すの設定はブラウザーとサーバーが覚える（timeline-shown。panel-memory.mjs。覚えた値がなければ、カレンダーと同じく広い窓だけ出す）。
// 予定が始まったときの知らせは、この設定が「出す」のときに出す。狭い窓でノートを開いて欄が閉じたときや、目次を出している間も出す。
// 置き場が決まっていないあいだは、そのあいだに上の段のボタンで自分で出したときだけ出す（A-004 log-038。periodicPanelShown）。
let timelineDefault = true
const timelineOn = () => periodicPanelShown(storage.get(panelKey('timeline-shown', noPeriodicRoot === true), null), noPeriodicRoot === true, timelineDefault) === true
// カレンダーも同じ。覚えた値がなければ、広い窓で始めたときだけ出す（timelineDefault）。
const calendarOn = () => periodicPanelShown(storage.get(panelKey('calendar-shown', noPeriodicRoot === true), null), noPeriodicRoot === true, timelineDefault) === true
// 日付のノートの置き場が決まっていないか（drawCalendar の答え。null はまだ分からない）。
let noPeriodicRoot = null

// 置き場が決まった・外れたときに、カレンダーと時間割の欄を、覚えた値（なければ既定）に合わせる。目次を出しているあいだは、閉じたときに戻す側を合わせる。
// 置き場が決まったときは、出ている欄を隠さない（periodicPanelAfterChange）。
function applyPeriodicPanels() {
  if (PANE === 'right') return
  const noRoot = noPeriodicRoot === true
  const outline = !$('outline').hidden
  const calendarShown = outline ? calendarUnderOutline : !$('calendar').hidden
  const timelineShown = outline ? timelineUnderOutline : !$('timeline').hidden
  // 640px 以下の窓では、閉じている欄をここでは開かない（開いたときに閉じて始めるのと同じ。A-004 proposals.md の24）。
  // 上の段のボタンで自分で出した欄は、出ているので残す。覚えた値は書き換えない。
  const calendar = periodicPanelAfterChange(calendarOn(), calendarShown, noRoot, isNarrow())
  const timeline = periodicPanelAfterChange(timelineOn(), timelineShown, noRoot, isNarrow())
  // 出ている欄を残したときは、出したものとして覚える（時間割の読み直しと予定の知らせ、次に開いたときが、出している欄に合うように）。
  if (calendar && !calendarOn()) panelMemory.set(panelKey('calendar-shown', noRoot), true)
  if (timeline && !timelineOn()) panelMemory.set(panelKey('timeline-shown', noRoot), true)
  if (outline) {
    calendarUnderOutline = calendar
    timelineUnderOutline = timeline
    return
  }
  if (calendar === $('calendar').hidden) showCalendar(calendar, { remember: false })
  if (timeline === $('timeline').hidden) showTimeline(timeline, { remember: false })
  else if (timeline) timelineSide.refresh()
}

// デイリーノートの置き場を、Vault の中のフォルダーの一覧から選んで保存する（A-004 log-038）。設定画面の欄と、カレンダー・時間割の欄の「置き場を選ぶ」から呼ぶ。
// 「使わない」は置き場の設定を消す（ひな形の設定も消える。本人の了承済み）。そのとき、置き場がないあいだに出した欄の覚えも消して、欄を隠す。
// 返り値：{ ok: true, root }（root は選んだフォルダー、使わないときは null）、やめたら null、保存できなければ { ok: false, why }。
async function choosePeriodicRoot() {
  await drawCalendar().catch(() => {})
  const start = typeof periodicState?.periodicRoot === 'string' ? periodicState.periodicRoot : ''
  const dir = await askPlace({
    title: t('main.periodicRoot.title'),
    folders: placeFolders(),
    start: start && placeFolders().includes(start) ? start : '',
    topLabel: vaultLabel || t('main.files.folder'),
    childFolders,
    searchFolders,
    confirm: t('main.periodicRoot.confirm'),
    whereText: (place) => t('main.periodicRoot.where', { place }),
    none: t('main.periodicRoot.none'),
    topNote: placeFolders().length ? t('main.periodicRoot.notTop') : t('main.periodicRoot.noFolders'),
  })
  if (dir === null) return null
  const root = dir === false ? null : dir
  let result
  try {
    result = await request('/api/settings', { method: 'PUT', body: JSON.stringify({ periodicRoot: root }) })
  } catch {
    return { ok: false, why: t('main.periodicRoot.failed') }
  }
  if (!result.ok) return { ok: false, why: result.data?.errors?.join('\n') || t('main.periodicRoot.failed') }
  if (root === null) {
    panelMemory.remove(panelKey('calendar-shown', true))
    panelMemory.remove(panelKey('timeline-shown', true))
  }
  await drawCalendar().catch(() => {})
  applyPeriodicPanels()
  if (timelineOn()) timelineSide.refresh()
  return { ok: true, root }
}

// 今日のノートを読む。置き場は POST /api/periodic/open の dryRun で調べるだけで、ノートは作らない。
// 左の枠で開いていれば、保存の前の打ちかけの文字を使う。
async function loadTimeline(day) {
  const probe = await request('/api/periodic/open', { method: 'POST', body: JSON.stringify({ period: 'daily', date: day, now: nowText(), dryRun: true }) })
  if (!probe.ok) return { state: probe.status === 409 ? 'disabled' : 'error' }
  if (!probe.data?.exists) return { state: 'missing' }
  const { path, heading } = probe.data
  if (view && currentPath === path) return { state: 'ok', path, text: view.state.doc.toString(), heading }
  const note = await api.read(path)
  return { state: 'ok', path, text: note.text, heading }
}

const timelineSide = createTimelineSide({
  box: $('timeline'),
  load: loadTimeline,
  notify: (text) => toast?.show(text),
  notifying: timelineOn,
  chooseRoot: () => choosePeriodicRoot(),
})

// 時間割に出しているノート（今日のノート、0時を過ぎて前の日の帯に続けているあいだは前の日のノートも）を左の枠で打っている間は、
// 少し待ってから打ちかけの文字で描き直す。
let timelineTextTimer = 0
function scheduleTimelineText() {
  if (PANE === 'right' || !timelineSide.shows(currentPath)) return
  clearTimeout(timelineTextTimer)
  timelineTextTimer = setTimeout(() => {
    if (view && timelineSide.shows(currentPath)) timelineSide.setText(view.state.doc.toString(), currentPath)
  }, 400)
}

function showTimeline(show, { remember = true } = {}) {
  $('timeline').hidden = !show
  if (remember) panelMemory.set(panelKey('timeline-shown', noPeriodicRoot === true), show)
  if (show) {
    closeOutline()
    $('timeline').hidden = false
    timelineSide.shown()
    timelineSide.refresh()
  }
}

function showCalendar(show, { remember = true } = {}) {
  $('calendar').hidden = !show
  if (remember) panelMemory.set(panelKey('calendar-shown', noPeriodicRoot === true), show)
  if (show) {
    closeOutline()
    $('calendar').hidden = false
    drawCalendar()
  }
}

// 欄を出したとき：欄の分だけファイルの一覧が縮むので、出す前に見えていた開いた行を、割合を当てたあとと、中身が届いたあとに見せ直す。
// 返すのは、欄の読み込みが届いたときに終わる promise（タグの欄は loading の付かない答えまで。起動したときの見せ直しでも待つ）。
function showSidePanel(id, show, key, remember, load) {
  const keep = show && $(id).hidden ? openRowInView() : null
  $(id).hidden = !show
  applyPanelSplit()
  if (remember) panelMemory.set(key, show)
  if (!show) return undefined
  closeOutline()
  $(id).hidden = false
  if (keep) scrollInFiles(keep, 'nearest')
  const loaded = load()
  if (keep) revealAfterLoad(loaded, currentPath)
  return loaded
}

function showTasksSide(show, { remember = true } = {}) {
  return showSidePanel('tasks-side', show, 'tasks-shown', remember, refreshTaskSide)
}

function showTagsSide(show, { remember = true } = {}) {
  return showSidePanel('tags-side', show, 'tags-shown', remember, () => refreshTagSide().then(() => tagSide.settled()))
}

function showFiles(show) {
  $('files').hidden = !show
  // 欄の高さの割合は、一覧を描いて開いた行を見せる前に当てる（MutationObserver を待つと、見せたあとで一覧の高さが変わる）。
  applyPanelSplit()
  panelMemory.set('files-shown', show)
  if (show) {
    closeOutline()
    $('files').hidden = false
    drawFiles()
    if (!$('calendar').hidden) drawCalendar()
  }
}

function drawFiles() {
  if (currentPath) revealInFiles(currentPath)
  else renderFiles()
}

function openSwitcher() {
  const dialog = $('switcher')
  const input = $('switcher-input')
  input.value = ''
  // 前に開いたときの本文の答えは使わない（そのあとでノートが変わっているかもしれないため）。
  switcherSearch = { query: null, result: null, failed: false }
  lastSwitcherQuery = null
  renderSwitcher('')
  if (!dialog.open) dialog.showModal()
  input.focus()
  Promise.all([refreshNotes(), loadRecent()]).then(() => renderSwitcher(input.value))
}

function renderSwitcher(query) {
  const list = $('switcher-list')
  const pasted = resolvePasted(query, rootPaths, allNotes, platform)
  const needle = pasted ? pasted.toLowerCase().normalize('NFC') : query.trim().toLowerCase().normalize('NFC')
  const source = needle ? notes.filter((note) => note.toLowerCase().normalize('NFC').includes(needle)) : startItems(recentNotes, notes).map((item) => item.path).concat(notes.slice(0, 30))
  // 名前に入っているものを先に並べてから、上限で切る。
  const nameHit = (note) => (note.split('/').at(-1).toLowerCase().includes(needle) ? 0 : 1)
  const ordered = needle ? [...source].sort((a, b) => nameHit(a) - nameHit(b)) : source
  const seen = new Set()
  const shown = []
  for (const note of ordered) {
    if (seen.has(note)) continue
    seen.add(note)
    shown.push(note)
    if (shown.length >= 50) break
  }
  // 別名が合ったノート（名前で出したノートは除く）。名前のノートのすぐ下に並べる。
  const aliasRows = pasted ? [] : aliasHits(aliasList, needle, notes, seen)
  const fresh = query.trim()
  // 新しいノートは、いま開いているノートと同じフォルダーに作る。パスのように見える文字からは作らない。
  const newPath = pasted ? null : newNotePath(query, defaultNoteDir(currentPath, noteFolders(notes)), allNotes)
  const rows = pasted ? [pasted] : [...shown, ...aliasRows.map((hit) => hit.path)]
  const aliasOf = new Map(aliasRows.map((hit) => [hit.path, hit.alias]))
  // パスを貼っても開けないときは、黙って空にせず理由を出す。
  if (!pasted && fresh.includes('/') && rows.length === 0) {
    const item = document.createElement('li')
    item.className = 'switcher-missing'
    item.textContent = t('main.switcher.notFound', { vault: vaultLabel })
    // 「TCP/IP」のように / を含む語でも、本文は探す。
    list.replaceChildren(item, ...switcherBodyRows(fresh))
    lastSwitcherQuery = query
    return
  }
  const createRow = Boolean(newPath)
  if (createRow) rows.push(newPath)
  // 本文の結果が届いて描き直すときは、選んでいた行を選んだままにする（Enter で開くものが、知らないうちに変わらないように）。
  // 打った文字が変わったときは、今までどおり先頭を選ぶ。
  const same = lastSwitcherQuery === query
  lastSwitcherQuery = query
  const keep = same ? list.querySelector('[aria-selected="true"]')?.dataset.path ?? null : null
  const keepCreate = list.querySelector('[aria-selected="true"]')?.dataset.create === 'true'
  list.replaceChildren(
    ...rows.map((note, index) => {
      const item = document.createElement('li')
      if (createRow && index === rows.length - 1) {
        const label = document.createElement('span')
        label.className = 'switcher-name'
        label.textContent = t('main.switcher.create', { name: fresh })
        const place = document.createElement('span')
        place.className = 'switcher-folder'
        place.textContent = newPath
        item.append(label, place)
        item.dataset.path = newPath
        item.dataset.create = 'true'
        item.setAttribute('aria-selected', String(index === 0))
        item.addEventListener('click', () => createFromSwitcher(newPath))
        return item
      }
      const parts = note.split('/')
      const name = document.createElement('span')
      name.className = 'switcher-name'
      name.textContent = parts.at(-1).replace(/\.md$/i, '')
      const folder = document.createElement('span')
      folder.className = 'switcher-folder'
      const place = parts.slice(0, -1).join('/')
      folder.textContent = aliasOf.has(note) ? [t('main.switcher.alias', { alias: aliasOf.get(note) }), place].filter(Boolean).join(' · ') : place
      item.append(name, folder)
      item.dataset.path = note
      item.setAttribute('aria-selected', String(index === 0))
      item.addEventListener('click', () => chooseSwitcher(note))
      return item
    }),
  )
  if (!pasted && fresh) list.append(...switcherBodyRows(fresh))
  const items = [...list.children].filter((item) => item.dataset.path)
  const again = keep ? items.find((item) => item.dataset.path === keep && (item.dataset.create === 'true') === keepCreate) : null
  if (again) {
    for (const item of items) item.setAttribute('aria-selected', String(item === again))
  }
}

// 本文の検索（GET /api/search）。打つたびに問い合わせず、SWITCHER_SEARCH_MS 待ってから聞く。答えは打った文字ごとに覚え、
// 今の文字の答えでなければ捨てる（遅れて届いた前の答えで、一覧を描き直さない）。
const SWITCHER_SEARCH_MS = 200
let switcherSearch = { query: null, result: null, failed: false }
let lastSwitcherQuery = null
let switcherSearchTimer = null
// 日本語入力の変換の途中か（compositionstart から compositionend まで）。途中は本文を問い合わせず、確定したときに1回聞く。
let switcherComposing = false

function searchSwitcherBody(query) {
  clearTimeout(switcherSearchTimer)
  switcherSearchTimer = setTimeout(async () => {
    let result = null
    let failed = false
    try {
      const got = await request(`/api/search?q=${encodeURIComponent(query)}`)
      if (got.ok) result = got.data
      else failed = true
    } catch {
      failed = true
    }
    const input = $('switcher-input')
    if (!$('switcher').open || input.value.trim() !== query) return
    switcherSearch = { query, result, failed }
    renderSwitcher(input.value)
  }, SWITCHER_SEARCH_MS)
}

// 「本文に含むノート」の見出しと行。まだ答えがなければ「探しています」と出し、問い合わせを始める。
// 名前で上に出したノートも、本文に語があれば出す（除くと、上限の50件で切ったあとに、本文にだけ語があるノートが出なくなるため）。
function switcherBodyRows(query) {
  const heading = document.createElement('li')
  heading.className = 'switcher-heading'
  heading.setAttribute('role', 'presentation')
  heading.textContent = t('main.switcher.body')
  if (switcherSearch.query !== query) {
    if (switcherComposing) clearTimeout(switcherSearchTimer)
    else searchSwitcherBody(query)
    const wait = document.createElement('li')
    wait.className = 'switcher-missing'
    wait.textContent = t('main.switcher.bodySearching')
    return [heading, wait]
  }
  // 読めなかったときは、見出しも出さない（名前で探す画面は、今までどおり使える）。
  if (switcherSearch.failed) return []
  const hits = bodyHits(switcherSearch.result)
  if (!hits.length) {
    const none = document.createElement('li')
    none.className = 'switcher-missing'
    none.textContent = t('main.switcher.bodyNone')
    return [heading, none]
  }
  const rows = hits.map((hit) => {
    const item = document.createElement('li')
    item.className = 'switcher-body'
    const parts = hit.path.split('/')
    const name = document.createElement('span')
    name.className = 'switcher-name'
    name.textContent = parts.at(-1).replace(/\.md$/i, '')
    const line = document.createElement('span')
    line.className = 'switcher-line'
    const { before, word, after } = lineParts(hit)
    const mark = document.createElement('mark')
    mark.textContent = word
    line.append(before, mark, after)
    item.append(name, line)
    item.dataset.path = hit.path
    item.setAttribute('aria-selected', 'false')
    item.addEventListener('click', () => chooseSwitcher(hit.path))
    return item
  })
  if (switcherSearch.result?.more) {
    const more = document.createElement('li')
    more.className = 'switcher-missing'
    more.textContent = t('main.switcher.bodyMore', { count: switcherSearch.result.notes.length })
    rows.push(more)
  }
  return [heading, ...rows]
}

function chooseSwitcher(path) {
  if (!path) return
  $('switcher').close()
  if (path) openIn(targetPane({ meta: false, from: 'sidebar', active: activePane() }), path)
}

// バックアップの種類 → 文字の表のキー。知らない種類は、種類の名前をそのまま出す。
const KIND_LABEL = { previous: 'main.backup.previous', snapshot: 'main.backup.snapshot', conflict: 'main.backup.conflict', daily: 'main.backup.daily' }
let historyChoice = null

async function openHistory() {
  if (!currentPath) return
  const result = await request(`/api/backups?path=${encodeURIComponent(currentPath)}`)
  const list = $('history-list')
  historyChoice = null
  $('history-text').textContent = ''
  $('history-restore').disabled = true
  const items = result.data?.backups ?? []
  if (items.length === 0) {
    const empty = document.createElement('li')
    empty.textContent = t('main.backup.none')
    list.replaceChildren(empty)
  } else {
    list.replaceChildren(
      ...items.map((backup) => {
        const item = document.createElement('li')
        item.tabIndex = 0
        const time = formatDateTime(backup.time)
        item.textContent = t('main.backup.item', { time, kind: Object.hasOwn(KIND_LABEL, backup.kind) ? t(KIND_LABEL[backup.kind]) : backup.kind })
        item.addEventListener('click', () => {
          for (const other of list.children) other.removeAttribute('aria-selected')
          item.setAttribute('aria-selected', 'true')
          historyChoice = null
          $('history-text').textContent = ''
          $('history-restore').disabled = true
          const chosen = `/api/backup?path=${encodeURIComponent(currentPath)}&id=${encodeURIComponent(backup.id)}`
          request(chosen).then(({ ok, data }) => {
            if (!ok || item.getAttribute('aria-selected') !== 'true') return
            historyChoice = data.text
            $('history-text').textContent = data.text
            $('history-restore').disabled = !editable
          }).catch(() => {})
        })
        return item
      }),
    )
  }
  $('history').showModal()
}

// 「新しいノート」のボタン。最初は今のノートと同じフォルダーを選んでおく。
async function newNoteFromButton(start = null) {
  const list = placeFolders()
  const path = await askNewNote({
    folders: list,
    selected: typeof start === 'string' ? start : defaultNoteDir(currentPath, list),
    topLabel: vaultLabel || t('main.files.folder'),
    recent: storage.get(recentPlacesKey(), []),
    childFolders,
    searchFolders,
    check: (name, dir) => checkNewNote(name, dir, allNotes),
  })
  if (path) createFromSwitcher(path)
}

async function createFromSwitcher(path) {
  $('switcher').close()
  const created = await request(noteUrl(path), { method: 'POST', body: JSON.stringify({ text: '' }) })
  if (!created.ok && created.status !== 409) {
    showMessage(t('main.createFailed'))
    return
  }
  storage.set(recentPlacesKey(), rememberPlace(storage.get(recentPlacesKey(), []), dirOf(path)))
  await refreshNotes()
  // 409 は、同じ名前のノートが既にあったとき。そのときは既にあるノートとして開く（フォーカスを入れない）。
  openIn(targetPane({ meta: false, from: 'sidebar', active: activePane() }), path, { focus: created.ok })
}

function moveSwitcher(delta) {
  // 見出しや「探しています」の行は選ばない。
  const items = [...$('switcher-list').children].filter((item) => item.dataset.path)
  if (!items.length) return
  const index = items.findIndex((item) => item.getAttribute('aria-selected') === 'true')
  const next = Math.max(0, Math.min(items.length - 1, index + delta))
  items[index]?.setAttribute('aria-selected', 'false')
  items[next].setAttribute('aria-selected', 'true')
  items[next].scrollIntoView({ block: 'nearest' })
}

// Cmd+V でノートを開くか。決まりは modes.mjs の pasteOpensNote。target は貼り付けた先（フォーカスのある場所）。
function pasteOpensNoteAt(target) {
  return pasteOpensNote({ hasNote: Boolean(currentPath), editable, ...pastePlace(target) })
}

// 本文をクリックしても見た目が変わらないと分からないので、貼り付けを待っていることを見せる。
function showPasteHint(show) {
  $('paste-hint').hidden = !show
  document.body.classList.toggle('paste-ready', show)
}

// フォーカスが本文や入力欄の外にあるとき（と、ノートを開いていないとき、編集できないノート）は文字を貼る場所がないので、
// Cmd+Vをコピーしたパスのノートを開く操作に使う。本文や入力欄の中では、ふつうの貼り付け。
function openFromPaste(event) {
  if (document.querySelector('dialog[open]')) return
  if (!pasteOpensNoteAt(event.target)) return
  const text = event.clipboardData?.getData('text/plain') ?? ''
  const pasted = resolvePasted(text, rootPaths, allNotes, platform)
  if (pasted) {
    event.preventDefault()
    openIn(targetPane({ meta: false, from: 'sidebar', active: activePane() }), pasted)
  } else if (/\.md\b/i.test(text) && text.includes('/')) {
    hint(t('main.hint.pathNotFound'))
  }
}

// 「本文へ移る」（Cmd+E、WindowsはCtrl+E）。開いているノートが編集できるときに、本文にフォーカスを入れる。
// 既にあるノートは開いても本文にフォーカスを入れないので、キーボードだけで使う人が Tab を何十回も押さずに書き始められるようにする。
// 開いてからまだ本文に入っていなければ、カーソルは開いたときの位置（typingStart。見出しの # などの記号のあと）のまま。
// フォーカスが入ると印が外れて記号が見える（quietEnders の focusin）。前に本文でカーソルを置いていれば、そこに戻る。本文にいるときは何もしない。
function enterBody() {
  if (!currentPath || !view || !editable) return
  if (view.contentDOM.contains(document.activeElement)) return
  view.focus()
  view.dispatch({ effects: [setCursorQuiet.of(false), EditorView.scrollIntoView(view.state.selection.main.head, { y: 'nearest' })] })
}

function bindChrome() {
  bindToolbar()
  bindTaskContextMenu()
  // 右の枠では、上のボタン列、ファイルの一覧、「探す」を使わない。貼り付けでノートを開く処理は、どちらの枠でも使う（その枠で開く）。
  bindPasteOpen()
  if (PANE !== 'right') bindLeftChrome()
  else bindRightChrome()
  $('history-close').addEventListener('click', () => $('history').close())
  $('history-restore').addEventListener('click', async () => {
    if (historyChoice === null || !saver) return
    await saver.restore(historyChoice)
    $('history').close()
  })
  for (const button of $('modes').querySelectorAll('button')) {
    // 本文をクリックしたあとにマウスで押したときは、切り替えたあと本文にフォーカスを戻す。ボタンに残ると、そのあとの Cmd+V が、貼り付けでなくノートを開く操作になる。
    // キーボード（Enter・Space）で押したときと、開いてからまだ本文をクリックしていないときは、戻さない（modes.mjs の refocusesBody）。
    button.addEventListener('click', (event) => {
      applyMode(button.dataset.mode)
      if (currentPath && view && refocusesBody(event, { quiet: cursorQuiet(view.state) })) view.focus()
    })
  }
  // 書式の付いたリンクは、マウスを押した時点で開く。離す前にカーソルが入ると表示が変わるため。
  $('editor').addEventListener(
    'mousedown',
    (event) => {
      if (event.button !== 0 || event.altKey || mode === 'source') return
      const link = event.target.closest?.('[data-href]')
      if (!link) return
      event.preventDefault()
      event.stopPropagation()
      openHref(link.dataset.href, event.metaKey || event.ctrlKey, { propLink: link.dataset.propLink !== undefined })
    },
    true,
  )
  $('editor').addEventListener('note-toggle-props', () => view.dispatch({ effects: togglePropsPanel.of(null) }))
  // 表のマスなどの編集が終わったら、待たせていた外からの変更を反映する。
  $('editor').addEventListener('focusout', () => setTimeout(() => saver?.compositionEnded(), 0))
  window.addEventListener('keydown', (event) => {
    hoverWithMeta = event.metaKey || event.ctrlKey
    // 本文へ移る。ダイアログ（「探す」など）を出している間は使わない。
    // 本文にいるときも、ブラウザの同じキーの働き（WindowsのCtrl+Eはアドレス欄へ移る）が動かないように止める。
    if (isBodyKey(event) && !document.querySelector('dialog[open]')) {
      event.preventDefault()
      // 左右に分けていて右の枠が操作中なら、右の枠の本文へ移ってもらう（一覧から右の枠に開いたノートなど）。
      if (PANE !== 'right' && rightActive() && split?.isOpen()) split.post({ type: MSG.FOCUS })
      else enterBody()
      return
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'o') {
      event.preventDefault()
      // 右の枠では、左に「探す」を画面いっぱいに出してもらう。
      if (PANE === 'right') {
        toLeft({ type: MSG.CLICKED })
        toLeft({ type: MSG.SEARCH })
      } else {
        openSwitcher()
      }
    }
  })
  window.addEventListener('keyup', (event) => {
    hoverWithMeta = event.metaKey || event.ctrlKey
  })
  window.addEventListener('popstate', () => {
    const path = new URLSearchParams(location.search).get('note')
    if (path) openNote(path, { push: false, trail: 'pop' })
  })
  window.addEventListener('pagehide', () => {
    unloading = true
    saver?.close()
    panelMemory.flush() // 送り直しを待っている分
    // 右の枠はClaudeに知らせない。右の枠を閉じたあとは、左が知らせ直す。
    if (PANE !== 'right') request('/api/state', { method: 'PUT', body: JSON.stringify({ path: null }) }).catch(() => {})
  })
  window.addEventListener('beforeunload', () => {
    unloading = true
    commitOpenField()
    if ($('status').dataset.state === 'dirty') saver?.save()
  })
  // 戻るボタンなどでページが保存されていた状態から戻ると、保存の係はもう閉じている。下書きから開き直す。
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) location.reload()
  })
}

// Cmd+V でコピーしたパスのノートを開く処理と、その案内。左右どちらの枠でも同じ決まりで動き、押した枠で開く
// （右の枠には split がないので、openFromPaste の openIn はその枠の openNote になる）。
function bindPasteOpen() {
  document.addEventListener('paste', openFromPaste)
  document.addEventListener('click', (event) => {
    // チェックやリンク、本文の中の部品（箇条書きの記号、コールアウトの題名、表など）を押したときは、その操作のためなので案内を出さない。
    const content = view?.contentDOM
    const onPart = Boolean(pressedPart(event.target, content)) || Boolean(event.target.closest?.('.cm-list-number'))
    const onBody = event.target.closest?.('#editor') && !event.target.closest('.cm-task-box, [data-href], a') && !onPart
    showPasteHint(Boolean(onBody) && pasteOpensNoteAt(document.activeElement))
  })
  // 案内が最後の行に重なるので、読み進めるときは消す。
  $('editor').addEventListener('scroll', () => showPasteHint(false), { capture: true, passive: true })
  window.addEventListener('blur', () => showPasteHint(false))
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') showPasteHint(false)
  })
}

function bindLeftChrome() {
  // 使う人がファイルの一覧を動かした・触ったら、起動したときの見せ直し（revealAfterPanelsLoad）はしない。
  for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart']) {
    $('files').addEventListener(type, () => {
      revealAfterPanels = null
    }, { passive: true })
  }
  // 「戻る」は、右の枠が操作中でも、いつも左の枠に効く（右の枠の帯にも自分の「戻る」がある）。
  $('go-back').addEventListener('click', () => goBack())
  $('open-note').addEventListener('click', openSwitcher)
  $('new-note').addEventListener('click', () => newNoteFromButton())
  bindFilesPanel()
  // 右の枠が操作中なら、履歴は右の枠の中に出してもらう（前の版に戻すのは、そのノートを開いている枠でしかできない）。
  $('open-history').addEventListener('click', () => (rightActive() ? split.post({ type: MSG.HISTORY }) : openHistory()))
  // キーの設定は Vault で1つなので、右の枠が操作中でも左に出す（左右の枠の札は changeHotkey が両方とも書き換える）。
  // 0.1.8 で表示の言語も入れた「設定」の画面にしたので、札もそう書き換える。
  $('open-hotkeys').setAttribute('aria-label', t('hotkey-settings.open'))
  $('open-hotkeys').setAttribute('data-hint', t('hotkey-settings.openHint'))
  $('open-hotkeys').addEventListener('click', openHotkeys)
  bindSplit()
  $('switcher-input').addEventListener('input', (event) => renderSwitcher(event.target.value))
  $('switcher-input').addEventListener('compositionstart', () => {
    switcherComposing = true
    clearTimeout(switcherSearchTimer)
  })
  $('switcher-input').addEventListener('compositionend', (event) => {
    switcherComposing = false
    renderSwitcher(event.target.value)
  })
  $('switcher-input').addEventListener('keydown', (event) => {
    if (event.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveSwitcher(1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveSwitcher(-1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const selected = $('switcher-list').querySelector('[aria-selected="true"]')
      if (selected?.dataset.create) createFromSwitcher(selected.dataset.path)
      else if (selected) chooseSwitcher(selected.dataset.path)
    }
  })
  $('toggle-outline').addEventListener('click', () => sideColumn.press('outline', toggleOutline))
  $('toggle-calendar').addEventListener('click', () => sideColumn.press('calendar', showCalendar))
  $('toggle-timeline').addEventListener('click', () => sideColumn.press('timeline', showTimeline))
  $('toggle-tasks').addEventListener('click', () => sideColumn.press('tasks-side', showTasksSide))
  $('toggle-tags').addEventListener('click', () => sideColumn.press('tags-side', showTagsSide))
  $('today-note').addEventListener('click', () => openPeriodicNote('daily', todayText(), { ask: false }))
  $('toggle-files').addEventListener('click', () => sideColumn.press('files', showFiles))
  $('toggle-side').addEventListener('click', sideColumn.toggle)
  // 押しても、書いていた場所からカーソルが動かないようにする。
  $('copy-path').addEventListener('mousedown', (event) => event.preventDefault())
  $('copy-path').addEventListener('click', copyNotePath)
  $('to-chat').addEventListener('click', () => (rightActive() ? split.post({ type: MSG.CHAT }) : sendSelectionToChat()))
  setupChatBox()
  setupSideResize()
  setupPanelSplit()
}

// ---- 左右に分ける（左の枠で使う） ----

function syncSplitButton() {
  const button = $('toggle-split')
  const open = split.isOpen()
  button.hidden = isNarrow()
  showSplitButton(button, open)
}

async function openSplit() {
  if (split.isOpen() || isNarrow()) return
  setRightOpen(true)
  const opened = split.open()
  syncSplitButton()
  await opened
}

async function closeSplit() {
  if (!split.isOpen()) return
  // 右の書きかけを保存してから外す。閉じると左の枠が操作中になり、Claudeへ知らせ直す。
  await split.close()
  setRightOpen(false)
  rightWant = null
  rightShown = null
  rightState = { path: null, dirty: false, headings: null, lines: null, pick: 0, excerpt: '', related: false }
  syncSplitButton()
  if (reloadAfterSplit) {
    reloadAfterSplit = false
    location.href = '/'
  }
}

function bindSplit() {
  $('toggle-split').addEventListener('click', () => {
    if (split.isOpen()) {
      closeSplit()
      return
    }
    // 左にノートが開いていれば、右にも同じノートを出す。開いていなければ、右は空のまま。
    rightWant = currentPath ? { path: currentPath } : null
    openSplit()
  })
  // 左の枠のノートを押したり打ったりしたら、左を操作中にする（枠が変わったときだけ動く）。
  $('editor').addEventListener('pointerdown', () => split.setActive('left'), true)
  $('editor').addEventListener('keydown', () => split.setActive('left'), true)
  window.addEventListener('resize', () => {
    syncSplitButton()
    if (isNarrow()) closeSplit()
  })
  syncSplitButton()
}

// 操作中の枠が変わったら、Claudeへの知らせ、カレンダーの印、目次を、その枠のノートに合わせる。
function activeChanged() {
  // 左が操作中になったのに左でノートを開いていなければ、閉じた右の枠のノートを開いたままだとClaudeに思われないよう、空で知らせる。
  if (!rightActive() && !(currentPath && view)) {
    if ($('status').dataset.state !== 'elsewhere') {
      request('/api/state', { method: 'PUT', body: JSON.stringify({ path: null, dirty: false }) }).catch(() => {})
    }
  } else {
    sendState()
  }
  drawCalendar()
  renderOutline()
}

function receiveFromRight(data) {
  if (data.type === MSG.READY) {
    // 分けた直後は頼んでおいたノート、右の枠だけ読み込み直したときは、そこで開いていたノートを送り直す。
    const want = rightWant ?? (rightState.path ? { path: rightState.path } : null)
    rightWant = null
    if (want) split.post({ type: MSG.OPEN, ...want })
    split.post({ type: MSG.ACTIVE, active: rightActive() })
    split.post({ type: MSG.THEME, theme: chosenTheme() })
  } else if (data.type === MSG.OPEN) {
    // 右の枠でCmd+クリックしたリンクは、左で開く。
    if (typeof data.path === 'string') openIn('left', data.path, { anchor: typeof data.anchor === 'string' ? data.anchor : '' })
  } else if (data.type === MSG.TASKS) {
    refreshAfterTasks()
  } else if (data.type === MSG.HOTKEYS) {
    // 右の枠でキーの割り当てを変えた（0.1.8）。
    loadTagColors().catch(() => {})
  } else if (data.type === MSG.NOTE_SAVED) {
    refreshTaskSide()
    refreshTagSide()
    if (timelineOn()) timelineSide.refresh()
  } else if (data.type === MSG.TRASHED) {
    trashedElsewhere(data)
  } else if (data.type === MSG.SAVE_LEFT) {
    saveForRight(data)
  } else if (data.type === MSG.TASK_CHECK) {
    checkForRight(data)
  } else if (data.type === MSG.TASK_APPLIED) {
    rightApplyWaiters.answer(data.id, { result: data.result, status: data.status, message: data.message })
  } else if (data.type === MSG.CLICKED) {
    split.setActive('right')
  } else if (data.type === MSG.OPENED) {
    const path = typeof data.path === 'string' ? data.path : null
    rightState.path = path
    rightState.headings = Array.isArray(data.headings) ? data.headings : null
    rightState.related = data.related === true
    // 同じノートの OPENED は、書いている間の見出しの更新。ノートが変わったときだけカレンダーを描き直す。
    if (path !== rightShown) {
      rightShown = path
      if (rightActive()) drawCalendar()
    }
    if (rightActive()) renderOutline()
  } else if (data.type === MSG.STATE) {
    rightState.path = typeof data.path === 'string' ? data.path : null
    rightState.dirty = Boolean(data.dirty)
    rightState.canSave = data.canSave === true
    rightState.lines = linesFrom(data.lines)
    rightState.pick = data.pick
    rightState.excerpt = excerptFrom(data.excerpt)
    refreshChatChips?.()
    if (data.askChat) {
      // 右の枠で選んだ文字を、左の「チャットへ」と同じくチャットの入力欄へ送る。
      putRightState({ askChat: data.askChat })
      hint(t('main.hint.sentToChat'))
    } else if (rightActive()) {
      sendState()
    }
  } else if (data.type === MSG.HINT) {
    if (typeof data.text === 'string' && data.text) hint(data.text)
  } else if (data.type === MSG.SEARCH) {
    openSwitcher()
  } else if (data.type === MSG.CLOSE) {
    closeSplit()
  }
}

// 選んでいる文字をチャットの入力欄へ送る。右の枠では、左から CHAT を受けたときに使う。
function sendSelectionToChat() {
  const selection = view.state.selection.main
  const text = view.state.sliceDoc(selection.from, selection.to)
  if (!text) {
    hint(t('main.hint.selectFirst'))
    return
  }
  sendState({ askChat: { text: text.slice(0, 4000), at: Date.now() } })
  // 右の枠から送ったときは、受け取った左が知らせる（左右で2つ出さない）。
  if (PANE !== 'right') hint(t('main.hint.sentToChat'))
}

function bindRightChrome() {
  // 右の枠の「戻る」は、右の枠で開いたノートの順番をさかのぼる（左に頼まない）。
  // ボタンは左の枠と同じアイコン（0.1.6）。右の枠の帯は300px台しかないが、アイコンだけなのでノートの名前と閉じる × が収まる。
  $('go-back').addEventListener('click', () => goBack())
  $('pane-close').hidden = false
  $('pane-close').addEventListener('click', () => toLeft({ type: MSG.CLOSE }))
  // 右の枠を押したり打ったりしたら、左に操作中にしてもらう。
  const clicked = () => {
    if (!paneActive) toLeft({ type: MSG.CLICKED })
  }
  $('editor').addEventListener('pointerdown', clicked, true)
  $('editor').addEventListener('keydown', clicked, true)
  window.addEventListener('message', (event) => {
    if (!isPaneMessage(event, { origin: location.origin, source: parent })) return
    receiveFromLeft(event.data)
  })
}

async function receiveFromLeft(data) {
  if (data.type === MSG.OPEN) {
    if (typeof data.path !== 'string') return
    // 名前を変えたり動かしたりしたあとは、古い場所へ保存しに行かずに開き直す。
    if (data.reopen) {
      const oldPath = currentPath
      saver?.close()
      saver = null
      // close で古い場所の名前で残した一時保存を、新しい場所の名前へ移す。開き直したときに戻せるように。
      const draft = oldPath && oldPath !== data.path ? drafts.get(oldPath) : null
      if (draft) {
        drafts.set(data.path, draft)
        drafts.remove(oldPath)
      }
    }
    await openNote(data.path, { push: false, anchor: data.anchor, startMode: data.startMode, focus: data.focus === true })
  } else if (data.type === MSG.ACTIVE) {
    paneActive = Boolean(data.active)
    if (paneActive) {
      postOpened()
      sendState()
    }
  } else if (data.type === MSG.JUMP) {
    if (!currentPath || !view) return
    const pos = Math.max(0, Math.min(Number(data.from) || 0, view.state.doc.length))
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 20 }) })
  } else if (data.type === MSG.TASKS) {
    refreshAfterTasks()
  } else if (data.type === MSG.TAG_COLORS || data.type === MSG.HOTKEYS) {
    // 左のタグの欄で色を変えた（M4）、または左でキーの割り当てを変えた（0.1.8）。読み直して、右のエディターを作り直す。
    loadTagColors().catch(() => {})
  } else if (data.type === MSG.NOTE_SAVED) {
    // 左でノートを保存した（N2b）。一覧と「関連」の欄を読み直すだけで、左へは送り返さない（noteSaved は呼ばない）。
    refreshTaskSide()
  } else if (data.type === MSG.FOCUS) {
    enterBody()
  } else if (data.type === MSG.CHAT) {
    sendSelectionToChat()
  } else if (data.type === MSG.HISTORY) {
    openHistory()
  } else if (data.type === MSG.THEME) {
    // 左が選んだ配色に合わせる。記録は左が持つので、ここでは保存しない。
    themeChoice = data.theme === 'light' || data.theme === 'dark' ? data.theme : null
    applyTheme()
  } else if (data.type === MSG.LEFT_SAVED) {
    leftSaveWaiters.answer(data.id, { dirty: data.dirty !== false })
  } else if (data.type === MSG.TASK_APPLY) {
    applyForLeft(data)
  } else if (data.type === MSG.TASK_CHECKED) {
    leftCheckWaiters.answer(data.id, { ok: data.ok === true, status: data.status, message: data.message })
  } else if (data.type === MSG.SAVE) {
    try {
      commitOpenField()
      await saver?.flush()
      // 保存しきれなかったら、右の枠が閉じられたり移動を止めたりする前に、今の内容で一時保存を書き直しておく。
      if (saver && !CLEAN_STATES.has($('status').dataset.state)) saver.keepDraft()
    } finally {
      // 保存が止まっているとき（ぶつかった、見つからないなど）は flush しても書けないので、まだ書きかけがあると返す。
      toLeft({ type: MSG.SAVED, id: data.id, dirty: Boolean(saver) && !CLEAN_STATES.has($('status').dataset.state) })
    }
  }
}

// 埋め込みの画面では選択してコピーする方法しか通らないことがあるので、それも用意する。
function execCopy(text) {
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.opacity = '0'
  document.body.append(area)
  area.select()
  try {
    return document.execCommand('copy')
  } finally {
    area.remove()
  }
}

// コードのかたまりの右上のボタンで、中身をコピーする（0.1.7、BL-030。中身を決めるのは preview.mjs の codeBlockText）。
// 編集できないノートでも使える。押したボタンにフォーカスは移らない（ボタンの mousedown で止めている）。
async function copyCode(text) {
  if (await copyText(text, { clipboard: navigator.clipboard, execCopy })) hint(t('main.hint.copied'))
  else showMessage(keyLabel(t('main.copyCodeFailed')))
}

// 今開いているノートの絶対パスをコピーする。編集できないノートでも使える。
// 押した直後でないとコピーを断るブラウザがあるので、サーバーを待たずにその場で作る。
async function copyNotePath() {
  if (!currentPath) return
  const full = absolutePath(rootPaths, currentPath, platform)
  if (!full) {
    showMessage(t('main.noPath'))
    return
  }
  // 表のマスなどで入力していた場所へ戻す。
  const before = document.activeElement
  if (await copyText(full, { clipboard: navigator.clipboard, execCopy })) {
    hint(t('main.hint.copied'))
    if (view && before === view.contentDOM) view.focus()
    else if (before instanceof HTMLElement && before !== document.body && before.isConnected) before.focus()
  } else {
    showCopyable(keyLabel(t('main.copyPathFailed')), full)
  }
}

// 一時的な案内（「コピーしました」など）を、上の段の状態の表示ではなく、画面の端に出して数秒で消える知らせで出す
// （0.1.6、本人の決定 A-004 log-012、log-013。toast.mjs）。フォーカスを取らないので、出ている間も打てる。
// 右の枠では左へ頼み、左のページで1つだけ出す（MSG.HINT）。
let toast = null

// 検索の欄（CodeMirror の .cm-panels-top）が開いているときは、その下に出す。開いていなければ CSS のまま（null）。
function toastTop() {
  const panels = $('editor').querySelector('.cm-panels-top')
  if (!panels || panels.offsetHeight === 0) return null
  return Math.round(panels.getBoundingClientRect().bottom - $('editor').getBoundingClientRect().top + 8)
}

function hint(text) {
  if (PANE === 'right') {
    toLeft({ type: MSG.HINT, text })
    return
  }
  toast?.show(text)
}

// 右の枠から見た左の文書（同じサーバーのページなので読める）。名前の札が、左で押した Tab を見るのに使う（tip.mjs の keyDocs）。
// 左の枠と、左の文書を読めないときは空。
function leftDocument() {
  if (PANE !== 'right') return []
  try {
    return window.parent && window.parent !== window && window.parent.document ? [window.parent.document] : []
  } catch {
    return []
  }
}

// チャットからClaudeが設定ファイルを書き換えたら、開いている画面にも反映する。
const APPEARANCE_POLL_MS = 3000
const darkScheme = window.matchMedia('(prefers-color-scheme: dark)')
let appearance = {}
let appliedVars = []

// 明るい画面・暗い画面。エディターで選んだほうを使い、選んでいなければアプリの設定に従う（2026-11-08）。
// アプリと同じ側を選び直したときは、選んだ記録を消して、またアプリの設定に従う。
// ブラウザの保存領域が使えなくても、このタブの間は選んだほうを使えるよう、手元にも持つ。
let themeChoice

function chosenTheme() {
  if (themeChoice === undefined) {
    const theme = storage.get('theme', null)
    themeChoice = theme === 'light' || theme === 'dark' ? theme : null
  }
  return themeChoice
}

function isDark() {
  const theme = chosenTheme()
  return theme ? theme === 'dark' : darkScheme.matches
}

function applyTheme() {
  const theme = chosenTheme()
  if (theme) document.documentElement.dataset.theme = theme
  else delete document.documentElement.dataset.theme
  const button = $('toggle-theme')
  const dark = isDark()
  showThemeButton(button, dark)
  applyAppearance()
  // 本文の中の図（Mermaid）を、新しい明暗で描き直す。
  view?.dispatch({ effects: setMode.of(mode) })
  // 分けていれば、右の枠も同じ配色にしてもらう。
  if (split?.isOpen()) split.post({ type: MSG.THEME, theme: chosenTheme() })
}

function toggleTheme() {
  const next = isDark() ? 'light' : 'dark'
  if (next === (darkScheme.matches ? 'dark' : 'light')) {
    themeChoice = null
    storage.remove('theme')
  } else {
    themeChoice = next
    storage.set('theme', next)
  }
  applyTheme()
}

function applyAppearance() {
  const vars = appearanceVars(appearance, isDark())
  for (const name of appliedVars) document.documentElement.style.removeProperty(name)
  for (const [name, value] of Object.entries(vars)) document.documentElement.style.setProperty(name, value)
  appliedVars = Object.keys(vars)
  // 文字の大きさが変わると、行の高さの計算をやり直す必要がある。
  view?.requestMeasure()
  // UI のフォントや文字の大きさが変わると、上の段に入る幅も変わる。
  scheduleBarFit()
}

// 設定画面の本文の幅（0.1.18。A-004 log-071 の 3B）。appearance.json の contentWidth を書き、返ってきた見た目をすぐ効かせる（3秒の見回りを待たない）。
const noteWidthSetting = {
  current: () => ({ choice: noteWidthChoice(appearance.contentWidth), width: appearance.contentWidth }),
  save: async (choice) => {
    let result
    try {
      result = await request('/api/note-width', { method: 'PUT', body: JSON.stringify({ width: choice }) })
    } catch {
      return { ok: false, why: t('main.status.offline') }
    }
    if (!result.ok) return { ok: false, why: result.data?.errors?.[0] ?? t('main.status.offline') }
    appearance = result.data
    applyAppearance()
    return { ok: true }
  },
}

async function syncAppearance() {
  if (document.hidden) return
  try {
    const { ok, data } = await request('/api/appearance')
    if (!ok || JSON.stringify(data) === JSON.stringify(appearance)) return
    appearance = data
    applyAppearance()
  } catch {
    // サーバーが止まっている間は、今の見た目のままにする。
  }
}

async function start() {
  localizeKeyHints(document) // WindowsではCmdの案内をCtrlにする（鍵の確認を待たずに）
  applyHotkeyHints(document, hotkeys.keys, IS_MAC) // ボタンの札のキーを、変えられるキーの書き方にそろえる（settings.json を読んだら書き直す）
  // 上の2段のボタンにアイコンを入れ、マウスを乗せたときの名前の札を出せるようにする（0.1.6）。
  fillIcons(document)
  // ノートの名前（パンくずの最後）にも、場所の全体を札で出す。メニュー（見出し ▾、囲み ▾ など）を開いている間は札を出さない。
  setupTips(document, { selector: '#bar button[aria-label], #toolbar button[aria-label], #note-path .crumb-note, #chat-open', blocked: () => Boolean(document.querySelector('.note-menu')), keyDocs: leftDocument() })
  if (PANE !== 'right') toast = setupToast(document, $('editor'), { top: toastTop })
  if (PANE !== 'right') watchBarFit()
  await takeTicket()
  await bindChat()
  bindChrome()
  applyTheme()
  if (PANE !== 'right') $('toggle-theme').addEventListener('click', toggleTheme)
  applyMode(mode)
  const reply = await request('/api/health')
  if (reply.status === 401) return
  const health = reply.data
  setFileKey(health.fileKey)
  if (PANE !== 'right') restoreChatImages()
  await syncAppearance()
  darkScheme.addEventListener('change', applyTheme)
  setInterval(syncAppearance, APPEARANCE_POLL_MS)
  vaultName = health.rootId
  rootId = health.rootId
  currentVersion = reply.version ?? ''
  startVersionWatch(reply.version)
  startLanguageWatch()
  startConnectionWatch()
  rootPaths = health.rootPaths
  platform = health.platform === 'win32' ? 'win32' : 'darwin'
  vaultLabel = health.root
  if (PANE === 'right') {
    await startRight()
    return
  }
  panelMemory.start()
  if (health.update) syncUpdate().catch(() => {})
  filesOpen = new Set(storage.get(`files-open:${vaultName}`, []))
  // 640px 以下の窓では、右の列が本文に重なる。広い窓で出したことを覚えていても、開いたときは右の列を閉じておく
  // （覚えた値は書き換えない。上の段のボタンで出せる。A-004 proposals.md の24）。
  const narrow = isNarrow()
  $('files').hidden = narrow || !storage.get('files-shown', innerWidth >= NARROW_WIDTH)
  await refreshNotes()
  timelineDefault = !narrow
  // 置き場が決まっているかを先に知ってから、カレンダーと時間割の欄を出すか決める（A-004 log-038）。今日のノートのボタンもここで決まる。
  await drawCalendar()
  showCalendar(!narrow && calendarOn(), { remember: false })
  showTimeline(!narrow && timelineOn(), { remember: false })
  timelineSide.start()
  const tasksShown = !narrow && storage.get('tasks-shown', true)
  const tasksLoad = showTasksSide(tasksShown, { remember: false })
  // サイドバーを隠していても、タスクへのリンクのチェックボックスの表のために一覧を読む（K3）。
  if (!tasksShown) refreshTaskSide()
  // タグの欄は、覚えた値がなければ広い窓でも隠す（本人の決定、2026-11-30）。隠しているときは /api/tags を読まない。
  const tagsLoad = showTagsSide(!narrow && tagsShownAtStart(storage), { remember: false })
  // 境目を動かして覚えた欄の高さの割合は、上の showTagsSide などが、ノートを開く前に当てている。
  // 出している欄の最初の読み込みを待つ（隠している欄は待たない）。その前に開いたノートの行は、届いたときに見せ直す。
  revealAfterLoad(Promise.all([tasksLoad, tagsLoad]))
  const params = new URLSearchParams(location.search)
  const path = params.get('note')
  if (path) {
    // 見出しは、Mod の open_note のリンクでは anchor= で届く（# は鍵を引き換えたときに消えるため。0.1.16）。
    const anchor = params.get('anchor')
    await openNote(path, { push: false, anchor: anchor || decodeURIComponent(location.hash.slice(1)) })
    // 見出しへ動いたら、anchor= はアドレスから外す。残すと、読み込み直したとき（言語を変えたときなど）にまた見出しへ飛ぶ。
    // 外しておくと、同じリンクをもう一度開いたときも、アドレスが # の後ろだけの違いにならず、読み込み直して見出しへ動く。
    if (anchor !== null) {
      params.delete('anchor')
      window.history.replaceState(window.history.state, '', `/?${params}${location.hash}`)
    }
  } else {
    if (params.get('today') === '1') await openPeriodicNote('daily', todayText(), { ask: false })
  }
  if (!path && !view) {
    view = new EditorView({
      state: EditorState.create({ doc: '', extensions: [EditorView.editable.of(false)] }),
      parent: $('editor'),
    })
    // ノートを選べるように、覚えが1つもなければ一覧を出す。オフにした人には出さない（「ノートを開く」はこの画面を開くので、毎回オンに見えるため）。
    if ($('files').hidden && !narrow && storage.get('files-shown') === null) showFiles(true)
    await loadRecent()
    renderStart()
  }
  showPortMovedOnce(health)
  setInterval(() => {
    refreshNotes()
    drawCalendar().catch(() => {})
    if (timelineOn()) timelineSide.refresh()
    refreshTaskSide()
    refreshTagSide()
  }, 60_000)
  watchTaskSideVisibility()
}

// 画面に戻ってきたら、タスクの一覧を読み直す（日付が変わっていれば、今日で区分けし直す。右の枠ではチェックボックスの表だけ）。
function watchTaskSideVisibility() {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return
    refreshTaskSide()
    refreshTagSide()
  })
}

// 右の枠は ?note や ?today を見ず、案内も出さない。空のまま左に準備ができたと知らせ、開くノートを待つ。
async function startRight() {
  // カレンダーとファイルの一覧は出さないので、描く処理が動かないよう隠しておく。
  $('calendar').hidden = true
  $('timeline').hidden = true
  $('tasks-side').hidden = true
  $('tags-side').hidden = true
  $('files').hidden = true
  await refreshNotes()
  if (!view) {
    view = new EditorView({
      state: EditorState.create({ doc: '', extensions: [EditorView.editable.of(false)] }),
      parent: $('editor'),
    })
  }
  // 置き場の問い合わせは待たない（開くノートを受け取るのを遅らせない）。「タスクにする」で期日を決めるときに、まだなら待つ。
  ensureRightPeriodicRoot()
  toLeft({ type: MSG.READY })
  // タスクへのリンクのチェックボックスの表（K3）。右の枠でも、左と同じように読み直す。
  refreshTaskSide()
  setInterval(() => {
    refreshNotes()
    // 置き場の設定が変わったときに追いつくよう、60秒ごとに聞き直す（左はカレンダーの読み直しで同じことをしている）。
    loadRightPeriodicRoot()
    refreshTaskSide()
  }, 60_000)
  watchTaskSideVisibility()
}

window.noteEditor = { getView: () => view, getSaver: () => saver }
takeToken()
// 開いているタブへ#だけ変えて移動してきたときは、読み込み直しが起きない。
window.addEventListener('hashchange', async () => {
  // 別のチャットから同じタブへ移ってきたときは、送り先もそのチャットに変える（引き換えてから読み込み直して、チャット欄を結び付け直す）。
  const hadCode = takeChatBindCode()
  const isToken = Boolean(tokenFromHash(location.hash))
  const isTicket = Boolean(ticketFromHash(location.hash))
  if (!isToken && !isTicket) {
    if (hadCode && (await bindChat())) location.reload()
    return
  }
  const changed = isToken ? takeToken() : await takeTicket()
  const linkChanged = hadCode ? await bindChat() : false
  // 起動に失敗していたタブは、合言葉が同じでも開き直す。鍵を断られたことは、読み込み直したあとの開けない画面へ引き継ぐ。
  if (changed || !view || linkChanged) {
    if (!changed && keyRefused) markKeyRefused(sessionStore)
    location.reload()
  }
})
start()
