-- Konten: Anmeldung mit E-Mail und Passwort. Der Benutzername ist members.name.
-- Die E-Mail-Adresse dient nur der Anmeldung und ist für andere Mitglieder unsichtbar.
ALTER TABLE members ADD COLUMN email TEXT;
ALTER TABLE members ADD COLUMN password_hash TEXT;   -- "pbkdf2-sha256$Durchgänge$Salz$Hash"
ALTER TABLE members ADD COLUMN failed_logins INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN locked_until INTEGER;
CREATE UNIQUE INDEX idx_members_email ON members(email) WHERE email IS NOT NULL;

-- Einmal-Links: 'device' = weiteres Gerät anmelden, 'reset' = neues Passwort setzen.
ALTER TABLE device_links ADD COLUMN purpose TEXT NOT NULL DEFAULT 'device';
