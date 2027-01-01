<p align="center"><img src="docs/banner-en.png" alt="" width="420"></p>

<h1 align="center">Lacuna Notes</h1>

<p align="center"><b>Your notes. Your files.</b><br>Write, link and plan without clutter, in a folder on your own computer.</p>

<p align="center"><b>English</b> · <a href="README.de.md">Deutsch</a></p>

<p align="center">
<a href="https://github.com/Odnar-Lab/lacuna-notes/releases/latest"><b>Download</b></a> ·
<a href="https://odnar-lab.github.io/lacuna-notes/"><b>Website</b></a> ·
<a href="https://odnar-lab.github.io/lacuna-notes/LacunaNotes-Manual.html"><b>Manual</b></a>
</p>

![A page with links, tasks and a table](docs/editor.jpg)

## What is it for?

An idea on a scrap of paper, the shopping list on your phone, the plan in a file called `final_v2.docx`: Lacuna Notes brings that together. It is a notebook for people who plan things, whether that is a thesis, a club event, a renovation or the next week at work. You write pages, connect them, tick off tasks and see what is due.

There is no account and no server. A notebook is an ordinary folder, a page is an ordinary text file in it. You can read your notes with any editor, even without this program.

## What you can do

### Write
The page looks finished while you write. Click a paragraph to change it, click elsewhere and it is formatted again. Headings, lists, quotes, colours, highlighting, comments, pictures and attachments are one click away. **Tables are edited as a grid**: click a cell and type, `Tab` moves on. A source view (`Ctrl+E`) shows the plain Markdown.

### Connect
Type `[[` and pick a page. Links to pages that do not exist yet create them on click, renaming a page updates the links and every page shows who links to it. Subpages give you a tree, `#tags` cut across it.

### Plan
Any line can become a task. All tasks from all pages meet in one list, sorted by date or by page. You can file them into folders while they stay on their page, give them a size (1–2 h, 4 h, 8–16 h), a due date or a repeat rule. The calendar shows due tasks and dates from your text.

![The tasks tab](docs/manual/en-tasks.jpg)

### See the whole project
On the board you arrange cards in columns and connect them: first this, then that. At the end of each chain you see the total effort and the longest path. A card can be a real task: tick it on the board and it is done in the note.

![A board with three columns and connected cards](docs/board.jpg)

### Find it again
`Ctrl+P` jumps to a page. The search looks through everything and understands filters such as `hat:offen` (open tasks), `datum:woche` (dates this week) or `-word` to exclude. The filter words are German.

### Keep it safe
Earlier versions of each page are kept and can be compared and restored. Deleted pages go to a trash folder first. To use a second computer, put the notebook into a folder that OneDrive, Nextcloud, Dropbox or Google Drive syncs.

### Move in and out
Import from Markdown folders (Obsidian, Joplin export), Word, LibreOffice, HTML and text. Export the whole notebook to Word, LibreOffice or PDF. Your originals are only read.

Templates, a quick-capture inbox, keyboard shortcuts, light and dark theme and a German or English interface are included. The [manual](https://odnar-lab.github.io/lacuna-notes/LacunaNotes-Manual.html) walks through all of it with one example project.

## Privacy and limits

- The program goes online only when you click *Check for updates* or a web link.
- The interface is reachable only on your own computer and protected by a secret key.
- **Notes are not encrypted.** Do not store passwords in them.
- No mobile app, no sync service of its own and no live editing with others.

## Start

You need [Python](https://www.python.org/downloads/) 3.10 or newer. Download the [latest release](https://github.com/Odnar-Lab/lacuna-notes/releases/latest), unpack it and **double-click once**:

| System | Install | Afterwards |
|---|---|---|
| Windows | `Installieren.cmd` | “Lacuna Notes” in the start menu and on the desktop |
| macOS | `Installieren.command` | app in your Applications folder and on the desktop |
| Linux | `sh installieren.sh` | entry in the application menu and on the desktop |

The program stays in the unpacked folder, so put it where it may stay. To try it without shortcuts, start `start.cmd`, `start.command` or `start.sh`.

Lacuna Notes is developed on Windows. macOS and Linux are untried so far.

## Even better with Lacuna Agent

An AI helper that runs on your own computer, with no account and no cloud. By default it asks before it changes anything. Share your notes folder with it and it summarises pages, creates tasks and puts your project in order.

This is how easy it is (Lacuna Agent 0.6.3 or newer):

1. Create a notebook in Lacuna Notes.
2. In Lacuna Agent, open “Agents” on the left, choose an agent and click “Share” next to the notebook.
3. Tell it in the chat what to do, for example: “Structure the notebook and create tasks and a board.”

[Project page](https://odnar-lab.github.io/lacuna-agent/en.html) · [GitHub](https://github.com/Odnar-Lab/lacuna-agent)

## Also new: Lacuna PDF

Read, comment, sign, redact and arrange PDFs in a window of its own, on your computer. Free and without an account. An early version for Windows, with a German interface.

[GitHub](https://github.com/Odnar-Lab/lacuna-pdf)

## Good to know

- It is a small project. Keep a backup of important notes.
- Tests: `python -m unittest discover -s tests`
- License: [MIT](LICENSE). Includes [marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify), see [third-party code](THIRD-PARTY.md).
