// app/src/tag-colors.mjs の文字（タグの色の名前と、settings.json の tags.colors の確かめ）。キーは「tag-colors.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'tag-colors.red': 'Red',
    'tag-colors.orange': 'Orange',
    'tag-colors.yellow': 'Yellow',
    'tag-colors.green': 'Green',
    'tag-colors.blue': 'Blue',
    'tag-colors.purple': 'Purple',
    'tag-colors.error.notObject': 'tags.colors is not an object',
    'tag-colors.error.emptyName': 'tags.colors has a tag with an empty name',
    'tag-colors.error.separator': ', ',
    'tag-colors.error.badColor': "The color for {name} in tags.colors can't be used (use one of {colors}): {value}",
  },
  ja: {
    'tag-colors.red': '赤',
    'tag-colors.orange': 'オレンジ',
    'tag-colors.yellow': '黄',
    'tag-colors.green': '緑',
    'tag-colors.blue': '青',
    'tag-colors.purple': '紫',
    'tag-colors.error.notObject': 'tags.colorsがオブジェクトではありません',
    'tag-colors.error.emptyName': 'tags.colorsに名前が空のタグがあります',
    'tag-colors.error.separator': '・',
    'tag-colors.error.badColor': 'tags.colorsの{name}の色が使えません（{colors}のどれかにしてください）：{value}',
  },
}
