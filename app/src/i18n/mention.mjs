// app/src/mention.mjs の文字。キーは「mention.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'mention.selection': 'Selected lines',
    'mention.line': 'line {from}',
    'mention.lines': 'lines {from}–{to}',
    'mention.selection.label': '{word}: {note}, {range}',
    'mention.fileLines': 'Line numbers in the file',
    'mention.fileLines.dirty': 'Line numbers in the file. Unsaved changes may shift the lines',
    'mention.current': 'Current note · {path}',
    'mention.heading.lines': '{path}, {range} (line numbers in the file)',
    'mention.heading.saved': 'Lines of the saved file (unsaved changes not included)',
  },
  ja: {
    'mention.selection': '選んでいる行',
    'mention.line': '{from}行目',
    'mention.lines': '{from}〜{to}行目',
    'mention.selection.label': '{word}：{note} の{range}',
    'mention.fileLines': 'ファイルの行番号です',
    'mention.fileLines.dirty': 'ファイルの行番号です。保存していない変更があるので、行がずれることがあります',
    'mention.current': '開いているノート · {path}',
    'mention.heading.lines': '{path} の{range}（ファイルの行番号）',
    'mention.heading.saved': '保存した中身の行です（保存していない変更は入りません）',
  },
}
