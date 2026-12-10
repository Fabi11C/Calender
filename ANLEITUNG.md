# So stellst du die App online

Das dauert beim ersten Mal etwa 20 Minuten. Alles läuft im kostenlosen Tarif von Cloudflare.

## Was du brauchst

- Einen Computer mit Windows, macOS oder Linux.
- **Node.js** (Version 20 oder neuer): <https://nodejs.org>, dort die „LTS“-Version installieren.
- Dein **Cloudflare-Konto** mit der Domain `fcerny.dev`.

## Schritt 1: Code holen

Lade das Projekt von GitHub herunter: auf der Repository-Seite **Code → Download ZIP**, danach entpacken. Wenn du Git hast, kannst du es auch klonen.

Öffne ein Terminal (Windows: „Eingabeaufforderung“ oder „PowerShell“) im Projektordner und installiere die Werkzeuge:

```bash
npm install
```

## Schritt 2: Bei Cloudflare anmelden

```bash
npx wrangler login
```

Es öffnet sich ein Browserfenster. Melde dich dort an und klicke auf **Allow**.

## Schritt 3: Datenbank anlegen

```bash
npx wrangler d1 create familienkalender
```

Die Ausgabe enthält eine Zeile wie `"database_id": "1234abcd-…"`. Öffne die Datei `wrangler.jsonc` in einem Texteditor und ersetze

```
"database_id": "00000000-0000-0000-0000-000000000000",
```

durch deine ID. Speichere die Datei.

## Schritt 4: Online stellen

```bash
npm run deploy
```

Dieser Befehl legt zuerst die Tabellen in der Datenbank an und lädt dann die App hoch. Bei der Frage, ob die Änderungen an der Datenbank ausgeführt werden sollen, antwortest du mit **y**.

Die App läuft danach unter **https://calender.fcerny.dev**. Cloudflare legt den DNS-Eintrag und das HTTPS-Zertifikat dafür selbst an. Beim ersten Mal kann es ein paar Minuten dauern, bis die Adresse erreichbar ist. Eingetragen ist die Adresse in `wrangler.jsonc` unter `routes`. Willst du eine andere, änderst du sie dort und ebenso bei `APP_URL`.

## Schritt 5 (empfohlen): Kostenloser Schlüssel für die Angebote

Mit dem Schlüssel kannst du in der App unter **Angebote → ⚙︎ Märkte** außer Aldi Süd auch **Aldi Nord**, **Netto (Scottie)** und **denn's Biomarkt** wählen. Ohne Schlüssel gibt es nur Aldi Süd. Neue Märkte erscheinen nach dem nächsten täglichen Abruf, spätestens am nächsten Morgen.

Die Angebote funktionieren auch ohne Schlüssel. Ohne Schlüssel teilt sich deine App die Abruf-Grenze aber mit anderen Cloudflare-Nutzern, die zufällig dieselbe IP-Adresse haben. Mit einem kostenlosen Schlüssel läuft das zuverlässiger:

1. Auf <https://www.prijsprofeet.de/api> unten bei „Kostenlosen Key holen“ deine E-Mail-Adresse eintragen. Damit akzeptierst du die API-Bedingungen.
2. Den Link in der E-Mail öffnen und den Schlüssel kopieren (`pp_live_…`). Er wird nur einmal angezeigt.
3. Den Schlüssel bei Cloudflare als geheime Einstellung hinterlegen:

   ```bash
   npx wrangler secret put PRIJSPROFEET_API_KEY
   ```

   Füge den Schlüssel ein, wenn du danach gefragt wirst, und drücke Enter.

Der Schlüssel liegt nur bei Cloudflare. Er steht nicht im Code und kommt nie zum Handy.

## Schritt 6: Auf dem Handy installieren

1. Öffne die Adresse aus Schritt 4 auf dem Handy.
2. Wähle **Neue Familie** und gib ein: Familienname, deine E-Mail-Adresse, ein Passwort (mindestens 8 Zeichen), deinen Benutzernamen und deine Farbe.
3. Installiere die App:
   - **iPhone (Safari):** Teilen-Symbol → **Zum Home-Bildschirm**.
   - **Android (Chrome):** Menü ⋮ → **App installieren** oder **Zum Startbildschirm hinzufügen**.
