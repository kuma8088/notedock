// ほかのアプリ（Obsidian など）が同じノートを開いて打っている途中でも、書いた行と打った文字の両方が残るように書く。
// Obsidian は、打ち始めて2秒後に、ファイルを読み直さず画面の中身で全部を上書きする。外からの変更は、変わった最初の行から最後の行までを
// ひとまとめに差し替えるので、そのあいだにカーソルがあると動く。そこで、
// 1. ほかのアプリの最後の書き込みから 1〜3 秒なら、打っている途中とみなし、次の書き込みを待ってから書く（保存と重ならない）
// 2. 違う行が2つ以上あれば、1行ずつ、間をあけて書く（カーソルを動かさない）
// 3. 書いたあとしばらく見て、消えていたら読み直して、消えた行だけを書き直す
// 待つのはここだけで、読んで書く1回分（step）は、ほかの処理を挟まない。
import fs from 'node:fs'

import { normalizeKey } from '../src/links.mjs'
import { readNote, writeNote } from './notes.mjs'
import { resolveNotePath } from './paths.mjs'

export const SETTLE_TIMING = Object.freeze({
  gap: 500, // 1つのノートに続けて書くときに、あける時間
  after: 300, // ほかのアプリが書いた直後に、読むのも書くのも待つ時間
  typingFrom: 1000, // ほかのアプリの最後の書き込みから、この時間を過ぎて
  typingTo: 3000, // この時間までなら、打っている途中とみなす
  // 次の書き込みを待つ長さの上限。頼まれたときからではなく、ほかのアプリの最後の書き込みから数える。打ち続けていれば、次の保存は最後の保存の2秒後に来る。
  // 頼まれたときから数えると、離れて（そこで保存される）NoteDock で押し、戻って打ち始めた人の、最初の自動の保存とちょうど重なる。
  typingWait: 2500,
  watch: 1000, // 書いたあと、残っているかを見る長さ
  limit: 10_000, // ほかのアプリが休まず書き続けていて、読むことも書くこともできないときに、あきらめるまでの時間
  poll: 50,
})
// 消えた行を書き直す回数と、書く直前にほかのアプリに変えられたときにやり直す回数。
const REWRITES = 3
const TRIES = 3

// now を want に近づける書き込みを1回分だけ進めた文。行の数が同じなら、違う最初の1行だけを替える。行が増減するときは want をそのまま書く。
function nextText(now, want) {
  const [from, to] = [now.split('\n'), want.split('\n')]
  if (from.length !== to.length) return want
  const at = from.findIndex((line, i) => line !== to[i])
  from[at] = to[at]
  return from.join('\n')
}

// 直すことが残っている行の数。行が増減するときは1（1回で書くため）。
function leftIn(now, want) {
  if (now === want) return 0
  const [from, to] = [now.split('\n'), want.split('\n')]
  return from.length === to.length ? from.filter((line, i) => line !== to[i]).length : 1
}

// rel のノートを読む直前の印。置き換えると ino が変わるので、同じ大きさの書き込みも見分けられる。
function stampOf(root, rel) {
  const stat = fs.statSync(resolveNotePath(root, rel))
  return { fp: `${stat.ino}:${stat.size}:${stat.mtimeMs}`, mtime: stat.mtimeMs }
}

