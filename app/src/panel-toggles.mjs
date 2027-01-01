// 上の段の、パネルを出し入れするボタンのオンとオフ（A-004 log-095）。DOM は呼ぶ側から受け取る。
// パネルはボタンのほかでも隠れる（目次の裏、狭い窓など）。そこで、押したかではなくパネルの hidden に aria-pressed を合わせる。
// 右の列をまとめて隠しているあいだは、オンは「列を戻すと出る」の意味になる（A-004 log-096）。
// 「右に分ける」は icons.mjs の showSplitButton が合わせる。
export const PANEL_OF_TOGGLE = {
  'toggle-calendar': 'calendar',
  'toggle-timeline': 'timeline',
  'toggle-tasks': 'tasks-side',
  'toggle-tags': 'tags-side',
  'toggle-files': 'files',
  'toggle-outline': 'outline',
}

export function watchPanelToggles($, Observer = MutationObserver) {
  for (const [toggle, panel] of Object.entries(PANEL_OF_TOGGLE)) {
    const sync = () => $(toggle).setAttribute('aria-pressed', String(!$(panel).hidden))
    new Observer(sync).observe($(panel), { attributes: true, attributeFilter: ['hidden'] })
    sync()
  }
}

// 右の列（6つのパネルのどれか）をまとめて隠す・戻すボタン（A-004 log-096）。
// 隠しているかは off だけで持ち、パネルの hidden は変えない（ボタンのオンとオフや、目次の裏の記憶を変えないため）。
// 見えなくするのは style.css の body.side-off。onChange は、隠した・戻したあとに呼ぶ。
// emptyHint は、パネルが全部オフで押せないときだけ出す説明。
export function createSideColumn($, { body, off, onChange, emptyHint, Observer = MutationObserver }) {
  const button = $('toggle-side')
  const { hint } = button.dataset
  const panels = Object.values(PANEL_OF_TOGGLE).map($)
  const sync = () => {
    const any = panels.some((panel) => !panel.hidden)
    body.classList.toggle('side-off', off)
    button.disabled = !any
    button.dataset.hint = any ? hint : emptyHint
    button.setAttribute('aria-pressed', String(any && !off))
  }
  const set = (next) => {
    if (off === next) return
    off = next
    sync()
    onChange(off)
  }
  for (const panel of panels) new Observer(sync).observe(panel, { attributes: true, attributeFilter: ['hidden'] })
  sync()
  return {
    isOff: () => off,
    toggle: () => set(!off),
    // 人が右の列の中のものを頼んだとき。
    bring: () => set(false),
    // 6つのパネルのボタンを押したとき。列を隠していてオンのボタンなら、オフにせず列を戻すだけ。
    press(panel, show) {
      const shown = !$(panel).hidden
      const back = off
      set(false)
      if (!back || !shown) show(!shown)
    },
  }
}
