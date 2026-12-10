-- Zwischengespeicherte Angebote (öffentliche Daten, nicht familienbezogen).
CREATE TABLE offers (
  id TEXT PRIMARY KEY,
  retailer TEXT NOT NULL,             -- z. B. 'aldi_sued', später 'edeka'
  name TEXT NOT NULL,
  brand TEXT,
  price REAL,
  original_price REAL,
  quantity TEXT,
  unit_price REAL,
  unit TEXT,
  valid_from TEXT,
  valid_until TEXT,
  valid_until_estimated INTEGER NOT NULL DEFAULT 0,
  category TEXT,
  product_url TEXT,
  search TEXT NOT NULL,               -- vereinfachter Suchtext (Name + Marke)
  is_sample INTEGER NOT NULL DEFAULT 0,
  fetched_at INTEGER NOT NULL
);
CREATE INDEX idx_offers_retailer ON offers(retailer, valid_until);

-- Abrufstatus je Händler (für „höchstens einmal täglich“).
CREATE TABLE offer_sources (
  retailer TEXT PRIMARY KEY,
  last_success_day TEXT,
  last_success_at INTEGER,
  last_attempt_at INTEGER,
  last_error TEXT,
  offer_count INTEGER NOT NULL DEFAULT 0,
  is_sample INTEGER NOT NULL DEFAULT 0
);
