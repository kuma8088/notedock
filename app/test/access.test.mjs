import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'

import { CHAT_PARTNER_TEXT, keepChatDraft, keepChatImages, markKeyRefused, needTicketUrl, sendFailText, setFileKey, takeChatDraft, takeChatDraftChips, takeChatImages, takeKeyRefused } from '../src/access.mjs'
import { t } from '../src/i18n/index.mjs'

// 開けない画面が need-ticket に付ける印。鍵を断られたときだけ hadKey=1。
test('need-ticket の宛先は、鍵を断られたかどうかを hadKey=1 / hadKey=0 で付ける', () => {
  assert.equal(needTicketUrl(true), '/api/need-ticket?hadKey=1')
  assert.equal(needTicketUrl(false), '/api/need-ticket?hadKey=0')
})

function fakeStore() {
  const map = new Map()
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  }
}

// 読み込み直したあとも「鍵を断られた」ことを覚えておくための印（タブの中だけ・1回だけ）。鍵そのものは書かない。
test('鍵を断られた印は、読み込み直しのあと1回だけ読め、読んだら消える', () => {
  const store = fakeStore()
  assert.equal(takeKeyRefused(store), false)
  markKeyRefused(store)
  assert.equal([...store.map.values()].join(''), '1')
  assert.equal(takeKeyRefused(store), true)
  assert.equal(takeKeyRefused(store), false)
  assert.equal(store.map.size, 0)
})

test('保存領域が使えなくても、印の読み書きで止まらない', () => {
  const broken = {
    getItem: () => { throw new Error('denied') },
    setItem: () => { throw new Error('denied') },
    removeItem: () => { throw new Error('denied') },
  }
  assert.doesNotThrow(() => markKeyRefused(broken))
  assert.equal(takeKeyRefused(broken), false)
  assert.doesNotThrow(() => markKeyRefused(undefined))
  assert.equal(takeKeyRefused(undefined), false)
})

