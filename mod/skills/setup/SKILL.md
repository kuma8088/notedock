---
name: setup
description: NoteDock setup. Asks the user a few questions about NoteDock (display language, whether to use daily notes and which folder they go in, the folder for pasted images, and folders to hide from the file list) and saves the answers with NoteDock's set_language and set_vault_settings tools. Use when the user runs /notedock:setup or asks to set up NoteDock.
---

# NoteDock setup

This command asks the user how they want NoteDock set up, then saves the answers with NoteDock's tools. Ask the questions in the user's language: the language they write to you in, or, if they only typed the command, the language of the conversation so far. If nothing tells you, ask in Japanese when the display language you read in step 2 is `ja`, and in English otherwise.

## 1. Check that the tools are there

The tools are `set_language` and `set_vault_settings` (full names `mcp__notedock__set_language` and `mcp__notedock__set_vault_settings`). They may be loaded only when needed, so search for them before deciding they are missing.

NoteDock adds these tools to a chat only after the user has pressed **Open note** (ノートを開く in the Japanese interface) above the message box in that chat. Even after the press, they can take up to about 20 seconds to arrive, because NoteDock first checks the screen and the notes folder. Typing /notedock:setup right after opening a chat can therefore find nothing yet.

If you can't find the tools, or a tool answers "NoteDock is not open", wait and search again before giving up:

1. Wait 10 seconds (for example, run `sleep 10` in a shell), then search for the two tools again. Repeat up to 6 times, about a minute in all.
2. Stop waiting as soon as both tools are found.
3. If they are still missing after that, ask the user to press **Open note** first and then run /notedock:setup again. Stop there.

A chat with no screen (for example, `claude -p` or a terminal-only session) never gets the tools, however long you wait. If you can tell the chat has no screen, skip the waiting and go straight to step 3.

Never write NoteDock's settings files (`settings.json`, `language.json`) yourself. Change settings only through the tools.

## 2. Read the current settings

Call `set_language` and `set_vault_settings` with no arguments. Each call only reads and changes nothing.

- `set_language` returns `{"language": ...}`: `auto`, `en` or `ja`.
- `set_vault_settings` returns `{"settings": ..., "errors": [...]}`. In `settings`, the daily note folder is `periodic.root`, the image folder is `attachmentDir`, and the hidden folders are `unlisted`. A missing item means it isn't set.

If `errors` is not empty, tell the user what it says before asking the questions.

## 3. Look at the folders in the notes folder

The notes folder is your working directory. List the folders at its top level and one level below, leaving out folders whose names start with `.`. Use this one read-only command, so the user isn't asked to approve anything else: `find . -mindepth 1 -maxdepth 2 -type d -not -path '*/.*'`. Use the list to offer folders as choices in step 4, so the user can pick a folder instead of typing a path. Only list folders. Don't open or read the notes.

Folders that suit each question:

- **Daily notes**: a folder that already holds daily notes in NoteDock's layout (`<folder>/<year>/Daily/`), or a folder named like `Journal`, `Daily` or `Periodic`.
- **Pasted images**: a folder that already holds images, or a folder named like `attachments`, `assets` or `images`.
- **Folders to hide**: top-level folders that aren't hidden yet, putting first the ones people often hide, such as archives, templates and attachments.

## 4. Ask the questions

Ask with buttons when you can. Claude Code's AskUserQuestion tool shows each question with option buttons, and the user answers by clicking. It may be loaded only when needed, so search for it the same way as NoteDock's tools before deciding it is missing. Use it for this command even though its description says to use it sparingly: the user ran this command to answer these questions.

### 4a. With AskUserQuestion

Ask all of the questions in one AskUserQuestion call. If the user already gave some answers along with the command, use those and ask only about the rest. The tool's limits:

- 1 to 4 questions in one call, and 2 to 4 options in each question. Leave out a question that has fewer than 2 options, as described below.
- Question texts must all differ, and option labels must differ within a question.
- Don't add an "Other", "Skip" or "None" option. The tool adds a box where the user can type their own answer, and the user can also leave a question unanswered.
- Use only plain choice questions (with `options`). Don't use other question kinds.

Write the questions and labels in the user's language. Keep each header to a word or two. Put the exact folder path in the label of each folder option (for example `Journal`), because the answer comes back as the label text. Don't add "(Recommended)" to any option.

