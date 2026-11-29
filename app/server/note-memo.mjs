// ノートごとに、読んで取り出したものを覚えておき、変わったノートだけ読み直す（i-node・大きさ・更新日時の印で比べる）。
// リンクの索引（backlinks.mjs）が使う。のちのタグの索引も、取り出す関数（extract）を替えて同じものを使う。
// 読むのは同期の関数（readNote）なので、一度にたくさん読むと、その間ほかの問い合わせ（保存など）が止まる。
// そこで、batch 件読むごと（印だけなら statBatch 件ごと）に pause を待ち、ほかの処理へ順番を譲る。
// 待ちは setTimeout(0)。setImmediate は、Deno（配る実行ファイル）では届いた問い合わせより先に回り続け、順番を譲れなかった。
// 読み直しは1本にまとめる。途中で来た refresh() は、その作業が終わったあとにもう1回だけ読み直してから答える
// （途中で保存したノートの新しいリンクを、答えに入れるため）。途中で何回来ても、足すのは1回。
import path from 'node:path'

import { readNote } from './notes.mjs'
import { fingerprint } from './watch.mjs'

const yieldTurn = () => new Promise((resolve) => setTimeout(resolve, 0))

// list()：{ known, truncated }（app.mjs の notes() と同じもの）。known は Vault の根からのパス（ディスクの上の名前）。
// extract(text, rel)：ノートの本文から覚えるものを取り出す。
// 返す refresh() は Promise<{ entries: Map(rel → 取り出したもの), listed }>。listed はその読み直しで使った一覧。
export function createNoteMemo(root, { list, extract, batch = 50, statBatch = 1000, pause = yieldTurn } = {}) {
  // rel → { fp, value }
  const memo = new Map()
  let reads = 0
  let running = null
  // 動いている読み直しのあとに、もう1回だけ読み直す約束（途中で来た refresh() がみな待つ）。
  let queued = null

  async function run() {
    const listed = list()
    const rels = (listed?.known ?? []).filter((rel) => typeof rel === 'string' && rel.toLowerCase().endsWith('.md'))
    const seen = new Set()
    let readsSince = 0
    let statsSince = 0
    for (const rel of rels) {
      if (readsSince >= batch || statsSince >= statBatch) {
        readsSince = 0
        statsSince = 0
        await pause()
      }
      statsSince++
      // 一覧は scanVault がシンボリックリンクと隠しファイルを除いたもの。読むときは readNote が場所を確かめるので、
      // 印を取るだけのここでは確かめ直さない（createTaskIndex と同じ。全部のノートに lstat を重ねないため）。
      // 一覧は少し前のもの（app.mjs で10秒覚える）なので、もうないノートは覚えから外す。
      const fp = fingerprint(path.join(root, rel))
      if (fp === 'missing') continue
      seen.add(rel)
      const hit = memo.get(rel)
      if (hit && hit.fp === fp) continue
      reads++
      readsSince++
      let text
      try {
        text = readNote(root, rel).text
      } catch {
        // 読めなかったことは覚えない（一時的な失敗のあと、ファイルが変わるまで読まないままにならないように）。
        memo.delete(rel)
        seen.delete(rel)
        continue
      }
      // 読む前に取った印で覚える。読んでいる間に変わっても、次の読み直しで読み直される。
      memo.set(rel, { fp, value: extract(text, rel) })
    }
    for (const rel of [...memo.keys()]) if (!seen.has(rel)) memo.delete(rel)
    const entries = new Map([...memo].map(([rel, entry]) => [rel, entry.value]))
    return { entries, listed }
  }

  function start() {
    // 失敗しても、次の refresh() でやり直せるよう、終わったら外す。
    running = run().finally(() => {
      running = null
    })
    return running
  }

  function refresh() {
    if (!running) return start()
    if (!queued) {
      // 前の読み直しが失敗しても、待っている側には、あとの読み直しの答えを返す。
      queued = running.then(
        () => {},
        () => {},
      ).then(() => {
        queued = null
        return running ?? start()
      })
    }
    return queued
  }

  return { refresh, reads: () => reads, busy: () => running !== null || queued !== null }
}
