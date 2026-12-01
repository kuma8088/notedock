import assert from 'node:assert/strict'
import { test } from 'node:test'

import { oneRow } from '../src/bar-fit.mjs'

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height })

test('上の段が1段か：高さの違う部品が縦の中央でそろって並んでいれば1段', () => {
  // ボタン（26px）、ノートの場所（17px）、状態の表示（15px）が、縦の中央 19px でそろう。
  assert.equal(oneRow([rect(12, 6, 26, 26), rect(50, 10.5, 200, 17), rect(260, 11.5, 40, 15), rect(860, 6, 26, 26)]), true)
})

test('上の段が1段か：2段目に回った部品があれば1段ではない', () => {
  assert.equal(oneRow([rect(12, 6, 26, 26), rect(50, 10.5, 200, 17), rect(12, 40, 58, 26), rect(80, 40, 26, 26)]), false)
  // 背の低い部品だけが2段目に回ったときも見分ける。
  assert.equal(oneRow([rect(12, 6, 26, 26), rect(860, 6, 26, 26), rect(12, 45.5, 40, 15)]), false)
})

test('上の段が1段か：見えていない部品（幅か高さが0）は数えない。部品がなければ1段', () => {
  assert.equal(oneRow([rect(12, 6, 26, 26), rect(0, 0, 0, 0), rect(0, 80, 0, 20)]), true)
  assert.equal(oneRow([]), true)
})
