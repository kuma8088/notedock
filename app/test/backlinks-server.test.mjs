import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { createApp } from '../server/app.mjs'
import { createBacklinkIndex, refNameOf } from '../server/backlinks.mjs'
import { createNoteMemo } from '../server/note-memo.mjs'
import { scanVault } from '../server/paths.mjs'

function makeRoot() {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'backlinks-root-')))
}
function put(root, rel, content) {
  const full = path.join(root, rel)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
  return full
}
const task = (title, extra = '') => `---\ntitle: ${title}\ntype: task\nstatus: 未着手\n${extra}---\n`

// 試験用の索引。notes() はそのつどたどり直す（app.mjs の10秒の控えは、ここでは使わない）。
function indexOf(root, options = {}) {
  const scan = options.scan ?? {}
  return createBacklinkIndex(root, { notes: () => scanVault(root, scan), ...options })
}
const linked = async (index, target) => (await index.query(target)).notes

test('[[a]]・[[Tasks/a|→タスク]]・[x](../Tasks/a.md) のどれもリンクとして数える', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A'))
  put(root, 'Tasks/near.md', '同じフォルダーから [[a]]\n')
  put(root, 'Daily/wiki.md', '- [ ] 買う [[Tasks/a|→タスク]]\n')
  put(root, 'Daily/md.md', '- [ ] 買う [→タスク](../Tasks/a.md)\n')
  put(root, 'Daily/root.md', '- [ ] 根から [x](/Tasks/a.md)\n')
  put(root, 'Daily/noext.md', '- [ ] 拡張子なし [x](../Tasks/a)\n')
  put(root, 'Daily/none.md', '関係のないノート [[b]] [y](../Tasks/b.md)\n')
  const index = indexOf(root)
  assert.deepEqual(await linked(index, 'Tasks/a.md'), ['Daily/md.md', 'Daily/noext.md', 'Daily/root.md', 'Daily/wiki.md', 'Tasks/near.md'])
  assert.equal((await index.query('Tasks/a.md')).truncated, false)
})

test('プロパティの中・コードの中・行内コード・HTML のコメント・埋め込みのリンクは数えない', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A'))
  // サブタスクの parent: はプロパティなので、親へのリンクとして数えない。
  put(root, 'Tasks/sub.md', task('子', 'parent: "[[Tasks/a]]"\n'))
  put(root, 'Notes/goal.md', '---\ngoal: "[[Tasks/a]]"\n---\n本文\n')
  put(root, 'Notes/code.md', '```\n[[Tasks/a]]\n```\n')
  put(root, 'Notes/inline.md', '行内 `[[Tasks/a]]` と `[x](../Tasks/a.md)`\n')
  put(root, 'Notes/comment.md', '<!-- [[Tasks/a]] -->\n')
  put(root, 'Notes/embed.md', '![[Tasks/a]]\n![x](../Tasks/a.md)\n')
  put(root, 'Notes/real.md', '本文で [[Tasks/a]]\n')
  assert.deepEqual(await linked(indexOf(root), 'Tasks/a.md'), ['Notes/real.md'])
})

test('自分自身へのリンクは返さない', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A') + '自分へ [[a]] [x](a.md) [[#見出し]]\n')
  put(root, 'Notes/n.md', '[[Tasks/a]]\n')
  assert.deepEqual(await linked(indexOf(root), 'Tasks/a.md'), ['Notes/n.md'])
})

test('同じ名前のノートが2つあるとき、名前だけのリンクは同じフォルダーを先に見る', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A'))
  put(root, 'Other/a.md', '別の a\n')
  put(root, 'Other/n.md', '同じフォルダーの [[a]]\n')
  put(root, 'Tasks/m.md', '同じフォルダーの [[a]]\n')
  put(root, 'Any/p.md', 'パス付き [[Tasks/a]]\n')
  const index = indexOf(root)
  assert.deepEqual(await linked(index, 'Tasks/a.md'), ['Any/p.md', 'Tasks/m.md'])
  assert.deepEqual(await linked(index, 'Other/a.md'), ['Other/n.md'])
})

