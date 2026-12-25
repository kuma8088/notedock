// 表の列の幅を変えるつまみ、本文の幅に収まらない表を広げる表示、表をパネルいっぱいに広げて見る表示（0.1.18。A-004 log-071、log-073）。
// 表の部品（widgets.mjs の TableWidget）が、左の枠と右の枠のエディターの本文に描くときだけ使う（ctx.tableWidths があるとき）。
// リンクの小窓とチャットの吹き出しの表には付けない。覚える幅の選び方と、幅を枠に収める計算は table-widths.mjs、覚える先はサーバー。

import { t } from './i18n/index.mjs'
import { iconElement } from './icons.mjs'
import { autoTableWidth, columnFloors, dragStart, dragTableWidths, droppedTableWidths, longestRow, mendTableWidths, rowNeeds, shownTableWidths, tableWidthLimit } from './table-widths.mjs'

// 表の右の列の幅（style.css の .cm-table-wrap の grid-template-columns）。編集できる表は「＋」の列、
// 編集できない表は、収まらない表にだけ広げて見るボタンの列（.cm-table-readonly.cm-table-wide）を置く。
const SIDE_COLUMN = 22
// マスの左右の余白と枠（style.css の .cm-table td。10px＋10px＋1px）。
const CELL_SPACE = 21

// 列ごとの幅（px か null）を、全部の行のマスに付ける。幅はマスの枠まで含めた幅（box-sizing: border-box。style.css の .cm-table-sized）。
// 自動の表の並べ方のまま、幅を書いたマスには min-width も書くので、ほかの列に押されて狭くならない。
// 幅を決めていない表では、floors（列ごとの下限。columnFloors）だけを min-width に書く（0.1.19）。
export function applyColumnWidths(table, widths, floors = null) {
  const sized = Array.isArray(widths) && widths.some((w) => w !== null)
  table.classList.toggle('cm-table-sized', sized)
  for (const row of table.rows) {
    for (const cell of row.cells) {
      const w = sized ? widths[Number(cell.dataset.col)] : null
      cell.style.width = w ? `${w}px` : ''
      const least = sized ? w : floors?.[Number(cell.dataset.col)]
      cell.style.minWidth = least ? `${least}px` : ''
    }
  }
}

// エディターごとに、何番目の表の行ごとに要る幅（rowNeeds）をいくつと測ったか。
// マスを書き戻すと表の部品が作り直されるので、編集しているあいだ同じ幅を保つために持つ。
const measured = new WeakMap()

// 表を折り返さずに1回並べて測る。文字の大きさが同じあいだは測り直さない（中身が変わると表の部品が作り直される）。
// マスを編集しているあいだは needs を変えない。編集が終わったら測り直す（widgets.mjs の focusout）。
// 返すもの：natural（折り返さないときの表の幅）、columns（同じく列の幅）、needs（行ごとに要る幅。見出しの行は入れない）。
function measureTable(view, wrap, table) {
  const key = getComputedStyle(table).fontSize
  const editing = wrap.querySelector('.cm-cell-editing') !== null
  if (wrap.noteAuto?.key === key && (editing || !wrap.noteAuto.editing)) return wrap.noteAuto
  applyColumnWidths(table, null)
  table.style.width = 'max-content'
  const natural = Math.ceil(table.getBoundingClientRect().width)
  const columns = [...longestRow([...table.rows]).cells].map((cell) => cell.getBoundingClientRect().width)
  const notes = measured.get(view) ?? new Map()
  measured.set(view, notes)
  const needs = (editing && notes.get(wrap.noteIndex)) || rowNeeds([...table.tBodies[0].rows].map((row) => [...row.cells].map(contentWidth)), columns)
  notes.set(wrap.noteIndex, needs)
  table.style.width = ''
  wrap.noteAuto = { key, editing, natural, columns, needs }
  return wrap.noteAuto
}

// マスの中身の幅（余白と枠を足した幅）。マスの幅は列でそろうので、中身だけを測る。
function contentWidth(cell) {
  const range = document.createRange()
  range.selectNodeContents(cell)
  return range.getBoundingClientRect().width + CELL_SPACE
}

