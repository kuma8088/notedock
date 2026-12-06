// app/src の各ファイルの文字を表に移したもの（0.1.8。A-004 log-023・log-024）を、英語の表示で確かめる。
// ほかのテストは ja で流れるので、日本語の文がそのまま出ることはそちらで確かめている。ここは en にして、
// 表のキーが引けていること（キーの名前のまま出ない）、日本語が混ざらないこと、文をつなぐ所と数の境目を見る。
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { CHAT_PARTNER_TEXT, sendFailText } from '../src/access.mjs'
import { calendarModel } from '../src/calendar.mjs'
import { headingNames } from '../src/complete.mjs'
import { checkNewNote } from '../src/files.mjs'
import { setLanguage } from '../src/i18n/index.mjs'
import { TABLES } from '../src/i18n/tables.mjs'
import { mentionCandidates, selectionWord } from '../src/mention.mjs'
import { keptLinesText } from '../src/relink.mjs'
import { TAG_COLORS, checkTagColors, tagColorLabel } from '../src/tag-colors.mjs'
import { tagsLoadingText, tagsStalledText, tagsTruncatedText } from '../src/tag-side.mjs'
import { TASK_SECTIONS, dueView, taskSectionLabel } from '../src/task-buckets.mjs'
import { MENU_HINT, createFailedText, createLostText, createdText, leftoverText, menuHint, notLinkedText, reasonText, undoFailedText, undoneText } from '../src/task-convert.mjs'
import { deleteChoices, deleteQuestion, deletedText, sourceLinkNote, trashFailedNotice, trashFailedText, unlinkedTrashCheck } from '../src/task-delete.mjs'
import { keyLabel } from '../src/keys.mjs'
import { taskFileName } from '../src/task-line.mjs'
import { TASK_CHECK_FAILED, movedUnknown, rightUnknown, taskCheckMessage } from '../src/task-write.mjs'
import { formatSpan, startedText, untitledEntry } from '../src/timeline.mjs'

const JP = /[\u{3040}-\u{30ff}\u{3400}-\u{9fff}\u{ff01}-\u{ff5e}\u{3000}-\u{303f}]/u

function inEnglish(fn) {
  setLanguage('en')
  try {
    return fn()
  } finally {
    setLanguage('ja')
  }
}

// 英語の文：日本語がなく、表のキーの名前のまま出ていない。
function english(text, note = text) {
  assert.equal(typeof text, 'string', note)
  assert.ok(text.length > 0, note)
  assert.ok(!JP.test(text), `日本語が残っています：${text}`)
  assert.ok(!/^[a-z-]+\.[\w.-]+$/.test(text), `キーの名前のままです：${text}`)
  assert.ok(!/\{\w+\}/.test(text), `差し込みが残っています：${text}`)
  return text
}

// 受け持ちのファイル（main.mjs・hotkeys.mjs・hotkey-settings.mjs のほか）。
const FILES = ['access', 'calendar', 'complete', 'dialogs', 'files', 'icons', 'mention', 'periodic', 'relink', 'split', 'tag-colors', 'tag-side', 'task-buckets', 'task-convert', 'task-delete', 'task-line', 'task-side', 'task-write', 'timeline-side', 'timeline', 'widgets']
const srcDir = fileURLToPath(new URL('../src/', import.meta.url))