test('ノートを書き換えたら読み直し、消したら外す。変わっていないノートは読み直さない', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A'))
  put(root, 'Notes/n.md', 'まだリンクなし\n')
  put(root, 'Notes/m.md', '[[Tasks/a]]\n')
  put(root, 'Notes/other.md', 'ほか\n')
  const index = indexOf(root)
  assert.deepEqual(await linked(index, 'Tasks/a.md'), ['Notes/m.md'])
  const first = index.reads()
  assert.equal(first, 4)
  assert.deepEqual(await linked(index, 'Tasks/a.md'), ['Notes/m.md'])
  assert.equal(index.reads(), first)
  put(root, 'Notes/n.md', '書き足した [[Tasks/a|→タスク]]\n')
  assert.deepEqual(await linked(index, 'Tasks/a.md'), ['Notes/m.md', 'Notes/n.md'])
  assert.equal(index.reads(), first + 1)
  fs.rmSync(path.join(root, 'Notes/m.md'))
  assert.deepEqual(await linked(index, 'Tasks/a.md'), ['Notes/n.md'])
})

test('一覧にあってもディスクから消えたノートは返さない（一覧は少し前のもの）', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A'))
  put(root, 'Notes/m.md', '[[Tasks/a]]\n')
  const listed = scanVault(root)
  const index = createBacklinkIndex(root, { notes: () => listed })
  assert.deepEqual(await linked(index, 'Tasks/a.md'), ['Notes/m.md'])
  fs.rmSync(path.join(root, 'Notes/m.md'))
  assert.deepEqual(await linked(index, 'Tasks/a.md'), [])
})

test('日本語の名前のタスクへの、% で包んだ Markdown のリンクと、%20 の入ったリンクも数える', async () => {
  const root = makeRoot()
  put(root, 'Tasks/2026-11-28-買い物.md', task('買い物'))
  put(root, 'Tasks/a b.md', task('空白'))
  put(root, 'Notes/jp.md', '[x](../Tasks/2026-11-28-%E8%B2%B7%E3%81%84%E7%89%A9.md)\n')
  put(root, 'Notes/plain.md', '[x](../Tasks/2026-11-28-買い物.md)\n')
  put(root, 'Notes/space.md', '[x](../Tasks/a%20b.md)\n')
  const index = indexOf(root)
  assert.deepEqual(await linked(index, 'Tasks/2026-11-28-買い物.md'), ['Notes/jp.md', 'Notes/plain.md'])
  assert.deepEqual(await linked(index, 'Tasks/a b.md'), ['Notes/space.md'])
})

test('濁点の持ち方（NFC と NFD）だけ違う名前でも、同じノートとして数える', async () => {
  const root = makeRoot()
  const nfc = 'バグ直し'.normalize('NFC')
  const nfd = 'バグ直し'.normalize('NFD')
  assert.notEqual(nfc, nfd)
  put(root, `Tasks/${nfd}.md`, task('バグ'))
  put(root, 'Notes/wiki.md', `[[Tasks/${nfc}]]\n`)
  put(root, 'Notes/md.md', `[x](../Tasks/${encodeURIComponent(nfc)}.md)\n`)
  put(root, `Notes/${nfd}メモ.md`, `[[${nfc}]]\n`)
  const index = indexOf(root)
  const got = (await linked(index, `Tasks/${nfc}.md`)).map((p) => p.normalize('NFC'))
  assert.deepEqual(got.sort(), ['Notes/md.md', `Notes/${nfc}メモ.md`, 'Notes/wiki.md'].sort())
  assert.deepEqual((await linked(index, `Tasks/${nfd}.md`)).map((p) => p.normalize('NFC')).sort(), got.sort())
})

test('大文字小文字だけ違う書き方のリンクも数える（解く側と同じ）', async () => {
  const root = makeRoot()
  put(root, 'Tasks/Abc.md', task('A'))
  put(root, 'Notes/n.md', '[[tasks/abc]]\n')
  assert.deepEqual(await linked(indexOf(root), 'Tasks/Abc.md'), ['Notes/n.md'])
})

