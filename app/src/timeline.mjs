// 右のサイドバーの「時間割」（0.1.7、BL-043、A-004 log-018）の計算。画面には触らず、時刻は引数で受け取る（試験で差し替えるため）。
// 元にするのは、その日のデイリーノートの「Today」の見出しの下にある、時刻で始まる箇条書きの行（「- [ ] 4:30 - 5:30 Morning Routine」）。
// 時刻の行の下に字下げした行（時刻のないもの）は、その予定の中の小さな項目として持つ。
// 終わりの時刻がない予定は、その日の24時まで（本人の決定）。終わりが始まりより前なら、次の日の終わりの時刻まで（本人「b」）。
// 0時を過ぎて続く予定（「23:00 - 1:00」）があるうちは、前の日のノートの帯の24時より下に今日のノートの予定を続けて、1本の帯で出す（本人「基本的に23時から1時に作業したいと思ってる人は、ノートが分かれることを望んでないと思うよ。」「a」、A-004 log-018）。
import { t } from './i18n/index.mjs'
import { tagColorOf } from './tag-colors.mjs'
import { tagsIn } from './tags.mjs'
import { plainTitle } from './task-buckets.mjs'

export const DAY_MINUTES = 1440

// 時刻のあとの区切りに使える記号（半角・全角のハイフン、ダッシュ、波線）。
const DASH = '[-‐–—−－~～〜]'
const TIME = '([0-9０-９]{1,2})[:：]([0-9０-９]{2})'
// 「9:00 - 10:00 作業」「9:00-10:00作業」（終わりの時刻のあとは空白がなくてもよい）、「9:00 作業」、「9:00 - 作業」（区切りだけで終わりの時刻がない。始まりだけの予定）。
// 始まりだけの時刻のあとと、区切りだけのあとには空白が要る（「9:00作業」は読まない。「9:00 -5kg」の題名は「-5kg」のまま）。
const RANGE_RE = new RegExp(`^${TIME}(?:\\s*${DASH}\\s*${TIME}(?![0-9０-９:：])|\\s*${DASH}(?=\\s|$)|(?=\\s|$))\\s*(.*)$`)
// 箇条書きの行：字下げ、印（-、*、+、1.）、チェックボックス（[ ] や [x]）、残り。
const LIST_RE = /^([ \t]*)(?:[-*+]|\d+[.)])[ \t]+(?:\[(.)\][ \t]+)?(.*)$/
const HEADING_RE = /^(#{1,6})[ \t]+(.*?)[ \t#]*$/
const FENCE_RE = /^[ \t]*(```|~~~)/

const halfDigits = (text) => text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
const indentOf = (text) => text.replace(/\t/g, '    ').length

// 時刻の文字（「4」「30」）から、0時からの分。時は0〜24、分は0〜59。24時は「24:00」だけ。範囲の外は null。
function minutesOf(hour, minute, { end = false } = {}) {
  const h = Number(halfDigits(hour))
  const m = Number(halfDigits(minute))
  if (m > 59 || h > 24 || (h === 24 && (!end || m !== 0))) return null
  return h * 60 + m
}

// 行の文字から、時刻で始まる予定。時刻で始まらない・時刻がおかしいときは null。
export function parseTimeRange(text) {
  const m = RANGE_RE.exec(text)
  if (!m) return null
  const start = minutesOf(m[1], m[2])
  if (start === null) return null
  let end = DAY_MINUTES
  const open = m[3] === undefined
  if (!open) {
    end = minutesOf(m[3], m[4], { end: true })
    if (end === null) return null
    if (end < start) end += DAY_MINUTES
  }
  return { start, end, open, rest: m[5] }
}

// 見出し（heading。ふだんは「Today」、Polaris Planner と連動しているときはその予定の見出し）の下の行（見出しの次の行から、同じかより大きい見出しの前まで）。見出しがなければ、ノート全体（先頭の frontmatter は除く）。
function todayLines(lines, heading) {
  const wanted = heading.trim().toLowerCase()
  let from = -1
  let level = 0
  for (let i = 0; i < lines.length; i++) {
    const h = HEADING_RE.exec(lines[i])
    if (h && h[2].trim().toLowerCase() === wanted) {
      from = i + 1
      level = h[1].length
      break
    }
  }
  if (from < 0) {
    let start = 0
    if (lines[0]?.trim() === '---') {
      const close = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line))
      if (close > 0) start = close + 1
    }
    return { from: start, to: lines.length, found: false }
  }
  let to = lines.length
  for (let i = from; i < lines.length; i++) {
    const h = HEADING_RE.exec(lines[i])
    if (h && h[1].length <= level) {
      to = i
      break
    }
  }
  return { from, to, found: true }
}

// ノートの文字から、時間割の予定の一覧（始まりの早い順。同じなら書いた順）。
// 予定：{ start, end（分。次の日にかかれば1440より大きい）, open（終わりの時刻を書いていない）, title, done, line（0から数えた行）, tags, items }
// tags：時刻の行に書いたタグの名前（行の中の順。字下げした行のタグは入れない。0.1.8 BL-047）。
// items：予定の下に字下げした、時刻のない行 { title, done（[x]）, task（チェックボックスの行か） }。
export function parseTimeline(text, heading = 'today') {
  const lines = String(text ?? '').split(/\r?\n/)
  const { from, to, found } = todayLines(lines, heading)
  const entries = []
  // 上にある時刻の行（字下げの浅い順）。時刻のない行は、これより深く字下げしたいちばん近い時刻の行の項目になる。
  let owners = []
  let fenced = false
  for (let i = from; i < to; i++) {
    const line = lines[i]
    if (FENCE_RE.test(line)) {
      fenced = !fenced
      owners = []
      continue
    }
    if (fenced || line.trim() === '') continue
    const item = LIST_RE.exec(line)
    if (!item) {
      owners = []
      continue
    }
    const indent = indentOf(item[1])
    const box = item[2]
    const body = item[3]
    while (owners.length && owners.at(-1).indent >= indent) owners.pop()
    const range = parseTimeRange(body)
    if (range) {
      const entry = { start: range.start, end: range.end, open: range.open, title: plainTitle(range.rest), done: box === 'x' || box === 'X', line: i, tags: tagsIn(range.rest), items: [] }
      owners.push({ indent, entry })
      entries.push(entry)
      continue
    }
    const title = plainTitle(body)
    if (owners.length && title) owners.at(-1).entry.items.push({ title, done: box === 'x' || box === 'X', task: box !== undefined })
  }
  entries.sort((a, b) => a.start - b.start || a.line - b.line)
  return { entries, found }
}

// 予定の帯の色（0.1.8 BL-047）：時刻の行のタグのうち、色を付けたタグで行の中でいちばん先に出てくるものの色（本人「A」）。
// 色を付けたタグがなければ null（帯は今の色のまま）。table は tag-colors.mjs の tagColorTable。
export function entryTagColor(entry, table) {
  for (const name of entry.tags ?? []) {
    const color = tagColorOf(table, name)
    if (color) return color
  }
  return null
}

// 時計：Date から、その土地の日付（YYYY-MM-DD）と0時からの分（秒の分も小数で持つ）。
const pad2 = (n) => String(n).padStart(2, '0')
export function clockOf(date) {
  return {
    day: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
    minute: date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60,
  }
}

// 前の日（YYYY-MM-DD）。その土地の暦で1日戻す（夏時間の変わる日も、24時間を引かずに日付で戻す）。
export function previousDay(day) {
  const [y, m, d] = day.split('-').map(Number)
  return clockOf(new Date(y, m - 1, d - 1)).day
}

// 前の日のノートの予定（entries）のうち、今（今日の0時からの分）もまだ続いている予定があるか。
// 当たるのは0時を過ぎて続く予定だけ。終わりのない予定は24時までなので当たらない。終わりの時刻ちょうど（1:00 に終わる予定の 1:00）は続いていない。
export function carriesOver(entries, minute) {
  return entries.some((e) => e.end > DAY_MINUTES && minute + DAY_MINUTES < e.end)
}

// 今やっている予定（いくつでも）と次の予定（まだ終えていないもののうち、始まりがいちばん近いもの。同じ時刻に始まるものは全部）。
// left：今の予定が終わるまでの分、until：次の予定が始まるまでの分（どちらも切り上げ）。
export function timelineNow(entries, minute) {
  const current = entries.filter((e) => e.start <= minute && minute < e.end).map((e) => ({ entry: e, left: Math.ceil(e.end - minute - 1e-9) }))
  const later = entries.filter((e) => e.start > minute && !e.done)
  const first = later.length ? Math.min(...later.map((e) => e.start)) : null
  const next = first === null ? [] : later.filter((e) => e.start === first)
  return { current, next, until: first === null ? null : Math.ceil(first - minute - 1e-9) }
}

// 重なる予定を横に並べるための列。返すのは entries と同じ順の { lane, lanes }。
// 重なりがつながっているまとまりごとに、空いているいちばん左の列に入れ、まとまりの列の数で幅を分ける。
export function timelineLanes(entries) {
  const out = entries.map(() => ({ lane: 0, lanes: 1 }))
  const order = entries.map((e, i) => i).sort((a, b) => entries[a].start - entries[b].start || entries[a].line - entries[b].line)
  let group = []
  let groupEnd = -Infinity
  let laneEnds = []
  const close = () => {
    for (const i of group) out[i].lanes = laneEnds.length
    group = []
    laneEnds = []
  }
  for (const i of order) {
    const e = entries[i]
    // 長さ0の予定も、ほかと重なって見えないよう1分あるものとして並べる。
    const end = Math.max(e.end, e.start + 1)
    if (e.start >= groupEnd) close()
    let lane = laneEnds.findIndex((t) => t <= e.start)
    if (lane < 0) {
      lane = laneEnds.length
      laneEnds.push(end)
    } else {
      laneEnds[lane] = end
    }
    out[i].lane = lane
    group.push(i)
    groupEnd = Math.max(groupEnd === -Infinity ? end : groupEnd, end)
  }
  close()
  return out
}

// 前に時計を見た分（from）から今（to）までに始まった予定のうち、いちばん遅く始まったもの（同じ時刻なら全部）。
// 画面が裏に回って時計が止まっていたあとは、grace 分より前に始まった予定は知らせない（たまった分をまとめて出さないため）。
export const NOTIFY_GRACE = 3
export function startedBetween(entries, from, to, grace = NOTIFY_GRACE) {
  const low = Math.max(from, to - grace)
  const hit = entries.filter((e) => e.start > low && e.start <= to)
  if (hit.length === 0) return []
  const last = Math.max(...hit.map((e) => e.start))
  return hit.filter((e) => e.start === last)
}

// 分を「4:30」の形に。24時を過ぎた分は次の日の時刻（25:00 なら 1:00）。
export function formatMinute(minute) {
  const m = Math.round(minute) % DAY_MINUTES
  return `${Math.floor(m / 60)}:${pad2(m % 60)}`
}

// 残りの分を「45分」「1時間30分」「2時間」の形に。
export function formatSpan(minutes) {
  const m = Math.max(0, Math.round(minutes))
  if (m < 60) return t('timeline.minutes', { m })
  const h = Math.floor(m / 60)
  return m % 60 ? t('timeline.hoursMinutes', { h, m: m % 60 }) : t('timeline.hours', { h })
}

// 題名のない予定の見せ方。
export const untitledEntry = () => t('timeline.untitled')

// 予定が始まったときの知らせの文。
export function startedText(entries) {
  if (entries.length === 0) return ''
  const names = entries.map((e) => e.title || untitledEntry()).join(t('timeline.separator'))
  return t('timeline.started', { time: formatMinute(entries[0].start), names })
}
