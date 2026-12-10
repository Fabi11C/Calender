-- Schulferien (öffentliche Daten von OpenHolidays, Lizenz ODbL), je Region zwischengespeichert.
CREATE TABLE school_holidays (
  region TEXT NOT NULL,          -- z. B. 'DE-BY'
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,        -- letzter Ferientag (einschließlich)
  name TEXT NOT NULL,
  PRIMARY KEY (region, start_date, name)
);
CREATE TABLE school_holiday_sources (
  region TEXT PRIMARY KEY,
  fetched_at INTEGER,
  last_attempt_at INTEGER,
  last_error TEXT
);