test('受け持ちのファイルで t・tn に書いたキーは、en と ja の表にある（tn は .one と .other）', () => {
  let count = 0
  for (const name of FILES) {
    const src = fs.readFileSync(srcDir + name + '.mjs', 'utf8')
    for (const m of src.matchAll(/\b(tn?)\(\s*'([^'`$]+)'/g)) {
      const keys = m[1] === 'tn' ? [m[2] + '.one', m[2] + '.other'] : [m[2]]
      for (const key of keys) {
        count++
        assert.equal(typeof TABLES.en[key], 'string', `${name}.mjs: ${key} が en の表にありません`)
        assert.equal(typeof TABLES.ja[key], 'string', `${name}.mjs: ${key} が ja の表にありません`)
      }
    }
  }
  assert.ok(count > 200, `数えたキーが少なすぎます（${count}）`)
})

test('英語：もとは定数だった文字も、表示の言語で引く', () => {
  inEnglish(() => {
    english(CHAT_PARTNER_TEXT.none)
    english(CHAT_PARTNER_TEXT.gone)
    english(sendFailText({ status: 500, ok: false, data: null }, 'live'))
    assert.equal(String(MENU_HINT), 'Shift+right-click for the standard menu')
    assert.equal(`${MENU_HINT}`, menuHint())
    for (const text of [tagsLoadingText(), tagsStalledText(), tagsTruncatedText(), rightUnknown(), movedUnknown(), selectionWord(), untitledEntry()]) english(text)
    assert.deepEqual(headingNames(), ['Heading 1', 'Heading 2', 'Heading 3', 'Heading 4'])
    assert.deepEqual(TAG_COLORS.map(tagColorLabel), ['Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'])
    assert.deepEqual(TASK_SECTIONS.map(taskSectionLabel), ['Soon', 'This week', 'This month', 'Later', 'No due date', 'Done'])
  })
  assert.equal(CHAT_PARTNER_TEXT.none.startsWith('このエディターは'), true, '戻せば日本語')
  assert.equal(String(MENU_HINT), 'Shift+右クリックで、いつものメニューを出せます')
})

test('英語：理由で文を選ぶところ（知らない理由はいつもの文）', () => {
  inEnglish(() => {
    const reasons = ['no-source', 'no-line', 'front', 'code', 'heading', 'not-list', 'empty', 'week-link', 'struck', 'has-task-link', 'callout', 'rule', 'indented', 'table', 'html', 'math', 'comment', 'link-reference', 'alpha-list', 'footnote', 'periodic-unknown']
    for (const reason of reasons) english(reasonText(reason), reason)
    assert.equal(reasonText('nope'), reasonText('not-list'))
    assert.equal(reasonText(undefined), "This line can't be turned into a task.")
    for (const done of [true, false]) {
      for (const reason of ['not-task', 'complex', 'comment', 'busy', 'readonly']) {
        const text = english(taskCheckMessage(done, reason))
        assert.ok(text.startsWith(TASK_CHECK_FAILED(done) + ' '), '失敗の文と理由の文のあいだに空白')
      }
      assert.equal(taskCheckMessage(done, 'nope'), TASK_CHECK_FAILED(done), '知らない理由は失敗の文だけ')
    }
    for (const [status, error] of [[400, 'tasks-folder'], [409, ''], [400, 'body'], [500, '']]) english(createFailedText(status, error))
    for (const reason of ['switched', 'stopped', 'changed', 'other', undefined]) {
      english(notLinkedText(reason, { trashed: true }))
      english(notLinkedText(reason, { trashed: false, taskPath: 'Tasks/a.md' }))
    }
    assert.equal(notLinkedText('nope', { trashed: true }), notLinkedText('other', { trashed: true }))
  })
})

test('英語：文をつなぐところは、文のあいだに空白が1つ', () => {
  inEnglish(() => {
    const texts = [
      notLinkedText('switched', { trashed: false, taskPath: 'Tasks/a.md', moved: true }),
      leftoverText('Tasks/a.md', { moved: true }),
      createLostText({ moved: true }),
      createdText('2026-12-06', { moved: 2, checkbox: true }),
      createdText('', { checkbox: true }),
      createdText(''),
      undoneText({ moved: true, checkboxKept: true }),
      undoFailedText(2, { moved: true, checkbox: true }),
      undoFailedText(1, { checkbox: true }),
      taskCheckMessage(true, 'busy'),
      deletedText({ title: 'A', movedChildren: 2, undo: true, sourceName: 'Goal' }),
      deletedText({ title: 'A', undo: false, unlinked: true, sourceName: 'Goal' }),
      deletedText({ title: 'A', undo: false, unlinked: false }),
    ]
    for (const text of texts) {
      english(text)
      assert.ok(!/[.!?)][A-Z“]/.test(text), `文のあいだの空白がありません：${text}`)
      assert.ok(!/ {2}/.test(text), `空白が2つ：${text}`)
    }
    assert.equal(createdText('2026-12-06'), 'Created a task due 12/6. Press “Undo” to remove only the link from the line. The task note stays in the Tasks folder.')
    assert.equal(deletedText({ title: 'A', undo: false, unlinked: true }), 'Moved task “A” to the trash. The link was removed too. The note is in the trash.')
    assert.equal(undoFailedText(1, {}), "Can't undo because the link can't be found. If the link is still there in a changed form, delete it by hand.")
  })
})

test('英語：数の境目（1と2で文が変わる）', () => {
  inEnglish(() => {
    assert.match(createdText('', { moved: 1 }), / Moved 1 line below /)
    assert.match(createdText('', { moved: 2 }), / Moved 2 lines below /)
    assert.match(deletedText({ title: 'A', movedChildren: 1 }), /and 1 subtask to the trash/)
    assert.match(deletedText({ title: 'A', movedChildren: 2 }), /and 2 subtasks to the trash/)
    assert.doesNotMatch(deletedText({ title: 'A', movedChildren: 0 }), /subtask/)
    assert.match(deleteQuestion({ title: 'A', childCount: 1 }), /It has 1 subtask\./)
    assert.match(deleteQuestion({ title: 'A', childCount: 2 }), /It has 2 subtasks\./)
    assert.match(keptLinesText([{ path: 'a.md', count: 1 }])[0], /^Can't rewrite 1 \[\[ \]\] link in 1 note,/)
    assert.match(keptLinesText([{ path: 'a.md', count: 2 }, { path: 'b.md', count: 1 }])[0], /^Can't rewrite 3 \[\[ \]\] links in 2 notes,/)
    assert.match(keptLinesText([], [{ path: 'a.md' }])[0], /of 1 task note can't/)
    assert.match(keptLinesText([], [{ path: 'a.md' }, { path: 'b.md' }])[0], /of 2 task notes can't/)
    assert.match(keptLinesText([], [], [{ path: 'a.md' }])[0], /in 1 note will/)
    assert.match(keptLinesText([], [], [{ path: 'a.md' }, { path: 'b.md' }])[0], /in 2 notes will/)
    assert.match(trashFailedText(['a.md']), /^1 note couldn't/)
    assert.match(trashFailedText(['a.md', 'b.md']), /^2 notes couldn't/)
  })
})

test('英語：名前の並び（3件までと4件から、8件までと9件から）', () => {
  inEnglish(() => {
    const items = (n) => Array.from({ length: n }, (_, i) => ({ path: `n${i + 1}.md`, count: 1 }))
    assert.match(keptLinesText(items(3))[0], /\(n1\.md, n2\.md, n3\.md\)/)
    assert.match(keptLinesText(items(4))[0], /\(n1\.md, n2\.md, n3\.md, and others\)/)
    const paths = (n) => Array.from({ length: n }, (_, i) => `p${i + 1}.md`)
    assert.equal(trashFailedText(paths(8)).split('\n').length, 9)
    assert.doesNotMatch(trashFailedText(paths(8)), /more/)
    assert.match(trashFailedText(paths(9)), /\n• p8\.md\nand 1 more$/)
    assert.match(trashFailedText(paths(10)), /\nand 2 more$/)
  })
})

test('英語：時間割の時間（59分・60分・61分）と、始まりの知らせ', () => {
  inEnglish(() => {
    assert.equal(formatSpan(59), '59m')
    assert.equal(formatSpan(60), '1h')
    assert.equal(formatSpan(61), '1h 1m')
    assert.equal(formatSpan(150), '2h 30m')
    assert.equal(startedText([{ start: 540, title: 'Meeting' }, { start: 540, title: '' }]), 'Starting now: 9:00 Meeting, (Untitled)')
  })
})

test('英語：ゴミ箱へ移せなかったときの知らせ、リンク元の文、確認の文', () => {
  inEnglish(() => {
    const failed = ['Tasks/a.md']
    assert.equal(trashFailedNotice({ failed, rootMoved: false, unlinked: true, undo: true, sourceName: 'Goal' }),
      "The link was removed, but 1 note couldn't be moved to the trash.\n• Tasks/a.md\nUndo (Cmd+Z) brings back the removed link.\nThe link in “Goal” was removed (Undo doesn't bring it back).")
    assert.equal(trashFailedNotice({ failed, rootMoved: true, unlinked: true, undo: true, sourceName: 'Goal' }), "1 note couldn't be moved to the trash.\n• Tasks/a.md")
    assert.equal(sourceLinkNote(''), '')
    const question = deleteQuestion({ title: 'A', also: { unlink: 'source', sourceName: 'Goal' } })
    assert.equal(question, 'Move task “A” to the trash.\nThe link on the line will also be removed.\nThe link in the linking note “Goal” will also be removed.')
    for (const unlink of ['source', 'none-source', 'none-missing', 'none-editable']) english(deleteQuestion({ title: 'A', unlink, sourceName: 'G' }))
    english(deleteQuestion({ title: 'A', unlink: 'none-count', sourceName: 'G', linkCount: 0 }))
    assert.match(deleteQuestion({ title: 'A', unlink: 'none-count', sourceName: 'G', linkCount: 2 }), /“G” has 2 links/)
    for (const count of [0, 2]) for (const choice of deleteChoices(count)) english(choice.label)
    english(unlinkedTrashCheck(null, 'a.md').message)
    english(unlinkedTrashCheck([], 'a.md').message)
    // Windows では、英語の文の中の Cmd+Z も Ctrl+Z に書き換わる。
    const win = (text) => keyLabel(text, false)
    assert.match(deletedText({ title: 'A', undo: true, keyLabel: win }), /Undo \(Ctrl\+Z\) brings back/)
    assert.match(trashFailedNotice({ failed, rootMoved: false, unlinked: true, undo: true, keyLabel: win }), /\nUndo \(Ctrl\+Z\) brings back the removed link\.$/)
  })
})

test('英語：ほかの部品の文（ファイル名、カレンダー、期日の幅、タグの色の確かめ、@ の候補）', () => {
  inEnglish(() => {
    for (const name of ['a/b', '', '.x']) english(checkNewNote(name, '').error)
    english(checkNewNote('a', '', ['a.md']).error)
    assert.equal(calendarModel('2026-12', '2026-12-06', null, null).title, 'December 2026')
    assert.equal(dueView({ title: 'a', start: '2026-12-06', due: '2026-12-08', status: 'Not started' }, '2026-12-06').text, '12/6–12/8')
    const errors = []
    checkTagColors({ a: 'pink', '': 'red' }, errors)
    for (const error of errors) english(error)
    assert.match(errors.join('\n'), /use one of red, orange, yellow, green, blue, purple\): pink/)
    const out = mentionCandidates({ query: '', editor: { path: 'a.md', lines: { from: 3, to: 5 }, dirty: true }, notes: ['a.md'], headings: { path: 'a.md', sections: [{ text: 'H', line: 1, to: 2 }], dirty: true } })
    for (const item of out) {
      english(item.label)
      if (item.detail) english(item.detail)
    }
  })
  assert.equal(taskFileName('', '2026-12-06'), '2026-12-06-Task.md', '題名が空のときのファイル名は、表示の言語に関わらず英語')
})
