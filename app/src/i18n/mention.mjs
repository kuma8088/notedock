// app/src/mention.mjs の文字。キーは「mention.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'mention.selection': 'Selected lines',
    'mention.line': 'Line {from}',
    'mention.lines': 'Lines {from}–{to}',
    'mention.selection.text': '{range}: {excerpt}',
    'mention.selection.note': '{note} · {range}',
    'mention.selection.dirty': 'Unsaved changes may shift the lines',
    'mention.current': 'Current note · {path}',
    'mention.heading.lines': '{range} in {path} (line numbers in the file)',
    'mention.heading.saved': 'Lines of the saved file (unsaved changes not included)',
  },
  ja: {
    'mention.selection': '選んでいる行',
    'mention.line': '{from}行目',
    'mention.lines': '{from}〜{to}行目',
    'mention.selection.text': '{range}：{excerpt}',
    'mention.selection.note': '{note} の{range}',
    'mention.selection.dirty': '保存前の変更で行がずれることがあります',
    'mention.current': '開いているノート · {path}',
    'mention.heading.lines': '{path} の{range}（ファイルの行番号）',
    'mention.heading.saved': '保存した中身の行です（保存していない変更は入りません）',
  },
}
