// 窓のチャット欄から呼べるスラッシュコマンド（スキルと、本人やプロジェクトが作ったコマンド）。
// Claude Code に最初からあるコマンド（/clear、/compact など）と MCP のものは出さず、送られても動かさない。
// /clear で会話が消えると、NoteDock とチャットのつながりも切れるため（2026-12-05 本人の答え 3a）。

export type ChatCommand = { name: string; description: string }

const MAX_COMMANDS = 300 // log.json に書く数（エディターが数秒ごとに読むので抑える）
const MAX_DESCRIPTION = 160 // 1つの説明の文字数
const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_:.-]*$/
// このMod自身のコマンド。Modが自分で走らせると、自分の command.run フックが呼ばれず、答えが返らない。
const OWN_RE = /^(?:notedock:)?(?:note|notedock)$/

// $.command.list() の答えから、チャット欄で出すものだけを選ぶ。
export function chatCommands(list: unknown): ChatCommand[] {
  const out: ChatCommand[] = []
  const seen = new Set<string>()
  for (const c of Array.isArray(list) ? list : []) {
    if (!c || typeof c.name !== 'string' || (c.source !== 'user' && c.source !== 'plugin')) continue
    if (!NAME_RE.test(c.name) || seen.has(c.name)) continue
    if (c.source === 'plugin' && OWN_RE.test(c.name)) continue
    seen.add(c.name)
    const description = typeof c.description === 'string' ? c.description.replace(/\s+/g, ' ').trim() : ''
    out.push({ name: c.name, description: description.length > MAX_DESCRIPTION ? `${description.slice(0, MAX_DESCRIPTION)}…` : description })
    if (out.length >= MAX_COMMANDS) break
  }
  return out
}

// 「/名前 引数」の形なら、名前と引数。/ で始まらない文や、「/Users/…」のような場所は null。
export function parseSlash(text: string): { name: string; args: string } | null {
  const m = /^\/([^\s/]+)(?:\s+([\s\S]*))?$/.exec(text)
  const name = m?.[1] ?? ''
  if (!NAME_RE.test(name)) return null
  return { name, args: (m?.[2] ?? '').trim() }
}

// $.command.list() の答えのうち、Claude Code に最初からあるコマンドの名前（clear、compact など）。
export function builtinNames(list: unknown): Set<string> {
  const out = new Set<string>()
  for (const c of Array.isArray(list) ? list : []) if (c && c.source === 'builtin' && typeof c.name === 'string') out.add(c.name)
  return out
}

// 一覧の中で、打った名前に当たるコマンドの名前。プラグインのスキルは「プラグイン:名前」なので、
// 「名前」だけで打ったときは、当たるものが1つのときだけ選ぶ。無ければ null（動かさない）。
// 打った名前が最初からあるコマンドと同じ（/clear など）なら、名前の後ろが合うほかのもの（foo:clear）も選ばない。
export function findCommand(list: readonly ChatCommand[], name: string, builtins: ReadonlySet<string> = new Set()): string | null {
  if (builtins.has(name)) return null
  if (list.some(c => c.name === name)) return name
  const tail = list.filter(c => c.name.endsWith(`:${name}`))
  return tail.length === 1 ? (tail[0]?.name ?? null) : null
}

// 番の始まりの文（<command-name>/名前</command-name> が入る）から、コマンドの名前を読む。
export function commandOfTurn(text: string): string | null {
  const m = /<command-name>\/?([^<]*)<\/command-name>/.exec(text)
  return m ? (m[1] ?? '').trim() : null
}

// エンジンが解決した名前（プラグイン:名前）と、送った名前が同じコマンドを指すか。
export function sameCommand(got: string | null | undefined, sent: string): boolean {
  return !!got && (got === sent || got.endsWith(`:${sent}`))
}
