# NoteDock

日本語は[こちら](#日本語)。

NoteDock is a plugin that lets you write notes inside the Claude desktop app.

When you open a notes folder in the Code tab, an "Open note" button appears in the banner. The banner is the thin notice bar just above the chat's message box. Press the button and the editor opens in the browser panel on the right side of the app (the panel where the desktop app shows web pages), where you can start writing notes right away.

![The NoteDock editor showing a note with a callout box, an embedded image, and the Backlinks list under the outline](docs/images/editor.png)

The screenshot shows the editor opened with a test notes folder. In the desktop app, the same editor appears in the browser panel.

## What you can do

- Read and write the notes in your notes folder in the panel next to the chat with Claude
- Point Claude to lines, notes, or headings with `@` from the editor's chat box
- Pick up changes that Claude or other apps such as Obsidian make to your notes. When you save a note in NoteDock, the content from before is kept as a backup for 1 to 30 days. When another app changes the note open in the editor, what the editor had is kept for 7 days. A note that isn't open in the editor gets no backup when Claude or another app changes it
- Open daily notes (one note for each day) from the calendar. Today's schedule lists the events you write in today's daily note. Tasks are kept as one note per task
- See the path from your goals for the year to today's tasks, if you use the Obsidian plugin Polaris Planner. See "Linking with Polaris Planner" below
- Follow `[[links]]` and see which notes link to the open note (Backlinks). Obsidian callouts and `![[image.png]]` images are shown too
- Ask Claude in the chat to show a note in the editor, for example "Summarize this week's meetings into a note and show it in NoteDock". This works in the Claude desktop app, in a chat where you have pressed "Open note". It hasn't been tried in the actual Claude desktop app yet
- In a chat where NoteDock is open, click the "NoteDock" link that appears after a link to a note in Claude's reply to open that note in the editor. See "Opening notes from links in Claude's replies" below
- Drag the borders between table columns to change their widths, and choose the body width on the settings screen. Tables too wide for the body are shown wider. See "Tables and the body width" below
- Find a note with "Find" by its name, by an alias written in `aliases` in its properties, or by text in the note. Notes that contain the text are listed under "Notes containing this text", each with the line that contains it

How each kind of Obsidian syntax looks in NoteDock is listed in "Coming from Obsidian or Notion" below.

## Before you start

- **This is a preview release.** It is still in development and may behave unexpectedly.
- **Try it on a copy of your notes first.** Don't start with the notes folder you use every day. If that folder is managed with Git, though, you can undo any changes, so it's fine to use it as is.
- It works only in the desktop app's **Code tab**. NoteDock officially supports Macs with Apple silicon. Intel Macs aren't officially supported. Windows is experimental (see "Windows (experimental)" below). The Code tab needs a paid plan (see "Requirements" below).
- **The author has checked the installation steps only with an Ultra plan account connected to GitHub.** If you can't choose NoteDock on claude.ai, install it from the zip file instead (see "If that doesn't work" below).

## Requirements

- The Claude desktop app on a Mac with Apple silicon (for Windows, see "Windows (experimental)" below)
- A Claude plan that includes Claude Code: Pro or higher. The Free plan doesn't include it
- Nothing else to install, such as Node.js

The Code tab is where you use Claude Code in the desktop app. You choose a folder on your computer, and Claude reads and edits the files in it. NoteDock runs only in this tab, so you need a plan that includes Claude Code. According to the [official pricing page](https://claude.com/pricing), as of December 2026 Pro costs $20 a month billed monthly, or $17 a month billed annually ($200 up front). Check that page for current prices.

The editor relies on a server that runs on your computer. This README calls it "the editor server". The server is distributed as a single executable file, called "the server executable" here. There are four builds: Mac (Apple silicon and Intel) and Windows (x64 and ARM64). NoteDock officially supports only Macs with Apple silicon. The Intel Mac build is released, but Intel Macs aren't officially supported. For the Windows builds, see "Windows (experimental)" below. How far each one has been tested is described in "Tested environments" below.

NoteDock doesn't work in these environments:

- Linux, and Linux running inside Windows (WSL)
- Claude Code in the terminal only, because there is no browser panel

It also doesn't work in the following folders. Open the folder that contains your notes instead.

- Your home folder itself, `/`, and `/Users`

## Installation

### Standard installation (from claude.ai)

NoteDock's code is published in the GitHub repository `kuma8088/notedock` (a repository is where the code is published). You add this repository on claude.ai and install NoteDock from it.

1. Open claude.ai in your browser and sign in
2. Go to "Customize" → "Plugins" → "Add" → "Add marketplace" → "Add from a repository"
3. Click the "URL" field and a search box appears. Type `notedock` and choose `kuma8088/notedock` from the results. If it doesn't show up, paste `https://github.com/kuma8088/notedock`
4. Leave "Sync automatically" on and press "Sync"
5. After about 10 seconds, "Notedock" appears in the list (this screen shows NoteDock as "Notedock"). Press "Add" on the right
6. When the confirmation "The Notedock plugin includes components that run code" appears, press "Continue". You see this confirmation because NoteDock runs programs on your computer without asking each time. What it runs is described in "Security" below
7. When "Notedock is installed and ready to use." appears, the installation is done
8. In the desktop app, open "Customize" → "Plugins" and check that Notedock is in the list. If it isn't there yet, wait a while and open the list again
9. Then open a new chat

Plugins installed on claude.ai also reach the desktop app signed in to the same account. This can take a little while, and NoteDock may not work in chats started before it arrives. Confirm in step 8 that it has arrived, then open a new chat.

If you can't choose `kuma8088/notedock` in the steps above, use the zip steps in "If that doesn't work" below. How the search box in step 3 behaves for accounts that haven't connected claude.ai to GitHub hasn't been checked yet.

On Team and Enterprise plans, depending on your admin's settings, "Add" may not include an option for adding plugins. If so, ask your admin.

### If that doesn't work (when you can't add it on claude.ai)

You can also install the plugin's zip file directly.

1. Open this repository's page on GitHub and download `notedock-mod-<version>.zip` from "Releases"
2. In the desktop app, go to "Customize" → "Plugins" → "Add" → "Upload plugin"
3. Choose the zip you downloaded and press "Upload"
4. Open a new chat

After installation, the plugin's screen shows "Can run code without asking". That's because NoteDock runs programs without asking you each time. What it runs is described in "Security" below.

### Checking that it's installed

- If Notedock is in the list under "Customize" → "Plugins", it's installed
- When you open a notes folder in the Code tab and start a chat, "Open note" appears in the banner

If you search for "note" under "+" → "Plugins" in the message box, NoteDock's skill "tasks" shows up labeled "Notedock". To check whether NoteDock is installed, though, the list under "Customize" → "Plugins" above is the reliable way.

### Using it in a folder for the first time

The first time you open a chat in a new folder, you may be asked whether to trust the folder ("Trust workspace"). NoteDock may not load in that chat. After trusting the folder, open another new chat.

## The first time you press "Open note"

The first time only, NoteDock downloads the server executable from GitHub. It is about 80 MB; the exact size varies a little by OS and CPU type. Until the download finishes, the banner shows "Preparing…".

- It downloads only files from this repository's Releases
- After downloading, it checks the file with a hash value (SHA-256). A hash value is calculated from a file's contents. If even one character is different, the value is completely different
- The correct values are built into NoteDock. If a value doesn't match, NoteDock deletes the file without using it
- The hash value is also checked the first time the server starts after the app loads NoteDock, not only when downloading. If it doesn't match, NoteDock deletes the file and doesn't start the server
- When downloading, GitHub sees your IP address. Nothing reaches the author. All the author can see is the total download count that GitHub reports

Installing NoteDock doesn't download anything by itself. The download happens the first time you press "Open note". In folders where you have pressed it before, NoteDock downloads new versions on its own when the Claude app picks them up. Each version takes about 80 MB.

If the editor doesn't appear on the right side of the app, press the "Open" button on the browser card in the chat.

When the editor opens, no note is open yet. The left side shows a "New note" button and a "Find" button. Once you have opened notes, a "Recently opened" list appears below them; click a note in the list to open it. The list shows up to 20 notes, newest first. Notes that were deleted or renamed, and notes in folders hidden from the file list, aren't shown. Before you have opened any note, the two buttons and a short guide appear instead of the list.

In a folder where you have pressed "Open note" once, the editor server starts automatically from then on whenever you start a chat. In folders where you haven't pressed it, NoteDock only shows the button and doesn't start anything.

If you start a chat in a folder inside a folder where you have pressed "Open note", such as a project folder inside your notes folder, NoteDock opens the folder above, the one where you pressed it. The editor, daily notes, and settings are the same as in a chat started in that folder. If you have pressed it in more than one of the folders above, NoteDock opens the highest one. If you haven't pressed it in any of them, NoteDock opens the chat's own folder, as before. Once you have pressed it in a folder above, the editor server also starts automatically when you start a chat in a folder inside it. This works in chats started after NoteDock 0.1.17 has arrived.

In a chat that opened the folder above, when you give `/note` or Claude's open_note tool a path that isn't a full path, NoteDock first looks for the note from the chat's folder, and then from the folder that opened. If the note is in both places, the one in the chat's folder opens. If it is in neither, NoteDock asks whether to create it in the chat's folder, as in 0.1.16. A full path works too.

If you want chats in a folder inside to open their own folder instead, remove the entry for the folder above (the `"/Users/…": {"at": …}` pair; on Windows the key is in lowercase and each `\` is written as `\\`, such as `"c:\\users\\…"`) from `opened.json` in NoteDock's data folder (on a Mac, `~/Library/Application Support/NoteDock`; on Windows, see "Windows (experimental)" below). The file is a single line of JSON, so remove only that pair and the comma next to it. If the file gets broken or you delete the whole line, the list of opened folders becomes empty and the server no longer starts automatically in any folder. Press "Open note" again in a chat in each folder you use to add it back. The folder above is also added back the next time you press "Open note" in a chat started in that folder.

## Choosing settings with /notedock:setup

If you'd like Claude to walk you through NoteDock's settings, type `/notedock:setup` in a Claude chat. Claude asks about the following settings and shows buttons to choose from. Click an option for each one. Besides the options, there is also a box where you can type your own answer. If you have set something before, the first option keeps it as it is. Claude sets them the way you answer:

- The display language (see "Display language" below). If you haven't chosen English or 日本語 before, Auto, the recommended option, comes first
- Whether to use daily notes, and which folder they go in (see "Daily notes and tasks" below). If no folder is set yet, the options are a folder named `Daily Notes`, choosing the folder later on the settings screen, and not using daily notes
- The folder where images you paste into a note are saved. If no folder is set yet, the options are `attachments` (the default) and `assets`

If buttons can't be shown in the chat, Claude asks the same questions in one message instead, with a letter for each option, so you can answer briefly, like "1a 2c". Claude doesn't ask about folders to hide from the file list. If you want to hide some, ask Claude in the chat.

You don't have to use it. NoteDock works without it, and you can ask Claude in the chat to change any of these settings later. Claude doesn't ask about shortcut keys, so change those on the editor's settings screen. The settings screen also mentions this command. Under "Ask Claude to change other settings", the settings screen lists examples of what you can ask, such as colors, text size, and where pasted images go. Clicking one closes the settings screen and puts it in the editor's chat box. It isn't sent until you send it, so you can edit it first.

NoteDock's tools reach Claude only after you press "Open note", and even then they can take up to about 20 seconds. If you run `/notedock:setup` right after pressing the button, Claude waits and searches for the tools again, for about a minute at most. If they still haven't arrived, Claude asks you to press "Open note" and run the command again.

If `/notedock:setup` doesn't appear in the "/" menu of the message box after an update, quit the desktop app and open it again (see "Updating" below).

## Sending messages from the chat box

The chat box is where you write messages to Claude from the editor. Enter sends the message and Shift+Enter starts a new line. While the `@` list described in the next section is open, Enter inserts the item you picked instead of sending.

Drag the top of the chat box to move it to one of five places: top left, top right, bottom left, bottom center, or bottom right. The right column is the area on the right side of the editor where the calendar, the schedule, the task list, the tag list, the file list, and the outline appear. While nothing is open there, or while the column is hidden with the "Right column" button, the chat box sits at the edge of the window. While the right column is showing, the chat box stays on the note's side, to the left of the column, and doesn't cover the column. If the note's side is narrower than the chat box, the chat box gets narrower. If the window is so narrow that the note's side would be narrower than 224 pixels (a window narrower than 544 pixels when the column is 320 pixels wide), the chat box sits at the edge of the window, as it does while the column isn't showing, and covers the column.

At the top left and top right, the chat box and, when it's folded, the speech-bubble button sit below the row of formatting buttons, so they don't cover those buttons. While the search bar (Cmd+F) is open below that row, they sit below the search bar, and they move back up when you close it. In a low window, though, the top part of the open chat box (the header row with the fold button and the drag handle) can be hidden under the search bar while the search bar is open, so that the message box stays inside the window. Close the search bar to bring it back. While the speech-bubble button of the folded chat box is at the top left or top right, short notices appear at the bottom of the editor instead of the top, as they do while the chat box is open at the top.

While the chat box is at the bottom, the note leaves as much room below its last line as the chat box is tall, so scrolling to the end shows the last line above the chat box, even when the conversation is expanded. In a narrow or short window, though, the expanded chat box can become almost as tall as the editor, and then there is no room above it for the last line. Collapse the conversation or fold the chat box to read it. While the chat box is folded at the bottom, the note leaves room for the speech-bubble button (about 52 pixels), so the last line can scroll clear of the button. A note in the right pane, which opens when you press the "Split right" button or Cmd-click a note, doesn't get either of these spaces.

When the editor is opened in a window 640 pixels wide or narrower, the chat box starts folded, even if you had it open before. Press the speech-bubble button ("Open chat") to open it. If you open or fold it yourself, NoteDock remembers that, and a wider window shows it the way you left it.

## Pointing to lines and notes with @ in the chat

Type `@` in the editor's chat box and a list of things you can point to appears. Pick one with the up and down arrow keys and choose it with Enter or Tab. Esc closes the list. What you choose appears as a chip above the message box, such as the note's name. Lines you select in the editor appear there on their own, as "Line 10 selected" or "Lines 10–12 selected". Press × on a chip to remove it. Once a message is sent, its chips are removed. To send the same lines again, select them again. The message box doesn't show file paths; when you send, NoteDock adds the places the chips point to at the start of the message, in a form like `@Notes.md#L12-18`, and your message bubble shows them as the same chips. You can send up to 4,000 characters in one message from the chat box, including any chips and images.

- **The lines you selected**: points to the lines selected in the editor. The list shows the line numbers and the start of the selected text, as in "Line 10: Open your .md notes…" or "Lines 10–12: …". If the lines are in a different note from the one open in the left pane, the note's name comes first
- **Notes**: points to a whole note. Type a name after `@` to narrow down the list
- **Headings**: type up to `#`, as in `@Notes#`, and that note's headings appear. Choosing one points to the lines in that heading's section

The line numbers in the list are the line numbers in the file. Headings and blank lines count as lines too, so the numbers may not match what you count by eye in the editing view.

When you send a message that points to lines, NoteDock reads those lines from the saved file and sends them to Claude along with the message.

- Unsaved changes aren't included. When there are unsaved changes, the list tells you so
- You can point to up to 5 places in one message. Long ranges are cut off partway
- Notes whose path contains a space, `#`, `@`, `:`, or `\`, and notes inside folders whose names start with `.`, don't appear in the list

In Claude Code in the terminal, typing `@` in Claude's message box also shows your selected lines in the list, as "Line 10" or "Lines 10–12". You can also type `@selection` to find it. This works only in chats where the editor is open. It doesn't appear in the desktop app's message box. In the desktop app, use `@` in the editor's chat box.

## Opening notes from links in Claude's replies

In the Claude desktop app, when one of Claude's replies has a link to a note in your notes folder, a "NoteDock" link appears after it. Click "NoteDock" to open the note in the editor in the browser panel. The original link stays, and clicking it opens the note in the app's own view, as it would without NoteDock. NoteDock changes only how the reply is displayed. The saved conversation doesn't change.

"NoteDock" appears only when all of these are true:

- You're using the Claude desktop app, not the terminal version
- In this chat, you have pressed "Open note", used `/note`, or had Claude open a note in NoteDock, and the NoteDock server is running
- The running NoteDock server is the same version as the NoteDock plugin the chat uses, or newer. If you update as described in "Updating" below and press "Open note" in a new chat, the chat meets this condition. While an older server is still running, "NoteDock" doesn't appear
- Links in the chat open in the app's Browser pane. The first time you click a link in a chat, the Claude app asks whether links open in the Browser pane or in your default browser. Choose the Browser pane
- The link is a Markdown link (blue text) to a `.md` file in your notes folder, written as a full path, for example `/Users/you/notes/Plan.md`, or `C:\Users\you\notes\Plan.md` on Windows. A path with spaces works too, and so does a line number after the path, such as `Plan.md:13`. With a line number, NoteDock opens the note but doesn't jump to that line

It doesn't appear after a path written in a gray code box (including code indented by four spaces) or as plain text, after a link to a file outside your notes folder, in a folder whose name starts with `.`, or in a `node_modules` folder, or after a link written as a relative path.

In a chat started in a folder inside a folder where you have pressed "Open note", your notes folder is the folder that opened, the one above. Links to notes outside the chat's folder get "NoteDock" too, as long as they are in the folder that opened.

The "NoteDock" link holds only the editor's address, the note's path, and the display language, not the token that opens the editor. So it opens the editor only in a browser where the editor was opened before with "Open note" or a `/note` link. If the link opens in your default browser, such as Chrome, "Couldn’t open the editor" appears. To open links in the Browser pane again, turn on "Open links in built-in browser" in the Browser pane's ⋯ menu. If it isn't there, open More settings in that menu. An editor opened in a new tab from "NoteDock" starts without a connected chat. It connects to a running chat in the same vault as described in "You can't send from the editor's chat" below; if it doesn't connect, press "Open note" to send.

The author has seen these links in the actual Claude desktop app, on a Mac with 0.1.17 and on Windows 11 (ARM64) with 0.1.20 just before its release.

## Tables and the body width

To change the width of a table column, drag the border between columns. The pointer changes to a double arrow when it is over a border. The widths are kept by NoteDock in its data folder and aren't written into the note, so Obsidian and other apps still show the table with their usual widths. Double-click any border of a table to put all its columns back to their original widths. You can also change the widths of tables in notes that the editor can't edit.

The widths stay with the table when you add or delete other tables in the note, add a column, or move a column with the right-click menu. One exception: in a note with two or more tables whose headings are exactly the same, adding or deleting a table can move the widths to another of those tables or put them back to the original widths. If this happens, set the widths again. A column you add starts at its original width. If you change the text of a column's heading, its width stays too. The exception is a table with only two columns, where changing either heading puts both columns back to their original widths. When you rename a note or folder in NoteDock, the widths move with it. When you rename it in another app such as Finder, they go back to the original widths.

In a table that fits the body width, dragging a border between columns changes the column on its left, and the whole table gets wider or narrower with it. Once the table is as wide as the editor, the column next to it gets narrower instead. Once you have dragged a border, the width of the whole table stays the same when you add text to it. In a table that doesn't fit the body width, the column next to it always gives or takes the same amount, so the whole table keeps its width. This is how tables work in Word and Google Docs. NoteDock keeps the proportions between the columns, so when you change the body width, the table still gets wider or narrower with it, unless you have set the width of the whole table with its right edge.

To change the width of the whole table, drag its right edge. The table can be as wide as the editor. Only the last column changes until the table is that wide. After that, making the last column wider makes the column to its left narrower. To give the added space to another column, drag the borders between the columns next. A width you set with the right edge stays the same when you add text to the table or change the body width. If the width of the whole table is still automatic and you drag the right edge in a narrow window, the table is set to the width you see, and it stays that width when you go back to a wider window. To go back to the automatic width, double-click any border of the table.

Tables whose column widths you set in 0.1.18 are shown at up to 1.25 times the body width: 875 pixels for "Normal" and 1,125 pixels for "Wide". A table you had made wider than that is narrowed to this limit, keeping the proportions between its columns. A narrower table keeps the widths you set. To make a table wider again, drag its right edge. With "Panel width", there is no such limit other than the width of the editor.

If you open the note in a narrower window, or with the editor split into left and right panes, the widths you set are all narrowed in the same proportion so that no column is pushed out of view. The widths you set aren't changed by this. If you drag a border while the table is narrowed like this, the change is scaled back by the same proportion before it is kept. When you go back to a wider window, every column except the two on either side of the border you dragged appears at the width it had.

The width of the note body can be chosen on the settings screen (the gear button in the top row) under "Body width": "Normal (700 px)", "Wide (900 px)", or "Panel width", which uses the whole width of the editor. The body width changes as soon as you choose; close the settings screen to see it in your note. The setting is the same for every vault. Asking Claude to change the body width (with `set_appearance`) changes the same setting, so whichever you change last applies.

A table that doesn't fit the body width, such as one with long text, is shown wider than the body, spreading equally left and right. The more rows with long text it has, the wider it gets, up to 1.25 times the body width: 875 pixels for "Normal" and 1,125 pixels for "Wide". If the editor is narrower than that, the limit is the width of the editor. A table with so many columns that it would still need to scroll sideways at 1.25 times can go wider, up to the width of the editor. Tables that fit aren't widened. A table that doesn't fit also gets a button at its top right, "Show the table across the whole panel", shown when you move the pointer over the table or reach it with Tab. The button stays there after you change the column widths. Pressing it shows the table across the whole NoteDock panel, laid out to fit the panel's width instead of the widths you set. This view is for reading only. Close it with the × at the top right, the Esc key, or by clicking outside the table.

## Buttons in the top row and the right column

Seven buttons in the top row show or hide something: "Calendar", "Schedule", "Tasks", "Tags", "Files", "Outline", and "Split right". A button that is on has a light orange background with an orange border and icon. A button that is off looks the same as the other buttons around it. The names and icons of the buttons are the same whether they're on or off. The "Split right" button doesn't appear in windows 640 pixels wide or narrower.

The button at the right end of the top row, "Right column", hides the whole right column at once: the calendar, the schedule, the task list, the tag list, the file list, and the outline. Press it again to bring back the same things at the same width. This button is orange too while the column is showing. When the window is too narrow for one line, the buttons wrap onto a second line, and this button comes last on that line. In windows 640 pixels wide or narrower, the note's location appears below them on a third line.

- While the column is hidden, buttons that were on stay orange. Here, orange means that the panel will be there when the column comes back
- If you press "Calendar", "Schedule", "Tasks", "Tags", "Files", or "Outline" while the column is hidden, the column comes back with what you pressed showing. This is also true for a button that is already on: it doesn't turn off, and the column comes back
- The top row shows the location of the open note. Pressing the name of a folder in it while the column is hidden also brings the column back, with the file list showing
- When all six buttons other than "Split right" are off, there is nothing to hide, so the "Right column" button is dimmed and can't be pressed
- Notes placed side by side with "Split right" aren't hidden by the "Right column" button
- The "Right column" button has no keyboard shortcut

For each notes folder, NoteDock remembers whether the column is hidden and whether "Calendar", "Schedule", "Tasks", "Tags", and "Files" are on. This stays after you quit the Claude app, so the editor opens the same way the next time. There are two exceptions:

- The outline and "Split right" aren't remembered. They are always closed when the editor opens
- In a window 640 pixels wide or narrower, the right column starts closed. What NoteDock remembers doesn't change

If you have never turned "Files" on or off, the file list appears when you start the editor without opening a note in a window wider than 640 pixels, so that you can choose a note. If you turned "Files" off, it doesn't appear.

## Display language

NoteDock's screens are in English by default. To change the language, press the gear button in the top row of the editor to open the settings screen. The button is named "Settings". Under "Language" on the settings screen, you can choose one of three options:

- "Auto (follow Claude Code)": shows Japanese only when the `language` value in Claude Code's settings file (such as `~/.claude/settings.json`) is Japanese, and English otherwise. The Claude app's own display language isn't used. If you haven't chosen anything, NoteDock behaves the same as this option
- "English": shows English
- "日本語": shows Japanese

The language is one setting for all of NoteDock. Choosing 日本語 in the editor for one folder changes the other folders too. When you choose an option, NoteDock saves what you're writing, reloads, and shows the language you chose. You don't need to reload it yourself. Editors already open for other folders switch the same way within a few seconds. The same happens when Claude changes the language, for example with `/notedock:setup`. If you choose English or 日本語, the editor stays in that language even when Claude reopens it. If what you're writing conflicts with another change, the editor switches after you choose which version to keep.

Right after you switch to "Auto (follow Claude Code)", the editor may show the language of the browser it runs in. It follows Claude Code's setting from the next time you press "Open note".

Some reasons that come from the editor server, such as why a shortcut key couldn't be saved or that a settings.json file is broken, are shown in English even when the display language is Japanese.

Whichever language you choose, the values NoteDock writes into your notes are in English. Task statuses are written as Not started, In progress, Done, and On hold, and the link to a task that NoteDock adds to a line is labeled →Task. Japanese values written by version 0.1.7 and earlier (未着手, 進行中, 完了, 保留, and →タスク) are read as the same values. Opening a note doesn't rewrite them. Tasks made while linked with Polaris Planner are different: their property names and values are in Japanese, the same as Polaris Planner writes in Obsidian.

## Daily notes and tasks

The calendar, today's schedule, and the button that opens today's note all use daily notes. NoteDock doesn't know where your daily notes go until you choose a folder for them. Until then, the calendar and the schedule aren't shown.

If you link NoteDock with Polaris Planner, the places, layouts, and templates in this section aren't used while linking is on. See "Linking with Polaris Planner" below.

To choose the folder, open the settings screen with the "Settings" button in the top row of the editor and press the "Daily notes folder" field. The folders in your notes folder appear. Click a folder, then press "Use this folder". The calendar and the schedule then appear, except in these cases:

- The editor was opened in a window 640 pixels wide or narrower. Widening the window afterward doesn't change this
- The window is 640 pixels wide or narrower when you choose
- The outline is shown
- The right column is hidden with the "Right column" button

If the right column is hidden, press the "Right column" button to see them. In the other cases, open them with the "Calendar" and "Schedule" buttons.

You can also choose the folder with `/notedock:setup`, or ask Claude in the chat, for example "Put NoteDock's daily notes in the Journal folder."

When the editor is opened in a window 640 pixels wide or narrower, the right column (the calendar, the schedule, the task list, the tag list, the file list, and the outline) starts closed so that it doesn't cover the note, even if you had it open before. Open it with the buttons in the top row, such as "Calendar" and "Schedule". Choosing the daily notes folder later in the narrow window doesn't open a closed calendar or schedule either. In a wider window, the calendar and the lists you had on appear again. The outline doesn't. If you left the column hidden with the "Right column" button, it stays hidden.

If you show the calendar with the "Calendar" button before choosing a folder, it shows "The folder for periodic notes isn't set. Choose one to open daily notes from the calendar." and a "Choose a folder" button.

If you choose a different folder later, the notes in the old folder stay where they are. NoteDock doesn't move them. To stop using daily notes, press "Don't use" on the screen where you choose the folder, or ask Claude in the chat to remove the setting. When it's removed, the calendar, the schedule, and the button that opens today's note disappear. Either way, the daily notes layout and the template settings for periodic notes are removed too.

Inside that folder, NoteDock puts notes in these places:

- Daily notes: `<folder>/2026/Daily/12/2026-12-07.md` (one folder for each month, named `01` to `12`)
- Weekly notes: `<folder>/2026/Weekly/2026-W50.md`
- Monthly notes: `<folder>/2026/Monthly/2026-12.md`
- Quarterly notes: `<folder>/2026/Quarterly/2026-Q4.md`
- Yearly notes: `<folder>/2026/2026.md`

Daily notes can also go straight into the folder, named by date as in Obsidian: `<folder>/2026-12-07.md`. If the folder you choose already has notes named by date straight inside it (such as `2026-12-06.md`) and no `<year>/Daily` folder, NoteDock keeps putting daily notes there without asking. So if you kept daily notes in one folder in Obsidian, choosing that folder is enough. But NoteDock 0.1.13 and earlier created `Daily`, `Weekly`, `Monthly`, and `Quarterly` folders in a year folder such as `<folder>/2026` each time it opened a note there, whether it was today's note or a daily, weekly, monthly, quarterly, or yearly note opened from the calendar. If that left a `Daily` folder in any year folder, NoteDock now uses the month folders. In that case, ask Claude in the chat to put daily notes straight into the folder. Otherwise NoteDock uses the month folders. To choose the layout yourself, ask Claude in the chat, for example "Put NoteDock's daily notes straight into the daily notes folder, as in Obsidian" or "Put NoteDock's daily notes in month folders." Your choice is then kept, whatever is in the folder. When daily notes go straight into the folder, opening a daily note doesn't create the `2026` folder. A folder such as `<folder>/2026/Weekly` is created only when you open a note that goes in it. Weekly, monthly, quarterly, and yearly notes stay in the places listed above.

NoteDock looks for a daily note in three places: the month folder, `<folder>/2026/Daily/2026-12-07.md` (where version 0.1.13 and earlier put daily notes), and straight in the folder. If the note is in any of them, NoteDock opens it and shows it on the calendar, and doesn't make another one. A new daily note is made only in the place for the layout you chose. NoteDock doesn't move notes.

To start new daily, weekly, monthly, quarterly, or yearly notes from a template, ask Claude in the chat, for example "Use Templates/Daily.md as the template for NoteDock's daily notes." With or without a template, a new note starts with links to its week, month, quarter, and year, such as `[[2026-W50]] [[2026-12]] [[2026-Q4]] [[2026]]`.

Tasks are notes in the `Tasks` folder at the top of your notes folder. This location can't be changed. Only while NoteDock is linked with Polaris Planner, new tasks go in Polaris Planner's task folder.

If you don't use tasks, hide the task list with the "Tasks" button. The "Calendar" and "Schedule" buttons hide and show the calendar and the schedule in the same way. The rest of the editor works the same.

## Linking with Polaris Planner

This feature is in version 0.1.21 and later. It works with Polaris Planner 0.1.0, 0.1.1, and 0.1.2, and from NoteDock 0.1.22 also with 0.2.0. With a version NoteDock doesn't know, it is view only (see "When it becomes view only" below).

[Polaris Planner](https://github.com/kuma8088/obsidian-polaris-planner) is an Obsidian plugin that connects your goals for the year to today's tasks through notes. It is made by the author of NoteDock. If you use it, link NoteDock with it to see your goals and today's tasks in NoteDock while you work with Claude. If you don't use it, there is nothing to do. Linking is off at first, and until you turn it on, NoteDock works as before.

### Turning it on and off

Open the settings screen with the "Settings" button in the top row of the editor and turn on "Link with Polaris Planner". This item appears only when Polaris Planner is installed in your notes folder. If you remove Polaris Planner while linking is on, the item stays so that you can turn it off. The setting applies to that folder only. Claude can't change it for you, so use this screen.

Turning it on or off can change where NoteDock looks for today's note. If today's note is only in the old place, the settings screen shows where the note is and where to move it. Move it first, and you won't end up with two notes for the same day. NoteDock doesn't move notes.

### What changes when it's on

- Today's note shows the path from your goals to today's tasks. This year, this quarter, this month, this week, and today are listed from top to bottom. Clicking a goal opens its note. Where it appears depends on the note and on Polaris Planner:
  - If the note has a `polaris-planner` code block that contains `今日` (today), it appears in place of that block
  - If there is no such block and "目標の枠" (goal frame) is on in Polaris Planner 0.2.0, it appears in a frame at the top of the note. The frame is only on the screen and is never written to the file. It starts off if you upgraded from an earlier version of Polaris Planner
  - Otherwise, press "Insert" in the right column to put the block at the top of the note. With Polaris Planner 0.2.0, "Insert" isn't shown if you keep your own style for daily notes, so that your notes keep their form. Turn on the goal frame to see your goals
- With Polaris Planner 0.2.0, NoteDock follows the note style you chose there for daily, weekly, monthly, quarterly, and yearly notes. With "今の自分の形のまま" (keep my own style), new notes are made from your own template, or blank if you have none, and nothing is added. Periods set to "使わない" (not used) aren't created or shown. You make these choices in Polaris Planner's settings, not in NoteDock. If you are new to Polaris Planner and haven't chosen yet, NoteDock doesn't create notes in the Polaris Planner style; open the Polaris Planner home in Obsidian and choose first
- With Polaris Planner 0.1.0, 0.1.1, and 0.1.2, and with 0.2.0 until you choose, NoteDock decides the style for each period from the notes you already have. Periods you have been writing from your own template or as blank notes are read and created in the folder and style you set in Obsidian, and links to them use your own note names. If you haven't set a daily note template and your latest daily note has no Polaris Planner headings, the next daily note is blank. With 0.1.x, a note you create from Polaris Planner's home in Obsidian still has the Polaris Planner headings
- Notes for earlier and later days show only that day's goals, not tasks
- The task list in the right column is divided into "Today's tasks", "Upcoming tasks", and "NoteDock tasks". Tasks you already have in the `Tasks` folder stay as they were, under "NoteDock tasks"
- Clicking a task's checkbox marks it done or not done. Both the task note and its lines in today's note change
- "+ Add task" adds a task with a name, a project, and the day to do it. When you choose a project, the goals it leads to appear
- "Make task" makes a Polaris Planner task too. The note goes in Polaris Planner's task folder, and the line becomes a `[[name]]` link. Claude is told to use the same form when you ask for a task in the chat
- The button in the top row of the editor that opens today's note, the calendar, and the schedule use the same daily notes as Obsidian. They work even if you haven't chosen a "Daily notes folder" in NoteDock. New notes are made from the same template as in Obsidian, without the line of links that NoteDock usually puts at the top. With Polaris Planner 0.1.2 and 0.2.0, if you haven't changed its daily notes location, the place is the one set in Obsidian's Daily notes or Periodic Notes, and NoteDock creates the note there too
- If a weekly, monthly, quarterly, or yearly note doesn't exist yet, press "Create" or open it from the calendar. Only that one note is made. With Polaris Planner 0.2.0, NoteDock uses the folder and name set in Periodic Notes if that period is turned on there. With 0.1.x, it does so for periods you have been writing in your own style. Links to a period in a note, such as `[[2027-W05]]`, create the note in the same way
- For periods in your own style, if the same period has a note both in your own folder and in Polaris Planner's plan folder, NoteDock reads the one in your own folder with 0.2.0, and the one in the plan folder with 0.1.x

While linking is on, "Daily notes folder" on the settings screen can't be pressed. The folder and templates you set in NoteDock are kept, and NoteDock uses them again when you turn linking off. The same goes for a daily notes folder you choose with `/notedock:setup`: it isn't used while linking is on.

### When NoteDock writes to your notes

For this feature, NoteDock writes to your notes only when you press a button or a checkbox, or when you edit today's note and it is saved. When today's note is saved, NoteDock makes the checkboxes on its lines and the task notes agree. If a line was checked somewhere else, such as in another app or while linking was off, NoteDock leaves the check and the task as they are and tells you which task it is. Opening a note or looking at the lists writes nothing. NoteDock only reads the `.obsidian` folder and never changes it.

If you set daily notes to "使わない" (not used) in Polaris Planner 0.2.0, or haven't made your choices there yet, NoteDock doesn't write to your daily notes. "+ Add task" then writes nothing to the daily note. It creates the task note, and if no tasks are chosen for today yet, it also puts today's date in the notes of the other tasks that were showing for today.

If you are typing in the same note in Obsidian, NoteDock waits for Obsidian to save before it writes. It checks the lines in today's note one at a time, watches the note for about a second, and writes again if a change was lost. The checkbox on the screen changes as soon as you click it, but writing to the notes usually takes about two seconds, or up to about five seconds while you are typing in Obsidian. It takes longer if you click several tasks in a row, or if you are typing in both the task note and today's note. Five tasks clicked in a row took about 6 seconds in all, or about 11 seconds while typing in Obsidian. If you click the same task again before it finishes, the last click wins. If you quit NoteDock partway through, it writes the remaining lines before it closes. If NoteDock writes to a note while you keep typing in it in Obsidian without leaving, characters can still, rarely, be lost or end up in the wrong order. This includes starting to type again after a short pause.

If you add a task for today on a day when no tasks are chosen yet, the tasks that were showing for today are written into today's note along with it. If only the new one were written, the others would disappear from today.

### What you can't do in NoteDock

Use Polaris Planner or TaskNotes in Obsidian for these:

- Polaris Planner's home view, weekly wrap-up, monthly review, replanning, and project progress. In NoteDock, `polaris-planner` code blocks other than `今日` stay as code
- Copying goals from a longer period into a shorter one (Polaris Planner's "写す" button)
- Setting a task's time or estimate on a screen
- Marking a repeating task done. In the chart in today's note, NoteDock shows "Open it" instead of a checkbox
- Carrying over a check you put on the previous day's note after midnight. NoteDock doesn't mark the task done. Polaris Planner does if it is running in Obsidian and has already read that note. Otherwise, click the task's checkbox under "Today's tasks" or "Upcoming tasks"
- Turning tasks already in the `Tasks` folder into Polaris Planner tasks

### When it becomes view only

If a new version of Polaris Planner changes how goals are calculated or how notes are read and written, NoteDock becomes view only, so that it doesn't rewrite your notes by the old rules. You can still see your goals and tasks, but you can't add tasks, mark them done, or create notes. Do those in Obsidian until NoteDock supports that version. A message tells you while NoteDock is view only. If only the look of Polaris Planner's home view changed, you may still be able to add tasks and mark them done.

NoteDock is also view only if the property names or status values in the TaskNotes settings differ from the ones Polaris Planner uses, or if NoteDock can't work out where today's note goes from the date format, for example when the format contains the name of the month.

NoteDock also can't work out weekly notes in the `gggg-[W]ww` format, which Periodic Notes uses when its format is left empty. Only those weekly notes are affected: NoteDock says why and doesn't create them, so create them in Obsidian.

### After you turn it off

Notes made while linking was on stay as ordinary notes, and in Obsidian they are still Polaris Planner tasks. In NoteDock they disappear from the task list in the right column, and their links and checkboxes stay in the daily note. Turn linking on again and they come back to the list.

If you remove Polaris Planner, linking stops and NoteDock looks the same as when it's off. Install it again and it comes back.

### What has been checked

The author checked this in a browser, with a test vault of made-up goals. Automated tests also compare the goals, the tasks, and the notes NoteDock writes with the code of Polaris Planner 0.1.1, 0.1.2, and 0.2.0. With NoteDock 0.1.21 and Polaris Planner 0.1.2, checking a task while typing in today's note was tried 12 times in the actual window of Obsidian 1.16.2 on a Mac. The typed text was kept all 12 times, and the check was added 11 times. The other time, the typing changed the task's name before the check was added, so NoteDock left the task unchecked and said so. Japanese input was imitated by signals from a program, so it hasn't been tried with real Japanese input. NoteDock 0.1.22, built the same way as the released executables, was also run together with the Linux version of Obsidian 1.16.2 on the same vault, with Polaris Planner 0.2.0. Typing in Obsidian, switching to NoteDock to check a task, and going right back to typing was tried 56 times, and no text was lost or out of order. The CHANGELOG describes harder tests in which text was still lost. Before the release, NoteDock in Chrome was also run together with Obsidian 1.16.2 on a virtual Mac with macOS 27.2. Typing in Obsidian, switching to NoteDock to check a task, and going right back to typing was tried 20 times, and all the text and checks were kept. Before NoteDock 0.1.21 was released, linking was also tried in Chrome on Windows 11 (ARM64): turning it on, adding a task, marking tasks done, and unchecking them all worked. In the actual Claude desktop app on a Mac, the author has only seen today's tasks appear with 0.1.21. For 0.1.22, in Chrome on Windows 11 (ARM64), these were checked and worked as described: typing with the goal frame showing, marking tasks done and undoing it, creating notes in the user's own style, creating a note from a period link, and "Next" in the schedule. So were vaults with Polaris Planner 0.1.2 and vaults where no note style has been chosen yet. What changed in 0.1.22 hasn't been tried yet in the panel of the Claude desktop app, on an x64 Windows screen, or on an Intel Mac.

## Coming from Obsidian or Notion

### Obsidian

NoteDock opens an Obsidian vault as it is, without moving or converting anything. You can keep using Obsidian as before and open the same vault in NoteDock when you work with Claude. Changing the same part of the same note in both apps at the same time hasn't been tested, so try it on a copy of your notes first. The table shows how Obsidian syntax looks in NoteDock. The author checked each row by opening a test vault in this version.

| What you wrote in Obsidian | How NoteDock shows it |
|---|---|
| `[[Note]]`, `[[Note\|alias]]`, `[[folder/Note]]`, Markdown links | Shown as links. Clicking one opens the note. A link with an alias shows the alias |
| `[[Note#Heading]]` | Shown as "Note > Heading". Clicking it opens the note. When you type `[[Note#`, the headings of that note are suggested |
| `aliases` in the properties | "Find" and the suggestions after `[[` show the note for its aliases too. Choosing an alias after `[[` inserts `[[Note\|alias]]`, as in Obsidian |
| `[[Note#^block]]` | Clicking it opens the note. The `^block` mark at the end of the target line is shown in small, faint text. Inside a table cell, `^block` is shown as text |
| `![[image.png]]`, `![[image.png\|200]]`, `![[image.png\|200x100]]` | Shown as images. `\|200` sets the width, and `\|200x100` sets the width and height. An image is found by its name even when it's in another folder. If it can't be found, "Can't open image: image.png" appears |
| `![[Note]]`, `![[Note#Heading]]` | Shown as links, the same as `[[Note]]` and `[[Note#Heading]]`. Clicking one opens the note. The note's content isn't embedded |
| Callouts such as `> [!note]`, `> [!tip] Title`, and `> [!info]` | Shown as boxes with their titles. Obsidian's types share a few colors (for example, info looks like note, and question looks like warning). Types that Obsidian doesn't have are shown as note boxes |
| Foldable callouts (`> [!note]-`, `> [!note]+`) | Shown as boxes, always open |
| Properties at the top of a note | Folded into "Properties (4)" (the number of properties) |
| `#tag`, `#nested/tag` | Shown as tags |
| `==highlight==`, `~~strikethrough~~`, `$math$`, Mermaid diagrams | Shown with formatting |
| `%%comment%%` | Shown in faint text |
| Footnotes (`[^1]` and `[^1]: text`) | `[^1]` in the text is shown as a small superscript number. A `[^1]: text` line is shown in smaller, faint text, starting with the superscript number. Inside a table cell, `[^1]` is shown as text |
| Inline fields (`rating:: 5`) | Shown as text |
| Dataview and Tasks query blocks | Shown as code blocks. They don't turn into tables or task lists |
| `- [ ]` lines with Tasks plugin emoji (📅 ⏫ 🔁 ✅) | The checkbox is shown. The emoji and dates stay as text |
| `- [ ]` lines in any note | Not added to NoteDock's task list. The task list shows only notes in the `Tasks` folder (see "Daily notes and tasks" above) and, while linked with Polaris Planner, its tasks. While there are no task notes, the task list says how to make one |
| `- [/]`, `- [-]` | Shown as checkboxes. `[/]` (in progress) is half filled. `[-]` (cancelled) has a dash, and the text is struck through. Clicking the checkbox doesn't change it. To change it, click the line and edit the characters |
| `.canvas` files, images, and other files that aren't `.md` | Not in the file list. The file list shows only folders and `.md` notes. When you rename a note in NoteDock, the note's name inside `.canvas` files isn't updated; the old name stays there. When other notes link to the note, the screen that asks whether to update links also says so |
| Backlinks | Press the "Outline" button. The "Backlinks" list under the headings shows the notes that link to the open note. Closing the outline hides it too. In a task note, the same notes appear in the "Related" section of the note instead. In the "Source" view, they appear in the list under the outline |
| Daily notes in one folder (`Daily/2026-12-09.md`) | Choose `Daily` as the daily notes folder (see "Daily notes and tasks" above). Because the folder already has notes named by date straight inside it, NoteDock keeps putting daily notes there. If NoteDock 0.1.13 or earlier already created a `Daily/2026/Daily` folder there, NoteDock uses the month folders instead; then ask Claude in the chat to put daily notes straight into the folder. The calendar, the schedule, and the button that opens today's note use these notes, and new daily notes are made next to them, such as `Daily/2026-12-10.md`. No `2026` folder is created for daily notes. Unless it is linked with Polaris Planner, NoteDock doesn't read Obsidian's daily notes settings, so the file names must be dates like `2026-12-09.md` |

### Notion

For now, NoteDock isn't a good fit for Notion exports. It has nothing made for Notion. Below is what the author saw in this version after opening a folder made to imitate Notion's Markdown & CSV export. It wasn't a real export.

- Pages open, and clicking a link to another page opens that page
- File and folder names keep the 32-character ID at the end, and the ID appears in the file list and in the note's path at the top of the editor
- Databases (CSV files) don't appear in the file list. Clicking a link to one shows "… can't be opened in the editor."
- Properties of a database page, such as Status and Due, are plain lines of text
- Notion callouts appear as `<aside>` text

Opening a vault made with Obsidian's Notion importer hasn't been tried.

## Updating

> **To switch to the new version now**
>
> 1. On claude.ai, go to Customize → Plugins → Add → Manage marketplaces, press “…” next to notedock, choose “Check for updates”, and wait for “Updated to …”
>    - If you installed from a zip file, instead download the new `notedock-mod-<version>.zip` from “Releases” of kuma8088/notedock on GitHub, choose it in the Claude app under Customize → Plugins → Add → Upload plugin, and press “Upload”. Whether this replaces the old version hasn't been checked yet
> 2. **Quitting the Claude app forcibly stops any chat that is still working.** When your chats are done, quit the app and open it again. Closing the window may not quit it. On Mac, press Cmd+Q. On Windows, if the Claude icon is still at the bottom right of the screen, right-click it and quit
> 3. Choose a chat in your notes folder from the list on the left. If “Downloading the new version…” appears above the message box, wait until it finishes. Then press “Open note”. If you see neither that message nor the “Open note” button, switch to another chat and back, or send a message

Step 1 comes first so that you don't reopen the app before the new version has reached claude.ai, which could mean reopening it again and stopping your chats twice.

### Updating from the NoteDock screen

When a new version comes out, NoteDock tells you at the top of its screen, within about an hour. The notice appears in 0.1.19 and later. If you use 0.1.18 or earlier, update with the steps under "To switch to the new version now" above.

1. Press "Update". NoteDock downloads the new version's server executable (about 80 MB). Nothing switches yet
2. On Mac, press "Restart…" when the download finishes. A screen opens that explains what stops and what you lose. Pressing "Restart" there saves the notes on that screen, quits the Claude app, and opens it again. Pressing Enter right after the screen opens doesn't restart anything, because "Cancel" is selected. This restart has been tried from a small test page, but not yet from NoteDock itself. If the app doesn't open again, open it yourself
3. After the app opens again, choose a chat in your notes folder and press "Open note". If the new version has reached the app, NoteDock opens without another download

If other notes still have drafts that haven't been saved, that screen lists their names. The steps for quitting the app yourself (described below) list them too. Drafts are lost when the app quits. To keep one, close the screen with "Cancel", open that note, and wait for "saved". If the editor is split, open it in the pane shown next to its name.

If chats are working, the Claude app may ask whether to quit now or wait until the work is done. If you choose to wait, you can keep using NoteDock until the app quits. NoteDock saves about two seconds after you stop typing, though, so if the app quits before that, what you wrote since the last save may be lost. The same is true when you quit the app yourself.

On Windows, and on a Mac where NoteDock can't tell which app is the Claude app (for example, when two are running), the notice shows the steps for quitting and reopening the app yourself instead of "Restart…".

If you press "Later", you can continue from "Updates" on the settings screen (the gear button in the top row). It shows the current version and the same text and buttons as the notice, along with "Check now".

Clear "Check for new versions automatically" to stop the hourly check on GitHub. While it is off, no notice appears, but you can still use "Check now" and "Update" there.

The one exception is when you press "Restart" on Mac and NoteDock is still on the old version after the app opens again. NoteDock then shows what to try next even while the check is off, without contacting GitHub.

If NoteDock is still on the old version after you reopen the app, the new version may not have reached the Claude app yet. On Mac, about two minutes after the app opens, the NoteDock screen shows what to try, in order. NoteDock can't see whether the new version has reached claude.ai. If it hasn't, restarting doesn't switch versions. Even if it has, the Claude app may not have picked it up yet, and NoteDock stays on the old version.

### Switching without a restart

If you leave the Claude app open, it looks for new versions of plugins when it starts and then every 60 to 80 minutes. When it picks up a new version of NoteDock, folders where you have pressed "Open note" before download the server executable (about 80 MB) and switch to the new version on their own. From 0.1.19, this happens even if you haven't pressed "Update". While it downloads, the area above the message box shows "Downloading the new version…". This automatic switch hasn't been seen inside the Claude app yet; it was checked only with Claude Code run without a screen.

### If it doesn't switch

If you installed NoteDock from claude.ai, you can also go through the whole update as follows.

Before updating, make sure everything you wrote in the editor has been saved. Step 5 quits the desktop app, and drafts that haven't been saved are lost when it quits.

1. Open claude.ai in your browser and go to "Customize" → "Plugins" → "Add" → "Manage marketplaces"
2. In the "Manage marketplaces" list, press "…" to the right of `notedock` and choose "Check for updates"
3. When "Updated to …" appears at the bottom right of the screen, the update on claude.ai is done
4. Wait a while for the update to reach the desktop app. When the author tried it, this took 7 to 26 minutes
5. Quit the Claude desktop app and open it again. If you leave the app open, commands the new version added (for example `/notedock:setup`) may not appear in the "/" menu of the message box
6. Open a new chat in the desktop app and press "Open note"
7. If it doesn't switch to the new version, press "Open note" again

After step 3, opening Notedock under "Customize" → "Plugins" on claude.ai shows the new version number (for example, 0.1.0).

When you press "Open note" in step 6, the server of the old version stops and the server of the new version takes over. If the new version's executable hasn't been downloaded yet, it is downloaded then. Opening a new chat doesn't make the Claude app look for new versions, so a new chat alone doesn't bring one in.

Even with "Sync automatically" on, new versions don't necessarily install themselves in the desktop app. If you want the new version right away, don't wait for it to arrive on its own. Follow "To switch to the new version now" at the top of this section.

The rest of this section records what the author saw when trying this out. The update on claude.ai was done only once, after which the author checked on the Mac and Windows desktop apps whether each one switched over. What the author saw on Windows is in "Windows (experimental)" below.

- After choosing "Check for updates", the `notedock` row in the "Manage marketplaces" list showed "1 notice". Opening it showed a warning that began "Executable files or settings may differ …". The author ignored the warning and carried on, and the switch worked
- After choosing "Check for updates", the update took about 26 minutes to reach the desktop app on Mac
- There is no known way yet to tell in the desktop app whether an update has arrived
- On Mac, the first press of "Open note" didn't switch versions, but a second press a few minutes later did. The first press was in a chat that the AI the author works with had opened from outside the app; the author opened that chat in the desktop app and pressed the button right away. The cause is unknown
- The author left "Sync automatically", which is in the "…" menu from step 2, turned on, as in the installation steps. Even so, the new version still hadn't been installed in the desktop app after about eight and a half hours. Whether it behaves differently when turned off hasn't been tested. According to the app's log, the app looks for new versions when it starts and every 60 to 80 minutes. Why it took longer in this case is unknown
- On Mac, in the author's environment, an editor from the old version had been left open. Without reloading the page, it connected to the new version's server as is. However, this editor hadn't been opened with "Open note". The AI the author works with had reopened it with a link carrying a one-time token
- The old version's executable was gone within 2 minutes of the switch

Separately from the update above, when the author updated to 0.1.9 on Mac with the desktop app left open, `/notedock:setup`, which 0.1.9 added, didn't appear in the "/" menu of the message box. After quitting the app and opening it again, it appeared. This was tried once. Step 5 comes from this.

How to update when you installed from a zip file hasn't been checked yet.

Changes are listed in [CHANGELOG.md](CHANGELOG.md) (the change history).

## Uninstalling

1. Open "Customize" → "Plugins"
2. Press "…" next to NoteDock, then press "Remove"

Chats started after removal no longer load NoteDock.

## What stays after uninstalling

Even after you remove NoteDock, the contents of its data folder stay on your computer. The data folder is where NoteDock keeps its own files: settings, note backups, the server executable, conversation history from the editor's chat box, and so on. The chat box is where you write messages to Claude from the editor. The data folder is here:

- Mac: `~/Library/Application Support/NoteDock`
- Windows: see "Windows (experimental)" below

| What stays | Location in the data folder | How long it stays |
|---|---|---|
| Note backups | `backups` | 1 to 30 days depending on the kind (described below) |
| Conversation history from the editor's chat box (the latest 20) | Inside `chats` in each folder under `vaults`. There is one folder for each running chat in that notes folder, even if you haven't pressed "Open note" in it. The conversation is kept only for chats where you opened the editor or that the editor connected to; the other folders hold only a marker that the chat is running (the folder name, the time it started, and similar) | 7 days after that chat is closed |
| Images pasted into the editor's chat box | `chat-images` in each folder under `vaults` | 7 days |
| Settings and records (listed below) | `appearance.json`, `language.json`, `update-settings.json`, `update-restart.json`, `opened.json`, `refresh.json`, and each folder under `vaults` | Until you delete the files yourself |
| The server executable (about 80 MB) | `bin` | The old version's file is deleted when a new version starts |

Inside `vaults` there is one folder for each notes folder.

The settings and records are kept here:

- Appearance: `appearance.json`
- Display language: `language.json`
- Whether to check for new versions automatically: `update-settings.json`
- The new version you were switching to when you last pressed "Restart" (its version number and file size): `update-restart.json`
- The list of folders opened before: `opened.json`
- The record of folders NoteDock switched to: `refresh.json`. When you press "Open note" or use `/note`, NoteDock looks up the folder to open again, and records it here when it switches to a different folder. This happens when the Claude app had prepared a chat before its folder was chosen, and when "Open note" was pressed in a folder above the chat's folder after the chat started
- Per-folder settings, recently opened notes, and the column widths of tables: each folder under `vaults`
- Whether the right column is hidden, and whether the "Calendar", "Schedule", "Tasks", "Tags", and "Files" buttons are on: `panels.json` in each folder under `vaults`

How long a backup stays depends on its kind.

- The content from before a save overwrites it stays for 1 day
- When saving, if 5 minutes or more have passed since the last backup of this kind, the content from before the overwrite is also kept separately. This stays for 7 days
- Backups of content that an overwrite would lose, such as when a change conflicts with a change from another app, stay for 7 days
- The content from before the first change of the day stays for 30 days

Also keep the following in mind.

- Backups and conversation history aren't encrypted. They can be read as ordinary files
- Old files are deleted on the schedule in the table only while NoteDock is running. After you remove NoteDock, they aren't deleted no matter how old they get
- Drafts also remain in the browser panel until you quit the app. They disappear when you quit

To delete the data folder:

1. Quit the desktop app (this stops the editor server)
2. Move the whole data folder to the Trash
   - Mac: from Finder's menu, choose "Go" → "Go to Folder…", paste `~/Library/Application Support` into the field that appears, open it, and move the NoteDock folder inside to the Trash
   - Windows: see "Windows (experimental)" below

Deleting the data folder doesn't delete your notes. Your notes are in your own notes folder.

## Where deleted notes go and how to restore them

When you delete a note in the editor, it isn't erased right away. It moves to one of these places.

- **Mac**: it goes to the Mac Trash. To restore it, open the Trash in Finder, select the note, and press "Put Back". This feature uses `/usr/bin/trash`, a command that comes with macOS. The command was added in macOS 15, so on older versions of macOS notes can't be deleted (the note stays where it is)
- **Windows**: see "Windows (experimental)" below

## Troubleshooting

### "Open note" doesn't appear

- Did you open a new chat after installing NoteDock? It doesn't appear in chats that were already open before you installed it
- Check whether NoteDock is installed in the list under "Customize" → "Plugins". If Notedock is in the list, it's installed. If you search for "note" under "+" → "Plugins" in the message box, NoteDock's skill "tasks" shows up labeled "Notedock"
- It may not appear in a chat where you were asked whether to trust a new folder ("Trust workspace"). Open a new chat
- If `disableAllHooks` is set to `true` in Claude's settings, all plugin hooks (processes that run automatically) stop, and NoteDock doesn't work either. Check your settings file (such as `~/.claude/settings.json`)
- It can't be used in places such as your home folder itself or the top of a drive. Open the folder that contains your notes
- On accounts managed by a company or another organization, an admin's settings may block plugins

### You pressed "Open note", but the editor doesn't appear

The Claude app sometimes opens the editor without bringing the browser panel into view. Press the "Open" button on the browser card in the chat, and the editor appears in the browser panel. NoteDock also asks Claude to show the panel each time, but the panel may stay hidden depending on the version of the Claude app.

### "This computer can't compute file checksums"

The "checksums" in this message are the hash values explained above. To calculate hash values, NoteDock uses `/usr/bin/shasum`, which comes with macOS (for Windows, see "Windows (experimental)" below). This message appears when antivirus software or company settings block this command. Ask the administrator of your computer.

### "Couldn't check the vault with the server file"

This can appear when you press "Open note" in a new chat. Press "Open note" again. If it still appears, open a chat you have already been using in that folder and press "Open note" there.

### You can't send from the editor's chat

The chat box can send only to the chat it is connected to. The chat box title shows the name of the folder that chat runs in. When the editor isn't connected to any chat, the title says "Not connected", and NoteDock looks for running chats in the same vault. A chat counts if it is running in the Claude app, in a folder where "Open note" has been pressed before (or a folder inside one). In chats started after NoteDock 0.1.18 arrived, you don't need to have pressed "Open note" in that chat. Chats started before that count only if you pressed "Open note" in them. Chats in other vaults and chats started outside your notes folder don't count.

NoteDock looks for chats only while the chat box is open. While it's folded, it doesn't connect to anything. In a window 640 pixels wide or narrower, the chat box starts folded, so open it first.

- If the editor wasn't connected to any chat, or the chat it was connected to has ended, and there is exactly one such chat, NoteDock connects to it without asking. The chat box shows "Connected to" and the folder name, and that chat in the Claude app shows "A NoteDock tab connected to this chat" above its message box for 30 seconds. If you were waiting for a reply from the previous chat, that reply won't arrive in the editor; read it in the Claude app
- If there are two or more such chats, the chat box lists them by folder name, and you press the one to connect to. Only when two chats run in the same folder, the time each chat started is added
- If the chat it was connected to just stopped answering (for example, while your Mac slept or the NoteDock plugin reloaded), the chat box says "Waiting for the connected chat to come back", and NoteDock waits about a minute and doesn't switch chats on its own. If it doesn't come back, the list appears and you choose
- If no such chat is running (for example, right after you reopen the app), open or start a chat in your notes folder in the Claude app. NoteDock finds it within about a minute. If it still isn't connected after a little while, press "Open note" in that chat. Do the same if you can't send after `/clear`

This reconnecting was tried only with a stand-in for running chats, not in the actual Claude desktop app.

### "Couldn't start the NoteDock server"

The reason appears in parentheses after this message.

- First, end all chats in that folder, then open a new chat and press "Open note" again. The most reliable fix is to quit the desktop app and open it again (quitting also ends chats in other folders)
- If you see "The vault folder can't be used", check that the open folder isn't a place NoteDock can't be used in, such as your home folder itself. A vault is your notes folder
- Antivirus software may be blocking the downloaded server executable
- If none of this helps, quit the desktop app, delete `bin` in the data folder, and press "Open note" again. NoteDock downloads the server executable again

### When the server stops

The editor shows "Can't reach the server". What you have written stays in the browser panel as a draft. This draft disappears when you quit the app, though, so don't quit the app while the server is unreachable. If even one chat for that folder is open, the server starts right away, and the editor saves once it reconnects. While no chat for that folder is open, or while the desktop app is closed, the editor can't be used. Open a chat in that folder.

## Security

### The plugin runs with your permissions

Claude plugins run with the same permissions as you, the person using the computer. There is no way to restrict what they can do. Installing one means trusting this repository's code and its author. If you have concerns, read the code before installing.

NoteDock uses these plugin features:

| Feature | What it's used for |
|---|---|
| Banner and buttons | Showing buttons such as "Open note" and the current status |
| The `/note` command | Showing a link that opens the editor |
| Sending messages to Claude | Asking Claude to open the editor in the browser panel and to show the panel. Sending messages written in the editor's chat box |
| Reading the chat's conversation | Showing recent conversation in the editor's chat box |
| Reading and running the slash command list | Listing skills and your own commands when you type `/` in the editor's chat box, and running the one you choose and send just as if you had typed it in the message box. Commands built into Claude Code (such as `/clear`) and MCP commands aren't run |
| Changing how Claude's replies are displayed | Adding a "NoteDock" link after links to notes in Claude's replies in the desktop app. Only the display changes. The saved conversation stays the same |
| Adding message box suggestions | Showing the lines selected in the editor as a suggestion when you type `@` in the terminal version's message box |
| Adding tools | Letting Claude change the editor's appearance and per-folder settings, and switch the note shown in the editor, for you. Used only when you ask |
| Skills | Reading the rules Claude follows when it creates or completes tasks in a chat (notedock:tasks) |
| Reading and writing files | Writing settings and state in the data folder. Reading the note lines you point to with `@` in the chat box from your notes folder |
| Reading environment variables (settings values held by the OS) | Finding the data folder's location and the OS and CPU type |
| Running programs | Starting the editor server. Also running commands that come with the OS. On Mac, pressing "Restart" on the NoteDock screen quits the Claude app and opens it again |
| Network access | The plugin's network feature connects only to the editor server on your computer (`127.0.0.1`) |

The commands that come with the OS are used for:

- Checking for new versions and downloading the server executable (`curl`)
- Calculating hash values (`shasum` on Mac, `certutil` on Windows, see "Windows (experimental)")
- Making the downloaded file executable
- On Mac, seeing whether the Claude app is running and when it started, and, when you press "Restart", quitting it and opening it again (`osascript` and `open`). NoteDock asks the app to quit the same way Cmd+Q does and never forces it. The only app it quits is the Claude app

NoteDock connects to the internet only for GitHub, in these cases. All of them use `curl`, mentioned above. GitHub sees your IP address. Nothing reaches the author.

- Checking for new versions: for each open folder, when NoteDock starts and then every hour while it's running. You can turn this off under "Updates" on the settings screen. "Check now" and "Update" check even when it's off
- Downloading the server executable: when you press "Open note" or "Update", and on its own when the Claude app picks up a new version, in folders where you have pressed "Open note" before. This download happens even when the check is turned off

### About the editor server

- The server executable isn't signed with a developer identity registered with Apple or Microsoft. Its contents are verified with the hash value described above
- It accepts connections only from this computer. Other computers can't connect
- It refuses reads and writes from other websites you have open, after checking where each request comes from
- Using the server requires a token (a secret string that grants access to the server). The token is stored in `server.json`; there is one such file for each notes folder, inside `vaults` in the data folder. On Mac, the file is readable only by you
- The link that opens the editor carries a one-time token. This token expires after 10 minutes. The link stays in the chat history, but a token that has already been used can't open the editor
- The link also carries a signal, another token, that ties the editor's chat box to that chat. The signal can also be used only once, and it expires after 15 minutes. The editor exchanges the signal for a key, a token used only in that tab, and uses the key to decide where the chat box sends messages
- An editor that isn't connected to a chat can also get a key from the server with `/api/chat-pick`, for a chat it picks from the list of running chats. This needs the server token above, so only programs run by you on this Mac (and the editor page) can do it, and only chats in the same vault that are running in the Claude app can be picked. In chats started after 0.1.18 arrived, that includes chats where "Open note" hasn't been pressed. In other words, the editor can send messages to any running chat in its vault, and those messages arrive as if you had typed them in that chat. The list doesn't include the chats' internal folder names or the first message sent in each chat. The chat that gets connected shows "A NoteDock tab connected to this chat" so you can notice a wrong connection (chats started before 0.1.18 arrived don't show it; the editor's chat box shows where it connected in either case)
- Images from the internet in a note aren't loaded right away. A button starting with "Show external image:" appears in place of the image, and the image loads only when you press it. For diagrams, the button is "Load external content: diagram". Loading an image lets the server that hosts it see your IP address

### Lines you point to with @

Messages sent from the editor's chat box don't include which note is open or the text itself. Lines you select in the editor become a chip above the message box, and lines and notes you point to with `@` do too. Unless you remove the chip, those lines are read from the saved file, attached to the message, and sent to Anthropic just like the messages you write in the chat.

Notes you get from other people may contain hidden instructions for Claude. Don't point to lines in such notes with `@`.

### Using it on a shared computer

- Backups, conversation history, and settings are stored unencrypted in the data folder
- They are protected from other users on the same computer by tokens and folder permissions
- They can't be protected from programs running as your user (other plugins, or programs you run). Those programs can already read your notes directly anyway

If you find a security problem (a vulnerability), see [SECURITY.md](SECURITY.md).

## Tested environments

NoteDock has been tested in these environments:

- An Apple silicon Mac, used for real through the desktop app

What has been tried on Windows is in "Windows (experimental)" below.

For each release, GitHub Actions tests each of the four server executables, one at a time, in a matching environment.

For 0.1.0, the following was also checked in Parallels Desktop virtual machines (macOS, and the Windows 11 described in "Windows (experimental)"):

- On Mac, no Gatekeeper warning appeared when the server executable was downloaded and started. The file NoteDock downloaded didn't carry the mark that shows it came from the internet (`com.apple.quarantine`). What happens when the file does carry this mark hasn't been checked
- Force-quitting the app also stopped the editor server. The last saved note wasn't damaged. Unsaved input was lost
- With the editor open in four folders at once, notes, backups, and chat box conversations didn't get mixed up. Folders with the same name are treated as separate folders if they're in different locations. However, the chat box title shows only the folder name, so folders with the same name are hard to tell apart by title
- When the same note was written to in NoteDock and Obsidian one after the other, neither side's content was lost. NoteDock noticed the change made in Obsidian and picked it up

These environments and uses haven't been tested on real machines yet:

- An Intel Mac. Intel Macs aren't officially supported. The Intel Mac server executable is checked only by GitHub Actions at release time
- Computers running antivirus software or OneDrive
- Using the claude.ai installation steps with an account that hasn't connected claude.ai to GitHub, or on plans other than Ultra, such as Pro. The author installed NoteDock from claude.ai on the web, using an Ultra plan account connected to GitHub. The installed plugin reached the Windows and Mac desktop apps and worked in both
- Changing the same part of the same note in NoteDock and Obsidian at the same time

### Do repeated builds produce the same file?

At release time, the server executable is built twice, and the two results are compared to see whether they're the same file (whether their hash values match). The result is posted in the description of each release in Releases. This comparison is between two builds made in the same environment with the same cache (the place where previously downloaded files are kept). Whether a rebuild on a different computer gives the same result hasn't been verified.

## Windows (experimental)

NoteDock officially supports Macs with Apple silicon. Windows is experimental. The server executables for Windows (x64 and ARM64) are still built and released with every version, and GitHub Actions tests them on Windows at every release. Using NoteDock through the desktop app on Windows, however, isn't tested for each version. Tests in the desktop app on Windows will be done later.

What's different on Windows:

- It doesn't work at the top of a drive, such as `C:\`, in `C:\Users`, or in network shares whose paths start with `\\`
- The data folder is `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local\NoteDock`. The Windows desktop app is installed the same way as Microsoft Store apps. Because of this, Windows redirects what NoteDock writes to `%LOCALAPPDATA%\NoteDock` and stores it in that location. When looking for it in File Explorer, look in that location
- To delete the data folder, quit the desktop app, paste `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local` into File Explorer's address bar, open it, and delete the NoteDock folder
- A note you delete in the editor moves to a folder named `.trash` directly under your notes folder. The folder structure inside matches the original folders. To restore a note, move it back to its original place in File Explorer. The contents of `.trash` aren't deleted automatically, so delete them yourself when you no longer need them. NoteDock doesn't use the Windows Recycle Bin because it can sometimes delete files permanently without asking, for example when a file is large
- To calculate hash values, NoteDock uses `certutil.exe`, which comes with Windows. If antivirus software or company settings block it, "This computer can't compute file checksums" appears
- The token file (`server.json`) is protected by being stored inside your user folder

What the author has tried on Windows:

- Windows 11 (ARM64), used for real through the desktop app. This is Windows running in Parallels Desktop on an Apple silicon Mac
- The x64 server executable was tested on this ARM64 Windows using emulation (a mechanism that imitates x64)
- For 0.1.0, no SmartScreen warning appeared on this Windows 11 and Windows Defender didn't block anything. While Defender kept scanning, the note was saved 10 times, and all 10 saves succeeded. This test used an administrator user, with Smart App Control off
- During the update recorded in "Updating", the update took about 7 minutes to reach the desktop app on Windows
- In the same update, Notedock had been left open under "Customize" → "Plugins" in the desktop app, and it still showed the old version number after the update had arrived. Whether reopening it changes the number hasn't been checked
- In the same update, pressing "Open note" in a chat opened with "New" in the desktop app switched versions on the first press
- In the same update, a chat started on the old version was left open and watched for about 3 minutes. The server neither started twice nor stopped and restarted. However, the editor tab was no longer in that chat's browser panel. When this started, and whether the update caused it, is unknown
- Just before 0.1.20 was released, the author checked its fixes on this Windows 11, with version 20.3155.1.0 of the Claude app. Pressing "Open note" showed the browser panel all 10 times. The "NoteDock" links appeared after paths with spaces and with line numbers. The other fixes were checked in Chrome on the same Windows. The way column widths are calculated was adjusted once more after that, and this last change was checked only in Chrome on a Mac

Not tested yet:

- An x64 Windows PC (checked only by GitHub Actions at release time)
- Windows with Smart App Control on, and use by a non-administrator user

## For developers

| Folder | Contents |
|---|---|
| `app/` | The editor (server and screens). `app/public` holds the built screen files |
| `mod/` | The plugin itself |
| `.claude-plugin/marketplace.json` | The marketplace listing |
| `.github/workflows/` | Automated tests and releases |

```sh
cd app
npm ci
npm test
npm run test:tz   # run the date tests in a different time zone
npm run build   # rebuild app/public; the result should match the committed app/public
```

- The automated tests (`ci.yml`) run on both push and pull request, so the same change may run them twice
- `ci.yml` runs the tests on Mac. The Windows server executables are tested on Windows in GitHub Actions only at release time (`release-server.yml`)
- The `polaris` job in `ci.yml` downloads the latest released Polaris Planner and checks that it still matches the copy in NoteDock. It also runs once a week. If Polaris Planner changes, this job fails even when your change has nothing to do with it. The `app` and `mod` jobs aren't affected
- The server executable is built with Deno (2.9.8). The build is done by `release-server.yml`

### Release order

Don't merge `release.ts` into `main` before the server's Releases are published. If you do, downloads fail for users who update.

1. Merge the server fixes into `main`
2. Tag the server and run `release-server.yml`
3. Publish the server's Releases
4. Merge `release.ts` and `plugin.json` into `main` and tag the Mod. Merge any `mod/hooks` fixes at this point too

When changing `mod/`, merge it into `main` only after the `app` and `mod` jobs in `ci.yml` pass on a separate branch. The `mod` job checks that the versions in `release.ts` and `plugin.json` match, that `BASE_URL` ends with `server-v<VERSION>/`, and that the hashes in the server Releases' `SHA256SUMS` match those in `release.ts`.

## License

NoteDock is released under the MIT License ([LICENSE](LICENSE)).

The licenses of the third-party libraries it includes are collected in [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES). Deno's license text, which is included in the server executable, is also at the end of that file and in [app/scripts/licenses/deno.txt](app/scripts/licenses/deno.txt). The button icons on the screen are SVGs copied from Lucide (ISC License; the icons that come from Feather are under the MIT License), and that license text is also in that file and in [app/scripts/licenses/lucide.txt](app/scripts/licenses/lucide.txt). The calculations used while linked with Polaris Planner are copied from Polaris Planner (MIT License), and that license text is also in that file and in [app/scripts/licenses/polaris-planner.txt](app/scripts/licenses/polaris-planner.txt).

However, the licenses of the third-party libraries inside Deno (such as V8) aren't included in THIRD_PARTY_LICENSES. Check them at Deno's source ([denoland/deno](https://github.com/denoland/deno)).

---

# 日本語

NoteDock は、Claude のデスクトップアプリの中でノートを書けるようにするプラグインです。

Code タブでノートのフォルダーを開くと、帯に「Open note」（日本語の表示では「ノートを開く」）というボタンが出ます。帯は、チャットの入力欄のすぐ上に出る、細長いお知らせの欄です。ボタンを押すと、アプリの右側のブラウザパネル（デスクトップアプリの中で Web ページを表示する画面）にエディターが開き、そのままノートを書けます。

![NoteDock のエディター。callout の囲み、埋め込んだ画像、目次の下のバックリンクの欄が出ているノート](docs/images/editor.png)

この画像は、試し用のノートのフォルダーでエディターを開いて撮ったものです。デスクトップアプリでは、同じエディターがブラウザパネルに出ます。

NoteDock の画面は、英語で出るのが基本です。日本語にも切り替えられます。切り替え方は、下の「表示の言語」に書いています。この README では、ボタンやメッセージの文を英語の表示のとおりに書きます。上の「Open note」のように、初めて出るところでは、日本語の表示の文をかっこに入れて添えます。

## できること

- Claude と話している画面の隣で、ノートのフォルダーのノートを読み書きできます
- エディターのチャット欄から、`@` で行やノート、見出しを指して Claude に渡せます
- Claude や Obsidian などのほかのアプリがノートを書き換えると、NoteDock はそれに気づいて取り込みます。NoteDock でノートを保存したときは、保存する前の中身がバックアップとして1〜30日残ります。エディターで開いているノートをほかのアプリが書き換えたときは、エディターにあった中身が7日残ります。エディターで開いていないノートを Claude やほかのアプリが書き換えても、バックアップは残りません
- カレンダーからデイリーノート（日付ごとに1つ作るノート）を開けます。今日の時間割には、今日のデイリーノートに書いた予定が並びます。タスクは1件を1つのノートにして管理します
- Obsidian のプラグインの Polaris Planner を使っていれば、1年の目標から今日の仕事までのつながりを見られます。くわしくは下の「Polaris Planner と連動する」を見てください
- `[[リンク]]` をたどれます。開いているノートへリンクしているノート（バックリンク）も見られます。Obsidian の callout と `![[画像.png]]` の画像も、そのまま表示します
- チャットで Claude に「今週の打ち合わせをノートにまとめて、NoteDock で開いて」のように頼むと、そのノートをエディターで開いてくれます。使えるのは Claude のデスクトップアプリで、そのチャットで「Open note」を押したあとです。実際の Claude のデスクトップアプリでは、まだ試していません
- NoteDock を開いているチャットでは、Claude の返事の中のノートへのリンクの後ろに「NoteDock」と出ます。押すと、そのノートをエディターで開けます。くわしくは下の「Claude の返事のリンクからノートを開く」を見てください
- 表の列の幅を、列の境界線をドラッグして変えられます。本文の幅も設定の画面で選べます。本文の幅に収まらない表は広げて表示します。くわしくは下の「表と本文の幅」を見てください
- 「探す」で、ノートの名前のほかに、先頭のプロパティの `aliases` に書いた別名や、本文の言葉でもノートを探せます。本文にその言葉を含むノートは「本文に含むノート」の下に並び、その言葉を含む本文の行も一緒に出ます

Obsidian のそれぞれの書き方が NoteDock でどう見えるかは、下の「Obsidian や Notion から来た人へ」に表でまとめています。

## はじめに

- **これはプレビュー版です。** まだ開発の途中なので、思わぬ動きをすることがあります。
- **最初は、ノートのコピーで試してください。** ふだん使っているノートのフォルダーで、いきなり試すのはやめてください。ただ、Git で管理しているフォルダーなら元に戻せるので、そのままでも大丈夫です。
- 使えるのは、デスクトップアプリの **Code タブ**だけです。正式に対応しているのは、Apple シリコンの Mac です。Intel の Mac は動作保証の外です。Windows は試験中です。くわしくは下の「Windows（試験中）」を見てください。Code タブを使うには、有料のプランが要ります。くわしくは下の「必要なもの」を見てください。
- **入れる手順を作者が確かめたのは、GitHub と連携した Ultra プランのアカウントだけです。** claude.ai で NoteDock を選べないときは、zip ファイルから入れてください（下の「うまくいかないとき」）。

## 必要なもの

- Apple シリコンの Mac で動く、Claude のデスクトップアプリ。Windows については、下の「Windows（試験中）」を見てください
- Claude Code が使える Claude のプラン。Pro 以上が要ります。Free のプランでは使えません
- Node.js などを別に入れる必要はありません

Code タブは、デスクトップアプリで Claude Code を使う画面です。パソコンのフォルダーを1つ選ぶと、Claude がそのフォルダーの中のファイルを読んだり書き換えたりします。NoteDock はこの画面でしか動かないので、Claude Code が使えるプランが要ります。[公式の料金のページ](https://claude.com/pricing)によると、2026年12月の時点で、Pro は月払いなら月20ドル、年払いなら月17ドル（最初に200ドルを払う）です。今の値段は、このページで確かめてください。

エディターは、パソコンの中で動くサーバーを使います。ここでは「エディターのサーバー」と呼びます。このサーバーは1つの実行ファイルにまとめて配布していて、そのファイルを「サーバーの実行ファイル」と呼びます。Mac（Apple シリコン、Intel）と Windows（x64、ARM64）の4種類を用意しています。正式に対応しているのは、Apple シリコンの Mac だけです。Intel の Mac 用も配っていますが、Intel の Mac は動作保証の外です。Windows 用は、下の「Windows（試験中）」を見てください。どこまで動作確認したかは、下の「動作確認した環境」に書いています。

次の環境では使えません。

- Linux と、Windows の中で Linux を動かす仕組み（WSL）
- ターミナルで使う Claude Code だけの環境（ブラウザパネルがないため）

次のフォルダーでも使えません。ノートを入れたフォルダーを開いて使ってください。

- ホームフォルダーそのもの、`/`、`/Users`

## 入れ方

### ふつうの入れ方（claude.ai から入れる）

NoteDock のプログラムは、GitHub のリポジトリ `kuma8088/notedock` に置いています。リポジトリは、プログラムを公開している場所です。claude.ai にこのリポジトリを追加して、NoteDock を入れます。

1. ブラウザで claude.ai を開き、サインインします
2. 「Customize」→「Plugins」→「Add」→「Add marketplace」→「Add from a repository」の順に進みます
3. 「URL」の欄をクリックすると、検索欄が出ます。`notedock` と入力し、出てきた `kuma8088/notedock` を選びます。出てこないときは、`https://github.com/kuma8088/notedock` を貼り付けます
4. 「Sync automatically」はオンのままにして、「Sync」を押します
5. 10秒ほどで、一覧に「Notedock」が出ます。画面では、NoteDock は「Notedock」と表示されます。右の「Add」を押します
6. 「The Notedock plugin includes components that run code」という確認が出たら、「Continue」を押します。この確認が出るのは、NoteDock があなたのパソコンで、毎回確認せずにプログラムを実行するからです。何を実行するかは、下の「安全について」に書いています
7. 「Notedock is installed and ready to use.」と出れば、入っています
8. デスクトップアプリで「Customize」→「Plugins」を開き、一覧に Notedock が出ていることを確かめます。まだ出ていなければ、しばらく待ってから開き直してください
9. 続けて、新しいチャットを開きます

claude.ai で入れたプラグインは、同じアカウントでサインインしているデスクトップアプリにも反映されます。ただ、反映まで少し時間がかかることがあり、その前に始めたチャットでは NoteDock が動かないことがあります。手順8で反映されたことを確かめてから、新しいチャットを開いてください。

上の手順で `kuma8088/notedock` を選べないときは、下の「うまくいかないとき」の zip で入れる手順を使ってください。claude.ai と GitHub を連携していないアカウントで手順3の検索欄がどう出るかは、まだ確かめていません。

Team や Enterprise のプランでは、管理者の設定によって、「Add」の中にプラグインを追加する項目が出ない場合があります。そのときは管理者に聞いてください。

### うまくいかないとき（claude.ai で追加できないとき）

claude.ai で追加できないときは、プラグインの zip ファイルを直接入れてください。

1. GitHub のこのリポジトリのページを開き、「Releases」から `notedock-mod-<バージョン>.zip` をダウンロードします
2. デスクトップアプリで「Customize」→「Plugins」→「Add」→「Upload plugin」の順に進みます
3. ダウンロードした zip を選び、「Upload」を押します
4. 新しいチャットを開きます

入れたあと、プラグインの画面に「Can run code without asking」と表示されます。この表示が出るのは、NoteDock があなたに毎回確認せずにプログラムを実行するからです。何を実行するかは、下の「安全について」に書いています。

### 入ったかどうかの確認

- 「Customize」→「Plugins」の一覧に Notedock があれば、入っています
- Code タブでノートのフォルダーを開いてチャットを始めると、帯に「Open note」が出ます

入力欄の「＋」→「Plugins」で「note」と探すと、NoteDock のスキル（Claude が読む作業の決まり）「tasks」が、「Notedock」という表示と一緒に出ます。ただ、入っているかを確かめるなら、上の「Customize」→「Plugins」の一覧を見るのが確実です。

### 初めてのフォルダーで使うとき

新しいフォルダーで初めてチャットを開くと、「このフォルダーを信頼しますか（Trust workspace）」と聞かれる場合があります。そのチャットには、NoteDock が読み込まれないことがあります。信頼したあと、もう一度新しいチャットを開いてください。

## 初めて「Open note」を押したとき

初めて押したときだけ、サーバーの実行ファイルを GitHub からダウンロードします。サイズは約80MB で、OS や CPU の種類によって少し違います。ダウンロードが終わるまで、帯に「Preparing…」（日本語の表示では「準備しています…」）と出ます。

- ダウンロードするのは、このリポジトリの Releases に置いたファイルだけです
- ダウンロードしたあと、ファイルの中身が正しいかをハッシュ値（SHA-256）で確認します。ハッシュ値は、ファイルの中身から計算する値で、中身が1文字でも違えば、まったく別の値になります
- 正しい値は NoteDock の中に書いてあります。合わなければ、そのファイルは使わずに削除します
- ハッシュ値は、ダウンロードしたときのほかに、アプリが NoteDock を読み込んでから初めてサーバーを起動するときにも確かめます。合わなければ、そのファイルを削除し、起動しません
- ダウンロードのとき、GitHub には、あなたの IP アドレスが伝わります。作者には届きません。作者に見えるのは、GitHub が出すダウンロード数の合計だけです

NoteDock を入れただけでは、何もダウンロードしません。「Open note」を押したときに初めてダウンロードします。前に「Open note」を押したことのあるフォルダーでは、Claude アプリが新しいバージョンを取り込むと、そのバージョンのサーバーの実行ファイルを自動でダウンロードします。1つのバージョンにつき約80MBです。

アプリの右側にエディターが出ないときは、チャットの中にある、ブラウザを開いたことを示すカードの「Open」（Claude アプリが日本語の表示なら「開く」）を押してください。

エディターが開いた時点では、まだどのノートも開いていません。左には「New note」と「Find」（日本語の表示では「新しいノート」と「探す」）のボタンが出ます。ノートを開いたことがあれば、その下に「Recently opened」（日本語の表示では「最近開いたノート」）の一覧が出て、押すとそのノートが開きます。「Recently opened」の一覧に出るのは、新しい順に20件までです。削除したノートや名前を変えたノート、ファイルの一覧に出さないフォルダーの中のノートは、この一覧に出ません。まだ1つもノートを開いていないときは、この一覧の代わりに、「New note」と「Find」のボタンと短い案内の文が出ます。

一度「Open note」を押したフォルダーでは、次からチャットを始めたときに、エディターのサーバーが自動で起動します。押していないフォルダーでは、ボタンを出すだけで、何も起動しません。

あるフォルダーで始めたチャットで「Open note」（日本語の表示では「ノートを開く」）を押したことがあれば、その中のフォルダー（ノートのフォルダーの中にあるプロジェクトのフォルダーなど）でチャットを始めたときも、「Open note」を押したほうのフォルダーを開きます。ここからは、このフォルダーを「上のフォルダー」と呼びます。エディター、デイリーノート、設定は、上のフォルダーでチャットを始めたときと同じです。上のフォルダーがいくつもあるときは、いちばん上のフォルダーを開きます。上のフォルダーがなければ、チャットを始めたフォルダーを開きます。上のフォルダーがあれば、その中のフォルダーでチャットを始めたときも、エディターのサーバーが自動で起動します。この動きになるのは、NoteDock 0.1.17 が届いたあとに始めたチャットからです。

上のフォルダーを開いたチャットで、`/note` や Claude のツール open_note に相対パスでノートの場所を渡すと、NoteDock は、まずチャットのフォルダーから見た場所を探し、なければ上のフォルダーから見た場所を探します。両方にノートがあるときは、チャットのフォルダーのほうを開きます。どちらにもないときは、0.1.16 と同じく、チャットのフォルダーの中に作るかを聞きます。ノートの場所は、フルパスで渡してもかまいません。

中のフォルダーで始めたチャットでも、上のフォルダーではなくチャットを始めたフォルダーを開きたいときは、NoteDock のデータフォルダーにある `opened.json` から、上のフォルダーの項目を消します。データフォルダーは、Mac では `~/Library/Application Support/NoteDock` です。Windows では下の「Windows（試験中）」を見てください。項目は `"/Users/…": {"at": …}` の組です。Windows では、組の左側（キー）が小文字で、`\` が JSON の書き方の `\\` になります。たとえば `"c:\\users\\…"` です。このファイルは1行の JSON なので、その項目と、となりのカンマだけを消してください。JSON の形が崩れたり、行ごと消したりすると、一度開いたフォルダーの一覧が空になり、どのフォルダーでもサーバーが自動では起動しなくなります。そのときは、使うフォルダーのチャットで「Open note」（ノートを開く）を押し直せば、その一覧に戻ります。上のフォルダーも、そのフォルダーで始めたチャットで「Open note」を押すと、また一覧に入ります。

## /notedock:setup で設定を決める

NoteDock の設定を Claude に聞かれながら決めたいときは、Claude のチャットで `/notedock:setup` と打ちます。Claude が次の設定を、選択肢のボタンを付けて聞きます。それぞれボタンを押して選びます。選択肢のほかに、自分で答えを書く欄もあります。前に決めた設定があれば、一番上の選択肢が「今のまま」になります。答えたとおりに、Claude が設定します。

- 表示の言語（下の「表示の言語」）。前に English か日本語を選んでいなければ、一番上は、おすすめの「自動」です
- デイリーノートを使うかどうかと、その置き場のフォルダー（下の「デイリーノートとタスク」）。置き場をまだ決めていなければ、選択肢は、`Daily Notes` という名前のフォルダー、あとで設定の画面で選ぶ、使わない、の3つです
- ノートに貼った画像を保存するフォルダー。置き場をまだ決めていなければ、選択肢は、`attachments`（既定）と `assets` です

チャットにボタンを出せないときは、Claude が同じことを1つの返事で聞きます。選択肢に a、b、c が付くので、「1a 2c」のように短く答えられます。ファイルの一覧に出さないフォルダーは聞きません。隠したいフォルダーがあれば、チャットで Claude に頼んでください。

`/notedock:setup` を使わなくても、NoteDock は動きます。どの設定も、あとからチャットで Claude に頼んで変えられます。ショートカットのキーは聞かれないので、エディターの設定の画面で変えてください。設定の画面にも、このコマンドの案内があります。設定の画面の「Ask Claude to change other settings」（日本語の表示では「Claude に頼める設定」）には、色、文字の大きさ、貼った画像の置き場など、Claude に頼める設定の例が並びます。例を押すと、設定の画面が閉じて、その文がエディターのチャット欄に入ります。送るまでは送られないので、直してから送れます。

NoteDock のツール（Claude が NoteDock の設定を変えるときに使う機能）は、「Open note」を押したあとで Claude に届きます。押してから届くまでに、20秒ほどかかることがあります。押してすぐに `/notedock:setup` を打つと、Claude は少し待ってからツールを探し直します。待つのは長くて1分ほどです。それでも届かないときは、「Open note」を押してからもう一度コマンドを打つように、Claude が案内します。

更新のあと、入力欄の「/」のメニューに `/notedock:setup` が出ないときは、デスクトップアプリを一度終了して開き直してください（下の「更新のしかた」）。

## チャット欄からメッセージを送る

チャット欄は、エディターから Claude にメッセージを書く欄です。Enter でメッセージを送り、Shift+Enter で改行します。次のセクションで説明する `@` の候補が出ているあいだは、Enter を押してもメッセージは送られず、選んだ候補がチャット欄に入ります。

チャット欄は、上の部分をつかんで動かすと、左上、右上、左下、下の真ん中、右下の5か所のどこかに置けます。エディターの右側には、カレンダー、時間割、タスク、タグ、ファイルの一覧、目次が出る場所があります。この README では、ここを右の列と呼びます。右の列に何も出していないときと、「Right column」（日本語の表示では「右の列」）のボタンで列を隠しているときは、NoteDock がチャット欄をウィンドウの端に置きます。右の列が出ているあいだは、チャット欄を右の列の左、本文の側に置き、右の列には重ねません。本文の側の幅がチャット欄より狭いときは、チャット欄の幅を狭めます。ウィンドウが狭くて本文の側の幅が224ピクセルより狭くなるときは、右の列が出ていても、出ていないときと同じくウィンドウの端に置きます。右の列の幅が320ピクセルなら、幅544ピクセルより狭いウィンドウがこれに当たります。このときは、チャット欄が右の列に重なります。

左上と右上に置いたときは、書式のボタンが隠れないように、チャット欄も、たたんだときの吹き出しの形のボタンも、そのボタンの段より下に置きます。段の下に検索の欄（Cmd+F）を開いているあいだは、どちらも検索の欄より下に置きます。検索の欄を閉じると、書式のボタンの段のすぐ下に戻します。ただし、高さの低いウィンドウでは、開いたチャット欄の見出しの行（たたむボタンと動かすつまみのある行）が検索の欄に隠れることがあります。入力欄をウィンドウの中に残すためです。検索の欄を閉じると、見出しの行がまた見えます。チャット欄を左上か右上に置いているあいだは、開いていてもたたんでいても、「Copied」（日本語の表示では「コピーしました」）のような短い知らせを、エディターの上ではなく下に出します。

チャット欄を下に置いているあいだは、本文の下にチャット欄の高さの分だけ余白をとります。そのため、会話を広げていても、本文を一番下までスクロールすれば、最後の行がチャット欄に隠れずに見えます。ただし、狭いウィンドウや高さの低いウィンドウで会話を広げて、チャット欄がエディターとほぼ同じ高さになったときは、最後の行を見せる場所が残りません。会話の部分だけをたたむか、チャット欄ごと吹き出しの形のボタンにたたむと、最後の行が読めます。チャット欄を下に置いてたたんでいるときは、吹き出しの形のボタンの分（約52ピクセル）の余白をとるので、最後の行もボタンに隠れずに見えます。ノートを左右に並べたときの右の枠のノートには、どちらの余白も付きません。右の枠は、上の段の「右に分ける」ボタンを押すか、Cmd を押しながらノートをクリックすると開きます。

幅640ピクセル以下のウィンドウでエディターを開いたときは、前にチャット欄を開いていても、たたんだ状態で始めます。開くときは、吹き出しの形のボタン（「Open chat」、日本語の表示では「チャット欄を開く」）を押してください。自分で開いたりたたんだりすると、NoteDock がその状態を保存します。幅が640ピクセルより広いウィンドウでは、保存した状態でチャット欄を出します。

## チャット欄で @ を使って、行やノートを参照する

エディターのチャット欄で `@` を打つと、参照できるものの候補が出ます。上下の矢印キーで選び、Enter か Tab で決めます。Esc で閉じます。

選んだものは、チップ（入力欄の上に出る小さな表示）になります。ノートを選ぶと、ノートの名前のチップが出ます。エディターで行を選ぶと、何もしなくても、その行のチップが付きます。チップには「Line 10 selected」「Lines 10–12 selected」（日本語の表示では「10行目を選択」「10〜12行目を選択」）のように出ます。チップの × を押すと外せます。メッセージを送ると、付いていたチップは外れます。同じ行をもう一度送りたいときは、行を選び直してください。

入力欄にはファイルの場所を出しません。送るときに、NoteDock が、チップの指す場所を `@メモ.md#L12-18` のような形で文の先頭に付けます。送ったあとの吹き出しにも、同じチップが出ます。チャット欄から1回に送れるのは、チップと画像の分も入れて4000文字までです。

- **選んでいる行**：エディターで選んでいる行を参照します。候補には、行の番号と選んだ文の最初の部分が出ます。たとえば「Line 10: Open your .md notes…」（日本語の表示では「10行目：Obsidian などで .md のノートを…」）です。左の枠で開いているノートとは別のノートの行のときは、行の番号の前にノートの名前が付きます
- **ノート**：ノート全体を参照します。`@` のあとに名前を打つと、候補がしぼれます
- **見出し**：`@メモ#` のように `#` まで打つと、そのノートの見出しが出ます。選ぶと、その見出しのセクションの行を参照します

候補に出る行の番号は、ファイルの行番号です。見出しや空の行も1行と数えるので、エディターの画面で目で数えた行とは違って見えることがあります。

行を参照して送ると、NoteDock は、保存してあるファイルからその行を読み、メッセージに添えて Claude に送ります。

- まだ保存していない変更は、Claude に送る行に入りません。保存していない変更があるときは、候補にそう出ます
- 1つのメッセージで参照できるのは、5か所までです。長い範囲は途中で切ります
- 次のノートは、候補に出ません
  - ノートの名前か、ノートがあるフォルダーの名前に、空白や `#` `@` `:` `\` が入っているノート
  - `.` で始まるフォルダーの中のノート

ターミナル版の Claude Code では、Claude の入力欄で `@` を打ったときにも、選んでいる行が「Line 10」「Lines 10–12」（日本語の表示では「10行目」「10〜12行目」）のように候補に出ます。`@選んでいる行` か `@selection` と打っても出ます。この候補が出るのは、エディターを開いたチャットだけです。デスクトップアプリの入力欄には出ません。デスクトップアプリでは、エディターのチャット欄の `@` を使ってください。

## Claude の返事のリンクからノートを開く

Claude のデスクトップアプリでは、Claude の返事にノートのフォルダーの中のノートへのリンクがあると、そのリンクの後ろに「NoteDock」と出ます。「NoteDock」を押すと、ブラウザパネルのエディターでそのノートが開きます。元のリンクはそのまま残り、押せば、NoteDock を入れる前と同じくアプリの表示で開きます。NoteDock が変えるのは返事の表示のしかただけで、保存された会話は変わりません。

「NoteDock」が出るのは、次のすべてに当てはまるときです。

- ターミナル版ではなく、Claude のデスクトップアプリで使っている
- そのチャットで「Open note」（日本語の表示では「ノートを開く」）を押したか、`/note` を使ったか、Claude にノートを NoteDock で開いてもらったことがあり、NoteDock のサーバーが動いている
- 動いている NoteDock のサーバーのバージョンが、そのチャットの NoteDock のプラグインと同じか、それより新しい。下の「更新のしかた」のとおりに更新して、新しいチャットで「Open note」を押せば、この条件に当てはまります。古いバージョンのサーバーが動いているあいだは出ません
- チャットのリンクを、アプリのブラウザパネルで開く設定になっている。チャットで初めてリンクを押すと、Claude アプリが、リンクをブラウザパネルで開くか、ふだん使うブラウザーで開くかを聞きます。ブラウザパネルを選んでください
- Markdown のリンク（青い文字）で、ノートのフォルダーの中の `.md` のファイルをフルパスで指している。たとえば `/Users/you/notes/計画.md`、Windows では `C:\Users\you\notes\計画.md` のような書き方です。パスに空白があっても、`計画.md:13` のように行番号が付いていても、「NoteDock」は出ます。行番号が付いたリンクでは、ノートを開くだけで、その行までは移動しません

灰色の枠の中（4つの空白でインデントしたコードブロックも含む）やふつうの文字で書かれたパスの後ろには出ません。リンクでも、ノートのフォルダーの外のファイルや、`.` で始まる名前のフォルダーか `node_modules` の中のファイルを指すもの、相対パスで書かれたものの後ろには出ません。

上のフォルダーを開いたチャットでは、上のフォルダーがノートのフォルダーになります。チャットのフォルダーの外のノートでも、上のフォルダーの中にあれば「NoteDock」が出ます。

「NoteDock」のリンクに入っているのは、エディターのアドレスとノートの場所と表示の言語だけで、エディターを開くためのトークン（秘密の文字列）は入っていません。そのため、エディターを開けるのは、前に「Open note」か `/note` のリンクでエディターを開いたことのあるブラウザーだけです。リンクを Chrome などのふだん使うブラウザーで開いたときは「Couldn’t open the editor」（日本語の表示では「エディターを開けませんでした」）と出ます。ブラウザパネルで開くように戻すには、ブラウザパネルの ⋯ のメニューで「Open links in built-in browser」をオンにします。この項目がメニューにないときは、同じメニューの More settings を開いて、その中でオンにします。

「NoteDock」のリンクから新しいタブで開いたエディターは、どのチャットともつながっていない状態で始まります。NoteDock は、そのエディターを、同じ Vault（ノートのフォルダー）で動いているチャットにつなぎます。つなぎ方は、下の「エディターのチャット欄から送れない」に書いています。つながらないときは、「Open note」を押してから送ってください。

作者は、実際の Claude のデスクトップアプリで、このリンクが出ることを確かめました。確かめたのは、Mac の 0.1.17 と、公開の前に Windows 11（ARM64）に入れた 0.1.20 です。

## 表と本文の幅

表の列の幅は、列と列の境界線をドラッグすると変えられます。境界線にマウスを乗せると、マウスのポインターが左右向きの矢印に変わります。変えた幅は NoteDock のデータフォルダーに保存し、ノートには書きません。Obsidian などほかのアプリでは、そのアプリのふだんの幅のまま表示されます。境界線のどれかをダブルクリックすると、その表の列の幅が全部、はじめの幅（変える前の幅）に戻ります。編集できないノートの表でも、幅は変えられます。

次のときは、変えた幅がそのまま残ります。

- ノートのほかの表を足したり消したりしたとき
- 列を足したときや、右クリックのメニューで列を動かしたとき。足した列は、幅を変えていない列と同じように表示します
- 列の見出しの文字を書き換えたとき。列が2つだけの表では、どちらかの見出しを書き換えると、両方の列の幅がはじめの幅に戻ります
- NoteDock でノートやフォルダーの名前を変えたとき

Finder などほかのアプリで、ノートやフォルダーの名前を変えたときは、はじめの幅に戻ります。

見出しがまったく同じ表が2つ以上あるノートでは、表を足したり消したりすると、決めた幅が同じ見出しのほかの表へ移ったり、はじめの幅に戻ったりすることがあります。そうなったときは、幅を決め直してください。

列と列の境界線を動かしたときの表全体の幅は、表が本文の幅に収まるかどうかで変わります。

- 本文の幅に収まる表では、境界線の左の列の幅が変わり、表全体も同じだけ広くなったり狭くなったりします。表がエディターの幅まで広がったら、そのあとは隣の列が狭くなります。動かしたあとは、表に文を足しても、表全体の幅は変わりません
- 本文の幅に収まらない表では、境界線の左右の列が幅を分け合い、表全体の幅は変わりません。Word や Google ドキュメントの表と同じ動きです。NoteDock は列どうしの幅の割合を保存します。表全体の幅を右端の境界線で決めていなければ、本文の幅の設定を変えると、表全体の幅も合わせて変わります

表全体の幅を変えるときは、表の右端の境界線をドラッグします。エディターの幅まで広げられます。このとき幅が変わるのは最後の列だけです。ただし、表がエディターの幅まで広がったあとは、最後の列を広げた分だけ、左隣の列が狭くなります。広げた分をほかの列に分けるには、続けて列と列の境界線を動かします。

右端で決めた幅は、表に文を足しても、本文の幅の設定を変えても変わりません。幅が自動のままの表の右端を、狭いウィンドウで動かすと、そのとき見えている幅に決まります。広いウィンドウに戻しても、その幅のままです。自動の幅に戻すには、境界線のどれかをダブルクリックします。

0.1.18 で列の幅を決めた表は、本文の幅の1.25倍までの幅で表示します。「ノーマル」なら875ピクセル、「ワイド」なら1125ピクセルです。それより広くしてあった表は、列どうしの幅の割合を保ったまま、この幅まで狭くなります。それより狭い表は、決めた幅のままです。狭くなった表をもう一度広げるときは、右端の境界線をドラッグしてください。本文の幅が「パネルいっぱい」のときは、1.25倍までという上限はありません。エディターの幅に収まれば、決めた幅のまま表示します。

決めたときより狭いウィンドウでノートを開いたときや、エディターを左右に分けたときは、どの列も見えなくならないよう、自分で決めた幅を全部同じ割合で縮めて表示します。このとき、保存してある幅は変わりません。縮めて表示している表で境界線をドラッグすると、動かした分を、縮める前の大きさに直して保存します。広いウィンドウに戻すと、動かした境界線の両側の列は、この保存した幅で表示されます。ほかの列は、前に決めた幅のままです。

本文の幅は、設定の画面（上の段の歯車のボタン）の「Body width」（日本語の表示では「本文の幅」）で、次の3つから選べます。

- 「Normal (700 px)」（日本語の表示では「ノーマル（700px）」）
- 「Wide (900 px)」（日本語の表示では「ワイド（900px）」）
- 「Panel width」（日本語の表示では「パネルいっぱい」）：エディターの幅いっぱいに使います

選ぶとすぐに本文の幅が変わるので、設定の画面を閉じると本文で確かめられます。この設定はどの Vault でも同じです。Claude に頼んで本文の幅を変えたとき（`set_appearance`）も同じ設定が変わるので、最後に変えたほうの幅になります。

本文の幅に収まらない表（長い文が入った表など）は、左右へ同じだけ広げて表示します。長い文の入った行が多い表ほど広くなります。NoteDock が自動で広げるのは本文の幅の1.25倍までで、「ノーマル」なら875ピクセル、「ワイド」なら1125ピクセルです。エディターの幅がそれより狭いときは、エディターの幅までです。ただし、列がとても多く、1.25倍まで広げても横にスクロールしないと見えない表は、もっと広げることがあります。そのときも、エディターの幅より広くはしません。本文の幅に収まる表は広げません。

収まらない表には、右上にボタンも出ます。ボタンは表にマウスを乗せたときと、Tab キーで選んだときに見えます。列の幅を変えたあとも、同じように出ます。ボタンの名前は「Show the table across the whole panel」（日本語の表示では「表をパネルいっぱいに広げて見る」）です。押すと、その表だけをパネルいっぱいに大きく表示します。このときは自分で決めた列の幅を使わず、パネルの幅に合わせて列の幅を決め直します。この表示では読むだけで、書き換えはできません。閉じるときは、右上の × か表の外を押すか、Esc キーを押します。

## 上の段のボタンと右の列

エディターの上の段には、押すたびに出したり隠したりするボタンが7つあります。「Calendar」「Schedule」「Tasks」「Tags」「Files」「Outline」「Split right」（日本語の表示では「カレンダー」「時間割」「タスク」「タグ」「ファイル」「目次」「右に分ける」）です。オンのボタンは、背景が薄いオレンジ、枠とアイコンがオレンジになります。オフのボタンは、まわりのほかのボタンと同じ色です。ボタンの名前とアイコンは、オンでもオフでも変わりません。幅640ピクセル以下のウィンドウでは、「Split right」のボタンは出ません。

上の段の右端にある「Right column」（日本語の表示では「右の列」）のボタンを押すと、右の列をまとめて隠せます。隠れるのは、カレンダー、時間割、タスクの一覧、タグの一覧、ファイルの一覧、目次です。もう一度押すと、同じものが同じ幅で戻ります。列が出ているあいだは、このボタンもオレンジになります。ウィンドウが狭くて1段に収まらないときは、ボタンが2段に折り返し、このボタンは2段目の最後に来ます。幅640ピクセル以下のウィンドウでは、その下の3段目にノートの場所が出ます。

- 右の列を隠しているあいだも、オンだったボタンはオレンジのままです。このときのオレンジは、列を戻すと出るという意味です
- 隠したまま「Calendar」「Schedule」「Tasks」「Tags」「Files」「Outline」のどれかを押すと、列が戻り、押したものが出ます。オンのボタンを押したときも、オフにはならず、列が戻ります
- 上の段には、開いているノートの場所が出ています。列を隠したまま、その中のフォルダーの名前を押したときも、列が戻ってファイルの一覧が出ます
- 「Split right」のほかの6つのボタンが全部オフのときは、隠すものがないので、「Right column」のボタンは薄くなって押せません
- 「Split right」で左右に並べたノートは、「Right column」のボタンを押しても隠れません
- 「Right column」のボタンには、キーボードショートカットはありません

列を隠したかどうかと、「Calendar」「Schedule」「Tasks」「Tags」「Files」のオンとオフは、NoteDock がノートのフォルダーごとに覚えています。Claude アプリを終了しても残るので、次にエディターを開いたときも同じ状態で始まります。ただし、次の2つは違います。

- 目次と「Split right」のオンとオフは覚えません。エディターを開いたときは、どちらもいつもオフです
- 幅640ピクセル以下のウィンドウで開いたときは、右の列に何も出していない状態で始めます。NoteDock が覚えている状態は変わりません

「Files」のオンとオフを一度も変えていないときは、ノートを開かずにエディターを開くと、ノートを選べるようにファイルの一覧が出ます。これは、ウィンドウの幅が640ピクセルより広いときだけです。「Files」をオフにしていれば、出ません。

## 表示の言語

言語を変えるときは、エディターの上の段にある歯車のボタンを押して、設定の画面を開きます。このボタンの名前は「Settings」（日本語の表示では「設定」）です。設定の画面の「Language」（日本語の表示では「表示の言語」）で、次の3つから選べます。

- 「Auto (follow Claude Code)」（日本語の表示では「自動（Claude Code に合わせる）」）：Claude Code の設定ファイル（`~/.claude/settings.json` など）で、`language` に日本語を指定しているときだけ日本語で出します。それ以外は英語です。Claude アプリの画面を日本語にしていても、NoteDock はそれには合わせません。何も選んでいないときは、これと同じ動きです
- 「English」：英語で出します
- 「日本語」：日本語で出します

言語の設定は、NoteDock 全体で1つです。あるフォルダーのエディターで「日本語」を選ぶと、ほかのフォルダーも日本語になります。選ぶと、NoteDock は書きかけを保存してから読み込み直し、選んだ言語で表示します。自分で読み込み直す必要はありません。ほかのフォルダーですでに開いているエディターも、数秒のうちに同じように切り替わります。Claude が言語を変えたとき（たとえば `/notedock:setup` で）も同じです。「English」か「日本語」を選んだときは、Claude がエディターを開き直しても、その言語のままです。書きかけがほかの変更とぶつかっているときは、どちらを残すかを選んだあとに切り替わります。

「Auto (follow Claude Code)」に切り替えた直後は、エディターを表示しているブラウザーの言語で出ることがあります。次に「Open note」を押したときから、Claude Code の設定に合わせます。

エディターのサーバーが返すエラーメッセージは、日本語の表示でも英語で出ることがあります。たとえば、キーボードショートカットを保存できなかった理由や、settings.json が壊れているというメッセージです。

どの言語を選んでも、NoteDock がノートに書き込む言葉（タスクのステータスとリンク）は英語です。タスクのステータスは Not started、In progress、Done、On hold と書きます。行に付けるタスクへのリンクは、→Task と書きます。0.1.7 までの NoteDock が書いた日本語の言葉（未着手、進行中、完了、保留と →タスク）も、英語の言葉と同じものとして読みます。ノートを開いただけでは、NoteDock が日本語の言葉を英語に書き換えることはありません。ただし、Polaris Planner と連動しているあいだに作るタスクは、項目の名前もステータスも、Obsidian の Polaris Planner と同じ日本語で書きます。

## デイリーノートとタスク

カレンダーと今日の時間割、それに今日のノートを開くボタンは、デイリーノート（日付ごとに1つ作るノート）をもとに動きます。デイリーノートの置き場は、あなたがフォルダーを選ぶまで NoteDock には分かりません。選ぶまでは、カレンダーと時間割の欄は出ません。

Polaris Planner と連動しているあいだは、このセクションに書いた置き場、置き方、テンプレートを使いません。そのときの動きは、下の「Polaris Planner と連動する」に書いています。

置き場を選ぶときは、エディターの上の段の「Settings」のボタンで設定の画面を開き、「Daily notes folder」（日本語の表示では「デイリーノートの置き場」）の欄を押します。ノートのフォルダーの中のフォルダーが並ぶので、使うフォルダーを押してから「Use this folder」（日本語の表示では「この場所に決める」）を押します。これでカレンダーと時間割の欄が出ます。ただし、次のときは表示されません。

- エディターを、幅640ピクセル以下のウィンドウで開いたとき。あとからウィンドウを広げても同じです
- ウィンドウの幅が640ピクセル以下のまま、置き場を選んだとき
- 「Outline」（日本語の表示では「目次」）のボタンで、目次を出しているとき
- 「Right column」（日本語の表示では「右の列」）のボタンで、右の列を隠しているとき

右の列を隠しているときは、「Right column」のボタンを押すと、カレンダーと時間割が出ます。ほかのときは、「Calendar」「Schedule」（日本語の表示では「カレンダー」「時間割」）のボタンで開いてください。

置き場は、`/notedock:setup` で選ぶこともできますし、チャットで Claude に「NoteDock のデイリーノートの置き場を Journal フォルダーにして」のように頼んでもかまいません。

エディターを幅640ピクセル以下のウィンドウで開いたときは、右の列（カレンダー、時間割、タスクとタグの一覧、ファイルの一覧、目次）を閉じた状態で始めます。前に開いていても同じです。右の列がノートの上に重ならないようにするためです。右の列を開くときは、上の段の「Calendar」「Schedule」などのボタンを押してください。狭いウィンドウのまま、あとからデイリーノートの置き場を決めたときも、閉じているカレンダーと時間割は開きません。幅640ピクセルより広いウィンドウで開くと、前に出していたカレンダーや一覧がまた出ます。目次は出ません。「Right column」のボタンで列を隠したままにしていたときは、隠れたままです。

置き場を選ぶ前に「Calendar」のボタンでカレンダーを出すと、「The folder for periodic notes isn't set. Choose one to open daily notes from the calendar.」（日本語の表示では「日付のノートの置き場が決まっていません。置き場を選ぶと、カレンダーから日付のノートを開けます。」）という文と、「Choose a folder」（日本語の表示では「置き場を選ぶ」）のボタンが出ます。

あとで置き場を別のフォルダーに決め直しても、前の置き場にあるノートはそのまま残ります。NoteDock はノートを移しません。デイリーノートを使うのをやめるときは、置き場を選ぶ画面で「Don't use」（日本語の表示では「使わない」）を押すか、チャットで Claude に置き場の設定を外すように頼みます。外すと、カレンダー、時間割、今日のノートを開くボタンが消えます。どちらのやり方でも、デイリーノートの置き方と、日付のノート（デイリーノートと、週・月・四半期・年のノート）のテンプレートの設定も一緒に消えます。

置き場のフォルダーの中では、ノートの場所が次のように決まっています。

- デイリーノート：`<置き場>/2026/Daily/12/2026-12-07.md`（月ごとに `01` から `12` のフォルダーに分けます）
- 週のノート：`<置き場>/2026/Weekly/2026-W50.md`
- 月のノート：`<置き場>/2026/Monthly/2026-12.md`
- 四半期のノート：`<置き場>/2026/Quarterly/2026-Q4.md`
- 年のノート：`<置き場>/2026/2026.md`

デイリーノートは、Obsidian と同じく、置き場のフォルダーの直下に日付の名前で並べることもできます（`<置き場>/2026-12-07.md`）。選んだフォルダーの直下に、日付の名前のノート（`2026-12-06.md` など）がもう並んでいて、`<年>/Daily` のフォルダーがなければ、NoteDock は聞かずにそのまま並べ続けます。Obsidian で1つのフォルダーにデイリーノートを並べてきた人は、そのフォルダーを選ぶだけで、今までどおりの並びになります。ただし、0.1.13 までの NoteDock は、今日のノートのボタンやカレンダーから日付のノート（デイリーノートと、週・月・四半期・年のノート）を開くたびに、`<置き場>/2026` のような年のフォルダーの中に `Daily`・`Weekly`・`Monthly`・`Quarterly` のフォルダーを作っていました。こうしてどこかの年に `Daily` のフォルダーができていると、月のフォルダーに分ける置き方になります。そのときは、チャットで Claude に直下に並べるよう頼んでください。それ以外のときは、月のフォルダーに分けます。自分で決めたいときは、チャットで Claude に「NoteDock のデイリーノートを、Obsidian と同じく置き場の直下に並べて」や「NoteDock のデイリーノートを月のフォルダーに分けて」のように頼みます。決めた置き方は、フォルダーの中に何があっても変わりません。直下に並べる置き方では、デイリーノートを開いても `2026` のフォルダーは作りません。`<置き場>/2026/Weekly` のようなフォルダーは、そこに入る週や月のノートを開いたときに、そのフォルダーだけを作ります。週・月・四半期・年のノートの場所は、上のとおりのままです。

NoteDock は、デイリーノートを3つの場所で探します。月のフォルダー、0.1.13 までの NoteDock が作っていた `<置き場>/2026/Daily/2026-12-07.md`、置き場の直下、の3つです。どこかにあれば、そのノートを開き、カレンダーにも印を付けます。新しく作ることはしません。新しいデイリーノートを作るのは、選んでいる置き方の場所だけです。NoteDock がノートを移すことはありません。

新しく作るデイリーノートや、週・月・四半期・年のノートを、テンプレートから作ることもできます。チャットで Claude に「NoteDock のデイリーノートのテンプレートを Templates/Daily.md にして」のように頼んでください。テンプレートがあってもなくても、新しいノートの先頭には、その週・月・四半期・年のノートへのリンクが `[[2026-W50]] [[2026-12]] [[2026-Q4]] [[2026]]` のように入ります。

タスクは、ノートのフォルダーのすぐ中にある `Tasks` フォルダーのノートです。この場所は変えられません。Polaris Planner と連動しているあいだだけ、新しいタスクは Polaris Planner のタスクのフォルダーにできます。

タスクを使わないときは、「Tasks」（日本語の表示では「タスク」）のボタンでタスクの一覧を隠せます。カレンダーと時間割も、「Calendar」「Schedule」のボタンで、同じように出したり隠したりできます。ほかの機能は、そのまま使えます。

## Polaris Planner と連動する

この機能は、0.1.21 から使えます。連動できるのは、Polaris Planner 0.1.0、0.1.1、0.1.2 と、NoteDock 0.1.22 からは 0.2.0 です。NoteDock が知らないバージョンでは、見るだけになります（下の「見るだけになるとき」）。

[Polaris Planner](https://github.com/kuma8088/obsidian-polaris-planner) は、1年の目標から今日の仕事までをノートでつなぐ、Obsidian のプラグインです。NoteDock と同じ作者が作っています。このプラグインを使っている人は、NoteDock を連動させると、Claude と話しながら、目標と今日の仕事を NoteDock でも見られます。使っていない人は、何もしなくてかまいません。初めはオフで、オンにするまでは今までと同じように動きます。

### 切り替える

エディターの上の段の「Settings」のボタンで設定の画面を開き、「Link with Polaris Planner」（日本語の表示では「Polaris Planner と連動」）を「On」（日本語の表示では「オン」）にします。この欄は、ノートのフォルダーに Polaris Planner が入っているときだけ出ます。オンのまま Polaris Planner を外したときは、オフにできるように欄が残ります。設定は、そのフォルダーだけに効きます。Claude に頼んでも切り替えられないので、この画面で切り替えてください。

切り替えると、今日のノートを使う場所が変わることがあります。今日のノートが前の場所にだけあるときは、切り替えたあとに、ノートの場所と移す先が欄の下に出ます。先にノートを移しておけば、同じ日のノートが2つになりません。NoteDock がノートを移すことはありません。

### オンにすると変わること

- 今日のノートに、目標から今日の仕事までのつながりが出ます。今年、今期、今月、今週、今日の順に縦に並び、目標を押すとそのノートが開きます。出る場所は、ノートと Polaris Planner の設定で変わります
  - ノートに、中身が `今日` の `polaris-planner` のコードブロックがあれば、その場所に出ます
  - コードブロックがなく、Polaris Planner 0.2.0 の設定で「目標の枠」がオンなら、ノートの上に枠で出ます。画面に出すだけで、ノートのファイルには書きません。前の版の Polaris Planner から上げた人では、オフから始まります
  - どちらでもなければ、右の列の「Insert」（日本語の表示では「入れる」）を押すと、コードブロックがノートの先頭に入ります。Polaris Planner 0.2.0 で、日のノートを「今の自分の形のまま」にした人には、ノートの形を変えないように、このボタンを出しません。目標は「目標の枠」をオンにすると見られます
- Polaris Planner 0.2.0 では、日、週、月、四半期、年のノートを、そこで選んだ形に合わせて作ります。「今の自分の形のまま」なら、自分のテンプレートか、なければ白紙で作り、何も足しません。「使わない」にした期間は、作らず、画面にも出しません。形は NoteDock ではなく、Polaris Planner の設定で選びます。初めて入れて、まだ形を選んでいないときは、NoteDock から Polaris Planner の形のノートを作りません。先に Obsidian でホームを開いて、形を選んでください
- Polaris Planner 0.1.0、0.1.1、0.1.2 と、0.2.0 でまだ形を選んでいないあいだは、これまでのノートを見て、期間ごとの形を決めます。自分のテンプレートや白紙で書いてきた期間は、Obsidian で決めた場所と形で読み、作ります。リンクも自分の書式の名前になります。日のノートのテンプレートを決めていない人は、いちばん新しい日のノートに Polaris Planner の見出しがなければ、次の日のノートは白紙になります。0.1.x で、Obsidian の Polaris Planner のホームから作ったノートは、今までどおり Polaris Planner の形です
- 前の日やあとの日のノートには、その日の目標だけが出て、仕事は出ません
- 右の列のタスクの一覧は、「Today's tasks」「Upcoming tasks」「NoteDock tasks」（日本語の表示では「今日の仕事」「これからの仕事」「NoteDock のタスク」）に分かれます。前から `Tasks` フォルダーにあるタスクは、「NoteDock tasks」の下に今までどおり並びます
- 仕事のチェックボックスを押すと、完了にしたり、元に戻したりできます。タスクのノートと、今日のノートの行の両方が変わります
- 「+ Add task」（日本語の表示では「＋ 仕事を足す」）で、名前、プロジェクト、する日を決めて仕事を足せます。プロジェクトを選ぶと、その仕事がつながる目標が出ます
- 「Make task」（日本語の表示では「タスクにする」）で作るタスクも、Polaris Planner の仕事になります。ノートは Polaris Planner のタスクのフォルダーにでき、行は `[[名前]]` のリンクに変わります。チャットで Claude に頼んだときも、同じ形で作るように伝えてあります
- エディターの上の段の「今日のノート」のボタン、カレンダー、時間割は、Obsidian のデイリーノートと同じ場所のノートを使います。NoteDock で「デイリーノートの置き場」を決めていなくても動きます。新しいノートは Obsidian と同じテンプレートから作り、NoteDock がふだん先頭に入れるリンクの行は入れません。Polaris Planner 0.1.2 と 0.2.0 で、デイリーノートの場所の設定を変えていない人は、Obsidian のデイリーノートか Periodic Notes で決めた場所のノートを使います。まだなければ、NoteDock もその場所に作ります
- 週、月、四半期、年のノートがまだないときは、「Create」（日本語の表示では「作る」）を押すか、カレンダーから開くと、その1枚だけを作ります。Polaris Planner 0.2.0 では、Periodic Notes でその期間がオンなら、そこで決めたフォルダーと名前を使います。0.1.x では、自分の形で書いてきた期間だけ、同じようにします。本文の `[[2027-W05]]` のような期間のリンクから作るときも同じです
- 自分の形で書いている期間で、自分の場所と、Polaris Planner の計画のフォルダーの両方に、同じ期間のノートがあるときは、0.2.0 では自分の場所のほうを、0.1.x では計画のフォルダーのほうを読みます

オンのあいだ、設定の画面の「Daily notes folder」は押せません。NoteDock で決めた置き場とテンプレートの設定は消えずに残り、オフに戻すとまた使います。`/notedock:setup` で決めるデイリーノートの置き場も、オンのあいだは使いません。

### ノートに書き込むのはいつか

連動のために NoteDock がノートに書き込むのは、あなたがボタンやチェックボックスを押したときと、今日のノートを編集して保存したときだけです。保存のときは、行に付けたチェックと、タスクのノートの完了をそろえます。ほかのアプリで付けたチェックや、オフのあいだに付けたチェックが行だけに残っているときは、行もタスクも変えずに、どの仕事かを知らせます。ノートを開いたり、一覧を見たりしているだけでは書き込みません。`.obsidian` フォルダーの中は、読むだけで、書き換えません。

Polaris Planner 0.2.0 で日のノートを「使わない」にした人と、まだ何も選んでいない人のデイリーノートには、NoteDock は書き込みません。「+ Add task」（日本語の表示では「＋ 仕事を足す」）を押しても、日のノートには書きません。仕事のノートを作り、まだ今日の仕事を選んでいない日は、そのとき今日の仕事として出ていたほかの仕事のノートにも「今日」の日付を入れます。

Obsidian で同じノートに打っている途中なら、NoteDock は Obsidian の保存を待ってから書きます。今日のノートの行のチェックは1行ずつ付け、書いたあとも1秒ほど見ていて、消えていたら書き直します。画面のチェックは押したらすぐ変わりますが、ノートに書き終わるまでは、ふだんは2秒ほど、Obsidian で打っている途中なら長くて5秒ほどかかります。続けて何件も押したときや、タスクのノートと今日のノートの両方に打っているときは、もっとかかります。5件続けて押したときは、全部で約6秒、Obsidian で打っている途中では約11秒かかりました。書き終わる前に同じ仕事を押し直したら、あとに押したほうになります。途中で NoteDock を終了したときは、残りの行を書いてから終わります。Obsidian から離れずに打っている最中に NoteDock の書き込みが重なると、まれに文字が消えたり、文字の順番が入れ替わったりすることがあります。少し休んでまた打ち始めたときも同じです。

まだ選んだ仕事がない日に今日の仕事を足すと、そのとき今日の仕事に出ていたものも、一緒に今日のノートに書きます。足した1つだけを書くと、ほかの仕事が今日から消えてしまうためです。

### NoteDock ではできないこと

次のことは、Obsidian の Polaris Planner か TaskNotes を使ってください。

- Polaris Planner のホーム、週の締め、月の見直し、組み直し、プロジェクトの進み具合を見ること。NoteDock では、`今日` のほかの `polaris-planner` のコードブロックは、コードのまま出ます
- 上の期間の目標を、下の期間のノートに写す「写す」のボタン
- 仕事の時刻や見積もりを決める画面
- 繰り返しの仕事を完了にすること。今日のノートの表では、チェックボックスの代わりに「Open it」（日本語の表示では「開く」）が出ます
- 0時を過ぎてから前の日のノートに付けたチェックを、タスクの完了に写すこと。Obsidian で Polaris Planner が動いていて、そのノートを前に読んでいれば、Polaris Planner が写します。そうでないときは、右の列の「今日の仕事」か「これからの仕事」で、その仕事のチェックボックスを押してください
- `Tasks` フォルダーに前からあるタスクを、Polaris Planner の仕事に変えること

### 見るだけになるとき

Polaris Planner の新しいバージョンが出て、目標の計算や、ノートの読み方と書き方が変わると、NoteDock は見るだけになります。古い決まりのままノートを書き換えないようにするためです。目標と仕事は見られますが、仕事を足すこと、完了にすること、ノートを作ることはできません。NoteDock がそのバージョンに対応するまで、Obsidian で操作してください。見るだけになっているあいだは、そのことを知らせる文が出ます。Polaris Planner のホームの見た目だけが変わったときは、そのまま仕事を足したり完了にしたりできることもあります。

TaskNotes の設定で、項目の名前や状態の値を Polaris Planner の使うものと違う名前にしているときも、見るだけになります。日付の書式に月の名前が入っているなど、NoteDock が今日のノートの場所を決められないときも同じです。

週のノートの書式が `gggg-[W]ww` のときも、NoteDock は名前を計算できません。Periodic Notes で書式を空にしていると、この書式になります。このときに止まるのは週のノートだけです。理由を出して作らないので、Obsidian で作ってください。

### オフに戻したとき

オンのあいだに作ったノートは、ふつうのノートとしてそのまま残り、Obsidian では Polaris Planner の仕事のままです。NoteDock では、右の列のタスクの一覧から消え、今日のノートにリンクとチェックボックスが残ります。もう一度オンにすると、一覧に戻ります。

Polaris Planner を外したときは、連動が止まり、オフのときと同じ画面になります。入れ直すと戻ります。

### 確かめたこと

作者は、架空の目標を入れた試し用の Vault を手元のブラウザーで開いて確かめました。目標と仕事の答えや、書き込んだあとのノートが、Polaris Planner 0.1.1、0.1.2、0.2.0 のプログラムと同じになることも、自動のテストで見ています。NoteDock 0.1.21 と Polaris Planner 0.1.2 では、Mac の Obsidian 1.16.2 の実際の画面で、今日のノートに打ちながら仕事にチェックを付けることも12回試しました。12回とも、打った文字は残りました。チェックは11回付きました。残りの1回は、チェックが付く前に、打った文字で仕事の名前が変わったので、チェックを付けずにそのことを知らせました。日本語の変換はプログラムからの合図でまねたもので、本物の日本語入力では、まだ試していません。NoteDock 0.1.22 と Polaris Planner 0.2.0 は、Linux 版の Obsidian 1.16.2 と、配るものと同じ作り方の NoteDock の実行ファイルを、同じ Vault で同時に動かして試しました。Obsidian で打ち、NoteDock へ移って押し、すぐ戻って打つ使い方では、56回とも文字の消えと入れ替わりはありませんでした。わざと起きやすくした試しで、まだ文字が乱れた場面は、CHANGELOG に書いています。公開の前に、仮想の Mac（macOS 27.2）でも、Obsidian 1.16.2 と、Chrome で開いた NoteDock を一緒に動かしました。Obsidian で打ち、NoteDock へ移って押し、すぐ戻って打つ操作を20回して、文字と完了の印が全部残りました。Windows では、NoteDock 0.1.21 を公開する前に、Windows 11（ARM64）の Chrome で、連動をオンにして、仕事を足す、完了にする、外す操作ができることを確かめました。Mac の実際の Claude のデスクトップアプリでは、0.1.21 で今日の仕事が出る所までを見ています。0.1.22 で変えた所も、Windows 11（ARM64）の Chrome では、目標の枠を出したまま打つこと、完了と取り消し、自分の形の人のノート作り、期間のリンクからのノート作り、時間割の「次」を確かめました。Polaris Planner 0.1.2 のままの人と、まだ形を選んでいない人の動きも見ました。どれも、書いてあるとおりに動きました。0.1.22 で変えた所は、Claude のデスクトップアプリのパネル、x64 の Windows の画面、Intel の Mac では、まだ試していません。

## Obsidian や Notion から来た人へ

### Obsidian

NoteDock は、Obsidian の Vault（ノートのフォルダー）を、移したり変換したりせずにそのまま開きます。Obsidian はこれまでどおり使い、Claude と作業するときだけ、同じ Vault を NoteDock で開く使い方ができます。同じノートの同じところを2つのアプリで同時に書き換えたときのことは確かめていないので、最初はノートのコピーで試してください。Obsidian の書き方が NoteDock でどう見えるかを、下の表にまとめました。どの行も、作者がこのバージョンで試し用の Vault を開いて確かめたものです。

| Obsidian での書き方 | NoteDock での見え方 |
|---|---|
| `[[ノート]]`、`[[ノート\|別名]]`、`[[フォルダー/ノート]]`、Markdown のリンク | リンクとして出ます。押すとそのノートが開きます。別名を付けたリンクは別名で出ます |
| `[[ノート#見出し]]` | 「ノート > 見出し」と出ます。押すとそのノートが開きます。`[[ノート#` と打つと、そのノートの見出しが候補に出ます |
| 先頭のプロパティの `aliases` | 「探す」と、`[[` のあとの候補に、別名でも出ます。`[[` のあとで別名を選ぶと、Obsidian と同じく `[[ノート\|別名]]` と入ります |
| `[[ノート#^ブロック]]` | 押すとそのノートが開きます。飛び先の行の末尾にある `^ブロック` は、小さく薄い文字で出ます。表のセルの中の `^ブロック` は、文字のまま出ます |
| `![[画像.png]]`、`![[画像.png\|200]]`、`![[画像.png\|200x100]]` | 画像として出ます。`\|200` は幅、`\|200x100` は幅と高さです。画像がほかのフォルダーにあっても、名前で探して出します。見つからないときは「Can't open image: 画像.png」（日本語の表示では「画像を開けません: 画像.png」）と出ます |
| `![[ノート]]`、`![[ノート#見出し]]` | `[[ノート]]`、`[[ノート#見出し]]` と同じリンクとして出ます。押すとそのノートが開きます。ノートの中身は埋め込みません |
| `> [!note]`、`> [!tip] 題`、`> [!info]` などの callout | 題の付いた囲みで出ます。Obsidian の種類は、いくつかの色にまとめて出します（たとえば info は note と、question は warning と同じ見た目です）。Obsidian にない種類は、note の囲みで出ます |
| たためる callout（`> [!note]-`、`> [!note]+`） | 囲みで出ます。いつも開いたままです |
| ノートの先頭のプロパティ | 「Properties (4)」（日本語の表示では「ノートの情報（4）」。数はプロパティの数）にたたまれて出ます |
| `#タグ`、`#入れ子/タグ` | タグとして出ます |
| `==ハイライト==`、`~~取り消し線~~`、`$数式$`、Mermaid の図 | 書式どおりに出ます |
| `%%コメント%%` | 薄い文字で出ます |
| 脚注（`[^1]` と `[^1]: 文`） | 本文の `[^1]` は、小さな上付きの番号で出ます。`[^1]: 文` の行は、上付きの番号から始まる、小さく薄い文字の行で出ます。表のセルの中の `[^1]` は、文字のまま出ます |
| インラインのフィールド（`rating:: 5`） | 文字のまま出ます |
| Dataview と Tasks のコードブロック | コードブロックとして出ます。表やタスクの一覧にはなりません |
| Tasks のプラグインの絵文字（📅 ⏫ 🔁 ✅）を付けた `- [ ]` の行 | チェックボックスは出ます。絵文字と日付は文字のままです |
| ノートの中の `- [ ]` の行 | NoteDock のタスクの一覧には入りません。タスクの一覧に出るのは、`Tasks` フォルダーのノートと、Polaris Planner と連動しているときの仕事だけです（上の「デイリーノートとタスク」）。タスクのノートがまだないあいだは、タスクの一覧に作り方が出ます |
| `- [/]`、`- [-]` | チェックボックスで出ます。`[/]`（途中）は半分が塗られ、`[-]`（取りやめ）は横線が入って、行の文字に取り消し線が付きます。このチェックボックスは、押しても変わりません。変えるときは、行を押して文字を書き換えます |
| `.canvas` のファイル、画像など `.md` でないファイル | ファイルの一覧に出ません。一覧に出るのは、フォルダーと `.md` のノートだけです。NoteDock でノートの名前を変えても、`.canvas` のファイルの中の名前は書き換わらず、古い名前のまま残ります。ほかのノートからリンクされているノートなら、リンクも書き換えるかを聞く画面にも、そのことが出ます |
| バックリンク | 「Outline」のボタンを押すと、目次の下の「Backlinks」（日本語の表示では「バックリンク」）の欄に、開いているノートへリンクしているノートが並びます。目次を閉じると、この欄も消えます。タスクのノートでは、この欄の代わりに、本文の「Related」（日本語の表示では「関連」）の欄に同じノートが並びます。「Source」（日本語の表示では「ソース」）の表示にしたときは、目次の下の欄に出ます |
| 1つのフォルダーに並べたデイリーノート（`Daily/2026-12-09.md`） | 置き場に `Daily` を選びます（上の「デイリーノートとタスク」）。直下に日付の名前のノートが並んでいるので、NoteDock はそのまま並べ続けます。ただし、0.1.13 までの NoteDock がそこに `Daily/2026/Daily` を作っていると、月のフォルダーに分ける置き方になります。そのときは、チャットで Claude に直下に並べるよう頼みます。カレンダー、時間割、今日のノートを開くボタンがこのノートを使い、新しいデイリーノートも `Daily/2026-12-10.md` のように同じ所にできます。デイリーノートのために `2026` のフォルダーは作りません。Polaris Planner と連動していなければ、NoteDock は Obsidian のデイリーノートの設定を読まないので、ファイルの名前は `2026-12-09.md` のような日付にしておきます |

### Notion

今のところ、Notion のエクスポートを開くのに NoteDock は向いていません。Notion 向けの機能もありません。以下は、Notion の「Markdown と CSV」のエクスポートをまねて作ったフォルダーを、このバージョンで開いたときに作者が見たことです。本物のエクスポートでは試していません。

- ページは開けます。ほかのページへのリンクを押すと、そのページが開きます
- ファイルとフォルダーの名前の末尾には32桁の ID が付いたままで、ファイルの一覧にも、エディターの上に出るノートの場所にも、その ID が出ます
- データベース（CSV のファイル）は、ファイルの一覧に出ません。データベースへのリンクを押すと、「… can't be opened in the editor.」（日本語の表示では「「…」はエディターで開けません。」）と出ます
- データベースのページの Status や Due などのプロパティは、ふつうの文の行として出ます
- Notion の callout は、`<aside>` の文字のまま出ます

Obsidian で Notion のデータをインポートして作った Vault を開くことは、試していません。

## 更新のしかた

> **今すぐ新しいバージョンにするには**
>
> 1. claude.ai の「Customize」→「Plugins」→「Add」→「Manage marketplaces」で、notedock の「…」から「Check for updates」を選び、「Updated to …」と出るのを待ちます
>    - zip ファイルから入れた場合は、代わりに、GitHub の kuma8088/notedock の「Releases」から新しい `notedock-mod-<バージョン>.zip` をダウンロードします。そのあと、Claude アプリの「Customize」→「Plugins」→「Add」→「Upload plugin」でその zip ファイルを選び、「Upload」を押します。zip を入れ直して新しいバージョンに切り替わるかは、まだ確かめていません
> 2. **Claude アプリを終了すると、動いているチャットの作業は、途中で強制的に中断されます。** 作業が終わってから、アプリを終了して開き直します。ウィンドウを閉じただけでは終了しないことがあります。Mac では Cmd+Q を押します。Windows では、画面の右下に Claude のアイコンが残っていたら、右クリックして終了します
> 3. 左の一覧からノートのフォルダーのチャットを選びます。入力欄の上に「Downloading the new version…」（日本語の表示では「新しいバージョンをダウンロードしています…」）と出ていたら、終わるまで待ちます。そのあと「Open note」（日本語の表示では「ノートを開く」）を押します。ダウンロード中の表示も「Open note」のボタンも出ていなければ、別のチャットを選んでから戻るか、メッセージを1つ送ってください

1を先にするのは、新しいバージョンが claude.ai に届く前にアプリを開き直すと、もう一度開き直すことになって、チャットの作業を2回止めてしまうことがあるからです。

### NoteDock の画面から更新する

新しいバージョンが出ると、1時間ほどのうちに、NoteDock の画面の上のほうに知らせが出ます。知らせが出るのは 0.1.19 からです。0.1.18 までを使っているときは、上の「今すぐ新しいバージョンにするには」の手順で更新してください。

1. 「Update」（日本語の表示では「更新する」）を押します。新しいバージョンのサーバーの実行ファイル（約80MB）をダウンロードします。この時点では、まだ何も切り替わりません
2. Mac では、ダウンロードが終わったら「Restart…」（日本語の表示では「再起動する…」）を押します。何が止まり、何が消えるかを書いた確認の画面が開きます。そこで「Restart」（日本語の表示では「再起動する」）を押すと、その画面のノートを保存してから、Claude アプリを終了して開き直します。開いたときは「Cancel」（日本語の表示では「やめる」）が選ばれているので、Enter を押しただけでは再起動しません。この開き直しは、試験用に作ったページではうまくいきましたが、NoteDock の画面からはまだ試していません。アプリが開かないときは、自分で開いてください
3. アプリがもう一度開いたら、ノートのフォルダーのチャットを選んで「Open note」を押します。新しいバージョンがアプリに届いていれば、もうダウンロードを待たずに開きます

今開いているノートのほかに、保存できていない下書きが残っているノートがあれば、確認の画面に、そのノートの名前が出ます。自分で終了する手順（下に書きます）にも出ます。下書きは、アプリを終了すると消えます。残したいときは、確認の画面を「Cancel」で閉じ、そのノートを開いて「saved」と出るまで待ってください。エディターを左右に分けているときは、名前の横に書いてある枠で開きます。

チャットが動いていると、すぐに終了するか、作業が終わるのを待つかを、Claude アプリが聞いてくることがあります。待つほうを選ぶと、アプリが終了するまで NoteDock を使い続けられます。ただし、NoteDock が保存するのは、文字を打つのをやめてから約2秒後です。保存する前にアプリが終了すると、前の保存のあとに書いた分は消えることがあります。自分でアプリを終了するときも同じです。

Windows では、「Restart…」の代わりに、自分で終了して開き直す手順が出ます。Mac でも、Claude アプリが2つ動いているなどの理由で、どれを終了すればいいか NoteDock が決められないときは、同じ手順が出ます。

「Later」（日本語の表示では「あとで」）を押したときは、設定の画面（上の段の歯車のボタンで開きます）の「Updates」（日本語の表示では「新しいバージョン」）から続けられます。この欄には、今のバージョンが出ます。知らせと同じ文とボタンも出ます。「Check now」（日本語の表示では「今すぐ確認する」）で、新しいバージョンが出ていないかをその場で確認することもできます。

「Check for new versions automatically」（日本語の表示では「新しいバージョンが出ていないか自動で確認する」）のチェックを外すと、1時間おきの GitHub への確認が止まり、知らせも出なくなります。そのあいだも、この欄の「Check now」と「Update」は使えます。

ただし、Mac で「Restart」を押して開き直しても前のバージョンのままだったときは、チェックを外していても、次に試すことを画面に出します。このとき GitHub には確認しません。

アプリを開き直しても前のバージョンのままなら、新しいバージョンがまだ Claude アプリに届いていないことがあります。Mac では、アプリが開いてから2分ほどたつと、NoteDock の画面に、試すことが、試す順に並んで出ます。新しいバージョンが claude.ai まで届いたかどうかは、NoteDock からは分かりません。まだ届いていなければ、再起動しても切り替わりません。届いていても、Claude アプリがまだ取り込めず、切り替わらないことがあります。

### 再起動しないで切り替わるとき

Claude アプリは、起動したときと、そのあと60〜80分ごとに、プラグインの新しいバージョンを見に行きます。アプリを開いたままにしておいて、アプリが NoteDock の新しいバージョンを取り込むと、前に「Open note」を押したことのあるフォルダーでは、サーバーの実行ファイル（約80MB）を自動でダウンロードし、新しいバージョンに切り替わります。この自動の切り替えは 0.1.19 からの動きで、「Update」を押していなくても起こります。ダウンロードのあいだは、入力欄の上に「Downloading the new version…」（日本語の表示では「新しいバージョンをダウンロードしています…」）と出ます。この自動の切り替えは、Claude Code を画面なしで動かして確かめました。Claude アプリの中で切り替わるところは、まだ見ていません。

### 切り替わらないとき

claude.ai から入れた場合は、次の手順で、初めから順に更新することもできます。

更新の前に、エディターで書いた内容が保存されているか、確かめてください。手順5で Claude アプリを終了します。保存できていない下書きは、アプリを終了すると消えます。

1. ブラウザで claude.ai を開き、「Customize」→「Plugins」→「Add」→「Manage marketplaces」の順に進みます
2. 「Manage marketplaces」の一覧に出る `notedock` の右の「…」を押し、「Check for updates」を選びます
3. 画面の右下に「Updated to …」と出れば、claude.ai 側の更新は済んでいます
4. 更新が Claude アプリに反映されるまで、しばらく待ちます。作者が試したときは、7分から26分かかりました
5. Claude アプリを一度終了して、開き直します。アプリを開いたままにすると、新しいバージョンで足したコマンド（たとえば `/notedock:setup`）が、入力欄の「/」のメニューに出ないことがあります
6. Claude アプリで新しいチャットを開き、「Open note」を押します
7. 新しいバージョンに切り替わらないときは、もう一度「Open note」を押してください

手順3のあと、claude.ai の「Customize」→「Plugins」で Notedock を開くと、新しいバージョン番号（たとえば 0.1.0）が出ます。

手順6で「Open note」を押すと、古いバージョンのサーバーが止まり、新しいバージョンのサーバーに切り替わります。新しいバージョンの実行ファイルをまだダウンロードしていなければ、このときにダウンロードします。新しいチャットを開いても、Claude アプリは新しいバージョンを見に行きません。そのため、新しいチャットを開いただけでは、新しいバージョンは入りません。

手順2の「…」の中にある「Sync automatically」という設定をオンにしていても、Claude アプリに新しいバージョンが自動で入るとは限りません。すぐに新しいバージョンにしたいときは、自動で入るのを待たずに、「更新のしかた」のいちばん上の「今すぐ新しいバージョンにするには」の手順で更新してください。

ここからは、作者が実際に試したときの記録です。claude.ai で更新したのは1回だけで、そのあと Mac と Windows のデスクトップアプリで、それぞれ新しいバージョンに切り替わるかを確かめました。Windows での記録は、下の「Windows（試験中）」に書いています。

- 「Check for updates」を選んだあと、「Manage marketplaces」の一覧の `notedock` の行に「1 notice」と表示されました。開くと「Executable files or settings may differ …」という注意が書いてありました。その注意は気にせず手順を続けたところ、切り替わりました
- 「Check for updates」を選んでから、更新が Mac のデスクトップアプリに反映されるまで、約26分かかりました
- デスクトップアプリで更新が反映されたかを見分ける方法は、まだ分かっていません
- Mac では、1回目に「Open note」を押したときは切り替わらず、数分後に押し直した2回目で切り替わりました。1回目に押したのは、作者が作業に使っている AI がアプリの外から開いたチャットの中でした。そのチャットをデスクトップアプリで開いて、すぐに押していました。原因は分かっていません
- 作者が試したときは、「Sync automatically」を、入れるときの手順どおりオンのままにしていました。ただ、約8時間半たっても、Claude アプリに新しいバージョンは入りませんでした。オフのときと違いがあるかは試していません。アプリの記録では、アプリが新しいバージョンを見に行くのは、起動したときと60〜80分ごとです。それなのに、このとき長くかかった理由は分かっていません
- Mac では、作者の環境で、古いバージョンのエディターを開いたままにしていました。ページを読み込み直さなくても、そのまま新しいバージョンのサーバーにつながっていました。ただ、このエディターは「Open note」から開いたものではなく、作者が作業に使っている AI が、ワンタイムトークンの付いたリンクで開き直したものです
- 古いバージョンの実行ファイルは、切り替わってから2分以内になくなっていました

上の記録とは別に、作者が Mac でデスクトップアプリを開いたまま 0.1.9 に更新したところ、0.1.9 で足した `/notedock:setup` が入力欄の「/」のメニューに出ませんでした。アプリを一度終了して開き直すと出ました。試したのは1回だけです。手順5は、このときの結果から足しました。

zip ファイルから入れた場合の更新のしかたは、まだ確かめていません。

変わったところは [CHANGELOG.md](CHANGELOG.md)（変更履歴）に書いてあります。

## 削除のしかた

1. 「Customize」→「Plugins」を開きます
2. NoteDock の「…」を押し、「Remove」を押します

削除したあとに始めたチャットから、NoteDock は読み込まれなくなります。

## 削除しても残るもの

NoteDock を削除しても、データフォルダーの中身はパソコンに残ります。データフォルダーは、NoteDock が自分のファイルを置くフォルダーです。設定、ノートのバックアップ、サーバーの実行ファイル、エディターのチャット欄での会話の記録などを置いています。チャット欄は、エディターから Claude にメッセージを書く欄です。データフォルダーの場所は次のとおりです。

- Mac：`~/Library/Application Support/NoteDock`
- Windows：下の「Windows（試験中）」を見てください

`vaults` の中には、ノートのフォルダーごとに1つずつフォルダーがあります。

| 残るもの | データフォルダーの中の場所 | 残る日数 |
|---|---|---|
| ノートのバックアップ | `backups` | 種類によって1〜30日（下に書きます） |
| エディターのチャット欄の会話の記録（最近の20件） | `vaults` の中の各フォルダーの `chats` の中（下に書きます） | そのチャットを閉じてから7日 |
| エディターのチャット欄に貼った画像 | `vaults` の中の各フォルダーの `chat-images` | 7日 |
| 設定と記録（下に書きます） | `appearance.json`、`language.json`、`update-settings.json`、`update-restart.json`、`opened.json`、`refresh.json`、`vaults` の中の各フォルダー | ファイルを自分で消すまで残ります |
| サーバーの実行ファイル（約80MB） | `bin` | 新しいバージョンが起動すると、古いバージョンの分は削除されます |

チャット欄の会話の記録を入れる `chats` の中には、そのノートのフォルダーで動いているチャットごとに、フォルダーが1つずつできます。「Open note」を押していないチャットの分もできます。会話が書き込まれるのは、エディターを開いたチャットのフォルダーと、エディターがつながったチャットのフォルダーだけです。ほかのチャットの分のフォルダーには、そのチャットが動いていることを示す情報だけが入ります。チャットが動いているフォルダーの名前や、始めた時刻などです。

設定と記録は、次のファイルとフォルダーに置いています。

- 見た目：`appearance.json`
- 表示の言語：`language.json`
- 新しいバージョンを自動で確認するか：`update-settings.json`
- 最後に「Restart」を押したとき、切り替えようとしていた新しいバージョンの番号とファイルの大きさ：`update-restart.json`
- 一度開いたフォルダーの一覧：`opened.json`
- 開くフォルダーを差し替えた記録：`refresh.json`。「Open note」を押すか `/note` を使うと、NoteDock は開くフォルダーを調べ直します。そこで別のフォルダーに差し替えたら、その記録をここに残します。差し替えが起きるのは、Claude アプリがフォルダーを決める前に用意しておいたチャットのときと、チャットを始めたあとで、そのチャットのフォルダーより上のフォルダーで「Open note」が押されたときです
- フォルダーごとの設定と、最近開いたノートと、表の列の幅：`vaults` の中の各フォルダー
- 右の列を隠しているかどうかと、「Calendar」「Schedule」「Tasks」「Tags」「Files」（日本語の表示では「カレンダー」「時間割」「タスク」「タグ」「ファイル」）のボタンのオンとオフ：`vaults` の中の各フォルダーの `panels.json`

バックアップの残る日数は、種類によって違います。

- 保存で上書きされる前の内容は、1日残ります
- 保存のとき、上書きされる前の内容を別に取っておくことがあります。前に同じように取っておいてから5分以上たっているときだけです。これは7日残ります
- ほかのアプリの変更と競合したときなどに、上書きで消える側の内容を取っておいたバックアップは、7日残ります
- その日に初めて書き換える前の内容は、30日残ります

ほかにも、次のことに気をつけてください。

- バックアップと会話の記録は、暗号化していません。ふつうのファイルとして読めます
- 表の日数どおりに古いものを削除するのは、NoteDock が動いているあいだだけです。NoteDock を削除したあとは、古くなっても消えません
- 下書きは、アプリを終了するまでは、ブラウザパネルの中にも残ります。終了すると消えます

データフォルダーを消すときは、次のようにします。

1. デスクトップアプリを終了します（エディターのサーバーが止まります）
2. データフォルダーを、フォルダーごとゴミ箱に入れます
   - Mac：Finder のメニューの「移動」→「フォルダへ移動…」を選び、出てきた欄に `~/Library/Application Support` を貼り付けて開き、中の NoteDock のフォルダーをゴミ箱に入れます
   - Windows：下の「Windows（試験中）」を見てください

データフォルダーを消しても、ノートそのものは消えません。ノートは、あなたのノートのフォルダーの中にあります。

## 消したノートの行き先と戻し方

エディターでノートを削除すると、すぐには消えずに、次の場所へ移ります。

- **Mac**：Mac のゴミ箱に入ります。戻すときは、Finder でゴミ箱を開き、ノートを選んで「戻す」を押します。この機能は、Mac に標準で入っている `/usr/bin/trash` というコマンドを使います。このコマンドは macOS 15 から入っているので、それより古い macOS では削除できません（ノートはそのまま残ります）
- **Windows**：下の「Windows（試験中）」を見てください

## 困ったとき

### 「Open note」が出ない

- NoteDock を入れたあと、新しいチャットを開きましたか。入れる前から開いていたチャットには出ません
- NoteDock が入っているかは、「Customize」→「Plugins」の一覧で確認してください。一覧に Notedock があれば入っています。入力欄の「＋」→「Plugins」で「note」と探したときは、NoteDock のスキル「tasks」が、「Notedock」という表示と一緒に出ます
- 初めてのフォルダーで「このフォルダーを信頼しますか（Trust workspace）」と聞かれたチャットでは、出ないことがあります。新しいチャットを開いてください
- Claude Code の設定ファイルで `disableAllHooks` を `true` にしていると、プラグインのフック（自動で動く処理）がすべて無効になり、NoteDock も動きません。設定ファイル（`~/.claude/settings.json` など）を確認してください
- ホームフォルダーそのものやドライブのルート（`C:\` など）では使えません。ノートを入れたフォルダーを開いてください
- 会社などで管理されているアカウントでは、管理者の設定でプラグインが無効にされている場合があります

### 「Open note」を押しても、エディターが出ない

Claude アプリがエディターを開いても、ブラウザパネルが画面に出ないことがあります。そのときは、チャットの中にある、ブラウザを開いたことを示すカードを見てください。そのカードの「Open」（Claude アプリが日本語の表示なら「開く」）を押すと、ブラウザパネルにエディターが出ます。NoteDock は、エディターを開くたびに、パネルを出すことも Claude に頼みます。それでも、Claude アプリのバージョンによっては出ないことがあります。

### 「This computer can't compute file checksums」と出る

日本語の表示では「このパソコンでファイルの指紋を調べられません」と出ます。このメッセージの「checksums」と、日本語の表示の「指紋」は、上で説明したハッシュ値のことです。ハッシュ値の計算には、macOS に標準で入っている `/usr/bin/shasum` を使います。Windows については、下の「Windows（試験中）」を見てください。このメッセージが出るのは、ウイルス対策ソフトや会社の設定で、このコマンドがブロックされているときです。パソコンの管理者に聞いてください。

### 「Couldn't check the vault with the server file」と出る

日本語の表示では「サーバーのファイルからVaultを調べられませんでした」と出ます。Vault は、ノートのフォルダーのことです。新しいチャットで「Open note」を押したときに出ることがあります。もう一度「Open note」を押してください。それでも出るときは、そのフォルダーで前から使っているチャットを開いて、「Open note」を押してください。

### エディターのチャット欄から送れない

チャット欄から送れるのは、つながっているチャットだけです。チャット欄の見出しには、そのチャットが動いているフォルダーの名前が出ます。どのチャットともつながっていないときは、見出しに「Not connected」（日本語の表示では「つながっていません」）と出ます。このとき NoteDock は、同じ Vault で動いているチャットの中から、つなげるチャットを探します。

つなげるのは、前に「Open note」を押したことのあるフォルダーか、その中のフォルダーで始めて、今も Claude のデスクトップアプリで動いているチャットです。0.1.18 が届いたあとに始めたチャットなら、そのチャットで「Open note」を押していなくてもつなげます。それより前に始めたチャットは、そのチャットで「Open note」を押したことがあるものだけつなげます。ほかの Vault のチャットと、ノートのフォルダーの外で始めたチャットにはつなげません。

NoteDock がチャットを探すのは、チャット欄を開いているあいだだけです。幅640ピクセル以下のウィンドウではチャット欄をたたんで始めるので、先に開いてください。

- どのチャットともつながっていなかったときや、つながっていたチャットが終わったときに、つなげるチャットが1つだけあれば、「Open note」を押さなくても、NoteDock がそのチャットにつなぎます。チャット欄に「Connected to 〇〇」（日本語の表示では「〇〇 につなぎました」）と出ます。Claude のデスクトップアプリの、そのチャットの入力欄の上にも「A NoteDock tab connected to this chat」（日本語の表示では「NoteDock のタブがつながりました」）と30秒間出ます
- つなげるチャットが2つ以上あれば、チャット欄にフォルダーの名前の一覧が出るので、つなぐチャットを押して選びます。同じフォルダーのチャットが2つ以上あるときだけ、チャットを始めた時刻を添えます
- 前のチャットの返事を待っているときに、つなぐ先が別のチャットに替わると、その返事はエディターには届きません。Claude のデスクトップアプリで読んでください
- つながっていたチャットが、Mac のスリープや NoteDock のプラグインの読み込み直しのあいだ、一時的に応答しなくなっただけのときは、NoteDock が1分ほど待ちます。チャット欄には「Waiting for the connected chat to come back」（日本語の表示では「つながっていたチャットが戻るのを待っています」）と出ます。NoteDock が勝手に別のチャットへつなぎ替えることはありません。戻らなければ一覧を出すので、選んでください
- つなげるチャットが1つもないとき（アプリを開き直した直後など）は、Claude のデスクトップアプリで、ノートのフォルダーで始めたチャットを開くか、そのフォルダーで新しいチャットを始めてください。NoteDock が1分以内に見つけます。少し待ってもつながらなければ、そのチャットで「Open note」を押してください。`/clear`（会話を消すコマンド）を使ったあとに送れないときも、そのチャットで「Open note」を押してください

このつなぎ直しは、チャットが動いているように見せた環境を用意して試しただけで、実際の Claude のデスクトップアプリではまだ試していません。

### 「Couldn't start the NoteDock server」と出る

日本語の表示では「NoteDockのサーバーを起動できませんでした」と出ます。このメッセージのあとに、かっこで理由が出ます。

- まず、そのフォルダーのチャットをすべて閉じてから、新しいチャットを開き、「Open note」を押し直してください。いちばん確実なのは、デスクトップアプリを終了して、もう一度開くことです（終了すると、ほかのフォルダーのチャットも閉じます）
- 「The vault folder can't be used」（日本語の表示では「Vaultの場所が使えません」）と出たときは、開いているフォルダーが NoteDock の使えない場所（ホームフォルダーそのものなど）になっていないかを確認してください
- ウイルス対策ソフトが、ダウンロードしたサーバーの実行ファイルをブロックしていることもあります
- 直らないときは、デスクトップアプリを終了し、データフォルダーの中の `bin` を削除してから、もう一度「Open note」を押してください。サーバーの実行ファイルをダウンロードし直します

### サーバーが止まったとき

エディターの画面に「Can't reach the server」（日本語の表示では「サーバーにつながっていません」）と出ます。書いた内容は、下書きとしてブラウザパネルに残っています。ただし、この下書きはアプリを終了すると消えます。サーバーにつながっていないあいだは、アプリを終了しないでください。そのフォルダーのチャットが1つでも開いていれば、サーバーはすぐに起動します。エディターは、再接続したところで下書きを保存します。そのフォルダーのチャットが1つも開いていないあいだ、またはデスクトップアプリを終了しているあいだは、エディターは使えません。そのフォルダーでチャットを開いてください。

## 安全について

### プラグインは、あなたと同じ権限で動きます

Claude のプラグインは、パソコンを使っているあなたと同じ権限で動きます。動ける範囲をしぼる仕組みはありません。入れるなら、このリポジトリのコードと作者を信用することになります。気になる人は、コードを読んでから入れてください。

NoteDock が使っているプラグインの機能は、次のとおりです。

| 機能 | 何に使うか |
|---|---|
| 帯とボタン | 「Open note」などのボタンと、今の状態を出す |
| コマンド `/note` | エディターを開くリンクを出す |
| Claude にメッセージを送る | 「ブラウザパネルでエディターを開いて」と頼み、パネルを画面に出すことも頼む。エディターのチャット欄に書いたメッセージを送る |
| チャットの会話を読む | エディターのチャット欄に、最近の会話を並べる |
| スラッシュコマンドの一覧を読む・動かす | エディターのチャット欄で `/` を打ったときに、スキルと自分で作ったコマンドを一覧に出す。選んで送ったものを、あなたが入力欄で打ったのと同じように動かす。Claude Code に最初から入っているコマンド（`/clear` など）と MCP のものは動かさない |
| Claude の返事の表示を変える | デスクトップアプリで、Claude の返事の中のノートへのリンクの後ろに「NoteDock」のリンクを足す。変えるのは画面の表示だけで、保存された会話は変わらない |
| 入力欄の候補を足す | ターミナル版の入力欄で `@` を打ったとき、エディターで選んでいる行を候補に出す |
| ツールを追加する | Claude に頼んで、エディターの見た目やフォルダーごとの設定を変えたり、エディターで開くノートを切り替えたりできるようにする。あなたが頼んだときだけ使う |
| スキル | Claude がチャットでタスクを作る・完了にするときの決まり（notedock:tasks）を読む |
| ファイルを読む・書く | データフォルダーの中に、設定や状態を書く。チャット欄の `@` で参照したノートの行を、ノートのフォルダーから読む |
| 環境変数（OS が持っている設定の値）を読む | データフォルダーの場所と、OS や CPU の種類を調べる |
| プログラムを実行する | エディターのサーバーを起動する。ほかに、OS に標準で入っているコマンドを実行する。Mac では、NoteDock の画面で「Restart」（日本語の表示では「再起動する」）を押すと、Claude アプリを終了して開き直す |
| 通信する | プラグインの通信の機能でつなぐ先は、パソコンの中のエディターのサーバー（`127.0.0.1`）だけ |

OS に標準で入っているコマンドは、次のことに使います。

- 新しいバージョンの確認と、サーバーの実行ファイルのダウンロード（`curl`）
- ハッシュ値の計算。Mac は `shasum`、Windows は `certutil` を使います。くわしくは下の「Windows（試験中）」を見てください
- ダウンロードしたファイルを、実行できるようにする設定
- Mac で、Claude アプリが動いているかと、いつ起動したかを調べること。「Restart」を押したときに、Claude アプリを終了して開き直すこと（`osascript` と `open`）。終了のしかたは Cmd+Q と同じで、強制終了はしません。終了するのは Claude アプリだけです

インターネットでつなぐ先は GitHub だけで、次のときにつなぎます。どれも、上の `curl` を使います。GitHub には、あなたの IP アドレスが伝わります。作者のところには何も届きません。

- 新しいバージョンの確認：開いているフォルダーごとに、NoteDock が起動したときと、そのあと1時間おき。設定の画面の「Updates」（日本語の表示では「新しいバージョン」）で止められます。「Check now」と「Update」を押したときは、止めていても確認します
- サーバーの実行ファイルのダウンロード：「Open note」か「Update」を押したとき。前に「Open note」を押したことのあるフォルダーでは、Claude アプリが新しいバージョンを取り込んだときにも、自動でダウンロードします。新しいバージョンの確認を止めていても、この自動のダウンロードは止まりません

### エディターのサーバーについて

- サーバーの実行ファイルには、Apple や Microsoft に登録した開発元の署名を付けていません。中身が正しいかは、上のハッシュ値で確かめています
- このパソコンの中からの接続だけを受け付けます。ほかのパソコンからはつなげません
- 開いているほかの Web サイトからの読み書きは、接続元を確認して断ります
- サーバーを使うには、トークン（サーバーを使うための秘密の文字列）が要ります。トークンは `server.json` に書いてあり、このファイルはデータフォルダーの `vaults` の中に、ノートのフォルダーごとに1つずつあります。Mac では、あなただけが読めるようにしてあります
- エディターを開くリンクには、使い捨てのトークン（ワンタイムトークン）が付きます。このトークンは10分で使えなくなります。リンクはチャットの記録に残りますが、一度使ったトークンでは開けません
- 開くリンクには、結び付け用のトークンも付きます。エディターのチャット欄を、そのチャットに結び付けるためのものです。これも一度しか使えず、15分で使えなくなります。エディターは、結び付け用のトークンを、そのタブの中だけで使うタブ用のトークンと引き換えて、チャット欄の送り先を決めます
- エディターの画面からは、同じ Vault で動いているどのチャットにもメッセージを送れます。送ったメッセージは、そのチャットであなたが打ったのと同じように届きます
  - 送れるのは、Claude のデスクトップアプリで今も動いているチャットです。0.1.18 が届いたあとに始めたチャットなら、「Open note」を押していないチャットにも送れます
  - チャットとつながっていないエディターでは、動いているチャットの一覧からチャットを選べます。選ぶと、エディターは、そのチャットのタブ用のトークンをサーバーの `/api/chat-pick` から受け取ります。受け取るには、上に書いた `server.json` のトークンが要ります。そのため、タブ用のトークンを `/api/chat-pick` から受け取れるのは、この Mac であなたが動かしているプログラムと、エディターの画面だけです
  - 一覧に出すフォルダーの名前は、チャットが動いているフォルダーのものです。NoteDock がデータフォルダーの中にチャットごとに作るフォルダーの名前と、そのチャットで最初に送った文は出しません
  - つながったチャットには「A NoteDock tab connected to this chat」（日本語の表示では「NoteDock のタブがつながりました」）と出るので、まちがったつながり方に気づけます。0.1.18 が届く前に始めたチャットには出ません。どちらの場合も、エディターのチャット欄にはつないだ相手が出ます
- ノートに貼ったネット上の画像は、すぐには読み込みません。画像の場所に「Show external image:」（日本語の表示では「外部の画像を表示：」）で始まるボタンが出て、それを押したときだけ読み込みます。図の場合は「Load external content: diagram」（日本語の表示では「外部の画像などを読み込む：図」）というボタンです。読み込むと、画像を置いているサーバーに、あなたの IP アドレスが伝わります

### `@` で参照した行

エディターのチャット欄から送るメッセージに、開いているノートの名前は付きません。行の一部だけを選んでも、付くのはその行全体です。エディターで選んだ行と、`@` で参照した行やノートは、入力欄の上のチップになります。チップを外さなければ、NoteDock が、チップの指す行を保存したファイルから読んでメッセージに付けます。その行は、チャットに書いたメッセージと同じように Anthropic に送られます。

人からもらったノートには、Claude への指示がこっそり書かれている場合があります。そういうノートの行は、`@` で参照しないでください。

### 共用のパソコンで使うとき

- バックアップ、会話の記録、設定は、暗号化せずにデータフォルダーに置いています
- 同じパソコンのほかのユーザーからは、トークンとフォルダーの権限で守っています
- あなたと同じユーザーとして動くプログラム（ほかのプラグインや、あなたが実行したプログラム）からは守れません。ただ、そうしたプログラムは、もともとあなたのノートを直接読めます

セキュリティの問題（脆弱性）を見つけたときは、[SECURITY.md](SECURITY.md) を見てください。

## 動作確認した環境

次の環境で動作確認しました。

- Apple シリコンの Mac で、デスクトップアプリから実際に使いました

Windows で試したことは、下の「Windows（試験中）」に書いています。

リリースのときは、4種類のサーバーの実行ファイルを、GitHub Actions でそれぞれに合った環境で1つずつ動作確認するようにしています。

0.1.0 では、Parallels Desktop の仮想マシン（macOS と、「Windows（試験中）」に書いた Windows 11）で、ほかに次のことを確かめました。

- Mac で、サーバーの実行ファイルをダウンロードして起動したとき、Gatekeeper の警告は出ませんでした。NoteDock がダウンロードしたファイルには、インターネットから取得したことを示す印（`com.apple.quarantine`）が付いていませんでした。この印が付いた場合にどうなるかは、確かめていません
- アプリを強制終了すると、エディターのサーバーも一緒に止まりました。最後に保存したノートは壊れていませんでした。保存していなかった入力は残りませんでした
- 4つのフォルダーで同時にエディターを開いても、ノート、バックアップ、チャット欄のやりとりは混ざりませんでした。フォルダーの名前が同じでも、場所が違えば別のフォルダーとして扱います。ただし、チャット欄の見出しにはフォルダーの名前しか出ないので、名前が同じフォルダーどうしは、見出しでは見分けにくくなります
- NoteDock と Obsidian で、同じノートに順番に書いたとき、どちらの内容も消えませんでした。NoteDock は、Obsidian での変更に気づいて取り込みました

次の環境と使い方は、手元の実機ではまだ動作確認していません。

- Intel の Mac。Intel の Mac は動作保証の外です。Intel の Mac 用のサーバーの実行ファイルは、バージョンごとに GitHub Actions でだけ確認しています
- ウイルス対策ソフトや OneDrive を使っているパソコン
- claude.ai と GitHub を連携していないアカウントや、Pro など Ultra 以外のプランで、claude.ai から入れる手順を使うとき。作者は、GitHub と連携した Ultra プランのアカウントで、ウェブの claude.ai から入れました。入れたプラグインは、Windows と Mac のデスクトップアプリに反映され、どちらでも使えました
- NoteDock と Obsidian で、同じノートの同じところを同時に書き換えたとき

### ビルドをくり返して同じファイルになるか

リリースのときは、サーバーの実行ファイルを2回ビルドし、同じファイルになったか（ハッシュ値が同じか）を比べます。結果は、Releases のそれぞれのリリースの説明に載せます。この比較は、同じ環境と同じキャッシュ（前にダウンロードしたファイルの置き場）で2回ビルドした結果です。別のパソコンでビルドし直しても同じになるかは、検証していません。

## Windows（試験中）

NoteDock が正式に対応しているのは、Apple シリコンの Mac です。Windows は試験中です。Windows 用（x64、ARM64）のサーバーの実行ファイルも、バージョンごとに作って配り、GitHub Actions の Windows で確認しています。ただ、Windows のデスクトップアプリから使って確認することは、バージョンごとにはしていません。デスクトップアプリでの確認は、これから進めます。

Windows では、次の点が Mac と違います。

- `C:\` のようなドライブのルート、`C:\Users`、`\\` で始まるネットワーク上の共有フォルダーでは使えません
- データフォルダーは `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local\NoteDock` にあります。Windows のデスクトップアプリは、Microsoft Store のアプリと同じ方式で入っています。そのため、NoteDock が `%LOCALAPPDATA%\NoteDock` に書いたものを、Windows がこの場所に移して保存します。エクスプローラーで探すときは、この場所を見てください
- データフォルダーを消すときは、デスクトップアプリを終了してから、エクスプローラーのアドレス欄に `%LOCALAPPDATA%\Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local` を貼り付けて開き、NoteDock のフォルダーを削除します
- エディターで削除したノートは、ノートのフォルダーのすぐ下にある `.trash` というフォルダーに移ります。中のフォルダー構成は、元のフォルダーと同じです。戻すときは、エクスプローラーでそのノートを元の場所に移します。`.trash` の中身は自動では消えないので、要らなくなったら自分で削除してください。Windows のごみ箱を使わないのは、ファイルが大きいときなどに、確認なしで完全に消してしまう場合があるからです
- ハッシュ値の計算には、Windows に標準で入っている `certutil.exe` を使います。ウイルス対策ソフトや会社の設定でこのコマンドがブロックされていると、「This computer can't compute file checksums」と出ます
- トークンを書いた `server.json` は、あなたのユーザーフォルダーの中に置くことで守っています

作者が Windows で試したことは次のとおりです。

- Windows 11（ARM64）で、デスクトップアプリから実際に使いました。Apple シリコンの Mac の Parallels Desktop で動かしている Windows です
- x64 用のサーバーの実行ファイルは、この ARM64 の Windows の上で、x64 をまねて動かす仕組み（エミュレーション）を使って動作確認しました
- 0.1.0 では、この Windows 11 で SmartScreen の警告は出ず、Windows Defender もブロックしませんでした。Defender のスキャンを続けているあいだに10回保存し、10回とも保存できました。このときは管理者のユーザーで試し、Smart App Control はオフでした
- 「更新のしかた」に記録した更新では、更新が Windows のデスクトップアプリに反映されるまで約7分かかりました
- 同じ更新で、デスクトップアプリの「Customize」→「Plugins」で Notedock を開いたままにしていたところ、更新が反映されたあとも、古いバージョン番号が出ていました。開き直せば番号が変わるのかは、確かめていません
- 同じ更新で、デスクトップアプリの「New」から開いたチャットで「Open note」を押したところ、1回で切り替わりました
- 同じ更新で、古いバージョンで始めたチャットを開いたまま、3分ほど様子を見ました。サーバーが二重に起動することも、止まって再起動することもありませんでした。ただ、そのチャットのブラウザパネルには、エディターのタブが残っていませんでした。いつからそうだったのか、更新が原因かどうかは分かっていません
- 0.1.20 で直したことは、公開の前にこの Windows 11 で確かめました。使った Claude アプリは 20.3155.1.0 です。「Open note」を10回押すと10回ともブラウザパネルが出て、空白のあるパスや、行番号の付いたパスのリンクにも「NoteDock」が出ました。ほかの直しは、同じ Windows の Chrome で確かめています。ただし、表の列の幅の計算にはそのあとでもう一度手を入れたので、今の計算を確かめたのは Mac の Chrome だけです

まだ試していないことは次のとおりです。

- x64 の Windows パソコン。バージョンごとに GitHub Actions でだけ確認しています
- Smart App Control がオンのときと、管理者でないユーザーで使うとき

## 開発する人へ

| フォルダー | 中身 |
|---|---|
| `app/` | エディター（サーバーと画面）。`app/public` はビルド済みの画面のファイル |
| `mod/` | プラグイン本体 |
| `.claude-plugin/marketplace.json` | マーケットプレイスの一覧 |
| `.github/workflows/` | 自動テストとリリース |

```sh
cd app
npm ci
npm test
npm run test:tz   # タイムゾーンを変えて日付のテストを流す
npm run build   # app/public を作り直す。コミットしてある app/public と同じになるはず
```

- 自動テスト（`ci.yml`）は、push と pull request の両方で動くので、同じ変更で2回動くことがあります
- `ci.yml` のテストは Mac で動かしています。Windows 用のサーバーの実行ファイルを GitHub Actions の Windows で動作確認するのは、リリースのとき（`release-server.yml`）だけです
- `ci.yml` の `polaris` は、公開中の最新の Polaris Planner をダウンロードして、NoteDock に取り込んだものと同じかを確かめます。週に1回も動きます。Polaris Planner が変わると、関係のない変更でも、この確認が失敗します。`app` と `mod` の確認には影響しません
- サーバーの実行ファイルは、Deno（2.9.8）でビルドしています。ビルドするのは `release-server.yml` です

### リリースの順番

サーバーの Releases を公開する前に、`release.ts` を `main` にマージしないでください。マージすると、更新した利用者のダウンロードが失敗します。

1. サーバーの修正を `main` にマージする
2. サーバーのタグを付けて、`release-server.yml` を動かす
3. サーバーの Releases を公開する
4. `release.ts` と `plugin.json` を `main` にマージし、プラグイン本体（`mod/`）のタグを付ける。`mod/hooks` の修正も、このときにマージする

`mod/` を変えるときは、別のブランチで `ci.yml` の `app` と `mod` が通ってから `main` にマージします。`mod` は、次の3つを確かめます。

- `release.ts` と `plugin.json` のバージョンが同じか
- `BASE_URL` が `server-v<VERSION>/` で終わっているか
- サーバーの Releases の `SHA256SUMS` と `release.ts` のハッシュ値が合っているか

## ライセンス

NoteDock は MIT ライセンスです（[LICENSE](LICENSE)）。

取り込んでいる外部ライブラリのライセンスは、[THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES) にまとめています。サーバーの実行ファイルに入っている Deno のライセンス文も、THIRD_PARTY_LICENSES の最後と [app/scripts/licenses/deno.txt](app/scripts/licenses/deno.txt) にあります。画面のボタンのアイコンは Lucide（ISC ライセンス。Feather 由来のアイコンは MIT ライセンス）の SVG を写したもので、そのライセンス文も、THIRD_PARTY_LICENSES と [app/scripts/licenses/lucide.txt](app/scripts/licenses/lucide.txt) にあります。Polaris Planner と連動するときの計算は、Polaris Planner（MIT ライセンス）から取り込んだものです。そのライセンス文も、THIRD_PARTY_LICENSES と [app/scripts/licenses/polaris-planner.txt](app/scripts/licenses/polaris-planner.txt) にあります。

ただし、Deno の中に入っている外部ライブラリ（V8 など）のライセンスは、THIRD_PARTY_LICENSES には入っていません。それらは Deno の配布元（[denoland/deno](https://github.com/denoland/deno)）で確認してください。
