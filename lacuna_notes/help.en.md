# Lacuna Notes – Manual

## What it is

Lacuna Notes is a wiki notebook: linked pages, a calendar, tasks and a simple board. Everything is stored as files in a folder on your computer. The program sends nothing to the internet.

## Starting

You need Python 3.10 or newer. On Windows, double-click `Lacuna-Notes.pyw`. The window opens in Edge or Chrome without an address bar, otherwise in your default browser. The program ends by itself about ten minutes after you close the window.

On first start the notebook `Documents/Lacuna Notes` is created.

## Pages and links

- `Ctrl+N` creates a page, `Ctrl+P` opens one.
- `[[Page name]]` links a page. If it does not exist, a click creates it.
- `Projects:Alpha` is the page “Alpha” below “Projects”.
- Links follow when you rename or move a page.
- `Ctrl+E` shows the Markdown source.

## Tasks and calendar

- `- [ ] text` is a task.
- `[d: 2026-12-24]` sets the due date, `[r: 2w]` repeats it.
- `[t: 2026-12-24]` puts a date into the calendar.

The keywords of the file format are German (`[r: wöchentlich]`, search filters such as `hat:offen`). The short forms `1d`, `2w`, `1m`, `1y` work everywhere.

## Search

`Ctrl+Shift+F` searches everything. `#tag` finds tags, `-word` excludes. Filters: `hat:offen` (open tasks), `datum:woche` (dated this week), `in:Projects`, `geändert:7t` (changed within 7 days).

## Board

Menu “⋯” → *Board*. Double-click creates a card. Drag the green dot onto another card to connect them. *Scrum columns* adds three columns. `Del` removes the selected card or line. If a card contains `[[Page]]`, the arrow opens that page.

## Export

Menu “⋯” → *Export everything*: Word (.docx), LibreOffice (.odt) or PDF via the print view. Templates are not exported.

## Import

Click the notebook name at the top left → *Import notes*: Markdown folders or ZIP (Obsidian, Joplin), Word, LibreOffice, HTML, text, or split one document by its headings.

Headings, bold, italic, lists, tables, links and images are imported. Footnotes, comments, text boxes, drawings, colours and fonts are not.

## Sync

Put the notebook into a folder that OneDrive, Google Drive, Nextcloud or Dropbox synchronises. If two devices change the same page, the program asks which version to keep.

## With Lacuna Agent

Add the notebook folder to Lacuna Agent under the additional shared folders. Your local model can then read and write the pages.