1. **Display language** (header like "Language"). This is one setting for all of NoteDock, not just this folder. Options: `Auto`, `English` and `日本語`. Add "(current)" to the label of the current one. In the description of Auto, say it shows Japanese when Claude Code's language setting is Japanese, and English otherwise.
2. **Daily notes** (header like "Daily notes"). Up to 4 options, in this order:
   - If a folder is set: keep it, with the folder in the label, such as `Keep Journal`.
   - Up to 2 folders from step 3 that suit daily notes. If no folder is set and none suits, offer `Journal` as a new folder instead (NoteDock makes it when the first daily note is created).
   - Choose the folder later on NoteDock's settings screen. In the description, say: press **Settings** (設定 in the Japanese interface) in the editor's top row, then the **Daily notes folder** field (デイリーノートの置き場 in the Japanese interface), click a folder and press **Use this folder** (この場所に決める).
   - Don't use daily notes. In the description, say that the button that opens today's note goes away, that the calendar and today's schedule are no longer shown on the right (they can still be opened with the buttons in the top row), and that any daily note template settings are removed too. Notes already in the folder stay.
   In the question or its descriptions, say that inside the folder NoteDock uses a fixed layout: `<folder>/2026/Daily/2026-12-07.md` for daily notes, with `Weekly`, `Monthly` and `Quarterly` folders next to `Daily`.
3. **Pasted images** (header like "Images"). The settings screen can't set this one, so offer folders here. Up to 4 options:
   - If a folder is set: keep it, such as `Keep assets/images`.
   - `attachments` (the default): images go in the `attachments` folder at the top of the notes folder. If nothing is set, add "(current)" to this label.
   - Up to 2 folders from step 3 that suit images.
   If this leaves fewer than 2 options, leave the question out and tell the user, after the questions, that images go in `attachments` and that they can ask you later to use another folder.
4. **Folders to hide** from the file list (header like "Hide"). Set `multiSelect: true`. The options are up to 4 folders from step 3 that aren't hidden yet, with the folder name as the label. In the question, say which folders are hidden now (or that none are), that the chosen folders are hidden in addition to those, and that a folder with one of these names is hidden at any depth. To show a hidden folder again, the user types it in the answer box. If fewer than 2 folders can be offered, leave the question out and say in your message which folders are hidden now and that the user can ask you to hide or show folders later.

When the answers come back:

- A question with no answer (skipped, closed, timed out, or answered by a chat message about something else) means: change nothing for that item. Don't guess an answer, even if the tool's result tells you to use your best judgment.
- If the user typed their own answer for a question, use it as their answer to that question, as in 4b.
- If the user replied in the chat instead of in the card, read that reply and use what it says.

If the AskUserQuestion call is rejected because the input breaks one of the limits above, fix the call and ask again. That isn't a reason to use 4b.

### 4b. Without AskUserQuestion

If you can't find AskUserQuestion (for example, in a chat without a screen), or the tool can't show questions in this chat, ask in one message instead. Number the questions, show the current value for each one, and give the same choices as in 4a with letters, so the user can answer briefly, like "1a 2c". The user can also answer in their own words, or "keep as is" for any question.

### What not to ask

Don't ask about anything else. In particular:

- Shortcut keys are changed on NoteDock's settings screen, not here. If the user asks, tell them that.
- The layout inside the daily note folder and the place of the `Tasks` folder (at the top of the notes folder) can't be changed. If the user asks, say so.

## 5. Save the answers

Change only what the user asked to change. Leave out every item they want to keep as is, every item they didn't answer, and every item whose answer is the same as the current value.

| Answer | What to send |
| --- | --- |
| A display language | `set_language` with `language`: `auto`, `en` or `ja` |
| Use daily notes, in a folder | `periodicRoot`: that folder, such as `"Journal"` |
| Choose the daily note folder later on the settings screen | Nothing. Tell the user where the field is, as in the option's description |
| Don't use daily notes | `periodicRoot: null`. This removes the setting and hides the button that opens today's note |
| An image folder | `attachmentDir`: that folder, such as `"assets/images"` |
| Images in the default place (`attachments`) | `attachmentDir: null` |
| Folders to hide, picked with buttons | `unlisted`: the current list plus the picked names. The list replaces the current one, so always include the names already in it |
| Folders to show again, or other changes typed by the user | `unlisted`: the whole list after the change |
| Hide no folders | `unlisted: null` |

Write folder paths relative to the notes folder, with `/` between folder names, and without a leading `/` or `..`.

Send all of the `periodicRoot`, `attachmentDir` and `unlisted` changes in one `set_vault_settings` call. If the answer has anything in `errors`, none of the changes in that call were saved. Tell the user the reasons, ask again only about those items, and send the call again.

## 6. Tell the user what changed

In the user's language, list each setting you changed with its new value, and say which ones stayed as they were. If daily notes are now on, give the path where today's daily note will go, such as `Journal/2026/Daily/2026-12-07.md` with today's date.
