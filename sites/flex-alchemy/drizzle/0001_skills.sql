CREATE TABLE IF NOT EXISTS skill_versions (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 name TEXT NOT NULL,
 version INTEGER NOT NULL,
 data TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(owner_id,name,version)
);
CREATE INDEX IF NOT EXISTS skills_owner_name ON skill_versions(owner_id,name,version);
CREATE TABLE IF NOT EXISTS command_runs (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 skill_id TEXT NOT NULL,
 data TEXT NOT NULL,
 artifact TEXT,
 sources TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS commands_owner_skill ON command_runs(owner_id,skill_id,created_at);
CREATE TABLE IF NOT EXISTS command_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 run_id TEXT NOT NULL REFERENCES command_runs(id),
 owner_id TEXT NOT NULL,
 type TEXT NOT NULL,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS command_evidence (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 run_id TEXT NOT NULL REFERENCES command_runs(id),
 owner_id TEXT NOT NULL,
 data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS command_events_owner_run ON command_events(owner_id,run_id,id);
CREATE INDEX IF NOT EXISTS command_evidence_owner_run ON command_evidence(owner_id,run_id,id);
CREATE TRIGGER IF NOT EXISTS skill_versions_immutable_update BEFORE UPDATE ON skill_versions BEGIN SELECT RAISE(ABORT,'Skill versions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS skill_versions_immutable_delete BEFORE DELETE ON skill_versions BEGIN SELECT RAISE(ABORT,'Skill versions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS command_events_immutable_update BEFORE UPDATE ON command_events BEGIN SELECT RAISE(ABORT,'Command audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS command_events_immutable_delete BEFORE DELETE ON command_events BEGIN SELECT RAISE(ABORT,'Command audit is append-only'); END;
