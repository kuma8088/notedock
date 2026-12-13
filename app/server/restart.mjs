// Claude アプリを終了して開き直す（0.1.19、log-084。Mac だけ）。
// 頼むのは Cmd+Q と同じふつうの終了で、強制終了はしない。相手は、ここに書いた Claude アプリだけ。
import { execFile, spawn } from 'node:child_process'

// 動いている Claude アプリの数と、1つに決まるときは番号・場所・起動の時刻を読む。読むだけで、アプリには何も送らない。
export const LOOK_SCRIPT = `ObjC.import('AppKit')
function run() {
  const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('com.anthropic.claudefordesktop')
  const count = Number(apps.count)
  if (count !== 1) return JSON.stringify({ count, startedAt: null })
  const app = apps.objectAtIndex(0)
  const at = app.launchDate
  return JSON.stringify({ count, pid: Number(app.processIdentifier), path: ObjC.unwrap(app.bundleURL.path), startedAt: at.isNil() ? null : Number(at.timeIntervalSince1970) * 1000 })
}`
export function lookUpApp() {
  return new Promise((resolve) => {
    execFile('/usr/bin/osascript', ['-l', 'JavaScript', '-e', LOOK_SCRIPT], { timeout: 10_000 }, (error, stdout) => {
      try {
        resolve(error ? null : JSON.parse(stdout))
      } catch {
        resolve(null)
      }
    })
  })
}

// 文字を、シェルにそのまま渡せる形に囲む（プログラムの中の doShellScript で使う）。
export const quote = (s) => "'" + s.replace(/'/g, "'\\''") + "'"

// 終了を頼み、なくなるのを待って開き直すプログラム。サーバーはアプリと一緒に止まるので、切り離して動かす。
// 引数：番号、場所、聞く文、開く、開かない、開けなかったときの文
// 1行目は、プロセスの一覧でこの役だけを見つける目印。プログラムの中に置くので、テストでは写しの目印だけを替えられ、本物の役と取り違えない。
export const RESTART_SCRIPT = `// notedock-restart
ObjC.import('AppKit')
ObjC.bindFunction('kill', ['int', ['int', 'int']])
const quote = ${quote}
function run([pidText, path, askText, yes, no, failText]) {
  const ID = 'com.anthropic.claudefordesktop'
  const pid = Number(pidText)
  const mine = Number($.NSProcessInfo.processInfo.processIdentifier)
  const me = Application.currentApplication(); me.includeStandardAdditions = true
  const out = cmd => { try { return me.doShellScript(cmd) } catch { return '' } }
  const wait = s => $.NSThread.sleepForTimeInterval(s)
  const up = () => Number($.NSRunningApplication.runningApplicationsWithBundleIdentifier(ID).count) > 0

  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid)
  if (app.isNil() || ObjC.unwrap(app.bundleIdentifier) !== ID) return
  const start = Date.now()
  if (!app.terminate) return
  while ($.kill(pid, 0) === 0) {                          // あるかを見るだけで、合図は送らない
    if (Date.now() - start > 3 * 3600_000) return         // 3時間で、何もせずに終わる
    wait(0.5)
  }
  const late = Date.now() - start > 120_000               // 2分を過ぎたら、聞いてから開く

  // いちばん新しく押したものだけが続ける。番号を読めなければ、止まらずに続ける
  const newest = out("/usr/bin/pgrep -a -n -f '[n]otedock-restart'")
  if (/^[0-9]+$/.test(newest) && newest !== String(mine)) return

  // アプリ自身の更新の入れ替えが終わるまで待つ。更新が待っていなければ、すぐ進む
  const ship = Date.now()
  while (/"PID" = /.test(out('/bin/launchctl list ' + ID + '.ShipIt')) && Date.now() - ship < 60_000) wait(0.5)

  if (up()) return
  if (late) {
    try {
      const r = me.displayDialog(askText, { buttons: [no, yes], defaultButton: yes })
      if (r.buttonReturned !== yes || up()) return
    } catch { return }
  }
  for (let i = 0; i < 3; i++) {                           // 1回目は場所で、2回目からは名前で開く
    out(i === 0 ? '/usr/bin/open ' + quote(path) : '/usr/bin/open -b ' + ID)
    wait(3)
    if (up()) return
  }
  me.displayDialog(failText, { buttons: ['OK'], defaultButton: 'OK' })
}`

// macOS の小さな窓の文。聞く文、開く、開かない、開けなかったときの文の順。
export const WINDOW_TEXT = {
  ja: [
    'NoteDock の更新のために、Claude アプリを開き直しますか？',
    '開く',
    '開かない',
    'Claude アプリを開き直せませんでした。「アプリケーション」フォルダーから Claude を開いてください。',
  ],
  en: [
    'Open the Claude app again to finish updating NoteDock?',
    'Open',
    "Don't open",
    "Couldn't open the Claude app again. Open Claude from your Applications folder.",
  ],
}

// script はテストで、練習用のアプリを相手にした写しに替えるため。受け口からは渡さない。
// シェルがすぐ終わるので、プログラムはサーバーの子ではなくなる。アプリがチャットのプロセスをまとめて止めても、巻き込まれない。
export function launchRestart({ pid, path }, language, script = RESTART_SCRIPT) {
  // open で開いたアプリは、呼んだ側の環境変数を引き継ぐ。チャットの CLAUDECODE などが入らないように絞る。
  const env = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' }
  for (const name of ['HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'SSH_AUTH_SOCK']) if (process.env[name]) env[name] = process.env[name]
  const args = ['-e', script, String(pid), path, ...(WINDOW_TEXT[language] ?? WINDOW_TEXT.en)]
  const child = spawn('/bin/sh', ['-c', '/usr/bin/osascript -l JavaScript "$@" </dev/null >/dev/null 2>&1 &', 'sh', ...args], { detached: true, stdio: 'ignore', env })
  child.on('error', (error) => console.error(error.message))
  child.unref()
}
