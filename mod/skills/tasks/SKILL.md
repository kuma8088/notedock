---
name: tasks
description: Rules for creating NoteDock tasks in chat, marking them done, and undoing that. A NoteDock task is a note with type task in the Tasks folder at the top of the vault. Whether a task is done depends only on the status in its task note. Writing [ ] or [x] on a line in a daily note or any other note does not change the task, so change status instead of the line. Read this when asked to make something a task, mark a task done, or uncheck it, and before creating or editing a note in the Tasks folder.
---

# NoteDock tasks

In NoteDock, each task is its own note, called a "task note" here. Lines in daily notes, weekly notes and other notes hold only a link to the task note. In NoteDock's editing view, that link shows up as a checkbox that follows the task's status.

When you create a task or mark one done in chat, use the same format as NoteDock's **Make task** command (タスクにする in the Japanese interface) and its checkboxes. If the format differs, the task may not appear in NoteDock's checkboxes or sidebar, or clicking the checkbox may do nothing.

## Task notes

- Task notes go in the `Tasks` folder at the top of the vault. Subfolders are fine. NoteDock only collects notes in this folder that have `type: task`. If a folder whose name differs only in case, such as `tasks`, already exists, use that folder.
- The file name is "creation date-title.md", for example `Tasks/2026-11-29-買い物.md`. If a note with that name already exists, add a number: `2026-11-29-買い物-2.md`, `-3`, and so on.
- To make the file name from the title, remove `# | [ ] \ < > " ? * ^` and backticks, and replace `/` and `:` with `-`. For example, the title "6/4 19:00 に連絡" becomes `2026-11-29-6-4 19-00 に連絡.md`.
- Collapse whitespace in the title, including full-width spaces and tabs, into a single half-width space. For example, a title with a full-width space between "週次" and "レビュー" becomes `2026-11-29-週次 レビュー.md`, and the link on a line in the daily note `90_Periodic/2026/Daily/11/2026-11-29.md` is `[→Task](../../../../Tasks/2026-11-29-週次%20レビュー.md)`. If you leave the full-width space in, NoteDock can't read the link as a task link.
- Other clean-ups (removing bold markers, shortening long titles, and so on) are optional. The note is still read as a task even if its name differs from the one **Make task** would create. A file name that is too long can't be created, though, so keep titles short.

A newly created task note starts like this:

```markdown
---
title: "買い物"
type: task
status: Not started
start:
due:
goal: "90_Periodic/2026/Daily/11/2026-11-29.md"
---
```

- Put the properties in this order: `title`, `type`, `status`, `status_before`, `start`, `due`, `goal`, `parent`.
- `status` is one of `Not started`, `In progress`, `Done` or `On hold`. NoteDock 0.1.7 and earlier wrote Japanese values with the same meanings: 未着手 (Not started), 進行中 (In progress), 完了 (Done) and 保留 (On hold). NoteDock reads both as the same status. Don't rewrite Japanese values in existing notes unless asked.
- `start` and `due` are dates like `2026-12-05`. Keep these lines even when they are empty, so dates can be added later.
- If `goal` or `parent` has no value, leave out the whole line.
- Always wrap the values of `title`, `goal` and `parent` in double quotes.
- Don't write `status_before` when creating a task. How it is used is explained in "Marking a task done" below.
- Don't add a comment such as ` # memo` at the end of the `status` or `status_before` line, and don't nest properties. Either one stops NoteDock's checkboxes from changing the status.

## Choosing goal and parent

NoteDock's **Make task** decides these from the kind of note the line is in. Do the same in chat.

- From a line in a daily note or an ordinary note: set `goal` to that note. Leave out `parent`, and leave `due` empty.
- From a line in a weekly, monthly or quarterly note: set `goal` to that note, and usually set `due` to the last day of that period.
- From a line in a task note (a subtask): set `parent` to that parent task note, and copy `goal` and `due` from the parent task. If the parent's `goal` is in the `[[2026-W48]]` form, copy it as is without turning it into a path.

The values of `goal` and `parent` are paths from the top of the vault, including `.md`, for example `"90_Periodic/2026/Weekly/2026-W48.md"` or `"Tasks/2026-11-28-親.md"`. Don't add `../`, and don't percent-encode spaces or symbols. If the note name or a folder name contains `[ ] | #`, that note can't be linked, so create the task without `goal` or `parent`.

NoteDock can also read the `[[ ]]` form, such as `goal: "[[2026-W48]]"`, but don't use it for new values, so the note stays readable in any Markdown app. The exception is a subtask copying its parent's `goal`, which keeps the `[[ ]]` form as described above.

