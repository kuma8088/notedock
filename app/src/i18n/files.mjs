// app/src/files.mjs の文字。キーは「files.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'files.slash': "Names can't contain “/”. Choose the folder below.",
    'files.empty': 'Enter a name.',
    'files.dot': "Names can't start with a dot.",
    'files.exists': 'A note with this name already exists here.',
  },
  ja: {
    'files.slash': '名前に「/」は使えません。場所は下で選んでください。',
    'files.empty': '名前を入れてください。',
    'files.dot': '点で始まる名前は使えません。',
    'files.exists': 'この場所には同じ名前のノートがあります。',
  },
}
