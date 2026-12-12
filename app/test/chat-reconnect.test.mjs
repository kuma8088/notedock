import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

import { createLogTurns, GONE_WAIT_MS, RESUME_WAIT_MS, reconnectPlan, waitingForPartner } from '../src/chat-reconnect.mjs'

const one = [{ id: 'a'.repeat(32), name: 'my-project' }]
const two = [...one, { id: 'b'.repeat(32), name: 'other-project' }]

test('つながっていない（none）とき、チャットが1つなら押さずにつなぐ。2つ以上なら一覧', () => {
  assert.deepEqual(reconnectPlan({ partner: 'none', chats: one }), { auto: one[0].id, list: [], waiting: false })
  assert.deepEqual(reconnectPlan({ partner: 'none', chats: two }).list, two)
  assert.equal(reconnectPlan({ partner: 'none', chats: two }).auto, null)
  // 押さずにつなごうとして失敗した番号は、もう押さずには試さず、一覧に出す。
  assert.deepEqual(reconnectPlan({ partner: 'none', chats: one, tried: new Set([one[0].id]) }), { auto: null, list: one, waiting: false })
})

test('つながっていたチャットが終わった（closed）ときは、none と同じく押さずにつなぐ', () => {
  assert.equal(reconnectPlan({ partner: 'gone', closed: true, goneMs: 0, chats: one }).auto, one[0].id)
})

test('印が古いだけ（gone）のときは、元のチャットが戻るのを待ち、戻らなければ一覧を出す。押さずにはつながない', () => {
  assert.deepEqual(reconnectPlan({ partner: 'gone', goneMs: GONE_WAIT_MS - 1, chats: one }), { auto: null, list: [], waiting: true })
  assert.deepEqual(reconnectPlan({ partner: 'gone', goneMs: GONE_WAIT_MS, chats: one }), { auto: null, list: one, waiting: false })
  // 戻ったら（live）、何もしない。
  assert.deepEqual(reconnectPlan({ partner: 'live', chats: one }), { auto: null, list: [], waiting: false })
})

test('スリープのあと（ページが止まっていて動き出した直後）は、印が古くても RESUME_WAIT_MS 待つ。終わったチャットは待たない', () => {
  const now = 5_000_000
  const old = { partner: 'gone', goneMs: 3_600_000, now }
  assert.equal(waitingForPartner(old), false)
  assert.equal(waitingForPartner({ ...old, resumedAt: now - RESUME_WAIT_MS + 1 }), true)
  assert.equal(waitingForPartner({ ...old, resumedAt: now - RESUME_WAIT_MS }), false)
  assert.equal(waitingForPartner({ ...old, resumedAt: now, closed: true }), false)
  assert.equal(reconnectPlan({ ...old, resumedAt: now - 1, chats: one }).waiting, true)
})

// つなぐチャットを替えたあとに、前のチャットの会話が遅れて届いても使わない（0.1.18）。
test('会話の読み取りの番：あとから頼んだ分があるとき、頼んだあとにつなぐ相手が替わったときは、届いた会話を使わない', () => {
  let link = 'A'
  const turns = createLogTurns(() => link)
  const first = turns.start()
  assert.equal(first.fresh(), true)
  const second = turns.start()
  assert.equal(first.fresh(), false, '遅れて届いた古い応答')
  assert.equal(second.fresh(), true)
  assert.equal(second.switched, false)
  link = 'B'
  assert.equal(second.fresh(), false, '替わったあと、まだ読み直していないうちに届いた前の相手の分')
  const third = turns.start()
  assert.equal(third.switched, true, '相手が替わって初めての読み取り')
  assert.equal(second.fresh(), false)
  assert.equal(third.fresh(), true)
  assert.equal(turns.start().switched, false)
})

test('会話の表示：つなぎ替えたら、すぐ新しい相手の会話を読み、前の会話・コマンド・見出しを消す（main.mjs のソース）', () => {
  const main = fs.readFileSync(new URL('../src/main.mjs', import.meta.url), 'utf8')
  const connect = main.slice(main.indexOf('const connectTo = async'), main.indexOf('const drawPicker ='))
  assert.match(connect, /rememberChatLink\(sessionStore, cred\)\n    refreshLog\(\)/)
  const read = main.slice(main.indexOf('const refreshLog = async'), main.indexOf('\n  refreshLog()\n', main.indexOf('const refreshLog = async')))
  assert.match(read, /if \(turn\.switched\) clearLog\(\)/)
  assert.match(read, /if \(!data \|\| !turn\.fresh\(\)\) return/)
  const clear = main.slice(main.indexOf('const clearLog = () =>'), main.indexOf('const refreshLog = async'))
  for (const line of ['commands = []', 'working = 0', 'renderLog([])', 'logStamp = -1']) assert.ok(clear.includes(line), line)
  // 開いた直後に頼んだ返事も、つなぎ替えたあとに届いたら使わない。
  assert.match(main, /const firstLink = chatLink\n  request\('\/api\/chat-reply'\)\n    \.then\(\(\{ data \}\) => \{\n      if \(waiting \|\| !data \|\| firstLink !== chatLink\) return/)
})
