// 期間（年、四半期、月、週、日）ごとの、ノートの形、場所、読む範囲、リンクに書く名前。Polaris Planner 0.2.0 の同じ名前の関数と同じ決まり
// （同じかどうかは test/polaris-server.test.mjs と polaris-forms.test.mjs が本物と比べる）。ファイルには触らない。
// 形（forms の値）：own は使う人の形（Obsidian の設定の場所と型。型がなければ白紙）、planner は Polaris Planner の形、off は使わない。
import { formatDate } from '../periodic.mjs'
import { core } from './core.generated.mjs'
import { baseOf, dailyFormatOf, dailyPathOf, folderOf, isPlainFormat, normalPath, otherDailyOf } from './read.mjs'

const NONE = Object.freeze({ paths: new Map(), bases: new Map() })
const trimmed = (value) => String(value || '').trim()
const lastOf = (format, date) => formatDate(date, '00:00', format).split('/').pop()
export const pathAt = (folder, format, date) => normalPath(`${folder}/${formatDate(date, '00:00', format)}.md`)

// 名前を作るときの日。週は月曜。月曜から日曜までで名前が変わる書式は、その人の週の始まりの日で決まり、NoteDock からは分からないので null。
function startOf(name, format) {
  const first = core.firstDay(name)
  return core.kindOf(name) !== '週' || lastOf(format, first) === lastOf(format, core.plus(first, 6)) ? first : null
}

// year と前後1年の、ノートの場所から期間の名前を引く表（paths）と、フォルダーを外した名前から引く表（bases。同じ名前が2つあれば空の文字）。
// 違う期間が同じ場所になる書式と、NoteDock で計算できない書式は、期間が読めないので空。
const kept = new Map()
function pathsOf(kind, { folder, format }, year) {
  const key = [kind, folder, format, year].join('\n')
  if (!kept.has(key)) {
    if (kept.size > 20) kept.clear()
    kept.set(key, isPlainFormat(format) ? tableOf(kind, folder, format, year) : NONE)
  }
  return kept.get(key)
}
function tableOf(kind, folder, format, year) {
  const paths = new Map()
  const bases = new Map()
  for (const name of core.namesAround(kind, Number(year))) {
    const date = startOf(name, format)
    const path = date && pathAt(folder, format, date)
    if (!path || paths.has(path)) return NONE
    paths.set(path, name)
    bases.set(baseOf(path), bases.has(baseOf(path)) ? '' : name)
  }
  return { paths, bases }
}

// year と前後1年の、ノートの名前と、書式で作った場所の一覧。形を決め直すたびに、何千回も書式を計算しないように覚える。
const listed = new Map()
function namesAt(kind, { folder, format }, year) {
  const key = [kind, folder, format, year].join('\n')
  if (!listed.has(key)) {
    if (listed.size > 60) listed.clear()
    listed.set(key, core.namesAround(kind, year).map((name) => [name, pathAt(folder, format, startOf(name, format) ?? core.firstDay(name))]))
  }
  return listed.get(key)
}

const unknownFormat = (format) => ({ problem: { key: 'polaris.place.format', params: { format } } })

