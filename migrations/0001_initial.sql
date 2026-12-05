PRAGMA foreign_keys = ON;

CREATE TABLE players (
  id TEXT PRIMARY KEY,
  github_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE invitations (
  github_login TEXT PRIMARY KEY COLLATE NOCASE,
  claimed_by TEXT UNIQUE REFERENCES players(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE auth_sessions (
  token_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  expires_at INTEGER NOT NULL
);
CREATE INDEX auth_sessions_player ON auth_sessions(player_id);

CREATE TABLE oauth_states (
  state_hash TEXT PRIMARY KEY,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE saves (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  state TEXT NOT NULL CHECK(json_valid(state)),
  revision INTEGER NOT NULL DEFAULT 0,
  session_id TEXT,
  sequence INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL,
  active_until INTEGER NOT NULL DEFAULT 0,
  gather_tokens REAL NOT NULL DEFAULT 10,
  gather_at INTEGER NOT NULL,
  receipt_digest TEXT,
  receipt TEXT,
  updated_at INTEGER NOT NULL
);
