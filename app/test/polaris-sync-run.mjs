// 本物の Polaris Planner の sync を、別のプロセスで1回流す（NoteDock が書いている途中に、Obsidian の側が動いた形を作るため）。
// 使い方：node test/polaris-sync-run.mjs <Vault> <今日> <覚えの JSON>。書いたファイルの一覧を JSON で出す。
import fs from 'node:fs'

import { openPolaris } from './polaris-obsidian.mjs'

const [root, today, memory] = process.argv.slice(2)
const store = JSON.parse(fs.readFileSync(memory, 'utf8'))
const plugin = openPolaris(root, today, store)
await plugin.sync(plugin.dailyPath())
fs.writeFileSync(memory, JSON.stringify(store))
console.log(JSON.stringify(plugin.writes))
