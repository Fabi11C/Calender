# So stellst du die App online

Das dauert beim ersten Mal etwa 20 Minuten. Alles läuft im kostenlosen Tarif von Cloudflare.

## Was du brauchst

- Einen Computer mit Windows, macOS oder Linux.
- **Node.js** (Version 20 oder neuer): <https://nodejs.org>, dort die „LTS“-Version installieren.
- Ein **kostenloses Cloudflare-Konto**: <https://dash.cloudflare.com/sign-up>.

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

Am Ende steht eine Adresse wie `https://familienkalender.DEIN-NAME.workers.dev`. Das ist deine App.

## Schritt 5 (empfohlen): Kostenloser Schlüssel für die Angebote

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

**Passwort vergessen:** Die Person, die die Familie angelegt hat, tippt unter **Familie** beim betroffenen Mitglied auf 🔑 und schickt den Link weiter. Er gilt 60 Minuten. Wer die Familie angelegt hat und das eigene Passwort vergisst, braucht ein Gerät, auf dem er oder sie noch angemeldet ist: dort unter **Familie → E-Mail oder Passwort ändern** oder über **Auf weiterem Gerät anmelden**.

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

## Eigene Adresse (optional)

Hast du eine eigene Domain bei Cloudflare, kannst du sie im Cloudflare-Dashboard unter **Workers & Pages → familienkalender → Settings → Domains & Routes** hinzufügen.

## Probleme?

- **„Die Angebote konnten gerade nicht aktualisiert werden“:** Die Quelle war kurz nicht erreichbar. Die App versucht es später von selbst erneut. Die Protokolle findest du im Cloudflare-Dashboard unter **Workers & Pages → familienkalender → Logs**.
- **Beispieldaten statt echter Angebote:** In `wrangler.jsonc` muss `"OFFERS_SOURCE": "prijsprofeet"` stehen.
- **Datenbank-Fehler nach einem Update:** Führe `npm run db:migrate:remote` aus.
