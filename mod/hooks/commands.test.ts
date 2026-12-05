import { expect, test } from 'claude-code/testing'

import { builtinNames, chatCommands, commandOfTurn, findCommand, parseSlash, sameCommand } from './commands'

test('/名前 引数 を読む。/ で始まらない文・場所・名前に使えない文字は null', () => {
  expect(parseSlash('/backlog 表の 幅')).toEqual({ name: 'backlog', args: '表の 幅' })
  expect(parseSlash('/memo')).toEqual({ name: 'memo', args: '' })
  expect(parseSlash('/notedock:tasks\n次の行')).toEqual({ name: 'notedock:tasks', args: '次の行' })
  expect(parseSlash('backlog')).toBe(null)
  expect(parseSlash('/Users/u/a.md を見て')).toBe(null)
  expect(parseSlash('/ 空白')).toBe(null)
  expect(parseSlash('/表')).toBe(null)
})

test('名前だけで打ったプラグインのスキルは、当たるものが1つのときだけ選ぶ', () => {
  const list = [{ name: 'a:tasks', description: '' }, { name: 'memo', description: '' }, { name: 'b:dup', description: '' }, { name: 'c:dup', description: '' }]
  expect(findCommand(list, 'memo')).toBe('memo')
  expect(findCommand(list, 'tasks')).toBe('a:tasks')
  expect(findCommand(list, 'dup')).toBe(null)
  expect(findCommand(list, 'clear')).toBe(null)
})

test('最初から入っているコマンドの名前で打ったら、名前の後ろが合うもの（foo:clear）を選ばない', () => {
  const raw = [{ name: 'clear', source: 'builtin' }, { name: 'foo:clear', source: 'plugin' }, { name: 'memo', source: 'user' }, null]
  const builtins = builtinNames(raw)
  expect([...builtins]).toEqual(['clear'])
  const list = chatCommands(raw)
  expect(findCommand(list, 'clear', builtins)).toBe(null)
  expect(findCommand(list, 'foo:clear', builtins)).toBe('foo:clear')
  expect(findCommand(list, 'memo', builtins)).toBe('memo')
  expect(builtinNames(undefined).size).toBe(0)
})

test('一覧は user と plugin だけ。説明は1行にして長いものは切る。同じ名前は1回', () => {
  const got = chatCommands([
    { name: 'a', description: '1行目\n2行目', source: 'user' },
    { name: 'a', description: '重なり', source: 'plugin' },
    { name: 'long', description: 'x'.repeat(200), source: 'plugin' },
    { name: 'notedock', description: '', source: 'plugin' },
    { name: 'compact', description: '', source: 'builtin' },
    { name: 'bad name', description: '', source: 'user' },
    null,
  ])
  expect(got.map(c => c.name)).toEqual(['a', 'long'])
  expect(got[0]?.description).toBe('1行目 2行目')
  expect(got[1]?.description).toBe(`${'x'.repeat(160)}…`)
  expect(chatCommands(undefined)).toEqual([])
})

test('番の始まりの文からコマンドの名前を読み、送った名前と比べる', () => {
  expect(commandOfTurn('<command-message>p:s</command-message>\n<command-name>/p:s</command-name>')).toBe('p:s')
  expect(commandOfTurn('ふつうの文')).toBe(null)
  expect(sameCommand('p:s', 'p:s')).toBe(true)
  expect(sameCommand('p:s', 's')).toBe(true)
  expect(sameCommand('p:s', 'x')).toBe(false)
  expect(sameCommand(null, 's')).toBe(false)
})
