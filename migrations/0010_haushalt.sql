-- Vorrat: was im Haushalt vorrätig ist.
CREATE TABLE pantry_items (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',   -- z. B. Keller, Kühlschrank, Tiefkühler
  amount REAL NOT NULL DEFAULT 1,
  unit TEXT NOT NULL DEFAULT '',
  min_amount REAL,                     -- darunter gilt der Artikel als knapp
  best_before TEXT,                    -- Mindesthaltbarkeit (JJJJ-MM-TT)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_pantry_family ON pantry_items(family_id);

-- Fristen: TÜV, Versicherungen, Ausweise, Wartungen …
CREATE TABLE deadlines (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  due_date TEXT NOT NULL,
  remind_days INTEGER NOT NULL DEFAULT 30,  -- ab wie vielen Tagen vorher „bald fällig“
  repeat_months INTEGER,                     -- z. B. 24 für den TÜV; NULL = einmalig
  member_id TEXT REFERENCES members(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_deadlines_family ON deadlines(family_id, due_date);

-- Offline-Modus: Kennung, die das Gerät vergibt, damit ein wiederholt gesendeter Artikel nicht doppelt entsteht.
ALTER TABLE shopping_items ADD COLUMN client_id TEXT;
CREATE UNIQUE INDEX idx_items_client ON shopping_items(family_id, client_id) WHERE client_id IS NOT NULL;
