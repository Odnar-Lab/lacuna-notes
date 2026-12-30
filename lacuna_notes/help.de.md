# Lacuna Notes – Handbuch

## Was es ist

Lacuna Notes ist ein Wiki-Notizbuch: verlinkte Seiten, Kalender, Aufgaben und ein einfaches Board. Alles liegt als Textdateien (Markdown) in einem Ordner auf deinem Rechner. Ins Netz geht das Programm nur, wenn du auf *Nach Updates suchen* oder auf einen Internetlink klickst.

## Starten

Du brauchst Python ab Version 3.10. Starte unter Windows `Lacuna-Notes.pyw` per Doppelklick, unter macOS `start.command` und unter Linux `start.sh`. Überall geht auch `python3 -m lacuna_notes`. Es öffnet sich in Chrome oder Chromium als eigenes Fenster ohne Adresszeile, sonst in deinem Standardbrowser. Etwa zehn Minuten nach dem Schließen beendet sich das Programm von selbst.

Beim ersten Start entsteht das Notizbuch `Dokumente/Lacuna Notes`.

## Das Fenster

- **Links** vier Reiter: *Seiten*, *Kalender*, *Tags* und *Aufgaben*. Darüber die Suche.
- **In der Mitte** die Seite mit der Werkzeugleiste.
- **Rechts** Verweise auf diese Seite, Links, Gliederung und die Datei.
- **Oben links** der Name des Notizbuchs: wechseln, neu anlegen, importieren.
- **Menü „⋯“** oben rechts: Umbenennen, Verschieben, Export, Vorlagen, Handbuch, Löschen.

## Schreiben

Klicke in den Text und schreibe los. Gespeichert wird von selbst. Du kannst zuerst eine Funktion wählen und dann schreiben oder Text markieren und dann die Funktion wählen.

- **Fett, Kursiv, Durchgestrichen, Überschriften, Listen** stehen in der Werkzeugleiste.
- **Tabellen:** Gittersymbol in der Leiste. In die Zellen klicken und tippen. `Tab` nächste Zelle, `Enter` nächste Zeile, in leerer letzter Zeile beendet `Enter` die Tabelle.
- **Leere Zeilen:** `Enter` in einer leeren Zeile. Die Rücktaste nimmt sie wieder weg.
- **Farben:** Text markieren, dann neben *H3* die Textfarbe oder den Marker wählen.
- **Kommentar:** an die Stelle klicken und auf die Sprechblase rechts drücken. Er steht am Seitenende. Zum Löschen dort die Zeile und im Text die Nummer entfernen.
- **Quelltext:** `Strg+E` zeigt das Markdown.

## Seiten

- **Neu:** Knopf *Neue Seite* oder `Strg+N`. Eine Unterseite legst du per Rechtsklick auf die Seite an.
- **Öffnen:** `Strg+P` und den Namen tippen.
- **Alle ein- oder ausklappen:** Rechtsklick in die linke Leiste. Das geht für Seiten und Aufgabenordner.
- **Umbenennen und Verschieben:** Rechtsklick oder `F2`. Die Links passen sich an.
- **Vorlagen:** Seiten unter *Vorlagen* sind Muster. *Neue Seite aus Vorlage* (`Strg+Umschalt+T`) legt eine Kopie an.
- **Schnell notieren:** im Menü „⋯“. Die Einträge landen in der Inbox unten links und lassen sich später einsortieren.

## Links

- **Auf eine Seite:** Text markieren und `[[ ]]` drücken (`Strg+L`) oder `[[` tippen und aus den Vorschlägen wählen. Fehlt die Seite, legt ein Klick sie an.
- **Ins Internet:** Text markieren, auf die Kette drücken (`Strg+K`) und die Adresse einfügen. Fährst du mit der Maus darüber, siehst du das Ziel. Er öffnet sich im Standardbrowser.
- Mailadressen bleiben normaler Text.

## Tags

Schreibe `#wort` in den Text. Alle Tags stehen im Reiter *Tags*, ein Klick zeigt die Seiten dazu.

## Aufgaben

