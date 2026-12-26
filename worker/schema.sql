-- One row per synced record (course, level, word, progress, day stat, setting, media file).
CREATE TABLE IF NOT EXISTS records (
  tbl TEXT NOT NULL,
  key TEXT NOT NULL,
  data TEXT,
  deleted INTEGER NOT NULL DEFAULT 0,
  seq INTEGER NOT NULL,
  -- when the record was last edited, on the device that edited it; newer edits win
  u INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tbl, key)
);
CREATE INDEX IF NOT EXISTS idx_records_seq ON records (seq);

-- Audio and image files.
CREATE TABLE IF NOT EXISTS media (
  key TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  bytes BLOB NOT NULL
);
