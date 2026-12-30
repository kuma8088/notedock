import fs from 'node:fs'
import path from 'node:path'

import { checkHotkeys } from '../src/hotkeys.mjs'
import { t as say } from '../src/i18n/index.mjs'
import { DAILY_LAYOUTS, PERIODS } from '../src/periodic.mjs'
import { checkTagColors, tagColorTable } from '../src/tag-colors.mjs'
import { TASK_SOON_DAYS, TASK_SOON_DAYS_MAX, TASK_SOON_DAYS_MIN, isSoonDays } from '../src/task-buckets.mjs'
import { checkSegment, resolveFolderPath, resolveNotePath } from './paths.mjs'

// Vault別フォルダーの settings.json を読む。画面から問い合わせが来るたびに呼ぶ（書き換えがすぐ効くように）。
// ファイルがなければ、すべて既定（エラーなし）。JSONが壊れていれば既定でエラー1件。知らない項目は無視する。
export function readVaultSettings(vaultDir, root) {
  const result = { attachmentDir: null, periodic: null, unlisted: new Set(), taskSoonDays: TASK_SOON_DAYS, tagColors: new Map(), errors: [] }
  let text
  try {
    text = fs.readFileSync(path.join(vaultDir, 'settings.json'), 'utf8')
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') result.errors.push(say('server.settings.unreadable', { message: error.message }))
    return result
  }
  let json
  try {
    json = JSON.parse(text)
  } catch {
    result.errors.push(say('server.settings.brokenJson'))
    return result
  }
  return checkVaultSettings(json, root)
}

// 読み込んだ中身（JSON）だけを確かめる。ファイルは読まない。書く前の確認にも使う。
export function checkVaultSettings(json, root) {
  const result = { attachmentDir: null, periodic: null, unlisted: new Set(), taskSoonDays: TASK_SOON_DAYS, tagColors: new Map(), errors: [] }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    result.errors.push(say('server.settings.notObject'))
    return result
  }
  const templateOk = (value) => {
    try {
      resolveNotePath(root, value)
      return true
    } catch {
      return false
    }
  }
  const segmentOk = (name) => {
    if (typeof name !== 'string' || name.includes('/')) return false
    try {
      checkSegment(name)
      return true
    } catch {
      return false
    }
  }
  const folder = (value) => {
    if (typeof value !== 'string') return null
    const rel = value.replace(/\/+$/, '')
    if (!rel) return null
    try {
      resolveFolderPath(root, rel)
    } catch {
      return null
    }
    return rel
  }
  if (json.attachmentDir !== undefined) {
    const rel = folder(json.attachmentDir)
    if (rel) result.attachmentDir = rel
    else result.errors.push(say('server.attachmentDir.unusable', { value: String(json.attachmentDir) }))
  }
  if (json.periodic !== undefined) {
    const p = json.periodic
    const rel = p && typeof p === 'object' && !Array.isArray(p) ? folder(p.root) : null
    if (!rel) {
      result.errors.push(say('server.periodic.rootUnusable'))
    } else {
      const templates = {}
      const t = p.templates
      if (t !== undefined) {
        if (!t || typeof t !== 'object' || Array.isArray(t)) {
          result.errors.push(say('server.periodic.templatesNotObject'))
        } else {
          for (const [key, value] of Object.entries(t)) {
            if (PERIODS.includes(key) && typeof value === 'string' && value) {
              // 使えない場所のひな形も残す。ノートを作るときに読めず、止める（ひな形なしでは作らない）。
              templates[key] = value
              if (!templateOk(value)) result.errors.push(say('server.periodic.templateUnusable', { period: key, value }))
            } else result.errors.push(say('server.periodic.templateInvalid', { period: key }))
          }
        }
      }
      // デイリーノートの置き方（0.1.14）。値がない・知らない値のときは null（置き場の中を見て決める。server/periodic.mjs の dailyLayoutOf）。
      // 知らない値は、エラーを1件出す（ひな形の使えない値と同じく、デイリーノートは止めない）。
      let dailyLayout = null
      if (p.dailyLayout !== undefined) {
        if (DAILY_LAYOUTS.includes(p.dailyLayout)) dailyLayout = p.dailyLayout
        else result.errors.push(say('server.periodic.dailyLayoutInvalid', { value: String(p.dailyLayout) }))
      }
      result.periodic = { root: rel, templates, dailyLayout }
    }
  }
  if (json.unlisted !== undefined) {
    if (!Array.isArray(json.unlisted)) {
      result.errors.push(say('server.unlisted.notArray'))
    } else {
      for (const name of json.unlisted) {
        if (segmentOk(name)) result.unlisted.add(name)
        else result.errors.push(say('server.unlisted.badName', { name: String(name) }))
      }
    }
  }
  // サイドバーのタスクの「直近」の日数（tasks.soonDays）。ない・使えないときは初期値の3のまま。
  if (json.tasks !== undefined) {
    const t = json.tasks
    if (!t || typeof t !== 'object' || Array.isArray(t)) {
      result.errors.push(say('server.tasks.notObject'))
    } else if (t.soonDays !== undefined) {
      if (isSoonDays(t.soonDays)) result.taskSoonDays = t.soonDays
      else result.errors.push(say('server.tasks.soonDaysRange', { min: TASK_SOON_DAYS_MIN, max: TASK_SOON_DAYS_MAX, value: String(t.soonDays) }))
    }
  }
  // タグの色（tags.colors。0.1.5 M4）。tagColors は tagKey → 色の名前 の Map（使えない項目は入れない）。
  if (json.tags !== undefined) {
    const t = json.tags
    if (!t || typeof t !== 'object' || Array.isArray(t)) {
      result.errors.push(say('server.tags.notObject'))
    } else {
      checkTagColors(t.colors, result.errors)
      result.tagColors = tagColorTable(t.colors)
    }
  }
  // Polaris Planner と連動するか（polaris.link）。true のときだけ、答えに polarisLink を足す（オフの人の答えの形を変えないため）。
  if (json.polaris !== undefined) {
    const p = json.polaris
    if (!p || typeof p !== 'object' || Array.isArray(p)) {
      result.errors.push(say('server.polaris.notObject'))
    } else if (p.link === true) {
      result.polarisLink = true
    } else if (p.link !== undefined && p.link !== false) {
      result.errors.push(say('server.polaris.linkInvalid', { value: String(p.link) }))
    }
  }
  // キーの割り当て（hotkeys。0.1.8 BL-044）。サーバーが見るのは形とコマンドの名前だけ。ぶつかりは OS で変わるので画面が見る（hotkeys.mjs の resolveHotkeys）。
  checkHotkeys(json.hotkeys, result.errors)
  return result
}