- **Neu:** Knopf *Aufgabe* oder `Strg+Leertaste`. Markierst du nur einen Teil einer Zeile, entsteht darunter eine eigene Aufgabe aus diesem Text.
- **Abhaken:** Kästchen anklicken.
- **Ordner:** im Reiter *Aufgaben* auf *Neuer Ordner*, darunter Aufgaben eintippen. Ein Klick auf den Ordnernamen klappt ihn ein, per Rechtsklick öffnest du ihn als Seite.
- **Verschieben:** Aufgabe auf einen Ordner ziehen oder per Rechtsklick den Ordner wählen. Sie bleibt auf ihrer Seite und erscheint zusätzlich im Ordner (Vermerk `[o: Ordner]`). *Aus Ordner nehmen* steht im Rechtsklick-Menü. Aufgaben, die im Ordner angelegt wurden, ziehen um.
- **Größe:** *+ Größe* oder Rechtsklick: klein (1–2 h), mittel (4 h), groß (8–16 h).
- **Termin:** *+ Datum* oder der Kalenderknopf (`Strg+J`): Heute, Morgen, in einer Woche oder ein Tag aus dem Kalender.

In der Datei steht:

| Schreibweise | Bedeutung |
|---|---|
| `- [ ] Text` | offene Aufgabe |
| `- [x] Text` | erledigte Aufgabe |
| `[d: 2026-12-24]` | fällig am |
| `[t: 2026-12-24]` | Termin im Kalender |
| `[r: wöchentlich]` oder `[r: 2w]` | wiederholt sich |
| `[g: klein]`, `[g: mittel]`, `[g: groß]` | Größe |
| `[o: Ordner]` | erscheint im Aufgabenordner |

## Board

Knopf *Board* oben rechts. Ein Board besteht aus Karten, Spalten und Verbindungen.

- **Neue Karte:** Doppelklick auf eine freie Stelle oder in eine Spalte.
- **Neue Spalte:** Knopf *Spalte*.
- **Umbenennen:** Doppelklick, der Stift ✎ oder `F2`.
- **Verschieben:** Karte oder Spalte ziehen. An der Spalte steht *mit Karten* oder *ohne Karten*, ein Klick wechselt. `Umschalt` dreht es für einmal um.
- **Größe ändern:** an der Ecke unten rechts ziehen.
- **Farbe:** Karte oder Spalte anklicken, dann *Farbe*.
- **Verbinden:** einen grünen Punkt auf eine andere Karte ziehen. Oder eine Karte anklicken und mit `Umschalt` die zweite.
- **Verbindung löschen:** Linie anklicken und auf das rote ✕ drücken.
- **Summen:** Am Ende jeder Kette steht die geschätzte Zeit. Linie anklicken und auf den gelben Strich drücken trennt die Summe dort.
- **Aufgaben holen:** *Aufgabe holen* legt offene Aufgaben als Karten ab. Das Kästchen hakt sie auch in der Notiz ab.
- **Aufgabe speichern:** Bei einer freien Karte speichert das Kästchen-Symbol sie als Aufgabe.
- **Löschen:** anklicken und `Entf`. Die Aufgabe in der Notiz bleibt stehen.
- **Board löschen:** Knopf *Board löschen*. Es liegt danach im Ordner `.lacuna-notes-trash/boards`.

Steht `[[Seite]]` auf einer Karte, öffnet der Pfeil die Seite.

## Suchen

`Strg+Umschalt+F` durchsucht alles.

| Eingabe | findet |
|---|---|
| `#tag` | Seiten mit diesem Tag |
| `-wort` | nichts mit diesem Wort |
| `hat:offen` | offene Aufgaben |
| `datum:woche` | Termine dieser Woche |
| `in:Projekte` | nur unter „Projekte“ |
| `geändert:7t` | in den letzten 7 Tagen geändert |

## Tastenkürzel

Auf dem Mac gilt `Cmd` statt `Strg`.

