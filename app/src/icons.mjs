// 上のボタンの段と書式のボタンの段で使うアイコン（0.1.6）。
// 絵は Lucide（https://lucide.dev 、ISC ライセンス。このうち arrow-left・search・moon・italic・code・link・x と、Feather では columns の名前だった columns-2 は、Feather 由来で MIT）の
// タグ 1.84.0（コミット 44bfe3f）の icons/*.svg から、使う分だけ中身を書き写した。npm の部品や外のコードは読み込まない。
// ライセンスの全文は scripts/licenses/lucide.txt にあり、THIRD_PARTY_LICENSES にも入る。
// 線の色は currentColor なので、ボタンの文字の色と同じになる（明るい表示でも暗い表示でも、押された色でも）。
// 絵を足すときは、Lucide の同じタグの SVG の <svg> の中身を、要素ごとに [名前, 属性] で写す。

import { t } from './i18n/index.mjs'

const SVG_NS = 'http://www.w3.org/2000/svg'

// Lucide の <svg> に付いている属性（どの絵も同じ）。
const SVG_ATTRS = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }

// 名前は Lucide のファイル名。コメントは、その絵を使うボタン。
export const ICONS = {
  // 戻る
  'arrow-left': [['path', { d: 'm12 19-7-7 7-7' }], ['path', { d: 'M19 12H5' }]],
  // 探す
  'search': [['path', { d: 'm21 21-4.34-4.34' }], ['circle', { cx: '11', cy: '11', r: '8' }]],
  // 新しいノート
  'file-plus': [['path', { d: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z' }], ['path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' }], ['path', { d: 'M9 15h6' }], ['path', { d: 'M12 18v-6' }]],
  // 今日のノート
  'calendar-check': [['path', { d: 'M8 2v3' }], ['path', { d: 'M16 2v3' }], ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }], ['path', { d: 'M3 9h18' }], ['path', { d: 'm9 15 2 2 4-4' }]],
  // パスをコピー
  'copy': [['rect', { width: '14', height: '14', x: '8', y: '8', rx: '2', ry: '2' }], ['path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }]],
  // チャットへ
  'message-square-share': [['path', { d: 'M12 3H4a2 2 0 0 0-2 2v16.286a.71.71 0 0 0 1.212.502l2.202-2.202A2 2 0 0 1 6.828 19H20a2 2 0 0 0 2-2v-4' }], ['path', { d: 'M16 3h6v6' }], ['path', { d: 'm16 9 6-6' }]],
  // カレンダー
  'calendar-days': [['path', { d: 'M8 2v3' }], ['path', { d: 'M16 2v3' }], ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }], ['path', { d: 'M3 9h18' }], ['path', { d: 'M8 13h.01' }], ['path', { d: 'M12 13h.01' }], ['path', { d: 'M16 13h.01' }], ['path', { d: 'M8 17h.01' }], ['path', { d: 'M12 17h.01' }], ['path', { d: 'M16 17h.01' }]],
  // 時間割（0.1.7）
  'calendar-clock': [['path', { d: 'M16 2v3' }], ['path', { d: 'M17 15.5v1.7l1 .625' }], ['path', { d: 'M21 8.936V5a2 2 0 00-2-2H5a2 2 0 00-2 2v14a2 2 0 002 2h3.935' }], ['path', { d: 'M3 9h9.873' }], ['path', { d: 'M8 2v3' }], ['circle', { cx: '17', cy: '17', r: '5' }]],
  // タスク
  'clipboard-list': [['rect', { width: '8', height: '4', x: '8', y: '2', rx: '1', ry: '1' }], ['path', { d: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2' }], ['path', { d: 'M12 11h4' }], ['path', { d: 'M12 16h4' }], ['path', { d: 'M8 11h.01' }], ['path', { d: 'M8 16h.01' }]],
  // タグ
  'tag': [['path', { d: 'M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z' }], ['circle', { cx: '7.5', cy: '7.5', r: '.5', fill: 'currentColor' }]],
  // ファイル
  'folder-tree': [['path', { d: 'M20 10a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2.5a1 1 0 0 1-.8-.4l-.9-1.2A1 1 0 0 0 15 3h-2a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1Z' }], ['path', { d: 'M20 21a1 1 0 0 0 1-1v-3a1 1 0 0 0-1-1h-2.9a1 1 0 0 1-.88-.55l-.42-.85a1 1 0 0 0-.92-.6H13a1 1 0 0 0-1 1v5a1 1 0 0 0 1 1Z' }], ['path', { d: 'M3 5a2 2 0 0 0 2 2h3' }], ['path', { d: 'M3 3v13a2 2 0 0 0 2 2h3' }]],
  // 目次
  'table-of-contents': [['path', { d: 'M16 5H3' }], ['path', { d: 'M16 12H3' }], ['path', { d: 'M16 19H3' }], ['path', { d: 'M21 5h.01' }], ['path', { d: 'M21 12h.01' }], ['path', { d: 'M21 19h.01' }]],
  // 履歴
  'rotate-ccw-clock': [['path', { d: 'M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8' }], ['path', { d: 'M3 3v5h5' }], ['path', { d: 'M12 7v5l4 2' }]],
  // 設定（0.1.16。0.1.8 から 0.1.15 まではキーボードの絵だった）
  'settings': [['path', { d: 'M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915' }], ['circle', { cx: '12', cy: '12', r: '3' }]],
  // 右に分ける
  'columns-2': [['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }], ['path', { d: 'M12 3v18' }]],
  // 編集
  'pencil': [['path', { d: 'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z' }], ['path', { d: 'm15 5 4 4' }]],
  // ソース
  'file-code': [['path', { d: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z' }], ['path', { d: 'M14 2v5a1 1 0 0 0 1 1h5' }], ['path', { d: 'M10 12.5 8 15l2 2.5' }], ['path', { d: 'm14 12.5 2 2.5-2 2.5' }]],
  // 明るい画面にする
  'sun': [['circle', { cx: '12', cy: '12', r: '4' }], ['path', { d: 'M12 2v2' }], ['path', { d: 'M12 20v2' }], ['path', { d: 'm4.93 4.93 1.41 1.41' }], ['path', { d: 'm17.66 17.66 1.41 1.41' }], ['path', { d: 'M2 12h2' }], ['path', { d: 'M20 12h2' }], ['path', { d: 'm6.34 17.66-1.41 1.41' }], ['path', { d: 'm19.07 4.93-1.41 1.41' }]],
  // 暗い画面にする
  'moon': [['path', { d: 'M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401' }]],
  // 見出し
  'letter-h': [['path', { d: 'M18 20V4' }], ['path', { d: 'M6 12H18' }], ['path', { d: 'M6 20V4' }]],
  // 見出し1
  'heading-1': [['path', { d: 'M4 12h8' }], ['path', { d: 'M4 18V6' }], ['path', { d: 'M12 18V6' }], ['path', { d: 'm17 12 3-2v8' }]],
  // 見出し2
  'heading-2': [['path', { d: 'M4 12h8' }], ['path', { d: 'M4 18V6' }], ['path', { d: 'M12 18V6' }], ['path', { d: 'M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1' }]],
  // 見出し3
  'heading-3': [['path', { d: 'M4 12h8' }], ['path', { d: 'M4 18V6' }], ['path', { d: 'M12 18V6' }], ['path', { d: 'M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2' }], ['path', { d: 'M17 17.5c2 1.5 4 .3 4-1.5a2 2 0 0 0-2-2' }]],
  // 見出し4
  'heading-4': [['path', { d: 'M12 18V6' }], ['path', { d: 'M17 10v3a1 1 0 0 0 1 1h3' }], ['path', { d: 'M21 10v8' }], ['path', { d: 'M4 12h8' }], ['path', { d: 'M4 18V6' }]],
  // 見出し5
  'heading-5': [['path', { d: 'M4 12h8' }], ['path', { d: 'M4 18V6' }], ['path', { d: 'M12 18V6' }], ['path', { d: 'M17 13v-3h4' }], ['path', { d: 'M17 17.7c.4.2.8.3 1.3.3 1.5 0 2.7-1.1 2.7-2.5S19.8 13 18.3 13H17' }]],
  // 見出し6
  'heading-6': [['path', { d: 'M4 12h8' }], ['path', { d: 'M4 18V6' }], ['path', { d: 'M12 18V6' }], ['circle', { cx: '19', cy: '16', r: '2' }], ['path', { d: 'M20 10c-2 2-3 3.5-3 6' }]],
  // 太字
  'letter-b': [['path', { d: 'M6 12h9a4 4 0 010 8H7a1 1 0 01-1-1V5a1 1 0 011-1h7a4 4 0 010 8' }]],
  // 斜体
  'italic': [['line', { x1: '19', x2: '10', y1: '4', y2: '4' }], ['line', { x1: '14', x2: '5', y1: '20', y2: '20' }], ['line', { x1: '15', x2: '9', y1: '4', y2: '20' }]],
  // 取り消し線
  'strikethrough': [['path', { d: 'M16 4H9a3 3 0 0 0-2.83 4' }], ['path', { d: 'M14 12a4 4 0 0 1 0 8H6' }], ['line', { x1: '4', x2: '20', y1: '12', y2: '12' }]],
  // コード
  'code': [['path', { d: 'm16 18 6-6-6-6' }], ['path', { d: 'm8 6-6 6 6 6' }]],
  // 箇条書き
  'list': [['path', { d: 'M3 5h.01' }], ['path', { d: 'M3 12h.01' }], ['path', { d: 'M3 19h.01' }], ['path', { d: 'M8 5h13' }], ['path', { d: 'M8 12h13' }], ['path', { d: 'M8 19h13' }]],
  // 番号
  'list-ordered': [['path', { d: 'M11 5h10' }], ['path', { d: 'M11 12h10' }], ['path', { d: 'M11 19h10' }], ['path', { d: 'M4 4h1v5' }], ['path', { d: 'M4 9h2' }], ['path', { d: 'M6.5 20H3.4c0-1 2.6-1.925 2.6-3.5a1.5 1.5 0 0 0-2.6-1.02' }]],
  // チェック
  'list-todo': [['path', { d: 'M13 5h8' }], ['path', { d: 'M13 12h8' }], ['path', { d: 'M13 19h8' }], ['path', { d: 'm3 17 2 2 4-4' }], ['rect', { x: '3', y: '4', width: '6', height: '6', rx: '1' }]],
  // 引用
  'text-quote': [['path', { d: 'M17 5H3' }], ['path', { d: 'M21 12H8' }], ['path', { d: 'M21 19H8' }], ['path', { d: 'M3 12v7' }]],
  // リンク
  'link': [['path', { d: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' }], ['path', { d: 'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' }]],
  // 画像
  'image': [['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2', ry: '2' }], ['circle', { cx: '9', cy: '9', r: '2' }], ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }]],
  // 表
  'table': [['path', { d: 'M12 3v18' }], ['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }], ['path', { d: 'M3 9h18' }], ['path', { d: 'M3 15h18' }]],
  // 区切り線
  'separator-horizontal': [['path', { d: 'm16 16-4 4-4-4' }], ['path', { d: 'M3 12h18' }], ['path', { d: 'm8 8 4-4 4 4' }]],
  // コード枠
  'square-code': [['path', { d: 'm10 9-3 3 3 3' }], ['path', { d: 'm14 15 3-3-3-3' }], ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2' }]],
  // 囲み
  'panel-top': [['rect', { width: '18', height: '18', x: '3', y: '3', rx: '2' }], ['path', { d: 'M3 9h18' }]],
  // タスクにする
  'clipboard-plus': [['rect', { width: '8', height: '4', x: '8', y: '2', rx: '1', ry: '1' }], ['path', { d: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2' }], ['path', { d: 'M9 14h6' }], ['path', { d: 'M12 17v-6' }]],
  // 表をパネルいっぱいに広げて見る（0.1.18）
  'maximize-2': [['path', { d: 'M15 3h6v6' }], ['path', { d: 'm21 3-7 7' }], ['path', { d: 'm3 21 7-7' }], ['path', { d: 'M9 21H3v-6' }]],
  // たたんだチャット欄を開く（0.1.18）
  'message-circle': [['path', { d: 'M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719' }]],
  // 広げた表を閉じる（0.1.18）
  'x': [['path', { d: 'M18 6 6 18' }], ['path', { d: 'm6 6 12 12' }]],
  // 右の列をまとめて隠す。「右に分ける」の絵と見分けられるよう、右に欄が積み重なった絵にする
  'layout-panel-left': [['rect', { width: '7', height: '18', x: '3', y: '3', rx: '1' }], ['rect', { width: '7', height: '7', x: '14', y: '3', rx: '1' }], ['rect', { width: '7', height: '7', x: '14', y: '14', rx: '1' }]],
}

// アイコンの SVG を作る。読み上げには出さない（名前はボタンの aria-label で渡す）。
export function iconElement(name, doc = document) {
  const parts = ICONS[name]
  if (!parts) throw new Error(`No such icon: ${name}`)
  const svg = doc.createElementNS(SVG_NS, 'svg')
  for (const [key, value] of Object.entries(SVG_ATTRS)) svg.setAttribute(key, value)
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  for (const [tag, attrs] of parts) {
    const node = doc.createElementNS(SVG_NS, tag)
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value)
    svg.append(node)
  }
  return svg
}

// ボタンのアイコンを name の絵にする。ほかの中身（「見出し」「囲み」の ▾ など）は残す。同じ絵なら何もしない。
export function setIcon(button, name) {
  const old = button.querySelector(':scope > svg.icon')
  if (old && button.dataset.icon === name) return
  const svg = iconElement(name, button.ownerDocument)
  if (old) old.replaceWith(svg)
  else button.prepend(svg)
  button.dataset.icon = name
}

// data-icon の付いたボタンに、アイコンを入れる。
export function fillIcons(root) {
  for (const button of root.querySelectorAll('button[data-icon]')) setIcon(button, button.dataset.icon)
}

// ボタンの名前（aria-label。マウスを乗せたときと読み上げに出る）と、名前の下に出す説明（data-hint）を決める。
// ブラウザーの title は付けない。付けると、自前の名前の札とブラウザーの札が二重に出るため。
export function labelButton(button, name, hint = '') {
  button.setAttribute('aria-label', name)
  if (hint) button.dataset.hint = hint
  else delete button.dataset.hint
  button.removeAttribute('title')
}

// 絵と名前が状態で変わるボタン。絵と名前は、いつも一緒に変える。
// 明るさの切り替え：暗い表示なら太陽（明るくする）、明るい表示なら月（暗くする）。
export function showThemeButton(button, dark) {
  setIcon(button, dark ? 'sun' : 'moon')
  labelButton(button, dark ? t('icons.theme.light') : t('icons.theme.dark'))
}

// 右に分ける：分けている間はオンにし、説明だけを閉じるものにする。絵と名前は変えない（オンとオフは色と aria-pressed で伝わるため。A-004 log-095）。
export function showSplitButton(button, open) {
  labelButton(button, t('icons.split.open'), open ? t('icons.split.closeHint') : t('icons.split.openHint'))
  button.setAttribute('aria-pressed', String(open))
}

// 見出し：カーソルの行の見出しの大きさ（0 は見出しでない）を、H1〜H6 の絵と名前で見せる。
export function showHeadingButton(button, level) {
  setIcon(button, level > 0 ? `heading-${level}` : 'letter-h')
  labelButton(button, level > 0 ? t('icons.heading.level', { level }) : t('icons.heading.none'), t('icons.heading.hint'))
}
