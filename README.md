# Familienkalender

Eine Web-App für Familien, auf Deutsch und fürs Handy gemacht. Sie lässt sich wie eine App auf dem Startbildschirm installieren (PWA).

- **Konten und Familien:** Man registriert sich mit E-Mail und Passwort und legt einen Benutzernamen und eine Farbe fest. Benutzername und Farbe sehen alle in der Familie, die E-Mail-Adresse sieht nur man selbst. Eine Familie anlegen und andere per Einladungslink dazuholen. Nur Mitglieder sehen die Daten ihrer Familie.
- **Kalender:** Monats- und Listenansicht. Termine ganztägig oder mit Uhrzeit, Personen zuordnen und wiederholen (täglich, wöchentlich, alle 2 Wochen, monatlich, jährlich). Einzelne Termine einer Serie lassen sich ändern oder löschen. **Gesetzliche Feiertage in Bayern** (in der App berechnet), **besondere Tage** wie Muttertag, Fasching, Advent, Nikolaus, Heiligabend, Silvester und die Zeitumstellung, sowie **Schulferien in Bayern** von der [OpenHolidays API](https://www.openholidaysapi.org) (Daten unter ODbL, einmal pro Woche abgerufen). Alles lässt sich pro Gerät über ⚙︎ ein- und ausblenden.
- **Einkaufslisten:** Mehrere Listen, Artikel mit Menge, abhaken. Mehrere Artikel auf einmal eintippen, etwa „Milch, 2 Butter, 1,5 kg Kartoffeln“, die Mengen erkennt die App. Beim Tippen schlägt sie frühere Artikel vor, bei leerem Feld erscheinen die häufigsten als Knöpfe. Die Vorschläge lassen sich im ⋯-Menü verwalten. Änderungen erscheinen nach höchstens etwa 3 Sekunden auf allen Geräten.
- **Haushalt:** Der **Vorrat** zeigt, was im Keller, Kühlschrank oder Tiefkühler ist, mit Menge, Mindestmenge und Haltbarkeit. Knappe Sachen kommen per Tipp auf die Einkaufsliste. **Fristen** sind etwa TÜV, Versicherungen, Ausweise oder Wartungen, mit Vorwarnzeit und Wiederholung. „Erledigt“ setzt die nächste Frist, und Fristen erscheinen auch im Kalender.
- **Offline-Modus:** Die Einkaufsliste funktioniert ohne Netz. Änderungen werden auf dem Gerät gespeichert und übertragen, sobald wieder Verbindung besteht. Eine Kennung pro Artikel verhindert doppelte Einträge.
- **Angebote:** Markt wählen (Aldi Süd, Aldi Nord, Netto (Scottie), denn's Biomarkt). Die Angebote erscheinen als Karten mit Produktbild, Preis, Rabatt und Gültigkeit, durchsuchbar und nach Kategorien gefiltert, mit Detailansicht und einem 🛒-Knopf für die Einkaufsliste. Steht ein Artikel der Einkaufsliste in einem der gewählten Märkte im Angebot, zeigt die Liste das direkt an, mit Bild.

Wie du die App online stellst, steht in **[ANLEITUNG.md](ANLEITUNG.md)**.

## Aufbau

| Teil | Technik |
|---|---|
| Server | Ein Cloudflare Worker (`src/`), kein Framework |
| Datenbank | Cloudflare D1 (SQLite), Schema in `migrations/` |
| Oberfläche | Einfaches HTML/CSS/JavaScript ohne Build-Schritt (`public/`) |
| Live-Aktualisierung | Die geöffnete App fragt alle 3 s einen Änderungszähler der Familie ab |
| Angebote | Cron-Trigger einmal täglich, Zwischenspeicher in D1 |

```
src/index.js        Einstieg: API unter /api/*, sonst statische Dateien, Cron
src/auth.js         Sitzungen per Cookie (nur Hash in der DB)
src/passwords.js    Passwort-Hashing (PBKDF2-SHA256)
src/mail.js         E-Mail-Versand (Cloudflare Email Service)
src/families.js     Familien, Mitglieder, Einladungen, Geräte-Links
src/lists.js        Einkaufslisten
src/events.js       Termine
src/recurrence.js   Wiederholungen aufklappen
src/holidays.js     Feiertage und besondere Tage (Bayern)
src/household.js    Vorrat und Fristen
public/js/offline.js Offline-Warteschlange der Einkaufsliste
src/schoolholidays.js Schulferien (OpenHolidays API, zwischengespeichert)
src/offers/         Angebote: Händler, Datenquelle, Beispieldaten, Abgleich
public/             PWA (index.html, app.css, js/, sw.js, manifest)
tests/              Automatische Tests
```

## Datenschutz

Die App speichert nur, was sie wirklich braucht:

- Benutzername und Farbe jedes Mitglieds. Beides sieht die ganze Familie.
- Die E-Mail-Adresse jedes Kontos. Sie dient nur zur Anmeldung. Ist der optionale Mail-Versand eingeschaltet, kommen darüber nur Mails zum Zurücksetzen des Passworts, die man selbst anfordert. Für andere Mitglieder ist sie unsichtbar.
- Der Wiederherstellungscode nur als Hash.
- Das Passwort nur als PBKDF2-SHA256-Hash mit zufälligem Salz. Es sind 50.000 Durchgänge, gemessen etwa 8 ms, damit die Anmeldung in die CPU-Grenze des kostenlosen Tarifs passt. Die Zahl steht im Hash und kann später erhöht werden.
- Keine IP-Adressen, kein Geburtsdatum.
- Termine und Einkaufslisten der Familie.
- Für jede Anmeldung ein zufälliges Token im Cookie (HttpOnly, Secure, SameSite=Lax). In der Datenbank liegt nur sein SHA-256-Hash.

Nach 5 Fehlversuchen ist ein Konto 15 Minuten gesperrt. **Passwort vergessen:** Jede Person bekommt beim Anlegen des Kontos einmalig einen Wiederherstellungscode (Format `XXXX-XXXX-XXXX`, etwa 59 Bit Zufall, gespeichert nur als gesalzener SHA-256-Hash). Mit E-Mail und Code setzt man das Passwort selbst zurück. Danach ist der Code verbraucht, und man bekommt einen neuen. Ohne Code kann die Person, die die Familie angelegt hat, einen Einmal-Link erzeugen (60 Minuten gültig). Optional lässt sich zusätzlich ein Link per E-Mail einschalten (Cloudflare Email Service, siehe ANLEITUNG.md). Nach jedem Zurücksetzen werden alle Geräte abgemeldet.

Jede Datenbankabfrage ist an die Familie der angemeldeten Person gebunden. Die Tests prüfen ausdrücklich, dass eine Familie keine Listen, Artikel, Termine oder Mitglieder einer anderen Familie lesen, ändern oder löschen kann. Wer die Familie verlässt, dessen Konto wird gelöscht, samt E-Mail-Adresse. Die Person, die die Familie angelegt hat, kann alle Daten auf einmal löschen.

## Angebote: Datenquelle

Geprüft am 10.12.2026: **PrijsProfeet** ([API-Seite](https://www.prijsprofeet.de/api), [API-Bedingungen](https://www.prijsprofeet.de/api-bedingungen)).

- **Märkte:** Aldi Süd geht ohne Schlüssel. Aldi Nord, Netto (Scottie, die Salling-Kette) und denn's Biomarkt liefert PrijsProfeet nur mit dem kostenlosen Schlüssel. Ohne Schlüssel zeigt die App für diese Märkte einen Hinweis. Lidl, Kaufland, Penny und Norma bietet die Schnittstelle nicht an.
- **Produktbilder:** Die Bilder liegen bei den Märkten selbst. Die App speichert nur den Link, wie es die Bedingungen von PrijsProfeet vorsehen. Das Handy lädt sie direkt vom Bildserver des Markts, ohne Referrer. Fehlt ein Bild, erscheint ein Symbol der Kategorie.
- **Aldi Süd ist abgedeckt.** Beim Test kamen 181 aktuelle und kommende Angebote mit Name, Marke, Preis, Grundpreis, Gültigkeit und Kategorie. Die Daten werden jede Nacht aktualisiert.
- **Regionalität:** Die Preise stammen von einem Referenzmarkt. Bei Aldi Süd sind die Aktionspreise bundesweit in der Regel gleich, also auch in Bad Kissingen. Bitte trotzdem im Markt prüfen.
- **Nutzung:** Erlaubt, auch ohne Schlüssel: 30–120 Anfragen pro Minute und IP. Mit einem kostenlosen Schlüssel sind es 150 pro Minute und Schlüssel. Die App braucht 2 Anfragen pro Tag.
- **Pflichten:** Auf jedem Bildschirm, der Angebote zeigt, muss „Angebote über PrijsProfeet“ mit Link stehen. Die App macht das. Preise dürfen höchstens 24 Stunden zwischengespeichert werden. Die App ruft deshalb einmal täglich ab und blendet ältere Daten aus. Die Daten dürfen nicht als eigener Datenfeed weitergegeben werden, deshalb sind sie nur für angemeldete Mitglieder sichtbar.
- **Gültigkeit:** Nennt Aldi kein Enddatum, schätzt PrijsProfeet es. Die App zeigt dann „voraussichtlich bis …“.
- **Edeka ist nicht enthalten.** Die API liefert für Deutschland nur Aldi Nord, Aldi Süd, Denns und Netto (Scottie). Für Edeka braucht es später eine andere Quelle, siehe unten.
- Verbindlich sind nur die Bedingungen in niederländischer Sprache. Die deutsche Übersetzung ist eine Hilfe.

**Abruf:** Der Cron-Trigger läuft jeden Morgen um 03:30 UTC. Erfolgreich abgerufen wird höchstens einmal pro Kalendertag (deutsche Zeit). Schlägt ein Abruf fehl, versucht es die App frühestens eine Stunde später erneut, sobald jemand die Angebote öffnet.

**Beispieldaten:** Mit der Variable `OFFERS_SOURCE=beispiel` zeigt die App klar gekennzeichnete Beispieldaten statt echter Angebote, etwa zum Ausprobieren ohne Internet.

### Edeka später ergänzen

1. Eine Datei `src/offers/edeka.js` anlegen, deren Funktion Angebote im gleichen Format liefert wie `fetchPrijsProfeet` (`src/offers/prijsprofeet.js`).
2. In `src/offers/retailers.js` einen Eintrag zur Liste `RETAILERS` hinzufügen.
3. Die Hinweise auf „Aldi Süd“ in der Quellenangabe der Oberfläche anpassen.

Datenbank, Suche, Abgleich mit der Einkaufsliste und täglicher Abruf funktionieren dann ohne weitere Änderungen.

## Entwickeln und testen

```bash
npm install
npm run db:migrate:local
npm run dev          # http://localhost:8787
npm test             # alle Tests (startet jeweils einen lokalen Worker)
```

Die Tests laufen gegen einen echten lokalen Worker mit lokaler D1-Datenbank. Die Angebots-Quelle wird dabei durch einen kleinen Testserver ersetzt. Die Browser-Tests nutzen Chromium über Playwright auf Handygröße.
