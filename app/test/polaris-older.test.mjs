// NoteDock が書き込みを許す、前の Polaris Planner（0.1.2 と 0.1.1）の本物とも、答えと書き込みが同じか。ほかの試験は 0.2.0 で流れるので、同じ試験を前の版でもう一度流す。
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const at = (rel) => fileURLToPath(new URL(rel, import.meta.url))
const NAMES = ['same', 'server', 'link', 'write', 'add', 'convert', 'rules', 'forms']

for (const version of ['0.1.2', '0.1.1']) {
  test(`Polaris Planner ${version} の本物とも同じ`, { concurrency: true }, async (t) => {
    await Promise.all(NAMES.map((name) => t.test(name, async () => {
      const { NODE_TEST_CONTEXT, ...env } = process.env
      const child = spawn(process.execPath, ['--test', '--import', at('./lang-ja.mjs'), at(`./polaris-${name}.test.mjs`)], { env: { ...env, POLARIS_MAIN_JS: at(`./fixtures/polaris/main-${version}.js`) } })
      let out = ''
      child.stdout.on('data', (data) => { out += data })
      child.stderr.on('data', (data) => { out += data })
      const code = await new Promise((resolve) => child.on('close', resolve))
      assert.equal(code, 0, out.slice(-4000))
      assert.match(out, /pass [1-9]/)
    })))
  })
}
