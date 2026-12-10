-- Termine. Datum/Uhrzeit als lokale Werte ("2026-12-24", "18:30") in der Zeitzone der Familie.
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  all_day INTEGER NOT NULL DEFAULT 0,
  start_date TEXT NOT NULL,
  start_time TEXT,              -- NULL bei ganztägigen Terminen
  end_date TEXT NOT NULL,       -- bei ganztägigen Terminen: letzter Tag (einschließlich)
  end_time TEXT,
  freq TEXT,                    -- NULL, 'daily', 'weekly', 'monthly', 'yearly'
  interval INTEGER NOT NULL DEFAULT 1,
  until TEXT,                   -- letzter möglicher Tag der Serie
  exdates TEXT NOT NULL DEFAULT '[]', -- JSON-Liste gelöschter Einzeltermine
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_events_family_start ON events(family_id, start_date);

CREATE TABLE event_members (
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, member_id)
);
CREATE INDEX idx_event_members_member ON event_members(member_id);