// 表の並べ方を決める。枠の大きさ（窓、本文の幅の設定、右の列の開閉、左右に分けたとき）が変わるたびに呼ぶ。
// 1. 覚えた幅（wrap.noteWidths）を付ける。割合だけを覚えた表（wrap.noteTotal が 'auto'）では、合計を自動の幅にそろえる（0.1.19）。
//    全体の幅も決めた表（'fixed'）では、覚えた幅のまま付ける。0.1.18 で決めた表（null）では、上限まで縮める（chosenTableWidths）。
//    表が使える一番広い幅（本文の幅と左右の空きを足した幅）を超えるときは、同じ割合で縮める（log-073 の 1B）。
// 2. 本文の幅に収まらない表（.cm-table-wide）は、自動の幅（autoTableWidth）まで、本文の真ん中から左右へ同じだけ広げる（log-073 の 5A、log-082）。
//    収まるかは、列の幅を決めていないときの、折り返さない表の幅（max-content）で見る。広げられる幅は、本文の左右の空き（.cm-scroller の左右の padding）まで。
//    窓が狭い・本文の幅がパネルいっぱい・左右に分けた枠では空きがないので、左右には広げないが、収まらない表には広げて見るボタンを出す（log-073 の 3A）。
// wrap.noteRoom に、表が使える一番広い幅を置く（つまみで広げるときの上限）。wrap.noteLong は、元の表が本文の幅に収まらないか。
export function layoutWideTable(view, wrap) {
  if (!view.contentDOM.contains(wrap) || wrap.dataset.dragging !== undefined) return
  const table = wrap.querySelector('.cm-table')
  const scroll = wrap.querySelector('.cm-table-scroll')
  if (!table || !scroll) return
  const before = `${wrap.className}|${wrap.style.getPropertyValue('--table-out')}`
  wrap.classList.remove('cm-table-wide')
  wrap.style.removeProperty('--table-out')
  const room = parseFloat(getComputedStyle(view.scrollDOM).paddingLeft) || 0
  // 本文の幅で表が使える広さ。表の入った枠（scroll）の幅で測ると、決めた幅を縮めて付けた表ではその幅まで縮むので、表の部品の行の幅から右の列を引く。
  const readonly = wrap.classList.contains('cm-table-readonly')
  const fits = wrap.clientWidth - (readonly ? 0 : SIDE_COLUMN)
  const extra = readonly ? SIDE_COLUMN : 0
  // 2px は表の外側の線の分。
  wrap.noteRoom = fits + 2 * room - extra - 2
  const auto = measureTable(view, wrap, table)
  const noteWidth = getComputedStyle(view.scrollDOM).getPropertyValue('--note-width')
  wrap.noteLimit = tableWidthLimit(noteWidth)
  let width = autoTableWidth({ ...auto, fits, room: wrap.noteRoom, noteWidth: parseFloat(noteWidth) })
  // 左右へ同じだけ広げるので、増やす幅は偶数にそろえる（列を動かす前とあとで表の幅が変わらないように）。
  if (width > fits) width = Math.min(auto.natural, fits + 2 * Math.ceil((width - fits) / 2))
  wrap.noteLong = auto.natural > fits + 1
  if (wrap.noteWidths) {
    // 列の幅の合計は、表の外側の線の分（1px）だけ表の幅より小さい。
    applyColumnWidths(table, shownTableWidths({ stored: wrap.noteWidths, total: wrap.noteTotal, columns: auto.columns, space: width - 1, room: wrap.noteRoom, limit: wrap.noteLimit }))
    table.style.width = 'max-content'
    width = table.offsetWidth
    table.style.width = ''
  } else applyColumnWidths(table, null, width < auto.natural ? columnFloors(auto.columns, width) : null)
  // 決めた幅の合計が本文の幅を超える表も、収まらない表にする（狭い枠では決めた幅を縮めて収めるので、並べたあとの幅だけでは見分けられない）。
  const chosen = (wrap.noteWidths ?? []).reduce((a, w) => a + (w ?? 40), 0)
  if (wrap.noteLong || chosen > fits + 1) {
    const out = Math.min(room, Math.max(0, Math.ceil((width + extra - fits) / 2)))
    wrap.style.setProperty('--table-out', `${out}px`)
    wrap.classList.add('cm-table-wide')
  }
  // 表の高さが変わるので、エディターに行の位置を測り直させる。
  if (`${wrap.className}|${wrap.style.getPropertyValue('--table-out')}` !== before) view.requestMeasure()
}

