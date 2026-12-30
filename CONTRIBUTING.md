# Mitarbeiten / Contributing

Danke für dein Interesse! / Thanks for your interest!

## Entwicklung / Development

Lacuna Notes benötigt nur Python 3.10 oder neuer und keine weiteren Pakete.

```
python -X utf8 -m unittest discover -s tests -v
```

Der Lauf soll ohne Fehler sein, bevor du einen Pull Request öffnest.

## Regeln

- **Deutsch ist der Schlüssel:** Texte stehen im Quelltext auf Deutsch. Die englischen Texte kommen in `lacuna_notes/web/js/i18n.js`.
- **Keine Abhängigkeiten:** Die Standardbibliothek reicht.
- **Kein Build-Schritt:** Die Oberfläche ist reines JavaScript in `lacuna_notes/web`.
- **Sicherheit zuerst:** Änderungen an Pfadprüfungen, Import oder Netzwerkzugriff brauchen einen Test.
- **Keine persönlichen Daten:** Keine echten Namen, Pfade, Adressen oder Schlüssel in Code, Tests, Bildern oder Issues.
- **Kleine Pull Requests:** Eine Änderung pro Pull Request, mit kurzer Beschreibung, was und warum.

## Fehler melden

Nutze die Issues. Hänge keine echten Notizen oder Protokolle mit persönlichen Daten an.
