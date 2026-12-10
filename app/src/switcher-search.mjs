// 「探す」の画面で、名前のほかに、別名と本文でもノートを探す（0.1.13。本人の決定 A-004 log-046）。DOM に頼らない部分。
// 名前が合ったノートの下に、別名が合ったノート、その下に「本文に含むノート」の一覧を足す。別の欄は作らない。

// 別名に needle（小文字にして NFC にそろえた打った文字）を含むノート。shown（もう名前で出したノート）と、一覧（notes）にないノートは除く。
// 返り値：[{ path, alias }]。1つのノートに合う別名がいくつあっても、出すのは最初の1つ。
export function aliasHits(aliases, needle, notes, shown) {
  if (!needle) return []
  const listed = new Set(notes)
  const out = []
  for (const entry of aliases ?? []) {
    if (typeof entry?.path !== 'string' || !listed.has(entry.path) || shown.has(entry.path) || !Array.isArray(entry.aliases)) continue
    const alias = entry.aliases.find((name) => typeof name === 'string' && name.toLowerCase().normalize('NFC').includes(needle))
    if (alias) out.push({ path: entry.path, alias })
  }
  return out
}

// 本文の結果（GET /api/search の notes）のうち、パスのあるもの。名前や別名で上に出したノートも除かない
// （サーバーは上限の50件で切って返すので、ここで除くと、本文にだけ語があるノートが出なくなる）。
export function bodyHits(result) {
  return (Array.isArray(result?.notes) ? result.notes : []).filter((hit) => typeof hit?.path === 'string')
}

// 結果の1行を、語の前・語・語のあとに分ける（語に色を付けるため）。切った行には … を添える。
export function lineParts(hit) {
  const line = String(hit?.line ?? '')
  const at = Math.max(0, Math.min(line.length, Number(hit?.at) || 0))
  const end = Math.max(at, Math.min(line.length, at + (Number(hit?.length) || 0)))
  return {
    before: (hit?.cutStart ? '…' : '') + line.slice(0, at).trimStart(),
    word: line.slice(at, end),
    after: line.slice(end) + (hit?.cutEnd ? '…' : ''),
  }
}
