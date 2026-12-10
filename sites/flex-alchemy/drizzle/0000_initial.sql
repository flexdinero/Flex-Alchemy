CREATE TABLE IF NOT EXISTS missions (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 data TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS missions_owner ON missions(owner_id, created_at);
CREATE TABLE IF NOT EXISTS runs (
 id TEXT PRIMARY KEY,
 mission_id TEXT NOT NULL REFERENCES missions(id),
 owner_id TEXT NOT NULL,
 revision TEXT NOT NULL,
 data TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS runs_owner_mission ON runs(owner_id, mission_id, created_at);
CREATE TABLE IF NOT EXISTS events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 run_id TEXT NOT NULL REFERENCES runs(id),
 owner_id TEXT NOT NULL,
 type TEXT NOT NULL,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS evidence (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 run_id TEXT NOT NULL REFERENCES runs(id),
 owner_id TEXT NOT NULL,
 data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS artifacts (
 run_id TEXT PRIMARY KEY REFERENCES runs(id),
 owner_id TEXT NOT NULL,
 data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_owner_run ON events(owner_id,run_id,id);
CREATE INDEX IF NOT EXISTS evidence_owner_run ON evidence(owner_id,run_id,id);
