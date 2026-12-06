// app/src/tasks.mjs の文字（タスクの状態の見せ方）。キーは「tasks.」で始める（test/i18n.test.mjs が確かめる）。
// ノートに書く値は、表示の言語に関わらず tasks.mjs の TASK_STATUSES（英語）。ここは画面に出す名前だけ。
export default {
  en: {
    'tasks.status.todo': 'Not started',
    'tasks.status.doing': 'In progress',
    'tasks.status.done': 'Done',
    'tasks.status.hold': 'On hold',
  },
  ja: {
    'tasks.status.todo': '未着手',
    'tasks.status.doing': '進行中',
    'tasks.status.done': '完了',
    'tasks.status.hold': '保留',
  },
}
