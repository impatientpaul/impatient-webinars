CREATE TABLE IF NOT EXISTS question_reviews (
 id TEXT PRIMARY KEY,
 webinar_id TEXT NOT NULL REFERENCES webinars(id),
 token_hash TEXT NOT NULL UNIQUE,
 snapshot TEXT NOT NULL,
 response TEXT,
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL,
 expires_at TEXT NOT NULL,
 revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS question_reviews_webinar ON question_reviews(webinar_id);