// 列の幅を変えたあと。並べ方を決め直し、広げ方が同じでも表の高さは変わるので、いつも測り直させる。
function afterResize(view, wrap) {
  layoutWideTable(view, wrap)
  view.requestMeasure()
}

// 列の境目のつまみ。表の上に重ねて置く（マスの中に置くと、マスの編集で中身を入れ替えたときに消えるため）。
// 動かすと、その時の全部の列の幅を控えてから、動かした列だけを変える（ほかの列が押されて変わらないように）。
// 表が使える一番広い幅（wrap.noteRoom）まで来たら、隣の列を同じだけ縮めて、表全体の幅は変えない（log-073 の 1B）。
// 本文の幅に収まらない表（wrap.noteLong）では、中の境目は隣の列と幅を分け合うだけで、表全体の幅は変えない（0.1.19。log-082）。
// 覚えるのは列の割合で、表全体の幅は自動のまま、本文の幅の設定に付いてくる。右端の境目を動かしたときと、本文の幅に収まる表の境目を動かしたときは、表全体の幅も手で決めたことにする（'fixed'。droppedTableWidths）。
// 離したら save(幅の並び) で覚える。狭い枠で縮めて見せている表では、縮めた割合で割り戻して覚える（log-074 の 1A。restoreTableWidths）。
// つまみをダブルクリックすると、その表の幅を全部元に戻す（save(null)）。
export function columnGrips(view, wrap, table, save) {
  const layer = document.createElement('div')
  layer.className = 'cm-col-grips'
  const place = () => {
    const cells = [...(table.rows[0]?.cells ?? [])]
    while (layer.children.length > cells.length) layer.lastChild.remove()
    while (layer.children.length < cells.length) layer.append(grip(layer.children.length))
    // 当たりは境目の左右に 3〜4px。右の端の境目は表の内側に収める（はみ出すと、表の枠に横のスクロールが出る）。
    const right = table.offsetLeft + table.offsetWidth - 7
    cells.forEach((cell, i) => {
      const node = layer.children[i]
      node.style.left = `${Math.min(table.offsetLeft + cell.offsetLeft + cell.offsetWidth - 4, right)}px`
      node.style.height = `${table.offsetHeight}px`
    })
  }
  const grip = (col) => {
    const node = document.createElement('div')
    node.className = 'cm-col-grip'
    node.title = t('widgets.table.gripHint')
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      // 押したことを本文やマスへ渡さない（マスの編集が始まらない、カーソルが動かない）。
      event.preventDefault()
      event.stopPropagation()
      const cells = [...table.rows[0].cells]
      const { columns } = wrap.noteAuto
      const inner = (wrap.noteLong || wrap.noteTotal === 'auto') && col + 1 < cells.length
      const { start, most } = dragStart({
        shown: cells.map((cell) => cell.getBoundingClientRect().width),
        columns,
        room: wrap.noteRoom,
        auto: wrap.noteTotal === 'auto' || (wrap.noteLong && !wrap.noteWidths),
        inner,
      })
      const room = inner ? start.reduce((a, w) => a + w, 0) : wrap.noteRoom
      const x0 = event.clientX
      let widths = start
      wrap.dataset.dragging = ''
      node.setPointerCapture(event.pointerId)
      const move = (e) => {
        widths = mendTableWidths(dragTableWidths(start, col, e.clientX - x0, room, inner), columns, most, col)
        applyColumnWidths(table, widths)
        // 表全体の大きさが変わらないときは ResizeObserver（widgets.mjs）が動かないので、ここでつまみを置き直す。
        place()
      }
      const end = () => {
        node.removeEventListener('pointermove', move)
        node.removeEventListener('pointerup', end)
        node.removeEventListener('pointercancel', end)
        delete wrap.dataset.dragging
        // 押して離しただけのときや、元の場所に戻して離したときは、何も覚えない。
        // 動かしているあいだに引ききれなかった分（数 px）があれば、先に合計をそろえる。
        widths = mendTableWidths(widths, columns, most)
        if (widths.some((w, i) => w !== start[i])) {
          const kept = droppedTableWidths({ stored: wrap.noteWidths, total: wrap.noteTotal, shown: start, next: widths, col, long: wrap.noteLong, limit: wrap.noteLimit, columns, room: wrap.noteTotal === 'auto' ? start.reduce((a, w) => a + w, 0) : wrap.noteRoom })
          save(kept.widths, kept.total)
        }
        afterResize(view, wrap)
        place()
      }
      node.addEventListener('pointermove', move)
      node.addEventListener('pointerup', end)
      node.addEventListener('pointercancel', end)
    })
    node.addEventListener('dblclick', (event) => {
      event.preventDefault()
      event.stopPropagation()
      save(null, null)
      afterResize(view, wrap)
      place()
    })
    return node
  }
  return { layer, place }
}

