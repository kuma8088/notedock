import fs from 'node:fs'
import path from 'node:path'

import { t } from '../src/i18n/index.mjs'
import { PERIODS, buildNote, dailyNotePaths, isValidDate, monthGrid, notePath, periodInfo } from '../src/periodic.mjs'
import { createNote } from './notes.mjs'
import { resolveFolderPath, resolveNotePath } from './paths.mjs'

export class BadRequest extends Error {
  constructor(message) {
    super(message)
    this.status = 400
  }
}

const bad = (message) => ({ error: 'bad-settings', message })

const YEAR_FOLDERS = ['Quarterly', 'Monthly', 'Weekly', 'Daily']

function exists(vaultRoot, rel) {
  try {
    return fs.lstatSync(resolveNotePath(vaultRoot, rel)).isFile()
  } catch {
    return false
  }
}

export function checkNow(now) {
  if (typeof now !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(now) || !isValidDate(now.slice(0, 10))) {
    throw new BadRequest(t('server.periodic.badNow'))
  }
  const hour = Number(now.slice(11, 13))
  const minute = Number(now.slice(14, 16))
  if (hour > 23 || minute > 59) throw new BadRequest(t('server.periodic.badNow'))
}

export function checkRequestShape({ period, date, now }) {
  if (!PERIODS.includes(period)) throw new BadRequest(t('server.periodic.badPeriod'))
  if (typeof date !== 'string' || !isValidDate(date)) throw new BadRequest(t('server.periodic.badDate'))
  checkNow(now)
}

// 置き場の中を見て決めた置き方の覚え。キーは置き場のフルパス。{ mtime, years: [[年のフォルダーのフルパス, mtime]], layout }。
// フォルダーの更新時刻は、すぐ中のものが増えた・減った・名前が変わったときに変わる。置き場と年のフォルダーの更新時刻が前と同じなら、
// 中を読み直さない（開くたび・カレンダーを描くたびに、数千件の置き場を読み直さないため）。
// 覚えてから LAYOUT_RECHECK_MS たったら、更新時刻が同じでも読み直す（秒や2秒の単位でしか時刻を記録しないファイルシステムで、
// 同じ秒のうちに中が変わったとき、古い答えを返し続けないため）。
export const LAYOUT_RECHECK_MS = 60_000
const layoutMemo = new Map()
const DATED_NOTE = /^(\d{4}-\d{2}-\d{2})\.md$/
const YEAR_DIR = /^\d{4}$/

function mtimeOf(full) {
  try {
    return fs.statSync(full).mtimeMs
  } catch {
    return null
  }
}

// 実際に使うデイリーノートの置き方（0.1.14、A-004 log-048 の6回目）。settings は readVaultSettings の periodic。
// settings.json の dailyLayout が nested か flat ならその値。値がないときは置き場の中を見て決める：すぐ中に日付の名前のノート
// （YYYY-MM-DD.md）が1つ以上あり、どの年の <年>/Daily のフォルダーもなければ flat（Obsidian で1つのフォルダーに並べてきた人）。
// それ以外（置き場がまだない、日付のノートがない、<年>/Daily がある）は nested。決めた結果は保存しない。
// now は試験で時刻を差し替えるため。
export function dailyLayoutOf(vaultRoot, settings, now = Date.now()) {
  if (settings.dailyLayout === 'nested' || settings.dailyLayout === 'flat') return settings.dailyLayout
  let dir
  try {
    dir = resolveFolderPath(vaultRoot, settings.root)
  } catch {
    return 'nested'
  }
  const top = mtimeOf(dir)
  if (top === null) return 'nested'
  const memo = layoutMemo.get(dir)
  // 時計が過去へ戻ったとき（覚えた時刻より前）も読み直す（そのままだと、時計が追いつくまで期限が来ないため）。
  const age = memo ? now - memo.at : -1
  if (memo && age >= 0 && age < LAYOUT_RECHECK_MS && memo.mtime === top && memo.years.every(([full, mtime]) => mtimeOf(full) === mtime)) return memo.layout
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return 'nested'
  }
  let dated = false
  let daily = false
  const years = []
  for (const entry of entries) {
    if (entry.isFile()) {
      const match = DATED_NOTE.exec(entry.name)
      if (match && isValidDate(match[1])) dated = true
    } else if (entry.isDirectory() && YEAR_DIR.test(entry.name)) {
      const full = path.join(dir, entry.name)
      years.push([full, mtimeOf(full)])
      try {
        if (fs.lstatSync(path.join(full, 'Daily')).isDirectory()) daily = true
      } catch {
        // <年>/Daily がない
      }
    }
  }
  const layout = dated && !daily ? 'flat' : 'nested'
  layoutMemo.set(dir, { mtime: top, years, layout, at: now })
  return layout
}

