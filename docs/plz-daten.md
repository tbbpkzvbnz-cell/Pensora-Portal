# PLZ-Verzeichnis (public/plz-ch.json)

Zuordnung Postleitzahl → Ortschaft(en) für die automatische Ortsergänzung in Adressformularen.

- Quelle: npm-Paket `switzerland-postal-codes` 5.0.1 (William Belle, MIT-Lizenz), basierend auf dem
  offiziellen Postleitzahlenverzeichnis der Schweizerischen Post; ergänzt um die Liechtensteiner PLZ 9485–9498.
- Format: `{ "8000": ["Zürich"], "6300": ["Zug", "Zugerberg"], … }` – erster Eintrag wird vorgeschlagen.
- Aktualisieren: neue Liste im gleichen Format erzeugen und Datei ersetzen. Unbekannte PLZ blockieren nichts,
  der Ort wird dann von Hand eingetragen.
