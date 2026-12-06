// チャット欄の話し相手と、開いているノートを添える文。
// ファイルはすべて、そのチャットの結び付けのフォルダー（Vault別フォルダーの chats/<番号のハッシュ>）に置く。
// $ を受け取る関数は、register.ts の ioFor からだけ呼ぶ。判断は register.ts の createNotedock と、下の $ を使わない関数で行う。
import { text, type Lang } from './i18n'
import { joinPath, rootKey, type Os } from './platform'

type Host = any

// 本人が打ち込んだ発言の出どころ（入力欄、Remote Control、SDK）。通知や他のModからの発言は入れない。
export const TYPED_ORIGINS: ReadonlySet<string> = new Set(['composer', 'bridge', 'sdk'])

export type EditorState = {
  path?: string
  selection?: string
  dirty?: boolean
  updatedAt?: number
  root?: string
  askChat?: { text: string; at: number }
  sendChat?: { text: string; at: number }
  lines?: { from: number; to: number } | null // 選んでいる行（1から数える）。何も選んでいなければ無い
}

export const MAX_TEXT = 4000 // 入力欄へ入れる文字、添える選択の文字、送る文の上限
const RECENT_MS = 30 * 60 * 1000 // これより古いエディターの状態は添えない

// Vault別フォルダーの中のファイル。区切りは、呼ぶ側が渡すOSで決める。
export function chatFile(os: Os, vaultDir: string, name: string): string {
  return joinPath(os, vaultDir, name)
}

