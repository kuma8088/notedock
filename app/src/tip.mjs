// 文字を外したボタン（0.1.6 でアイコンにした上の2段）に、マウスを乗せたときやキーボードで移ったときの名前の札を出す。
// 札の文字は、ボタンの aria-label（名前）と data-hint（説明。ショートカットなど）から作る。読み上げには aria-label が渡るので、札は読み上げない。
// ブラウザーの title の札は、画面を撮っても写らず、出るまでも遅いので使わない。

// 札に出す行。説明が名前で始まるとき（「太字（Cmd+B）」など）は、説明の1行だけにする。
export function tipLines(name, hint) {
  const head = (name ?? '').trim()
  const tail = (hint ?? '').trim()
  if (!tail || tail === head) return head ? [head] : []
  if (head && tail.startsWith(head)) return [tail]
  return head ? [head, tail] : [tail]
}

// 札を置く場所。ボタンの下の中央に置き、画面の左右からはみ出すときは内側へ寄せる。下に入らなければボタンの上に置く。
export function tipPlace(rect, size, view, gap = 6, margin = 4) {
  const center = rect.left + rect.width / 2
  const left = Math.max(margin, Math.min(center - size.width / 2, view.width - size.width - margin))
  let top = rect.bottom + gap
  if (top + size.height > view.height - margin) top = Math.max(margin, rect.top - gap - size.height)
  return { left: Math.round(left), top: Math.round(top) }
}

export const TIP_DELAY_MS = 350

// blocked：札を出さないときに true を返す（メニューを開いている間など）。
// keyDocs：Tab を見張るほかの文書。右の枠（iframe）では左の文書を渡す。左で押した Tab でフォーカスが右の枠へ移ったとき、
// その keydown は左の文書で起きて右の文書には届かないため。
export function setupTips(doc, { selector, delay = TIP_DELAY_MS, blocked = () => false, keyDocs = [] } = {}) {
  const win = doc.defaultView
  const tip = doc.createElement('div')
  tip.id = 'tip'
  tip.setAttribute('aria-hidden', 'true')
  tip.hidden = true
  doc.body.append(tip)
  let target = null
  let timer = 0
  // マウスで押したボタン。マウスが実際にそのボタンの外へ動くまで、札を出さない（押して開いたメニューの下から札がのぞかないように）。
  // 離れたかどうかは pointerout ではなく、pointermove の座標がボタンの外かで決める。押して開いたダイアログがボタンを覆うと、
  // マウスが動いていなくても pointerout が来て、閉じたときに pointerover がもう一度来るため（そのとき pointermove は来ない）。
  let pressed = null
  const hide = () => {
    win.clearTimeout(timer)
    timer = 0
    target = null
    tip.hidden = true
  }
  const show = () => {
    timer = 0
    if (!target?.isConnected || target.hidden || blocked()) return hide()
    const lines = tipLines(target.getAttribute('aria-label'), target.dataset.hint)
    if (!lines.length) return hide()
    tip.replaceChildren(...lines.map((text, i) => {
      const line = doc.createElement('div')
      line.className = i === 0 ? 'tip-name' : 'tip-hint'
      line.textContent = text
      return line
    }))
    // 測る前に左上へ戻す。前に右端で出した位置のまま測ると、画面の端までの幅に縮んだ札を測ってしまい、細長く折り返す。
    tip.style.left = '0px'
    tip.style.top = '0px'
    tip.hidden = false
    const place = tipPlace(target.getBoundingClientRect(), { width: tip.offsetWidth, height: tip.offsetHeight }, { width: win.innerWidth, height: win.innerHeight })
    tip.style.left = `${place.left}px`
    tip.style.top = `${place.top}px`
  }
  doc.addEventListener('pointerover', (event) => {
    const button = event.target.closest?.(selector) ?? null
    if (button === target || button === pressed) return
    hide()
    if (!button || event.pointerType === 'touch') return
    target = button
    timer = win.setTimeout(show, delay)
  })
  doc.addEventListener('pointerout', (event) => {
    if (target && !target.contains(event.relatedTarget)) hide()
  })
  doc.addEventListener('pointermove', (event) => {
    if (!pressed) return
    const rect = pressed.getBoundingClientRect()
    const inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom
    if (!inside || !pressed.isConnected) pressed = null
  }, true)
  // Tab・Shift+Tab で移ったときだけ、すぐに出す。直前に押したキーが Tab かで見分ける。
  // マウスで押したときのフォーカスと、ダイアログを Esc で閉じてフォーカスが戻ったとき（ブラウザーは :focus-visible にする）は出さない。
  let tabbed = false
  doc.addEventListener('focusin', (event) => {
    const viaTab = tabbed
    tabbed = false
    const button = event.target.closest?.(selector) ?? null
    if (!viaTab || !button || button !== event.target || !button.matches(':focus-visible')) return
    hide()
    target = button
    show()
  })
  doc.addEventListener('focusout', (event) => {
    if (target && event.target === target) hide()
  })
  doc.addEventListener('pointerdown', (event) => {
    pressed = event.target.closest?.(selector) ?? null
    tabbed = false
    hide()
  }, true)
  // 打ったら消す。Tab で次のボタンへ移ったときは、移った先の focusin で出し直す。
  doc.addEventListener('keydown', (event) => {
    tabbed = event.key === 'Tab'
    hide()
  }, true)
  // ほかの文書（右の枠から見た左の文書）で押したキーも、Tab かどうかだけ覚える。
  const watchKey = (event) => { tabbed = event.key === 'Tab' }
  for (const other of keyDocs) other.addEventListener('keydown', watchKey, true)
  // 右の枠を閉じたあとも左の文書に見張りが残らないよう、ページが消えるときに外す。
  if (keyDocs.length) win.addEventListener('pagehide', () => { for (const other of keyDocs) other.removeEventListener?.('keydown', watchKey, true) })
  // 回したら消す。
  for (const type of ['wheel', 'scroll']) doc.addEventListener(type, hide, true)
  win.addEventListener('blur', hide)
  return { hide }
}