test('W のあとの形：デイリーノートの ../../../Tasks/…、タスクのノートの 子.md、% で包んだ相対のリンクを数える', async () => {
  const root = makeRoot()
  put(root, 'Tasks/2026-11-29-買い物.md', task('買い物'))
  put(root, 'Tasks/2026-11-29-買い物 (急ぎ).md', task('急ぎ'))
  put(root, 'Tasks/2026-11-28-親.md', task('親') + '- [ ] 子 [→タスク](2026-11-29-子.md)\n')
  put(root, 'Tasks/2026-11-29-子.md', task('子', 'parent: "Tasks/2026-11-28-親.md"\n'))
  put(root, '90_Periodic/2026/Daily/2026-11-29.md', '- [ ] 買い物 [→タスク](../../../Tasks/2026-11-29-買い物.md)\n')
  put(root, '90_Periodic/2026/Weekly/2026-W48.md', '- [ ] 急ぎ [→タスク](../../../Tasks/2026-11-29-%E8%B2%B7%E3%81%84%E7%89%A9%20%28%E6%80%A5%E3%81%8E%29.md)\n')
  put(root, '90_Periodic/2026/Daily/2026-11-30.md', '- [ ] 急ぎ [→タスク](../../../Tasks/2026-11-29-買い物%20%28急ぎ%29.md)\n')
  put(root, 'メモ.md', '- [ ] 買い物 [→タスク](Tasks/2026-11-29-買い物.md)\n')
  const index = indexOf(root)
  assert.deepEqual(await linked(index, 'Tasks/2026-11-29-買い物.md'), ['90_Periodic/2026/Daily/2026-11-29.md', 'メモ.md'])
  assert.deepEqual(await linked(index, 'Tasks/2026-11-29-買い物 (急ぎ).md'), ['90_Periodic/2026/Daily/2026-11-30.md', '90_Periodic/2026/Weekly/2026-W48.md'])
  // サブタスクの行は、親のタスクのノートにある。子のプロパティの parent: は数えない。
  assert.deepEqual(await linked(index, 'Tasks/2026-11-29-子.md'), ['Tasks/2026-11-28-親.md'])
  assert.deepEqual(await linked(index, 'Tasks/2026-11-28-親.md'), [])
})

test('同じ文字のリンクでも、深さの違うノートにあって別の所を指すものは数えない', async () => {
  const root = makeRoot()
  put(root, 'Tasks/x.md', task('X'))
  put(root, 'Tasks/子.md', task('子'))
  const line = '- [ ] x [→タスク](../../../Tasks/x.md)\n'
  put(root, '90_Periodic/2026/Daily/2026-11-29.md', line)
  // 浅いノート：Vault の外を指すので、どこも指さない。
  put(root, '90_Periodic/2026/2026.md', line)
  put(root, '根.md', line)
  // 深いノート：10_Projects/Tasks/x.md を指す（ないノート）。
  put(root, '10_Projects/a/b/c/d.md', line)
  // サブタスクの行を Tasks/ の外へ写したもの：Notes/子.md を指す。
  put(root, 'Notes/写し.md', '- [ ] 子 [→タスク](子.md)\n')
  const index = indexOf(root)
  assert.deepEqual(await linked(index, 'Tasks/x.md'), ['90_Periodic/2026/Daily/2026-11-29.md'])
  assert.deepEqual(await linked(index, 'Tasks/子.md'), [])
})

test('リンクの名前の取り出し：% を戻し、.md を外し、NFC と小文字にそろえる。最後の区切りが空のものは比べずに残す', () => {
  assert.equal(refNameOf({ wiki: 'Tasks/A' }), 'a')
  assert.equal(refNameOf({ wiki: 'a.MD' }), 'a')
  assert.equal(refNameOf({ href: '../Tasks/a%20b.md#見出し' }), 'a b')
  assert.equal(refNameOf({ href: '../Tasks/%E8%B2%B7.md' }), '買')
  assert.equal(refNameOf({ href: '<../Tasks/x.md>' }), 'x')
  assert.equal(refNameOf({ href: 'Tasks/x.md/' }), null)
  assert.equal(refNameOf({ href: 'Tasks/x.md/.' }), null)
  assert.equal(refNameOf({ href: '%E0%A4%A' }), '%e0%a4%a')
})

test('最後の区切りが空のリンク（x.md/）も、解いて本当にそのノートなら数える', async () => {
  const root = makeRoot()
  put(root, 'Tasks/x.md', task('X'))
  put(root, 'Notes/n.md', '[y](../Tasks/x.md/)\n')
  assert.deepEqual(await linked(indexOf(root), 'Tasks/x.md'), ['Notes/n.md'])
})

