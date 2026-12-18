ALTER TABLE webinars ADD COLUMN deleted_at TEXT;
CREATE TABLE IF NOT EXISTS webinar_operations(webinar_id TEXT PRIMARY KEY,token TEXT NOT NULL,expires INTEGER NOT NULL);