// その期間のノートが、決まった場所のどこかにあれば、その場所。なければ null。
// デイリーノートは3つの場所（dailyNotePaths）を、使う置き方の場所から順に見る。ほかの期間は1つの場所だけ。
function foundNote(vaultRoot, root, layout, period, date) {
  const places = period === 'daily' ? dailyNotePaths(root, date, layout) : [notePath(root, period, date)]
  return places.find((rel) => exists(vaultRoot, rel)) ?? null
}

// settings は readVaultSettings の periodic（{ root, templates, dailyLayout }）。null のときは呼ぶ側で止める。
// linked は、Polaris Planner と連動しているときの場所と作り方（polaris.mjs の linked）。渡せば settings は使わない。
export function openPeriodic(vaultRoot, request, settings, linked = null) {
  const body = request && typeof request === 'object' ? request : {}
  checkRequestShape(body)
  if (linked) return linked.open(body)
  const { period, date, now } = body
  const { root: periodicRoot, templates } = settings
  const dailyLayout = dailyLayoutOf(vaultRoot, settings)
  // あるかどうかは、決まった場所（例：90_Periodic/2026/Daily/12/2026-12-10.md）だけで見る。Vault 全体から同じ名前を探さない。
  // なければ、選んでいる置き方の場所に、足りないフォルダーごと作る（createNote）。
  const found = foundNote(vaultRoot, periodicRoot, dailyLayout, period, date)
  if (body.dryRun === true) return found ? { path: found, exists: true } : { path: null, exists: false }
  // 年と月のフォルダーに分ける形（既定）では、まず、その年のフォルダー（Quarterly・Monthly・Weekly・Daily）があるかを確かめ、
  // なければまとめて作る（2026-11-08、本人の指定）。週はISOの年に入る。
  // 直下に並べる形では作らない（A-004 log-048）。週や月のノートを作るときに、そのノートのフォルダーだけを createNote が作る。
  if (dailyLayout !== 'flat') {
    const yearDir = `${periodicRoot}/${periodInfo(period, date).folder.split('/')[0]}`
    for (const sub of YEAR_FOLDERS) fs.mkdirSync(resolveFolderPath(vaultRoot, `${yearDir}/${sub}`), { recursive: true })
  }
  // 次に、決まった場所にノートがあるかを確かめる。あれば開くだけ。
  if (found) return { path: found, created: false }
  const expected = notePath(periodicRoot, period, date, dailyLayout)
  let template = ''
  if (templates[period]) {
    try {
      template = fs.readFileSync(resolveNotePath(vaultRoot, templates[period]), 'utf8')
    } catch {
      const body = bad(t('server.periodic.templateUnreadable', { path: templates[period] }))
      throw Object.assign(new Error(body.message), { status: 409, body })
    }
  }
  const text = buildNote({ period, date, now, template })
  try {
    createNote(vaultRoot, expected, text)
  } catch (error) {
    if (error.code === 'EEXIST') return { path: expected, created: false }
    throw error
  }
  return { path: expected, created: true }
}

// linked は openPeriodic と同じ。
export function periodicMonth(vaultRoot, month, settings, linked = null) {
  let grid
  try {
    grid = monthGrid(month)
  } catch {
    throw new BadRequest(t('server.periodic.badMonth'))
  }
  const periodicRoot = settings?.root
  const dailyLayout = linked ? null : dailyLayoutOf(vaultRoot, settings)
  const has = (period, date) => (linked ? linked.find(period, date) : foundNote(vaultRoot, periodicRoot, dailyLayout, period, date)) !== null
  const first = `${month}-01`
  return {
    // dailyLayout は、設定画面の置き場の説明を、実際に使う置き方に合わせて出すため（0.1.14）。
    ...(linked ? linked.answer : { periodicRoot, dailyLayout }),
    days: grid.days.filter((day) => has('daily', day)),
    weeks: grid.weeks.filter((week) => has('weekly', week.start)).map((week) => week.name),
    month: has('monthly', first),
    quarter: has('quarterly', first),
    year: has('yearly', first),
  }
}
