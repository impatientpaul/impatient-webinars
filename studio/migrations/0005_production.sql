CREATE TABLE IF NOT EXISTS production (
  webinar_id TEXT PRIMARY KEY REFERENCES webinars(id),
  data TEXT NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
