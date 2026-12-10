// Vault で使われているタグの索引（GET /api/tags。# の補完とタグの欄が使う）。見積もりの設計18の案a。
// ノートだけを正本にして、サーバーのメモリーに索引を持つ。別のファイルは作らない。
// ノートごとに取り出したタグを覚え、変わったノートだけ読み直す（note-memo.mjs。リンクの索引とは別に覚える）。
// 読むノートは、ファイルの一覧（notes() の notes）と同じ。隠しファイル（isHidden）と、一覧に出さないフォルダー（unlisted）の中の
// ノートは入れない（設計19）。known は unlisted の中のノートも入るので使わない。
// 初めに全部のノートを読むのは重いので、少しずつ読んで合間にほかの返事をはさむ（note-memo.mjs）。問い合わせは、読み直しを
// waitMs まで待ち、終わらなければ読めた分だけで答えて loading: true を付ける。読み直しが終わってから freshMs の間は、
// 読み直さずに前の答えを使う（ほかのアプリで足したタグが出るまで、そのぶん遅れる）。NoteDock がノートを書いたとき
// （invalidate()）は、次の問い合わせで読み直す。
// 同じ読み直しで、先頭のプロパティの aliases に書いた別名も覚える（0.1.13。探す画面と [[ の候補が使う。src/aliases.mjs）。
import { aliasesIn } from '../src/aliases.mjs'
import { tagKey, tagsInAsync } from '../src/tags.mjs'
import { createNoteMemo } from './note-memo.mjs'

// GET /api/tags?name=… で受け付けるタグの名前の長さの上限。
export const TAG_NAME_MAX = 1000

const plain = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

// promise が ms のうちに終われば 'ok' か 'failed'、終わらなければ 'pending'。ms が有限でなければ、終わるまで待つ。
function within(promise, ms) {
  const settled = promise.then(
    () => 'ok',
    () => 'failed',
  )
  if (!Number.isFinite(ms)) return settled
  let timer = null
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve('pending'), Math.max(0, ms))
  })
  return Promise.race([settled, timeout]).finally(() => clearTimeout(timer))
}

// いちばん多く使われた書き方。同じ数なら、文字の順で先のもの（返事のたびに名前が変わらないように）。
function pickName(variants) {
  let best = null
  let most = -1
  for (const [name, count] of variants) {
    if (count > most || (count === most && name < best)) {
      best = name
      most = count
    }
  }
  return best
}

// 覚えているもの（rel → { tags: タグの名前の配列, aliases }）から、タグごとのまとまりを作る。listed の一覧にないノートは入れない
// （読み直しの途中では、もうないノートや、一覧に出さないことにしたフォルダーの中のノートが、終わるまで覚えに残るため）。
function buildGroups(entries, listed) {
  const allowed = new Set(listed?.known ?? [])
  const groups = new Map()
  for (const [rel, value] of entries) {
    const names = value?.tags
    if (!allowed.has(rel) || !Array.isArray(names)) continue
    const keys = new Set()
    for (const name of names) {
      const key = tagKey(name)
      if (!key) continue
      let group = groups.get(key)
      if (!group) {
        group = { name: '', notes: [], variants: new Map() }
        groups.set(key, group)
      }
      group.variants.set(name, (group.variants.get(name) ?? 0) + 1)
      if (keys.has(key)) continue
      keys.add(key)
      group.notes.push(rel)
    }
  }
  for (const group of groups.values()) {
    group.name = pickName(group.variants)
    group.notes.sort(plain)
  }
  return groups
}

// 別名を書いたノートの一覧（パスの順）。listed の一覧にないノートは入れない（buildGroups と同じ）。
function buildAliases(entries, listed) {
  const allowed = new Set(listed?.known ?? [])
  const out = []
  for (const [rel, value] of entries) {
    if (!allowed.has(rel) || !Array.isArray(value?.aliases) || !value.aliases.length) continue
    out.push({ path: rel, aliases: [...value.aliases] })
  }
  return out.sort((a, b) => plain(a.path, b.path))
}

