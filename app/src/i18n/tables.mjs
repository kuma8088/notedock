// ファイルごとの表（i18n/<ファイル名>.mjs）を1つにまとめる。新しい表を足したら、ここに1行と TABLE_FILES に1つ足す。
import access from './access.mjs'
import calendar from './calendar.mjs'
import chatChips from './chat-chips.mjs'
import complete from './complete.mjs'
import dialogs from './dialogs.mjs'
import files from './files.mjs'
import hotkeySettings from './hotkey-settings.mjs'
import hotkeys from './hotkeys.mjs'
import icons from './icons.mjs'
import main from './main.mjs'
import mention from './mention.mjs'
import periodic from './periodic.mjs'
import polaris from './polaris.mjs'
import relink from './relink.mjs'
import split from './split.mjs'
import tagColors from './tag-colors.mjs'
import tagSide from './tag-side.mjs'
import taskBuckets from './task-buckets.mjs'
import taskConvert from './task-convert.mjs'
import taskDelete from './task-delete.mjs'
import taskLine from './task-line.mjs'
import taskSide from './task-side.mjs'
import taskWrite from './task-write.mjs'
import tasks from './tasks.mjs'
import timelineSide from './timeline-side.mjs'
import timeline from './timeline.mjs'
import widgets from './widgets.mjs'
import html from './html.mjs'
import server from './server.mjs'

// 表の名前（キーの頭）→ 表。test/i18n.test.mjs が、キーの頭と表の名前が同じか、en と ja のキーがそろっているかを確かめる。
export const TABLE_FILES = Object.freeze({
  'access': access,
  'calendar': calendar,
  'chat-chips': chatChips,
  'complete': complete,
  'dialogs': dialogs,
  'files': files,
  'hotkey-settings': hotkeySettings,
  'hotkeys': hotkeys,
  'icons': icons,
  'main': main,
  'mention': mention,
  'periodic': periodic,
  'polaris': polaris,
  'relink': relink,
  'split': split,
  'tag-colors': tagColors,
  'tag-side': tagSide,
  'task-buckets': taskBuckets,
  'task-convert': taskConvert,
  'task-delete': taskDelete,
  'task-line': taskLine,
  'task-side': taskSide,
  'task-write': taskWrite,
  'tasks': tasks,
  'timeline-side': timelineSide,
  'timeline': timeline,
  'widgets': widgets,
  'html': html,
  'server': server,
})

function merge(lang) {
  const out = {}
  for (const table of Object.values(TABLE_FILES)) Object.assign(out, table[lang])
  return Object.freeze(out)
}

export const TABLES = Object.freeze({ en: merge('en'), ja: merge('ja') })