// config：{ settings, periodicNotes, dailyNotes, forms, newer }。periodicNotes と dailyNotes は、そのプラグインが有効なときの設定。有効でなければ null。
// forms は期間ごとの形。まだ決めていなければ planner として扱う。newer は 0.1.2 からの版か。source は版（polaris-source.mjs の knownAs）。
// known は Vault の全部のノートのパス（NFC）の Set、today は今日。
export function placesOf(config, known, today) {
  const { settings, periodicNotes, dailyNotes, newer, source } = config
  const year = today.slice(0, 4)
  const sheetFolder = folderOf(settings, 'sheetFolder')
  const formOf = (kind) => config.forms?.[kind] || 'planner'
  // その期間を、0.1.2 までと同じに作り、読むか。0.1.2 までの版の人と、上げたあと、その期間の形を選び直していない人。
  const oldWay = (kind) => source !== 'now' || core.oldWay(settings, kind)
  // 日のノートを作る、もう1つの設定。Periodic Notes の日が有効ならそれ、なければ標準のデイリーノート。
  const dailyOwner = periodicNotes?.daily?.enabled ? { who: 'periodic', own: periodicNotes.daily } : dailyNotes && { who: 'standard', own: dailyNotes }
  // 日のノートの場所を、Polaris Planner の設定で自分で決めた人か。
  const daySet = ['dailyFolder', 'dailyFormat'].some((key) => settings[key] !== core.DEFAULTS[key])

  // Obsidian の設定で決めてある場所と型。日の型が空なら、標準のデイリーノートの型（日を前の版のまま作る人では、有効なほうの型だけ）。なければ null。
  function ownPlace(kind) {
    const [key, , , usual] = core.PLACES[kind]
    const set = periodicNotes?.[key]
    const standard = kind === '日' ? dailyNotes : null
    const on = set?.enabled ? set : standard
    return on ? { folder: trimmed(on.folder), format: trimmed(on.format) || usual, template: trimmed(on.template) || (settings.setup && core.oldWay(settings, '日') ? '' : trimmed(standard?.template)) } : null
  }
  // 自分で決めてある日の型。なければ空。
  const ownTemplate = () => ownPlace('日')?.template || (settings.dailyTemplate !== core.DEFAULTS.dailyTemplate ? settings.dailyTemplate : '')
  // 0.1.1 までは、日のノートを Obsidian の設定の場所から読まない。
  function spot(kind) {
    const isDay = kind === '日'
    if (!(isDay && (daySet || !newer))) {
      const own = ownPlace(kind)
      if (own) return own
    }
    return isDay ? { folder: settings.dailyFolder, format: dailyFormatOf(settings), template: ownTemplate() } : { folder: settings.sheetFolder, format: core.PLACES[kind][1], template: '' }
  }
  const tableAt = (kind, place = spot(kind)) => pathsOf(kind, place, year)
  // 自分の形の期間のノートの場所。期間が読めない書式なら null。
  const ownPath = (kind, name) => {
    const { folder, format } = spot(kind)
    const date = tableAt(kind).paths.size ? startOf(name, format) : null
    return date && pathAt(folder, format, date)
  }
  // 自分の形で、場所が Obsidian の設定で決まっている期間（日を除く）。
  const owns = core.KINDS.slice(0, 4).filter((kind) => formOf(kind) === 'own' && ownPlace(kind)).map((kind) => ({ kind, paths: tableAt(kind).paths }))
  // Polaris Planner の形で、場所が Periodic Notes の設定で決まっている期間（日を除く）。0.1.2 までは、計画のフォルダーの外を読まない。
  const theirs = source === 'now' ? core.KINDS.slice(0, 4).filter((kind) => formOf(kind) === 'planner' && ownPlace(kind)).map((kind) => ({ kind, paths: tableAt(kind).paths })) : []
  // その場所のノートの名前が、ほかの期間の名前に見えるか。
  const misread = (path, name) => Boolean(core.kindOf(baseOf(path))) && baseOf(path) !== name
  // Periodic Notes の場所のノートとして読むなら、その期間の名前。なければ空。前の版のまま作る期間では、計画のフォルダーの中のノートは、名前のとおりに読む。
  function theirName(path) {
    const hit = theirs.find(({ paths }) => paths.has(path))
    if (!hit) return ''
    const name = hit.paths.get(path)
    return path.startsWith(sheetFolder) && core.kindOf(baseOf(path)) && (oldWay(hit.kind) || !misread(path, name)) ? '' : name
  }
  // 計画のフォルダーの中にある、その期間の名前のノート。なければ undefined。
  let folderNotes = null
  function inFolder(name) {
    folderNotes ??= new Map([...known].filter((path) => path.startsWith(sheetFolder) && core.kindOf(baseOf(path)) && !theirName(path)).sort((a, b) => b.localeCompare(a, 'ja')).map((path) => [baseOf(path), path]))
    return folderNotes.get(name)
  }

  // 自分の形の期間のノートで、計画のフォルダーの中にあるもの（前の版が読んでいた場所）。なければ undefined。
  let oldNotes = null
  function oldNote(name) {
    oldNotes ??= new Map([...known].filter((path) => path.startsWith(sheetFolder) && core.kindOf(baseOf(path)) && !owns.some(({ paths }) => paths.has(path))).sort((a, b) => b.localeCompare(a, 'ja')).map((path) => [baseOf(path), path]))
    return oldNotes.get(name)
  }
  // 自分の形の期間 name の、もうあるノート。なければ undefined。作る側（server/polaris.mjs の sheetNote）と、読む側（sheetAs）と、いつも同じノートを指す。
  // 決まった場所が先。0.1.2 までの版の人では、その版が読む、計画のフォルダーのほうが先。
  function ownNote(name) {
    const at = ownPath(core.kindOf(name), name)
    const mine = at && known.has(at) ? at : undefined
    return source === 'now' ? mine ?? oldNote(name) : oldNote(name) ?? mine
  }

  // 年から週までのノートとして読むか。{ kind, 期間, own, placed, old, their } か null。placed は、場所と名前だけで期間のノートだと言えるもの。
  // old は、前の版がこのフォルダーから読んでいたノート。自分の場所に同じ期間のノートがあれば読まない。目標の見出しがあるものだけを使う（counts）。
  // their は、Polaris Planner の形の期間で、Periodic Notes の場所にあるノート。計画のフォルダーに同じ期間のノートがあれば、そちらを読む。
  function sheetAs(path) {
    for (const { kind, paths } of owns) if (paths.has(path)) return source !== 'now' && oldNote(paths.get(path)) ? null : { kind, 期間: paths.get(path), own: true, placed: true }
    const their = theirName(path)
    if (their) return inFolder(their) ? null : { kind: core.kindOf(their), 期間: their, own: false, placed: true, their: true }
    if (!path.startsWith(sheetFolder)) return null
    const name = baseOf(path)
    const kind = core.kindOf(name)
    if (kind === '日' || (kind && formOf(kind) === 'off')) return null
    const mine = owns.find((item) => item.kind === kind)
    if (mine) {
      return source === 'now' && known.has(ownPath(kind, name)) ? null : { kind, 期間: name, own: true, placed: false, old: true }
    }
    const own = Boolean(kind) && formOf(kind) === 'own'
    return { kind, 期間: name, own, placed: own && Boolean(settings.forms?.[kind]) }
  }

  const otherDaily = (date) => otherDailyOf(settings, date)
  const dailyPath = (date) => {
    const own = dailyPathOf(settings, date)
    const theirs = known.has(own) ? null : otherDaily(date)
    return theirs && (formOf('日') === 'own' || known.has(theirs)) ? theirs : own
  }
  const dailyTemplate = () => ownTemplate() || (formOf('日') === 'own' ? '' : settings.dailyTemplate)

  // 期間のノートへのリンクに書く名前。自分の形の期間は、その人の書式の名前。それだけで1つに決まらなければ、場所から書く。
  function linkName(name) {
    const kind = core.kindOf(name)
    if (theirs.some((item) => item.kind === kind) && !inFolder(name)) {
      const at = sheetPlace(name)
      if (!at.theirs || baseOf(at.path) === name) return name
      // 前の版が書いたリンクは、名前のとおりに読む。ほかの期間の名前に見えるときは、場所から書く。
      const unclear = (oldWay(kind) && core.kindOf(baseOf(at.path))) || tableAt(kind).bases.get(baseOf(at.path)) === ''
      return unclear ? at.path.replace(/\.md$/, '') : baseOf(at.path)
    }
    if (formOf(kind) !== 'own' || (source !== 'now' && kind !== '日' && oldNote(name))) return name
    const { paths, bases } = tableAt(kind)
    const path = paths.size && (kind === '日' ? dailyPath(name) : ownPath(kind, name))
    if (!path) return name
    return bases.get(baseOf(path)) === '' ? path.replace(/\.md$/, '') : baseOf(path)
  }

  // リンクに書いた名前（2027-W05、2027年3月、月記/2027年3月）が指す期間。期間でなければ空。Polaris Planner の periodOf と同じ。
  function periodOf(link) {
    const name = link.normalize('NFC').replace(/\.md$/, '')
    if (!name) return ''
    for (const { kind, paths } of theirs) {
      const hit = paths.get(`${name}.md`) || (!(oldWay(kind) && core.kindOf(name)) && tableAt(kind).bases.get(name))
      if (hit) return hit
    }
    for (const kind of core.KINDS.filter((item) => formOf(item) === 'own')) {
      const { paths, bases } = tableAt(kind)
      const hit = paths.get(`${name}.md`) || bases.get(name)
      if (hit) return hit
    }
    return core.kindOf(name) ? name : ''
  }

  // 新しく作る場所と型。期間の名前（2027、2027-Q1、2027-01、2027-W02、2027-01-15）から、{ path, template, date }。template が空なら白紙。
  // 作ってはいけないときは { problem: { key, params } }。日のノートは、Polaris Planner の設定が初めの値のままなら、Obsidian の設定の場所（openDaily と同じ）。
  function place(name) {
    const kind = core.kindOf(name)
    const own = formOf(kind) === 'own'
    if (formOf(kind) === 'off') return { problem: { key: 'polaris.place.off', params: { name } } }
    // 初めて入れて、まだ形を選んでいない人には、Polaris Planner の形のノートを作らない（本体も、先に案内を出す）。
    if (!own && source === 'now' && settings.setup === 'new') return { problem: { key: 'polaris.place.undecided', params: { name } } }
    if (own && !ownPath(kind, name)) return unknownFormat(spot(kind).format)
    if (kind === '日') {
      if (settings.otherDaily && !isPlainFormat(settings.otherDaily.format)) return unknownFormat(settings.otherDaily.format)
      const path = otherDaily(name) ?? dailyPathOf(settings, name)
      if (!path) return unknownFormat(dailyFormatOf(settings))
      if (settings.otherDaily && !tableAt('日').paths.size) return unknownFormat(settings.otherDaily.format)
      if (dailyOwner) {
        const format = dailyOwner.own.format || 'YYYY-MM-DD'
        if (!isPlainFormat(format)) return unknownFormat(format)
        const theirs = pathAt(dailyOwner.own.folder || '', format, name)
        if (theirs !== path) return { problem: { key: `polaris.place.${dailyOwner.who}`, params: { theirs, ours: path } } }
      }
      return { path, template: dailyTemplate(), date: name }
    }
    if (own) {
      const { format, template } = spot(kind)
      return { path: ownPath(kind, name), template, date: startOf(name, format) }
    }
    return sheetPlace(name)
  }
  // Polaris Planner の形で作る、年から週までのノートの場所と型。Periodic Notes のその期間が有効なら、その場所と名前（theirs が true）。
  // 前の版のまま作る期間は、前の版で作れていた場所（計画のフォルダーの中で、名前が 2027-W02 の形）を先に使う。0.1.2 までの版では、ほかには作らない。
  function sheetPlace(name) {
    const kind = core.kindOf(name)
    const [key, usual, file] = core.PLACES[kind]
    const date = core.firstDay(name)
    const own = ownPlace(kind)
    const old = oldWay(kind)
    // 無効にした期間の設定は、前の版のまま作る期間でだけ読む。
    const set = old || own ? periodicNotes?.[key] : null
    const template = (old ? set?.template : own?.template) || `08_テンプレート/${file}`
    const wrong = (path) => ({ problem: { key: 'polaris.place.period', params: { name, path } } })
    if (old || !own) {
      const folder = set?.folder || settings.sheetFolder
      const format = set?.format || usual
      // 計算できない書式でも、計画のフォルダーの外なら、ここには作らないと分かる。
      if (!isPlainFormat(format) && (source !== 'now' || `${normalPath(folder)}/`.startsWith(sheetFolder))) return unknownFormat(format)
      const path = isPlainFormat(format) ? pathAt(folder, format, date) : ''
      if (path && baseOf(path) === name && path.startsWith(sheetFolder)) return { path, template, date }
      if (source !== 'now') return wrong(path)
    }
    if (!own) return { path: pathAt(settings.sheetFolder, usual, date), template: `08_テンプレート/${file}`, date }
    const from = tableAt(kind, own).paths.size ? startOf(name, own.format) : null
    if (!from) return unknownFormat(own.format)
    const path = pathAt(own.folder, own.format, from)
    return old && path.startsWith(sheetFolder) && misread(path, name) ? wrong(path) : { path, template, date, theirs: true }
  }

  // 初めの形を決める材料の場所。template は型の場所（なければ空）、latest はいちばん新しいノート（なければ null）、count は枚数。
  function material(kind) {
    const own = ownPlace(kind)
    const files = new Map()
    const found = new Set()
    const put = (name, path) => {
      if (!known.has(path) || found.has(path)) return
      found.add(path)
      if (!files.has(name)) files.set(name, path)
    }
    // 今年と前後1年から、3年ずつさかのぼり、12年続けて新しく見つからなければやめる。期間が読めない書式でも、計算できれば、ノートがあることは見る。
    const places = kind === '日' ? [spot(kind), { folder: settings.dailyFolder, format: dailyFormatOf(settings) }] : own ? [own] : []
    for (const place of places.filter((at) => isPlainFormat(at.format))) {
      for (let from = Number(year), none = 0; none < 4; from -= 3) {
        const was = found.size
        for (const [name, path] of namesAt(kind, place, from)) put(name, path)
        none = found.size > was ? 0 : none + 1
      }
    }
    if (kind !== '日') for (const path of known) if (path.startsWith(sheetFolder) && core.kindOf(baseOf(path)) === kind) put(baseOf(path), path)
    const last = [...files.keys()].sort((a, b) => core.firstDay(a).localeCompare(core.firstDay(b))).at(-1)
    // 計算できない書式（gggg-[W]ww など）では、その期間のノートを見分けられない。自分のフォルダーにノートがあれば、自分の形で書いている人とみなす。
    const unread = found.size === 0 && own?.folder && !isPlainFormat(own.format) && [...known].some((path) => path.startsWith(`${normalPath(own.folder)}/`))
    return { template: kind === '日' ? ownTemplate() : own?.template ?? '', latest: files.get(last) ?? null, count: found.size || Number(Boolean(unread)) }
  }

  return {
    formOf, oldWay, ownPlace, spot, sheetAs, inFolder, ownNote, dailyPath, dailyTemplate, linkName, periodOf, place, material,
    // 年から週までのうち、Obsidian の設定の場所のノートを読む期間。byName なら、計画のフォルダーの中では、名前のとおりに読むほうが先。
    owns: [...owns.map(({ kind }) => ({ kind, ...ownPlace(kind) })), ...theirs.map(({ kind }) => ({ kind, ...ownPlace(kind), byName: oldWay(kind) }))],
    // 日のノートの場所から、その日付。
    dateAt: (path) => tableAt('日').paths.get(path) ?? null,
    // 書式の上で、ほかの年や月にも同じ名前になるノートか（2027/W02 など）。
    vague: ({ kind, placed }, path) => Boolean(placed && kind) && tableAt(kind).bases.get(baseOf(path)) === '',
    readable: (kind) => tableAt(kind).paths.size > 0,
    // 型から入った期間へのリンクを、自分の形の期間では、その人の書式の名前にする。
    renamed: (text) => text.replace(/\[\[([^\]|#]+)(?=[\]|#])/g, (all, link) => (core.kindOf(link) ? `[[${linkName(link)}` : all)),
  }
}

const UNITS = { y: 'y', Y: 'y', Q: 'Q', M: 'M', w: 'w', W: 'w', d: 'd', h: 'h', H: 'h', m: 'm', s: 's', S: 'S' }
const SECONDS = { w: 604800, d: 86400, h: 3600, m: 60, s: 1, S: 0.001 }
// 日付 date に n（unit）を足した日。moment の add と同じ（月と年は、その月の終わりを越えない。moment が知らない q と D では動かない）。
export function addTo(date, n, unit) {
  const known = UNITS[unit]
  if (!known) return date
  if (SECONDS[known]) return new Date(Date.parse(`${date}T00:00:00Z`) + n * SECONDS[known] * 1000).toISOString().slice(0, 10)
  const at = new Date(`${date.slice(0, 7)}-01T00:00:00Z`)
  at.setUTCMonth(at.getUTCMonth() + n * { y: 12, Q: 3, M: 1 }[known])
  const last = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0)).getUTCDate()
  at.setUTCDate(Math.min(Number(date.slice(8)), last))
  return at.toISOString().slice(0, 10)
}

// 自分の型を、Periodic Notes と同じように埋める（Polaris Planner の filledOwn）。name は期間の名前、place は placesOf の place の答え、format はその期間の書式。
// { text } か、NoteDock で計算できない書き方があれば { odd: その書式 }。
export function filledOwn(text, name, { path, date }, format, time) {
  const isDay = core.kindOf(name) === '日'
  const title = baseOf(path)
  let odd = null
  const say = (day, wanted) => {
    if (!isPlainFormat(wanted)) odd ??= wanted
    return formatDate(day, '00:00', wanted)
  }
  const usual = format.split('/').pop()
  const near = isDay ? text.replace(/\{\{\s*(yesterday|tomorrow)\s*\}\}/gi, (_, word) => say(core.plus(date, /^y/i.test(word) ? -1 : 1), usual)) : text
  const moved = near.replace(/\{\{\s*date\s*([+-]\d+)([yqmwdhs])\s*(?::\s*(.+?)\s*)?\}\}/gi, (_, n, unit, wanted) => say(addTo(date, Number(n), unit), wanted || usual))
  const from = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7
  const filled = core.fill(moved, { date: isDay ? date : title, title, time }, (wanted, n) => say(n === undefined ? date : core.plus(date, (n - from + 7) % 7), wanted))
  return odd === null ? { text: filled } : { odd }
}
