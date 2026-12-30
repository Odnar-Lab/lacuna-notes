/* Englische Oberfläche. Übersetzt werden nur Bedienelemente, nie der Inhalt der Notizen. */
(function () {
  'use strict';
  const T = {
    'Fett (Strg+B)': 'Bold (Ctrl+B)', 'Kursiv (Strg+I)': 'Italic (Ctrl+I)', 'Durchgestrichen (Strg+Umschalt+X)': 'Strikethrough (Ctrl+Shift+X)',
    'Überschrift 1': 'Heading 1', 'Überschrift 2': 'Heading 2', 'Überschrift 3': 'Heading 3', 'Aufzählung': 'Bulleted list', 'Nummerierte Liste': 'Numbered list',
    'Aufgabe (Strg+Leertaste)': 'Task (Ctrl+Space)', 'Zitat': 'Quote', 'Link (Strg+K)': 'Link (Ctrl+K)', 'Seitenlink [[ ]] (Strg+L)': 'Page link [[ ]] (Ctrl+L)',
    'Datum einfügen (Strg+J) – erscheint im Kalender': 'Insert date (Ctrl+J), shown in the calendar', 'Bild oder Datei anhängen': 'Attach image or file', 'Trennlinie': 'Divider', 'Tabelle einfügen': 'Insert table', '+ Zeile': '+ Row', '+ Spalte': '+ Column', 'Zeile löschen': 'Delete row', 'Spalte löschen': 'Delete column', 'Tabelle löschen': 'Delete table', 'Textfarbe': 'Text colour', 'Markieren': 'Highlight', 'Kommentar einfügen': 'Add comment', 'Dein Kommentar': 'Your comment', 'Einfügen': 'Insert', 'Ohne Farbe': 'No colour', 'Alle einklappen': 'Collapse all', 'Alle ausklappen': 'Expand all', 'Handbuch': 'Manual', 'Fenster neu laden': 'Reload the window', 'Befehle suchen': 'Find a command', 'Link ins Internet': 'Link to the web', 'Hier sind nur Internetadressen möglich.': 'Only web addresses work here.', 'Internetadresse verlinken': 'Link a web address', 'Adresse': 'Address', 'Verknüpfen': 'Connect', 'Markierten Text mit einer Seite verknüpfen (Strg+L)': 'Link the selected text to a page (Ctrl+L)', 'Internetadresse verlinken (Strg+K)': 'Link a web address (Ctrl+K)', 'Board löschen': 'Delete board', 'Board löschen?': 'Delete board?', 'Deine Aufgaben in den Notizen bleiben erhalten.': 'Your tasks in the notes are kept.', 'Beim Ziehen der Spalte: Karten mitnehmen oder liegen lassen': 'Dragging the column: take the cards along or leave them', 'Summe ist hier getrennt': 'Total is split here', 'Summe wieder verbinden': 'Join totals again', 'Summe hier trennen': 'Split the total here', 'Als Seite öffnen': 'Open as page', 'Größe:': 'Size:', 'Verschieben in Ordner:': 'Move to folder:', 'Aus Ordner nehmen': 'Remove from folder', 'Neuer Ordner …': 'New folder …', 'Seite öffnen': 'Open page', 'Markiertes als Aufgabe bis:': 'Selection as task, due:', 'Als Aufgabe angelegt.': 'Task created.', 'Größe': 'Size', 'Ohne Größe': 'No size', '+ Größe': '+ Size', 'Punkt = Datum im Text [t: …] oder fällige Aufgabe': 'Dot = date in the text [t: …] or due task', 'Lege eine neue Seite an oder suche mit Strg+P.': 'Create a new page or search with Ctrl+P.', 'Neuer Ordner': 'New folder', 'Neuer Aufgabenordner': 'New task folder', 'Neuer Aufgabenordner …': 'New task folder …', 'Name des Ordners': 'Folder name', 'Bitte einen Namen ohne „:“ eingeben.': 'Please enter a name without “:”.', 'Neue Aufgabe … (Enter)': 'New task … (Enter)', 'Ordner als Seite öffnen': 'Open folder as a page', 'Als Aufgabe gespeichert.': 'Saved as a task.', 'Neue Seite …': 'New page …', 'Akzentfarbe': 'Accent colour', 'Standard (Grün)': 'Default (green)', 'Eigene Farbe wählen': 'Choose your own colour', 'Nach Updates suchen': 'Check for updates', 'Release-Seite öffnen': 'Open release page', 'Prüfe …': 'Checking …', 'Du hast die neueste Version': 'You have the latest version', 'Noch keine veröffentlichte Version': 'No published version yet', 'Die Prüfung ist nicht gelungen (kein Netz?)': 'The check failed (no network?)', 'Neue Version verfügbar:': 'New version available:', 'Fragt nur auf Klick bei api.github.com nach. Es werden keine Daten von dir gesendet und nichts wird installiert.': 'Asks api.github.com only when you click. None of your data is sent and nothing gets installed.', 'Rot': 'Red', 'Grün': 'Green', 'Blau': 'Blue', 'Lila': 'Purple', 'Gelb': 'Yellow', 'Erst Text markieren.': 'Select some text first.', 'Erst in den Text klicken oder eine Stelle markieren.': 'Click into the text or select a spot first.',
    'Dein Wiki-Notizbuch: verlinkte Seiten, Journal, Aufgaben – als einfache Markdown-Dateien, in einem Ordner Ihrer Wahl.': 'Your wiki notebook: linked pages, journal and tasks as plain Markdown files in a folder of your choice.',
    'Neues Notizbuch': 'New notebook', 'Notizbuch öffnen': 'Open notebook', 'Notizen importieren': 'Import notes', 'Zuletzt geöffnet (letzte 3)': 'Recently opened',
    'Notizbuch löschen …': 'Delete notebook …', 'Synchronisierung': 'Sync', 'Schließen': 'Close',
    'Lacuna Notes gleicht selbst nichts ab. Legen Sie das Notizbuch in einen Ordner, den OneDrive, Google Drive, Nextcloud oder Dropbox synchronisiert. Änderungen anderer Geräte erscheinen dann von selbst.': 'Lacuna Notes does not sync by itself. Put the notebook into a folder that OneDrive, Google Drive, Nextcloud or Dropbox synchronises. Changes from other devices then appear on their own.',
    'Exportiere … das kann bei großen Notizbüchern einen Moment dauern.': 'Exporting … large notebooks take a moment.', 'Lokal': 'Local', 'Diese Seite wurde extern gelöscht.': 'This page was deleted outside the app.',
    'Seite wurde extern aktualisiert (z. B. durch die Cloud-Synchronisierung).': 'The page was updated outside the app (for example by cloud sync).',
    'Externe Änderung an dieser Seite – beim Speichern kannst du wählen, welche Version gilt.': 'This page was changed outside the app. When saving you can choose which version wins.',
    'Inbox sortieren': 'Sort inbox', 'Anzeigen': 'Show', 'Ausblenden': 'Hide', 'Änderungen übernommen.': 'Changes applied.', 'Alles aktuell.': 'Everything is up to date.',
    'Wähle eine Seite aus': 'Select a page', 'Dein Notizbuch ist noch leer': 'Your notebook is still empty', 'Lege eine neue Seite an, öffne das heutige Journal oder suche mit Strg+P.': 'Create a page, open today’s journal or search with Ctrl+P.',
    'Neue Seite': 'New page', 'Heute (Journal)': 'Today (journal)', 'Gespeichert': 'Saved', 'Ungespeichert …': 'Unsaved …', 'Speichert …': 'Saving …', 'Konflikt': 'Conflict', 'Fehler beim Speichern': 'Error while saving', 'Deine Version wurde gespeichert.': 'Your version was saved.',
    'Neue Unterseite': 'New subpage', 'Name der Seite': 'Page name', 'z. B. Projekte:Alpha': 'e.g. Projects:Alpha', 'Mit „:“ legst du Namensräume an (Projekte:Alpha liegt unter „Projekte“).': 'Use “:” for namespaces (Projects:Alpha sits below “Projects”).',
    'Anlegen': 'Create', 'Bitte einen Namen eingeben.': 'Please enter a name.', 'Seite umbenennen': 'Rename page', 'Neuer Name': 'New name', 'Umbenennen': 'Rename', 'Links auf diese Seite werden automatisch angepasst.': 'Links to this page are updated automatically.',
    'Seite verschieben': 'Move page', 'Neuer vollständiger Name': 'New full name', 'Verschieben': 'Move', 'Verschoben.': 'Moved.', 'Unterseiten ebenfalls verschieben': 'Move subpages too',
    'Aus dem Papierkorb kannst du die Seite jederzeit wiederherstellen.': 'You can restore the page from the trash at any time.', 'Seite löschen': 'Delete page', 'Abbrechen': 'Cancel', 'In den Papierkorb': 'Move to trash', 'In den Papierkorb verschoben.': 'Moved to trash.', 'Kopieren nicht möglich': 'Copying failed',
    'Umbenennen …': 'Rename …', 'Verschieben nach …': 'Move to …', 'Link kopieren': 'Copy link', 'Versionsverlauf …': 'Version history …', 'Im Dateimanager zeigen': 'Show in file manager',
    'Alles exportieren (Word, LibreOffice, PDF) …': 'Export everything (Word, LibreOffice, PDF) …', 'Board …': 'Board …', 'Schnell notieren …': 'Quick note …', 'Neue Seite aus Vorlage …': 'New page from template …', 'Seiten ohne Verknüpfung …': 'Unlinked pages …',
    'Anleitung': 'Manual', 'Tastenkürzel': 'Keyboard shortcuts', 'Über Lacuna Notes': 'About Lacuna Notes', 'Löschen …': 'Delete …', 'Neues Notizbuch …': 'New notebook …', 'Notizbuch öffnen …': 'Open notebook …', 'Notizen importieren …': 'Import notes …',
    'Ordner im Dateimanager zeigen': 'Show folder in file manager', 'Dieses Notizbuch löschen …': 'Delete this notebook …', 'Seiten ohne Verknüpfung anzeigen (verwaist)': 'Show unlinked (orphaned) pages',
    'Neue Unterseite der aktuellen Seite': 'New subpage of the current page', 'Datum einfügen (erscheint im Kalender)': 'Insert date (shown in the calendar)', 'Journal: heute': 'Journal: today', 'Im Notizbuch suchen': 'Search the notebook',
    'Quelltext ein-/ausblenden': 'Show or hide source', 'Seitenpanel ein/aus': 'Toggle side panel', 'Seite: Versionsverlauf (frühere Stände)': 'Page: version history', 'Link auf andere Seite einfügen': 'Insert link to another page',
    'Aufgaben anzeigen': 'Show tasks', 'Tags anzeigen': 'Show tags', 'Kalender anzeigen': 'Show calendar', 'Seitenbaum anzeigen': 'Show page tree', 'Design: hell': 'Theme: light', 'Design: dunkel': 'Theme: dark', 'Design: wie System': 'Theme: system',
    'Notizbuch: neu …': 'Notebook: new …', 'Notizbuch: öffnen …': 'Notebook: open …', 'Notizen importieren (Markdown, Obsidian, Joplin, Word, LibreOffice)': 'Import notes (Markdown, Obsidian, Joplin, Word, LibreOffice)',
    'Exportieren: alles als Word-Dokument (.docx)': 'Export: everything as Word (.docx)', 'Exportieren: alles als LibreOffice-Datei (.odt)': 'Export: everything as LibreOffice (.odt)', 'Exportieren: als PDF drucken': 'Export: print as PDF', 'Board öffnen': 'Open board',
    'Inbox sortieren (schnell erfasste Notizen)': 'Sort inbox (quick notes)', 'Papierkorb öffnen': 'Open trash', 'Synchronisierung einrichten …': 'Set up sync …', 'Synchronisierung: Status & Konflikte': 'Sync: status and conflicts', 'Synchronisierung: jetzt auf Änderungen prüfen': 'Sync: check for changes now',
    'Einstellungen': 'Settings', 'Anleitung öffnen (Hilfe)': 'Open manual (help)', 'Tastenkürzel anzeigen': 'Show keyboard shortcuts', 'Gedanke festhalten …': 'Write down a thought …', 'Schnell notieren': 'Quick note', 'In die Inbox': 'To inbox',
    'Speicherort wählen': 'Choose location', 'Anderen Ort wählen …': 'Choose another place …', 'Name des Notizbuchs': 'Notebook name', 'Speicherort': 'Location', 'Notizbuch anlegen': 'Create notebook', 'Bitte einen Speicherort wählen.': 'Please choose a location.',
    'Tipp: Wähle einen Ordner, den OneDrive oder Google Drive auf deinem Rechner synchronisiert – dann ist das Notizbuch automatisch auf allen Geräten verfügbar.': 'Tip: pick a folder that OneDrive or Google Drive synchronises, then the notebook is available on all your devices.', 'Hilfe bei der Einrichtung': 'Setup help',
    'Notizbuch löschen': 'Delete notebook', 'Der Ordner wird in den Papierkorb deines Computers verschoben und kann dort wiederhergestellt werden.': 'The folder is moved to the recycle bin of your computer and can be restored there.',
    'Nur aus der Liste entfernen': 'Only remove from the list', 'Die Dateien bleiben unverändert im Ordner; du kannst das Notizbuch später wieder öffnen.': 'The files stay in the folder. You can open the notebook again later.', 'Fortfahren': 'Continue', 'Der eingegebene Name stimmt nicht überein.': 'The name does not match.',
    'Befindet sich das Notizbuch in einem Cloud-Ordner (OneDrive, Dropbox …), wird die Löschung von dessen Sync-Programm auf deine anderen Geräte übertragen.': 'If the notebook is in a cloud folder, the sync program will pass the deletion on to your other devices.',
    'Wiederherstellen': 'Restore', 'Der Papierkorb ist leer.': 'The trash is empty.', 'Papierkorb': 'Trash', 'Papierkorb leeren': 'Empty trash', 'Papierkorb leeren?': 'Empty the trash?', 'Alle Seiten im Papierkorb werden endgültig gelöscht.': 'All pages in the trash are deleted for good.', 'Endgültig löschen': 'Delete for good', 'Papierkorb geleert': 'Trash emptied',
    'Wähle links einen früheren Stand.': 'Pick an earlier version on the left.', 'Für diese Seite gibt es noch keine früheren Stände. Sie entstehen automatisch beim Speichern (höchstens alle 5 Minuten) und bei Änderungen von außen, z. B. durch die Synchronisierung.': 'There are no earlier versions yet. They are created automatically when saving (at most every 5 minutes) and on changes from outside.',
    'Verglichen mit der aktuellen Seite: grün = seitdem hinzugefügt, rot durchgestrichen = damals vorhanden, jetzt entfernt.': 'Compared with the current page: green was added since, red was removed.', 'Diesen Stand wiederherstellen': 'Restore this version', 'Bitte zuerst einen Stand wählen.': 'Please pick a version first.',
    'Zielseite, z. B. Projekte:Haus': 'Target page, e.g. Projects:House', 'Bitte eine Zielseite eingeben.': 'Please enter a target page.', 'Einsortieren': 'File it', 'Verwerfen': 'Discard', 'Die Inbox ist leer. Mit „Schnell notieren“ im Menü „⋯“ erfasst du einen Gedanken.': 'The inbox is empty. Use “Quick note” in the “⋯” menu to capture a thought.',
    'Name der neuen Seite': 'Name of the new page', 'Es gibt noch keine Vorlagen. Vorlagen sind Seiten im Namensraum „Vorlagen“ – mit Platzhaltern wie {{datum}}, {{kalender}}, {{wochentag}}, {{uhrzeit}} und {{titel}}.': 'There are no templates yet. Templates are pages in the namespace “Vorlagen” with placeholders such as {{datum}}, {{kalender}}, {{wochentag}}, {{uhrzeit}} and {{titel}}.',
    'Beispiel-Vorlagen anlegen': 'Create sample templates', 'Neue Seite aus Vorlage': 'New page from template', 'Seitenname': 'Page name', 'Bitte eine Vorlage wählen.': 'Please choose a template.', 'Bitte einen Seitennamen eingeben.': 'Please enter a page name.', 'Alle Seiten sind mit mindestens einer anderen Seite verlinkt.': 'Every page is linked with at least one other page.',
    'Diese Seiten verlinken nirgends hin und werden nirgends verlinkt – gut zum Aufräumen oder Verknüpfen.': 'These pages neither link anywhere nor are linked. Good candidates for tidying up.',
    'Deine Version': 'Your version', 'Version auf dem Datenträger': 'Version on disk', 'Konflikt beim Speichern': 'Conflict while saving', 'Meine Version behalten': 'Keep my version', 'Externe Version laden': 'Load the other version', 'Beide behalten': 'Keep both', 'Öffnen': 'Open',
    'Mögliche Konfliktkopien': 'Possible conflict copies', 'Jetzt auf Änderungen prüfen': 'Check for changes now', 'Einrichtung …': 'Setup …', 'Ordner:': 'Folder:',
    'Design': 'Theme', 'Wie System': 'System', 'Hell': 'Light', 'Dunkel': 'Dark', 'Schriftgröße im Editor': 'Editor font size', 'Editor-Schrift': 'Editor font', 'Festbreite': 'Monospace', 'Fertig': 'Done',
    'Seite suchen und öffnen (mit > Befehle)': 'Find and open a page (> for commands)', 'Im ganzen Notizbuch suchen': 'Search the whole notebook', 'Datum einfügen': 'Insert date', 'Journal von heute': 'Today’s journal', 'Versionsverlauf der Seite': 'Version history of the page', 'Zurück / Vor': 'Back / forward', 'Jetzt speichern': 'Save now', 'Fett / Kursiv': 'Bold / italic', 'Durchgestrichen': 'Strikethrough', 'Link einfügen': 'Insert link', 'Aufgabe anlegen / abhaken': 'Create or tick a task', 'Seiten verknüpfen (mit Vorschlägen)': 'Link pages (with suggestions)', 'Listenpunkt ein-/ausrücken': 'Indent or outdent list item',
    'Ein Wiki-Notizbuch im Stil von Zim Desktop Wiki mit moderner Oberfläche. Notizen sind einfache Markdown-Dateien in einem Ordner – die Sie mit jedem Sync-Programm abgleichen können.': 'A wiki notebook in the style of Zim Desktop Wiki with a modern interface. Notes are plain Markdown files in a folder that any sync program can handle.',
    'Seiten': 'Pages', 'Strg+N': 'Ctrl+N', 'Kalender': 'Calendar', 'Aufgaben': 'Tasks', 'Januar': 'January', 'Februar': 'February', 'März': 'March', 'Mai': 'May', 'Juni': 'June', 'Juli': 'July', 'Oktober': 'October', 'Dezember': 'December',
    'Noch keine Seiten.': 'No pages yet.', 'Erste Seite anlegen': 'Create the first page', 'Hierher ziehen: Hauptebene': 'Drop here: top level', 'Seite anlegen': 'Create page', 'Neue Unterseite …': 'New subpage …', 'Di': 'Tu', 'Mi': 'We', 'Do': 'Th', 'So': 'Su',
    'Vorheriger Monat': 'Previous month', 'Nächster Monat': 'Next month', 'Punkt = Tagesseite, Datum im Text [t: …] oder fällige Aufgabe': 'Dot: day page, date in the text [t: …] or due task', 'Aufgabe für diesen Tag … (Enter)': 'Task for this day … (Enter)', 'Einträge mit Datum': 'Dated entries', 'Noch nichts für diesen Tag.': 'Nothing for this day yet.',
    'Tagesseite öffnen': 'Open day page', 'Tagesseite anlegen': 'Create day page', 'Tagesseite in den Papierkorb': 'Move day page to trash', 'Löschen': 'Delete', 'Heutige Tagesseite': 'Today’s page', 'Letzte Tagesseiten': 'Recent day pages', 'Tagesseite löschen …': 'Delete day page …',
    'Noch keine Tags.': 'No tags yet.', 'Schreibe #tag oder @tag in eine Seite.': 'Write #tag or @tag on a page.', 'Datum ändern': 'Change date', 'Datum zuordnen': 'Assign date', '+ Datum': '+ date', 'Datum der Tagesseite': 'Date of the day page',
    'Überfällig': 'Overdue', 'Heute': 'Today', 'Morgen': 'Tomorrow', 'Diese Woche': 'This week', 'Später': 'Later', 'Ohne Datum': 'No date', 'Erledigt': 'Done', 'Nach Datum': 'By date', 'Nach Seite': 'By page', 'Erledigte': 'Completed', 'Keine offenen Aufgaben. 🎉': 'No open tasks. 🎉',
    'Mit „- [ ] Text“ legst du Aufgaben an; „[d: 2026-12-24]“ setzt ein Datum. Im Reiter Kalender legst du Aufgaben direkt für einen Tag an.': 'Write “- [ ] text” to create a task, “[d: 2026-12-24]” sets a date. The calendar tab adds tasks for a day.',
    'Keine Treffer': 'No results', 'Zurücksetzen': 'Reset', 'Keine Seite geöffnet.': 'No page open.', 'Gliederung': 'Outline', 'Datei': 'File', 'Verweise auf diese Seite': 'Links to this page', 'Noch keine Seite verweist hierher.': 'No page links here yet.', 'Links auf dieser Seite': 'Links on this page', 'Diese Seite enthält keine [[Links]].': 'This page has no [[links]].', 'Keine Überschriften.': 'No headings.', 'Mit # Text legst du eine Überschrift an.': 'Write # text to add a heading.',
    'Seite für den Link wählen …': 'Choose a page to link …', 'Seite suchen … (">" für Befehle)': 'Find a page … (">" for commands)', '↑↓ wählen': '↑↓ select', '↵ öffnen': '↵ open', 'Esc schließen': 'Esc close', 'Nichts gefunden': 'Nothing found',
    'Prüfe Quelle …': 'Checking source …', 'Wähle oben das Programm, aus dem du wechselst.': 'Choose above what you are coming from.', 'Ordner wählen …': 'Choose folder …', 'Dateien wählen …': 'Choose files …', 'Datei wählen …': 'Choose file …', 'Noch nichts gewählt': 'Nothing chosen yet', 'Ziel': 'Target',
    'Die Seiten landen in einem eigenen Namensraum – nichts wird überschrieben.': 'The pages go into their own namespace. Nothing is overwritten.', 'Als neues Notizbuch anlegen': 'Create as a new notebook', 'Ordnerstruktur bleibt wie in der Quelle.': 'The folder structure stays as in the source.', 'Namensraum für den Import': 'Namespace for the import', 'Name des neuen Notizbuchs': 'Name of the new notebook', 'Lade …': 'Loading …',
    'Wechsle von einem anderen Programm. Deine Originaldaten bleiben unverändert.': 'Bring your notes along. The original data stays untouched.', 'Importieren': 'Import', 'Bitte zuerst ein Programm wählen.': 'Please choose a source type first.', 'Bitte zuerst die Quelle (Datei oder Ordner) wählen.': 'Please choose a file or folder first.', 'Bitte einen Namen für das neue Notizbuch eingeben.': 'Please name the new notebook.', 'Importiere …': 'Importing …', 'Import abgeschlossen': 'Import finished', 'Es gab keine Probleme.': 'No problems.',
    'Markdown, Obsidian, Joplin': 'Markdown, Obsidian, Joplin', 'Ordner oder ZIP mit .md-Dateien': 'Folder or ZIP with .md files', 'Word, LibreOffice, HTML, Text': 'Word, LibreOffice, HTML, text', 'Einzelne Dateien oder Ordner': 'Single files or folders', 'Dokument nach Überschriften aufteilen': 'Split a document by headings', 'Jede Überschrift wird eine Seite, Unterpunkte werden Unterseiten': 'Each heading becomes a page, lower levels become subpages',
    'Wähle den Ordner (bei Obsidian der Vault-Ordner, bei Joplin der Export als „MD - Markdown“) oder eine ZIP-Datei. Die Ordnerstruktur wird zu Namensräumen.': 'Choose the folder (the vault for Obsidian, the “MD - Markdown” export for Joplin) or a ZIP file. Folders become namespaces.', 'Wähle .docx-, .odt-, .html- oder .txt-Dateien oder einen Ordner. Bilder werden als Anhänge übernommen.': 'Choose .docx, .odt, .html or .txt files or a folder. Images become attachments.', 'Wähle ein Dokument (.docx oder .odt) mit Überschriften-Formatvorlagen.': 'Choose a .docx or .odt document that uses heading styles.',
    'Word-Dokument (.docx)': 'Word document (.docx)', 'Der ganze Seitenbaum als Überschriften in einer Datei.': 'The whole page tree as headings in one file.', 'LibreOffice-Dokument (.odt)': 'LibreOffice document (.odt)', 'Dasselbe für LibreOffice Writer.': 'The same for LibreOffice Writer.', 'Öffnet die Druckansicht. Dort „Als PDF speichern“ wählen.': 'Opens the print view. Choose “Save as PDF” there.',
    'Hier klicken, um weiterzuschreiben': 'Click here to continue writing', 'Schreibe hier … Mit [[ verknüpfst du Seiten.': 'Write here … Link pages with [[.', 'Suchen … (Strg+Umschalt+F)': 'Search … (Ctrl+Shift+F)',
    'Notizbuch wechseln': 'Switch notebook', 'Neue Seite (Strg+N)': 'New page (Ctrl+N)', 'Zurück (Alt+←)': 'Back (Alt+←)', 'Vor (Alt+→)': 'Forward (Alt+→)', 'Quelltext ein-/ausblenden (Strg+E)': 'Source view (Ctrl+E)', 'Seitenpanel (Strg+Umschalt+B)': 'Side panel (Ctrl+Shift+B)', 'Mehr': 'More', 'Breite ändern': 'Change width',
    'Doppelklick: neu oder umbenennen · Punkt ziehen: verbinden · Ecke ziehen: Größe · Entf: löschen': 'Double click: new or rename · drag a dot: connect · drag the corner: resize · Del: delete', 'Erst die eine Karte anklicken, dann die andere · Esc: abbrechen': 'Click one card, then the other · Esc: cancel', 'Verbindung löschen': 'Delete connection', 'Aufgabe holen': 'Add task', 'Heute': 'Today', 'Morgen': 'Tomorrow', 'In einer Woche': 'In one week', 'Datum wählen …': 'Pick a date …', '+ Datum': '+ Date', 'Keine weiteren offenen Aufgaben in deinen Notizen.': 'No more open tasks in your notes.', 'Als Aufgabe speichern': 'Save as task', 'Datum für den Kalender': 'Date for the calendar', 'Datum entfernen': 'Remove date', 'Erledigt': 'Done', 'Aufgabe nicht mehr gefunden': 'Task no longer found', 'Die Karte braucht zuerst einen Text.': 'The card needs a text first.', 'Als Aufgabe im Journal gespeichert.': 'Saved as a task in the journal.', 'Erst eine Karte oder Spalte anklicken.': 'Click a card or column first.', 'Orange': 'Orange', 'Spalte': 'Column', 'Umbenennen (F2)': 'Rename (F2)', 'Größe ändern': 'Resize', 'Neues Board': 'New board', 'Karte': 'Card', 'Farbe': 'Colour', 'Projekt': 'Project', 'Offen': 'To do', 'In Arbeit': 'In progress', 'Erst eine Karte anklicken.': 'Click a card first.', 'Seite öffnen': 'Open page', 'Zum Verbinden ziehen': 'Drag to connect',
    'Kein Notizbuch geöffnet': 'No notebook open', 'Die Seite hat sich inzwischen geändert.': 'The page has changed in the meantime.', 'Die Aufgabe hat sich inzwischen geändert – Liste wird aktualisiert.': 'The task has changed, refreshing the list.', 'Diesen Ordner gibt es nicht.': 'This folder does not exist.',
    'Neue Seite „': 'Create page “', '“ anlegen': '”', 'vermutlich Konfliktkopie von „': 'probably a conflict copy of “', 'Schreibe oben eine Aufgabe oder „[t:': 'Add a task above or write “[t:', ']“ in eine Seite.': ']” on a page.',
    'Tipp: #tag sucht nach Tags, "genaue Phrase" in Anführungszeichen, -wort schließt aus. Filter: hat:offen · datum:heute · datum:woche · in:Projekte · geändert:7t': 'Tip: #tag searches tags, "exact phrase" in quotes, -word excludes. Filters: hat:offen · datum:heute · datum:woche · in:Projects · geändert:7t',
    'Dieses Notizbuch liegt lokal. Wenn du es in einem OneDrive- oder Google-Drive-Ordner ablegst, wird es automatisch auf allen Geräten synchronisiert.': 'This notebook is local. Put it into a OneDrive or Google Drive folder to sync it across your devices.',
    'Bitte Name und Speicherort angeben': 'Please enter a name and a location', 'Der Zielordner ist nicht leer': 'The target folder is not empty', 'Leerer Seitenname': 'Empty page name', 'Ungültiger Seitenname': 'Invalid page name', 'Seite nicht gefunden': 'Page not found',
    'Vorlage nicht gefunden': 'Template not found', 'Eintrag nicht gefunden': 'Entry not found', 'Am ursprünglichen Ort existiert bereits eine Seite mit diesem Namen': 'A page with this name already exists at the original place',
  };
  const RULES = [
    [/^1 Wort$/, '1 word'],
    [/^1 Treffer$/, '1 result'],
    [/^(Überfällig|Heute|Morgen|Diese Woche|Später|Ohne Datum|Erledigt|Erledigte)( *[(·]? *\d+\)?)$/, (m, k, n) => T[k] + n],
    [/^Seiten ohne Verknüpfung \((\d+)\)$/, 'Unlinked pages ($1)'],
    [/^Verschoben – (\d+) Seiten? mit angepassten Links\.$/, 'Moved. Links updated on $1 page(s).'],
    [/^Link kopiert: (.*)$/s, 'Link copied: $1'],
    [/^„(.*)“ wiederhergestellt$/, '“$1” restored'],
    [/^Deine Version liegt jetzt als „(.*)“ vor\.$/, 'Your version is now saved as “$1”.'],
    [/^… und (\d+) weitere$/, '… and $1 more'],
    [/^(\d+) Hinweise?:$/, '$1 note(s):'],
    [/^(.*) · mit Unterseiten$/, '$1 · with subpages'],
    [/^Tagesseite (\d.*)$/, 'Day page $1'],
    [/^Wiederholt sich: (.*)$/, 'Repeats: $1'],
    [/^Wiederholt sich – nächster Termin: (.*)$/, 'Repeats, next date: $1'],
    [/^Stand vom (.*) wiederhergestellt – der bisherige bleibt im Verlauf\.$/, 'Restored the version of $1. The previous one stays in the history.'],
    [/^… \((\d+) weitere Zeilen\)$/, '… ($1 more lines)'],
    [/^Die Seite „(.*)“ wurde außerhalb von Lacuna Notes geändert.*$/s, 'The page “$1” was changed outside Lacuna Notes while you were editing it.'],
    [/^Dieses Notizbuch liegt in einem (.*)-Ordner\..*$/s, 'This notebook is in a $1 folder. Changes from other devices appear once the sync client has downloaded them.'],
    [/^(\d+) mögliche Konfliktkopien? durch die Cloud-Synchronisierung gefunden\.$/, '$1 possible conflict copies from cloud sync found.'],
    [/^Der Ordner „(.*)“ existiert bereits und ist nicht leer$/, 'The folder “$1” already exists and is not empty'],

    [/^Z (\d+), S (\d+)$/, 'Ln $1, Col $2'],
    [/^(\d+) (?:Wort|Wörter)$/, '$1 words'],
    [/^(\d+) Treffer$/, '$1 results'],
    [/^Exportiert: (.*)$/s, 'Exported: $1'],
    [/^Export fehlgeschlagen: (.*)$/s, 'Export failed: $1'],
    [/^Speichern fehlgeschlagen: (.*)$/s, 'Saving failed: $1'],
    [/^Inbox sortieren \((\d+) Einträge\)$/, 'Sort inbox ($1 entries)'],
    [/^Neue Seite „(.*)“ angelegt\.$/, 'Page “$1” created.'],
    [/^Notizbuch exportieren \((\d+) Seiten\)$/, 'Export notebook ($1 pages)'],
    [/^(\d+) Seiten und (\d+) weitere Dateien wurden übernommen\.$/, '$1 pages and $2 other files imported.'],
    [/^Vorschau: (\d+) Seiten, (\d+) weitere Dateien(.*)$/, 'Preview: $1 pages, $2 other files$3'],
    [/^Lokaler Ordner\n(.*)$/s, 'Local folder\n$1'],
    [/^Synchronisiert über (.*)$/s, 'Synced via $1'],
    [/^Was soll mit dem Notizbuch „(.*)“ geschehen\?$/, 'What should happen to the notebook “$1”?'],
    [/^Zur Bestätigung den Namen „(.*)“ eingeben$/, 'Type the name “$1” to confirm'],
    [/^Seite „(.*)“ in den Papierkorb verschieben\?$/, 'Move page “$1” to the trash?'],
    [/^Die Seite „(.*)“ existiert bereits$/, 'The page “$1” already exists'],
    [/^In „(.*)“ importieren$/, 'Import into “$1”'],
    [/^Versionsverlauf – (.*)$/, 'Version history: $1'],
  ];
  // Nie übersetzen: alles, was aus den Notizen selbst stammt
  const CONTENT = '#preview, #editor, textarea, .board-world, .tree-row, .src-label, .manual-doc, .diff, .imp-warn, .snippet, .task-text, .crumbs, .pal-item b';

  function translate(text) {
    const core = text.trim().replace(/[ \t]+/g, ' ');
    if (!core) return text;
    let out = Object.prototype.hasOwnProperty.call(T, core) ? T[core] : null;
    if (out === null) {
      const rule = RULES.find(([re]) => re.test(core));
      if (rule) out = core.replace(rule[0], rule[1]);
    }
    return out === null ? text : text.replace(text.trim(), () => out);
  }

  function walk(node) {
    if (node.nodeType === 3) {
      if (node.parentElement && node.parentElement.closest(CONTENT)) return;
      const t = translate(node.nodeValue);
      if (t !== node.nodeValue) node.nodeValue = t;
      return;
    }
    if (node.nodeType !== 1) return;
    for (const attr of ['title', 'placeholder', 'aria-label']) {
      const value = node.getAttribute(attr);
      if (value && !node.closest('#preview, .tree-row')) {
        const t = translate(value);
        if (t !== value) node.setAttribute(attr, t);
      }
    }
    node.childNodes.forEach(walk);
  }

  NW.translate = translate;
  window.electron
    .invoke('state:get')
    .then((s) => {
      if (s.settings.lang !== 'en') return;
      document.documentElement.lang = 'en';
      new MutationObserver((list) => {
        for (const m of list) {
          if (m.type === 'childList') m.addedNodes.forEach(walk);
          else walk(m.target);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'placeholder'] });
      walk(document.body);
    })
    .catch(() => {});
})();
