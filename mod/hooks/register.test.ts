import { expect, test } from 'claude-code/testing'

import { SHOW_PANEL } from './open'
import { bandTree, createNotedock, ioFor, notePathFrom, underChat, vaultAsWritten, wire } from './register'
import { text } from './i18n'
import { pickVault } from './opened'
import { readServerInfo, vaultDirOf } from './server'

// テストの `$` には env・process・fs が無いので、使う分だけの代役を作る。
// 時計は仮想で、advance で進めたぶんだけタイマーが動く。
const HOME = '/Users/u'
const STATE = `${HOME}/Library/Application Support/NoteDock`
const ROOT = '/V/notes'
const VID = '0123456789abcdef'
const VDIR = `${STATE}/vaults/${VID}`
const BIN = `${STATE}/bin/0.1.0-dev/notedock-server`
const TOKEN = 'TOKEN-secret-0000000000000000000000000000000'
const MIN = 60_000
const LINK2 = 'L2'.padEnd(43, 'x') // 1回目に開いたときの結び付けの合図（randomLink の1つ目は結び付けのフォルダーに使う）
const LINK3 = 'L3'.padEnd(43, 'x')
const MINE = '0.2.0'
const OLD = '0.1.0'
const NEWER = '0.3.0'

type Opt = {
  surfaces?: string[]
  root?: string
  opened?: boolean
  installed?: boolean | 'problem' | 'unchecked'
  autoOk?: boolean // 古いバージョンのフォルダーだけがある（押さずにダウンロードしてよい）
  running?: boolean
  registerFails?: string[]
  registerAs?: Record<string, string> // 登録したときに返る名前（重なって置き換わった場合など）
  vaultDelayMs?: number
  realTools?: boolean // ツールの登録を代役にせず、本物（$.tool.register）を通す
  mine?: string // このModのバージョン（既定は MINE）
  serverVersion?: string | null // 動いているサーバーのバージョン（既定は mine。null は見出しのないサーバー）
  shutdown?: 'stopping' | 'refused' | 'failed' // requestShutdown の答え
  stopAfterMs?: number | null // stopping のあと、何ミリ秒で止まるか（null は止まらない）
  superseded?: boolean // 自分のファイルが無く、新しいバージョンのフォルダーがある
  removeFails?: number // removeOldVersions が、はじめの何回、消せないか
  refreshFails?: boolean // refresh.json に書けない
  rootDelayMs?: number // $.session.root() が答えるまでの時間
  claudeLanguage?: unknown // Claude Code の設定の language（$.settings.read の答え。既定は 'japanese'。帯や知らせを日本語の表示で確かめるため）
}

function world(o: Opt = {}) {
  let t = 1_000_000
  const files = new Map<string, string>()
  const dirs = new Set<string>([ROOT, '/V', HOME])
  const log: string[] = []
  const vaultRoots: string[] = [] // vaultIdOf に渡されたフォルダー
  const bands: any[] = []
  const links: any[] = [] // 書いた chatLinks（返事の中のリンクに「NoteDock」を足すための値。0.1.17）
  const toolSpecs: any[] = []
  const commandSpecs: { name: string; description?: string }[] = []
  const prompts: { text: string; rest: Record<string, unknown>; resolve: (r: any) => void; reject: (e: any) => void }[] = []
  const timers: { at: number; ms: number; fn: () => void; repeat: boolean; dead: boolean }[] = []
  const counts = { env: 0, sleep: 0, stat: 0, spawn: 0, root: 0 }
  const mine = o.mine ?? MINE
  const srv = { running: !!o.running, ticket: 'KEY1', port: 8801, version: o.serverVersion === undefined ? mine : o.serverVersion, pid: 1 }
  const w = {
    findDelayMs: 0,
    findsInFlight: 0,
    installed: o.installed ?? false,
    surfaces: o.surfaces ?? ['desktop'],
    superseded: !!o.superseded,
    removeFails: o.removeFails ?? 0,
    root: o.root ?? ROOT, // $.session.root() が返すフォルダー（あとから変えられる）
    rootThrows: false,
    rootDelayMs: 0,
    links: 0,
    chatLink: null as string | null,
    autoOk: !!o.autoOk,
    ensure: 'ok' as 'ok' | 'problem' | 'throws', // ダウンロードの結果
    ensureDelayMs: 0,
  }
  const writeServer = () =>
    files.set(`${VDIR}/server.json`, JSON.stringify({ port: srv.port, pid: srv.pid, root: ROOT, token: TOKEN, ticket: srv.ticket }))
  if (o.opened) files.set(`${STATE}/opened.json`, JSON.stringify({ [ROOT]: { at: 1 } }))
  if (srv.running) writeServer()

  const add = (ms: number, fn: () => void, repeat: boolean) => {
    const x = { at: t + ms, ms, fn, repeat, dead: false }
    timers.push(x)
    return { cancel: () => { x.dead = true } }
  }
  // 待っている処理を先に進める。タイマーの合間はマイクロタスクだけ、最後にイベントループも回す（速さのため）。
  const micro = async () => {
    for (let i = 0; i < 60; i++) await Promise.resolve()
  }
  const flush = async () => {
    for (let i = 0; i < 3; i++) await new Promise(r => setTimeout(r, 0))
  }
  const advance = async (ms: number) => {
    const end = t + ms
    await flush()
    for (;;) {
      await micro()
      const due = timers.filter(x => !x.dead && x.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      t = Math.max(t, due.at)
      if (due.repeat) due.at = t + due.ms
      else due.dead = true
      due.fn()
    }
    t = end
    await flush()
  }

  const ok = { exitCode: 0, stdout: '', stderr: '' }
  const $: any = {
    env: { get: async (n: string) => { counts.env++; return n === 'HOME' ? HOME : undefined } },
    settings: { read: async ({ key }: { key: string }) => (key === 'language' ? ('claudeLanguage' in o ? o.claudeLanguage : 'japanese') : undefined) },
    session: {
      root: async () => {
        counts.root++
        if (w.rootThrows) throw new Error('root を読めません')
        const r = w.root
        if (w.rootDelayMs) await new Promise<void>(res => add(w.rootDelayMs, () => res(), false))
        return r
      },
      surfaces: async () => w.surfaces,
      id: async () => 'sess-1',
    },
    fs: {
      read: async (p: string) => {
        if (!files.has(p)) throw new Error('ENOENT')
        return files.get(p)!
      },
      write: async (p: string, s: string) => {
        log.push(`write ${p}`)
        files.set(p, s)
      },
      exists: async (p: string) => files.has(p) || dirs.has(p),
      stat: async (p: string) => {
        counts.stat++
        if (dirs.has(p) || files.has(p)) return { realPath: p, size: 0, mtimeMs: 0 }
        throw new Error('ENOENT')
      },
      list: async () => [],
    },
    process: {
      run: async (argv: string[]) => {
        log.push(`run ${argv.join(' ')}`)
        if (argv[0] === '/usr/sbin/sysctl') return { ...ok, stdout: '1\n' }
        if (argv[0] === '/bin/mv') {
          files.set(argv[3], files.get(argv[2]) ?? '')
          files.delete(argv[2])
        }
        return ok
      },
      spawn: (req: { argv: string[] }) => {
        counts.spawn++
        log.push(`spawn ${req.argv[0]}`)
        throw new Error('テストでは起動しない')
      },
    },
    clock: {
      now: async () => t,
      after: (ms: number, fn: () => void) => add(ms, fn, false),
      every: (ms: number, fn: () => void) => add(ms, fn, true),
      sleep: async () => { counts.sleep++ },
    },
    command: {
      register: async (spec: { name: string; description?: string }) => {
        if (o.registerFails?.includes(spec.name)) throw new Error('名前が重なっています')
        log.push(`command ${spec.name}`)
        commandSpecs.push(spec)
        return { command: o.registerAs?.[spec.name] ?? spec.name }
      },
    },
    tool: {
      register: async (spec: { name: string }) => {
        toolSpecs.push(spec)
        return { tool: `mcp__notedock__${spec.name}` }
      },
    },
    prompt: {
      submit: ({ text, ...rest }: { text: string }) => {
        log.push('submit')
        return new Promise((resolve, reject) => prompts.push({ text, rest, resolve, reject }))
      },
    },
  }

  // ダウンロード・起動・帯などは代役にする。それ以外（opened.json、場所、時計など）は本物の関数を代役の $ で動かす。
  const io = ioFor($, {
    installedBinary: async () => {
      log.push('installedBinary')
      if (w.installed === 'unchecked') return { problem: text('ja', 'install.unchecked') }
      return w.installed === true ? BIN : w.installed === 'problem' ? { problem: 'ファイルが壊れていました' } : null
    },
    ensureBinary: async () => {
      log.push('ensureBinary')
      if (w.ensureDelayMs) await new Promise<void>(r => add(w.ensureDelayMs, () => r(), false))
      if (w.ensure === 'throws') throw new Error('読めません')
      if (w.ensure === 'problem') return { problem: 'ダウンロードできません' }
      w.installed = true
      return { bin: BIN }
    },
    canAutoUpdate: async () => w.autoOk,
    removeOldVersions: async () => {
      log.push('removeOldVersions')
      if (w.removeFails > 0) {
        w.removeFails--
        return false
      }
      return true
    },
    superseded: async () => w.superseded,
    requestShutdown: async (_host, _id, version) => {
      log.push(`requestShutdown ${version}`)
      const r = o.shutdown ?? 'stopping'
      if (r === 'stopping' && o.stopAfterMs !== null) {
        add(o.stopAfterMs ?? 3000, () => {
          srv.running = false
          log.push('stopped')
          files.set(`${VDIR}/handover.json`, JSON.stringify({ to: version, at: t }))
        }, false)
      }
      return r
    },
    vaultIdOf: async (_bin, root) => {
      log.push('vaultIdOf')
      vaultRoots.push(root)
      if (o.vaultDelayMs) await new Promise<void>(r => add(o.vaultDelayMs!, () => r(), false))
      return dirs.has(root) ? VID : null // 消えたフォルダーは調べられない
    },
    findRunning: async () => {
      // 見たときの状態を、答えるまでの時間のあとに返す（古い答えを作るため）。
      const seen = srv.running ? { port: srv.port, vaultId: VID, ticket: srv.ticket, version: srv.version, pid: srv.pid } : null
      if (w.findDelayMs) {
        w.findsInFlight++
        await new Promise<void>(r => add(w.findDelayMs, () => r(), false))
        w.findsInFlight--
      }
      return seen
    },
    startServer: async () => {
      log.push('startServer')
      srv.running = true
      srv.version = mine
      srv.pid += 100
      writeServer()
      return { running: { port: srv.port, vaultId: VID, ticket: srv.ticket, version: srv.version, pid: srv.pid }, own: true }
    },
    readServerInfo: (host, id) => readServerInfo($, host, id),
    setBand: async b => { bands.push(b) },
    setLinks: async v => { links.push(v) },
    ...(o.realTools ? {} : { registerTools: async () => { log.push('registerTools') } }),
    // チャットの番号は決まった値にする（1つ目は LINK1）。$.state の代わりに w.chatLink に覚える。
    randomLink: () => `L${++w.links}`.padEnd(43, 'x'),
    hashLink: async raw => `hash-${raw.slice(0, 2)}`,
    loadLink: async () => w.chatLink,
    saveLink: async raw => {
      w.chatLink = raw
    },
    ...(o.refreshFails ? { saveRefresh: async () => { throw new Error('書けません') } } : {}),
  })
  const nd = createNotedock({ version: mine })

  return {
    $, nd, log, bands, toolSpecs, commandSpecs, prompts, files, dirs, vaultRoots, counts, srv, w, advance,
    band: () => (bands.length ? bands[bands.length - 1] : null),
    links,
    chatLinks: () => (links.length ? links[links.length - 1] : null),
    now: () => t,
    json: (p: string) => JSON.parse(files.get(p)!),
    setTicket: (k: string) => { srv.ticket = k; writeServer() },
    start: async () => { await nd.sessionStart(io); await advance(0) },
    io,
  }
}

// 押して、頼む文が届くところまで進める。
async function pressAndSend(x: ReturnType<typeof world>, today = false) {
  const before = x.prompts.length
  await x.nd.press(today)
  for (let i = 0; i < 20 && x.prompts.length === before; i++) await x.advance(500)
}

test('session.start はすぐ返り、その中で sleep しない', async () => {
  const x = world()
  await x.nd.sessionStart(x.io)
  // 裏の処理はまだ始まっていない（環境変数も読んでいない）。
  expect(x.counts.env).toBe(0)
  expect(x.counts.sleep).toBe(0)
  expect(x.log).toContain('command note')
  await x.advance(0)
  expect(x.counts.env).toBeGreaterThan(0)
  expect(x.counts.sleep).toBe(0)
})

test('画面のないチャットでは、帯もダウンロードも起動もしない', async () => {
  const x = world({ surfaces: [], opened: true, installed: true })
  await x.start()
  await x.advance(10_000)
  await x.advance(60_000)
  expect(x.band()).toBe(null)
  expect(x.counts.spawn).toBe(0)
  expect(x.log).not.toContain('ensureBinary')
  expect(x.log).not.toContain('startServer')
  expect(x.log).not.toContain('registerTools')
})

test('始まった直後は [] でも、session.attach で desktop が付けば帯を出す', async () => {
  const x = world({ surfaces: [] })
  await x.start()
  await x.advance(2000)
  expect(x.band()).toBe(null)
  x.w.surfaces = ['desktop']
  await x.nd.attach()
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'button', today: false })
})

test('10秒を過ぎてから session.attach で desktop が付いても、帯を出す', async () => {
  const x = world({ surfaces: [] })
  await x.start()
  await x.advance(12_000)
  expect(x.band()).toBe(null)
  x.w.surfaces = ['desktop']
  await x.nd.attach()
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'button', today: false })
})

