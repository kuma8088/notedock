---
name: setup
description: NoteDock setup. Asks the user a few questions about NoteDock with option buttons (display language, whether to use daily notes and which folder they go in, and the folder for pasted images) and saves the answers with NoteDock's set_language and set_vault_settings tools. Use when the user runs /notedock:setup or asks to set up NoteDock.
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

A chat with no screen (for example, `claude -p` or a terminal-only session) never gets the tools, however long you wait. If you can tell the chat has no screen, skip the waiting and go straight to item 3 of the list above.

Never write NoteDock's settings files (`settings.json`, `language.json`) yourself. Change settings only through the tools.

## 2. Read the current settings

Call `set_language` and `set_vault_settings` with no arguments. Each call only reads and changes nothing.

- `set_language` returns `{"language": ...}`: `auto`, `en` or `ja`.
- `set_vault_settings` returns `{"settings": ..., "dailyLayoutInUse": ..., "errors": [...]}`. In `settings`, the daily note folder is `periodic.root`, the image folder is `attachmentDir`, and the folders hidden from the file list are `unlisted`. A missing item means it isn't set. `periodic.dailyLayout` is the layout the user chose in the chat (`nested` for the month folders, `flat` for straight in the folder). When it's missing, NoteDock decides from the folder: `flat` when the folder already has notes named by date (such as `2026-12-06.md`) straight inside it and no `<year>/Daily` folder, the month folders otherwise. `dailyLayoutInUse` is the layout NoteDock actually uses, `flat` or `nested`. It's there only when a daily note folder is set.

If `errors` is not empty, tell the user what it says before asking the questions.

## 3. Ask the questions

Ask with buttons when you can. Claude Code's AskUserQuestion tool shows each question with option buttons, and the user answers by clicking. It may be loaded only when needed, so search for it the same way as NoteDock's tools before deciding it is missing. Use it for this command even though its description says to use it sparingly: the user ran this command to answer these questions.

### 3a. With AskUserQuestion

Ask all of the questions in one AskUserQuestion call. If the user already gave some answers along with the command, use those and ask only about the rest. The tool's limits:

- 1 to 4 questions in one call, and 2 to 4 options in each question.
- Question texts must all differ, and option labels must differ within a question.
- Don't add an "Other", "Skip" or "None" option. The tool adds a box where the user can type their own answer, and the user can also leave a question unanswered.
- Use only plain choice questions (with `options`). Don't use other question kinds.

Write the questions and labels in the user's language. Keep each header to a word or two. The answer comes back as the label text, so put the exact folder path in the label of each folder option (for example `Daily Notes`).

Offer only the options below. Don't look at the folders in the notes folder to make more options: a user who wants another folder types it in the answer box.

When an item already has a value the user chose before (a display language of `en` or `ja`, a daily note folder, or an image folder), the first option keeps it, such as `Keep Daily Notes` (`Daily Notes のまま` in Japanese). Then come the options below. Leave one out only when it would choose the same language or folder as the keep option, for example `Daily Notes` when the folder is already `Daily Notes`. Always offer the options to choose the folder later and not to use daily notes, also when no daily note folder is set.

1. **Display language** (header like "Language"). This is one setting for all of NoteDock, not just this folder. Options, in this order: `Auto` with "(Recommended)" added to the label (`自動（おすすめ）` in Japanese), then `English`, then `日本語`. In the description of Auto, say it shows Japanese when Claude Code's language setting is Japanese, and English otherwise. When the current setting is `auto`, Auto is the current value and needs no keep option. When it is `en` or `ja`, put the keep option first, as above.
2. **Daily notes** (header like "Daily notes"). Options, in this order:
   - `Daily Notes`: use a folder named `Daily Notes` at the top of the notes folder. In the description, say NoteDock creates it when the first daily note is made.
   - Choose the folder later on NoteDock's settings screen. In the description, say: press **Settings** (設定 in the Japanese interface) in the editor's top row, then the **Daily notes folder** field (デイリーノートの置き場 in the Japanese interface), click a folder and press **Use this folder** (この場所に決める).
   - Don't use daily notes. In the description, say that the button that opens today's note goes away, that the calendar and today's schedule are no longer shown on the right (they can still be opened with the buttons in the top row), and that the daily note layout and any daily note template settings are removed too. Notes already in the folder stay.
   In the question or its descriptions, say where NoteDock puts notes inside the folder: `<folder>/2026/Daily/12/2026-12-07.md` for daily notes (one folder for each month), with `Weekly`, `Monthly` and `Quarterly` folders next to `Daily`. Also say that if the chosen folder already has notes named by date straight inside it, as in Obsidian, and no `<folder>/<year>/Daily` folder, NoteDock keeps putting daily notes straight in it (`<folder>/2026-12-07.md`). Also say in one sentence that the user can ask you in the chat to choose either layout.
   If `dailyLayoutInUse` is `flat`, describe the folder already chosen differently, in the description of its keep option only: daily notes go straight in that folder (`<folder>/2026-12-07.md`), with `Weekly`, `Monthly` and `Quarterly` folders in `<folder>/2026`, and the user can ask you in the chat to use the month folders instead. The `Daily Notes` option is a new, empty folder, so describe it with the month folders as above.
