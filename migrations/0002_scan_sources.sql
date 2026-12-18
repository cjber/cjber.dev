-- Page hashes so the scanner skips the AI call when a source has not changed.
CREATE TABLE IF NOT EXISTS scan_sources (
  name TEXT PRIMARY KEY,
  content_hash TEXT NOT NULL,
  checked_at TEXT NOT NULL
);