test('押していないフォルダーでは、ボタンだけを出し、ダウンロードしない', async () => {
  const x = world({ installed: true })
  await x.start()
  await x.advance(60_000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  expect(x.log).not.toContain('ensureBinary')
  expect(x.log).not.toContain('startServer')
  expect(x.log).not.toContain('registerTools')
})

test('起動しないフォルダーでは何も出さない。ネットワーク上の場所では理由だけを出す', async () => {
  const home = world({ root: HOME })
  await home.start()
  await home.advance(15_000)
  expect(home.band()).toBe(null)
  expect(home.log.filter(l => l.startsWith('run ') && !l.includes('sysctl'))).toEqual([])

  const net = world({ root: '//server/share/notes' })
  await net.start()
  await net.advance(1000)
  expect(net.band()).toEqual({ kind: 'problem', text: 'ネットワーク上のフォルダーでは使えません', button: false })
})

test('\\\\ で始まる場所では、canonicalRoot を呼ばずに理由だけを出す', async () => {
  const x = world({ root: '\\\\server\\share\\notes' })
  await x.start()
  await x.advance(1000)
  expect(x.counts.stat).toBe(0)
  expect(x.band()).toEqual({ kind: 'problem', text: 'ネットワーク上のフォルダーでは使えません', button: false })
  expect(x.log).not.toContain('installedBinary')
})

test('opened.json にあっても、サーバーのファイルが無ければダウンロードせずにボタンを出す', async () => {
  const x = world({ opened: true, installed: false })
  await x.start()
  await x.advance(40_000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  expect(x.log).toContain('installedBinary')
  expect(x.log).not.toContain('ensureBinary')
  expect(x.log).not.toContain('startServer')
})

test('opened.json にあり、ファイルがあれば、チャットが始まると見張りを始める', async () => {
  const x = world({ opened: true, installed: true })
  await x.start()
  await x.advance(6000)
  expect(x.log).toContain('registerTools')
  expect(x.log).toContain('startServer')
  expect(x.log).toContain('removeOldVersions')
  expect(x.band()).toEqual({ kind: 'button', today: false })
  expect(x.log).not.toContain('ensureBinary')
})

test('押すとすぐ preparing になり、ボタンの処理は10秒以内に返る', async () => {
  const x = world()
  await x.start()
  const before = x.now()
  await x.nd.press(false)
  expect(x.now()).toBe(before)
  expect(x.band()).toEqual({ kind: 'preparing' })
  // ダウンロードは押した処理の外（裏の処理）で行う。
  expect(x.log).not.toContain('ensureBinary')
  await x.advance(1000)
  expect(x.log).toContain('ensureBinary')
})

test('押したあとのコマンドの順番は、保存フォルダー（700）→ opened.json → ダウンロード', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  const mkdir = x.log.indexOf(`run /bin/mkdir -p -m 700 ${STATE}`)
  const opened = x.log.findIndex(l => l.startsWith('run /bin/mv ') && l.endsWith(`${STATE}/opened.json`))
  const download = x.log.indexOf('ensureBinary')
  expect(mkdir).toBeGreaterThan(-1)
  expect(opened).toBeGreaterThan(mkdir)
  expect(download).toBeGreaterThan(opened)
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([ROOT])
  // 書きかけのファイルは残らない。
  expect([...x.files.keys()].some(k => k.includes('.tmp-'))).toBe(false)
})

test('初めて押したチャットでも、押したあとにツールを登録する', async () => {
  const x = world()
  await x.start()
  expect(x.log).not.toContain('registerTools')
  await pressAndSend(x)
  expect(x.log.indexOf('registerTools')).toBeGreaterThan(x.log.indexOf('ensureBinary'))
  expect(x.log.filter(l => l === 'registerTools').length).toBe(1)
})

test('ほかのチャットで押されたら、30秒以内にこのチャットも見張りを始める', async () => {
  const x = world()
  await x.start()
  await x.advance(5000)
  expect(x.log).not.toContain('registerTools')
  // ほかのチャットが押して、ファイルも置いた。
  x.files.set(`${STATE}/opened.json`, JSON.stringify({ [ROOT]: { at: 2 } }))
  x.w.installed = true
  await x.advance(30_000)
  expect(x.log).toContain('registerTools')
  expect(x.log).toContain('startServer')
  expect(x.log).not.toContain('ensureBinary')
})

test('頼みが drop で返ったら、帯を problem に戻す', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  expect(x.band()).toEqual({ kind: 'opening' })
  x.prompts[0].resolve({ drop: '止められました' })
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'problem', text: 'Claudeに頼めませんでした（止められました）', button: true })
  // 頼めなかったので、ほかのチャットや画面が「開き直しています」と待たないよう、open-pending を0にする。
  expect(x.json(`${VDIR}/open-pending.json`)).toEqual({ until: 0 })
  // もう一度押せる。
  await pressAndSend(x)
  expect(x.prompts.length).toBe(2)
})

test('頼み直すときに鍵が読めなければ、頼まずに帯を案内に変える', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.advance(5000)
  x.setTicket('')
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
  await x.advance(1500)
  expect(x.prompts.length).toBe(1)
  expect(x.band()).toEqual({ kind: 'problem', text: 'エディターを開き直すには「ノートを開く」を押してください', button: true })
  expect(x.json(`${VDIR}/open-pending.json`)).toEqual({ until: 0 })
})

test('二度押しは、帯が button か problem に戻るまで受け付けない', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  await x.nd.press(false)
  await x.advance(2000)
  expect(x.prompts.length).toBe(1)
  expect(x.log.filter(l => l === 'ensureBinary').length).toBe(1)
})

test('毎回鍵付きで頼む（2回目も）', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  expect(x.prompts[0].text).toContain('#c=KEY1')
  expect(x.prompts[0].rest).toEqual({})
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.nd.turnComplete({ turnId: 't1' })
  await x.advance(0)
  x.setTicket('KEY2')
  await pressAndSend(x)
  expect(x.prompts.length).toBe(2)
  expect(x.prompts[1].text).toContain('#c=KEY2')
  expect(x.prompts[1].text).toContain('call preview_start with http://localhost:8801 and then navigate to ')
})

test('「ノートを開く」で頼むリンクに、一度だけの結び付けの合図（s=）を付ける。ターミナルだけのチャットでは付けない', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  expect(x.prompts[0].text).toContain(`#c=KEY1&s=${LINK2}`)
  expect(x.w.chatLink).toBe('hash-L1') // 結び付けのフォルダーの名前を $.state に覚える（Modを読み込み直しても残す）
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.nd.turnComplete({ turnId: 't1' })
  await x.advance(0)
  await pressAndSend(x)
  expect(x.prompts[1].text).toContain(`&s=${LINK3}`) // 開くたびに新しい合図
  expect(x.w.chatLink).toBe('hash-L1')
  expect(x.w.links).toBe(3)

  const y = world({ surfaces: ['terminal'] })
  await y.start()
  await pressAndSend(y)
  expect(y.prompts[0].text).toContain('#c=KEY1')
  expect(y.prompts[0].text).not.toContain('s=')
  expect(y.w.links).toBe(0)
})

test('頼む前に open-pending.json を書き、取りかかったら期限を2分後に書き直す', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  const pending = `${VDIR}/open-pending.json`
  expect(x.log.lastIndexOf(`write ${pending}`)).toBeLessThan(x.log.indexOf('submit'))
  const sentAt = x.now()
  expect(x.json(pending).until).toBeGreaterThan(sentAt + 14 * MIN)
  expect(x.json(pending).until).toBeLessThanOrEqual(sentAt + 15 * MIN)
  await x.advance(20_000)
  const startedAt = x.now()
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.advance(0)
  expect(x.json(pending)).toEqual({ until: startedAt + 2 * MIN })
})

test('番が始まってから need-ticket が新しくなれば、鍵付きで1回だけ頼み直し、open-pending を0にする', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.advance(5000)
  x.setTicket('KEY9')
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
  await x.advance(1500)
  expect(x.prompts.length).toBe(2)
  expect(x.prompts[1].text).toBe(`NoteDock did not open. Navigate to http://localhost:8801/?lang=ja#c=KEY9&s=${LINK3} without doing anything else on the page. ${SHOW_PANEL} Do nothing else.`)
  expect(x.json(`${VDIR}/open-pending.json`)).toEqual({ until: 0 })
  // 同じ窓の中で何度 need-ticket が来ても、もう頼まない。帯も案内に変えない。
  for (let i = 0; i < 3; i++) {
    x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
    await x.advance(3000)
  }
  expect(x.prompts.length).toBe(2)
  expect(x.band()?.kind).not.toBe('problem')
})

test('頼み直しのリンクにも、そのときの表示の言語を付ける（頼んだあとに設定を変えていれば、変えたあとの言語）', async () => {
  const x = world({ claudeLanguage: 'japanese' })
  await x.start()
  await pressAndSend(x)
  expect(x.prompts[0].text).toContain('?lang=ja#c=')
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.advance(5000)
  x.files.set(`${STATE}/language.json`, JSON.stringify({ language: 'en' }))
  x.setTicket('KEY9')
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
  await x.advance(1500)
  expect(x.prompts.length).toBe(2)
  expect(x.prompts[1].text).toContain('http://localhost:8801/?lang=en#c=KEY9&s=')
})

// 実機（Task 10 F1）：Claudeは preview_start で鍵の無い場所を読んでから、鍵付きの場所へ navigate する。
// 鍵の無い読み込み（hadKey: false）は開くのに失敗したのではないので、頼み直しに使わない。
test('番が始まってから hadKey: false の need-ticket が来ても頼み直さず、あとで hadKey: true が来たら1回だけ頼み直す', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.advance(2000)
  const pending = x.json(`${VDIR}/open-pending.json`)
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now(), hadKey: false }))
  await x.advance(3000)
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now(), hadKey: false }))
  await x.advance(3000)
  expect(x.prompts.length).toBe(1)
  expect(x.json(`${VDIR}/open-pending.json`)).toEqual(pending)
  expect(x.band()?.kind).not.toBe('problem')
  // 鍵を断られた知らせなら、頼み直しはまだ残っている。
  x.setTicket('KEY9')
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now(), hadKey: true }))
  await x.advance(1500)
  expect(x.prompts.length).toBe(2)
  expect(x.prompts[1].text).toContain('#c=KEY9')
  expect(x.json(`${VDIR}/open-pending.json`)).toEqual({ until: 0 })
})

test('頼んでいないときに hadKey: false の need-ticket が来ても、頼まず、帯も変えない', async () => {
  const x = world({ opened: true, installed: true, running: true })
  await x.start()
  await x.advance(6000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now(), hadKey: false }))
  await x.advance(2000)
  expect(x.prompts.length).toBe(0)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  // 頼み直しの窓が切れたあとでも同じ。
  await pressAndSend(x)
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.nd.turnComplete({ turnId: 't1', answer: '', reason: 'done' })
  await x.advance(3 * MIN)
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now(), hadKey: false }))
  await x.advance(2000)
  expect(x.prompts.length).toBe(1)
  expect(x.band()).toEqual({ kind: 'button', today: false })
})

test('頼んでいないときに hadKey: true の need-ticket が来たら、頼まず、帯を10分だけ案内に変える', async () => {
  const x = world({ opened: true, installed: true, running: true })
  await x.start()
  await x.advance(6000)
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now(), hadKey: true }))
  await x.advance(2000)
  expect(x.prompts.length).toBe(0)
  expect(x.band()).toEqual({ kind: 'problem', text: 'エディターを開き直すには「ノートを開く」を押してください', button: true })
})

// hadKey の無い need-ticket.json（前のサーバー）は、前と同じく「鍵を断られた」とみなす（下のテストや、上の頼み直しのテストはこの形）。
test('頼んでいないときに need-ticket が来ても、Claudeに頼まず、帯を10分だけ案内に変える', async () => {
  const x = world({ opened: true, installed: true, running: true })
  await x.start()
  await x.advance(6000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
  await x.advance(2000)
  expect(x.prompts.length).toBe(0)
  expect(x.band()).toEqual({ kind: 'problem', text: 'エディターを開き直すには「ノートを開く」を押してください', button: true })
  await x.advance(10 * MIN)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  expect(x.prompts.length).toBe(0)
})

test('Claudeの作業中に押して、番が始まるのが3分後でも、頼み直しは届く', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  await x.advance(3 * MIN)
  // まだ番は始まっていない。画面は「開き直しています…」のまま。
  expect(x.json(`${VDIR}/open-pending.json`).until).toBeGreaterThan(x.now())
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.advance(0)
  await x.advance(10_000)
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
  await x.advance(1500)
  expect(x.prompts.length).toBe(2)
  expect(x.prompts[1].text).toContain('#c=KEY1')
})

test('頼んだ番が終わると、帯は opening から button に戻る', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: 'ほかの発言', turnId: 't0' })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.nd.turnComplete({ turnId: 't0' })
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'opening' })
  await x.nd.turnComplete({ turnId: 't1' })
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'button', today: false })

  // 番が終わらなくても、15分たてば戻す。
  const y = world()
  await y.start()
  await pressAndSend(y)
  await y.advance(14 * MIN)
  expect(y.band()).toEqual({ kind: 'opening' })
  await y.advance(MIN + 1000)
  expect(y.band()).toEqual({ kind: 'button', today: false })
})

