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

## 3. Ask the questions

Ask all of the questions in one message, numbered, and show the current value for each one. The user can answer "keep as is" to any of them. If the user already gave some answers along with the command, use those and ask only about the rest.

1. **Display language** of NoteDock's screens. This is one setting for all of NoteDock, not just this folder.
   - Auto: Japanese when Claude Code's language setting is Japanese, English otherwise
   - English
   - 日本語 (Japanese)
2. **Daily notes.** Will they use daily notes? If yes, which folder should hold them? The calendar, today's schedule and the button that opens today's note all use daily notes. The folder is a path inside the notes folder, such as `Journal` or `daily`. Inside it, NoteDock uses a fixed layout that can't be changed: `<folder>/2026/Daily/2026-12-07.md` for daily notes, with `Weekly`, `Monthly` and `Quarterly` folders next to `Daily`.
3. **Pasted images.** Which folder should images pasted into a note go in? When this isn't set, they go in the `attachments` folder at the top of the notes folder.
4. **Folders to hide** from the file list. Give folder names without `/`. A folder with one of these names is hidden at any depth.

Don't ask about anything else. In particular:

- Shortcut keys are changed on NoteDock's settings screen, not here. If the user asks, tell them that.
- The layout inside the daily note folder and the place of the `Tasks` folder (at the top of the notes folder) can't be changed. If the user asks, say so.

## 4. Save the answers

Change only what the user asked to change. Leave out every item they want to keep as is.

| Answer | What to send |
| --- | --- |
| A display language | `set_language` with `language`: `auto`, `en` or `ja` |
| Use daily notes, in a folder | `periodicRoot`: that folder, such as `"Journal"` |
| Don't use daily notes | `periodicRoot: null`. This removes the setting and hides the button that opens today's note |
| An image folder | `attachmentDir`: that folder, such as `"assets/images"` |
| Images in the default place | `attachmentDir: null` |
| Folders to hide | `unlisted`: the whole list of names. It replaces the current list, so include the names they want to keep |
| Hide no folders | `unlisted: null` |

Write folder paths relative to the notes folder, with `/` between folder names, and without a leading `/` or `..`.

Send all of the `periodicRoot`, `attachmentDir` and `unlisted` changes in one `set_vault_settings` call. If the answer has anything in `errors`, none of the changes in that call were saved. Tell the user the reasons, ask again only about those items, and send the call again.

## 5. Tell the user what changed

In the user's language, list each setting you changed with its new value, and say which ones stayed as they were. If daily notes are now on, give the path where today's daily note will go, such as `Journal/2026/Daily/2026-12-07.md` with today's date.
