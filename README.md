<p align="center"><img src="docs/logo.png" alt="" width="128"></p>

<h1 align="center">Lacuna Notes</h1>

<p align="center"><b>Your notes. Your files.</b><br>Write, link and plan without clutter, in a folder on your own computer.</p>

<p align="center"><b>English</b> · <a href="README.de.md">Deutsch</a></p>

<p align="center">
<a href="https://github.com/Odnar-Lab/lacuna-notes/releases/latest"><b>Download</b></a> ·
<a href="https://odnar-lab.github.io/lacuna-notes/"><b>Website</b></a> ·
<a href="https://odnar-lab.github.io/lacuna-notes/LacunaNotes-Manual.html"><b>Manual</b></a>
</p>

![A page with links, tasks and a table](docs/editor.jpg)

## What you get

| | |
|---|---|
| **Pages and links** | Connect pages with `[[name]]`. Links follow when you rename. |
| **Tasks** | Folders, dates and sizes, all in one list. |
| **Board** | Cards, columns and connections, with the estimated time at the end of each chain. |
| **Export and import** | Word, LibreOffice and PDF out. Obsidian, Joplin, Word, LibreOffice and HTML in. |
| **Yours** | Plain Markdown files. No account, no cloud requirement, no third-party packages to install. |

![A board with three columns and connected cards](docs/board.jpg)

## Start

You need [Python](https://www.python.org/downloads/) 3.10 or newer. Download the [latest release](https://github.com/Odnar-Lab/lacuna-notes/releases/latest), unpack it and start:

| System | Start |
|---|---|
| Windows | double-click `Lacuna-Notes.pyw` |
| macOS | double-click `start.command` |
| Linux | `sh start.sh` |

Lacuna Notes is developed on Windows. macOS and Linux are untried so far.

## Together with Lacuna Agent

Add your notebook folder to [Lacuna Agent](https://github.com/Odnar-Lab/lacuna-agent) as a shared folder. A local AI model can then read and write your pages.

## Good to know

- It is a small project. Keep a backup of important notes.
- Tests: `python -m unittest discover -s tests`
- License: [MIT](LICENSE). Includes [marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify), see [third-party code](THIRD-PARTY.md).
