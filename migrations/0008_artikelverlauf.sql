-- Bisher eingetragene Artikel je Familie, für Vorschläge und häufige Artikel.
CREATE TABLE item_history (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  key TEXT NOT NULL,              -- vereinfachter Name (klein, Leerzeichen bereinigt)
  name TEXT NOT NULL,             -- zuletzt verwendete Schreibweise
  quantity TEXT NOT NULL DEFAULT '',
  uses INTEGER NOT NULL DEFAULT 1,
  last_used INTEGER NOT NULL,
  PRIMARY KEY (family_id, key)
);

-- Vorhandene Artikel übernehmen, damit es gleich Vorschläge gibt.
INSERT OR IGNORE INTO item_history (family_id, key, name, quantity, uses, last_used)
  SELECT family_id, lower(trim(name)), name, quantity, COUNT(*), MAX(created_at)
    FROM shopping_items GROUP BY family_id, lower(trim(name));
