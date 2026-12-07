ALTER TABLE players ADD COLUMN disabled_at INTEGER;
ALTER TABLE players ADD COLUMN social_seen_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN away INTEGER NOT NULL DEFAULT 0;
ALTER TABLE saves ADD COLUMN worker_bonus REAL NOT NULL DEFAULT 0;

CREATE TABLE fellowship (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  worker_bonus REAL NOT NULL DEFAULT 0
);
INSERT INTO fellowship(id) VALUES(1);

CREATE TABLE members (
  player_id TEXT PRIMARY KEY REFERENCES players(id),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1))
);
INSERT INTO members(player_id) SELECT id FROM players;

CREATE TABLE projects (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  required TEXT NOT NULL CHECK(json_valid(required)),
  supplied TEXT NOT NULL CHECK(json_valid(supplied)),
  revision INTEGER NOT NULL DEFAULT 0,
  completed_at INTEGER
);
INSERT INTO projects(id, name, description, required, supplied) VALUES
 (1, 'Common Workshop', 'A place to share tools and make every pair of hands more productive.', '{"food":100,"wood":200}', '{"food":0,"wood":0}'),
 (2, 'Fellowship Kitchen', 'A warm table for every settlement in the fellowship.', '{"food":400,"wood":300,"stone":150}', '{"food":0,"wood":0,"stone":0}'),
 (3, 'Reading Room', 'Collect what we have learned, and leave it for those who follow.', '{"wood":600,"stone":400,"knowledge":200}', '{"wood":0,"stone":0,"knowledge":0}');

CREATE TABLE contributions (
  player_id TEXT NOT NULL REFERENCES players(id),
  command_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL UNIQUE,
  intent_hash TEXT NOT NULL,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  resource TEXT NOT NULL,
  amount INTEGER NOT NULL CHECK(amount > 0),
  receipt TEXT NOT NULL CHECK(json_valid(receipt)),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(player_id, command_id)
);
CREATE INDEX contributions_project ON contributions(project_id, created_at);

CREATE TABLE fellowship_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id TEXT REFERENCES players(id),
  project_id INTEGER REFERENCES projects(id),
  kind TEXT NOT NULL,
  detail TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  completion_key INTEGER UNIQUE
);

CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id TEXT NOT NULL REFERENCES players(id),
  command_id TEXT NOT NULL,
  text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 300),
  created_at INTEGER NOT NULL,
  UNIQUE(player_id, command_id)
);
CREATE INDEX messages_player_time ON messages(player_id, created_at);
