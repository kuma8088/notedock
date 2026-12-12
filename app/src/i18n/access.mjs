// app/src/access.mjs の文字。キーは「access.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'access.partner.none': 'This editor isn’t connected to a Claude chat. Open or start a chat in your notes folder in the Claude app. If it still isn’t connected after a little while, press “Open note” there.',
    'access.partner.gone': "The connected chat can't be found (it may have been closed, or the app was restarted or /clear was used). Open or start a chat in your notes folder in the Claude app. If it still isn’t connected after a little while, press “Open note” there.",
    'access.sendFailed': "Couldn't send. Reload the editor and try again.",
  },
  ja: {
    'access.partner.none': 'このエディターは、Claudeのチャットとつながっていません。Claudeアプリで、ノートのフォルダーのチャットを開くか始めてください。少し待ってもつながらなければ、そのチャットで「ノートを開く」を押してください。',
    'access.partner.gone': 'つながっていたチャットが見つかりません（チャットを閉じたか、/clear やアプリの開き直しのあとかもしれません）。Claudeアプリで、ノートのフォルダーのチャットを開くか始めてください。少し待ってもつながらなければ、そのチャットで「ノートを開く」を押してください。',
    'access.sendFailed': '送れませんでした。エディターを読み込み直して確かめてください。',
  },
}
