// サイドバーの「タグ」（0.1.5 M3、設計21）。タグの名前と件数を並べ、押したタグの下に、そのタグを書いたノートを並べる。
// 開くタグは1つだけで、開いたタグは覚える（Vault ごと）。入れ子のタグ（#仕事/会議）は木にせず、そのままの名前で並べる。
// 絞り込みの欄は入れない。多いときはスクロールする。
// 作りは task-side.mjs の createTaskSide と同じで、中身が変わらなければ描き直さない。ただし、問い合わせと読み直しの決まりもここに持つ
// （初めは名前と件数だけを読み、ノートの一覧は開いたタグの分だけ読む。答えに loading が付いている間は retryMs ごとに読み直し、
// 読み込みの途中で問い合わせが失敗したら、読み終わった一覧が届くまで stalledRetryMs ごとに読み直す）。
// 問い合わせとタイマーは外から渡すので、DOM のまねで確かめられる。
import { t } from './i18n/index.mjs'
import { TAG_COLORS, sameTagColors, tagColorLabel, tagColorOf } from './tag-colors.mjs'
import { tagKey } from './tags.mjs'

const el = (tag, className, text) => {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const button = (className, text, title) => {
  const node = el('button', className, text)
  node.type = 'button'
  if (title) node.title = title
  return node
}

// サーバー（server/tags.mjs）と同じ比べ方（文字の順）。
const plain = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

export const TAG_RETRY_MS = 400
export const tagsTruncatedText = () => t('tag-side.truncated')
export const tagsLoadingText = () => t('tag-side.loading')
export const tagsStalledText = () => t('tag-side.stalled')
// 読み込みの途中で問い合わせが失敗したときに、次に読み直すまでの間（loading の間の retryMs より長くあける）。
export const TAG_STALLED_RETRY_MS = 3000

// 起動したときにタグの欄を出すか。覚えた値（tags-shown。出す・隠すのボタンで書く）がなければ、広い窓でも隠す
// （本人の決定、2026-11-30。ファイルの一覧やタスクの欄の場所を、使わない人の分まで取らないため）。
export function tagsShownAtStart(store) {
  return store.get('tags-shown', false) === true
}

// タグの並べ方：件数の多い順、同じなら名前の順。名前が文字でないもの・件数が数でないものは捨てる。
export function sortTags(list) {
  if (!Array.isArray(list)) return []
  return list
    .filter((tag) => tag && typeof tag.name === 'string' && tag.name !== '' && Number.isFinite(tag.count))
    .map((tag) => ({ name: tag.name, count: tag.count }))
    .sort((a, b) => b.count - a.count || plain(a.name, b.name))
}

const baseName = (path) => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

// ノートの一覧に出す名前（ファイルの名前から .md を外したもの）。同じ名前のノートが一覧の中に2つ以上あるときだけ、フォルダーを添える
// （Vault の一番上のノートは「一番上」）。比べるときは大文字と小文字を区別しない。並びはサーバーの順（パスの順）のまま。
export function tagNoteRows(paths) {
  const list = Array.isArray(paths) ? paths.filter((path) => typeof path === 'string' && path !== '') : []
  const seen = new Map()
  for (const path of list) {
    const key = baseName(path).toLowerCase()
    seen.set(key, (seen.get(key) ?? 0) + 1)
  }
  return list.map((path) => {
    const name = baseName(path)
    const twin = seen.get(name.toLowerCase()) > 1
    return { path, name, folder: twin ? folderOf(path) || t('tag-side.top') : '' }
  })
}

// box: 置き場の要素。store: { get(key, fallback), set(key, value) }。keyOf(name): 覚える名前（Vault ごと）。
// loadTags(): GET /api/tags の答え（{ tags, truncated, loading }）。読めなければ null。
// loadNotes(name): GET /api/tags?name=… の答え（{ name, notes, truncated, loading }）。読めなければ null。
// onOpen(path, event): ノートの名前を押したとき（Cmd キーを押しながらなら右の枠。タスクの欄と同じ）。
// retryMs: 答えに loading が付いている間に読み直すまでの間。stalledRetryMs: 読み込みの途中で問い合わせが失敗したときに読み直すまでの間。
// schedule(fn, ms)・cancel(id): その2つの読み直しのタイマー（試験で差し替える）。
// openMenu(point, items, { onClose }): タグを右クリックしたときの色のメニュー（main.mjs は widgets.mjs の showMenu を渡す。
// ここで import しないのは、DOM のまねの試験で CodeMirror を読まないため）。onColor(name, color): メニューで選んだとき
// （name はタグの名前、color は色の名前か null）。色の表は setColors で入れる（0.1.5 M4）。
export function createTagSide({ box, store, keyOf, loadTags, loadNotes, onOpen, openMenu = null, onColor = null, retryMs = TAG_RETRY_MS, stalledRetryMs = TAG_STALLED_RETRY_MS, schedule = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id) }) {
  let tags = null
  // タグの色の表（tag-colors.mjs の tagColorTable。tagKey → 色の名前）。読めていなければ null（色を付けない）。
  let colors = null
  let truncated = false
  let loading = false
  // 一覧を一度も読めていない（tags が null）ときだけ、読めなかったと出す。読めた一覧があれば、それを残す。
  let failed = false
  // 最後に読めた一覧が、まだ読み込みの途中のもの（loading: true）か。読み終わった一覧が届くまで true のまま。
  let incomplete = false
  // 読み込みの途中で問い合わせが失敗した（途中までの一覧を出している）。次に読めたら外す。
  let stalled = false
  // 開いたタグのノート。key は tagKey（大文字と小文字・濁点の持ち方を区別しない）。
  let notes = null
  // ノートの一覧を読めなかったタグ（tagKey）。開いたタグとそろっているときだけ「読めませんでした」と出す。
  let notesFailed = null
  let drawn = ''
  let reading = false
  let again = false
  let timer = null
  // settled() で待っている人。loading の付かない答えが届いたとき・読めなかったとき・隠したときに知らせる。
  let waiters = []
  const wake = () => {
    const list = waiters
    waiters = []
    for (const resolve of list) resolve()
  }

  // 開いたタグ（名前。なければ null）。Vault の名前が決まる前に作られるので、覚えた値はその都度読む。
  const openName = () => {
    const name = store.get(keyOf('tags-open'), null)
    return typeof name === 'string' && name !== '' ? name : null
  }
  const setOpen = (name) => store.set(keyOf('tags-open'), name)

  // 押している間（押してから離すまで）は描き直さない（task-side.mjs と同じ）。loading の間は数百ミリ秒ごとに件数が変わって
  // 描き直すので、押したボタンが入れ替わってクリックが消えないようにする。描き直しは離したあとにする。
  let pressing = false
  let pendingDraw = false
  // 色のメニューを開いている間は描き直さない（loading の間の0.4秒ごとの描き直しで、右クリックしたボタンが入れ替わらないように）。
  // 閉じたとき（どの道でも showMenu の onClose が呼ばれる）に、待っていた描き直しをする。
  let menuOpen = false
  // 今開いているメニューの印。メニューを開いたまま次のメニューを開くと、showMenu が前のメニューを閉じて前の onClose を呼ぶ。
  // そのときに menuOpen を外さないよう、onClose は自分の印が今の印と同じときだけ外す（キーで続けて開いたとき）。
  let menuToken = null
  box.addEventListener?.('pointerdown', (event) => {
    if (event?.button === 0) pressing = true
  })
  const released = () => {
    if (!pressing) return
    pressing = false
    setTimeout(flushDraw, 0)
  }
  document.addEventListener?.('pointerup', released, true)
  document.addEventListener?.('pointercancel', released, true)
  document.addEventListener?.('contextmenu', released, true)
  document.addEventListener?.('visibilitychange', released)
  globalThis.window?.addEventListener?.('blur', released)
  function flushDraw() {
    if (!pendingDraw || pressing || menuOpen) return
    draw({ force: true })
  }

  // 色の表を入れ替える（main.mjs が、色を読み直したとき・色を変えたときに呼ぶ）。中身が同じなら描き直さない。
  function setColors(next) {
    const table = next ?? null
    if (sameTagColors(colors, table)) return
    colors = table
    draw()
  }

  // タグを右クリックしたとき。メニューで選んだときの相手は、DOM のボタンではなく、開いたときのタグの名前で決める
  // （メニューを閉じたあとの描き直しでボタンが入れ替わっても、別のタグに色が付かないように）。
  function showColorMenu(event, name, head) {
    if (typeof openMenu !== 'function' || typeof onColor !== 'function') return
    event.preventDefault?.()
    // キーボード（メニューキー・Shift+F10）で開いたときは、位置が 0,0 になるので、ボタンの下に出す。
    let point = { clientX: event.clientX ?? 0, clientY: event.clientY ?? 0 }
    if (!point.clientX && !point.clientY && typeof head.getBoundingClientRect === 'function') {
      const rect = head.getBoundingClientRect()
      point = { clientX: rect.left, clientY: rect.bottom + 2 }
    }
    const current = tagColorOf(colors, name)
    const mark = (on, label) => (on ? '✓ ' : '　') + label
    const items = [
      ...TAG_COLORS.map((color) => ({ label: mark(current === color, tagColorLabel(color)), color, run: () => onColor(name, color) })),
      '-',
      { label: mark(current === null, t('tag-side.noColor')), color: null, run: () => onColor(name, null) },
    ]
    const token = {}
    menuToken = token
    menuOpen = true
    try {
      openMenu(point, items, {
        onClose: () => {
          if (menuToken !== token) return
          menuToken = null
          menuOpen = false
          setTimeout(flushDraw, 0)
        },
      })
    } catch (error) {
      // 開けなかったら印を外す（残すと、欄が二度と描き直されない）。
      if (menuToken === token) {
        menuToken = null
        menuOpen = false
        flushDraw()
      }
      throw error
    }
  }

  function stopTimer() {
    if (timer === null) return
    cancel(timer)
    timer = null
  }

  // 隠したとき（main.mjs が hidden の変化で呼ぶ）。読み直しの予約を消す。途中の問い合わせの答えは、隠れていれば使わない。
  function stop() {
    stopTimer()
    again = false
    wake()
  }

  // 読み込みが落ち着くまで待つ（起動したときと欄を出したときに、開いた行を見せ直すため。main.mjs）。
  // 落ち着くのは、loading の付かない答えを描いたとき、問い合わせが失敗したとき、欄を隠したとき。
  function settled() {
    if (!reading && timer === null) return Promise.resolve()
    return new Promise((resolve) => waiters.push(resolve))
  }

  function toggle(name) {
    const open = openName()
    const closing = open !== null && tagKey(open) === tagKey(name)
    setOpen(closing ? null : name)
    if (closing) {
      notes = null
      notesFailed = null
    }
    draw({ force: true, focus: 'tag:' + encodeURIComponent(tagKey(name)) })
    if (!closing) refresh()
  }

  function tagRow(tag, open) {
    const key = tagKey(tag.name)
    const li = el('li', 'tag-item')
    const head = button('task-section-head tag-head', undefined, '#' + tag.name)
    head.dataset.key = 'tag:' + encodeURIComponent(key)
    head.setAttribute('aria-expanded', String(open))
    const color = tagColorOf(colors, tag.name)
    const label = el('span', color ? `task-section-label tag-name tag-colored tag-color-${color}` : 'task-section-label tag-name', '#' + tag.name)
    head.append(el('span', 'task-caret', open ? '▾' : '▸'), label, el('span', 'task-count', String(tag.count)))
    head.addEventListener('click', () => toggle(tag.name))
    head.addEventListener('contextmenu', (event) => showColorMenu(event, tag.name, head))
    li.append(head)
    if (!open) return li
    if (notes && notes.key === key) {
      const rows = tagNoteRows(notes.paths)
      if (rows.length === 0) li.append(el('p', 'task-empty', t('tag-side.noNotes')))
      else {
        const ul = el('ul', 'task-list tag-notes')
        for (const row of rows) {
          const item = el('li', 'task-item tag-note')
          const open = button('task-open', row.name, row.path)
          open.dataset.key = 'note:' + encodeURIComponent(row.path)
          open.addEventListener('click', (event) => onOpen(row.path, event))
          item.append(open)
          if (row.folder) item.append(el('span', 'task-meta tag-folder', row.folder))
          ul.append(item)
        }
        li.append(ul)
      }
    } else li.append(el('p', 'task-empty', notesFailed === key ? t('tag-side.notesFailed') : t('tag-side.loadingShort')))
    return li
  }

  // force: 中身が同じでも描き直す。focus: 描き直したあとにフォーカスを置くボタン（data-key）。
  // focus がなくても、欄の中のボタンにフォーカスがあれば、描き直したあとに戻す。
  function draw({ force = false, focus = null } = {}) {
    if (box.hidden) return
    if (!force && (pressing || menuOpen)) {
      pendingDraw = true
      return
    }
    const open = openName()
    // 色の表も鍵に入れる（色を変えたら、件数などが同じでも描き直す。M4）。
    const colorKey = colors ? [...colors].sort((a, b) => plain(a[0], b[0])) : null
    const key = JSON.stringify([tags, truncated, loading, stalled, failed, open === null ? null : tagKey(open), notes, notesFailed, colorKey])
    if (!force && key === drawn) return
    drawn = key
    pendingDraw = false
    const active = typeof document !== 'undefined' ? document.activeElement : null
    const activeKey = active && active !== box && box.contains?.(active) ? (active.dataset?.key ?? null) : null
    const scroll = box.scrollTop
    const head = el('div', 'task-side-head')
    head.append(el('span', 'task-side-title', t('tag-side.title')))
    const parts = [head]
    if (!tags) parts.push(el('p', 'task-empty', failed ? t('tag-side.tagsFailed') : t('tag-side.loadingShort')))
    else {
      if (truncated) parts.push(el('p', 'task-panel-note', tagsTruncatedText()))
      // 読み込みの途中でも、読めた分の一覧は消さない（大きい Vault では、60秒ごとの読み直しでも loading が付くことがある）。
      if (loading) parts.push(el('p', 'task-empty tag-loading', tagsLoadingText()))
      // 途中までの一覧を、全部そろったように見せない（レビューの指摘D）。
      else if (stalled) parts.push(el('p', 'task-panel-note tag-stalled', tagsStalledText()))
      if (tags.length === 0) {
        // 読み込みの途中・途中で止まったときは、まだ読めていないだけのことがあるので「ありません」と言わない。
        if (!loading && !stalled) parts.push(el('p', 'task-empty', t('tag-side.noTags')))
      } else {
        const openKey = open === null ? null : tagKey(open)
        const ul = el('ul', 'task-list tag-list')
        for (const tag of tags) ul.append(tagRow(tag, tagKey(tag.name) === openKey))
        parts.push(ul)
      }
    }
    box.replaceChildren(...parts)
    box.scrollTop = scroll
    const target = focus ?? activeKey
    const node = target ? box.querySelector('[data-key="' + target + '"]') : null
    // 右の列ごとスクロールする窓で、フォーカスを戻すときに右の列が動かないようにする（レビューの指摘A）。
    if (node) node.focus({ preventScroll: true })
  }

  // 読み直す。隠しているときは読まない（予約も消す）。読んでいる途中に呼ばれたら、重ねて問い合わせずに印を付け、終わったあとにもう1回読む。
  // 予約するのは、欄が見えているときの次の2つだけ。loading が付いた答えのあとは retryMs のあと。読み込みの途中の一覧を出しているときに
  // 問い合わせが失敗したら stalledRetryMs のあと。読み終わった一覧のあとの失敗・一度も読めていないときの失敗・隠したときは予約しない。
  async function refresh() {
    if (box.hidden) {
      stop()
      return
    }
    if (reading) {
      again = true
      return
    }
    stopTimer()
    reading = true
    // 次に読み直すまでの間。null なら予約しない。
    let retry = null
    // この回の問い合わせが失敗したか（失敗したら、settled() の待ちを終える）。
    let readFailed = false
    try {
      let list = null
      try {
        list = await loadTags()
      } catch {
        list = null
      }
      if (box.hidden) return
      if (!list || !Array.isArray(list.tags)) {
        // 読めなかった。前の一覧があればそのまま残し、「読み込んでいます」は外す（読み直しがいつ来るか分からないため）。
        // 途中までの一覧を出しているときは「途中で止まりました」と出し、欄が見えている間は stalledRetryMs あけて読み直す
        // （読み終わった一覧が届くまで）。それ以外の失敗では予約せず、次のきっかけで読む。
        readFailed = true
        failed = tags === null
        loading = false
        if (incomplete && tags !== null) {
          stalled = true
          retry = stalledRetryMs
        }
        draw()
        return
      }
      tags = sortTags(list.tags)
      truncated = list.truncated === true
      loading = list.loading === true
      incomplete = loading
      stalled = false
      failed = false
      if (loading) retry = retryMs
      const want = openName()
      const hit = want === null ? null : tags.find((tag) => tagKey(tag.name) === tagKey(want))
      if (want !== null && !hit) {
        // 開いたタグが一覧にない。読み込みの途中なら、まだ読めていないだけのことがあるので覚えたままにする。
        // 読み終わった一覧にもなければ、もうないタグとして忘れる。
        if (!loading) setOpen(null)
        notes = null
        notesFailed = null
      } else if (hit) {
        let got = null
        try {
          got = await loadNotes(hit.name)
        } catch {
          got = null
        }
        if (box.hidden) return
        // 待っている間に別のタグに切り替えた・閉じたときは、この答えを捨てる（そのときの読み直しが、新しいタグを読む）。
        const now = openName()
        if (now !== null && tagKey(now) === tagKey(want)) {
          if (got && Array.isArray(got.notes)) {
            notes = { key: tagKey(want), paths: got.notes.filter((path) => typeof path === 'string') }
            notesFailed = null
            if (got.loading === true) retry ??= retryMs
          } else if (!notes || notes.key !== tagKey(want)) notesFailed = tagKey(want)
        }
      }
      draw()
    } finally {
      reading = false
      if (again) {
        again = false
        refresh()
      } else if (retry !== null && !box.hidden) {
        timer = schedule(() => {
          timer = null
          refresh()
        }, retry)
      }
      if (!reading && (timer === null || readFailed)) wake()
    }
  }

  return { refresh, stop, settled, draw, setColors, colors: () => colors, menuOpen: () => menuOpen, waiting: () => timer !== null, tags: () => tags, notes: () => notes }
}
