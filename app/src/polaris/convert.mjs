// 「Polaris Planner と連動」しているときの「タスクにする」。行の文字から、作るタスクの名前と、行を書き換えたあとの形を決める。DOM に触らない。
// 行は「- [ ] [[名前]]」にする（Polaris Planner は [[ ]] だけをタスクへのリンクとして読む）。時刻で始まる行は「- [ ] 9:00 - 10:00 [[名前]]」と、時刻を残す。
import { cutBytes, cutGraphemes, taskNameSlug } from '../task-line.mjs'
import { core } from './core.generated.mjs'
import { headingOf } from './read.mjs'

const LEAD = /^((?:[\t ]*>[\t ]?)*[\t ]*)((?:[-*+]|\d{1,9}[.)])[\t ]+)?/
const TIME = /^(\d{1,2})[:：](\d{2})(?:\s*[-–〜~]\s*(\d{1,2})[:：](\d{2}))?\s+(?=\S)/

// 名前に使えない字とリンクの記号と、最後の .md（[[A.md]] は、別のノート A.md を指すため）を外し、nameError の長さ（80字、240バイト）に収める。
function nameOf(text) {
  let name = taskNameSlug(text).replace(/(\.md)+$/i, '')
  for (let max = 80; [...name].length > 80; max -= 1) name = cutGraphemes(name, max)
  return cutBytes(name, 240).trim().replace(/[.\s]+$/, '')
}

// 選択と予定の外の行には、チェックボックスを足さず、文を [[名前]] に変えるだけにする（外の行のチェックは、Polaris Planner も NoteDock もタスクに写さないため）。

// found は taskFromLine の答え。boxed は、チェックボックスがなければ足すか。{ name, link, before（書き換える前の行の頭と文）, after, lines（タスクのノートの本文にする行） }。
// - before と after は { lead, body }。lead は行の頭から、記号、チェックボックスまで（前からある印はそのまま）。body はその後ろ
// - 名前に使えない字などを外したときは、元の文が消えないように、本文の先頭に入れる
export function convertLine(found, boxed) {
  const text = found.lineText.replace(/\s+$/, '')
  const [head, space, mark = ''] = LEAD.exec(found.list ? text : text.match(/^(?:[\t ]*>[\t ]?)*[\t ]*/)[0])
  const lead = head + (found.checkbox?.text ?? '')
  const body = text.slice(lead.length)
  const time = TIME.exec(body)
  const kept = time && Number(time[1]) <= 24 && Number(time[2]) <= 59 ? time[0] : ''
  const title = body.slice(kept.length)
  const name = nameOf(title)
  const link = `[[${name}]]`
  return {
    name,
    link,
    before: { lead, body },
    after: { lead: found.checkbox || !boxed ? lead : `${space}${mark || '- '}[ ] `, body: kept + link },
    lines: [...(name === title.normalize('NFC') ? [] : [title]), ...(found.children?.lines ?? [])],
  }
}

// 「タスクにする」を断る理由（GET /api/polaris の答えから）。なければ null。見るだけのときと、設定のファイルが読めない間は、
// どちらの形で作ればよいか分からないので作らない。Polaris Planner を外したとき（gone）は、オフと同じ形で作る。
export function convertStop(answer) {
  if (answer.readOnly) return answer.readOnly
  const stopped = answer.on && !answer.active ? answer.notices[0] : null
  return stopped?.kind === 'unreadable' ? stopped : null
}

// 1回の変更に入れる changes。at は planAfterCreate の at、children はその children。
export function convertChanges(at, made, children) {
  return [
    { from: at.from, to: at.from + made.before.lead.length + made.before.body.length, insert: made.after.lead + made.after.body },
    ...(children ? [{ from: children.from, to: children.to, insert: '' }] : []),
  ]
}

// 書き換えたあとの行（convertLine の boxed が true のもの）が、その日の「デイリータスクの選択」か予定の行として読まれるか。line は 0 から数える。daily は GET /api/polaris の答えの daily。
export function isDayRow(text, line, made, daily) {
  const lines = text.split('\n')
  lines[line] = made.after.lead + made.after.body
  const next = lines.join('\n')
  return [...core.readPractice(next).rows, ...core.readSchedule(next, headingOf(next, daily.place, daily.settings))].some((row) => row.line === line)
}

export const linkCount = (text, made) => text.split(made.link).length - 1

// あとで打った文字があるときの「取り消す」。リンクを元の文に戻し、足したチェックボックスを外し、移した下の行（removedText）を戻す changes。
// リンクがちょうど1つあるときだけ。行の頭が書き換わっていれば（チェックを付けたなど）、頭はそのままにする。
export function convertUndo(text, made, removedText) {
  if (linkCount(text, made) !== 1) return null
  const at = text.indexOf(made.link)
  const start = text.lastIndexOf('\n', at - 1) + 1
  const next = text.indexOf('\n', at)
  const end = next < 0 ? text.length : next
  const { before, after } = made
  const title = before.body.slice(after.body.length - made.link.length)
  const whole = text.startsWith(after.lead, start) && after.lead !== before.lead
  return [
    ...(whole ? [{ from: start, to: start + after.lead.length, insert: before.lead }] : []),
    { from: at, to: at + made.link.length, insert: title },
    ...(removedText ? [{ from: end, to: end, insert: removedText }] : []),
  ]
}
