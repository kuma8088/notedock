import fs from 'node:fs'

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

// その期間のノートが、決まった場所のどこかにあれば、その場所。なければ null。
// デイリーノートは3つの場所（dailyNotePaths）を、選んでいる置き方の場所から順に見る。ほかの期間は1つの場所だけ。
function foundNote(vaultRoot, settings, period, date) {
  const places = period === 'daily' ? dailyNotePaths(settings.root, date, settings.dailyLayout) : [notePath(settings.root, period, date)]
  return places.find((rel) => exists(vaultRoot, rel)) ?? null
}

// settings は readVaultSettings の periodic（{ root, templates, dailyLayout }）。null のときは呼ぶ側で止める。
export function openPeriodic(vaultRoot, request, settings) {
  const body = request && typeof request === 'object' ? request : {}
  checkRequestShape(body)
  const { period, date, now } = body
  const { root: periodicRoot, templates, dailyLayout } = settings
  // あるかどうかは、決まった場所（例：90_Periodic/2026/Daily/12/2026-12-10.md）だけで見る。Vault 全体から同じ名前を探さない。
  // なければ、選んでいる置き方の場所に、足りないフォルダーごと作る（createNote）。
  const found = foundNote(vaultRoot, settings, period, date)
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

export function periodicMonth(vaultRoot, month, settings) {
  let grid
  try {
    grid = monthGrid(month)
  } catch {
    throw new BadRequest(t('server.periodic.badMonth'))
  }
  const periodicRoot = settings.root
  const has = (period, date) => foundNote(vaultRoot, settings, period, date) !== null
  const first = `${month}-01`
  return {
    periodicRoot,
    // 設定画面の置き場の説明を、置き方に合わせて出すため（0.1.14）。
    dailyLayout: settings.dailyLayout,
    days: grid.days.filter((day) => has('daily', day)),
    weeks: grid.weeks.filter((week) => has('weekly', week.start)).map((week) => week.name),
    month: has('monthly', first),
    quarter: has('quarterly', first),
    year: has('yearly', first),
  }
}
