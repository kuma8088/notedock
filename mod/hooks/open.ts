// エディターを開くリンクと、Claudeに頼む文。
// 鍵（一度しか使えないリンク用の文字列）は、頼む文と /note の返事にだけ入る。合言葉は入れない。
// link は、このチャットのModが作った番号（推測できない文字列）。エディターのチャット欄の送り先を、このチャットに結び付ける。
// lang は表示の言語（i18n.ts の resolveLang）。en のときも必ず付ける（画面がブラウザーの言語で決めて、帯と食い違わないように）。
import type { Lang } from './i18n'

// anchor はノートの中の見出し。# には鍵とチャットの番号しか入れられない（エディターは t・c・s 以外があると鍵を読まない）ので、anchor= で渡す（0.1.16）。
export function editorUrl(o: { port: number; today: boolean; note?: string; anchor?: string; ticket?: string | null; link?: string | null; lang: Lang }): string {
  const note = o.note ? `note=${encodeURIComponent(o.note)}&${o.anchor ? `anchor=${encodeURIComponent(o.anchor)}&` : ''}` : ''
  const query = `?${o.today ? 'today=1&' : note}lang=${o.lang}`
  const parts = [o.ticket ? `c=${o.ticket}` : '', o.link ? `s=${o.link}` : ''].filter(Boolean)
  const hash = parts.length ? `#${parts.join('&')}` : ''
  return `http://localhost:${o.port}/${query}${hash}`
}

// いつも鍵付きで頼む（2026-11-15 本人の決定）。Claude に読ませる文なので、表示の言語にかかわらず英語（本人の決定 A-004 log-024）。
// 文を変えたら、会話の記録で見分ける chat.ts の OPEN_PROMPT_RE も直す。URL のすぐあとには空白を置く（句読点が付くと、写すときに鍵の一部とみなされることがある）。
export function openPrompt(o: { port: number; ticket: string | null; today: boolean; note?: string; link?: string | null; lang: Lang }): string {
  const url = editorUrl({ port: o.port, today: o.today, note: o.note, ticket: o.ticket, link: o.link, lang: o.lang })
  const label = o.today ? "Today's note" : 'Open note'
  return `Open NoteDock. In the browser panel, call preview_start with http://localhost:${o.port} and then navigate to ${url} without doing anything else. (Sent from the "${label}" button above the message box.)`
}

// 開けなかったときに1回だけ送る。そのときの鍵を読んで付ける。
export function retryPrompt(o: { port: number; ticket: string; today: boolean; note?: string; link?: string | null; lang: Lang }): string {
  const url = editorUrl({ port: o.port, today: o.today, note: o.note, ticket: o.ticket, link: o.link, lang: o.lang })
  return `NoteDock did not open. Navigate to ${url} and do not do anything else.`
}
