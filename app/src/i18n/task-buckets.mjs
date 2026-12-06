// app/src/task-buckets.mjs の文字（サイドバーのタスクの区分）。キーは「task-buckets.」で始める（test/i18n.test.mjs が確かめる）。
export default {
  en: {
    'task-buckets.section.soon': 'Soon',
    'task-buckets.section.week': 'This week',
    'task-buckets.section.month': 'This month',
    'task-buckets.section.later': 'Later',
    'task-buckets.section.none': 'No due date',
    'task-buckets.section.done': 'Done',
    'task-buckets.range': '{start}–{end}',
  },
  ja: {
    'task-buckets.section.soon': '直近',
    'task-buckets.section.week': '今週',
    'task-buckets.section.month': '今月',
    'task-buckets.section.later': '来月以降',
    'task-buckets.section.none': '期日なし',
    'task-buckets.section.done': '完了',
    'task-buckets.range': '{start}〜{end}',
  },
}
