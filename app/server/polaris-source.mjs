// Polaris Planner の main.js から、NoteDock が見張る2か所の文字を切り出して sha256 を作る。文字として読むだけで、動かさない。
// - core：Obsidian に触らない計算の部分。scripts/vendor-polaris.mjs が src/polaris/core.generated.mjs に取り込む。
//   ホームの画面だけが使う関数（SCREEN_ONLY）の中身だけは外す。画面だけが変わった版で、書き込みを止めないため。ほかは、足された行も含めて全部を見る。
// - copied：ファイルを読み書きする側のうち、NoteDock が同じ決まりで書いた関数（COPIED）。計算だけを見張ると、こちらのずれに気づけない。
// 取り込むスクリプトと、使う人の Vault に入っている版の見分け（server/polaris.mjs）の両方が、ここの同じ関数を使う。
import crypto from 'node:crypto'

// ホームの画面と案内だけが使い、NoteDock は使わない関数。
const SCREEN_ONLY = ['repeatHint', 'offers', 'tickRow', 'brief', 'arrange']
// NoteDock が使う計算。src/polaris/core.generated.mjs の core に入る。
export const USED = Object.freeze(['CHOICES', 'DEFAULTS', 'KINDS', 'PLACES', 'TEMPLATES', 'above', 'addGoals', 'addHeads', 'applySchedule', 'around', 'builtIn', 'byKind', 'chain', 'clockText', 'complete', 'dayLine', 'fill', 'fillSteps', 'firstDay', 'firstForm', 'firstSettings', 'frameWord', 'hasBlock', 'inherit', 'isNewcomer', 'isPlan', 'isPlannerNote', 'kindOf', 'lineDone', 'matchQuestions', 'monday', 'nameError', 'namesAround', 'noTargets', 'oldWay', 'parseSheet', 'past', 'periods', 'pickHeading', 'pickToday', 'plan', 'plus', 'problems', 'question', 'readPractice', 'readSchedule', 'realDate', 'reopen', 'settled', 'sidesOf', 'span', 'tick', 'visible', 'winner'])
export const HELPERS = Object.freeze(['clock', 'title', 'label', 'day', 'num', 'blank', 'usual', 'isDone'])
// 0.1.0 と 0.1.1 の2つの sha256（この2つの違いは画面だけ）と、0.1.2 の2つの sha256。ノートの読み書きの違いは、server/polaris.mjs の config が見分けて扱う。
// どちらの copied も、0.1.2 まで見張っていた関数の一覧（COPIED_BEFORE）で作る。
export const OLDER = Object.freeze({ core: 'f61f9135651e8f35810e0f782ed06aaa61e04e6698617e613c55fe571a6ca7ec', copied: 'e6feec7e065662637ef649f90b14bc25ff481d2cc810c4fc0b4b5624996ce745' })
export const PREVIOUS = Object.freeze({ core: '4df8b613c017af1b9a898c26eab2d914e20c774a11b90a5fc6b4586f851f204c', copied: 'b9ffb7684de8721b4a9d641676a0a5c2b234d8dbdab173db8994fe7b43eedb4b' })
const CORE_START = 'const DEFAULTS = {'
const CORE_END = '/* ---- Obsidianの画面 ---- */'
const COPIED_BEFORE = Object.freeze(['folder', 'dailyFormat', 'dailyPath', 'openDaily', 'fromTemplate', 'place', 'dailyOwner', 'dailyTemplate', 'sameDaily', 'named', 'makeNote', 'hasYear', 'inPlan', 'growNow', 'copyGoals', 'inside', 'sheetList', 'read', 'plainTasks', 'lostTasks', 'finish', 'rowsIn', 'keyOf', 'taskOf', 'sync', 'edit', 'write', 'ownDaily', 'theirDaily', 'usesTheirs', 'filled', 'folders', 'lookFor', 'today', 'fixedDate', 'lookingBack', 'fresh', 'props', 'memory', 'remember', 'grow', 'linkedTask'])
// 0.2.0 で足された、期間ごとの形、場所、読み方、作り方を決める関数。
export const COPIED = Object.freeze([...COPIED_BEFORE, 'filledOwn', 'templateText', 'filledIn', 'value', 'sheetPlace', 'misread', 'formOf', 'placesOf', 'decide', 'ownPlace', 'spot', 'pathAt', 'startOf', 'periodPaths', 'pathsOf', 'ownKinds', 'theirKinds', 'theirName', 'inFolder', 'sheetAs', 'counts', 'periodAt', 'linkName', 'material', 'scan', 'unset', 'practiceUsed', 'dayClosed', 'isAway', 'newcomer', 'undecided', 'ownTemplate', 'renamed', 'noteOf', 'loadSheets', 'goalHeading', 'practicePath', 'readSetup'])

const lf = (text) => text.replace(/\r\n/g, '\n')
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex')

// 計算の部分の文字。除くのは、SCREEN_ONLY の関数（行の頭の function から、行の頭の } まで）、行の頭のコメント、空の行、外に出す名前の一覧（const core = { … }。名前だけのとき）。
export function coreOf(text) {
  const source = lf(text)
  const start = source.indexOf(CORE_START)
  const end = source.indexOf(CORE_END)
  if (start < 0 || end < start) throw new Error('計算の部分が見つかりません')
  let inside = false
  const kept = source.slice(start, end).split('\n').filter((line) => {
    if (inside) {
      inside = line !== '}'
      return false
    }
    inside = SCREEN_ONLY.some((name) => line.startsWith(`function ${name}(`)) && line.endsWith('{')
    return !inside && line.trim() !== '' && !/^(\/\/|\/\*(?:(?!\*\/).)*\*\/$|const core = \{[\w$, ]*\};$)/.test(line)
  })
  return `${kept.join('\n')}\n`
}

export function copiedOf(text, names = COPIED) {
  const lines = lf(text).split('\n')
  const from = lines.findIndex((line) => line.startsWith('class PolarisPlanner '))
  if (from < 0) throw new Error('PolarisPlanner のクラスが見つかりません')
  // なければ、ないことも sha256 に入れる。
  return names.map((name) => {
    const head = new RegExp(`^  (?:async )?${name}\\(.*\\{`)
    const start = lines.findIndex((line, i) => i > from && head.test(line))
    if (start < 0) return `（なし）${name}`
    // 1行で閉じる関数は、その行だけ。
    if (/\}(\s*\/\/.*)?$/.test(lines[start])) return lines[start]
    const end = lines.indexOf('  }', start)
    if (end < 0) throw new Error(`関数の終わりが見つかりません：${name}`)
    return lines.slice(start, end + 1).join('\n')
  }).join('\n')
}

// text の版。取り込んだもの（now。CORE_SHA256 と COPIED_SHA256）と同じなら 'now'、0.1.2 なら 'previous'、0.1.1 までなら 'older'、どれでもなければ null。
export function knownAs(text, now) {
  const same = (hashes, own) => hashes.core === own.core && hashes.copied === own.copied
  if (same(sourceHashes(text), now)) return 'now'
  const before = sourceHashes(text, COPIED_BEFORE)
  return same(before, PREVIOUS) ? 'previous' : same(before, OLDER) ? 'older' : null
}

export function sourceHashes(text, names = COPIED) {
  return { core: sha256(coreOf(text)), copied: sha256(copiedOf(text, names)) }
}
