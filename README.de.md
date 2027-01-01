<p align="center"><img src="docs/banner-de.png" alt="" width="420"></p>

<h1 align="center">Lacuna Notes</h1>

<p align="center"><b>Deine Notizen. Deine Dateien.</b><br>Aufgeräumt schreiben, verlinken und planen, in einem Ordner auf deinem Rechner.</p>

<p align="center"><a href="README.md">English</a> · <b>Deutsch</b></p>

<p align="center">
<a href="https://github.com/Odnar-Lab/lacuna-notes/releases/latest"><b>Herunterladen</b></a> ·
<a href="https://odnar-lab.github.io/lacuna-notes/"><b>Projektseite</b></a> ·
<a href="https://odnar-lab.github.io/lacuna-notes/LacunaNotes-Handbuch.html"><b>Handbuch</b></a>
</p>

![Eine Seite mit Links, Aufgaben und Tabelle](docs/editor.jpg)

## Wofür ist das gut?

Eine Idee auf einem Zettel, die Einkaufsliste im Handy, der Plan in einer Datei namens `final_v2.docx`: Lacuna Notes führt das zusammen. Es ist ein Notizbuch für Leute, die etwas planen, ob Abschlussarbeit, Vereinsfest, Umbau oder die nächste Arbeitswoche. Du schreibst Seiten, verbindest sie, hakst Aufgaben ab und siehst, was ansteht.

Es gibt kein Konto und keinen Server. Ein Notizbuch ist ein gewöhnlicher Ordner, eine Seite eine gewöhnliche Textdatei darin. Du kannst deine Notizen mit jedem Editor lesen, auch ohne dieses Programm.

## Was du damit machst

### Schreiben
Die Seite sieht beim Schreiben schon fertig aus. Ein Klick auf einen Absatz macht ihn änderbar, ein Klick daneben gestaltet ihn wieder. Überschriften, Listen, Zitate, Farben, Markierungen, Kommentare, Bilder und Anhänge sind einen Klick entfernt. **Tabellen bearbeitest du als Raster**: in die Zelle klicken und tippen, `Tab` springt weiter. Die Quelltextansicht (`Strg+E`) zeigt das reine Markdown.

### Verbinden
Tippe `[[` und wähle eine Seite. Links auf Seiten, die es noch nicht gibt, legen sie beim Klick an. Beim Umbenennen ziehen die Links mit und jede Seite zeigt, wer auf sie verweist. Unterseiten ergeben einen Baum, `#Tags` verbinden quer dazu.

### Planen
Jede Zeile kann eine Aufgabe werden. Alle Aufgaben aus allen Seiten treffen sich in einer Liste, nach Datum oder nach Seite. Du sortierst sie in Ordner ein, während sie auf ihrer Seite bleiben, und gibst ihnen Größe (1–2 h, 4 h, 8–16 h), Termin oder Wiederholung. Der Kalender zeigt fällige Aufgaben und Termine aus deinem Text.

![Der Reiter Aufgaben](docs/manual/de-tasks.jpg)

### Das ganze Vorhaben sehen
Auf dem Board ordnest du Karten in Spalten an und verbindest sie: erst das eine, dann das andere. Am Ende jeder Kette stehen der gesamte Aufwand und der längste Weg. Eine Karte kann eine echte Aufgabe sein: Hakst du sie auf dem Board ab, ist sie auch in der Notiz erledigt.

![Ein Board mit drei Spalten und verbundenen Karten](docs/board.jpg)

### Wiederfinden
`Strg+P` springt zu einer Seite. Die Suche durchsucht alles und versteht Filter wie `hat:offen` (offene Aufgaben), `datum:woche` (Termine dieser Woche) oder `-wort` zum Ausschließen.