// 表の右上のボタン。本文の幅に収まらない表（.cm-table-wide）にだけ出す（style.css。log-073 の 3A）。
// 押すと、表の写しを NoteDock のパネルいっぱいの窓に出す（画像を押して大きく見るのと同じ。Claude アプリの表示にある）。Tab で選んで Enter でも開く。
export function zoomButton(table) {
  const label = t('widgets.table.zoom')
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'cm-table-zoom'
  button.title = label
  button.setAttribute('aria-label', label)
  button.append(iconElement('maximize-2'))
  button.addEventListener('mousedown', (event) => {
    event.preventDefault()
    event.stopPropagation()
  })
  button.addEventListener('click', () => openTableZoom(table))
  return button
}

// 窓を出す文書。左右に分けた右の枠（iframe）から押しても、パネル全体に出す（log-073 の 2A）。
// 同じ NoteDock の画面（読める親）をたどれるところまでたどる。読めない親（ほかのサイト）では止まる。
function panelDocument() {
  let win = window
  while (win.parent && win.parent !== win) {
    try {
      if (!win.parent.document?.body) break
      win = win.parent
    } catch {
      break
    }
  }
  return win.document
}

// 写しは読むだけ（マスの編集、右クリックの表の操作、つまみはない）。覚えた幅は使わず、窓の幅に合わせて並べ直す（log-073 の 2A）。
// 短い列が1文字ずつ折れないよう、列ごとの下限（columnFloors）を窓の幅から決める。手で幅を決めた表でも同じ。
// 閉じるのは右上の ×、Esc、表の外を押す、の3つ。
export function openTableZoom(table) {
  document.activeElement?.closest?.('.cm-cell-editing')?.blur()
  const doc = panelDocument()
  const dialog = doc.createElement('dialog')
  dialog.className = 'table-zoom'
  dialog.setAttribute('aria-label', t('widgets.table.zoom'))
  const close = doc.createElement('button')
  close.type = 'button'
  close.className = 'table-zoom-close'
  close.title = t('widgets.table.zoomClose')
  close.setAttribute('aria-label', t('widgets.table.zoomClose'))
  close.append(iconElement('x', doc))
  close.addEventListener('click', () => dialog.close())
  const copy = doc.importNode(table, true)
  copy.classList.remove('cm-table-sized')
  for (const cell of copy.querySelectorAll('th, td')) {
    cell.removeAttribute('tabindex')
    cell.removeAttribute('contenteditable')
    cell.classList.remove('cm-cell-editing')
  }
  const body = doc.createElement('div')
  body.className = 'table-zoom-body'
  body.append(copy)
  dialog.append(close, body)
  // 表の外（窓の余白）を押したら閉じる。表の中を押しても閉じない（文字を選んで写せるように）。
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog || event.target === body) dialog.close()
  })
  dialog.addEventListener('close', () => dialog.remove())
  doc.body.append(dialog)
  dialog.showModal()
  const columns = table.closest('.cm-table-wrap').noteAuto.columns
  const space = getComputedStyle(body)
  applyColumnWidths(copy, null, columnFloors(columns, body.clientWidth - parseFloat(space.paddingLeft) - parseFloat(space.paddingRight)))
  close.focus()
  return dialog
}
