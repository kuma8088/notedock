// app/src/relink.mjs の文字。キーは「relink.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'relink.names.separator': ', ',
    'relink.names.more': '{names}, and others',
    'relink.notes.one': '{count} note',
    'relink.notes.other': '{count} notes',
    'relink.links.one': '{count} [[ ]] link',
    'relink.links.other': '{count} [[ ]] links',
    'relink.kept': "Can't rewrite {links} in {notes}, so they're left unchanged ({names}). Links left unchanged point to another note or are broken, so fix them by hand.",
    'relink.keptProps.one': "The goal and parent of {count} task note can't be rewritten, so the current values are kept ({names}). Fix them in that task note's properties.",
    'relink.keptProps.other': "The goal and parent of {count} task notes can't be rewritten, so the current values are kept ({names}). Fix them in each task note's properties.",
    'relink.keptLocked.one': "The [[ ]] links and goal and parent in {count} note will point to another note or break if left as they are ({names}). This editor can't rewrite that note, so fix it in another app.",
    'relink.keptLocked.other': "The [[ ]] links and goal and parent in {count} notes will point to another note or break if left as they are ({names}). This editor can't rewrite those notes, so fix them in another app.",
  },
  ja: {
    'relink.names.separator': '、',
    'relink.names.more': '{names} など',
    'relink.notes.one': '{count}件のノート',
    'relink.notes.other': '{count}件のノート',
    'relink.links.one': '{count}か所の [[ ]] のリンク',
    'relink.links.other': '{count}か所の [[ ]] のリンク',
    'relink.kept': '{notes}にある、{links}は、書き換えられないので、そのまま残します（{names}）。残したリンクは別のノートを指すか切れるので、手で直してください。',
    'relink.keptProps.one': '{count}件のタスクのノートの goal・parent は書き直せないので、今の値のまま残します（{names}）。残した値は、そのタスクのノートのプロパティ欄で直してください。',
    'relink.keptProps.other': '{count}件のタスクのノートの goal・parent は書き直せないので、今の値のまま残します（{names}）。残した値は、そのタスクのノートのプロパティ欄で直してください。',
    'relink.keptLocked.one': '{count}件のノートの [[ ]] のリンクや goal・parent は、そのまま残すと別のノートを指すか切れます（{names}）。このエディターでは書き換えられないノートなので、ほかのアプリで直してください。',
    'relink.keptLocked.other': '{count}件のノートの [[ ]] のリンクや goal・parent は、そのまま残すと別のノートを指すか切れます（{names}）。このエディターでは書き換えられないノートなので、ほかのアプリで直してください。',
  },
}
