// 表示の言語と、Modの文字の表（0.1.8。本人の決定 A-004 log-023・log-024）。
// 言語は en と ja。決めるのはここ（resolveLang）だけで、エディターには開くリンクの ?lang= で渡す（open.ts の editorUrl）。
// 1. 保存フォルダーの language.json の language が en か ja なら、それ（エディターの設定の画面で選ぶ。NoteDock 全体で1つ）。
// 2. auto か書いていなければ、Claude Code の設定の language が日本語を指すときだけ ja、それ以外は en。
//    Claude Code の language は自由に書ける文字なので、japanese・Japanese・ja・ja-JP・日本語 などを日本語とみなす。
// Claude アプリの表示の言語は、Mod からは読めない（0.1.8 の調べ）。
// 文字は text(lang, 'ファイル名.名前', { 差し込み }) で引く。表は下の TABLES に、en と ja で同じキーを置く（i18n.test.ts が確かめる）。

export type Lang = 'en' | 'ja'
export type LangSetting = 'auto' | Lang

export const LANGS: readonly Lang[] = ['en', 'ja']

// Claude Code の language を日本語とみなす書き方（小文字にしてから比べる）。ja-JP・ja_JP のような地域つきも日本語。
const JAPANESE_NAMES = new Set(['japanese', 'ja', '日本語', 'にほんご', 'nihongo'])

export function isJapaneseName(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const name = value.trim().toLowerCase()
  return JAPANESE_NAMES.has(name) || /^ja[-_][a-z]{2}$/.test(name)
}

// language.json の中身から language を読む。en・ja 以外（auto、書いていない、知らない値）は auto。
export function langSettingOf(settings: unknown): LangSetting {
  const value = settings && typeof settings === 'object' ? (settings as Record<string, unknown>).language : undefined
  return value === 'en' || value === 'ja' ? value : 'auto'
}

// 表示の言語を決める。settings は language.json の中身（読めなければ null）、claudeLanguage は Claude Code の設定の language。
export function resolveLang(settings: unknown, claudeLanguage: unknown): Lang {
  const setting = langSettingOf(settings)
  if (setting !== 'auto') return setting
  return isJapaneseName(claudeLanguage) ? 'ja' : 'en'
}

