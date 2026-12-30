// 「仕事を足す」で書く文を作る。タスクのノートの中身と、今日のノートの「デイリータスクの選択」の行。ファイルにも DOM にも触らない。
import { normalizeKey } from '../links.mjs'
import { setProperty } from '../yaml-lite.mjs'
import { core } from './core.generated.mjs'
import { baseOf } from './read.mjs'

// 新しいタスクのノート。形は、Polaris Planner の配布の Vault が教えているものと同じ。
// 優先度の名前と値、タスクの見分け方（タグか、プロパティ）は、TaskNotes の設定 tasknotes から読む。書いていないものは配布の Vault の値。
// date は予定日、due は期限、chosen は「今日」（今日する仕事に選んだ日）、project は案件に書く名前。どれもなければ書かない。body は本文。
export function taskNoteText({ date, due, chosen, project }, body, tasknotes) {
  const own = tasknotes ?? {}
  const byProperty = own.taskIdentificationMethod === 'property' && own.taskPropertyName
  const props = [
    ['状態', 'これから'],
    [own.fieldMapping?.priority || '優先度', own.defaultTaskPriority || '通常'],
    ['予定日', date],
    ['期限', due],
    ['案件', project && [`[[${project}]]`]],
    ['今日', chosen],
    byProperty ? [own.taskPropertyName, own.taskPropertyValue ?? ''] : ['tags', [String(own.taskTag || 'task').replace(/^#/, '')]],
  ]
  const front = props.filter(([, value]) => value !== undefined && value !== '').reduce((text, [key, value]) => setProperty(text, key, value), '---\n---')
  return `${front}\n${body}`
}

// [[ ]] の中に書く名前。同じ名前のノートがほかにもあれば、フォルダーまで書く。path は NFC のパス、known は全部のノートのパス（NFC）。
export function linkNameOf(path, known) {
  const name = normalizeKey(baseOf(path)).toLowerCase()
  const twin = [...known].some((rel) => rel !== path && normalizeKey(baseOf(rel)).toLowerCase() === name)
  return twin ? path.replace(/\.md$/, '') : baseOf(path)
}

// 今日のノートの文に「デイリータスクの選択」の見出しがあるか。
export const hasSelection = (text) => Boolean(core.readPractice(text).at.デイリータスクの選択)

// 「デイリータスクの選択」に、names（[[ ]] の中の名前）を1行ずつ足した文。空の「- [ ]」があれば、最初の1つはそこに入れる。
// 見出しがないとき、足しても選んだ仕事として読まれない書き方（閉じていないコードの囲みの中など）のときは null。
export function addSelectionRows(text, names) {
  if (!names.length) return text
  const { at, rows } = core.readPractice(text)
  if (!at.デイリータスクの選択) return null
  const { start, end } = at.デイリータスクの選択
  const lines = text.split('\n')
  const readsAs = (next, count) => core.readPractice(next.join('\n')).rows.length === rows.length + count
  for (let i = start + 1; i <= end; i++) {
    const box = lines[i].match(/^(\s*(?:[-*+]|\d+[.)])\s+\[ \])\s*$/)?.[1]
    if (!box) continue
    const next = [...lines.slice(0, i), ...names.map((name) => `${box} [[${name}]]`), ...lines.slice(i + 1)]
    if (readsAs(next, names.length)) return next.join('\n')
  }
  const added = names.map((name) => `- [ ] [[${name}]]`)
  const after = lines.slice(end + 1)
  const next = [...lines.slice(0, end + 1), ...(end === start ? [''] : []), ...added, ...(end === start && after[0]?.trim() ? [''] : []), ...after]
  return readsAs(next, names.length) ? next.join('\n') : null
}