test('ノートが多すぎて一覧が途中までなら truncated', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A'))
  for (let i = 0; i < 5; i++) put(root, `Notes/n${i}.md`, '[[Tasks/a]]\n')
  const full = await indexOf(root).query('Tasks/a.md')
  assert.equal(full.truncated, false)
  assert.equal(full.notes.length, 5)
  const part = await indexOf(root, { scan: { maxEntries: 4 } }).query('Tasks/a.md')
  assert.equal(part.truncated, true)
  assert.ok(part.notes.length < 5)
})

test('一覧にまだない、作ったばかりのタスクのノートへの名前だけのリンクも解く', async () => {
  const root = makeRoot()
  put(root, 'Notes/n.md', '[[新しい]]\n')
  const listed = scanVault(root)
  put(root, 'Tasks/新しい.md', task('新しい'))
  const index = createBacklinkIndex(root, { notes: () => listed })
  assert.deepEqual(await linked(index, 'Tasks/新しい.md'), ['Notes/n.md'])
})

test('作っている途中に2つ問い合わせても、読むのは1回', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A'))
  put(root, 'Tasks/b.md', task('B'))
  for (let i = 0; i < 30; i++) put(root, `Notes/n${i}.md`, i % 2 ? '[[Tasks/a]]\n' : '[[Tasks/b]]\n')
  const index = indexOf(root, { batch: 4 })
  const [a, b] = await Promise.all([index.query('Tasks/a.md'), index.query('Tasks/b.md')])
  assert.equal(a.notes.length, 15)
  assert.equal(b.notes.length, 15)
  assert.equal(index.reads(), 32)
})

test('読み直しは何件かずつで順番を譲り、途中で失敗しても次の問い合わせでやり直せる', async () => {
  const root = makeRoot()
  for (let i = 0; i < 10; i++) put(root, `n${i}.md`, '本文\n')
  let pauses = 0
  let fail = true
  const memo = createNoteMemo(root, {
    list: () => {
      if (fail) throw new Error('一覧が読めない')
      return scanVault(root)
    },
    extract: (text) => text.length,
    batch: 3,
    pause: async () => { pauses++ },
  })
  await assert.rejects(memo.refresh(), /一覧が読めない/)
  assert.equal(memo.busy(), false)
  fail = false
  const { entries } = await memo.refresh()
  assert.equal(entries.size, 10)
  assert.equal(pauses, 3)
  assert.equal(memo.reads(), 10)
  // 変わっていなければ、印を取るだけで読まない（statBatch ごとに譲る）。
  const quiet = createNoteMemo(root, { list: () => scanVault(root), extract: () => 1, batch: 100, statBatch: 4, pause: async () => { pauses++ } })
  pauses = 0
  await quiet.refresh()
  assert.equal(pauses, 2)
})

test('既定の待ち（setTimeout）で、読んでいる途中にほかの処理へ順番を譲る', async () => {
  const root = makeRoot()
  put(root, 'Tasks/a.md', task('A'))
  for (let i = 0; i < 10; i++) put(root, `Notes/n${i}.md`, '[[Tasks/a]]\n')
  const index = indexOf(root, { batch: 2 })
  const order = []
  const done = index.query('Tasks/a.md').then(() => order.push('done'))
  setTimeout(() => order.push('other'), 0)
  await done
  assert.deepEqual(order, ['other', 'done'])
})

test('読み直しの途中に来た問い合わせには、終わったあとにもう1回だけ読み直してから答える（途中で保存したノートも入る）', async () => {
  const root = makeRoot()
  for (let i = 0; i < 6; i++) put(root, `n${i}.md`, 'まえ\n')
  let lists = 0
  let gate = null
  let arrive = null
  const arrived = new Promise((resolve) => { arrive = resolve })
  const memo = createNoteMemo(root, {
    list: () => {
      lists++
      return scanVault(root)
    },
    extract: (text) => text.trim(),
    batch: 2,
    pause: async () => {
      arrive()
      if (gate) await gate.promise
    },
  })
  let release
  gate = { promise: new Promise((resolve) => { release = resolve }) }
  const first = memo.refresh()
  await arrived
  // 読み終わったノート（n0）を書き換えてから、問い合わせを3つ送る。
  put(root, 'n0.md', 'あとで書いた\n')
  const later = [memo.refresh(), memo.refresh(), memo.refresh()]
  assert.equal(later[0], later[1])
  assert.equal(later[1], later[2])
  gate = null
  release()
  const before = await first
  assert.equal(before.entries.get('n0.md'), 'まえ')
  const answers = await Promise.all(later)
  for (const answer of answers) assert.equal(answer.entries.get('n0.md'), 'あとで書いた')
  assert.equal(lists, 2)
  assert.equal(memo.busy(), false)
  // 待っていない問い合わせは、すぐ1回だけ読み直す。
  await memo.refresh()
  assert.equal(lists, 3)
})

