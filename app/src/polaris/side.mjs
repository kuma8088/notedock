// 右の列「タスク」の、Polaris Planner と連動しているときの区分（今日の仕事、これからの仕事）。描くのは task-side.mjs から呼ばれたときだけ。
import { t } from '../i18n/index.mjs'
import { el, pressable, taskCheckbox, taskRow } from './widget.mjs'

export const POLARIS_FOLDS = ['today', 'upcoming']

// 覚えておいた開閉（polaris-side-folds）。初めはどちらも開く。
export function polarisFolds(saved) {
  return Object.fromEntries(POLARIS_FOLDS.map((key) => [key, saved?.[key] !== false]))
}

// 区分に出すもの。view は GET /api/polaris?date=今日 の答え、can は todayModel と同じ。
// notes：区分の上に出す文。見るだけの理由と、今日のノートの行だけにチェックがある仕事（本文の部品を開いていなくても分かるように）。
// add：'polaris'（「仕事を足す」を出す）、'none'（見るだけなので何も出さない）、'notedock'（足す操作がまだつながっていないので、前からの「新しいタスク」のまま）。
export function sideModel(view, can = {}) {
  const canCheck = Boolean(can.check) && !view.readOnly
  const short = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
  return {
    notes: [...(view.readOnly ? [view.readOnly] : []), ...view.notices.filter((notice) => notice.kind === 'rowOnly')].map(({ key, params }) => t(key, params)),
    add: !can.add ? 'notedock' : view.readOnly ? 'none' : 'polaris',
    today: view.tasks.map((task) => ({ ...taskRow(task, { canCheck }), meta: task.time, overdue: false })),
    upcoming: view.upcoming.map((task) => ({
      ...taskRow(task, { canCheck }),
      meta: task.overdue ? t('task-side.overdue', { due: short(task.date) }) : task.date && short(task.date),
      overdue: task.overdue,
    })),
  }
}

// noBlock：開いている今日のノートに「今日」のブロックがない（「入れる」を出す）。
// folds・onFold(key)：開閉。act は { open(path, event), check(id, done), insert() }。
export function polarisSections(model, { noBlock, folds, onFold, act }) {
  const item = (section, task) => {
    const li = el('li', `task-item task-${task.done ? 'done' : 'todo'}`)
    li.append(task.check ? taskCheckbox(task, `polaris-check:${section}:${encodeURIComponent(task.id)}`, act.check) : el('span', 'polaris-nocheck'))
    if (task.path) {
      const open = pressable('task-open', task.title, `polaris-open:${section}:${encodeURIComponent(task.id)}`, (event) => act.open(task.path, event))
      open.title = task.path
      li.append(open)
    } else li.append(el('span', 'task-open polaris-plain', task.title))
    if (task.meta) {
      const meta = el('span', 'task-meta')
      meta.append(el('span', task.overdue ? 'task-due task-overdue' : 'task-due', task.meta))
      li.append(meta)
    }
    return li
  }
  const section = (key) => {
    const list = model[key]
    const box = el('section', `task-side-fold polaris-side-${key}`)
    const row = el('div', 'task-side-row')
    const head = pressable('task-section-head', undefined, `polaris-${key}`, () => onFold(key))
    head.setAttribute('aria-expanded', String(folds[key]))
    head.append(el('span', 'task-caret', folds[key] ? '▾' : '▸'), el('span', 'task-section-label', t(`polaris.tasks.${key}`)), el('span', 'task-count', String(list.length)))
    row.append(head)
    box.append(row)
    if (!folds[key]) return box
    if (!list.length) box.append(el('p', 'task-empty', t('task-side.empty')))
    else {
      const ul = el('ul', 'task-list')
      for (const task of list) ul.append(item(key, task))
      box.append(ul)
    }
    return box
  }
  const parts = POLARIS_FOLDS.map(section)
  if (noBlock) {
    const p = el('p', 'polaris-side-note', t('polaris.noBlock'))
    p.append(' ', pressable('task-side-new', t('polaris.insert'), 'polaris-insert', () => act.insert()))
    parts.unshift(p)
  }
  parts.unshift(...model.notes.map((text) => el('p', 'polaris-side-note is-warn', text)))
  return parts
}
