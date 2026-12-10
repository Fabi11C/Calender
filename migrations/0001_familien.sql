-- Familien und Mitglieder. Bewusst sparsam: nur Name und Farbe pro Person.
CREATE TABLE families (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  invite_token TEXT NOT NULL UNIQUE,
  rev INTEGER NOT NULL DEFAULT 0,          -- Änderungszähler für Live-Aktualisierung
  created_at INTEGER NOT NULL
);

CREATE TABLE members (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  is_owner INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_members_family ON members(family_id);

-- Sitzungen: gespeichert wird nur der SHA-256-Hash des Tokens.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_member ON sessions(member_id);

-- Kurzlebige Links, um ein weiteres Gerät desselben Mitglieds anzumelden.
CREATE TABLE device_links (
  token_hash TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