test('読み直しの途中に来た問い合わせは、先の読み直しが失敗しても、あとの読み直しの答えを受け取る', async () => {
  const root = makeRoot()
  for (let i = 0; i < 4; i++) put(root, `n${i}.md`, '本文\n')
  // 失敗させるのは1回目の読み直しだけ。
  let runs = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  let arrive
  const arrived = new Promise((resolve) => { arrive = resolve })
  const memo = createNoteMemo(root, {
    list: () => {
      runs++
      return scanVault(root)
    },
    extract: (text, rel) => {
      if (runs === 1 && rel === 'n3.md') throw new Error('読めない')
      return text.length
    },
    batch: 1,
    pause: async () => {
      arrive()
      await gate
    },
  })
  const first = memo.refresh()
  await arrived
  const second = memo.refresh()
  const failed = assert.rejects(first, /読めない/)
  release()
  await failed
  const { entries } = await second
  assert.equal(entries.size, 4)
  assert.equal(runs, 2)
})

// ---- サーバー：読み直しの途中にも、ほかの問い合わせが返る ----

test('GET /api/backlinks：初めての読み込みと、たくさん変わったあとの読み直しの途中にも、ほかの問い合わせが返る', { timeout: 10_000 }, async () => {
  const root = makeRoot()
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backlinks-state-'))
  put(root, 'Tasks/a.md', task('A'))
  for (let i = 0; i < 20; i++) put(root, `Notes/n${String(i).padStart(2, '0')}.md`, i < 5 ? '[[Tasks/a]]\n' : '本文\n')
  // 待ちを外から止める。止めている間に、ほかの問い合わせを送る。
  let gate = null
  let reached = null
  const hold = () => {
    let release
    const opened = new Promise((resolve) => { release = resolve })
    let arrive
    const arrived = new Promise((resolve) => { arrive = resolve })
    gate = opened
    reached = arrive
    return { release, arrived }
  }
  const pause = async () => {
    reached?.()
    if (gate) await gate
  }
  const app = createApp({ root, backupDir: stateDir, stateDir, vaultDir: path.join(stateDir, 'vault'), noToken: true, backlinkOptions: { batch: 3, pause } })
  const server = await app.listen(0)
  const base = `http://127.0.0.1:${server.address().port}`
  let held = null
  try {
    const check = async (expected) => {
      held = hold()
      let settled = false
      const pending = fetch(`${base}/api/backlinks?path=${encodeURIComponent('Tasks/a.md')}`).then(async (res) => {
        settled = true
        return { status: res.status, json: await res.json() }
      })
      await held.arrived
      const other = await fetch(`${base}/api/note?path=${encodeURIComponent('Notes/n00.md')}`)
      assert.equal(other.status, 200)
      const tasks = await fetch(`${base}/api/tasks`)
      assert.equal(tasks.status, 200)
      assert.equal(settled, false)
      held.release()
      gate = null
      const done = await pending
      assert.equal(done.status, 200)
      assert.deepEqual(done.json, { notes: expected, truncated: false })
    }
    await check(['Notes/n00.md', 'Notes/n01.md', 'Notes/n02.md', 'Notes/n03.md', 'Notes/n04.md'])
    // たくさんのノートを書き換えたあと（同期のアプリや git のあと）。
    for (let i = 0; i < 20; i++) put(root, `Notes/n${String(i).padStart(2, '0')}.md`, i >= 15 ? '書き換えた [[Tasks/a|→タスク]]\n' : '書き換えた本文\n')
    await check(['Notes/n15.md', 'Notes/n16.md', 'Notes/n17.md', 'Notes/n18.md', 'Notes/n19.md'])
  } finally {
    held?.release()
    gate = null
    await new Promise((r) => {
      server.closeAllConnections()
      server.close(r)
    })
  }
})
