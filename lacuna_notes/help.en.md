# Lacuna Notes – Manual

## What it is

Lacuna Notes is a wiki notebook: linked pages, a calendar, tasks and a simple board. Everything is stored as text files (Markdown) in a folder on your computer. The program goes online only when you click *Check for updates* or a web link.

## Starting

You need Python 3.10 or newer. On Windows double-click `Lacuna-Notes.pyw`, on macOS `start.command`, on Linux run `start.sh`. `python3 -m lacuna_notes` works everywhere. It opens in Chrome or Chromium as a window without an address bar, otherwise in your default browser. The program ends by itself about ten minutes after you close the window.

On first start the notebook `Documents/Lacuna Notes` is created.

## The window

- **Left:** four tabs – *Pages*, *Calendar*, *Tags* and *Tasks*. Search sits above them.
- **Middle:** the page with its toolbar.
- **Right:** backlinks, links, outline and the file.
- **Top left:** the notebook name – switch, create, import.
- **Menu “⋯”** at the top right: rename, move, export, templates, manual, delete.

## Writing

Click into the text and type. Saving is automatic. You can pick a function first and then type, or select text and then pick the function.

- **Bold, italic, strikethrough, headings, lists** are in the toolbar.
- **Tables:** grid symbol in the toolbar. Click a cell and type. `Tab` next cell, `Enter` next row; `Enter` on an empty last row leaves the table.
- **Empty lines:** press `Enter` in an empty line. Backspace removes them again.
- **Colours:** select text, then pick the text colour or marker next to *H3*.
- **Comment:** click the spot and press the speech bubble on the right. The comment appears at the end of the page. To delete it remove that line and the number in the text.
- **Source:** `Ctrl+E` shows the Markdown.

## Pages

- **New:** the *New page* button or `Ctrl+N`. Right-click a page to add a subpage.
- **Open:** `Ctrl+P` and type the name.
- **Collapse or expand all:** right-click in the left sidebar. This works for pages and task folders.
- **Rename and move:** right-click or `F2`. Links follow.
- **Templates:** pages below *Vorlagen* are patterns. *New page from template* (`Ctrl+Shift+T`) makes a copy.
- **Quick note:** in the menu “⋯”. Entries go to the inbox at the bottom left, to be filed later.

## Links

- **To a page:** select text and press `[[ ]]` (`Ctrl+L`), or type `[[` and pick a suggestion. If the page does not exist, a click creates it.
- **To the web:** select text, press the chain button (`Ctrl+K`) and paste the address. Hovering shows the target. It opens in your default browser.
- Mail addresses stay plain text.

## Tags

Write `#word` in the text. All tags are listed in the *Tags* tab; click one to see its pages.

## Tasks

- **New:** the *Task* button or `Ctrl+Space`. If you select only part of a line, that text becomes a task of its own below.
- **Tick off:** click the box.
- **Folders:** in the *Tasks* tab press *New folder* and type tasks below it. Click the folder name to collapse it; right-click to open it as a page.
- **Move:** drag a task onto a folder, or right-click and pick one. It stays on its page and also shows in the folder (note `[o: folder]`). *Remove from folder* is in the right-click menu. Tasks created inside a folder move.
- **Size:** *+ Size* or right-click: klein = small (1–2 h), mittel = medium (4 h), groß = large (8–16 h).
- **Date:** *+ Date* or the calendar button (`Ctrl+J`): today, tomorrow, in one week or a day from the calendar.

The file contains:

| Notation | Meaning |
|---|---|
| `- [ ] text` | open task |
| `- [x] text` | done task |
| `[d: 2026-12-24]` | due date |
| `[t: 2026-12-24]` | calendar date |
| `[r: 2w]` | repeats (`1d`, `2w`, `1m`, `1y`) |
| `[g: klein]`, `[g: mittel]`, `[g: groß]` | size |
| `[o: folder]` | shown in that task folder |

Keywords of the file format are German.

## Board

The *Board* button at the top right. A board holds cards, columns and connections.

