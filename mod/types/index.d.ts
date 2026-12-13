// 入力欄の上の帯に出すもの。null なら帯を出さない。
export type Band =
  | { kind: 'button'; today: boolean } // 「ノートを開く」（と「今日のノート」）
  | { kind: 'preparing' } // 準備しています…（初めてのときは、約80MBをダウンロードします）
  | { kind: 'updating' } // 新しいバージョンをダウンロードしています…（押さずに切り替えるとき。0.1.19）
  | { kind: 'starting' } // NoteDockを起動しています…
  | { kind: 'opening' } // 開いています…（Claudeの作業が終わると開きます）
  | { kind: 'replacing' } // 新しいバージョンに入れ替えています…
  | { kind: 'problem'; text: string; button: boolean } // 理由。button が true なら「ノートを開く」も出す
  | null

// 返事の中のノートのリンクの後ろに「NoteDock」のリンクを足すときに使う値（0.1.17、BL-069）。null なら足さない。
// roots は Vault の場所（たどった先の場所と、チャットのフォルダーの書き方が違えば両方）。合言葉や鍵は入れない。
export type ChatLinks = { port: number; roots: string[]; os: 'darwin' | 'win32'; lang: 'en' | 'ja' } | null

declare module 'claude-code' {
  interface PluginState {
    notedock: {
      band: Band
      // このチャットとエディターを結び付ける番号（推測できない43文字）。Modを読み込み直しても残す。null は、まだ作っていない・チャットが終わった。
      chatLink: string | null
      chatLinks: ChatLinks
    }
  }
}