## Adding the link to the line

At the end of the line you turned into a task, add one half-width space and a `[→Task](…)` link. Inside the parentheses goes the relative path from the note that holds the line to the task note. Count how many folders below the top of the vault that note's folder is, add that many `../`, then add `Tasks/…`.

- On a line in the daily note `90_Periodic/2026/Daily/11/2026-11-29.md`, write `[→Task](../../../../Tasks/2026-11-29-買い物.md)`.
- Daily notes can be in three places, and each needs a different number of `../`. Count the folders of the note the line is actually in. In `90_Periodic/2026/Daily/2026-11-29.md` (where NoteDock 0.1.13 and earlier put daily notes), write `[→Task](../../../Tasks/2026-11-29-買い物.md)`. In `90_Periodic/2026-11-29.md` (daily notes straight in the daily notes folder, as in Obsidian), write `[→Task](../Tasks/2026-11-29-買い物.md)`.
- On a line in `メモ.md` at the top of the vault, write `[→Task](Tasks/2026-11-29-買い物.md)`.
- On a line in the task note `Tasks/2026-11-28-親.md`, write `[→Task](2026-11-29-子.md)`. Both notes are in the `Tasks` folder, so only the file name is needed. `../Tasks/2026-11-29-子.md` points to the same note, but NoteDock writes just the file name.
- On a line in the task note `Tasks/sub/2026-11-28-親.md`, in a subfolder of `Tasks`, NoteDock writes the shorter `[→Task](../2026-11-29-子.md)`. `../../Tasks/2026-11-29-子.md`, counted as above, points to the same note.

In the link, spaces, parentheses, `#`, `?`, `%`, `<`, `>` and `\` are percent-encoded: a space is `%20`, `(` is `%28`, `)` is `%29`, and `#` is `%23`. Japanese and other non-ASCII characters are written as they are. For example, to link to `Tasks/2026-11-29-会議 (A) の準備.md` from the weekly note `90_Periodic/2026/Weekly/2026-W48.md`, write `[→Task](../../../Tasks/2026-11-29-会議%20%28A%29%20の準備.md)`.

- Keep the label `→Task`. Put only one `→Task` link on a line. If a line has two or more, NoteDock doesn't show a task checkbox at the start of that line. NoteDock also reads `→タスク`, written by NoteDock 0.1.7 and earlier, as the same link, but write `→Task` for new links.
- If the line is a checkbox line such as `- [ ] 買い物`, remove the `[ ]` to get `- 買い物 [→Task](…)`. The character inside `[ ]` sets the `status` of the new task: a space means `Not started`, `x` means `Done`, `/` means `In progress`, and `-` means `On hold`.
- NoteDock can also read the `[[Tasks/2026-11-29-買い物|→Task]]` form, but don't use it for new links.
- The link is a relative path, so it breaks if you copy the line into a note in a folder at a different depth. When you copy it, adjust the number of `../` for the new place.

## Marking a task done

To mark a task done, change `status` in the task note. Don't write `[x]` or strikethrough on the line. Leave the line as a link to the task note.

- Set `status` to `Done`.
- Write the value from before into `status_before`, on the line right below `status`. If the previous value was empty, don't write `status_before`. If the previous value is a Japanese value, write the matching English value instead.
- If the task is already `Done` or `完了`, do nothing. Don't rewrite `status_before` either.

```markdown
status: In progress
```

becomes:

```markdown
status: Done
status_before: In progress
```

A task marked done from `Not started` gets `status_before: Not started`.

## Undoing done

When a done task should count as not done again:

- If there is a `status_before`, put its value back into `status`. If it is a Japanese value, write the matching English value. If there is no `status_before`, or `status_before` is also `Done` or `完了`, set `Not started`.
- Delete the `status_before` line.
- If the task isn't done, do nothing.

To change between values that aren't done, such as `In progress` and `On hold`, change only `status` and leave `status_before` alone.

## Reading a task's status

- You can't tell whether a task is done from `[ ]` or `[x]` on a line. Open the linked task note and read `status`.
- Lines created by NoteDock 0.1.4 may have `[ ]` next to the link, like `- [ ] 目標 [[Tasks/…|→タスク]]`. That `[ ]` or `[x]` has nothing to do with the task's status either. NoteDock hides it in the editing view, so leave it unless asked to remove it.
- A `status` you change in chat shows up in the checkboxes and the sidebar the next time NoteDock reloads the task list: every 60 seconds, when you come back to the window, and when a note is saved.
