---
name: tasks
description: Rules for creating NoteDock tasks in chat, marking them done, and undoing that. A NoteDock task is a note with type task in the Tasks folder at the top of the vault. Whether a task is done depends only on the status in its task note. Writing [ ] or [x] on a line in a daily note or any other note does not change the task, so change status instead of the line. Read this when asked to make something a task, mark a task done, or uncheck it, and before creating or editing a note in the Tasks folder.
---

# NoteDock tasks

In NoteDock, each task is its own note, called a "task note" here. Lines in daily notes, weekly notes and other notes hold only a link to the task note. In NoteDock's editing view, that link shows up as a checkbox that follows the task's status.

When you create a task or mark one done in chat, use the same format as NoteDock's **Make task** command (タスクにする in the Japanese interface) and its checkboxes. If the format differs, the task may not appear in NoteDock's checkboxes or sidebar, or clicking the checkbox may do nothing.

If the vault has a `.obsidian/plugins/polaris-planner` folder, call `set_vault_settings` (full name `mcp__notedock__set_vault_settings`) with no arguments before you create a task or change one. That call only reads. The tool may be loaded only when needed, so search for it before deciding it is missing. If `settings.polaris.link` in the answer is `true`, NoteDock is linked with Polaris Planner, so follow "When NoteDock is linked with Polaris Planner" at the end of this skill instead of the sections in between. If the vault has no such folder, or `polaris.link` isn't there, skip that last section and follow the rest of this skill. If the vault has the folder but the setting can't be read (the tool isn't there, or it answers "NoteDock is not open"), don't create the task yet: a task in the wrong form doesn't show up in Polaris Planner. Ask the user to open NoteDock so that you can read the setting, or to choose which form to use, a Polaris Planner task or an ordinary NoteDock task.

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

## When NoteDock is linked with Polaris Planner

This section is only for a vault where `polaris.link` is `true`. Here a new task is a note in the form Polaris Planner and TaskNotes use in Obsidian. Property names and values stay in Japanese, whatever the display language is. A note in the `Tasks` folder with `type: task` is still an ordinary NoteDock task, listed under "NoteDock tasks" (NoteDock のタスク): change it as the sections above say.

### Before you write

Read these settings files. Never write anything in `.obsidian`.

- `.obsidian/plugins/polaris-planner/data.json`: `taskFolder` (`03_タスク` if it isn't there), `projectFolder` (`02_プロジェクト`), `dailyFolder` (`01_計画`), `dailyFormat` (`YYYY/[04_日]/YYYY-MM-DD`), `heading` (`今日の予定`, the heading of the day's schedule) and `count` (3). The daily note is `<dailyFolder>/<dailyFormat>.md`. If Polaris Planner is 0.1.2 or later (`version` in its `manifest.json`), two things can differ. When `dailyFolder` and `dailyFormat` aren't set, or have the values above, and there is no note at that place, today's note can be where Obsidian's own daily notes setting puts it (`daily` in `.obsidian/plugins/periodic-notes/data.json` if it is enabled there, otherwise `.obsidian/daily-notes.json`). When the schedule isn't under `heading`, it can be under the Day Planner plugin's `plannerHeading` or under `今日の予定`. From 0.2.0, `forms.日` says how the user wants daily notes. With `own` (their own style), today's note is normally in the place from Obsidian's settings, and it may not have the headings used below. Never add headings to it.
- `.obsidian/plugins/tasknotes/data.json`: the name of the priority property (`fieldMapping.priority`, or `優先度`), its value (`defaultTaskPriority`, or `通常`) and the tag that marks a task (`taskTag`, or `task`). If `taskIdentificationMethod` is `property`, write the property `taskPropertyName` with the value `taskPropertyValue` instead of `tags`.

Don't write anything, and ask the user to do it in Obsidian, in either of these cases:

- `errors` in the answer from `set_vault_settings` says that NoteDock is view only (見るだけ) or that linking is paused (連動を止めています), for example because NoteDock doesn't support this version of Polaris Planner yet. Tell the user the reason it gives.
- In the TaskNotes settings, `fieldMapping` has other names than `status: 状態`, `scheduled: 予定日`, `projects: 案件` and `completedDate: 完了日`, or `customStatuses` has no `これから` or no `完了`.

### When daily notes aren't used

If Polaris Planner is 0.2.0 or later, and in its `data.json` `forms.日` is `off` (使わない) or `setup` is `new` (the user hasn't chosen yet), leave daily notes out of it, as NoteDock does. Don't read or change today's note for its tasks, and don't ask the user to create it.

- To add a task for today, skip steps 1 to 4 below. Before you write the new task note, check whether any task note already has today's date in `今日`. If none does, write `今日: 2027-01-15` (today's date) in the note of each task that is showing now under "Today's tasks" (今日の仕事) and isn't done. If you can't tell which they are, ask the user. In either case, write the same line in the new task note, below `案件`, or below `予定日` if there is no `案件`.
- To mark a task done or undo it, change only the task note.

### Creating a task

Create `<taskFolder>/<name>.md`, with no date in the file name:

```markdown
---
状態: これから
優先度: 通常
予定日: 2027-01-15
期限: 2027-01-20
案件:
  - "[[動画づくり]]"
tags:
  - task
---
```

- `予定日` is the day to do it, `期限` is the due date, and `案件` is the project, a note in `projectFolder`. Leave out the ones that have no value. Don't write `title`, `type`, `goal` or `parent`: the goals come from the project.
- If two notes in the vault have the project's name, write its folder too: `"[[02_プロジェクト/動画づくり]]"`.
- The name can't contain `\ / : * ? " < > | # ^ [ ]`, can't start or end with a period, can't end with `.md`, and can be up to 80 characters. If any note in the vault already has that name, don't create the task. Ask the user for another name.

If the day to do it is today, choose the task in today's daily note as well. `予定日` alone isn't enough, because once anything is chosen for a day, only the chosen tasks appear.

1. If today's note doesn't exist yet, ask the user to press **Today's note** (今日のノート) in NoteDock first. Don't create the task before that.
2. Under the heading `デイリータスクの選択`, add `- [ ] [[name]]` after the last line of that section. If there is an empty `- [ ]` line, fill that line instead. Don't touch the other lines.
3. If nothing is chosen for today yet, also add a line for each task that is showing now, above the new one. Otherwise they disappear from today. Something is chosen when a task is under `デイリータスクの選択`, when a line with a time is under the schedule heading, or when a task note has today's date in `今日`. The tasks showing now are the ones NoteDock lists under "Today's tasks" (今日の仕事) that aren't done. If you can't tell which they are, ask the user.
4. If the note has no `デイリータスクの選択` heading, don't add one. Write `今日: 2027-01-15` (today's date) in the new task note, below `案件`, or below `予定日` if there is no `案件`. Write it in the note of each task from step 3 too.

