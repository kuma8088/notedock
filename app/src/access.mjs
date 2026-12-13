import { chipFromToken, chipToken } from './chat-chips.mjs'
import { t } from './i18n/index.mjs'

const SECRET_RE = /^[A-Za-z0-9_-]{43}$/
let fileKey = ''

// アドレスの # のあとは、t=（合言葉）・c=（一度だけのリンクの鍵）・s=（このエディターを開いたチャットの、一度だけ使える結び付けの合図）を & でつなぐ。
// t・c・s 以外の名前が入っていれば、見出しへの移動など別の使い方とみなして、どれも読まない。
function hashParts(hash) {
  if (typeof hash !== 'string' || !hash.startsWith('#') || hash.length < 2) return null
  const parts = {}
  for (const part of hash.slice(1).split('&')) {
    const m = /^([tcs])=([A-Za-z0-9_-]{43})$/.exec(part)
    if (!m || parts[m[1]]) return null
    parts[m[1]] = m[2]
  }
  return parts
}

export function tokenFromHash(hash) {
  return hashParts(hash)?.t ?? null
}

export function ticketFromHash(hash) {
  return hashParts(hash)?.c ?? null
}

export function chatLinkFromHash(hash) {
  return hashParts(hash)?.s ?? null
}

// このタブだけの、チャット欄の鍵（結び付けの合図と引き換えたもの）。タブの中（sessionStorage）だけに覚える。読み込み直しても同じタブなら残り、
// ほかのタブとは分けておく（別のチャットから開いたタブが、互いの送り先を使わないため）。
const CHAT_LINK_KEY = 'notedock-chat-link'

export function rememberChatLink(store, link) {
  try {
    if (link && SECRET_RE.test(link)) store?.setItem(CHAT_LINK_KEY, link)
  } catch {
    // 保存領域が使えなければ、このページを開いているあいだだけ使う。
  }
}

export function recalledChatLink(store) {
  try {
    const link = store?.getItem(CHAT_LINK_KEY) ?? ''
    return SECRET_RE.test(link) ? link : ''
  } catch {
    return ''
  }
}

export function setFileKey(key) {
  fileKey = key ?? ''
}

export function chatImageUrl(name) {
  return `/api/chat-image?file=${encodeURIComponent(name)}${fileKey ? `&k=${fileKey}` : ''}`
}

export function fileUrl(path) {
  return `/api/file?path=${encodeURIComponent(path)}${fileKey ? `&k=${fileKey}` : ''}`
}

// 開けない画面が、Modへ「鍵のリンクがほしい」と知らせる宛先。
// hadKey は「鍵付きの場所で開かれ、その鍵を断られた」とき true。アドレスに鍵が無かっただけなら false。
// Modは true のときだけClaudeに頼み直す（鍵の無い場所を読むのは、ふつうの開き方の途中でも起きるため）。
export function needTicketUrl(hadKey) {
  return `/api/need-ticket?hadKey=${hadKey ? 1 : 0}`
}

// 鍵を断られたあとに読み込み直すとき、そのことをタブの中で1回だけ引き継ぐ印。鍵そのものは書かない。
const KEY_REFUSED = 'notedock-key-refused'

export function markKeyRefused(store) {
  try {
    store?.setItem(KEY_REFUSED, '1')
  } catch {
    // 保存領域が使えなければ、引き継がない（鍵が無かったときと同じ扱いになる）。
  }
}

export function takeKeyRefused(store) {
  try {
    const marked = store?.getItem(KEY_REFUSED) === '1'
    if (marked) store.removeItem(KEY_REFUSED)
    return marked
  } catch {
    return false
  }
}

// 言語や版が変わって読み込み直すとき、チャット欄に送らずに残していた文をタブの中に退避し、読み込み直したあと1回だけ戻す（0.1.9 のレビュー）。
// 空のまま読み込み直すときは、前に退避した文を消す（空にした欄に古い文を戻さないため）。
const CHAT_DRAFT_KEY = 'notedock-chat-draft'
// @ で選んだ札は、文とは別の名前で JSON にして退避する（0.1.18）。文の退避の形は 0.1.17 までと同じにして、版が替わる前後のどちらの画面でも読めるようにする。
const CHAT_DRAFT_CHIPS_KEY = 'notedock-chat-draft-chips'

export function keepChatDraft(store, text, chips = []) {
  try {
    if (text) store?.setItem(CHAT_DRAFT_KEY, text)
    else store?.removeItem(CHAT_DRAFT_KEY)
    if (chips.length) store?.setItem(CHAT_DRAFT_CHIPS_KEY, JSON.stringify(chips.map((chip) => ({ token: chipToken(chip), label: chip.label }))))
    else store?.removeItem(CHAT_DRAFT_CHIPS_KEY)
  } catch {
    // 保存領域が使えなければ、戻せない（0.1.8 までと同じ）。
  }
}

export function takeChatDraft(store) {
  try {
    const text = store?.getItem(CHAT_DRAFT_KEY) ?? ''
    if (text) store.removeItem(CHAT_DRAFT_KEY)
    return text
  } catch {
    return ''
  }
}