| Taste | Wirkung |
|---|---|
| `Strg+N` | neue Seite |
| `Strg+Umschalt+N` | neue Unterseite |
| `Strg+P` | Seite suchen und öffnen |
| `Strg+Umschalt+P` | Befehle suchen |
| `Strg+Umschalt+F` | alles durchsuchen |
| `Strg+S` | jetzt speichern |
| `Strg+E` | Quelltext ein/aus |
| `Strg+J` | Datum einfügen |
| `Strg+L` | Link auf eine Seite |
| `Strg+K` | Link ins Internet |
| `Strg+B` | fett |
| `Strg+I` | kursiv |
| `Strg+Umschalt+X` | durchgestrichen |
| `Strg+Leertaste` | Aufgabe anlegen oder abhaken |
| `Strg+Umschalt+T` | neue Seite aus Vorlage |
| `Strg+Umschalt+H` | Versionsverlauf |
| `Strg+Umschalt+B` | rechte Leiste ein/aus |
| `Alt+←`, `Alt+→` | zurück, vor |
| `F1` | Handbuch |
| `F2` | umbenennen |
| `F5` | Fenster neu laden |
| `Tab`, `Umschalt+Tab` | Listenpunkt ein- oder ausrücken |
| `[[` | Seite verlinken mit Vorschlägen |
| `Entf` | im Board oder Seitenbaum löschen |
| `Esc` | Eingabe oder Fenster schließen |

## Export

Menü „⋯“ → *Alles exportieren*:

- **Word (.docx)** und **LibreOffice (.odt):** das ganze Notizbuch in einer Datei.
- **PDF:** In der Druckansicht *Drucken* und „Als PDF speichern“ wählen.

Vorlagen werden nicht exportiert. Zusätzliche Leerzeilen erscheinen im Export nicht.

## Import

Auf den Namen des Notizbuchs → *Notizen importieren*.

- Markdown-Ordner oder ZIP (Obsidian, Joplin als „MD - Markdown“)
- Word, LibreOffice, HTML und Text
- ein Dokument nach Überschriften in Seiten aufteilen

Übernommen werden Überschriften, Fett, Kursiv, Listen, Tabellen, Links, Bilder, Farben, Fußnoten, Kommentare, Textfelder und Zeichnungen. Schriftarten werden nicht übernommen.

- **Fußnoten und Kommentare** stehen als `[^1]` und `[^k1]` im Text und am Seitenende. Beim Export werden daraus wieder echte.
- **Textfelder** werden zu Zitatblöcken.
- **Zeichnungen** werden zu Bildern. Dafür muss LibreOffice installiert sein, sonst bleibt nur ihr Text. Diagramme aus Tabellenwerten und SmartArt werden nicht übernommen.

## Sicherung, Papierkorb, Synchronisieren

- Gelöschte Seiten landen im Papierkorb unten links.
- Frühere Stände zeigt der Versionsverlauf (`Strg+Umschalt+H`).
- Eine Sicherung ist eine Kopie des Ordners.
- Liegt der Ordner in OneDrive, Google Drive, Nextcloud oder Dropbox, gleicht der Dienst ihn ab. Ändern zwei Geräte dieselbe Seite, fragt das Programm, welche Version gilt.

## Mit Lacuna Agent

Trage in Lacuna Agent den Notizbuch-Ordner unter *Weitere freigegebene Ordner* ein. Dann kann dein lokales Modell die Seiten lesen und schreiben. Lacuna Notes zeigt Änderungen nach wenigen Sekunden.

## Einstellungen

Hell oder dunkel, Akzentfarbe, Schriftgröße, Sprache (Deutsch oder Englisch) und Editor-Schrift. **Nach Updates suchen** fragt nur auf Klick bei api.github.com nach und installiert nichts.

## Schutz vor fremden Inhalten

- Ein Klick öffnet nur harmlose Dateien (Bilder, PDF, Text, Office ohne Makros, Audio, Video). Bei allen anderen zeigt sich der Ordner.
- Nur Internetadressen mit `http` oder `https` werden geöffnet, und das Ziel ist beim Darüberfahren sichtbar.
- Sammelordner wie *Dokumente*, *Desktop* oder *Downloads* können kein Notizbuch sein. Nimm einen Unterordner.
- Beim Import fehlen Bilder in seltenen Formaten, und sehr große Quellen werden abgelehnt.
