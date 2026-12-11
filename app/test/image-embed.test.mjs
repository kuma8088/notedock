// ![[画像.png]] を画像として出す（0.1.11）。読み取り、名前からの解決、編集の表示の部品、サーバーの画像の一覧。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState } from '@codemirror/state'

import { imageEmbedOf } from '../src/links.mjs'
import { noteMarkdown } from '../src/markdown-ext.mjs'
import { noteContext, previewField } from '../src/preview.mjs'
import { ImageWidget, renderInline } from '../src/widgets.mjs'
import { scanVault } from '../server/paths.mjs'
import { makeTempDir } from './tmp.mjs'
import { parsed } from './parsed.mjs'

const ASSETS = new Set([
  'attachments/diagram.png',
  'notes/diagram.png',
  'notes/pics/only.JPG',
  'hidden-list/secret.png',
  'attachments/Pasted image 20261209101500.png',
  'attachments/図 1 (案).png',
])

function make(doc, { cursor = doc.length, path = 'notes/a.md', assets = ASSETS } = {}) {
  return parsed(EditorState.create({
    doc,
    selection: EditorSelection.cursor(cursor),
    extensions: [noteMarkdown(), noteContext.of({ path, known: new Set(), assets }), previewField],
  }))
}

function nodes(state, name) {
  const found = []
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name === name) found.push(state.doc.sliceString(node.from, node.to))
    },
  })
  return found
}

function images(state) {
  const found = []
  state.field(previewField).deco.between(0, state.doc.length, (from, to, deco) => {
    if (deco.spec.widget instanceof ImageWidget) found.push(deco.spec.widget)
  })
  return found
}

test('読み取り：画像の拡張子の ![[ ]] だけを ImageEmbed にする', () => {
  const state = make('a ![[diagram.png]] b ![[x.PNG|200]] ![[e.jpg#outline|100]] ![[ノート]] ![[資料.pdf]] [[diagram.png]]\n\n`![[c.png]]`\n')
  assert.deepEqual(nodes(state, 'ImageEmbed'), ['![[diagram.png]]', '![[x.PNG|200]]', '![[e.jpg#outline|100]]'])
  // ノートの埋め込みは NoteEmbed（0.1.15。note-embed.test.mjs）。
  assert.equal(nodes(state, 'Image').length, 0)
  assert.deepEqual(nodes(state, 'NoteEmbed'), ['![[ノート]]', '![[資料.pdf]]'])
  assert.deepEqual(nodes(state, 'WikiLink'), ['[[diagram.png]]'])
})

test('読み取り：閉じていない・改行をまたぐ・中に [ がある ![[ ]] は読まない', () => {
  for (const doc of ['![[a.png]', '![[a.png\n]]', '![[a[1].png]]', '![[ ]]', '![[|200]]']) {
    assert.deepEqual(nodes(make(doc), 'ImageEmbed'), [], doc)
  }
})

test('解決：同じ名前が2つあれば、開いているノートと同じフォルダーを選ぶ', () => {
  assert.equal(imageEmbedOf('diagram.png', { path: 'notes/a.md', assets: ASSETS }).href, '/notes/diagram.png')
  assert.equal(imageEmbedOf('diagram.png', { path: 'Home.md', assets: ASSETS }).href, '/attachments/diagram.png', '同じフォルダーになければ短いパス、名前順')
  assert.equal(imageEmbedOf('attachments/diagram.png', { path: 'notes/a.md', assets: ASSETS }).href, '/attachments/diagram.png', 'パス付きは一番上から')
})

test('解決：Vault のどこにあっても名前で見つける。大文字小文字は区別しない', () => {
  const found = imageEmbedOf('only.jpg', { path: 'Home.md', assets: ASSETS })
  assert.equal(found.href, '/notes/pics/only.JPG')
  assert.equal(found.missing, false)
  assert.equal(imageEmbedOf('secret.png', { path: 'Home.md', assets: ASSETS }).href, '/hidden-list/secret.png')
})

test('解決：名前の空白や ( ) は、リンクの形に直してから渡す。# のあとは名前に入れない（Obsidian の ![[画像.jpg#outline|100]]）', () => {
  const ctx = { path: 'Home.md', assets: ASSETS }
  assert.equal(imageEmbedOf('Pasted image 20261209101500.png', ctx).href, '/attachments/Pasted%20image%2020261209101500.png')
  assert.equal(imageEmbedOf('図 1 (案).png', ctx).href, '/attachments/図%201%20%28案%29.png')
  const outline = imageEmbedOf('only.jpg#outline|100', ctx)
  assert.deepEqual([outline.href, outline.width], ['/notes/pics/only.JPG', 100])
})

test('解決：見つからないときは missing と書いてある名前', () => {
  const embed = imageEmbedOf('ない.png', { path: 'notes/a.md', assets: ASSETS })
  assert.equal(embed.missing, true)
  assert.equal(embed.name, 'ない.png')
  assert.equal(imageEmbedOf('../../x.png', { path: 'a.md', assets: ASSETS }).missing, true, 'Vault の外')
})

test('幅：|200 は幅、|200x100 は幅と高さ、数字でなければ代わりの文字', () => {
  const ctx = { path: 'Home.md', assets: ASSETS }
  assert.deepEqual([imageEmbedOf('only.jpg|200', ctx).width, imageEmbedOf('only.jpg|200', ctx).height], [200, null])
  assert.deepEqual([imageEmbedOf('only.jpg|200x100', ctx).width, imageEmbedOf('only.jpg|200x100', ctx).height], [200, 100])
  assert.deepEqual([imageEmbedOf('only.jpg\\|320', ctx).width, imageEmbedOf('only.jpg\\|320', ctx).alt], [320, 'only.jpg'], '表のマスの書き方')
  const alias = imageEmbedOf('only.jpg|設計の図', ctx)
  assert.deepEqual([alias.width, alias.alt, alias.href], [null, '設計の図', '/notes/pics/only.JPG'])
})

