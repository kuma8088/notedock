// つながっていないタブのつなぎ直しの決め方（0.1.18、log-076、3回目と4回目のレビュー）。
// - 押さずにつなぐのは、どのチャットともつながっていない（none）ときと、つながっていたチャットが終わった（closed）ときだけ。
// - つながっていたチャットの印が古いだけ（gone、closed でない）のときは、元のチャットが戻るのを待つ。
//   Mod は印を10秒ごとに書き直し、サーバーは40秒書き直されないと gone にする。Mod の読み込み直しは数秒で印が戻る。
//   gone になってから60秒（印が止まってから合わせて100秒ほど）戻らなければ、戻らないとみなして一覧を出し、押して選んでもらう。
//   60秒は最後の印の時刻から数える（サーバーの goneMs）。たたんでいたチャット欄を開いたときに、開いた時刻から待ち直さないため。
//   このときも押さずにはつながない（別のチャットへ知らないうちに替わらないように）。
// - Mac のスリープのあとは、印がもう60秒より古い。起きてから Mod が次の印を書く（10秒以内）まで一覧を出さないよう、
//   このページの見回りが止まっていて動き出してから RESUME_WAIT_MS は待つ。
export const GONE_WAIT_MS = 60_000
export const RESUME_WAIT_MS = 15_000
// 見回り（1.5秒ごと）がこれより長くあいたら、スリープなどでページが止まっていたとみなす。
export const RESUME_GAP_MS = 10_000

// goneMs: gone になってからの時間、resumedAt: ページが動き出した時刻（止まっていなければ 0）。
export function waitingForPartner({ partner, closed = false, goneMs = 0, resumedAt = 0, now = Date.now() }) {
  if (partner !== 'gone' || closed) return false
  return goneMs < GONE_WAIT_MS || (resumedAt > 0 && now - resumedAt < RESUME_WAIT_MS)
}

// partner: 'live' | 'gone' | 'none'、closed: つながっていたチャットが終わったか、
// chats: サーバーの一覧、tried: 押さずにつなごうとした番号。auto は押さずにつなぐ番号、list は一覧に出すチャット。
export function reconnectPlan({ partner, closed = false, goneMs = 0, resumedAt = 0, now = Date.now(), chats = [], tried = new Set() }) {
  if (partner === 'live') return { auto: null, list: [], waiting: false }
  if (waitingForPartner({ partner, closed, goneMs, resumedAt, now })) return { auto: null, list: [], waiting: true }
  const mayAuto = partner === 'none' || (partner === 'gone' && closed)
  if (mayAuto && chats.length === 1 && !tried.has(chats[0].id)) return { auto: chats[0].id, list: [], waiting: false }
  return { auto: null, list: chats, waiting: false }
}

// 会話の読み取りの番。サーバーは頼んだときの鍵（linkOf の値）で相手を見分けるので、つなぎ替える前に頼んだ分は、あとから届いても前のチャットの会話。
// fresh() は、あとから頼んだ分がなく、相手も頼んだときのままなら true。switched は、前の番から相手が替わったとき true。
export function createLogTurns(linkOf) {
  let last = 0
  let shownLink = linkOf()
  return {
    start() {
      const mine = ++last
      const link = linkOf()
      const switched = link !== shownLink
      shownLink = link
      return { switched, fresh: () => mine === last && link === linkOf() }
    },
  }
}