// 退避した札。読めない中身と、札にできない場所は捨てる。
export function takeChatDraftChips(store) {
  try {
    const saved = JSON.parse(store?.getItem(CHAT_DRAFT_CHIPS_KEY) ?? '[]')
    store?.removeItem(CHAT_DRAFT_CHIPS_KEY)
    return saved.flatMap((item) => {
      const chip = chipFromToken(item?.token)
      return chip ? [{ ...chip, ...(typeof item.label === 'string' ? { label: item.label } : {}) }] : []
    })
  } catch {
    return []
  }
}

// 添付した画像の場所と名前（0.1.19）。文や札とは別の名前で退避し、前の版の画面が退避したものも今までどおり読めるようにする。
// 中身はサーバーの作業フォルダーにあるので退避せず、見本は chatImageUrl で読む。
const CHAT_DRAFT_IMAGES_KEY = 'notedock-chat-draft-images'
const CHAT_IMAGE_NAME_RE = /^\d+-[0-9a-f]{8}\.(png|jpe?g|gif|webp)$/ // server/app.mjs の GET /api/chat-image と同じにする

export function keepChatImages(store, images) {
  try {
    if (images.length) store?.setItem(CHAT_DRAFT_IMAGES_KEY, JSON.stringify(images.map(({ path, name }) => ({ path, name }))))
    else store?.removeItem(CHAT_DRAFT_IMAGES_KEY)
  } catch {
    // 保存領域が使えなければ、戻せない（0.1.18 までと同じ）。
  }
}

// 退避した画像。読めない中身と、サーバーが付けた名前の形でない場所は捨てる。setFileKey のあとに呼ぶ（見本のアドレスに鍵が要るため）。
export function takeChatImages(store) {
  try {
    const saved = JSON.parse(store?.getItem(CHAT_DRAFT_IMAGES_KEY) ?? '[]')
    store?.removeItem(CHAT_DRAFT_IMAGES_KEY)
    return saved.flatMap((item) => {
      const file = typeof item?.path === 'string' ? item.path.split(/[\\/]/).pop() : ''
      if (!CHAT_IMAGE_NAME_RE.test(file)) return []
      return [{ path: item.path, name: typeof item.name === 'string' ? item.name : file, preview: chatImageUrl(file) }]
    })
  } catch {
    return []
  }
}

// 結び付けの合図は、引き換えが済むまでタブの中（sessionStorage）に退避する。アドレスから消したあとや、
// 合言葉がまだ無くて引き換えられなかったあと（読み込み直しても）、もう一度引き換えられるようにするため。
const CHAT_BIND_KEY = 'notedock-chat-bind'

export function stashBindCode(store, code) {
  try {
    if (code && SECRET_RE.test(code)) store?.setItem(CHAT_BIND_KEY, code)
  } catch {
    // 保存領域が使えなければ、このページを開いているあいだだけ使う。
  }
}

export function stashedBindCode(store) {
  try {
    const code = store?.getItem(CHAT_BIND_KEY) ?? ''
    return SECRET_RE.test(code) ? code : ''
  } catch {
    return ''
  }
}

// 送った合図と同じものが退避されているときだけ消す（待つあいだに新しい合図が来ていれば残す）。
function dropBindCode(store, code) {
  try {
    if (store?.getItem(CHAT_BIND_KEY) === code) store.removeItem(CHAT_BIND_KEY)
  } catch {
    // 消せなくても、次の引き換えで断られて消える。
  }
}

// 合図を、このタブだけの鍵と引き換える。開けない画面のあいだも送れるよう、問い合わせの共通の口を通さずに fetch で直接送る。
// 引き換えられたら鍵を覚えて返す。合図が使えない（使用済み・期限切れ・形が違う。400・404）ときは合図を捨てる。
// 合言葉がまだ無い（401）・つながらないなどのときは、合図を残して null を返す（あとでもう一度引き換える）。
export async function bindChatCode({ store, fetchImpl, token, code = stashedBindCode(store) }) {
  if (!code) return null
  let response
  try {
    response = await fetchImpl('/api/chat-bind', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-note-editor': '1', ...(token ? { 'x-note-token': token } : {}) },
      body: JSON.stringify({ bind: code }),
    })
  } catch {
    return null
  }
  if (response.status === 400 || response.status === 404) {
    dropBindCode(store, code)
    return null
  }
  if (!response.ok) return null
  let cred = null
  try {
    cred = (await response.json())?.cred
  } catch {
    return null
  }
  if (typeof cred !== 'string' || !SECRET_RE.test(cred)) return null
  rememberChatLink(store, cred)
  dropBindCode(store, code)
  return cred
}

// チャット欄の案内。none は、このタブがどのチャットとも結び付いていないとき。gone は、結び付いたチャットがもう無いとき。
// 文字は表示の言語で引くので、getter にする（main.mjs は CHAT_PARTNER_TEXT[partner] で読む）。
export const CHAT_PARTNER_TEXT = {
  get none() {
    return t('access.partner.none')
  },
  get gone() {
    return t('access.partner.gone')
  },
}

// 送れなかったときに出す文。サーバーが断った理由（409 の error）と、今の相手の様子（partner）で出し分ける。
export function sendFailText(result, partner) {
  const error = result?.data?.error
  if (error === 'chat-gone') return CHAT_PARTNER_TEXT.gone
  if (error === 'no-chat') return CHAT_PARTNER_TEXT.none
  if (result?.status === 409 || partner === 'gone') return CHAT_PARTNER_TEXT.gone
  if (partner === 'none') return CHAT_PARTNER_TEXT.none
  return t('access.sendFailed')
}
