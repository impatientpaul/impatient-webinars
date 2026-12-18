CREATE TABLE IF NOT EXISTS account_setups (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE REFERENCES users(email),
  expires INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
