-- D1 schema for the /ev scanner (database cjber-ev).
CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  operator TEXT NOT NULL,
  data TEXT NOT NULL,          -- Offer JSON
  ev TEXT,                     -- EvResult JSON
  ev_value REAL,               -- EvResult.ev, for sorting
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS offers_active_ev ON offers(active, ev_value DESC);

CREATE TABLE IF NOT EXISTS scans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  sources INTEGER NOT NULL DEFAULT 0,
  offers INTEGER NOT NULL DEFAULT 0,
  errors TEXT NOT NULL DEFAULT '[]' -- [{source, error}]
);

CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  offer_id TEXT,
  operator TEXT NOT NULL,
  claimed_at TEXT NOT NULL,
  deposit REAL NOT NULL,
  bonus REAL NOT NULL DEFAULT 0,
  cashout REAL,
  status TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS claims_operator ON claims(operator);