4. Tippe unter **Familie → Einladungslink teilen** und schick den Link per Messenger an deine Familie. Jede Person legt damit ihr eigenes Konto an.

**Anmelden auf einem anderen Gerät:** einfach die Adresse öffnen und mit E-Mail und Passwort anmelden.

**Wiederherstellungscode:** Beim Anlegen des Kontos zeigt die App einmal einen Code wie `K7QF-29XM-TR4P` an. Jede Person speichert ihn sich, als Screenshot, im Passwort-Manager oder auf Papier. Unter **Familie → Neuen Wiederherstellungscode erstellen** gibt es jederzeit einen neuen.

**Passwort vergessen:** Auf der Anmeldeseite auf **Passwort vergessen?** tippen und E-Mail-Adresse, Wiederherstellungscode und ein neues Passwort eingeben. Danach ist man angemeldet und bekommt einen neuen Code. Ist der Code weg, tippt die Person, die die Familie angelegt hat, unter **Familie** beim betroffenen Mitglied auf 🔑 und schickt den Link weiter (60 Minuten gültig).

## Schritt 7 (optional, normalerweise nicht nötig): Zusätzlich Link per E-Mail

Normalerweise reicht der Wiederherstellungscode. Wer zusätzlich einen Link per E-Mail anbieten will, trägt in `wrangler.jsonc` bei `"MAIL_FROM"` einen Absender ein, zum Beispiel `"calender@fcerny.dev"`. Ein echtes Postfach braucht der Absender nicht. Außerdem nötig:

1. **Versand für deine Domain freischalten** (einmalig):

   ```bash
   npx wrangler email sending enable fcerny.dev
   ```

   Alternativ im Dashboard: **Compute & AI → Email Service → Email Sending → Onboard Domain**. Cloudflare trägt die nötigen DNS-Einträge (SPF, DKIM) selbst ein. Das dauert 5 bis 15 Minuten.

2. **Empfänger freigeben:** Im **kostenlosen Tarif** verschickt Cloudflare nur an Adressen, die im Konto bestätigt sind. Für jedes Familienmitglied einmal ausführen:

   ```bash
   npx wrangler email routing addresses create name@beispiel.de
   ```

   Die Person bekommt eine Mail von Cloudflare und klickt auf den Bestätigungslink. Bis zu 200 Adressen sind möglich.

   Alternativ kannst du für 5 $ im Monat den Tarif **Workers Paid** buchen. Dann gehen Mails an jede Adresse (3.000 Mails im Monat inklusive), und dieser Schritt entfällt.

3. **Ausprobieren:** Auf der Anmeldeseite auf **Passwort vergessen?** tippen und die eigene Adresse eingeben.

Danach `npm run deploy`. Im Dialog „Passwort vergessen?“ erscheint dann zusätzlich **Stattdessen Link per E-Mail**. Zum Abschalten setzt du wieder `"MAIL_FROM": ""`.

So schützt die App das Zurücksetzen:
- Der Link gilt 30 Minuten und nur einmal.
- Pro Konto geht höchstens alle 5 Minuten eine Mail raus.
- Die App sagt nie, ob es zu einer Adresse ein Konto gibt.
- Nach dem Zurücksetzen sind alle Geräte abgemeldet.

Kommt keine Mail an, findest du die Fehlermeldung im Cloudflare-Dashboard unter **Workers & Pages → familienkalender → Logs**. `E_RECIPIENT_PLAN_RESTRICTED` heißt: Die Adresse ist noch nicht bestätigt (Schritt 3). `E_SENDER_DOMAIN_NOT_AVAILABLE` heißt: Die Domain ist nicht freigeschaltet (Schritt 1).

## Feiertage und Schulferien

Der Kalender zeigt die gesetzlichen Feiertage in Bayern, besondere Tage wie Muttertag, Advent oder Heiligabend und die bayerischen Schulferien. Über ⚙︎ oben rechts im Kalender blendest du einzelne Arten aus. Die Einstellung gilt pro Handy.

