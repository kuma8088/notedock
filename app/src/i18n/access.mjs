// app/src/access.mjs の文字。キーは「access.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'access.partner.none': 'This editor isn’t connected to a Claude chat. To send, open the chat you want in the Claude app, then press “Open note” or reopen NoteDock from a /note link.',
    'access.partner.gone': "The connected chat can't be found (it may have been closed, or the app was restarted or /clear was used). Open the chat in the Claude app and press “Open note” again.",
    'access.sendFailed': "Couldn't send. Reload the editor and try again.",
  },
  ja: {
    'access.partner.none': 'このエディターは、Claudeのチャットとつながっていません。Claudeアプリで送りたいチャットを開き、「ノートを開く」を押すか /note のリンクから開き直すと送れます。',
    'access.partner.gone': 'つながっていたチャットが見つかりません（チャットを閉じたか、/clear やアプリの開き直しのあとかもしれません）。Claudeアプリで送りたいチャットを開き、「ノートを開く」を押し直してください。',
    'access.sendFailed': '送れませんでした。エディターを読み込み直して確かめてください。',
  },
}