test('編集の表示：カーソルがなければ画像の部品、あれば文字のまま', () => {
  const doc = 'x ![[diagram.png|200]] y\n\n![[ない.png]]\n'
  const shown = images(make(doc, { cursor: doc.length }))
  assert.equal(shown.length, 2)
  assert.deepEqual([shown[0].href, shown[0].size.width, shown[0].size.missing], ['/notes/diagram.png', 200, false])
  assert.equal(shown[1].size.missing, true)
  assert.equal(images(make(doc, { cursor: 5 })).length, 1, 'カーソルのある方は文字のまま')
})

test('編集の表示：画像の一覧が変わると、同じ書き方でも部品を作り直す', () => {
  const before = images(make('![[new.png]]\n'))[0]
  const after = images(make('![[new.png]]\n', { assets: new Set([...ASSETS, 'attachments/new.png']) }))[0]
  assert.equal(before.size.missing, true)
  assert.equal(after.size.missing, false)
  assert.equal(after.eq(before), false)
  const wider = images(make('![[diagram.png|300]]\n'))[0]
  assert.equal(wider.eq(images(make('![[diagram.png|200]]\n'))[0]), false, '幅が違えば作り直す')
})

test('サーバー：scanVault の assets。unlisted の中も入れ、隠すものと画像でないものは入れない', () => {
  const root = fs.realpathSync(makeTempDir('embed-'))
  const put = (rel) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), '')
  }
  for (const rel of ['a.md', 'attachments/x.png', 'Attachments2/y.JPEG', 'quiet/z.webp', 'quiet/n.md', 'a/doc.pdf', 'a/b.txt', '.obsidian/icon.png', 'hide/h.png', 'a/secret.png']) put(rel)
  const result = scanVault(root, { unlisted: new Set(['Quiet']), isHidden: (full) => full.endsWith(`${path.sep}hide`) || full.endsWith(`${path.sep}secret.png`) })
  assert.deepEqual(result.assets, ['Attachments2/y.JPEG', 'attachments/x.png', 'quiet/z.webp'])
  assert.deepEqual(result.notes, ['a.md'])
})

test('サーバー：画像は件数に入れず、多くても truncated にしない。集めるのは maxEntries 件まで', () => {
  const root = fs.realpathSync(makeTempDir('embed-'))
  fs.writeFileSync(path.join(root, 'a.md'), '')
  for (let i = 0; i < 8; i++) fs.writeFileSync(path.join(root, `p${i}.png`), '')
  const result = scanVault(root, { maxEntries: 5 })
  assert.equal(result.truncated, false)
  assert.deepEqual(result.known, ['a.md'])
  assert.equal(result.assets.length, 5)
})

// 画面の要素の代わり。renderInline（表のマスと callout の題）と、画像の部品が作るものを見る。
class FakeElement {
  constructor(tag) {
    this.tag = tag
    this.attrs = {}
    this.children = []
    this.style = {}
  }
  setAttribute(key, value) {
    this.attrs[key] = String(value)
  }
  append(...items) {
    this.children.push(...items)
  }
  replaceChildren(...items) {
    this.children = items
  }
  addEventListener() {}
  get textContent() {
    return this.children.map((child) => (typeof child === 'string' ? child : child.textContent)).join('')
  }
}

function withFakeDocument(run) {
  const saved = globalThis.document
  globalThis.document = { createElement: (tag) => new FakeElement(tag) }
  try {
    return run()
  } finally {
    globalThis.document = saved
  }
}

test('表のマス：![[画像.jpg\\|320]] は幅つきの画像、見つからない名前は案内、ノートの埋め込みはリンク（0.1.15）', () => {
  withFakeDocument(() => {
    const parts = renderInline('![[only.jpg\\|320]] / ![[ない.png]] / ![[ノート]]', { path: 'Home.md', assets: ASSETS })
    const [image, , missing, ...rest] = parts
    const img = image.children[0]
    assert.equal(img.tag, 'img')
    assert.equal(img.attrs.width, '320')
    assert.match(img.attrs.src, /^\/api\/file\?path=notes%2Fpics%2Fonly\.JPG/)
    assert.equal(missing.textContent, '画像を開けません: ない.png')
    assert.equal(rest[0], ' / ')
    assert.deepEqual([rest[1].tag, rest[1].attrs['data-href'], rest[1].textContent], ['a', '/ノート.md', 'ノート'], 'ノートの埋め込みは [[ノート]] と同じリンク')
  })
})

test('部品：|200x100 は幅と高さを付け、縦横の比を保って枠に収める', () => {
  withFakeDocument(() => {
    const widget = images(make('![[diagram.png|200x100]]\n'))[0]
    const img = widget.toDOM({ requestMeasure() {} }).children[0]
    assert.deepEqual([img.attrs.width, img.attrs.height, img.style.height, img.style.objectFit], ['200', '100', '100px', 'contain'])
    const plain = images(make('![[diagram.png|200]]\n'))[0].toDOM({ requestMeasure() {} }).children[0]
    assert.deepEqual([plain.attrs.width, plain.attrs.height, plain.style.height], ['200', undefined, undefined], '幅だけなら高さは付けない')
  })
})
