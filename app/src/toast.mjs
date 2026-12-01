// 一時的な案内（「コピーしました」など）を、画面の端に出して数秒でひとりでに消す小さな知らせ（0.1.6、本人の決定 A-004 log-013）。
// フォーカスを取らず、文字の入力も止めない。読み上げには role="status"（aria-live="polite"）で伝える。
// 続けて出したときは、前の知らせを置き換える（積み重ねない）。マウスを動かして乗せている間は消さない。
// 大事な知らせ（保存できませんでした など）は、今までどおり帯（#banner）に出し、ここでは出さない。

// 消えるまでの時間。案内はどれも20文字ほどまでなので、目を向けて読み終えるには足りる。長く残すと、本文の上に重なったままになる。
// 読み切れないときは、マウスを動かして乗せている間は消えない。
export const TOAST_MS = 4000

// top：出すたびに呼び、本文の欄の上の端から何 px 下に出すかを返す（検索の欄が開いていれば、その下に出すため）。null なら CSS のまま。
export function setupToast(doc, parent, { ms = TOAST_MS, top = () => null } = {}) {
  const win = doc.defaultView
  const box = doc.createElement('div')
  box.id = 'toast'
  // 読み上げの領域は、知らせを出す前から置いておく（出したときに足すと、読み上げないことがあるため）。
  box.setAttribute('role', 'status')
  box.setAttribute('aria-live', 'polite')
  box.setAttribute('aria-atomic', 'true')
  parent.append(box)
  let timer = 0
  let hovering = false
  // 知らせの上で最初に見たマウスの位置。止まっているマウスの下に知らせが出たときも pointerenter が来るので、
  // そこから実際に動いたときだけ「乗せている」とみなす（動かさないままなら、4秒で消える）。
  let resting = null
  const hide = () => {
    win.clearTimeout(timer)
    timer = 0
    hovering = false
    resting = null
    box.classList.remove('show')
    box.textContent = ''
  }
  const arm = () => {
    win.clearTimeout(timer)
    timer = win.setTimeout(() => {
      timer = 0
      if (!hovering) hide()
    }, ms)
  }
  box.addEventListener('pointerenter', (event) => {
    resting = { x: event.clientX, y: event.clientY }
  })
  box.addEventListener('pointermove', (event) => {
    if (hovering || !box.classList.contains('show')) return
    if (!resting) {
      resting = { x: event.clientX, y: event.clientY }
      return
    }
    if (event.clientX === resting.x && event.clientY === resting.y) return
    hovering = true
    win.clearTimeout(timer)
    timer = 0
  })
  box.addEventListener('pointerleave', () => {
    resting = null
    if (!hovering) return
    hovering = false
    if (box.classList.contains('show')) arm()
  })
  const show = (text) => {
    const at = top()
    if (at === null) box.style.removeProperty('--toast-top')
    else box.style.setProperty('--toast-top', `${at}px`)
    box.textContent = text
    box.classList.add('show')
    arm()
  }
  return { show, hide, element: box }
}