- **New card:** double-click an empty spot or inside a column.
- **New column:** the *Column* button.
- **Rename:** double-click, the pencil ✎ or `F2`.
- **Move:** drag a card or column. The column says *with cards* or *without cards*, click to switch. `Shift` reverses it once.
- **Resize:** drag the bottom right corner.
- **Colour:** click a card or column, then *Colour*.
- **Connect:** drag a green dot onto another card. Or click one card, then `Shift`-click the second.
- **Remove a connection:** click the line and press the red ✕.
- **Totals:** the estimated time is shown at the end of each chain. Click a line and press the yellow bar to split the total there.
- **Fetch tasks:** *Add task* puts open tasks on the board. Ticking the box ticks it in the note too.
- **Save as task:** on a free card the box symbol saves it as a task.
- **Delete:** click and press `Del`. The task in the note is kept.
- **Delete board:** the *Delete board* button. The file moves to `.lacuna-notes-trash/boards`.

If a card contains `[[Page]]`, the arrow opens that page.

## Search

`Ctrl+Shift+F` searches everything.

| Input | finds |
|---|---|
| `#tag` | pages with that tag |
| `-word` | nothing containing that word |
| `hat:offen` | open tasks |
| `datum:woche` | dated this week |
| `in:Projects` | only below “Projects” |
| `geändert:7t` | changed within 7 days |

## Keyboard shortcuts

On a Mac use `Cmd` instead of `Ctrl`.

| Key | Action |
|---|---|
| `Ctrl+N` | new page |
| `Ctrl+Shift+N` | new subpage |
| `Ctrl+P` | find and open a page |
| `Ctrl+Shift+P` | find a command |
| `Ctrl+Shift+F` | search everything |
| `Ctrl+S` | save now |
| `Ctrl+E` | show or hide source |
| `Ctrl+J` | insert date |
| `Ctrl+L` | link to a page |
| `Ctrl+K` | link to the web |
| `Ctrl+B` | bold |
| `Ctrl+I` | italic |
| `Ctrl+Shift+X` | strikethrough |
| `Ctrl+Space` | create or tick a task |
| `Ctrl+Shift+T` | new page from template |
| `Ctrl+Shift+H` | version history |
| `Ctrl+Shift+B` | show or hide right panel |
| `Alt+←`, `Alt+→` | back, forward |
| `F1` | manual |
| `F2` | rename |
| `F5` | reload the window |
| `Tab`, `Shift+Tab` | indent or outdent a list item |
| `[[` | link a page with suggestions |
| `Del` | delete on the board or in the page tree |
| `Esc` | close input or window |

## Export

Menu “⋯” → *Export everything*:

- **Word (.docx)** and **LibreOffice (.odt):** the whole notebook in one file.
- **PDF:** in the print view choose *Print* and “Save as PDF”.

Templates are not exported. Extra empty lines do not appear in exports.

## Import

Click the notebook name → *Import notes*.

- Markdown folder or ZIP (Obsidian, Joplin as “MD - Markdown”)
- Word, LibreOffice, HTML and text
- split one document into pages by its headings

Headings, bold, italic, lists, tables, links, images, colours, footnotes, comments, text boxes and drawings are imported. Fonts are not.

- **Footnotes and comments** appear as `[^1]` and `[^k1]` in the text and at the end of the page. Export turns them into real ones again.
- **Text boxes** become quote blocks.
- **Drawings** become pictures. This needs LibreOffice, otherwise only their text is kept. Charts and SmartArt are not imported.

## Backup, trash, sync

- Deleted pages go to the trash at the bottom left.
- Earlier versions are in the version history (`Ctrl+Shift+H`).
- A backup is a copy of the folder.
- If the folder lives in OneDrive, Google Drive, Nextcloud or Dropbox, that service synchronises it. If two devices change the same page, the program asks which version to keep.

## With Lacuna Agent

Add the notebook folder to Lacuna Agent under the additional shared folders. Your local model can then read and write the pages. Lacuna Notes shows changes after a few seconds.

## Settings

Light or dark, accent colour, font size, language (German or English) and editor font. **Check for updates** asks api.github.com only when you click and installs nothing.

## Protection against foreign content

- A click opens harmless files only (images, PDF, text, Office without macros, audio, video). For anything else the folder is shown.
- Only web addresses with `http` or `https` are opened, and hovering shows the target.
- Collection folders such as *Documents*, *Desktop* or *Downloads* cannot be a notebook. Use a subfolder.
- Pictures in rare formats are not imported, and very large sources are refused.
