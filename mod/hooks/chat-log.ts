// チャットの会話を、エディターのチャット欄に並べる形にまとめる。今のModの register.ts から写した。
import { sameCommand } from './commands'
import { text as say, type Lang } from './i18n'

const LOG_ITEMS = 20
const LOG_TEXT = 6000

export type LogItem = { kind: 'user' | 'assistant' | 'tools'; text: string }
type Said = { role: 'user' | 'assistant'; text: string; toolUses?: readonly { tool: string }[] }

// 本人に見せない差し込み（システムからの注意書きなど）は、会話の表示から外す。
const HIDDEN_BLOCK = /<(system-reminder|command-name|command-message|command-args|local-command-stdout|local-command-stderr|task-notification|pasted_content|preview-annotation-context|ide_selection|ide_opened_file|user-prompt-submit-hook)\b[^>]*>[\s\S]*?<\/\1>/g
// NoteDock のチャット欄から送ったスラッシュコマンドの発言（<command-name>/名前</command-name> と <command-args>）は、打った形の「/名前 引数」にして出す。
const COMMAND_BLOCK = /<(command-name|command-message|command-args)\b[^>]*>[\s\S]*?<\/\1>/g
// 貼り付けた画像は、ファイルの場所ではなく「（画像）」（英語では (image)）と出す。
const IMAGE_NOTE = /\[Image: source: [^\]]*\]/g

// 道具の種類。2つ目は文字の表のキー（空なら出さない）。
const TOOL_KIND: [RegExp, string][] = [
  [/^mcp__ccd_turn__|^ToolSearch$|^mcp__ccd_view__/, ''],
  [/^Read$/, 'chat-log.read'],
  [/^(Edit|Write|NotebookEdit)$/, 'chat-log.write'],
  [/^Bash$/, 'chat-log.bash'],
  [/^(Grep|Glob)$/, 'chat-log.search'],
  [/^mcp__(Claude_Browser|claude-in-chrome)__/, 'chat-log.browser'],
  [/^Agent$/, 'chat-log.agent'],
  [/^(WebFetch|WebSearch)$/, 'chat-log.web'],
  [/^Skill$/, 'chat-log.skill'],
]

function toolKind(tool: string): string {
  for (const [pattern, kind] of TOOL_KIND) if (pattern.test(tool)) return kind
  return 'chat-log.tool'
}

const commandName = (text: string): string | undefined => /<command-name>([^<]*)<\/command-name>/.exec(text)?.[1]?.trim()

function commandLine(text: string): string {
  const name = commandName(text)
  // 打った形（/ で始まる名前）だけを行にする。ほかは今までどおり隠す。
  if (!name?.startsWith('/')) return text
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim() ?? ''
  const line = `${name}${args ? ` ${args}` : ''}`
  return [line, text.replace(COMMAND_BLOCK, '').trim()].filter(Boolean).join('\n')
}

function countText(counts: Map<string, number>, lang: Lang): string {
  return [...counts].map(([key, n]) => (n > 1 ? say(lang, 'chat-log.count', { kind: say(lang, key), n }) : say(lang, key))).join(say(lang, 'chat-log.separator'))
}

// 会話の中で、NoteDock のチャット欄から送ったコマンドの発言の番号。sent は送ったコマンドの名前（送った順）。
// 会話には誰が打ったかが残らないので、名前が合う発言を後ろから、送った数だけ選ぶ。
function sentCommandIndexes(messages: readonly Said[], sent: readonly string[]): Set<number> {
  const left = new Map<string, number>()
  for (const name of sent) left.set(name, (left.get(name) ?? 0) + 1)
  const out = new Set<number>()
  for (let i = messages.length - 1; i >= 0 && left.size; i--) {
    const message = messages[i]
    if (message?.role !== 'user') continue
    const name = commandName(message.text ?? '')
    if (!name?.startsWith('/')) continue
    const key = [...left.keys()].find(k => sameCommand(name.slice(1), k))
    if (key === undefined) continue
    out.add(i)
    const n = (left.get(key) ?? 1) - 1
    if (n > 0) left.set(key, n)
    else left.delete(key)
  }
  return out
}

// 会話を、エディターの枠に並べる形にまとめる。続いた道具の使用は1行に数でまとめる。
// sent：NoteDock のチャット欄から送ったコマンドの名前。その発言だけを「/名前 引数」で出し、Claude アプリの入力欄で打ったコマンド（/model など）は 0.1.6 までと同じく隠す。
// lang：道具の種類と「（画像）」の言語。
export function summarizeTranscript(messages: readonly Said[], limit = LOG_ITEMS, sent: readonly string[] = [], lang: Lang = 'en'): LogItem[] {
  const shown = sentCommandIndexes(messages, sent)
  const items: LogItem[] = []
  let tools: Map<string, number> | null = null
  const flush = () => {
    if (tools && tools.size) items.push({ kind: 'tools', text: countText(tools, lang) })
    tools = null
  }
  for (const [i, message] of messages.entries()) {
    const said = shown.has(i) ? commandLine(message.text ?? '') : (message.text ?? '')
    const text = said.replace(HIDDEN_BLOCK, '').replace(IMAGE_NOTE, say(lang, 'chat-log.image')).trim()
    if (text) {
      flush()
      items.push({ kind: message.role, text: text.length > LOG_TEXT ? `${text.slice(0, LOG_TEXT)}…` : text })
    }
    for (const use of message.toolUses ?? []) {
      const kind = toolKind(use.tool)
      if (!kind) continue
      tools ??= new Map()
      tools.set(kind, (tools.get(kind) ?? 0) + 1)
    }
  }
  flush()
  return items.slice(-limit)
}