// Modの文字の表。キーは「ファイル名.名前」（例：register.pressHint）。en と ja のキーをそろえる。
// 載せるのは本人に見える文字（帯、知らせ、/note の返事、エディターのチャット欄に出す文）。
// Claude に読ませる文（ツールの説明と結果、「ノートを開く」の頼み、チャットの添え書き）は英語だけで、表に入れない（本人の決定 A-004 log-024）。
// 英語の文が続けて並ぶところ（/note の返事の添え書き）は、英語の側の頭に空白を入れてある。
export const TABLES: Record<Lang, Record<string, string>> = {
  en: {
    'register.openNote': 'Open note',
    'register.todayNote': "Today's note",
    'register.preparing': 'Preparing… (the first time, this downloads about 80 MB)',
    'register.starting': 'Starting NoteDock…',
    'register.opening': 'Opening… (opens when Claude finishes its current work)',
    'register.replacing': 'Switching to the new version…',
    'register.updating': 'Downloading the new version… (about 80 MB)',
    'register.updateFailed': "Couldn't download the new version. Press “Open note” to try again",
    'register.network': "NoteDock can't be used in a network folder",
    'register.hint': 'Press “Open note” to reopen the editor',
    'register.press': 'Press “Open note” above the message box.',
    'register.legacy': 'An old development server is running. Close all chats in this folder to replace it',
    'register.newer': 'A newer version of NoteDock is installed. Open a new chat',
    'register.newerSentence': 'A newer version of NoteDock is installed. Open a new chat.',
    'register.whyRefused': 'the server refused',
    'register.whyFailed': 'the stop request did not get through',
    'register.whyTimeout': 'it did not stop within 20 seconds',
    'register.replaceRefused': "Couldn't replace the old server version, so it's still in use ({why})",
    'register.replaceFailed': "Couldn't replace the old server version. Quit the app and open it again ({why})",
    'register.vaultCheckFailed': "Couldn't check the vault with the server file. Press “Open note” again.",
    'register.stateDirFailed': "Couldn't create the storage folder. Press “Open note” again.",
    'register.serverDidNotStart': "The NoteDock server didn't start. Press “Open note” again.",
    'register.folderUnusable': "NoteDock can't be used in this folder",
    'register.askFailed': "Couldn't ask Claude ({why})",
    'register.openFailed': "Couldn't open ({why})",
    'register.linkFailed': "couldn't create the chat link",
    'register.tabLinked': 'A NoteDock tab connected to this chat',
    'register.toolFailure': '{name} ({reason})',
    'register.listSeparator': '; ',
    'register.toolsFailed': "Couldn't register the NoteDock tools that Claude uses: {list}. Retrying every 30 seconds.",
    'register.renamed': '{command} was registered under a different name',
    'register.commandsFailed': "Couldn't register /note and /notedock ({why})",
    'register.sendFailed': "Couldn't send to the chat. ({why})",
    'register.noScreen': "this chat's window isn't open",
    'register.tooLate': 'too much time passed, so it was not sent',
    'register.slashUnavailable': "/{name} can't be used from the NoteDock chat. Only skills and your own commands work",
    'register.slashOnly': "Text starting with / is treated as a command, so it can't be sent. If it isn't a command, add another character at the start",
    'register.noteCommand': 'Show a link that opens a note in NoteDock (e.g. /note Home.md)',
    'register.notedockCommand': 'Show a link that opens a note in NoteDock (e.g. /notedock Home.md)',
    'register.noteArg': '[note path]',
    'register.noteSkip': "NoteDock can't be used in this folder.",
    'register.noteLink': 'To open NoteDock, click the link below. It may open in Chrome. The link works only once, for up to 10 minutes, and stops working if you open NoteDock another way first, such as with “Open note”.',
    'register.noteLinkPath': 'To open {path}, click the link below. It may open in Chrome. The link works only once, for up to 10 minutes, and stops working if you open NoteDock another way first, such as with “Open note”.',
    'register.noteChat': ' Messages you send from the chat in the editor opened with this link arrive in this chat.',
    'register.noteTerminal': " This chat is open only in the terminal, so the editor's chat can't send messages to it. (That works when you open the link from a chat with a window, such as the Claude app.)",
    'install.unsupported': "This OS isn't supported yet.",
    'install.corrupt': 'The server file was damaged or replaced, so it was deleted. Press “Open note” to download it again.',
    'install.unchecked': "Couldn't check the server file. Press “Open note” again.",
    'install.noSha': "This computer can't compute file checksums. See the troubleshooting section in the README",
    'install.cantWrite': "Couldn't write to the storage folder. Press “Open note” again.",
    'install.mismatch': "The downloaded server file didn't match the expected size or checksum, so it was deleted. Press “Open note” again.",
    'install.curlSpawn': "Couldn't download the server file (curl couldn't start). Press “Open note” again.",
    'install.curlExit': "Couldn't download the server file (curl exit code {code}). Press “Open note” again.",
    'install.unknownCode': 'unknown',
    'install.notReady': "Couldn't prepare the server file. Press “Open note” again.",
    'platform.windowsEnv': "Can't read the Windows environment variables (LOCALAPPDATA, USERPROFILE, SystemRoot)",
    'platform.homeEnv': "Can't read the HOME environment variable",
    'server.startFailed': "Couldn't start the NoteDock server ({reason})",
    'server.noAnswerOther': "No answer after 2 minutes. Couldn't find the other chat's server.",
    'server.noAnswer': 'No answer after 2 minutes. {detail}',
    'server.noReason': 'no reason was given',
    'server.badRoot': "The vault folder can't be used. {detail}",
    'server.exitCode': 'Exit code {code}. {detail}',
    'server.cannotSpawn': "Can't start the program",
    'server.cannotCheck': "Can't check its state",
    'server.stoppedEarly': 'It stopped right after starting',
    'server.startHung': "Starting didn't finish",
    'server.startCrashed': 'Starting failed',
    'chat.title': '{project} · “{short}”',
    'chat.lineOne': 'Line {line}',
    'chat.lineRange': 'Lines {from}–{to}',
    'chat.lineNote': '{note} · {range}',
    'chat.lineDescription': 'NoteDock',
    'chat.lineDescriptionDirty': 'NoteDock · unsaved changes may shift the lines',
    'chat-log.read': 'Read files',
    'chat-log.write': 'Edit files',
    'chat-log.bash': 'Commands',
    'chat-log.search': 'Search',
    'chat-log.browser': 'Browser',
    'chat-log.agent': 'Subagent',
    'chat-log.web': 'Web',
    'chat-log.skill': 'Skill',
    'chat-log.tool': 'Tool',
    'chat-log.count': '{kind} ×{n}',
    'chat-log.separator': ' · ',
    'chat-log.image': '(image)',
  },
  ja: {
    'register.openNote': 'ノートを開く',
    'register.todayNote': '今日のノート',
    'register.preparing': '準備しています…（初めてのときは、約80MBをダウンロードします）',
    'register.starting': 'NoteDockを起動しています…',
    'register.opening': '開いています…（Claudeの作業が終わると開きます）',
    'register.replacing': '新しいバージョンに入れ替えています…',
    'register.updating': '新しいバージョンをダウンロードしています…（約80MB）',
    'register.updateFailed': '新しいバージョンをダウンロードできませんでした。「ノートを開く」を押すと、もう一度試します',
    'register.network': 'ネットワーク上のフォルダーでは使えません',
    'register.hint': 'エディターを開き直すには「ノートを開く」を押してください',
    'register.press': '入力欄の上の『ノートを開く』を押してください。',
    'register.legacy': '古い開発用のサーバーが動いています。このフォルダーのチャットをすべて閉じると入れ替わります',
    'register.newer': '新しいバージョンのNoteDockが入っています。新しいチャットを開いてください',
    'register.newerSentence': '新しいバージョンのNoteDockが入っています。新しいチャットを開いてください。',
    'register.whyRefused': 'サーバーに断られました',
    'register.whyFailed': '止める指示が届きませんでした',
    'register.whyTimeout': '20秒たっても止まりませんでした',
    'register.replaceRefused': '古いバージョンのサーバーを入れ替えられなかったので、そのまま使っています（{why}）',
    'register.replaceFailed': '古いバージョンのサーバーを入れ替えられませんでした。アプリを終了して、開き直してください（{why}）',
    'register.vaultCheckFailed': 'サーバーのファイルからVaultを調べられませんでした。もう一度「ノートを開く」を押してください。',
    'register.stateDirFailed': '保存フォルダーを作れませんでした。もう一度「ノートを開く」を押してください。',
    'register.serverDidNotStart': 'NoteDockのサーバーが動き出しませんでした。もう一度「ノートを開く」を押してください。',
    'register.folderUnusable': 'このフォルダーでは使えません',
    'register.askFailed': 'Claudeに頼めませんでした（{why}）',
    'register.openFailed': '開けませんでした（{why}）',
    'register.linkFailed': '番号を作れませんでした',
    'register.tabLinked': 'NoteDock のタブがつながりました',
    'register.toolFailure': '{name}（{reason}）',
    'register.listSeparator': '、',
    'register.toolsFailed': 'Claudeが使うNoteDockのツールを登録できませんでした：{list}。30秒ごとに登録し直しています。',
    'register.renamed': '{command} は別の名前で登録されました',
    'register.commandsFailed': '/note と /notedock を登録できませんでした（{why}）',
    'register.sendFailed': 'チャットへ送れませんでした。（{why}）',
    'register.noScreen': 'このチャットの画面が開いていません',
    'register.tooLate': '時間がたったので送りませんでした',
    'register.slashUnavailable': '/{name} は NoteDock のチャット欄からは使えません。使えるのはスキルと自分で作ったコマンドです',
    'register.slashOnly': '/ で始まる文はコマンドとして扱われるので送れません。コマンドでなければ、先頭に別の文字を足してください',
    'register.noteCommand': 'ノートをNoteDockで開くリンクを出す（例: /note Home.md）',
    'register.notedockCommand': 'ノートをNoteDockで開くリンクを出す（例: /notedock Home.md）',
    'register.noteArg': '[ノートの場所]',
    'register.noteSkip': 'このフォルダーでは NoteDock を使えません。',
    'register.noteLink': 'NoteDockを開くには、次のリンクを押してください。Chromeで開くことがあります。リンクは一度しか使えません。使えるのは長くて10分で、先に「ノートを開く」などで開くと使えなくなります。',
    'register.noteLinkPath': '{path} を開くには、次のリンクを押してください。Chromeで開くことがあります。リンクは一度しか使えません。使えるのは長くて10分で、先に「ノートを開く」などで開くと使えなくなります。',
    'register.noteChat': 'このリンクで開いたエディターのチャット欄から送った文は、このチャットに届きます。',
    'register.noteTerminal': 'このチャットはターミナルだけで開いているので、エディターのチャット欄からこのチャットへは送れません（送れるのは、Claudeアプリなど画面のあるチャットから開いたときです）。',
    'install.unsupported': 'このOSにはまだ対応していません。',
    'install.corrupt': 'サーバーのファイルが壊れているか、差し替えられていたので消しました。「ノートを開く」を押すと、ダウンロードし直します。',
    'install.unchecked': 'サーバーのファイルを確かめられませんでした。もう一度「ノートを開く」を押してください。',
    'install.noSha': 'このパソコンでファイルの指紋を調べられません。READMEの「困ったとき」を見てください',
    'install.cantWrite': '置き場に書けませんでした。もう一度「ノートを開く」を押してください。',
    'install.mismatch': 'ダウンロードしたサーバーのファイルの大きさか指紋が合わなかったので、使わずに消しました。もう一度「ノートを開く」を押してください。',
    'install.curlSpawn': 'サーバーのファイルをダウンロードできませんでした（curl を起動できません）。もう一度「ノートを開く」を押してください。',
    'install.curlExit': 'サーバーのファイルをダウンロードできませんでした（curl の終了コード {code}）。もう一度「ノートを開く」を押してください。',
    'install.unknownCode': '不明',
    'install.notReady': 'サーバーのファイルを用意できませんでした。もう一度「ノートを開く」を押してください。',
    'platform.windowsEnv': 'Windowsの環境変数（LOCALAPPDATA・USERPROFILE・SystemRoot）が読めません',
    'platform.homeEnv': '環境変数 HOME が読めません',
    'server.startFailed': 'NoteDockのサーバーを起動できませんでした（{reason}）',
    'server.noAnswerOther': '2分たっても答えませんでした。ほかのチャットのサーバーが見つかりません。',
    'server.noAnswer': '2分たっても答えませんでした。{detail}',
    'server.noReason': '理由は出ませんでした',
    'server.badRoot': 'Vaultの場所が使えません。{detail}',
    'server.exitCode': '終了コード {code}。{detail}',
    'server.cannotSpawn': 'プログラムを起動できません',
    'server.cannotCheck': '状態を確かめられません',
    'server.stoppedEarly': '起動してすぐ止まりました',
    'server.startHung': '起動の処理が終わりませんでした',
    'server.startCrashed': '起動の処理が失敗しました',
    'chat.title': '{project} ·「{short}」',
    'chat.lineOne': '{line}行目',
    'chat.lineRange': '{from}〜{to}行目',
    'chat.lineNote': '{note} の{range}',
    'chat.lineDescription': 'NoteDock',
    'chat.lineDescriptionDirty': 'NoteDock · 保存前の変更で行がずれることがあります',
    'chat-log.read': 'ファイルを読む',
    'chat-log.write': 'ファイルを書く',
    'chat-log.bash': 'コマンド',
    'chat-log.search': '探す',
    'chat-log.browser': 'ブラウザ',
    'chat-log.agent': '別のAIに頼む',
    'chat-log.web': 'ウェブを調べる',
    'chat-log.skill': 'スキル',
    'chat-log.tool': 'ツール',
    'chat-log.count': '{kind} {n}回',
    'chat-log.separator': '・',
    'chat-log.image': '（画像）',
  },
}

// 文字を引く。params の {名前} を差し込む。その言語の表になければ en、それもなければキーをそのまま返す。
export function text(lang: Lang, key: string, params?: Record<string, string | number>): string {
  const found = TABLES[lang]?.[key] ?? TABLES.en[key]
  if (typeof found !== 'string') return key
  if (!params) return found
  return found.replace(/\{(\w+)\}/g, (all, name: string) => (Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : all))
}
