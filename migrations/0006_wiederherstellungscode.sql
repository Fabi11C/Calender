-- Wiederherstellungscode: wird einmal angezeigt, gespeichert nur als Hash (wie das Passwort).
ALTER TABLE members ADD COLUMN recovery_hash TEXT;
