// app/server の知らせの文字。キーは「server.」で始める（test/i18n.test.mjs が確かめる）。
// サーバーは画面の言語を知らないので en で動く（テストは ja）。
export default {
  en: {
    'server.language.invalid': 'language must be auto, en, or ja: {value}',
  },
  ja: {
    'server.language.invalid': 'languageはauto・en・jaのどれかにしてください：{value}',
  },
}