// 画面（main.mjs）は DOM と結び付いていて単体で呼べないので、つなぎ方だけを確かめる。
test('開けない画面は、鍵を断られたかどうかを need-ticket に付けて送り、読み込み直しのあとも引き継ぐ', () => {
  const src = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  assert.match(src, /needTicketUrl\(keyRefused\)/)
  assert.match(src, /takeKeyRefused\(/)
  assert.match(src, /markKeyRefused\(/)
  assert.doesNotMatch(src, /fetch\('\/api\/need-ticket'/)
})

// 一度断られたタブでも、あとで鍵を引き換えられたら「断られた」を忘れる（古い true を送らない）。
test('鍵を引き換えられたら、断られた印を消す', () => {
  const src = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  const body = src.slice(src.indexOf('async function takeTicket()'), src.indexOf('const tokenHeader'))
  assert.match(body, /if \(!response\.ok\) return false\s*\n\s*keyRefused = false/)
})

// 実機（2026-11-22、VM）：起動で401になって開けない画面のあいだに #c=…&s=… の移動が来ても、合図を捨てずに引き換える。
test('画面のつなぎ：合図はアドレスから消す前に退避し、開けない画面でも送れる口で引き換え、起動時と移動のときに引き換える', () => {
  const src = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  const fn = (name) => {
    const at = src.indexOf(name)
    assert.ok(at >= 0, name)
    return src.slice(at, src.indexOf('\n}\n', at))
  }
  const take = fn('function takeChatBindCode()')
  assert.ok(take.indexOf('stashBindCode(') >= 0 && take.indexOf('stashBindCode(') < take.indexOf('replaceState'), '退避してから消す')
  const bind = fn('async function bindChat()')
  assert.ok(bind.includes('bindChatCode('))
  assert.ok(!bind.includes('request('), '開けない画面のあいだ何も送らない request を通さない')
  const start = fn('async function start()')
  assert.ok(start.indexOf('await bindChat()') > start.indexOf('await takeTicket()'), '起動時は合言葉を取ってから引き換える')
  const change = src.slice(src.indexOf("window.addEventListener('hashchange'"))
  assert.ok(change.indexOf('takeChatBindCode()') < change.indexOf('takeTicket()'), '移動のときも、鍵でアドレスを消す前に退避する')
  assert.ok(change.includes('await bindChat()'))
  assert.ok(/changed \|\| !view \|\| linkChanged/.test(change), '開けなかったタブは読み込み直し、起動時にもう一度引き換える')
})

// 実機（2026-11-22、VM）：結び付けた会話が無くなったあとに送ると「読み込み直して」と出ていた。サーバーの理由で出し分ける。
test('送れなかったときの案内は、サーバーが断った理由（409 の error）と相手の様子で出し分ける', () => {
  assert.equal(sendFailText({ status: 409, ok: false, data: { error: 'chat-gone' } }, 'live'), CHAT_PARTNER_TEXT.gone)
  assert.equal(sendFailText({ status: 409, ok: false, data: { error: 'no-chat' } }, 'live'), CHAT_PARTNER_TEXT.none)
  assert.equal(sendFailText({ status: 409, ok: false, data: null }, 'live'), CHAT_PARTNER_TEXT.gone)
  assert.equal(sendFailText(null, 'gone'), CHAT_PARTNER_TEXT.gone)
  assert.equal(sendFailText(null, 'none'), CHAT_PARTNER_TEXT.none)
  assert.equal(sendFailText({ status: 500, ok: false, data: null }, 'live'), '送れませんでした。エディターを読み込み直して確かめてください。')
  assert.match(CHAT_PARTNER_TEXT.gone, /\/clear やアプリの開き直し/)
  assert.match(CHAT_PARTNER_TEXT.gone, /ノートのフォルダーのチャットを開くか始めてください。少し待ってもつながらなければ、そのチャットで「ノートを開く」を押してください/)
  const src = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  assert.ok(src.includes("say(noPartner ? t('main.chat.sendFailed') : sendFailText(sent, partner))"))
  assert.equal(t('main.chat.sendFailed'), '送れませんでした。')
})

// 言語や版が変わって読み込み直すとき、チャット欄に残していた文をタブの中に退避し、読み込み直したあと1回だけ戻す（0.1.9 のレビュー）。
test('チャット欄の書きかけは、読み込み直しのあと1回だけ取り出せ、空なら残さない', () => {
  const store = fakeStore()
  assert.equal(takeChatDraft(store), '')
  keepChatDraft(store, '送らずに残した文\n2行目')
  assert.equal(takeChatDraft(store), '送らずに残した文\n2行目')
  assert.equal(takeChatDraft(store), '')
  keepChatDraft(store, 'a')
  keepChatDraft(store, '')
  assert.equal(takeChatDraft(store), '', '空にしてから読み込み直したら、前の文を戻さない')
  const broken = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') }, removeItem() { throw new Error('x') } }
  keepChatDraft(broken, 'a')
  assert.equal(takeChatDraft(broken), '')
  assert.equal(takeChatDraft(undefined), '')
})

// @ で選んだ札も、文と一緒に退避して戻す（0.1.18）。
test('チャット欄の札：文と一緒に退避し、読み込み直しのあと1回だけ取り出せる。文が空で札だけでも、札がなくても壊れない', () => {
  const store = fakeStore()
  const chips = [{ path: 'a.md', from: 3, to: 5, label: 'a#見出し' }, { path: 'b.md' }, { path: 'c.md', from: 2, to: 2 }]
  assert.deepEqual(takeChatDraftChips(store), [])
  keepChatDraft(store, '文', chips)
  assert.equal(takeChatDraft(store), '文')
  assert.deepEqual(takeChatDraftChips(store), chips)
  assert.deepEqual(takeChatDraftChips(store), [])
  keepChatDraft(store, '', chips)
  assert.equal(takeChatDraft(store), '')
  assert.deepEqual(takeChatDraftChips(store), chips, '文が空でも札は戻す')
  keepChatDraft(store, 'a', chips)
  keepChatDraft(store, 'a', [])
  assert.deepEqual(takeChatDraftChips(store), [], '札を外してから読み込み直したら、前の札を戻さない')
})

test('チャット欄の札：0.1.17 が退避した文だけのとき、読めない中身、使えない札があっても、落ちずに読めた分だけ戻す', () => {
  const old = fakeStore()
  old.setItem('notedock-chat-draft', '[{"token":"@a.md"}]') // 0.1.17 の退避は打った文そのまま。JSON に見える文でも、文として戻す
  assert.equal(takeChatDraft(old), '[{"token":"@a.md"}]')
  assert.deepEqual(takeChatDraftChips(old), [])
  for (const bad of ['', '{', 'null', '3', '"@a.md"', '{"token":"@a.md"}', '[null, 1, [], {}, {"token":5}, {"token":"@a b.md"}, {"token":"@a.md#L5-2"}]']) {
    const store = fakeStore()
    store.setItem('notedock-chat-draft-chips', bad)
    assert.deepEqual(takeChatDraftChips(store), [], bad)
  }
  const some = fakeStore()
  some.setItem('notedock-chat-draft-chips', '[null, {"token":"@a.md","label":7}, {"token":"@b.md#L1","label":"b#x"}]')
  assert.deepEqual(takeChatDraftChips(some), [{ path: 'a.md' }, { path: 'b.md', from: 1, to: 1, label: 'b#x' }])
  const broken = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') }, removeItem() { throw new Error('x') } }
  keepChatDraft(broken, 'a', [{ path: 'a.md' }])
  assert.deepEqual(takeChatDraftChips(broken), [])
  assert.deepEqual(takeChatDraftChips(undefined), [])
})

// 添付した画像も退避して戻す（0.1.19）。
test('チャット欄の画像：場所と名前だけを退避し、読み込み直しのあと1回だけ取り出せる。見本はサーバーから鍵付きで読む', () => {
  const store = fakeStore()
  const mac = { path: '/S/Note Dock/vaults/x/chat-images/1800000000000-0a1b2c3d.png', name: '画面.png', preview: 'data:image/png;base64,AAAA' }
  const win = { path: 'C:\\S\\chat-images\\1800000000001-0a1b2c3e.jpg', name: 'b.jpg', preview: 'data:,' }
  assert.deepEqual(takeChatImages(store), [])
  keepChatImages(store, [mac, win])
  assert.ok(!store.getItem('notedock-chat-draft-images').includes('data:'), '画像の中身は覚えない')
  setFileKey('KEY')
  try {
    assert.deepEqual(takeChatImages(store), [
      { path: mac.path, name: '画面.png', preview: '/api/chat-image?file=1800000000000-0a1b2c3d.png&k=KEY' },
      { path: win.path, name: 'b.jpg', preview: '/api/chat-image?file=1800000000001-0a1b2c3e.jpg&k=KEY' },
    ])
  } finally {
    setFileKey('')
  }
  assert.deepEqual(takeChatImages(store), [], '2回は戻さない')
  keepChatImages(store, [mac])
  keepChatImages(store, [])
  assert.deepEqual(takeChatImages(store), [], '外してから読み込み直したら、前の画像を戻さない')
  // 文と札の退避（前の版の画面も読む名前）は変えない。
  keepChatDraft(store, '文', [{ path: 'a.md' }])
  keepChatImages(store, [mac])
  assert.equal(takeChatDraft(store), '文')
  assert.deepEqual(takeChatDraftChips(store), [{ path: 'a.md' }])
})

test('チャット欄の画像：決まった形でない名前と、読めない中身は捨てる', () => {
  const good = '/S/chat-images/1800000000000-0a1b2c3d.webp'
  for (const bad of ['', '{', 'null', '3', '{"path":"x"}']) {
    const store = fakeStore()
    store.setItem('notedock-chat-draft-images', bad)
    assert.deepEqual(takeChatImages(store), [], bad)
  }
  const some = fakeStore()
  const paths = ['/etc/passwd', '/S/chat-images/a.png', `${good}/../x`, `${good}.html`, '/S/1800000000000-0A1B2C3D.png', '/S/1800000000000-0a1b2c3d.svg', 5, null, good]
  some.setItem('notedock-chat-draft-images', JSON.stringify([null, 1, ...paths.map((path) => ({ path, name: 7 }))]))
  assert.deepEqual(takeChatImages(some), [{ path: good, name: '1800000000000-0a1b2c3d.webp', preview: '/api/chat-image?file=1800000000000-0a1b2c3d.webp' }])
  const broken = { getItem() { throw new Error('x') }, setItem() { throw new Error('x') }, removeItem() { throw new Error('x') } }
  keepChatImages(broken, [{ path: good, name: 'a' }])
  assert.deepEqual(takeChatImages(broken), [])
  assert.deepEqual(takeChatImages(undefined), [])
})

test('チャット欄の書きかけ：言語と版の読み込み直しの前に退避し、チャット欄を組むときに戻す（main.mjs のソース）', () => {
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  const watches = [...main.matchAll(/(versionWatch|languageWatch) = createVersionWatch\(\{[\s\S]*?\n  \}\)/g)]
  assert.equal(watches.length, 2)
  for (const [body, name] of watches) assert.match(body, /reload: reloadKeepingChat,/, name)
  const keep = main.slice(main.indexOf('function reloadKeepingChat()'), main.indexOf('\n}\n', main.indexOf('function reloadKeepingChat()')))
  assert.match(keep, /keepChatDraft\(sessionStore, \$\('chat-input'\)\.value, pinnedChips\(\)\)[\s\S]*location\.reload\(\)/)
  const box = main.slice(main.indexOf('function setupChatBox()'), main.indexOf('\nfunction ', main.indexOf('function setupChatBox()') + 10))
  assert.match(box, /const draft = takeChatDraft\(sessionStore\)\n  if \(draft && !input\.value\) \{\n    input\.value = draft\n    sizeInput\(\)/)
  // 退避するのも戻すのも、@ で選んだ札（pinned）だけ。
  assert.match(box, /let pinned = takeChatDraftChips\(sessionStore\)/)
  assert.match(box, /pinnedChips = \(\) => pinned/)
  // 画像は、見本を読む鍵（setFileKey）が届いてから戻す。
  assert.match(keep, /keepChatImages\(sessionStore, chatImages\(\)\)\n  location\.reload\(\)/)
  assert.match(box, /chatImages = \(\) => images\n/)
  assert.match(main, /setFileKey\(health\.fileKey\)\n  if \(PANE !== 'right'\) restoreChatImages\(\)/)
})
