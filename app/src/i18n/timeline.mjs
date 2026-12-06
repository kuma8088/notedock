// app/src/timeline.mjs の文字（時間割の時間と知らせ）。キーは「timeline.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'timeline.minutes': '{m}m',
    'timeline.hoursMinutes': '{h}h {m}m',
    'timeline.hours': '{h}h',
    'timeline.untitled': '(Untitled)',
    'timeline.separator': ', ',
    'timeline.started': 'Starting now: {time} {names}',
  },
  ja: {
    'timeline.minutes': '{m}分',
    'timeline.hoursMinutes': '{h}時間{m}分',
    'timeline.hours': '{h}時間',
    'timeline.untitled': '（名前のない予定）',
    'timeline.separator': '、',
    'timeline.started': '{time} {names} の時間です',
  },
}