test('settings.json に periodic.root があるときだけ「今日のノート」を出す', async () => {
  const x = world({ opened: true, installed: true, running: true })
  await x.start()
  await x.advance(6000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  x.files.set(`${VDIR}/settings.json`, JSON.stringify({ periodic: { root: '90_Periodic' } }))
  await x.advance(10_000)
  expect(x.band()).toEqual({ kind: 'button', today: true })
  x.files.set(`${VDIR}/settings.json`, JSON.stringify({ unlisted: [] }))
  await x.advance(10_000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
})

test('/note が登録できなくても、帯と見張りは動く。/notedock で登録し直す', async () => {
  const x = world({ opened: true, installed: true, registerFails: ['note'] })
  await x.start()
  expect(x.log).toContain('command notedock')
  await x.advance(6000)
  expect(x.log).toContain('startServer')
  expect(x.band()).toEqual({ kind: 'button', today: false })

  const y = world({ registerFails: ['note', 'notedock'] })
  await y.start()
  await y.advance(1000)
  expect(y.band()?.kind).toBe('problem')
  expect(y.band()?.text).toContain('/note')
  expect(y.band()?.button).toBe(true)
})

test('/note の場所は、Windowsの区切りでも Vault の中の場所に直す', async () => {
  expect(notePathFrom('C:\\V\\notes\\daily\\a b.md', 'C:\\V\\notes', 'win32')).toBe('daily/a b.md')
  expect(notePathFrom('c:/v/NOTES/x.md', 'C:\\V\\notes', 'win32')).toBe('x.md')
  expect(notePathFrom('daily\\a.md', 'C:\\V\\notes', 'win32')).toBe('daily/a.md')
  expect(notePathFrom('"/V/notes/日記/1.md"', '/V/notes', 'darwin')).toBe('日記/1.md')
  expect(notePathFrom('Home.md', '/V/notes', 'darwin')).toBe('Home.md')
  expect(notePathFrom('', '/V/notes', 'darwin')).toBe('')

  const x = world({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR) // サーバーが一度動いて、Vault別フォルダーがある
  await x.start()
  await x.advance(6000)
  const r = await x.nd.note('/V/notes/daily/a b.md')
  expect(r.text).toContain(`http://localhost:8801/?note=${encodeURIComponent('daily/a b.md')}&lang=ja#c=KEY1&s=${LINK2}`)
  expect(r.text).toContain('Chrome')
  expect(r.text).toContain('このチャットに届きます')
  expect(x.log).toContain(`write ${vaultDirOf({ os: 'darwin', home: HOME, stateDir: STATE, target: 'aarch64-apple-darwin', systemRoot: null }, VID)}/chats/hash-L1/link.json`)
})

test('表示の言語：開くリンクの lang は、保存フォルダーの language.json（en・ja）が先。auto なら Claude Code の language が日本語のときだけ ja', async () => {
  const x = world({ opened: true, installed: true, running: true, claudeLanguage: 'Japanese' })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  expect((await x.nd.note('')).text).toContain('http://localhost:8801/?lang=ja#c=KEY1')
  x.files.set(`${STATE}/language.json`, JSON.stringify({ language: 'en' }))
  expect((await x.nd.note('')).text).toContain('http://localhost:8801/?lang=en#c=KEY1')
  x.files.set(`${STATE}/language.json`, JSON.stringify({ language: 'auto' }))
  expect((await x.nd.note('')).text).toContain('http://localhost:8801/?lang=ja#c=KEY1')
  // 「ノートを開く」で Claude に頼む文のリンクにも付ける。
  x.files.set(`${STATE}/language.json`, JSON.stringify({ language: 'ja' }))
  x.files.set(`${VDIR}/settings.json`, JSON.stringify({ periodic: { root: 'P' } }))
  await pressAndSend(x)
  expect(x.prompts.at(-1)!.text).toContain('?lang=ja#c=')

  const y = world({ opened: true, installed: true, running: true, claudeLanguage: 'javanese' })
  await y.start()
  await y.advance(6000)
  expect((await y.nd.note('')).text).toContain('?lang=en#c=KEY1')
  y.files.set(`${STATE}/language.json`, JSON.stringify({ language: 'ja' }))
  expect((await y.nd.note('')).text).toContain('?lang=ja#c=KEY1')
  y.files.set(`${STATE}/language.json`, '{壊れた')
  // language.json が読めなければ Claude Code の language だけで決める。
  expect((await y.nd.note('')).text).toContain('?lang=en#c=KEY1')
})

test('表示の言語：Vault ごとの settings.json の language は読まない（0.1.8 の途中の置き場所。NoteDock 全体の language.json だけを見る）', async () => {
  const x = world({ opened: true, installed: true, running: true, claudeLanguage: 'Japanese' })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  x.files.set(`${VDIR}/settings.json`, JSON.stringify({ language: 'en' }))
  expect((await x.nd.note('')).text).toContain('?lang=ja#c=KEY1')
  await x.advance(11_000)
  expect(x.nd.lang()).toBe('ja')
  x.files.set(`${STATE}/language.json`, JSON.stringify({ language: 'en' }))
  x.files.set(`${VDIR}/settings.json`, JSON.stringify({ language: 'ja' }))
  expect((await x.nd.note('')).text).toContain('?lang=en#c=KEY1')
})

test('表示の言語：Claude Code の設定を読めなくても en で開く', async () => {
  const x = world({ opened: true, installed: true, running: true })
  x.$.settings.read = async () => {
    throw new Error('読めません')
  }
  await x.start()
  await x.advance(6000)
  expect((await x.nd.note('')).text).toContain('http://localhost:8801/?lang=en#c=KEY1')
})

test('/note はサーバーが止まっていればボタンを案内し、画面のないチャットでは話し相手にならない', async () => {
  const x = world({ opened: true, installed: true, surfaces: [] })
  await x.start()
  await x.advance(12_000)
  const r = await x.nd.note('Home.md')
  expect(r.text).toContain('入力欄の上の『ノートを開く』を押してください')
  expect(r.text).not.toContain('#c=')
  expect(x.log.some(l => l.endsWith('/link.json'))).toBe(false)
  expect(x.log).not.toContain('startServer')
})

test('頼む文、opened.json、open-pending.json、$.store のどれにも合言葉が入らない。opened.json と open-pending.json には鍵も入らない', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.advance(0)
  expect(x.$.store).toBe(undefined) // 代役に $.store は無い。使えば落ちる。
  for (const p of x.prompts) expect(p.text).not.toContain(TOKEN)
  for (const f of [`${STATE}/opened.json`, `${VDIR}/open-pending.json`]) {
    expect(x.files.get(f)).not.toContain(TOKEN)
    expect(x.files.get(f)).not.toContain('KEY1')
  }
  expect(JSON.stringify(x.bands)).not.toContain(TOKEN)
  expect(JSON.stringify(x.bands)).not.toContain('KEY1')
  const r = await x.nd.note('')
  expect(r.text).not.toContain(TOKEN)
})

test('帯：このModの行だけを返し、今日のノートがあればボタンを2つ並べる', () => {
  const el = (tag: string) => (props: any) => ({ tag, props })
  const ui = { Box: el('Box'), Button: el('Button'), Markdown: el('Markdown') }
  const pressed: boolean[] = []
  const two: any = bandTree({ kind: 'button', today: true }, ui, today => pressed.push(today), 'ja')
  expect(two.tag).toBe('Box')
  expect(two.props.key).toBe('notedock-row')
  expect(two.props.children.length).toBe(2)
  expect(JSON.stringify(two)).toContain('今日のノート')
  two.props.children[1].props.onPress()
  expect(pressed).toEqual([true])
  const one: any = bandTree({ kind: 'button', today: false }, ui, () => {})
  expect((JSON.stringify(one).match(/"tag":"Button"/g) ?? []).length).toBe(1)
  const busy: any = bandTree({ kind: 'opening' }, ui, () => {})
  expect(JSON.stringify(busy)).toContain('"dimColor":true')
  expect(JSON.stringify(busy)).not.toContain('"tag":"Button"')
  const problem: any = bandTree({ kind: 'problem', text: '理由', button: true }, ui, () => {}, 'ja')
  expect(JSON.stringify(problem)).toContain('理由')
  expect(JSON.stringify(problem)).toContain('ノートを開く')
  // 言語を渡さなければ英語。
  expect(JSON.stringify(bandTree({ kind: 'button', today: true }, ui, () => {}))).toContain('"label":"Open note"')
  expect(JSON.stringify(bandTree({ kind: 'button', today: true }, ui, () => {}))).toContain(`"label":"Today's note"`)
  const updating = JSON.stringify(bandTree({ kind: 'updating' }, ui, () => {}, 'ja'))
  expect(updating).toContain('新しいバージョンをダウンロードしています…（約80MB）')
  expect(updating).not.toContain('"tag":"Button"')
  expect(JSON.stringify(bandTree({ kind: 'starting' }, ui, () => {}, 'en'))).toContain('Starting NoteDock…')
  expect(JSON.stringify(bandTree({ kind: 'starting' }, ui, () => {}, 'ja'))).toContain('NoteDockを起動しています…')
})

test('表示の言語：language.json の language を変えると、10秒以内に帯を描き直し、/note の返事もその言語になる', async () => {
  const x = world({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  expect(x.nd.lang()).toBe('ja')
  expect((await x.nd.note('')).text).toContain('次のリンクを押してください')
  const drawn = x.bands.length
  x.files.set(`${STATE}/language.json`, JSON.stringify({ language: 'en' }))
  await x.advance(11_000)
  expect(x.nd.lang()).toBe('en')
  // 帯の中身（ボタン）は同じでも、言語が変われば描き直す。
  expect(x.bands.length).toBeGreaterThan(drawn)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  expect((await x.nd.note('')).text).toContain('click the link below')
  // フックのつなぎ：帯を描くときに、そのときの言語を渡す。
  x.files.set(`${STATE}/language.json`, JSON.stringify({ language: 'ja' }))
  await x.advance(11_000)
  expect(x.nd.lang()).toBe('ja')
})

test('表示の言語：見張りを始める前の帯（baseBand）も、言語だけ変わったときは新しいオブジェクトで書く（同じ値の書き込みを飛ばすエンジンでも描き直すため）', async () => {
  const o: Opt = { claudeLanguage: 'japanese' }
  const x = world(o)
  await x.start()
  await x.advance(2000)
  expect(x.nd.lang()).toBe('ja')
  const before = x.band()
  expect(before).toEqual({ kind: 'button', today: false })
  const drawn = x.bands.length
  o.claudeLanguage = 'english'
  await x.advance(11_000)
  expect(x.nd.lang()).toBe('en')
  expect(x.bands.length).toBeGreaterThan(drawn)
  expect(x.band()).toEqual(before)
  expect(x.band()).not.toBe(before)
})

// レビューの指摘（Task 7 review）で足したテスト

test('submit がすぐ返っても、turn.start が3分後なら、その時刻から数えて1回だけ頼み直す', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  // 作業中の番のうしろに並んだだけで、すぐ返った。
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.advance(3 * MIN)
  const started = x.now()
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.advance(0)
  expect(x.json(`${VDIR}/open-pending.json`)).toEqual({ until: started + 2 * MIN })
  await x.advance(10_000)
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
  await x.advance(1500)
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
  await x.advance(3000)
  expect(x.prompts.length).toBe(2)
  expect(x.prompts[1].text).toContain('#c=KEY1')
  expect(x.band()?.kind).not.toBe('problem')
})

test('包まれた文で turn.start が来ても、その頼みの番とみなす', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: `The notedock plugin sent a message: ${x.prompts[0].text}`, turnId: 't1' })
  await x.nd.turnComplete({ turnId: 't1' })
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'button', today: false })
})

test('opening のあいだも見張りは続き、止まったサーバーを起動し直す', async () => {
  const x = world({ opened: true, installed: true, running: true })
  await x.start()
  await x.advance(6000)
  await pressAndSend(x)
  expect(x.band()).toEqual({ kind: 'opening' })
  const before = x.log.filter(l => l === 'startServer').length
  x.srv.running = false
  await x.advance(11_000)
  expect(x.log.filter(l => l === 'startServer').length).toBe(before + 1)
  expect(x.band()).toEqual({ kind: 'opening' })
})

test('押した処理と30秒ごとの見直しが重なっても、Vaultを調べられないとは出さない', async () => {
  // 押したことはあるがファイルが無いフォルダー。ほかのチャットがファイルを置いた直後に、このチャットでも押す。
  const x = world({ opened: true, installed: false, vaultDelayMs: 2000 })
  await x.start()
  await x.advance(29_200)
  x.w.installed = true
  await x.advance(500) // 30秒ごとの見直しが始まり、Vaultを調べている最中
  await pressAndSend(x)
  expect(x.prompts.length).toBe(1)
  expect(JSON.stringify(x.bands)).not.toContain('Vaultを調べられません')
  expect(x.log.filter(l => l === 'registerTools').length).toBe(1)
})

test('opening のあいだに出た案内は、開き終えたあと残りの時間だけ出す', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.advance(3 * MIN) // 頼み直しの窓（2分）を過ぎた
  x.files.set(`${VDIR}/need-ticket.json`, JSON.stringify({ at: x.now() }))
  await x.advance(1500)
  expect(x.band()).toEqual({ kind: 'opening' })
  await x.nd.turnComplete({ turnId: 't1' })
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'problem', text: 'エディターを開き直すには「ノートを開く」を押してください', button: true })
  await x.advance(10 * MIN)
  expect(x.band()).toEqual({ kind: 'button', today: false })
})

test('/note と /notedock の両方が登録できない理由は10分だけ出し、そのあとは今日のノートも出す', async () => {
  const x = world({ opened: true, installed: true, running: true, registerFails: ['note', 'notedock'] })
  x.files.set(`${VDIR}/settings.json`, JSON.stringify({ periodic: { root: 'P' } }))
  await x.start()
  await x.advance(6000)
  expect(x.band()?.kind).toBe('problem')
  await x.advance(10 * MIN)
  expect(x.band()).toEqual({ kind: 'button', today: true })
})

test('/note が別の名前で置き換わって返ったら、/notedock で登録し直す', async () => {
  const x = world({ registerAs: { note: 'other:note' } })
  await x.start()
  expect(x.log).toContain('command notedock')
  await x.advance(1000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
})

test('古い頼みの drop が遅れて来ても、新しく押した回の帯を変えない', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.nd.turnComplete({ turnId: 't1' })
  await x.advance(0)
  await pressAndSend(x)
  expect(x.band()).toEqual({ kind: 'opening' })
  x.prompts[0].resolve({ drop: '古い理由' })
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'opening' })
  // 二度押しの守りも外れない。
  await x.nd.press(false)
  await x.advance(2000)
  expect(x.prompts.length).toBe(2)
})

test('読み込んだら、まず帯を null にする（前の帯を残さない）', async () => {
  const x = world({ root: HOME })
  await x.nd.sessionStart(x.io)
  expect(x.bands).toEqual([null])
})

test('押す前から動いていた見張りの古い答え（動いている）を使わず、押したあとに見直してから頼む', async () => {
  const x = world({ opened: true, installed: true, running: true })
  await x.start()
  await x.advance(6000)
  x.w.findDelayMs = 3000
  for (let i = 0; i < 20 && x.w.findsInFlight === 0; i++) await x.advance(500)
  expect(x.w.findsInFlight).toBe(1)
  x.srv.running = false // 見張りが見たあとで止まった
  await x.nd.press(false)
  await x.advance(1000)
  // 進行中の見張りを待っているあいだは「起動しています」。
  expect(x.w.findsInFlight).toBe(1)
  expect(x.band()).toEqual({ kind: 'starting' })
  for (let i = 0; i < 20 && x.prompts.length === 0; i++) await x.advance(500)
  expect(x.prompts.length).toBe(1)
  const started = x.log.lastIndexOf('startServer')
  expect(started).toBeGreaterThan(-1)
  expect(started).toBeLessThan(x.log.lastIndexOf('submit'))
})

