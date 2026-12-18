CREATE TABLE IF NOT EXISTS zoom_creation (
  webinar_id TEXT PRIMARY KEY, request_hash TEXT NOT NULL, status TEXT NOT NULL,
  event_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