### Nichts verlieren
Frühere Stände jeder Seite bleiben erhalten und lassen sich vergleichen und zurückholen. Gelöschte Seiten landen zuerst im Papierkorb. Für einen zweiten Rechner legst du das Notizbuch in einen Ordner, den OneDrive, Nextcloud, Dropbox oder Google Drive abgleicht.

### Umziehen
Import aus Markdown-Ordnern (Obsidian, Joplin-Export), Word, LibreOffice, HTML und Text. Export des ganzen Notizbuchs nach Word, LibreOffice oder PDF. Deine Originale werden nur gelesen.

Dazu kommen Vorlagen, eine Inbox für schnelle Notizen, Tastenkürzel, helles und dunkles Design sowie eine deutsche oder englische Oberfläche. Das [Handbuch](https://odnar-lab.github.io/lacuna-notes/LacunaNotes-Handbuch.html) führt an einem Beispielprojekt durch alles.

## Datenschutz und Grenzen

- Ins Netz geht das Programm nur, wenn du auf *Nach Updates suchen* oder auf einen Internetlink klickst.
- Die Oberfläche ist nur auf deinem Rechner erreichbar und durch einen geheimen Schlüssel geschützt.
- **Die Notizen sind nicht verschlüsselt.** Speichere darin keine Passwörter.
- Keine Handy-App, kein eigener Abgleichdienst und kein gleichzeitiges Bearbeiten mit anderen.

## Loslegen

Du brauchst [Python](https://www.python.org/downloads/) ab Version 3.10. Lade die [neueste Version](https://github.com/Odnar-Lab/lacuna-notes/releases/latest) herunter, entpacke sie und **klicke einmal doppelt**:

| System | Installieren | Danach |
|---|---|---|
| Windows | `Installieren.cmd` | „Lacuna Notes“ im Startmenü und auf dem Desktop |
| macOS | `Installieren.command` | App in deinem Programme-Ordner und auf dem Schreibtisch |
| Linux | `sh installieren.sh` | Eintrag im Anwendungsmenü und auf dem Schreibtisch |

Das Programm bleibt im entpackten Ordner, leg ihn also dorthin, wo er bleiben darf. Zum Ausprobieren ohne Verknüpfungen startest du `start.cmd`, `start.command` oder `start.sh`.

Lacuna Notes entsteht unter Windows. macOS und Linux sind noch nicht ausprobiert.

## Noch besser mit Lacuna Agent

Ein KI-Helfer, der auf deinem eigenen Rechner läuft, ohne Konto und ohne Cloud. In der Voreinstellung fragt er, bevor er etwas ändert. Gib ihm deinen Notizordner frei und er fasst Seiten zusammen, legt Aufgaben an und ordnet dein Vorhaben.

So leicht geht es (ab Lacuna Agent 0.6.3):

1. Lege in Lacuna Notes ein Notizbuch an.
2. Öffne in Lacuna Agent links „Agenten“, wähle einen Agenten und klicke beim Notizbuch auf „Freigeben“.
3. Schreib ihm im Chat, was er tun soll, zum Beispiel: „Strukturiere das Notizbuch und erstelle Aufgaben und ein Board.“

[Projektseite](https://odnar-lab.github.io/lacuna-agent/) · [GitHub](https://github.com/Odnar-Lab/lacuna-agent)

## Auch neu: Lacuna PDF

PDFs lesen, kommentieren, unterschreiben, schwärzen und Seiten ordnen, in einem eigenen Fenster auf deinem Rechner. Kostenlos und ohne Konto. Eine frühe Version für Windows.

[GitHub](https://github.com/Odnar-Lab/lacuna-pdf)

## Gut zu wissen

- Es ist ein kleines Projekt. Halte von wichtigen Notizen eine Sicherung.
- Tests: `python -m unittest discover -s tests`
- Lizenz: [MIT](LICENSE). Enthält [marked](https://github.com/markedjs/marked) und [DOMPurify](https://github.com/cure53/DOMPurify), siehe [Fremdcode](THIRD-PARTY.md).