test('同じModで session.start がもう一度来ても、画面があれば帯を描き直す', async () => {
  const x = world()
  await x.start()
  await x.advance(1000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  await x.nd.sessionStart(x.io)
  await x.advance(0)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  expect(x.bands.slice(-2)).toEqual([null, { kind: 'button', today: false }])
})

test('session.start で帯を描き直せなくても、/note の登録と裏の処理は続く', async () => {
  const x = world()
  await x.start()
  await x.advance(1000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  x.io.setBand = async () => {
    throw new Error('帯を書けません')
  }
  const before = x.log.filter(l => l === 'command note').length
  await x.nd.sessionStart(x.io)
  expect(x.log.filter(l => l === 'command note').length).toBe(before + 1)
})

// ---- ツール ----

test('4つのツールは isDeferred: true で登録する', async () => {
  const x = world({ opened: true, installed: true, realTools: true })
  await x.start()
  await x.advance(6000)
  expect(x.toolSpecs.map(s => s.name)).toEqual(['set_appearance', 'set_vault_settings', 'set_language', 'open_note'])
  for (const s of x.toolSpecs) expect(s.isDeferred).toBe(true)
  // 見張りも動いている（登録のあとに続く）。
  expect(x.log).toContain('startServer')
  // 登録したあとは、ツールの呼び出しに答える（見た目は保存フォルダーの appearance.json）。
  const r = await x.nd.useTool('appearance', { fontSize: 18 })
  expect(r.isError).toBeUndefined()
  expect(x.json(`${STATE}/appearance.json`)).toEqual({ fontSize: 18 })
})

test('押していないフォルダーと、画面のないチャットでは登録しない', async () => {
  const notPressed = world({ installed: true, running: true, realTools: true })
  await notPressed.start()
  await notPressed.advance(60_000)
  // /note でVaultを調べても、ツールは登録しない。
  await notPressed.nd.note('')
  await notPressed.advance(1000)
  expect(notPressed.toolSpecs).toEqual([])
  // 登録していないあいだに呼ばれても、何も書かずに案内を返す。
  const before = notPressed.log.filter(l => l.startsWith('write ')).length
  const r = await notPressed.nd.useTool('appearance', { fontSize: 18 })
  expect(r.isError).toBe(true)
  expect(r.result).toContain('Open note')
  expect(notPressed.log.filter(l => l.startsWith('write ')).length).toBe(before)
  expect(notPressed.files.has(`${STATE}/appearance.json`)).toBe(false)

  const noScreen = world({ surfaces: [], opened: true, installed: true, running: true, realTools: true })
  await noScreen.start()
  await noScreen.advance(60_000)
  await noScreen.nd.note('')
  expect(noScreen.toolSpecs).toEqual([])
  expect((await noScreen.nd.useTool('vault', {})).isError).toBe(true)
})

test('初めて押したチャットでは、押したあとに本物の登録を1回だけ行う', async () => {
  const x = world({ realTools: true })
  await x.start()
  expect(x.toolSpecs).toEqual([])
  await pressAndSend(x)
  expect(x.toolSpecs.map(s => s.name)).toEqual(['set_appearance', 'set_vault_settings', 'set_language', 'open_note'])
})

test('ツールを登録できなくても、見張りは始まる', async () => {
  const x = world({ opened: true, installed: true, realTools: true })
  x.$.tool.register = async () => { throw new Error('登録できません') }
  await x.start()
  await x.advance(6000)
  expect(x.log).toContain('startServer')
  expect(x.band()).toEqual({ kind: 'button', today: false })
})

test('フックのつなぎ：4つのツールの呼び出しを、それぞれ nd に渡して結果を返す', async () => {
  const hooks: Record<string, (...a: any[]) => any> = {}
  const catches: Record<string, (...a: any[]) => any> = {}
  const on: any = (name: string, a: any, b?: any) => {
    const key = typeof a === 'function' ? name : `${name} ${JSON.stringify(a)}`
    hooks[key] = typeof a === 'function' ? a : b
    return { catch: (h: any) => { catches[key] = h } }
  }
  const calls: unknown[] = []
  const ios: any[] = []
  const nd: any = {
    useTool: async (which: string, input: unknown, callIo: unknown) => {
      calls.push([which, input])
      ios.push(callIo)
      return { result: `ok ${which}` }
    },
    toolActivity: () => {},
  }
  wire(on, nd)
  const a = await hooks['tool.call {"tool":"mcp__notedock__set_appearance"}']({}, { tool: 'mcp__notedock__set_appearance', fontSize: 16 }, async () => ({ deny: 'x' }))
  const v = await hooks['tool.call {"tool":"mcp__notedock__set_vault_settings"}']({}, { tool: 'mcp__notedock__set_vault_settings' }, async () => ({ deny: 'x' }))
  const l = await hooks['tool.call {"tool":"mcp__notedock__set_language"}']({}, { tool: 'mcp__notedock__set_language', language: 'ja' }, async () => ({ deny: 'x' }))
  const o = await hooks['tool.call {"tool":"mcp__notedock__open_note"}']({}, { tool: 'mcp__notedock__open_note', path: 'a.md' }, async () => ({ deny: 'x' }))
  expect(o).toEqual({ result: 'ok open' })
  expect(a).toEqual({ result: 'ok appearance' })
  expect(v).toEqual({ result: 'ok vault' })
  expect(l).toEqual({ result: 'ok language' })
  expect(calls).toEqual([
    ['appearance', { tool: 'mcp__notedock__set_appearance', fontSize: 16 }],
    ['vault', { tool: 'mcp__notedock__set_vault_settings' }],
    ['language', { tool: 'mcp__notedock__set_language', language: 'ja' }],
    ['open', { tool: 'mcp__notedock__open_note', path: 'a.md' }],
  ])
  // 呼び出しごとに、そのフックの $ から作った口を渡す。
  for (const callIo of ios) {
    expect(typeof callIo.fetch).toBe('function')
    expect(typeof callIo.move).toBe('function')
  }
  // 失敗や時間切れでも、理由を付けて答える。
  for (const key of ['tool.call {"tool":"mcp__notedock__set_appearance"}', 'tool.call {"tool":"mcp__notedock__set_vault_settings"}', 'tool.call {"tool":"mcp__notedock__set_language"}', 'tool.call {"tool":"mcp__notedock__open_note"}']) {
    const r = await catches[key]({}, {}, async () => ({}))
    expect(r.isError).toBe(true)
    expect(r.result).toContain('The NoteDock tool could not return an answer')
  }
})

test('ツールの登録が断られたら、理由を /note に添え、30秒ごとに登録し直す。全部登録できたら理由は消える', async () => {
  const x = world({ opened: true, installed: true, realTools: true })
  const attempts: string[] = []
  let refuse = true
  x.$.tool.register = async (spec: { name: string }) => {
    attempts.push(spec.name)
    if (refuse && spec.name === 'set_vault_settings') throw new Error('名前が重なっています')
    return { tool: `mcp__notedock__${spec.name}` }
  }
  await x.start()
  await x.advance(6000)
  expect(attempts).toEqual(['set_appearance', 'set_vault_settings', 'set_language', 'open_note'])
  // 見張りは始まっている。
  expect(x.log).toContain('startServer')
  const told = (await x.nd.note('')).text
  expect(told).toContain('set_vault_settings（名前が重なっています）')
  expect(told).toContain('#c=') // いつもの返事（リンク）も残る
  expect(told).not.toContain('set_appearance（')
  // 30秒たつと登録し直す。まだ断られれば、理由はそのまま。
  await x.advance(30_000)
  expect(attempts.length).toBe(8)
  expect((await x.nd.note('')).text).toContain('名前が重なっています')
  // 次は通る。理由は消え、そのあとは登録し直さない。
  refuse = false
  await x.advance(30_000)
  expect(attempts.length).toBe(12)
  expect((await x.nd.note('')).text).not.toContain('登録できませんでした')
  await x.advance(90_000)
  expect(attempts.length).toBe(12)
})

test('ツールの呼び出しは、渡された口（そのフックの $ から作ったもの）で読み書きする', async () => {
  const x = world({ opened: true, installed: true, realTools: true })
  await x.start()
  await x.advance(6000)
  const used: string[] = []
  const callIo = {
    ...x.io,
    read: async () => { throw new Error('ENOENT') },
    write: async (p: string) => { used.push(`write ${p}`) },
    move: async (_h: unknown, _from: string, to: string) => { used.push(`move ${to}`); return 0 },
  }
  const r = await x.nd.useTool('appearance', { fontSize: 18 }, callIo)
  expect(r.isError).toBeUndefined()
  expect(used[used.length - 1]).toBe(`move ${STATE}/appearance.json`)
  expect(x.files.has(`${STATE}/appearance.json`)).toBe(false)
})

test('表示の言語：押したあとは set_language として /api/language に頼む。押していないと送らずに Open note の案内を返す', async () => {
  const x = world({ opened: true, installed: true, running: true, realTools: true })
  await x.start()
  await x.advance(6000)
  const sent: string[] = []
  const callIo = {
    ...x.io,
    fetch: async (url: string, init: any) => {
      sent.push(`${init.method} ${url} ${init.body}`)
      return { status: 200, ok: true, text: JSON.stringify({ language: 'ja' }) }
    },
  }
  const r = await x.nd.useTool('language', { language: 'ja' }, callIo)
  expect(r.isError).toBeUndefined()
  expect(JSON.parse(r.result)).toEqual({ language: 'ja' })
  expect(sent.length).toBe(1)
  expect(/^PUT http:\/\/127\.0\.0\.1:\d+\/api\/language \{"language":"ja"\}$/.test(sent[0])).toBe(true)

  const notPressed = world({ installed: true, running: true, realTools: true })
  await notPressed.start()
  await notPressed.advance(60_000)
  const none: string[] = []
  const r2 = await notPressed.nd.useTool('language', { language: 'ja' }, { ...notPressed.io, fetch: async (url: string) => { none.push(url); return { status: 200, ok: true, text: '{}' } } })
  expect(r2.isError).toBe(true)
  expect(r2.result).toContain('Open note')
  expect(none).toEqual([])
})

// ---- 新しいバージョンのModが、古いバージョンのサーバーを入れ替える ----

const count = (x: ReturnType<typeof world>, prefix: string) => x.log.filter(l => l.startsWith(prefix)).length

test('動いているサーバーが古いバージョンなら、止め、すぐに古いバージョンのフォルダーを消し、止まってから自分のバージョンを起動する', async () => {
  const x = world({ opened: true, installed: true, running: true, serverVersion: OLD })
  await x.start()
  await x.advance(1000)
  expect(x.band()).toEqual({ kind: 'replacing' })
  expect(x.log).toContain(`requestShutdown ${MINE}`)
  // 止める指示が通ったら、止まるのを待たずに、古いバージョンのフォルダーを消す。
  expect(x.log.indexOf('removeOldVersions')).toBeGreaterThan(x.log.indexOf(`requestShutdown ${MINE}`))
  expect(x.log).not.toContain('stopped')
  expect(x.log).not.toContain('startServer')
  await x.advance(10_000)
  // 止まってから、自分のバージョンを起動する。
  expect(x.log.indexOf('startServer')).toBeGreaterThan(x.log.indexOf('stopped'))
  expect(x.srv.version).toBe(MINE)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  await x.advance(5 * MIN)
  expect(count(x, 'requestShutdown')).toBe(1)
  expect(count(x, 'startServer')).toBe(1)
})

test('バージョンの見出しのないサーバーは止めず、帯に10分だけ案内を出して、そのまま使う', async () => {
  const x = world({ opened: true, installed: true, running: true, serverVersion: null })
  await x.start()
  await x.advance(1000)
  expect(x.band()).toEqual({ kind: 'problem', text: '古い開発用のサーバーが動いています。このフォルダーのチャットをすべて閉じると入れ替わります', button: true })
  expect(count(x, 'requestShutdown')).toBe(0)
  // そのまま使う（/note のリンクは、そのサーバーを指す）。
  expect((await x.nd.note('')).text).toContain('http://localhost:8801/?lang=ja#c=KEY1')
  await x.advance(10 * MIN)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  await x.advance(10 * MIN)
  expect(x.band()).toEqual({ kind: 'button', today: false }) // 出すのは1回だけ
  expect(count(x, 'requestShutdown')).toBe(0)
  expect(count(x, 'startServer')).toBe(0)
  expect(count(x, 'removeOldVersions')).toBe(0)
})

test('動いているサーバーが同じか新しいバージョンなら、止めずにそのまま使い、自分のフォルダーも消さない', async () => {
  for (const v of [MINE, NEWER]) {
    const x = world({ opened: true, installed: true, running: true, serverVersion: v })
    await x.start()
    await x.advance(30_000)
    expect(count(x, 'requestShutdown')).toBe(0)
    expect(count(x, 'startServer')).toBe(0)
    expect(x.band()).toEqual({ kind: 'button', today: false })
    await pressAndSend(x)
    expect(x.prompts[0].text).toContain('http://localhost:8801')
    expect(count(x, 'requestShutdown')).toBe(0)
    // 新しいバージョンが動いているときは、何も消さない（自分のバージョンのフォルダーは、そのバージョンのチャットが使う）。
    // 同じバージョンが動いているときは、自分より古いものだけを消す（removeOldVersions は自分と新しいものを残す）。
    expect(count(x, 'removeOldVersions')).toBe(v === NEWER ? 0 : 1)
  }
})

test('refused なら1回で、failed・20秒たっても止まらないときは3回やり直してから、帯に理由を出し、そのサーバーを使い続け、もう入れ替えを試さない', async () => {
  const cases: [Opt, string, number][] = [
    [{ shutdown: 'refused' }, 'サーバーに断られました', 1],
    [{ shutdown: 'failed' }, '止める指示が届きませんでした', 3],
    [{ stopAfterMs: null }, '20秒たっても止まりませんでした', 3],
  ]
  for (const [opt, why, tries] of cases) {
    const x = world({ opened: true, installed: true, running: true, serverVersion: OLD, ...opt })
    await x.start()
    if (opt.stopAfterMs === null) {
      await x.advance(15_000)
      expect(x.band()).toEqual({ kind: 'replacing' })
    }
    await x.advance(tries === 1 ? 30_000 : 4 * MIN)
    const b = x.band()
    expect(b?.kind).toBe('problem')
    expect(b?.text).toContain(why)
    expect(b?.text).toContain(tries === 1 ? 'そのまま使っています' : 'アプリを終了して、開き直してください')
    expect(b?.button).toBe(true)
    expect(count(x, 'requestShutdown')).toBe(tries)
    expect(count(x, 'startServer')).toBe(0)
    expect(x.srv.version).toBe(OLD)
    // そのサーバーを使い続ける。
    expect((await x.nd.note('')).text).toContain('http://localhost:8801/?lang=ja#c=KEY1')
    await pressAndSend(x)
    expect(x.prompts[0].text).toContain('http://localhost:8801')
    x.prompts[0].resolve({ text: x.prompts[0].text })
    await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
    await x.nd.turnComplete({ turnId: 't1' })
    // refused の帯は10分で消える。failed・timeout の帯は、このチャットのあいだ出し続ける。
    await x.advance(10 * MIN)
    if (tries === 1) expect(x.band()).toEqual({ kind: 'button', today: false })
    else expect(x.band()?.text).toContain('アプリを終了して、開き直してください')
    await x.advance(10 * MIN)
    expect(count(x, 'requestShutdown')).toBe(tries)
    expect(count(x, 'startServer')).toBe(0)
  }
})

test('入れ替えに3回失敗した帯（アプリを終了して、開き直してください）は、10分を過ぎても出し続ける', async () => {
  const x = world({ opened: true, installed: true, running: true, serverVersion: OLD, stopAfterMs: null })
  await x.start()
  await x.advance(4 * MIN)
  const failed = {
    kind: 'problem',
    text: '古いバージョンのサーバーを入れ替えられませんでした。アプリを終了して、開き直してください（20秒たっても止まりませんでした）',
    button: true,
  }
  expect(x.band()).toEqual(failed)
  await x.advance(11 * MIN)
  expect(x.band()).toEqual(failed)
  await x.advance(60 * MIN)
  expect(x.band()).toEqual(failed)
  expect(count(x, 'requestShutdown')).toBe(3)
})

test('failed（refused 以外）を受けたら、帯に「アプリを終了して、開き直してください」と出す', async () => {
  const x = world({ opened: true, installed: true, running: true, serverVersion: OLD, shutdown: 'failed' })
  await x.start()
  // やり直しのあいだは、帯に失敗を出さない（そのサーバーを使う）。
  await x.advance(MIN)
  expect(count(x, 'requestShutdown')).toBe(2)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  // 3回目も失敗したら、1回だけ出す。
  await x.advance(2 * MIN)
  expect(count(x, 'requestShutdown')).toBe(3)
  expect(x.band()).toEqual({
    kind: 'problem',
    text: '古いバージョンのサーバーを入れ替えられませんでした。アプリを終了して、開き直してください（止める指示が届きませんでした）',
    button: true,
  })
  // refused のときは、いまの文のまま。
  const y = world({ opened: true, installed: true, running: true, serverVersion: OLD, shutdown: 'refused' })
  await y.start()
  await y.advance(6000)
  expect(y.band()).toEqual({
    kind: 'problem',
    text: '古いバージョンのサーバーを入れ替えられなかったので、そのまま使っています（サーバーに断られました）',
    button: true,
  })
})

test('押したことのないフォルダーのチャットや、自分のバージョンのファイルがないチャットは、入れ替えない', async () => {
  const notPressed = world({ installed: true, running: true, serverVersion: OLD })
  await notPressed.start()
  await notPressed.advance(60_000)
  expect(count(notPressed, 'requestShutdown')).toBe(0)
  expect(notPressed.band()).toEqual({ kind: 'button', today: false })

  const noFile = world({ opened: true, installed: false, running: true, serverVersion: OLD })
  await noFile.start()
  await noFile.advance(60_000)
  expect(count(noFile, 'requestShutdown')).toBe(0)
  expect(noFile.log).not.toContain('ensureBinary')
  expect(noFile.band()).toEqual({ kind: 'button', today: false })
})

test('古いバージョンのModは、自分のファイルが残っていても、handover.json が新しいバージョンを指し10分たっていないあいだは、起動し直しもダウンロードもしない', async () => {
  // このチャットのModは OLD。新しいバージョン（MINE）のModが、サーバーを止めたところ。
  const x = world({ mine: OLD, opened: true, installed: true, running: false })
  const handedAt = x.now()
  x.files.set(`${VDIR}/handover.json`, JSON.stringify({ to: MINE, at: handedAt }))
  await x.start()
  await x.advance(30_000)
  expect(count(x, 'startServer')).toBe(0)
  expect(x.band()).toEqual({ kind: 'replacing' })
  // 押しても、ダウンロードも起動もしない。
  await x.nd.press(false)
  await x.advance(3000)
  expect(x.log).not.toContain('ensureBinary')
  expect(count(x, 'startServer')).toBe(0)
  // 新しいバージョンのサーバーが動き出したら、それを使う。
  x.srv.running = true
  x.srv.version = MINE
  x.setTicket('KEY1')
  for (let i = 0; i < 20 && x.prompts.length === 0; i++) await x.advance(500)
  expect(x.prompts.length).toBe(1)
  expect(x.prompts[0].text).toContain('http://localhost:8801')
  expect(count(x, 'requestShutdown')).toBe(0) // 新しいバージョンは止めない
  x.prompts[0].resolve({ text: x.prompts[0].text })
  await x.nd.turnStart({ text: x.prompts[0].text, turnId: 't1' })
  await x.nd.turnComplete({ turnId: 't1' })
  // 新しいサーバーが止まっても、10分たつまでは起動し直さない。
  x.srv.running = false
  await x.advance(handedAt + 9 * MIN - x.now())
  expect(count(x, 'startServer')).toBe(0)
  // 10分たったら、いつもどおり起動し直す（使う人が古いバージョンに戻した場合のため）。
  await x.advance(2 * MIN)
  expect(count(x, 'startServer')).toBe(1)
  expect(x.log).not.toContain('ensureBinary')
})

test('古いバージョンのModは、自分のファイルがなく新しいバージョンのフォルダーがあるとき、帯で新しいチャットを案内する', async () => {
  const guide = { kind: 'problem', text: '新しいバージョンのNoteDockが入っています。新しいチャットを開いてください', button: false }
  // チャットが始まったあとで、新しいバージョンのModがフォルダーを置き、自分のファイルが無い状態になった。
  // 押したことはあるが、まだ自分のファイルの無いフォルダー。
  const x = world({ mine: OLD, opened: true, installed: false })
  await x.start()
  await x.advance(1000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  x.w.superseded = true
  // 押されても、ダウンロードせずに案内する。
  await x.nd.press(false)
  await x.advance(3000)
  expect(x.log).not.toContain('ensureBinary')
  expect(x.band()).toEqual(guide)
  // 押したことのないフォルダーでも同じ（押すと古いバージョンをダウンロードしてしまうため）。
  const y = world({ mine: OLD })
  await y.start()
  await y.advance(1000)
  y.w.superseded = true
  await y.nd.press(false)
  await y.advance(3000)
  expect(y.log).not.toContain('ensureBinary')
  expect(y.band()).toEqual(guide)

  // 見張りの途中で、自分のファイルが消された（新しいバージョンが片づけた）ときも、起動せずに案内する。
  const z = world({ mine: OLD, opened: true, installed: true, running: true })
  await z.start()
  await z.advance(6000)
  z.w.superseded = true
  z.srv.running = false
  await z.advance(10_000)
  expect(count(z, 'startServer')).toBe(0)
  expect(z.band()).toEqual(guide)
  // 新しいバージョンのサーバーが動き出したら、それを使う。
  z.srv.running = true
  z.srv.version = MINE
  await z.advance(6000)
  expect(z.band()).toEqual({ kind: 'button', today: false })
})

test('pid が変わっても古いバージョンが答え続けるなら、入れ替えは失敗とする', async () => {
  const x = world({ opened: true, installed: true, running: true, serverVersion: OLD, stopAfterMs: null })
  await x.start()
  await x.advance(2000)
  expect(x.band()).toEqual({ kind: 'replacing' })
  // 古いバージョンのModが、古いバージョンを起動し直した（pid だけが変わる）。
  x.srv.pid = 999
  x.setTicket('KEY1')
  await x.advance(5000)
  expect(x.band()).toEqual({ kind: 'replacing' })
  expect(count(x, 'startServer')).toBe(0)
  await x.advance(20_000)
  // 1回目の失敗。帯は出さず、30秒後と、その120秒後にやり直す。
  expect(x.band()).toEqual({ kind: 'button', today: false })
  await x.advance(4 * MIN)
  expect(x.band()?.kind).toBe('problem')
  expect(x.band()?.text).toContain('20秒たっても止まりませんでした')
  expect(count(x, 'startServer')).toBe(0)
  expect(count(x, 'requestShutdown')).toBe(3)
})

test('入れ替えに失敗したあと、ほかのチャットが入れ替えた新しいサーバーを見つけたら、失敗の帯を消してそれを使う', async () => {
  const x = world({ opened: true, installed: true, running: true, serverVersion: OLD, shutdown: 'refused' })
  await x.start()
  await x.advance(6000)
  expect(x.band()?.kind).toBe('problem')
  // ほかのチャット（同じバージョンのMod）が入れ替えた。
  x.srv.version = MINE
  x.srv.pid = 500
  x.setTicket('KEY2')
  await x.advance(6000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  expect((await x.nd.note('')).text).toContain('#c=KEY2')
  expect(count(x, 'requestShutdown')).toBe(1)
  expect(count(x, 'startServer')).toBe(0)
  // 自分のバージョンが動いているのを確かめたので、古いバージョンのフォルダーを消す。
  expect(count(x, 'removeOldVersions')).toBe(1)
})

test('Windowsで古いバージョンのフォルダーを消せなかったら、あとでもう一度消す', async () => {
  // 止めたばかりの古いサーバーがまだファイルを使っていると、Windowsでは消せない（removeOldVersions が false を返す）。
  const x = world({ opened: true, installed: true, running: true, serverVersion: OLD, removeFails: 2 })
  await x.start()
  await x.advance(1000)
  expect(count(x, 'removeOldVersions')).toBe(1)
  await x.advance(30_000)
  expect(count(x, 'removeOldVersions')).toBe(3) // 消せるまで消し直す
  await x.advance(5 * MIN)
  expect(count(x, 'removeOldVersions')).toBe(3) // 消せたら、もう消さない

  // 止まらず、自分のバージョンも動かないときは、10秒おきに2分まで消し直す。
  const y = world({ opened: true, installed: true, running: true, serverVersion: OLD, stopAfterMs: null, removeFails: 1000 })
  await y.start()
  await y.advance(1000)
  expect(count(y, 'removeOldVersions')).toBe(1)
  await y.advance(10_000)
  expect(count(y, 'removeOldVersions')).toBe(2)
  // 止める指示を送り直しても（20秒待って止まらなければ、30秒後と、その120秒後）、10秒おきに消し直すのは最初の2分だけ。
  await y.advance(6 * MIN)
  expect(count(y, 'requestShutdown')).toBe(3)
  const n = count(y, 'removeOldVersions')
  expect(n).toBeGreaterThanOrEqual(12)
  expect(n).toBeLessThanOrEqual(14)
  await y.advance(5 * MIN)
  expect(count(y, 'removeOldVersions')).toBe(n)
})

test('チャットが始まったときから、自分のファイルが無く新しいバージョンのフォルダーがあるなら、案内を出さず、押せばダウンロードして起動する', async () => {
  // 新しいバージョンを入れたあとで、古いバージョンのModに戻した。または、作業場所の開発用のMod（0.1.0-dev は 0.1.0 より古い）。
  // 始まったチャットには、入れてあるModが読み込まれるので、このチャットのModを使うのが本人の選択とみなす。
  const newer = '新しいバージョンのNoteDockが入っています'
  for (const opened of [true, false]) {
    const x = world({ mine: OLD, opened, installed: false, superseded: true })
    await x.start()
    await x.advance(1000)
    expect(x.band()).toEqual({ kind: 'button', today: false })
    await pressAndSend(x)
    expect(x.log).toContain('ensureBinary')
    expect(count(x, 'startServer')).toBe(1)
    expect(x.prompts.length).toBe(1)
    // 見張りの途中でサーバーが止まっても、案内せずに起動し直す。
    x.srv.running = false
    await x.advance(6000)
    expect(count(x, 'startServer')).toBe(2)
    expect(JSON.stringify(x.bands)).not.toContain(newer)
    expect((await x.nd.note('')).text).not.toContain(newer)
  }
})

test('自分のバージョンのサーバーが動いているときに古いバージョンのフォルダーを消せなければ、10秒おきに2分まで、そのあとは10分おきに消し直す', async () => {
  // 別のVaultの古いサーバーがまだファイルを使っていると、Windowsでは消せないままになる。5秒ごとに消し直さない。
  const x = world({ opened: true, installed: true, running: true, serverVersion: MINE, removeFails: 100_000 })
  await x.start()
  await x.advance(1000)
  expect(count(x, 'removeOldVersions')).toBe(1)
  await x.advance(10_000)
  expect(count(x, 'removeOldVersions')).toBe(2)
  await x.advance(2 * MIN)
  const n = count(x, 'removeOldVersions')
  expect(n).toBeGreaterThanOrEqual(12)
  expect(n).toBeLessThanOrEqual(14)
  // 2分を過ぎたら10分おき。
  await x.advance(5 * MIN)
  expect(count(x, 'removeOldVersions')).toBeLessThanOrEqual(n + 1)
  await x.advance(55 * MIN)
  const m = count(x, 'removeOldVersions')
  expect(m).toBeGreaterThanOrEqual(n + 5)
  expect(m).toBeLessThanOrEqual(n + 7)
  // 消せたら、もう消さない。
  x.w.removeFails = 0
  await x.advance(10 * MIN)
  const done = count(x, 'removeOldVersions')
  await x.advance(60 * MIN)
  expect(count(x, 'removeOldVersions')).toBe(done)
})

// タスク6A：予備のチャット（~/.claude/spares/ で始まり、あとで選んだフォルダーへ移る）
const SPARE = `${HOME}/.claude/spares/spare-AbCdEf`

function spareWorld(o: Opt = {}) {
  const x = world({ root: SPARE, ...o })
  x.dirs.add(SPARE)
  return x
}

// 予備のチャットが、選んだフォルダーへ移ったことにする（予備のフォルダーは消える）。
function claim(x: ReturnType<typeof world>, to = ROOT) {
  x.w.root = to
  x.dirs.delete(SPARE)
}

test('チャットの開始時と押したときでフォルダーが違えば、押したときのフォルダーで開く', async () => {
  const x = spareWorld()
  await x.start()
  claim(x)
  await pressAndSend(x)
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([ROOT])
  expect(x.prompts.length).toBe(1)
  expect(x.band()?.kind).not.toBe('problem')
})

test('押したとき、refresh.json に差し替えの記録を1件書き足し、20件を超えたら古いものから消す', async () => {
  const x = spareWorld()
  const old = Array.from({ length: 20 }, (_, i) => ({ at: i, from: `/old/${i}`, to: ROOT }))
  x.files.set(`${STATE}/refresh.json`, JSON.stringify(old))
  await x.start()
  claim(x)
  await pressAndSend(x)
  const list = x.json(`${STATE}/refresh.json`)
  expect(list.length).toBe(20)
  expect(list[0].from).toBe('/old/1')
  expect(list[19].from).toBe(SPARE)
  expect(list[19].to).toBe(ROOT)
  expect(typeof list[19].at).toBe('number')
  expect([...x.files.keys()].some(k => k.includes('.tmp-'))).toBe(false)
})

test('refresh.json に書けなくても、差し替えは保ち、押したあとの処理は続く', async () => {
  const x = spareWorld({ refreshFails: true })
  await x.start()
  claim(x)
  await pressAndSend(x)
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([ROOT])
  expect(x.prompts.length).toBe(1)
})

test('取得し直しても予備のフォルダーのままで、そのフォルダーが消えていても、前の判定結果で進み、0.1.0 と同じ帯になる', async () => {
  const x = spareWorld()
  await x.start()
  x.dirs.delete(SPARE) // 予備のフォルダーだけが消え、root は予備のまま
  await x.nd.press(false)
  await x.advance(5_000)
  expect(x.band()?.kind).toBe('problem')
  expect(x.band()?.text).toContain('サーバーのファイルからVaultを調べられませんでした')
  expect(x.files.has(`${STATE}/refresh.json`)).toBe(false)
  // busy が戻り、もう一度押せる
  await x.nd.press(false)
  await x.advance(0)
  expect(x.bands.some(b => b?.kind === 'preparing')).toBe(true)
  expect(x.bands.filter(b => b?.kind === 'preparing').length).toBe(2)
})

test('取得し直しで例外が出ても、前の判定結果で進む', async () => {
  const x = world()
  await x.start()
  x.w.rootThrows = true
  await pressAndSend(x)
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([ROOT])
  expect(x.prompts.length).toBe(1)
})

test('一度開いたあとにフォルダーが変わっても、最初のフォルダーを使い続ける', async () => {
  const x = world()
  await x.start()
  await pressAndSend(x)
  x.dirs.add('/V/other')
  x.w.root = '/V/other'
  await x.nd.note('Home.md')
  expect(x.files.has(`${STATE}/refresh.json`)).toBe(false)
})

test('/note でも、まだ開いていなければフォルダーを取得し直す', async () => {
  const x = spareWorld({ installed: true })
  await x.start()
  claim(x)
  await x.nd.note('Home.md')
  const list = x.json(`${STATE}/refresh.json`)
  expect(list[list.length - 1].to).toBe(ROOT)
})

test('refreshBase が同時に呼ばれても、io.root() は1回だけ呼ばれる', async () => {
  const x = spareWorld({ installed: true })
  await x.start()
  claim(x)
  const before = x.counts.root
  await Promise.all([x.nd.note('Home.md'), x.nd.note('Home.md')])
  expect(x.counts.root - before).toBe(1)
})

test('/note の取り直しの最中に押しても、押した側でもう一度取り直して差し替える', async () => {
  const x = spareWorld()
  await x.start()
  claim(x)
  x.w.rootDelayMs = 2_000
  const note = x.nd.note('Home.md') // /note は busy でないときに取り直し始める
  await x.advance(100) // /note が root() の答えを待っているところまで進める
  await x.nd.press(false) // そのあいだに押す（busy になる）
  for (let i = 0; i < 20 && x.prompts.length === 0; i++) await x.advance(500)
  await note
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([ROOT])
  expect(x.prompts.length).toBe(1)
})

test('前の判定が ok でなければ（ホームなど）、取り直しても差し替えない', async () => {
  const x = world({ root: HOME })
  await x.start()
  x.w.root = ROOT
  await x.nd.note('Home.md')
  expect(x.files.has(`${STATE}/refresh.json`)).toBe(false)
  expect(x.band()).toBe(null)
})

test('差し替えたら、古いフォルダーで調べた Vault の ID を捨て、新しいフォルダーで調べ直す', async () => {
  const x = spareWorld({ installed: true })
  await x.start()
  await x.nd.note('Home.md') // 予備のフォルダーで ID を調べる
  expect(x.vaultRoots[x.vaultRoots.length - 1]).toBe(SPARE)
  claim(x)
  await x.nd.note('Home.md')
  expect(x.vaultRoots[x.vaultRoots.length - 1]).toBe(ROOT)
})


// 0.1.17、BL-068：サブフォルダーで始めたチャットでも、上の階層で開いたことのある Vault を開く（A-004 log-062・log-065）。
const SUB = `${ROOT}/sub`
const opened = (...keys: string[]) => JSON.stringify(Object.fromEntries(keys.map(k => [k, { at: 1 }])))

test('上の Vault：サブフォルダーで始めたチャットで押すと、上の階層の Vault を開き、今日のノートのボタンと Vault の設定を使う', async () => {
  const x = world({ root: SUB, opened: true, installed: true, running: true })
  x.dirs.add(SUB)
  x.files.set(`${VDIR}/settings.json`, JSON.stringify({ periodic: { root: '90_Periodic' } }))
  await x.start()
  await x.advance(6000)
  // 押す前から、上の階層の Vault の見張りを始めている（上の階層のチャットと同じ）
  expect(x.vaultRoots.length).toBeGreaterThan(0)
  expect(x.vaultRoots.every(r => r === ROOT)).toBe(true)
  expect(x.band()).toEqual({ kind: 'button', today: true })
  await pressAndSend(x, true)
  expect(x.prompts.length).toBe(1)
  expect(x.prompts[0]?.text).toContain('today=1')
  // opened.json にはサブフォルダーを足さない
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([ROOT])
  expect(x.vaultRoots.every(r => r === ROOT)).toBe(true)
})

test('上の Vault：記録にチャットのフォルダーと上の階層の両方があれば、上の階層を開く', async () => {
  const x = world({ root: SUB, installed: true })
  x.dirs.add(SUB)
  x.files.set(`${STATE}/opened.json`, opened(SUB, ROOT))
  await x.start()
  await x.advance(6000)
  expect(x.vaultRoots.length).toBeGreaterThan(0)
  expect(x.vaultRoots.every(r => r === ROOT)).toBe(true)
})

test('上の Vault：上の階層に記録がなければ、今と同じくチャットのフォルダーを開いて記録する', async () => {
  const x = world({ root: SUB })
  x.dirs.add(SUB)
  await x.start()
  await pressAndSend(x)
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([SUB])
  expect(x.vaultRoots[x.vaultRoots.length - 1]).toBe(SUB)
})

test('上の Vault：チャットを始めたあとでほかのチャットが上の階層を開いていれば、押したときに上の階層へ差し替える', async () => {
  const x = world({ root: SUB })
  x.dirs.add(SUB)
  await x.start()
  x.files.set(`${STATE}/opened.json`, opened(ROOT))
  await pressAndSend(x)
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([ROOT])
  expect(x.vaultRoots[x.vaultRoots.length - 1]).toBe(ROOT)
})

test('上の Vault：上の階層をたどるときに、フォルダーを読みに行かない（stat の回数がチャットのフォルダーで始めたときと同じ）', async () => {
  const top = world({ opened: true })
  await top.start()
  const sub = world({ root: SUB, opened: true })
  sub.dirs.add(SUB)
  await sub.start()
  expect(sub.counts.stat).toBe(top.counts.stat)
})

test('上の Vault の選び方：いちばん上を選び、区切りの途中では当てない。広すぎるフォルダーは記録にあっても選ばない', () => {
  const mac = { os: 'darwin' as const, home: '/Users/u', stateDir: STATE, target: 'aarch64-apple-darwin' as const, systemRoot: null }
  const rec = (...keys: string[]) => Object.fromEntries(keys.map(k => [k, { at: 1 }]))
  expect(pickVault('/V/notes/a/b', mac, rec('/V/notes/a', '/V/notes'))).toBe('/V/notes')
  expect(pickVault('/V/notes/a/b', mac, rec('/V/notes/a'))).toBe('/V/notes/a')
  expect(pickVault('/V/notes/a/b', mac, rec('/V/notes/a/b'))).toBe('/V/notes/a/b')
  expect(pickVault('/V/notes/a/b', mac, {})).toBe('/V/notes/a/b')
  expect(pickVault('/V/notes2/a', mac, rec('/V/notes'))).toBe('/V/notes2/a')
  expect(pickVault('/Users/u/work/a', mac, rec('/Users/u', '/Users', '/'))).toBe('/Users/u/work/a')
  expect(pickVault('/Users/u/work/a', mac, rec('/Users/u', '/Users/u/work'))).toBe('/Users/u/work')
})

test('上の Vault の選び方：Windows は記録の小文字のキーで照らし、返す場所はチャットのフォルダーの書き方のまま', () => {
  const win = { os: 'win32' as const, home: 'C:\\Users\\u', stateDir: 'C:\\Users\\u\\AppData\\Local\\NoteDock', target: 'x86_64-pc-windows-msvc' as const, systemRoot: 'C:\\Windows' }
  const rec = (...keys: string[]) => Object.fromEntries(keys.map(k => [k, { at: 1 }]))
  expect(pickVault('C:\\Users\\u\\Notes\\Sub', win, rec('c:\\users\\u\\notes'))).toBe('C:\\Users\\u\\Notes')
  expect(pickVault('C:\\Users\\u\\Notes\\Sub', win, rec('c:\\users\\u', 'c:\\', 'c:'))).toBe('C:\\Users\\u\\Notes\\Sub')
  expect(pickVault('D:\\Vault\\Sub', win, rec('d:\\vault'))).toBe('D:\\Vault')
})


// 0.1.17、A-004 log-067 の3A：サブフォルダーで始めたチャットで上の階層の Vault を開いたとき、/note と open_note の相対の場所は、
// まずチャットのフォルダーから見た場所を探し、なければ Vault のいちばん上から見た場所にする（0.1.16 と同じ頼み方で開ける）。
async function subChat() {
  const x = world({ root: `${ROOT}/sub`, opened: true, installed: true, running: true, realTools: true })
  x.dirs.add(`${ROOT}/sub`)
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  const asked: string[] = []
  const exists = x.$.fs.exists
  x.$.fs.exists = async (p: string) => (asked.push(p), exists(p))
  return { x, asked }
}
const noteOf = (s: string) => decodeURIComponent(/[?&]note=([^&#]*)/.exec(s)?.[1] ?? '')

test('上の Vault の相対の場所：チャットのフォルダーにあれば、そこを開く（/note と open_note）', async () => {
  const { x } = await subChat()
  x.files.set(`${ROOT}/sub/resources/x.md`, '')
  expect(noteOf((await x.nd.note('resources/x.md')).text)).toBe('sub/resources/x.md')
  // open_note は、ほかの読み書きと同じく、呼び出しのフックの口（callIo）でノートがあるかを見る。
  const seen: string[] = []
  const callIo: any = { ...x.io, exists: async (p: string) => (seen.push(p), x.io.exists(p)) }
  const r = await x.nd.useTool('open', { path: 'resources/x.md#決めたこと' }, callIo)
  expect(noteOf(r.result)).toBe('sub/resources/x.md')
  expect(seen.filter(p => p.endsWith('.md'))).toEqual([`${ROOT}/sub/resources/x.md`])
  expect(r.result).toContain('anchor=%E6%B1%BA')
})

test('上の Vault の相対の場所：チャットのフォルダーになく Vault のいちばん上にあれば、いちばん上から見た場所を開く', async () => {
  const { x } = await subChat()
  x.files.set(`${ROOT}/top.md`, '')
  expect(noteOf((await x.nd.note('top.md')).text)).toBe('top.md')
  expect(noteOf((await x.nd.useTool('open', { path: 'top' })).result)).toBe('top.md')
})

test('上の Vault の相対の場所：両方にあればチャットのフォルダーのほう。どちらにもなければチャットのフォルダーから見た場所（0.1.16 と同じく、作るのもそこ。A-004 log-068 の2A）', async () => {
  const { x } = await subChat()
  x.files.set(`${ROOT}/sub/both.md`, '')
  x.files.set(`${ROOT}/both.md`, '')
  expect(noteOf((await x.nd.note('both.md')).text)).toBe('sub/both.md')
  expect(noteOf((await x.nd.note('none.md')).text)).toBe('sub/none.md')
  expect(noteOf((await x.nd.useTool('open', { path: 'new/none' })).result)).toBe('sub/new/none.md')
})

test('上の Vault の相対の場所：.. を含む場所はチャットのフォルダーを探さず、今と同じに扱う。絶対パスも今と同じ', async () => {
  const { x, asked } = await subChat()
  x.files.set(`${ROOT}/sub/a.md`, '')
  expect(noteOf((await x.nd.note('../sub/a.md')).text)).toBe('../sub/a.md')
  expect((await x.nd.useTool('open', { path: '../sub/a.md' })).isError).toBe(true)
  expect(noteOf((await x.nd.note(`${ROOT}/a.md`)).text)).toBe('a.md')
  expect(noteOf((await x.nd.note(`${ROOT}/sub/a.md`)).text)).toBe('sub/a.md')
  expect(asked.filter(p => p.endsWith('.md'))).toEqual([])
})

test('上の Vault の相対の場所：チャットのフォルダーが Vault のときは、ノートがあるかを見に行かない', async () => {
  const x = world({ opened: true, installed: true, running: true, realTools: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  const asked: string[] = []
  const exists = x.$.fs.exists
  x.$.fs.exists = async (p: string) => (asked.push(p), exists(p))
  expect(noteOf((await x.nd.note('a/b.md')).text)).toBe('a/b.md')
  expect(noteOf((await x.nd.useTool('open', { path: 'a/b.md' })).result)).toBe('a/b.md')
  expect(asked.filter(p => p.endsWith('.md'))).toEqual([])
})

test('上の Vault の相対の場所：チャットのフォルダーから見た場所の作り方（Windows の区切り、. の段）', () => {
  expect(underChat('resources/x.md', '/V/notes/10/C-002', '/V/notes')).toBe('10/C-002/resources/x.md')
  expect(underChat('./x.md', '/V/notes/sub', '/V/notes')).toBe('sub/x.md')
  expect(underChat('a/../b.md', '/V/notes/sub', '/V/notes')).toBe(null)
  expect(underChat('Resources/x.md', 'C:\\Users\\u\\Notes\\Sub', 'C:\\Users\\u\\Notes')).toBe('Sub/Resources/x.md')
})


test('フックのつなぎ：帯を描くときに、nd のそのときの言語を渡す', async () => {
  const hooks: Record<string, (...a: any[]) => any> = {}
  const on: any = (name: string, a: any, b?: any) => {
    hooks[typeof a === 'function' ? name : `${name} ${JSON.stringify(a)}`] = typeof a === 'function' ? a : b
    return { catch: () => {} }
  }
  let lang = 'ja'
  wire(on, { lang: () => lang, press: async () => {} } as any)
  const el = (tag: string) => (props: any) => ({ tag, props })
  const ui = { Box: el('Box'), Button: el('Button'), Markdown: el('Markdown') }
  const $: any = {
    state: { get: async () => ({ value: { kind: 'button', today: false }, version: 1 }) },
    ui: { resolve: () => ui },
  }
  const render = hooks['ui.render {"component":"AbovePrompt"}']
  expect(JSON.stringify(await render($, { props: {} }, async () => null))).toContain('"label":"ノートを開く"')
  lang = 'en'
  expect(JSON.stringify(await render($, { props: {} }, async () => null))).toContain('"label":"Open note"')
})

test('/note のコマンドの説明は、始まったときの Claude Code の language で書く（Vault の設定はまだ読めない）', async () => {
  const x = world()
  await x.start()
  expect(x.commandSpecs[0]).toEqual({ name: 'note', description: 'ノートをNoteDockで開くリンクを出す（例: /note Home.md）', argumentHint: '[ノートの場所]' })
  const y = world({ claudeLanguage: undefined })
  await y.start()
  expect(y.commandSpecs[0]).toEqual({ name: 'note', description: 'Show a link that opens a note in NoteDock (e.g. /note Home.md)', argumentHint: '[note path]' })
})

test('開くノートのツール（open_note）：/note と同じリンク（鍵とこのチャットの番号つき）を作り、ブラウザパネルで開くよう返す', async () => {
  const x = world({ opened: true, installed: true, running: true, realTools: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  expect(x.toolSpecs.map(s => s.name)).toEqual(['set_appearance', 'set_vault_settings', 'set_language', 'open_note'])
  const r = await x.nd.useTool('open', { path: 'daily/a b' })
  expect(r.isError).toBeUndefined()
  expect(r.result).toContain(`navigate to http://localhost:8801/?note=${encodeURIComponent('daily/a b.md')}&lang=`)
  expect(r.result).toContain('#c=KEY1&s=')
  expect(r.result).not.toContain(TOKEN)
  // 「ノート.md#見出し」は、見出しを anchor= で付ける。# のあとは鍵とチャットの番号だけ（0.1.16）。
  const h = await x.nd.useTool('open', { path: '会議メモ.md#決めたこと' })
  expect(h.result).toContain(`?note=${encodeURIComponent('会議メモ.md')}&anchor=${encodeURIComponent('決めたこと')}&lang=`)
  const hash = /navigate to (\S+)/.exec(h.result)![1].split('#')[1]
  expect(hash.split('&').map(p => p.split('=')[0])).toEqual(['c', 's'])
  // .md# のない「買い物 #1」は、0.1.15 と同じく全体をノートの名前にする（0.1.16、A-004 log-059）。
  const asName = await x.nd.useTool('open', { path: '買い物 #1' })
  expect(asName.result).toContain(`?note=${encodeURIComponent('買い物 #1.md')}&lang=`)
  expect(asName.result).not.toContain('anchor=')
  // 場所がおかしいときは、リンクを作らずに断る。
  const bad = await x.nd.useTool('open', { path: '../outside.md' })
  expect(bad.isError).toBe(true)
  expect(bad.result).toContain("can't be opened")
  expect(bad.result).not.toContain('#c=')
})

test('開くノートのツール：押していないフォルダーでは、リンクを作らずに Open note の案内を返す', async () => {
  const notPressed = world({ installed: true, running: true, realTools: true })
  await notPressed.start()
  await notPressed.advance(60_000)
  const r = await notPressed.nd.useTool('open', { path: 'Home.md' })
  expect(r.isError).toBe(true)
  expect(r.result).toContain('Open note')
  expect(r.result).not.toContain('#c=')
})

test('開くノートのツール：サーバーが止まっていれば、リンクを作らずに Open note の案内を返す', async () => {
  const x = world({ opened: true, installed: true, running: true, realTools: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  const original = x.io.findRunning
  x.io.findRunning = async () => null
  const r = await x.nd.useTool('open', { path: 'Home.md' })
  x.io.findRunning = original
  expect(r.isError).toBe(true)
  expect(r.result).toContain('Open note')
})

test('開くノートのツール：読み書きは呼び出しのフックの口（callIo）で行い、/note はこのチャットの口のまま', async () => {
  const x = world({ opened: true, installed: true, running: true, realTools: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  // このチャットの口（x.io）の全部のメソッドを見張る。呼び出しの口は、同じ働きの別の入れ物にする。
  const chatCalls: string[] = []
  const callCalls: string[] = []
  const orig: Record<string, any> = {}
  for (const k of Object.keys(x.io)) if (typeof (x.io as any)[k] === 'function') orig[k] = (x.io as any)[k]
  const callIo: any = {}
  for (const [k, fn] of Object.entries(orig)) {
    ;(x.io as any)[k] = (...a: any[]) => (chatCalls.push(k), fn(...a))
    callIo[k] = (...a: any[]) => (callCalls.push(k), fn(...a))
  }
  const r = await x.nd.useTool('open', { path: 'Home.md' }, callIo)
  expect(r.isError).toBeUndefined()
  expect(r.result).toContain('#c=KEY1&s=')
  expect(callCalls).toContain('findRunning')
  expect(callCalls).toContain('readServerInfo')
  expect(callCalls).toContain('write') // このチャットの番号の印（link.json）も、呼び出しの口で書く
  // 裏の見回りのタイマーを置くこと（after・every）だけは、このチャットの口のまま。待つものは何も読まない。
  expect(chatCalls.filter(k => k !== 'after' && k !== 'every')).toEqual([])
  // /note は、今までどおりこのチャットの口で読む。
  callCalls.length = 0
  const n = await x.nd.note('Home.md')
  expect(n.text).toContain('#c=KEY1')
  expect(chatCalls).toContain('findRunning')
  expect(callCalls).toEqual([])
})

// 返事の中のノートのリンクの後ろに「NoteDock」を足すための値（chatLinks、0.1.17、BL-069、A-004 log-066）。
// このチャットで NoteDock を開いていて（このチャットが鍵つきのリンクを出した）、サーバーが動いているときだけ値が入る。
test('返事のリンク：押す前は値を入れない。押して開いたあとは、ポート・Vault の場所・OS・言語を入れる。鍵は入れない', async () => {
  const x = world({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  expect(x.band()).toEqual({ kind: 'button', today: false })
  expect(x.chatLinks()).toBe(null)
  await pressAndSend(x)
  await x.advance(1000)
  expect(x.chatLinks()).toEqual({ port: 8801, roots: [ROOT], os: 'darwin', lang: 'ja' })
  expect(JSON.stringify(x.links)).not.toContain('KEY1')
  expect(JSON.stringify(x.links)).not.toContain(TOKEN)
})

test('返事のリンク：/note と open_note で鍵つきのリンクを出したあとも、値を入れる', async () => {
  for (const via of ['note', 'open'] as const) {
    const x = world({ opened: true, installed: true, running: true, realTools: true })
    x.dirs.add(VDIR)
    await x.start()
    await x.advance(6000)
    expect(x.chatLinks()).toBe(null)
    if (via === 'note') expect((await x.nd.note('Home.md')).text).toContain('#c=KEY1')
    else expect((await x.nd.useTool('open', { path: 'Home.md' })).result).toContain('#c=KEY1')
    await x.advance(1000)
    expect(x.chatLinks()).toEqual({ port: 8801, roots: [ROOT], os: 'darwin', lang: 'ja' })
  }
})

test('返事のリンク：サーバーが止まると値を消し、動き出すとまた入れる', async () => {
  const x = world({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  await pressAndSend(x)
  await x.advance(1000)
  expect(x.chatLinks()?.port).toBe(8801)
  x.srv.running = false
  x.io.startServer = async () => ({ held: true }) as any // 起動し直しは待たせる
  await x.advance(6000)
  expect(x.log).not.toContain('startServer')
  expect(x.chatLinks()).toBe(null)
})

test('返事のリンク：Mod を読み込み直して番号が $.state から戻っても、サーバーがこのModより古い版（版が分からないものも）のあいだは値を入れない', async () => {
  for (const [version, port] of [[OLD, null], [null, null], [MINE, 8801], [NEWER, 8801]] as const) {
    const x = world({ opened: true, installed: true, running: true })
    x.dirs.add(VDIR)
    await x.start()
    await x.advance(6000)
    await pressAndSend(x)
    await x.advance(1000)
    expect(x.chatLinks()?.port).toBe(8801)
    // 同じ $.state とファイルのまま、Mod だけを読み込み直す。サーバーは入れ替えを断る。
    const y = world({ opened: true, installed: true, running: true, serverVersion: version, shutdown: 'refused' })
    for (const [k, v] of x.files) if (k.startsWith(VDIR)) y.files.set(k, v)
    y.dirs.add(VDIR)
    const saved = await x.io.loadLink()
    expect(typeof saved).toBe('string')
    await y.io.saveLink(saved)
    await y.start()
    await y.advance(60_000)
    expect(y.chatLinks()?.port ?? null).toBe(port)
  }
})

test('返事のリンク：チャットが終わると値を消す。/clear では残す', async () => {
  const x = world({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  await pressAndSend(x)
  await x.advance(1000)
  await x.nd.sessionEnd('clear')
  await x.advance(1000)
  expect(x.chatLinks()?.port).toBe(8801)
  await x.nd.sessionEnd('other')
  await x.advance(1000)
  expect(x.chatLinks()).toBe(null)
})

test('返事のリンク：チャットのフォルダーの書き方がたどった先と違えば、両方を Vault の場所に入れる', async () => {
  const x = world({ opened: true, installed: true, running: true, root: '/link/notes' })
  x.dirs.add(VDIR)
  const stat = x.$.fs.stat
  x.$.fs.stat = async (p: string) => (p === '/link/notes' ? { realPath: ROOT, size: 0, mtimeMs: 0 } : stat(p))
  await x.start()
  await x.advance(6000)
  await pressAndSend(x)
  await x.advance(1000)
  expect(x.chatLinks()?.roots).toEqual([ROOT, '/link/notes'])
})

// 0.1.17 の2つの直しを合わせたところ：上の階層の Vault を開いたチャットでは、返事のリンクの Vault の場所も上の階層にする（BL-068 と BL-069）。
test('返事のリンク：サブフォルダーで始めたチャットで上の階層の Vault を開いたら、Vault の場所は上の階層（チャットのフォルダーではない）', async () => {
  const x = world({ root: `${ROOT}/sub`, opened: true, installed: true, running: true })
  x.dirs.add(`${ROOT}/sub`)
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(6000)
  await pressAndSend(x)
  await x.advance(1000)
  expect(x.chatLinks()?.roots).toEqual([ROOT])
})

test('返事のリンク：サブフォルダーのチャットで書き方がたどった先と違えば、上の階層の Vault を書き方のほうでも入れる', async () => {
  const x = world({ opened: true, installed: true, running: true, root: '/link/notes/sub' })
  x.dirs.add(VDIR)
  const stat = x.$.fs.stat
  x.$.fs.stat = async (p: string) => (p === '/link/notes/sub' ? { realPath: `${ROOT}/sub`, size: 0, mtimeMs: 0 } : stat(p))
  await x.start()
  await x.advance(6000)
  await pressAndSend(x)
  await x.advance(1000)
  expect(x.chatLinks()?.roots).toEqual([ROOT, '/link/notes'])
})

test('Vault の書き方：チャットのフォルダーの書き方の終わりから、Vault より下の部分を外す。終わりが合わなければ、たどった先の Vault', () => {
  expect(vaultAsWritten('/link/notes/sub', '/V/notes/sub', '/V/notes/sub')).toBe('/link/notes/sub')
  expect(vaultAsWritten('/link/notes/sub', '/V/notes/sub', '/V/notes')).toBe('/link/notes')
  expect(vaultAsWritten('/link/notes/sub/', '/V/notes/sub', '/V/notes')).toBe('/link/notes')
  expect(vaultAsWritten('/link/a/b', '/V/notes/real/b', '/V/notes')).toBe('/V/notes') // 下の部分にリンクがある
  expect(vaultAsWritten('/Link/Notes/Sub', '/V/notes/sub', '/V/notes')).toBe('/Link/Notes')
  expect(vaultAsWritten('c:/vault/sub', 'C:\\Vault\\Sub', 'C:\\Vault')).toBe('c:/vault')
  expect(vaultAsWritten('/sub', '/V/notes/sub', '/V/notes')).toBe('/V/notes')
})

test('フックのつなぎ：返事を描くときは、デスクトップで値があるときだけリンクを足し、ほかは受け取ったまま渡す', async () => {
  const hooks: Record<string, (...a: any[]) => any> = {}
  const on: any = (name: string, a: any, b?: any) => {
    hooks[typeof a === 'function' ? name : `${name} ${JSON.stringify(a)}`] = typeof a === 'function' ? a : b
    return { catch: () => {} }
  }
  wire(on, { lang: () => 'ja' } as any)
  let value: any = { port: 8801, roots: [ROOT], os: 'darwin', lang: 'ja' }
  const $: any = { state: { get: async () => ({ value, version: 1 }) } }
  const render = hooks['ui.render {"component":"AssistantMessage"}']
  const props = { text: `見て：[計画](${ROOT}/plan.md)`, isFirstOfReply: true, isSummary: true }
  const passed: any[] = []
  const next = async (e: any) => (passed.push(e), 'drawn')
  await render($, { surface: 'desktop', props }, next)
  expect(passed[0].props.text).toBe(`見て：[計画](${ROOT}/plan.md) [NoteDock](http://localhost:8801/?note=plan.md&lang=ja)`)
  expect(passed[0].props.isSummary).toBe(true)
  for (const surface of ['terminal', 'vscode', 'mobile']) {
    const e = { surface, props }
    await render($, e, next)
    expect(passed[passed.length - 1]).toBe(e)
  }
  value = null
  const e = { surface: 'desktop', props }
  await render($, e, next)
  expect(passed[passed.length - 1]).toBe(e)
})

test('起動に3回失敗して止まった見張りは、10分ごとに黙って試し直す。そのあいだも帯は止まったときの理由のまま（0.1.18、log-076）', async () => {
  const x = world({ opened: true, installed: true, running: false })
  x.dirs.add(VDIR)
  x.io.startServer = async () => {
    x.log.push('startServer')
    throw new Error('起動できません')
  }
  await x.start()
  // 1回目、30秒後、さらに120秒後の3回で止まる。
  await x.advance(200_000)
  const stopped = x.band()
  expect(stopped?.kind).toBe('problem')
  const tries = () => x.log.filter(l => l === 'startServer').length
  expect(tries()).toBe(3)
  await x.advance(5 * 60_000)
  expect(tries()).toBe(3)
  // 止まってから10分で、もう一度試す。帯は「起動中」に替えない。
  await x.advance(5 * 60_000 + 6000)
  expect(tries()).toBeGreaterThanOrEqual(4)
  expect(x.band()).toEqual(stopped)
  // 試し直しも3回失敗したら、また10分待つ（帯は変えない）。
  await x.advance(200_000)
  const again = tries()
  await x.advance(5 * 60_000)
  expect(tries()).toBe(again)
  expect(x.band()).toEqual(stopped)
  expect(x.bands.some((b: any) => b?.kind === 'starting' && x.bands.indexOf(b) > x.bands.indexOf(stopped))).toBe(false)
  // 試し直しで動き出したら、帯は戻る。
  x.io.startServer = async () => {
    x.log.push('startServer')
    x.srv.running = true
    return { kind: 'started' } as any
  }
  await x.advance(10 * 60_000 + 210_000)
  expect(x.band()?.kind).not.toBe('problem')
})

test('試し直しのあと一度動いてから、また止まったときも、止まり直した時刻から10分あける（0.1.18、3回目のレビュー）', async () => {
  const x = world({ opened: true, installed: true, running: false })
  x.dirs.add(VDIR)
  let ok = false
  x.io.startServer = async () => {
    x.log.push('startServer')
    if (!ok) throw new Error('起動できません')
    x.srv.running = true
    return { kind: 'started' } as any
  }
  await x.start()
  await x.advance(200_000) // 3回失敗して止まる
  const tries = () => x.log.filter(l => l === 'startServer').length
  expect(tries()).toBe(3)
  ok = true
  await x.advance(10 * 60_000) // 10分後の試し直しで動き出す
  expect(tries()).toBe(4)
  expect(x.band()?.kind).not.toBe('problem')
  // 動いたあと、また止まって3回失敗する。
  ok = false
  x.srv.running = false
  // 止まり直すのは、このあと150秒ほど（見張りの数え方は server.ts）。
  await x.advance(300_000)
  const stoppedAgain = tries()
  expect(x.band()?.kind).toBe('problem')
  // 止まり直してから10分たつまでは試さない（ここで止まってから570秒ほど）。
  await x.advance(7 * 60_000)
  expect(tries()).toBe(stoppedAgain)
  await x.advance(60_000)
  expect(tries()).toBeGreaterThan(stoppedAgain)
})

test('押していないチャットの印（0.1.18、log-077）：押したことのあるフォルダーなら書くが、返事のリンクは出さない。押したことのないフォルダーと、ターミナルだけのチャットでは書かない', async () => {
  const linkFiles = (x: any) => [...x.files.keys()].filter((k: string) => k.endsWith('/link.json'))
  const x = world({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(60_000)
  expect(linkFiles(x).length).toBe(1)
  const link = JSON.parse(x.files.get(linkFiles(x)[0]))
  expect(link.binds).toEqual([])
  expect(link.closed).toBe(undefined)
  expect(x.chatLinks()).toBe(null)
  // 押したら、返事のリンクが出る（0.1.17 と同じ）。
  await pressAndSend(x)
  await x.advance(1000)
  expect(x.chatLinks()?.port).toBe(8801)
  // 押したことのないフォルダー（Vault が分からない）では書かない。
  const other = world({ opened: false, installed: true, running: true })
  other.dirs.add(VDIR)
  await other.start()
  await other.advance(60_000)
  expect(linkFiles(other).length).toBe(0)
  // ターミナルだけのチャットは送り先になれないので、書かない。
  const term = world({ opened: true, installed: true, running: true, surfaces: ['terminal'] })
  term.dirs.add(VDIR)
  await term.start()
  await term.advance(60_000)
  expect(linkFiles(term).length).toBe(0)
})

// 0.1.18、4回目のレビュー：予備のチャットが Vault へ移ったら、押さなくても印を書く
const linkFilesOf = (x: any): string[] => [...x.files.keys()].filter((k: string) => k.endsWith('/link.json'))

test('予備のチャット：予備のフォルダーのままのあいだは印を書かず、Vault へ移ったら、押さなくても30秒ごとの見直しで印を書く', async () => {
  const x = spareWorld({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR)
  await x.start()
  await x.advance(120_000)
  expect(linkFilesOf(x).length).toBe(0)
  expect(x.files.has(`${STATE}/refresh.json`)).toBe(false)
  claim(x)
  await x.advance(45_000)
  expect(linkFilesOf(x).length).toBe(1)
  const link = JSON.parse(x.files.get(linkFilesOf(x)[0]!)!)
  expect(link.project).toBe(ROOT.split('/').at(-1))
  expect(link.binds).toEqual([])
  expect(x.prompts.length).toBe(0)
})

test('予備のチャット：押したことのないフォルダーへ移っても、印は書かない', async () => {
  const x = spareWorld({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR)
  x.dirs.add('/V/other')
  await x.start()
  claim(x, '/V/other')
  await x.advance(120_000)
  expect(linkFilesOf(x).length).toBe(0)
})

test('予備のチャット：30秒ごとの取り直しの最中に押しても、開く頼みは1回で、移った先の Vault を開く', async () => {
  const x = spareWorld({ opened: true, installed: true, running: true })
  x.dirs.add(VDIR)
  await x.start()
  claim(x)
  x.w.rootDelayMs = 2_000
  const before = x.counts.root
  for (let i = 0; i < 80 && x.counts.root === before; i++) await x.advance(500) // 見直しが root() の答えを待つところまで進める
  expect(x.counts.root).toBe(before + 1)
  await x.nd.press(false)
  for (let i = 0; i < 20 && x.prompts.length === 0; i++) await x.advance(500)
  await x.advance(5_000)
  expect(x.prompts.length).toBe(1)
  expect(Object.keys(x.json(`${STATE}/opened.json`))).toEqual([ROOT])
  expect(linkFilesOf(x).length).toBe(1)
})

// ---- 新しい版のModが届いたときの、自動のダウンロードと切り替え（0.1.19、log-083 の 3C）----
const BUTTON = { kind: 'button', today: false }
const FAILED = { kind: 'problem', text: '新しいバージョンをダウンロードできませんでした。「ノートを開く」を押すと、もう一度試します', button: true }
const kinds = (x: ReturnType<typeof world>) => x.bands.map(b => b?.kind)

test('自動の切り替え：押したことのあるフォルダーで古いバージョンだけがあると、押さなくても1回だけダウンロードして起動し、Claudeには頼まない', async () => {
  const x = world({ opened: true, autoOk: true })
  x.w.ensureDelayMs = 40_000 // 30秒ごとの見直しをまたぐ
  await x.start()
  expect(x.band()).toEqual({ kind: 'updating' })
  await x.advance(39_000)
  expect(x.band()).toEqual({ kind: 'updating' })
  expect(x.log).not.toContain('startServer')
  await x.advance(10_000)
  expect(x.band()).toEqual(BUTTON)
  expect(count(x, 'ensureBinary')).toBe(1)
  expect(count(x, 'startServer')).toBe(1)
  // ダウンロードのあとは「起動しています」に続き、ボタンへは起動したあとに戻る。
  expect(kinds(x).filter((k, i, a) => k !== a[i - 1])).toEqual(['updating', 'starting', 'button'])
  await x.advance(5 * MIN)
  expect(count(x, 'ensureBinary')).toBe(1)
  expect(x.prompts.length).toBe(0)
})

test('自動の切り替え：一度も押していないフォルダーでは、古いバージョンがあっても、押すまでダウンロードしない', async () => {
  const x = world({ autoOk: true })
  await x.start()
  await x.advance(20 * MIN)
  expect(x.log).not.toContain('ensureBinary')
  expect(x.band()).toEqual(BUTTON)
  await pressAndSend(x)
  expect(count(x, 'ensureBinary')).toBe(1)
})

test('自動の切り替え：失敗したら、1分後と10分後にもう一度だけ試し、3回で止めて失敗の帯を出す。押せばまた試す', async () => {
  for (const ensure of ['problem', 'throws'] as const) {
    const x = world({ opened: true, autoOk: true })
    x.w.ensure = ensure
    const from = x.now()
    const until = (ms: number) => x.advance(from + ms - x.now())
    await x.start()
    await until(1000)
    expect(count(x, 'ensureBinary')).toBe(1)
    expect(x.band()).toEqual(BUTTON) // 次を待つあいだは、ふだんのボタン
    await until(59_000)
    expect(count(x, 'ensureBinary')).toBe(1)
    await until(95_000) // 1分たったあとの、30秒ごとの見直し
    expect(count(x, 'ensureBinary')).toBe(2)
    expect(x.band()).toEqual(BUTTON)
    await until(60_000 + 599_000)
    expect(count(x, 'ensureBinary')).toBe(2)
    await until(95_000 + 635_000)
    expect(count(x, 'ensureBinary')).toBe(3)
    expect(x.band()).toEqual(FAILED)
    await x.advance(60 * MIN)
    expect(count(x, 'ensureBinary')).toBe(3)
    expect(x.band()).toEqual(FAILED)
    x.w.ensure = 'ok'
    await pressAndSend(x)
    expect(count(x, 'ensureBinary')).toBe(4)
    expect(x.prompts.length).toBe(1)
  }
})

test('自動の切り替え：3回で止めたあとでも、ほかのチャットがファイルを置けば、押さずに動き出す', async () => {
  const x = world({ opened: true, autoOk: true })
  x.w.ensure = 'problem'
  await x.start()
  await x.advance(15 * MIN)
  expect(x.band()).toEqual(FAILED)
  x.w.installed = true
  await x.advance(35_000)
  expect(count(x, 'ensureBinary')).toBe(3)
  expect(count(x, 'startServer')).toBe(1)
  expect(x.band()).toEqual(BUTTON)
})

test('自動の切り替え：置いてあるファイルを確かめられなかったときは、ダウンロードせず、失敗にも数えない。確かめられたら動き出す', async () => {
  const x = world({ opened: true, autoOk: true, installed: 'unchecked' })
  await x.start()
  await x.advance(20 * MIN)
  expect(x.log).not.toContain('ensureBinary')
  expect(x.band()).toEqual({ kind: 'problem', text: text('ja', 'install.unchecked'), button: true })
  x.w.installed = true
  await x.advance(35_000)
  expect(count(x, 'startServer')).toBe(1)
  expect(x.log).not.toContain('ensureBinary')
})

test('自動の切り替え：壊れていたので消したときは、ダウンロードし直す', async () => {
  const x = world({ opened: true, autoOk: true, installed: 'problem' })
  await x.start()
  await x.advance(10_000)
  expect(count(x, 'ensureBinary')).toBe(1)
  expect(count(x, 'startServer')).toBe(1)
})

test('自動の切り替え：画面のないチャットでは始めない。10秒を過ぎてから、知らせなしで画面が付いても、30秒以内に始める（アプリでもターミナルでも）', async () => {
  for (const surface of ['desktop', 'terminal']) {
    const x = world({ opened: true, autoOk: true, surfaces: [] })
    await x.start()
    await x.advance(5 * MIN)
    expect(x.log).not.toContain('ensureBinary')
    expect(x.band()).toBe(null)
    x.w.surfaces = [surface]
    await x.advance(35_000)
    expect(count(x, 'ensureBinary')).toBe(1)
    expect(count(x, 'startServer')).toBe(1)
  }
})

test('画面を見直すタイマーは、同じModに session.start がまた来ても1つのまま', async () => {
  const x = world({ surfaces: [] })
  let asked = 0
  x.$.session.surfaces = async () => { asked++; return [] }
  await x.start()
  await x.advance(12_000)
  await x.start()
  await x.advance(12_000)
  asked = 0
  await x.advance(5 * MIN)
  expect(asked).toBe(10)
})

test('自動の切り替え：ダウンロードの途中で押しても、自動の側は増えず、開く頼みは1回', async () => {
  const x = world({ opened: true, autoOk: true })
  x.w.ensureDelayMs = 20_000
  await x.start()
  await x.advance(5000)
  await x.nd.press(false)
  expect(x.band()).toEqual({ kind: 'preparing' })
  await x.advance(40_000)
  expect(count(x, 'ensureBinary')).toBe(2) // 自動の1回と、押した1回（本物ではロックで1つになる）
  expect(count(x, 'startServer')).toBe(1)
  expect(x.prompts.length).toBe(1)
})

test('自動の切り替え：調べているあいだに押されたら、自動の側は始めない', async () => {
  const x = world({ opened: true, autoOk: false })
  await x.start()
  x.io.canAutoUpdate = async () => {
    await x.nd.press(false) // 調べているあいだに押された
    return true
  }
  x.w.ensureDelayMs = 5000
  await x.advance(60_000)
  expect(count(x, 'ensureBinary')).toBe(1) // 押した側だけ
  expect(x.prompts.length).toBe(1)
})

test('自動の切り替え：ダウンロードのあいだに、押したことのないフォルダーへ移ったら、起動しない', async () => {
  const x = spareWorld({ autoOk: true })
  x.files.set(`${STATE}/opened.json`, JSON.stringify({ [SPARE]: { at: 1 } }))
  x.dirs.add('/V/other')
  x.w.ensureDelayMs = 50_000
  await x.start()
  expect(x.band()).toEqual({ kind: 'updating' })
  claim(x, '/V/other')
  await x.advance(3 * MIN)
  expect(count(x, 'ensureBinary')).toBe(1)
  expect(x.vaultRoots).toEqual([])
  expect(x.log).not.toContain('startServer')
  expect(x.band()).toEqual(BUTTON)
})

test('自動の切り替え：30秒ごとの見直しより早くダウンロードが終わっても、始める前にフォルダーを取り直し、前の Vault では起動しない', async () => {
  for (const pressed of [false, true]) {
    for (const { moveMs, tookMs } of [{ moveMs: 1200, tookMs: 3500 }, { moveMs: 100, tookMs: 1000 }, { moveMs: 35_000, tookMs: 50_000 }]) {
      const x = spareWorld({ autoOk: true })
      x.files.set(`${STATE}/opened.json`, JSON.stringify({ [SPARE]: { at: 1 }, ...(pressed ? { '/V/other': { at: 1 } } : {}) }))
      x.dirs.add('/V/other')
      x.w.ensureDelayMs = tookMs
      await x.start()
      await x.advance(moveMs)
      x.w.root = '/V/other' // 前のフォルダーは残っている
      await x.advance(tookMs - moveMs + 100)
      expect(x.vaultRoots).toEqual([])
      expect(x.band()).toEqual(BUTTON)
      await x.advance(3 * MIN)
      // 移った先で前に押していれば、次の見直しから、そちらの Vault で動き出す。
      expect(x.vaultRoots).toEqual(pressed ? ['/V/other'] : [])
      expect(count(x, 'ensureBinary')).toBe(1)
      expect(count(x, 'startServer')).toBe(pressed ? 1 : 0)
    }
  }
})

test('自動の切り替え：ダウンロードしたファイルで Vault を調べられなければ、「起動しています」のまま残さず理由を出す', async () => {
  const x = world({ opened: true, autoOk: true })
  x.w.ensureDelayMs = 1000
  await x.start()
  x.dirs.delete(ROOT)
  await x.advance(2000)
  expect(x.band()).toEqual({ kind: 'problem', text: text('ja', 'register.vaultCheckFailed'), button: true })
})

test('自動の切り替え：置いたファイルがあとで消されても（ウイルス対策の隔離など）、取り直すのは3回まで', async () => {
  const x = world({ opened: true, autoOk: true })
  x.io.ensureBinary = async () => {
    x.log.push('ensureBinary')
    return { bin: BIN } // 置けたと返るが、installedBinary は見つけられないまま
  }
  x.dirs.delete(ROOT) // 起動できない（Vault を調べられない）
  x.io.canonicalRoot = async () => ROOT
  await x.start()
  await x.advance(50_000)
  expect(count(x, 'ensureBinary')).toBe(1)
  await x.advance(30 * MIN)
  expect(count(x, 'ensureBinary')).toBe(3)
  expect(x.band()).toEqual({ kind: 'problem', text: text('ja', 'register.vaultCheckFailed'), button: true })
})