export function createSettledWriter(root, { backups, timing = SETTLE_TIMING, now = Date.now } = {}) {
  // ノートの名前 → { rel, jobs（書きたいこと。頼まれた順）, own（NoteDock が最後に書いたときの印）, wroteAt, seen（最後に見た印）, othersAt（ほかのアプリが最後に書いた時刻）, waitUntil, calm（全部書けていて、見ているだけ）, timer }
  const notes = new Map()
  const noteOf = (rel) => {
    const key = normalizeKey(rel)
    // 書き終えて時間のたったノートの分は、覚えておく意味がないので消す（打っている途中かは、更新日時で分かる）。
    if (!notes.has(key)) for (const [old, note] of notes) if (!note.jobs.length && now() - note.wroteAt > timing.typingTo) notes.delete(old)
    if (!notes.has(key)) notes.set(key, { key, rel, jobs: [], own: null, wroteAt: -Infinity, seen: null, othersAt: -Infinity, emptyAt: null, waitUntil: null, calm: false, timer: null })
    return notes.get(key)
  }

  function end(note, job, result) {
    note.jobs = note.jobs.filter((item) => item !== job)
    job.state ??= result
    job.written(result)
    job.settled(result)
  }

  // 書けたら true。書く直前に変えられていたら false。
  function put(note, job, current, want) {
    // 1行だけ替えた文から続きを書けるときだけ、1行ずつ書く。whole（タスクのプロパティのように、組で替えるもの）は、いつもまとめて書く。
    const one = nextText(current.text, want)
    const text = !job.whole && job.change(one) === want ? one : want
    if (writeNote(root, note.rel, text, current.hash, backups).conflict) return false
    const before = new Set(current.text.split('\n'))
    for (const line of text.split('\n')) if (!before.has(line)) job.lines.add(line)
    note.wroteAt = job.wroteAt = now()
    note.own = note.seen = stampOf(root, note.rel).fp
    job.low = leftIn(text, job.change(text) ?? text)
    return true
  }

  // 書き始めてよいか。先に書くもの（after）があれば、書き終わるまで待つ。書けなかったら、こちらもやめる。
  function ready(note, job) {
    const before = job.after?.state
    if (!job.after || before === 'ok') return true
    if (before) end(note, job, 'skipped')
    else job.began = now()
    return false
  }

  // job が text を書き換えてよいかと、書き換えた文。タイマーから呼ぶので、投げずに 'failed' を返す（投げると、サーバーごと止まる）。
  function lookAt(job, text) {
    try {
      const wrong = job.problem(text, job.low !== Infinity)
      return { wrong, want: wrong ? null : job.change(text) }
    } catch {
      return { wrong: 'failed', want: null }
    }
  }

  // 今のノートに、job の書いた行が残っているか。保存の途中で空に見えるときや、書いた行が見つからないときは、残っているとはしない。
  function isWritten(note, job) {
    const { text } = readNote(root, note.rel)
    const { wrong, want } = lookAt(job, text)
    const rows = new Set(text.split('\n'))
    return !wrong && text !== '' && want === text && [...job.lines].every((line) => rows.has(line))
  }

  // 1回分だけ進める。書くのは多くて1回。返り値は、次に見るまでの時間（ミリ秒）か、することがなければ null。
  function step(note) {
    if (!note.jobs.length) return null
    let current
    try {
      const { fp, mtime } = stampOf(root, note.rel)
      if (fp !== note.seen) {
        // 初めて見たときは更新日時から、見ているあいだに変わったときは今を、ほかのアプリが書いた時刻とする。
        if (fp !== note.own) note.othersAt = note.seen === null ? Math.min(mtime, now()) : now()
        note.seen = fp
        note.emptyAt = null
        note.waitUntil = null
        note.calm = false
      }
      if (note.calm) {
        for (const job of note.jobs) if (now() - job.wroteAt >= timing.watch) end(note, job, 'ok')
        return note.jobs.length ? timing.poll : null
      }
      // 変わったばかりのファイルは読まない。Obsidian は保存のとき、ファイルを一度空にしてから書くので、空の中身を読むことがある。
      const fresh = timing.after - (now() - note.othersAt)
      if (fresh > 0) {
        for (const job of note.jobs) if (now() - Math.max(job.began, note.wroteAt) > timing.limit) end(note, job, isWritten(note, job) ? 'ok' : 'busy')
        return note.jobs.length ? Math.min(fresh, timing.poll) : null
      }
      current = readNote(root, note.rel)
      // 見てから読むまでに、ほかのアプリが保存を始めたら、読んだ中身は使わず、見るところからやり直す。
      if (stampOf(root, note.rel).fp !== note.seen) return 0
      // 空なら、ほかのアプリの保存の途中かもしれない。しばらく空のままなのを見てから、もともと空のノートとして扱う。
      if (current.text === '' && now() - (note.emptyAt ??= now()) < timing.after) return timing.poll
    } catch (error) {
      for (const job of note.jobs) end(note, job, error.code === 'ENOENT' ? 'gone' : 'failed')
      return null
    }
    let next = null
    let waiting = false
    for (const job of [...note.jobs]) {
      if (!ready(note, job)) {
        waiting = true
        continue
      }
      const { wrong, want } = lookAt(job, current.text)
      if (wrong || want === null || (want !== current.text && !current.editable)) {
        end(note, job, wrong || 'locked')
        continue
      }
      const left = leftIn(current.text, want)
      if (!left) {
        job.low = 0
        job.state = 'ok'
        job.written('ok')
        if (now() - job.wroteAt >= timing.watch) end(note, job, 'ok')
      } else if (left > job.low && job.rewrites >= REWRITES) end(note, job, 'busy')
      else next ??= { job, want, lost: left > job.low }
    }
    if (!note.jobs.length) return null
    note.calm = !next && !waiting
    if (!next) return timing.poll
    const wait = waitFor(note)
    if (wait > 0) return Math.min(wait, timing.poll)
    try {
      if (put(note, next.job, current, next.want)) next.job.rewrites += next.lost ? 1 : 0
      else if ((next.job.tries += 1) >= TRIES) end(note, next.job, 'busy')
    } catch (error) {
      end(note, next.job, error.code === 'ENOENT' ? 'gone' : 'failed')
    }
    return 0
  }

  // 今書いてよいなら 0。まだなら、待つ時間。
  function waitFor(note) {
    const since = now() - note.othersAt
    if (note.waitUntil === null && since > timing.typingFrom && since < timing.typingTo) note.waitUntil = note.othersAt + timing.typingWait
    return Math.max(timing.gap - (now() - note.wroteAt), note.waitUntil === null ? 0 : note.waitUntil - now())
  }

  function run(note) {
    note.timer = null
    for (;;) {
      const wait = step(note)
      if (wait === null) break
      if (wait > 0) {
        note.timer = setTimeout(run, wait, note)
        return
      }
    }
    // 見ていないあいだの書き込みは、次に始めるときの更新日時で分かる。
    note.seen = null
  }

  // rel のノートを change(文) の答えに書き換える。change は、何度かけても同じ答えになること。もうその中身なら、書かずに 'ok'。
  // problem(文, 書き始めたか) は、書き換えてよいノートかを見る。よければ null、だめなら理由。
  // after は、先に書くもの（別のノートの write の答えの job）。書き終わるまで待ち、書けなかったらこちらも書かない（'skipped'）。
  // whole なら、1行ずつに分けずに、まとめて1回で書く。
  // key は、だれのための書き込みか（仕事の key など）。同じノートに同じ key で頼むと、前の分はやめる。
  // 返り値：{ written（書き終えた）, settled（残っているのを見届けた） } の2つの約束と、job（lines は、実際に書いた行）。約束は、どちらも次の答えになる：
  // 'ok'、'locked'（書き換えられない）、'busy'（ほかのアプリに先に変えられ続けた、書いても消され続けた）、'gone'、'failed'、'dropped'（途中でやめた）、problem の理由。
  function write(rel, change, { key, problem = () => null, after = null, whole = false }) {
    const note = noteOf(rel)
    for (const job of note.jobs) if (job.key === key) end(note, job, 'dropped')
    const job = { key, change, problem, after, whole, state: null, began: now(), low: Infinity, wroteAt: note.wroteAt, rewrites: 0, tries: 0, lines: new Set() }
    const promises = { written: new Promise((resolve) => { job.written = resolve }), settled: new Promise((resolve) => { job.settled = resolve }) }
    note.jobs.push(job)
    note.calm = false
    if (note.timer === null) run(note)
    return { ...promises, job }
  }

  const busy = (key) => [...notes.values()].some((note) => note.jobs.some((job) => job.key === key))

  // key の書き込みを、全部のノートでやめる。
  function drop(key) {
    for (const note of notes.values()) for (const job of note.jobs) if (job.key === key) end(note, job, 'dropped')
  }

  // 画面からの保存（PUT /api/note）で、rel が before から after に変わった。NoteDock の書き込みとして覚える（ほかのアプリと取り違えない）。
  // 書いている途中の行を画面で元に戻していたら、その key の書き込みを全部のノートでやめる。返り値は、このノートでやめた書き込みの [{ key, change }]。
  function saved(rel, before, after) {
    const note = noteOf(rel)
    note.wroteAt = now()
    try {
      note.own = stampOf(root, rel).fp
    } catch {
      note.own = null // 保存した直後に消された。保存はできているので、保存の答えは変えない
    }
    if (note.jobs.length) note.seen = note.own
    note.calm = false
    const left = (job, text) => leftIn(text, lookAt(job, text).want ?? text)
    const undone = note.jobs.filter((job) => {
      const old = left(job, before)
      return left(job, after) > old
    })
    for (const job of undone) drop(job.key)
    return undone
  }

  return {
    write, drop, saved,
    has: (rel) => Boolean(notes.get(normalizeKey(rel))?.jobs.length),
    busy,
    // key の書き込みが、どのノートにもなくなるまで待つ。
    async idle(key) {
      while (busy(key)) await new Promise((resolve) => setTimeout(resolve, timing.poll))
    },
    // 終わる前に、残りを待たずに全部書く。見届けはしない。
    flush() {
      for (const note of notes.values()) {
        clearTimeout(note.timer)
        note.timer = null
      }
      // 先に書くものがある分は、そのあとに書く。
      const all = [...notes.values()].flatMap((note) => note.jobs.map((job) => ({ note, job })))
      for (const late of [false, true]) {
        for (const { note, job } of all) {
          if (Boolean(job.after) !== late || !note.jobs.includes(job)) continue
          let result = 'busy'
          if (late && job.after.state !== 'ok') result = 'skipped'
          else try {
            for (let i = 0; i < TRIES && result === 'busy'; i++) {
              const current = readNote(root, note.rel)
              if (current.text === '') continue // ほかのアプリの保存の途中かもしれない。書けたことにはしない
              const { want } = lookAt(job, current.text)
              if (want === null || want === current.text) result = want === null ? 'locked' : 'ok'
              else if (!writeNote(root, note.rel, want, current.hash, backups).conflict) result = 'ok'
            }
          } catch {
            result = 'failed'
          }
          end(note, job, result)
        }
      }
    },
  }
}