### Making a line a task

Create the task note as above, then turn the text of the line into a link to it. Don't add a `→Task` link: Polaris Planner reads only `[[ ]]`.

- On a line under `デイリータスクの選択`, or a line with a time under the schedule heading, in a daily note, write `- [ ] [[name]]`, and set `予定日` to that note's date. If the line starts with a time, keep it: `- 9:00 - 10:00 買い物` becomes `- [ ] 9:00 - 10:00 [[買い物]]`.
- On any other line, change only the text: `- 買い物` becomes `- [[買い物]]`. Don't add a checkbox, `予定日`, or a line in the daily note.
- From a line in a weekly, monthly or quarterly note, usually set `期限` to the last day of that period.
- A checkbox that is already there stays as it is. If it is `[x]`, create the task as done, with `完了日` set to the date of the daily note (today's date on any other line).
- Move the indented lines below it into the body of the task note. If you had to change the text to make a name, put the original text on the first line of the body.

### Marking a task done, and undoing it

Always change both the task note and today's daily note, except when daily notes aren't used (see above). If today's daily note has no line for the task, or there is no daily note for today, change only the task note.

To mark a task done:

- In the task note, set `状態` to `完了` and add `完了日` with today's date. If `状態` was something other than `これから`, keep it in `前の状態`. If `目安の量` is a number and `進んだ量` is empty, write that number in both `進んだ量` and `自動で入れた量`.
- In today's daily note, change `[ ]` to `[x]` on every line that links to the task, both under `デイリータスクの選択` and under the schedule heading. A line under `デイリータスクの選択` with no checkbox gets `[x]`. A line in the schedule with no checkbox stays as it is.

To undo it:

- Set `状態` back to the value in `前の状態`, or to `これから` if there is none. Delete `完了日`, `前の状態` and `自動で入れた量`. Delete `進んだ量` too, but only if it is the same number as `自動で入れた量`.
- In today's daily note, change `[x]` back to `[ ]` on the same lines. If only some of the lines in one of the two places are checked, leave that place as it is.

Change nothing if the task is already in that state. Don't mark a repeating task (one with `recurrence`) done: ask the user to do it with TaskNotes in Obsidian. A line under `デイリータスクの選択` with no link has no task note, so change only the line. Leave every other property and line as it is.
