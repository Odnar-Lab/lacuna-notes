<p align="center"><img src="docs/logo.png" alt="" width="128"></p>

<h1 align="center">Lacuna Notes</h1>

<p align="center"><b>Deine Notizen. Deine Dateien.</b><br>Aufgeräumt schreiben, verlinken und planen, in einem Ordner auf deinem Rechner.</p>

<p align="center"><a href="README.md">English</a> · <b>Deutsch</b></p>

<p align="center">
<a href="https://github.com/Odnar-Lab/lacuna-notes/releases/latest"><b>Herunterladen</b></a> ·
<a href="https://odnar-lab.github.io/lacuna-notes/"><b>Projektseite</b></a> ·
<a href="https://odnar-lab.github.io/lacuna-notes/LacunaNotes-Handbuch.html"><b>Handbuch</b></a>
</p>

![Eine Seite mit Links, Aufgaben und Tabelle](docs/editor.jpg)

## Das steckt drin

| | |
|---|---|
| **Seiten und Links** | Mit `[[Name]]` verknüpfen. Beim Umbenennen ziehen die Links mit. |
| **Aufgaben** | Ordner, Termine und Größen, alles in einer Liste. |
| **Board** | Karten, Spalten und Verbindungen, mit der geschätzten Zeit am Ende jeder Kette. |
| **Export und Import** | Hinaus nach Word, LibreOffice und PDF. Herein aus Obsidian, Joplin, Word, LibreOffice und HTML. |
| **Deins** | Einfache Markdown-Dateien. Kein Konto, keine Cloud-Pflicht, keine Zusatzpakete. |

![Ein Board mit drei Spalten und verbundenen Karten](docs/board.jpg)

## Loslegen

Du brauchst [Python](https://www.python.org/downloads/) ab Version 3.10. Lade die [neueste Version](https://github.com/Odnar-Lab/lacuna-notes/releases/latest) herunter, entpacke sie und starte:

| System | Start |
|---|---|
| Windows | `Lacuna-Notes.pyw` doppelt anklicken |
| macOS | `start.command` doppelt anklicken |
| Linux | `sh start.sh` |

Lacuna Notes entsteht unter Windows. macOS und Linux sind noch nicht ausprobiert.

## Zusammen mit Lacuna Agent

Gib [Lacuna Agent](https://github.com/Odnar-Lab/lacuna-agent) deinen Notizbuch-Ordner als freigegebenen Ordner. Ein lokales KI-Modell kann dann deine Seiten lesen und schreiben.

## Gut zu wissen

- Es ist ein kleines Projekt. Halte von wichtigen Notizen eine Sicherung.
- Tests: `python -m unittest discover -s tests`
- Lizenz: [MIT](LICENSE). Enthält [marked](https://github.com/markedjs/marked) und [DOMPurify](https://github.com/cure53/DOMPurify), siehe [Fremdcode](THIRD-PARTY.md).
