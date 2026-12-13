// curl の代役。使い方：node fake-curl.mjs <フォルダー> <curl の引数…>
// <フォルダー>/routes.json の { URL: { file, text, cut, exit, hang } } のとおりに答え、受け取った引数を calls.txt に1行ずつ足す。
// cut は書き出す長さ、hang は書き出したあとに動き続けること。
import fs from 'node:fs'
import path from 'node:path'

const [dir, ...args] = process.argv.slice(2)
const url = args.at(-1)
const out = args[args.indexOf('-o') + 1]
fs.appendFileSync(path.join(dir, 'calls.txt'), `${JSON.stringify({ pid: process.pid, args })}\n`)
const route = JSON.parse(fs.readFileSync(path.join(dir, 'routes.json'), 'utf8'))[url]
if (!route) process.exit(22)
const bytes = (route.file ? fs.readFileSync(route.file) : Buffer.from(route.text ?? '')).subarray(0, route.cut)
if (out === '-') fs.writeSync(1, bytes)
else fs.writeFileSync(out, bytes)
if (route.hang) setInterval(() => {}, 1000)
else process.exit(route.exit ?? 0)