// エディターを開く鍵（URLの #c=…）を消す。会話の記録など、ファイルに残すものに鍵を書かないため。
// 鍵は base64url（A-Z a-z 0-9 _ -）だけでできているので、#c= からその文字が続くところまでを消す（すぐあとに続く文は残す）。
// チャットの番号（s=、43文字）も同じく消す（# のすぐあとでも、& のあとでも）。
export function hideKeys(text: string): string {
  return text.replace(/#c=[A-Za-z0-9_-]*/g, '').replace(/[#&]s=[A-Za-z0-9_-]{43}/g, '')
}

// このチャットの結び付けのフォルダー（Vault別フォルダーの chats/<番号のハッシュ>）。番号そのものはファイルにも場所にも書かない。
// 中身: link.json（Modが書く。時刻と名前）、state.json と share.json（サーバーが書く）、reply.json と log.json（Modが書く）。
export function linkDir(os: Os, vaultDir: string, hash: string): string {
  return joinPath(os, vaultDir, 'chats', hash)
}

// 開いているノートを添えるのは、このチャットに結び付いたエディターの切り替えがオン（share.json が on: true）のときだけ。
export async function shareIsOn($: Host, dir: string, os: Os): Promise<boolean> {
  try {
    return JSON.parse(await $.fs.read(chatFile(os, dir, 'share.json')))?.on === true
  } catch {
    return false
  }
}

// 推測できない番号（32バイトの乱数を base64url にした43文字）と、そのハッシュ（SHA-256の16進）。
export function newLinkText(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function hexOf(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}

// Modが送った「開いてください」の頼み（open.ts）。0.1.7 までの日本語の文と、0.1.8 からの英語の文の両方。
export const OPEN_PROMPT_RE = /NoteDockを開いてください。ブラウザパネルで|NoteDockが開けなかったので、navigate で|Open NoteDock\. In the browser panel|NoteDock did not open\. Navigate to /

// 会話の名前の代わり（Modからは会話のタイトルを読めないため）。最初の本人の発言の初めの部分を使う。
// Modが送った「開いてください」の頼みは除く。
export function titleFrom(items: readonly { kind: string; text: string }[], project: string, lang: Lang = 'en'): string {
  const first = items.find(i => i.kind === 'user' && !OPEN_PROMPT_RE.test(i.text))
  const head = first ? first.text.replace(/\s+/g, ' ').trim() : ''
  const short = head.length > 24 ? `${head.slice(0, 24)}…` : head
  return short ? text(lang, 'chat.title', { project, short }) : project
}

type NoteInfo = { where: string; dirty: boolean; selection: string }

// 添えるノートの中身（場所・保存していない変更・選んでいる文字）。添えないときは null。
function noteInfo(state: EditorState, now: number, root: string, os: Os): NoteInfo | null {
  if (!state.path || !state.updatedAt || now - state.updatedAt > RECENT_MS) return null
  // テスト用のコピーなど別のフォルダーのノートを、今のプロジェクトの同名ファイルと間違えないようにする。
  const other = state.root && rootKey(state.root, os) !== rootKey(root, os)
  // Windowsでは / を \ にそろえ、区切りが混ざらないようにする。
  const win = (p: string) => (os === 'win32' ? p.replace(/\//g, '\\') : p)
  const where = other ? joinPath(os, win(state.root as string), win(state.path)) : state.path
  return { where, dirty: !!state.dirty, selection: state.selection ? state.selection.slice(0, MAX_TEXT) : '' }
}

// 入力欄の @ の候補に出す「選んでいる行」の1行。text は候補を選んだときに入る文（@場所#L12-18）。
// 本文はエンジンが @ のファイルとして読む（行の指定付き）。Modは本文を読まない。
// 出さないとき（ノートが無い・古い・行を選んでいない・場所に空白がある・もう選んだあと）は null。
export type LineMention = { text: string; label: string; description: string }

// 候補を出す言葉。表示の言語にかかわらず、どちらで打っても出す。
const MENTION_WORDS = ['@選んでいる行', '@selection']

export function lineMention(state: EditorState, now: number, root: string, os: Os, token: string, lang: Lang = 'en'): LineMention | null {
  const info = noteInfo(state, now, root, os)
  const lines = state.lines
  if (!info || !lines) return null
  const { from, to } = lines
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) return null
  // 空白のある場所は1語にならず、# のある場所は行の指定（#L）と紛れるので、出さない。
  if (/[\s#]/.test(info.where)) return null
  const mention = `@${info.where}#L${from === to ? from : `${from}-${to}`}`
  if (token === mention) return null
  const fits = token === '@' || mention.startsWith(token) || MENTION_WORDS.some(word => word.startsWith(token) || token.startsWith(word))
  if (!fits) return null
  const path = state.path ?? ''
  return {
    text: mention,
    label: from === to ? text(lang, 'chat.lineOne', { path, line: from }) : text(lang, 'chat.lineRange', { path, from, to }),
    // エンジンが読むのは保存したファイル。保存前の変更があると、行がずれることがある。
    description: text(lang, info.dirty ? 'chat.lineDescriptionDirty' : 'chat.lineDescription'),
  }
}

// 本人が打った発言に、prompt.submit のフックで context として添える文。Claude に読ませる文なので英語だけ（本人の決定 A-004 log-024）。
// typed は本人が入力欄で打った文。選んでいる行をすべて含む @場所#L があれば、選んでいる文字は添えない（同じ行が2回届かないように）。
// 保存していない変更があるときは、エンジンが読む保存したファイルと中身が違うことがあるので、省かない。
export function describeNote(state: EditorState, now: number, root: string, os: Os, typed = ''): string | null {
  const info = noteInfo(state, now, root, os)
  if (!info) return null
  const lines = [`Note open in the editor: ${info.where}`]
  if (info.dirty) lines.push('This note has unsaved changes.')
  if (info.selection && (info.dirty || !pointsAtSelection(typed, info.where, state.lines))) lines.push(`Selected text:\n${info.selection}`)
  return lines.join('\n')
}

// エディターのチャット欄から送る文の末尾に足す、短い案内。
// Modが $.prompt.submit で送る文には、Mod自身の prompt.submit フックが呼ばれず、context も渡せないため、文そのものに足す。
// 英語だけで書く。会話の記録と照らすとき（isSentText）は、0.1.7 までの日本語の頭（OLD_SEND_NOTE_HEAD）も受け付ける。
export const SEND_NOTE_HEAD = '(Note open in the editor: '
export const OLD_SEND_NOTE_HEAD = '（エディターで開いているノート: '

// withSelection が false のとき（@ で指した行に、選んでいる行がもう入っているとき）は、場所だけを添える。
// 場所と「保存していない変更があります」は残す（@ の行は保存したファイルから読むので、変更があることは伝える）。
export function noteForSend(state: EditorState, now: number, root: string, os: Os, withSelection = true): string | null {
  const info = noteInfo(state, now, root, os)
  if (!info) return null
  const head = `${SEND_NOTE_HEAD}${info.where}${info.dirty ? '. It has unsaved changes' : ''})`
  return info.selection && withSelection ? `${head}\nSelected text:\n${quoteForPrompt(info.selection).trimEnd()}` : head
}

// @ で指した行が、選んでいる行をすべて含むか。一部だけ重なるときは含まない（省くと、選んだ行の残りが届かない）。
// 選んでいる行が分からない（古いエディター）ときも、含まないとみなす。
function covers(lines: EditorState['lines'], from: number, to: number): boolean {
  if (!lines || !Number.isInteger(lines.from) || !Number.isInteger(lines.to)) return false
  return from <= lines.from && to >= lines.to
}

// ターミナル版の入力欄で打った文に、開いているノートの選んでいる行を指す @場所#L があるか。
// その @ はエンジンが読んで渡すので、選んでいる文字は添えない。where は候補が入れる場所と同じ形（noteInfo の where）。
export function pointsAtSelection(typed: string, where: string, lines: EditorState['lines']): boolean {
  if (!typed) return false
  const re = /(?<![0-9A-Za-z._%+-])@([^\s@#]+)#L(\d+)(?:-(\d+))?(?![0-9A-Za-z_-])/g
  for (const m of typed.matchAll(re)) {
    const from = Number(m[2])
    const to = m[3] === undefined ? from : Number(m[3])
    if (m[1] === where && covers(lines, from, to)) return true
  }
  return false
}

// 送る文（打った文の上限を守ったもの）に案内を足す。案内が無ければそのまま。
export function withNote(text: string, note: string | null): string {
  return note ? `${text}\n\n${note}` : text
}

// 窓のチャット欄で打った文の中の「@場所#L12-18」。Modが送る文では、エンジンは @ のファイルを読まないので、
// Modが保存したファイルからその行を読み、文の末尾に添える。場所は Vault から見た場所に限る（外へ出る .. や絶対パスは読まない）。
// 英語だけで書く。0.1.7 までの日本語の頭も、会話の記録と照らすときに受け付ける。
export const MENTION_HEAD = '(Lines referenced with @, read from the saved file)'
export const OLD_MENTION_HEAD = '（@ で指した行。保存したファイルから読んだもの）'
const MAX_MENTIONS = 5 // 1つの文で読む @ の数
const MAX_MENTION_LINES = 400 // 1つの @ で読む行の数
const MAX_MENTION_TEXT = 20000 // 添える塊の文字の合計（見出しと囲みも入れる）

export type LineRef = { path: string; from: number; to: number }

// dropTail: 文が上限で切られたときは、文の終わりで終わる指定を捨てる（切れて別の行を指しているかもしれない）。
export function lineRefsIn(text: string, dropTail = false): LineRef[] {
  const found: LineRef[] = []
  const seen = new Set<string>()
  // @ の前が英数字や . _ % + - のとき（メールアドレスなど）は拾わない。後ろは数字・英字・- 以外なら何が続いてもよい（「@a.md#L1を直して」）。
  const re = /(?<![0-9A-Za-z._%+-])@([^\s@#]+)#L(\d+)(?:-(\d+))?(?![0-9A-Za-z_-])/g
  for (const m of text.matchAll(re)) {
    if (dropTail && (m.index ?? 0) + m[0].length === text.length) continue
    const path = m[1]
    const from = Number(m[2])
    const to = m[3] === undefined ? from : Number(m[3])
    if (!safeVaultPath(path) || !Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < from) continue
    const key = `${path}#${from}-${to}`
    if (seen.has(key)) continue
    seen.add(key)
    found.push({ path, from, to })
    if (found.length >= MAX_MENTIONS) break
  }
  return found
}

// Vault の中の .md だけ。絶対パス・ドライブ名・\ ・ . で始まる段（.. や .git も）・空の段は読まない（サーバーが断る名前と合わせる）。
export function safeVaultPath(path: string): boolean {
  if (!/\.md$/i.test(path) || path.startsWith('/') || /[\\:]/.test(path)) return false
  return path.split('/').every(part => part !== '' && !part.startsWith('.'))
}

// 読んだ中身（読めなければ null）から、文に添える塊を作る。行には番号を付ける。
// MAX_MENTION_TEXT は、塊の見出し・名前・囲みも含めた文字の合計の上限（送る文全体の長さを抑えるため）。
// attached は、行を実際に添えた指定（読めなかった・ファイルが短い・長すぎて添えなかったものは入れない）。
type MentionRead = { ref: LineRef; where: string; text: string | null }
export type Mentions = { text: string | null; attached: LineRef[] }

function blockOf(read: MentionRead[]): Mentions {
  if (!read.length) return { text: null, attached: [] }
  const parts: string[] = []
  const attached: LineRef[] = []
  let used = MENTION_HEAD.length + 1
  // 読めなかった・長すぎたなどの断りの1行は、上限を超えても入れる（指したことに Claude が気づけるように）。
  // 断りは1つの @ に1行で、@ は MAX_MENTIONS までなので、超える分は小さい。
  const add = (part: string, always = false) => {
    if (!always && used + part.length + 2 > MAX_MENTION_TEXT) return false
    used += part.length + 2
    parts.push(part)
    return true
  }
  const skip = (name: string) => add(`${name}: too long, not attached`, true)
  for (const { ref, where, text } of read) {
    const name = `@${where}#L${ref.from === ref.to ? ref.from : `${ref.from}-${ref.to}`}`
    if (text === null) {
      add(`${name}: could not be read`, true)
      continue
    }
    const lines = text.replace(/\r\n?/g, '\n').split('\n')
    if (lines.length && lines[lines.length - 1] === '') lines.pop()
    if (ref.from > lines.length) {
      add(`${name}: this file has only ${lines.length} lines`, true)
      continue
    }
    const last = Math.min(ref.to, lines.length, ref.from + MAX_MENTION_LINES - 1)
    // 名前・切った理由・囲み（最大でこのくらい）の分を先に取っておく。
    const room = MAX_MENTION_TEXT - used - name.length - 80
    const body: string[] = []
    let size = 0
    for (let n = ref.from; n <= last; n += 1) {
      const line = `${n}\t${lines[n - 1]}`
      if (size + line.length + 1 > room) break
      size += line.length + 1
      body.push(line)
    }
    if (!body.length) {
      skip(name)
      continue
    }
    const shown = ref.from + body.length - 1
    const cut = shown < Math.min(ref.to, lines.length) ? ` (up to line ${shown}; cut here because it is long)` : shown < ref.to ? ` (this file has only ${lines.length} lines)` : ''
    const longest = Math.max(2, ...body.map(line => (line.match(/`+/g) ?? []).reduce((a, b) => Math.max(a, b.length), 0)))
    const fence = '`'.repeat(longest + 1)
    if (add(`${name}${cut}\n${fence}\n${body.join('\n')}\n${fence}`)) attached.push({ path: ref.path, from: ref.from, to: shown })
    else skip(name)
  }
  return { text: parts.length ? `${MENTION_HEAD}\n${parts.join('\n\n')}` : null, attached }
}

export function mentionBlock(read: MentionRead[]): string | null {
  return blockOf(read).text
}

// 打った文の「@場所」（行の指定なし。ノート全体）。エンジンは Modが送る文の @ を読まないので、Claude は会話のフォルダーから探す。
// エディターの Vault が会話のフォルダーと違うときだけ、Vault の中の本当の場所を添える（同じなら、そのままで見つかる）。
export const PLACES_HEAD = '(Where the notes referenced with @ are)'
export const OLD_PLACES_HEAD = '（@ で指したノートの場所）'

// 送った文の末尾に足す案内の頭。新しい英語の頭と、0.1.7 までの日本語の頭（Modを入れ替えた直後に、前の版が送った文と照らすため）。
const SENT_HEADS = [SEND_NOTE_HEAD, MENTION_HEAD, PLACES_HEAD, OLD_SEND_NOTE_HEAD, OLD_MENTION_HEAD, OLD_PLACES_HEAD]

export function noteRefsIn(text: string, dropTail = false): string[] {
  const found: string[] = []
  const re = /(?<![0-9A-Za-z._%+-])@([^\s@#]+?\.md)(?![0-9A-Za-z_\-#/])/gi
  for (const m of text.matchAll(re)) {
    if (dropTail && (m.index ?? 0) + m[0].length === text.length) continue
    const path = m[1] ?? ''
    if (!safeVaultPath(path) || found.includes(path)) continue
    found.push(path)
    if (found.length >= MAX_MENTIONS) break
  }
  return found
}

// 打った文の @ の行を読んで、添える塊を作る。read はファイルを読む関数（読めなければ throw）。
// 読むのはエディターの Vault（state.root、無ければ会話のフォルダー）の中。塊に書く場所は、会話のフォルダーと同じなら Vault から見た場所。
// real は、たどった先の場所を返す関数（読めなければ throw）。シンボリックリンクで Vault の外へ出る場所は読まない。
// 打った文が上限（MAX_TEXT）で切られていたら、末尾で切れたかもしれない指定は読まない（別の行を読まないため）。
export async function readMentions(
  typed: string,
  state: EditorState,
  root: string,
  os: Os,
  read: (path: string) => Promise<string>,
  real: (path: string) => Promise<string>,
): Promise<Mentions> {
  const cutTail = typed.length >= MAX_TEXT
  const refs = lineRefsIn(typed, cutTail)
  const vault = typeof state.root === 'string' && state.root ? state.root : root
  const other = rootKey(vault, os) !== rootKey(root, os)
  const win = (p: string) => (os === 'win32' ? p.replace(/\//g, '\\') : p)
  const places = other ? noteRefsIn(typed, cutTail).map(path => `@${path}: ${joinPath(os, win(vault), win(path))}`) : []
  const placeText = places.length ? `${PLACES_HEAD}\n${places.join('\n')}` : null
  if (!refs.length) return { text: placeText, attached: [] }
  const read2 = await Promise.all(
    refs.map(async ref => {
      const file = joinPath(os, win(vault), win(ref.path))
      const inside = await Promise.all([real(vault), real(file)]).then(
        ([v, f]) => {
          // たどった先も、Vault の中の . で始まらない .md でなければ読まない（サーバーが断る場所と合わせる）。
          const head = `${rootKey(v, os).replace(/[\\/]+$/, '')}${os === 'win32' ? '\\' : '/'}`
          const key = rootKey(f, os)
          return key.startsWith(head) && safeVaultPath(key.slice(head.length).replace(/\\/g, '/'))
        },
        () => false,
      )
      const text = inside
        ? await read(file).then(
            t => (typeof t === 'string' ? t : null),
            () => null,
          )
        : null
      return { ref, where: other ? file : ref.path, text }
    }),
  )
  const got = blockOf(read2)
  return { text: [got.text, placeText].filter(Boolean).join('\n\n') || null, attached: got.attached }
}

export async function mentionsForSend(...args: Parameters<typeof readMentions>): Promise<string | null> {
  return (await readMentions(...args)).text
}

// @ で指して実際に添えた行に、開いているノートの選んでいる行がすべて入っているか（入っていれば、選んでいる文字は添えない）。
// 保存していない変更があるときは、添えた行（保存したファイル）と選んでいる文字が違うことがあるので、省かない。
export function coversSelection(attached: LineRef[], state: EditorState): boolean {
  if (state.dirty) return false
  return attached.some(ref => ref.path === state.path && covers(state.lines, ref.from, ref.to))
}

// 番の文が、エディターから送った文かどうか。sent は送った文そのもの（案内付き）か、
// Modを読み込み直したあとならエディターが書いた送る文（案内なし）。後者は、末尾に案内か @ の行が続く形も同じ文とみなす。
export function isSentText(turnText: string, sent: string): boolean {
  const a = turnText.trim()
  const b = sent.trim()
  if (a === b) return true
  if (b === '' || !a.startsWith(b)) return false
  const rest = a.slice(b.length).trimStart()
  return SENT_HEADS.some(head => rest.startsWith(head))
}

export function quoteForPrompt(text: string): string {
  return `${text
    .slice(0, MAX_TEXT)
    .split('\n')
    .map(line => `> ${line}`)
    .join('\n')}\n`
}
