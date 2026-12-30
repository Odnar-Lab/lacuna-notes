# Lacuna Notes – Handbuch

## Was es ist

Lacuna Notes ist ein Wiki-Notizbuch: verlinkte Seiten, Kalender, Aufgaben und ein einfaches Board. Alles liegt als Dateien in einem Ordner auf deinem Rechner. Das Programm sendet nichts ins Netz.

## Starten

Voraussetzung ist Python ab Version 3.10. Unter Windows genügt ein Doppelklick auf `Lacuna-Notes.pyw`. Das Fenster öffnet sich in Edge oder Chrome ohne Adresszeile, sonst im Standardbrowser. Etwa zehn Minuten nach dem Schließen beendet sich das Programm von selbst.

Beim ersten Start entsteht das Notizbuch `Dokumente/Lacuna Notes`.

## Seiten und Links

- `Strg+N` legt eine Seite an, `Strg+P` öffnet eine.
- `[[Seitenname]]` verlinkt eine Seite. Fehlt sie, legt ein Klick sie an.
- `Projekte:Alpha` ist die Seite „Alpha“ unter „Projekte“.
- Beim Umbenennen und Verschieben passen sich die Links an.
- `Strg+E` zeigt den Quelltext (Markdown).

## Aufgaben und Kalender

- `- [ ] Text` ist eine Aufgabe.
- `[d: 2026-12-24]` setzt das Fälligkeitsdatum, `[r: wöchentlich]` wiederholt sie.
- `[t: 24.12.2026]` setzt einen Termin in den Kalender.

## Suchen

`Strg+Umschalt+F` durchsucht alles. `#tag` sucht nach Tags, `-wort` schließt aus. Filter: `hat:offen`, `datum:woche`, `in:Projekte`, `geändert:7t`.

## Board

Menü „⋯“ → *Board*. Ein Doppelklick erzeugt eine Karte. Den grünen Punkt auf eine andere Karte ziehen verbindet beide. *Scrum-Spalten* legt „Offen“, „In Arbeit“ und „Fertig“ an. `Entf` löscht die markierte Karte oder Verbindung. Steht `[[Seite]]` auf einer Karte, öffnet der Pfeil die Seite.

## Export

Menü „⋯“ → *Alles exportieren*:

- **Word (.docx)** und **LibreOffice (.odt):** das ganze Notizbuch in einer Datei.
- **PDF:** Die Druckansicht öffnet sich. Dort *Drucken* und „Als PDF speichern“ wählen.

Vorlagen werden nicht exportiert.

## Import

Links oben auf den Namen des Notizbuchs → *Notizen importieren*.

- Markdown-Ordner oder ZIP (Obsidian, Joplin als „MD - Markdown“)
- Word, LibreOffice, HTML und Text
- ein Dokument nach Überschriften in Seiten aufteilen

Übernommen werden Überschriften, Fett, Kursiv, Listen, Tabellen, Links und Bilder. Fußnoten, Kommentare, Textfelder, Zeichnungen, Farben und Schriftarten werden nicht übernommen.

## Synchronisieren

Lege das Notizbuch in einen Ordner, den OneDrive, Google Drive, Nextcloud oder Dropbox abgleicht. Ändern zwei Geräte dieselbe Seite, fragt das Programm, welche Version gilt.

## Sicherung und Papierkorb

Gelöschte Seiten landen im Papierkorb des Notizbuchs. Frühere Stände zeigt der Versionsverlauf (`Strg+Umschalt+H`). Eine vollständige Sicherung ist eine Kopie des Ordners.

## Zusammen mit Lacuna Agent

Trage in Lacuna Agent den Notizbuch-Ordner unter *Weitere freigegebene Ordner* ein. Dann kann dein lokales Modell die Seiten lesen und schreiben. Lacuna Notes zeigt Änderungen nach wenigen Sekunden.
