import { expect, test } from 'claude-code/testing'

import { summarizeTranscript } from './chat-log'

test('会話の表示は、隠す差し込みを外し、続いた道具の使用を1行にまとめる', async () => {
  const said = [
    { role: 'user' as const, text: '<system-reminder>見せない</system-reminder>表を足して' },
    { role: 'assistant' as const, text: '', toolUses: [{ tool: 'Read' }, { tool: 'mcp__ccd_turn__update_plan' }] },
    { role: 'user' as const, text: '' },
    { role: 'assistant' as const, text: '', toolUses: [{ tool: 'Read' }, { tool: 'Bash' }] },
    { role: 'assistant' as const, text: '足しました。' },
  ]
  expect(summarizeTranscript(said, undefined, [], 'ja')).toEqual([
    { kind: 'user', text: '表を足して' },
    { kind: 'tools', text: 'ファイルを読む 2回・コマンド' },
    { kind: 'assistant', text: '足しました。' },
  ])
  // 表示の言語が英語（既定）なら、道具の種類と数も英語で出す。
  expect(summarizeTranscript(said)[1]).toEqual({ kind: 'tools', text: 'Read files ×2 · Commands' })
  expect(summarizeTranscript([{ role: 'assistant', text: '', toolUses: [{ tool: 'Grep' }, { tool: 'mystery' }] }], undefined, [], 'en')).toEqual([{ kind: 'tools', text: 'Search · Tool' }])
})

test('画面の注釈の説明は隠し、貼り付けた画像は「（画像）」と出す', async () => {
  const said = [{ role: 'user' as const, text: '<preview-annotation-context>説明</preview-annotation-context>\n\nここを直して\n[Image: source: /tmp/a.png]' }]
  expect(summarizeTranscript(said, undefined, [], 'ja')).toEqual([{ kind: 'user', text: 'ここを直して\n（画像）' }])
  expect(summarizeTranscript(said)).toEqual([{ kind: 'user', text: 'ここを直して\n(image)' }])
})

test('NoteDock のチャット欄から送ったコマンドの発言だけを「/名前 引数」の1行にして出す', async () => {
  const items = summarizeTranscript([
    { role: 'user', text: '<command-message>backlog</command-message>\n<command-name>/backlog</command-name>\n<command-args>表の幅</command-args>' },
    { role: 'user', text: '<command-name>/memo</command-name>\n<command-message>memo</command-message>\n<command-args></command-args>' },
    { role: 'user', text: '<command-name>/notedock:tasks</command-name>\n<command-args>完了にして</command-args>' },
    { role: 'assistant', text: '<command-name>/x</command-name>そのまま' },
    { role: 'user', text: '<command-name>y</command-name>/ の無い名前は隠す' },
  ], undefined, ['backlog', 'memo', 'notedock:tasks'])
  expect(items).toEqual([
    { kind: 'user', text: '/backlog 表の幅' },
    { kind: 'user', text: '/memo' },
    { kind: 'user', text: '/notedock:tasks 完了にして' },
    { kind: 'assistant', text: 'そのまま' },
    { kind: 'user', text: '/ の無い名前は隠す' },
  ])
})

test('Claude アプリの入力欄で打ったコマンド（送っていない名前、送った数より前の同じ名前）は、0.1.6 までと同じく隠す', async () => {
  const model = { role: 'user' as const, text: '<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>' }
  const backlog = (args: string) => ({ role: 'user' as const, text: `<command-name>/backlog</command-name>\n<command-args>${args}</command-args>` })
  expect(summarizeTranscript([model, backlog('アプリで打った'), { role: 'assistant', text: '入れました。' }, backlog('チャット欄から')], undefined, ['backlog'])).toEqual([
    { kind: 'assistant', text: '入れました。' },
    { kind: 'user', text: '/backlog チャット欄から' },
  ])
  // 送ったものがなければ、どのコマンドの発言も隠す
  expect(summarizeTranscript([model, backlog('x')])).toEqual([])
})
