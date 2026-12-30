// 日のノートと期間のノートの場所。Polaris Planner の place、dailyOwner、dailyTemplate、sameDaily と同じ決まり
// （同じかどうかは test/polaris-server.test.mjs が本物と比べる）。ファイルには触らない。
// config：{ settings, periodicNotes, dailyNotes }。periodicNotes と dailyNotes は、そのプラグインが有効なときの設定。有効でなければ null。
import { formatDate } from '../periodic.mjs'
import { core } from './core.generated.mjs'
import { dailyFormatOf, dailyPathOf, folderOf, isPlainFormat, normalPath } from './read.mjs'

const PERIODS = {
  yearly: ['YYYY/YYYY', '年間'],
  quarterly: ['YYYY/[01_四半期]/YYYY-[Q]Q', '四半期'],
  monthly: ['YYYY/[02_月]/YYYY-MM', '月間'],
  weekly: ['GGGG/[03_週]/GGGG-[W]WW', '週間'],
}

// 日のノートを作る、もう1つの設定。Periodic Notes の日が有効ならそれ、なければ標準のデイリーノート。どちらもなければ null。
export function dailyOwnerOf({ periodicNotes, dailyNotes }) {
  if (periodicNotes?.daily?.enabled) return { who: 'periodic', own: periodicNotes.daily }
  return dailyNotes ? { who: 'standard', own: dailyNotes } : null
}

const unknownFormat = (format) => ({ problem: { key: 'polaris.place.format', params: { format } } })

// 期間の名前（2027、2027-Q1、2027-01、2027-W02、2027-01-15）から、{ path, template, date }。作ってはいけないときは { problem: { key, params } }。
export function placeOf(config, name) {
  const { settings } = config
  if (core.realDate(name)) {
    const path = dailyPathOf(settings, name)
    if (!path) return unknownFormat(dailyFormatOf(settings))
    const owner = dailyOwnerOf(config)
    if (owner) {
      const format = owner.own.format || 'YYYY-MM-DD'
      if (!isPlainFormat(format)) return unknownFormat(format)
      const theirs = normalPath(`${owner.own.folder || ''}/${formatDate(name, '00:00', format)}.md`)
      if (theirs !== path) return { problem: { key: `polaris.place.${owner.who}`, params: { theirs, ours: path } } }
    }
    return { path, template: owner?.own.template || settings.dailyTemplate, date: name }
  }
  const part = name.split('-')[1] ?? ''
  const [key, date] = !part ? ['yearly', `${name}-01-01`]
    : part[0] === 'Q' ? ['quarterly', `${core.around(name).down[0]}-01`]
      : part[0] === 'W' ? ['weekly', core.monday(name)] : ['monthly', `${name}-01`]
  const own = config.periodicNotes?.[key]
  const format = own?.format || PERIODS[key][0]
  if (!isPlainFormat(format)) return unknownFormat(format)
  const path = normalPath(`${own?.folder || settings.sheetFolder}/${formatDate(date, '00:00', format)}.md`)
  if (path.split('/').pop() !== `${name}.md` || !path.startsWith(folderOf(settings, 'sheetFolder'))) return { problem: { key: 'polaris.place.period', params: { name, path } } }
  return { path, template: own?.template || `08_テンプレート/${PERIODS[key][1]}`, date }
}
