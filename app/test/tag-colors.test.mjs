import assert from 'node:assert/strict'
import { test } from 'node:test'

import { TAG_COLORS, checkTagColors, isTagColor, sameTagColors, tagColorName, tagColorOf, tagColorTable, tagColorTableOf, withTagColor } from '../src/tag-colors.mjs'

test('色は今のハイライトと同じ6色だけ', () => {
  assert.deepEqual(TAG_COLORS, ['red', 'orange', 'yellow', 'green', 'blue', 'purple'])
  for (const c of TAG_COLORS) assert.equal(isTagColor(c), true)
  for (const bad of ['pink', 'Red', '', null, undefined, 1, '#ff0000', 'constructor', '__proto__']) assert.equal(isTagColor(bad), false, String(bad))
})

test('tagColorTable：tagKey で引く。入れ子のタグには親の色を引き継がない。6色にない色・空の名前は捨てる', () => {
  const table = tagColorTable({ 仕事: 'red', Reading: 'blue', 'x/y': 'green', bad: 'pink', '': 'red', '#': 'red' })
  assert.equal(tagColorOf(table, '#仕事'), 'red')
  assert.equal(tagColorOf(table, '仕事/会議'), null)
  assert.equal(tagColorOf(table, '#reading'), 'blue')
  assert.equal(tagColorOf(table, 'READING'), 'blue')
  assert.equal(tagColorOf(table, 'x/y'), 'green')
  assert.equal(tagColorOf(table, 'x'), null)
  assert.equal(tagColorOf(table, 'bad'), null)
  assert.equal(table.size, 3)
  // 濁点の持ち方（NFD と NFC）は同じタグ。
  assert.equal(tagColorOf(tagColorTable({ ['が'.normalize('NFD')]: 'purple' }), 'が'.normalize('NFC')), 'purple')
  // Object の持ち物の名前のタグも、ふつうのタグとして引く（素のオブジェクトで引かない）。
  assert.equal(tagColorOf(table, 'constructor'), null)
  assert.equal(tagColorOf(table, '__proto__'), null)
  assert.equal(tagColorOf(tagColorTable(JSON.parse('{"__proto__":"red","constructor":"blue"}')), '__proto__'), 'red')
  // 同じキーが2つあれば先のほう。
  assert.equal(tagColorOf(tagColorTable({ Work: 'red', work: 'blue' }), 'work'), 'red')
  for (const bad of [null, undefined, 'x', [], ['red']]) assert.equal(tagColorTable(bad).size, 0)
  assert.equal(tagColorOf(null, 'a'), null)
})

test('tagColorTableOf：settings の tags.colors から作る', () => {
  assert.equal(tagColorOf(tagColorTableOf({ tags: { colors: { a: 'red' } } }), 'a'), 'red')
  for (const bad of [null, {}, { tags: 'x' }, { tags: { colors: [] } }]) assert.equal(tagColorTableOf(bad).size, 0)
})

test('sameTagColors：中身が同じなら true', () => {
  assert.equal(sameTagColors(tagColorTable({ a: 'red', b: 'blue' }), tagColorTable({ B: 'blue', a: 'red' })), true)
  assert.equal(sameTagColors(tagColorTable({ a: 'red' }), tagColorTable({ a: 'blue' })), false)
  assert.equal(sameTagColors(tagColorTable({ a: 'red' }), tagColorTable({ a: 'red', b: 'red' })), false)
  assert.equal(sameTagColors(null, tagColorTable({})), false)
  assert.equal(sameTagColors(null, null), true)
})

test('checkTagColors：オブジェクトでない・知らない色・空の名前は誤り。同じタグが2つあるのは誤りにしない', () => {
  const run = (v) => {
    const errors = []
    checkTagColors(v, errors)
    return errors
  }
  assert.deepEqual(run(undefined), [])
  assert.deepEqual(run({}), [])
  assert.deepEqual(run({ 仕事: 'red', Work: 'blue', work: 'green' }), [])
  for (const bad of [null, 'red', [], ['red'], 3]) assert.deepEqual(run(bad), ['tags.colorsがオブジェクトではありません'], JSON.stringify(bad))
  assert.equal(run({ 仕事: 'pink' }).length, 1)
  assert.match(run({ 仕事: 'pink' })[0], /仕事.*pink/)
  assert.equal(run({ a: null, b: 1, c: 'RED' }).length, 3)
  assert.equal(run({ '': 'red' }).length, 1)
})

test('withTagColor：1つのタグだけ変える。同じタグの別の書き方はまとめて消す。null で消す', () => {
  assert.deepEqual(withTagColor({ a: 'red', b: 'blue' }, 'a', 'green'), { b: 'blue', a: 'green' })
  assert.deepEqual(withTagColor({ Work: 'red', work: 'blue', b: 'blue' }, 'WORK', 'green'), { b: 'blue', WORK: 'green' })
  assert.deepEqual(withTagColor({ a: 'red', b: 'blue' }, 'a', null), { b: 'blue' })
  assert.deepEqual(withTagColor({ '仕事': 'red' }, '仕事/会議', 'blue'), { '仕事': 'red', '仕事/会議': 'blue' })
  assert.deepEqual(withTagColor(undefined, 'a', 'red'), { a: 'red' })
  const proto = withTagColor({}, '__proto__', 'red')
  assert.deepEqual(Object.keys(proto), ['__proto__'])
  assert.equal(JSON.parse(JSON.stringify(proto)).__proto__, 'red')
})

test('tagColorName：頭の # を外し、NFC にそろえる。使えない名前は null', () => {
  assert.equal(tagColorName('#仕事'), '仕事')
  assert.equal(tagColorName(' 仕事 '), '仕事')
  assert.equal(tagColorName('が'.normalize('NFD')), 'が'.normalize('NFC'))
  for (const bad of ['', '#', '  ', null, 3, {}, 'a'.repeat(1001)]) assert.equal(tagColorName(bad), null, String(bad))
})