Die Schulferien kommen von der freien [OpenHolidays API](https://www.openholidaysapi.org). Die App holt sie einmal pro Woche, dafür ist nichts einzurichten. Für ein anderes Bundesland änderst du in `wrangler.jsonc` den Wert `"HOLIDAY_REGION"`, zum Beispiel `"DE-BW"`. Die Feiertage sind derzeit nur für Bayern berechnet.

## Tipps für die Einkaufsliste

- **Mehrere Artikel auf einmal:** „Milch, 2 Butter, 500 g Hack“ eintippen und auf ＋ tippen. Das ergibt drei Einträge mit Mengen.
- **Vorschläge:** Beim Tippen erscheinen passende Artikel aus früheren Einkäufen. Ein Tipp genügt, die Tastatur bleibt offen. Eine vorangestellte Menge („2 bu…“) wird übernommen.
- **Häufig:** Ist das Feld leer, stehen die am häufigsten gekauften Artikel als Knöpfe darunter.
- **Diktieren:** Auf der Handy-Tastatur das Mikrofon antippen und „Milch, Butter, Brot“ sagen.
- **Vorschläge aufräumen:** ⋯ oben rechts → **Vorschläge verwalten**.

## Haushalt: Vorrat und Fristen

- **Vorrat:** Unter 🏠 **Haushalt → Vorrat** trägst du mit ＋ ein, was ihr da habt, zum Beispiel „Nudeln, Keller, 3 Pck., knapp ab 1“. Mit − und + zählst du mit. Wird etwas knapp, erscheint oben **„🛒 Alle auf die Liste“**.
- **Fristen:** Unter **Haushalt → Fristen** gibt es Vorlagen für TÜV, Reisepass, Versicherung und mehr. Ab der Vorwarnzeit stehen sie unter „Bald fällig“, mit roter Zahl am Reiter. **✓ Erledigt** setzt wiederkehrende Fristen automatisch auf den nächsten Termin.

## Ohne Netz einkaufen

Im Supermarkt ohne Empfang kannst du ganz normal abhaken und Artikel hinzufügen. Oben steht dann „Keine Verbindung“, wartende Einträge haben ein ⏳. Sobald wieder Netz da ist, gleicht die App alles ab. Die App öffnet sich auch ohne Netz, sie zeigt dann den zuletzt geladenen Stand.

## Später: Änderungen hochladen

Nach jeder Änderung am Code genügt:

```bash
npm run deploy
```

## Was kostet das?

Nichts, solange ihr im kostenlosen Tarif bleibt. Die Grenzen sind großzügig:

| Grenze (kostenlos) | Typischer Verbrauch einer Familie |
|---|---|
| 100.000 Worker-Anfragen pro Tag | Eine geöffnete App fragt alle 3 s nach Änderungen, also etwa 1.200 pro Stunde. Bei 4 Personen mit je 1 Stunde Nutzung am Tag sind das etwa 5.000. |
| 5 Mio. gelesene und 100.000 geschriebene Datenbankzeilen pro Tag | wenige Tausend |
| 5 GB Datenbank | wenige MB |

Die Abfrage alle 3 Sekunden läuft nur, solange die App im Vordergrund geöffnet ist. Wird die Grenze doch einmal erreicht, antwortet die App bis Mitternacht (UTC) mit Fehlern. Es entstehen keine Kosten, weil der kostenlose Tarif keine Zahlungsdaten hat.

## Probleme?

- **„Die Angebote konnten gerade nicht aktualisiert werden“:** Die Quelle war kurz nicht erreichbar. Die App versucht es später von selbst erneut. Die Protokolle findest du im Cloudflare-Dashboard unter **Workers & Pages → familienkalender → Logs**.
- **Beispieldaten statt echter Angebote:** In `wrangler.jsonc` muss `"OFFERS_SOURCE": "prijsprofeet"` stehen.
- **Datenbank-Fehler nach einem Update:** Führe `npm run db:migrate:remote` aus.
