ALTER TABLE players ADD COLUMN name_key TEXT;
UPDATE players SET name_key = lower(name);
CREATE UNIQUE INDEX players_name_key ON players(name_key);

CREATE TABLE credentials (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE access_codes (
  code_hash TEXT PRIMARY KEY,
  created_by TEXT NOT NULL REFERENCES players(id),
  target_id TEXT REFERENCES players(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  claimed_by TEXT REFERENCES players(id),
  claim_nonce TEXT,
  revoked_at INTEGER
);
CREATE INDEX access_codes_created ON access_codes(created_at);

CREATE TABLE auth_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