3. **Pasted images** (header like "Images"). Options, in this order:
   - `attachments` with "(default)" added to the label (`attachments（既定）` in Japanese): images go in the `attachments` folder at the top of the notes folder. When no image folder is set, this is the current value, so it comes first and needs no keep option.
   - `assets`: images go in the `assets` folder at the top of the notes folder.

Don't ask about folders to hide from the file list. At the end of step 5, add one sentence saying that the user can ask you in the chat to hide folders from the file list.

When the answers come back:

- A question with no answer (skipped, closed, timed out, or answered by a chat message about something else) means: change nothing for that item. Don't guess an answer, even if the tool's result tells you to use your best judgment.
- If the user typed their own answer for a question, use it as their answer to that question, as in 3b.
- If the user replied in the chat instead of in the card, read that reply and use what it says.

If the AskUserQuestion call is rejected because the input breaks one of the limits above, fix the call and ask again. That isn't a reason to use 3b.

### 3b. Without AskUserQuestion

If you can't find AskUserQuestion, or the tool can't show questions in this chat, ask in one message instead. Number the questions, show the current value for each one, and give the same choices as in 3a with letters, so the user can answer briefly, like "1a 2c". The user can also answer in their own words, or "keep as is" for any question.

### What not to ask

Don't ask about anything else. In particular:

- Shortcut keys are changed on NoteDock's settings screen, not here. If the user asks, tell them that.
- Don't ask how daily notes are laid out inside the folder. If the user asks for daily notes straight in the folder as in Obsidian, send `dailyLayout: "flat"`. If the user asks for the month folders, send `dailyLayout: "nested"`. Don't send `dailyLayout: null` for that: null lets NoteDock decide from the folder, which can still be `flat`.
- Don't ask about templates for daily notes. A user who wants one can make it with you in the chat later and set it with `periodicTemplates`.
- The place of the `Tasks` folder (at the top of the notes folder) can't be changed. If the user asks, say so.

## 4. Save the answers

Change only what the user asked to change. Leave out every item they want to keep as is, every item they didn't answer, and every item whose answer is the same as the current value.

| Answer | What to send |
| --- | --- |
| A display language | `set_language` with `language`: `auto`, `en` or `ja` |
| Use daily notes, in a folder | `periodicRoot`: that folder, such as `"Daily Notes"` |
| Choose the daily note folder later on the settings screen | Nothing. Tell the user where the field is, as in the option's description |
| Don't use daily notes | `periodicRoot: null`. This removes the setting and hides the button that opens today's note |
| An image folder | `attachmentDir`: that folder, such as `"assets/images"` |
| Images in the default place (`attachments`) | `attachmentDir: null` |
| Folders to hide or show again, only if the user asks | `unlisted`: the whole list after the change. The list replaces the current one, so include the names already in it that should stay hidden |
| Hide no folders | `unlisted: null` |

Write folder paths relative to the notes folder, with `/` between folder names, and without a leading `/` or `..`.

Send all of the `periodicRoot`, `dailyLayout`, `attachmentDir` and `unlisted` changes in one `set_vault_settings` call. When the user only chooses a folder, send only `periodicRoot`: NoteDock decides the layout from the folder. When a user with no daily note folder yet chooses a folder and also asks for daily notes straight in the folder (or in the month folders), send `periodicRoot` and `dailyLayout` in that same call. If the answer has anything in `errors`, none of the changes in that call were saved. Tell the user the reasons, ask again only about those items, and send the call again. If you sent `periodicRoot` as a folder (not null) and the answer has an empty `errors` but no `dailyLayoutInUse`, the running NoteDock server is an older version: tell the user to reopen the Claude app before opening today's note, because the older server makes the year folders and puts the note in `<folder>/2026/Daily/`, not straight in the folder.

An error that says the running server is an older version is different. Only the item it names wasn't saved, and the other changes in that call were saved. Don't send the call again. Tell the user that the item wasn't saved, and ask them to reopen the Claude app so the newer NoteDock server starts, then ask you again in the chat.

## 5. Tell the user what changed

In the user's language, list each setting you changed with its new value, and say which ones stayed as they were. If daily notes are now on, give the path where today's daily note will go, using `dailyLayoutInUse` from the answer of the call that saved the settings (or of a call with no arguments). With `nested`, that is like `Daily Notes/2026/Daily/12/2026-12-07.md` with today's date. With `flat`, that is like `Daily Notes/2026-12-07.md`. When it's `flat` and the user didn't ask for it, say why: the folder already has notes named by date straight inside it, so NoteDock keeps putting daily notes there, as in Obsidian. Also say the user can ask you in the chat to use the month folders instead. When it's `nested` for a folder that already existed, look at that folder (for example, list it). If it has notes named by date straight inside it, say in one sentence that NoteDock uses the month folders because a `<year>/Daily` folder is there (NoteDock 0.1.13 and earlier made one each time a daily, weekly or other periodic note was opened), and that the user can ask you in the chat to put daily notes straight in the folder. When the answer had no `dailyLayoutInUse` (an older server, as in step 4), don't give a path. Ask the user to reopen the Claude app first instead.