// notes()：{ notes, truncated }（app.mjs の notes()）。batch・statBatch・pause は note-memo.mjs に渡す（テストで小さくする）。
// freshMs：読み直しが終わってから、前の答えを使う長さ。waitMs：問い合わせが読み直しを待つ長さ（Infinity なら終わるまで）。
// sliceMs：続けて読む時間の上限。タグは本文を全部読み取るので、1件が1ミリ秒ほど（10KB のノート）、大きいノートでは
// 数十ミリ秒かかる。件数だけで区切ると1回に止める長さがノートの大きさで変わるので、時間でも区切る。1つのノートを読む途中でも、
// この時間を超えたら順番を譲る（tagsInAsync。大きいノート1つでほかの返事を止めないため）。
export function createTagIndex(root, { notes, freshMs = 3000, waitMs = 300, batch = 50, statBatch, sliceMs = 15, pause, now = () => Date.now() } = {}) {
  const list = () => {
    const listed = notes()
    return { known: Array.isArray(listed?.notes) ? listed.notes : [], truncated: listed?.truncated === true }
  }
  // 1つのノートで読み取りが失敗しても、索引の全部を失敗にしない（そのノートはタグなし・別名なしとして覚える）。
  const yieldTurn = pause ?? (() => new Promise((resolve) => setTimeout(resolve, 0)))
  const extract = async (text) => {
    let tags = []
    let aliases = []
    try {
      tags = await tagsInAsync(text, { pause: yieldTurn, sliceMs })
    } catch {}
    try {
      aliases = aliasesIn(text)
    } catch {}
    return { tags, aliases }
  }
  const memo = createNoteMemo(root, { list, extract, batch, statBatch, sliceMs, pause })
  // 最後に読み直しが終わった時刻（0 はまだ一度も終わっていない）。
  let doneAt = 0
  // NoteDock がノートを書いたなどで、前の答えを使わずに読み直すべきか。
  let dirty = true
  // 今動いている（または最後に始めた）読み直し。失敗したときの理由は failure。
  let job = null
  let failure = null
  // まとめたものの控え（覚えたものと一覧が同じ間は、まとめ直さない）。
  let built = null

  function start() {
    dirty = false
    job = memo.refresh().then(
      () => {
        doneAt = now()
        failure = null
      },
      (error) => {
        failure = error
        throw error
      },
    )
    // 待たずに返した問い合わせのあとで失敗しても、処理されない失敗にしない（次の問い合わせでやり直す）。
    job.catch(() => {})
    return job
  }

  async function current() {
    // 前の読み直しが失敗していれば（待たずに返したあとで失敗したときも）、前の答えは使わずに読み直す。
    const fresh = !dirty && !failure && doneAt > 0 && now() - doneAt < freshMs && !memo.busy()
    if (!fresh) {
      // 読み直しの途中で、書いたノートがなければ、今の読み直しを待つ。書いたノートがあれば、そのあとにもう1回読み直す。
      const waiting = !dirty && memo.busy() && job ? job : start()
      if ((await within(waiting, waitMs)) === 'failed') throw failure ?? new Error('tags')
    }
    const snap = memo.peek()
    if (!built || built.version !== snap.version || built.listed !== snap.listed) {
      built = { version: snap.version, listed: snap.listed, groups: buildGroups(snap.entries, snap.listed), aliases: buildAliases(snap.entries, snap.listed) }
    }
    // loading：まだ一巡も読み終わっていない、または読み直しの途中（読めた分だけの答え）。
    return { groups: built.groups, aliases: built.aliases, truncated: snap.listed?.truncated === true, loading: snap.completed === 0 || memo.busy() }
  }

  // タグの名前と件数（そのタグを書いたノートの数）。件数の多い順、同じなら名前の順。
  // aliases：別名を書いたノートと、その別名（[{ path, aliases: [別名…] }]。パスの順）。
  async function tags() {
    const { groups, aliases, truncated, loading } = await current()
    const out = [...groups.values()].map((group) => ({ name: group.name, count: group.notes.length }))
    out.sort((a, b) => b.count - a.count || plain(a.name, b.name))
    return { tags: out, aliases, truncated, loading }
  }

  // そのタグを書いたノートの一覧（パスの順）。大文字小文字・濁点の持ち方・頭の # の違いは同じタグとする。
  // 知らないタグは空の一覧（読み込みの途中なら、まだ読めていないだけのことがある）。
  async function notesOf(name) {
    const { groups, truncated, loading } = await current()
    const group = groups.get(tagKey(String(name ?? '').trim()))
    const shown = group ? group.name : String(name ?? '').trim().replace(/^#/, '').normalize('NFC')
    return { name: shown, notes: group ? [...group.notes] : [], truncated, loading }
  }

  function invalidate() {
    dirty = true
  }

  return { tags, notesOf, invalidate, reads: memo.reads, busy: memo.busy }
}
