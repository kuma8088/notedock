// 窓のチャット欄の / の候補。文の先頭で / を打ったら、Mod が渡したスラッシュコマンド（スキルと自分で作ったコマンド）を、
// 打った文字で絞って説明つきで出す。一覧は Mod が log.json に入れたもの。古い Mod なら一覧は無く、何も出さない。

const MAX_COMMANDS = 300 // Mod が渡す数の上限と同じ（全部出し、一覧の中でスクロールする）

// 文の先頭が / で、カーソルが最初の語の中にあるときだけ、置き換える場所（最初の語の全体）と打った文字を返す。
// 文の途中の / （「/Users/…」のような場所を書いたときなど）では出さない。
export function slashQuery(value, caret) {
  if (!value.startsWith('/')) return null
  const head = /^\/\S*/.exec(value)[0]
  if (caret < 1 || caret > head.length) return null
  return { from: 0, to: head.length, query: value.slice(1, caret) }
}

// 名前の頭（プラグインのスキルは「プラグイン:」のあとの頭も）が合うものを先に、名前か説明のどこかに合うものをあとに並べる。
export function slashCandidates(query, commands) {
  const q = query.toLowerCase()
  const head = []
  const part = []
  for (const command of Array.isArray(commands) ? commands : []) {
    if (!command || typeof command.name !== 'string' || !command.name) continue
    const name = command.name.toLowerCase()
    const description = typeof command.description === 'string' ? command.description : ''
    if (!q || name.startsWith(q) || name.split(':').at(-1).startsWith(q)) head.push({ name: command.name, description })
    else if (name.includes(q) || description.toLowerCase().includes(q)) part.push({ name: command.name, description })
  }
  return [...head, ...part].slice(0, MAX_COMMANDS).map((command) => ({
    kind: 'command',
    label: `/${command.name}`,
    detail: command.description,
    insert: `/${command.name}`,
  }))
}
