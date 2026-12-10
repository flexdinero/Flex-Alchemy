CREATE TABLE IF NOT EXISTS recovery_operations (
 id TEXT PRIMARY KEY,
 owner_id TEXT NOT NULL,
 original_run_id TEXT NOT NULL REFERENCES runs(id),
 retry_run_id TEXT NOT NULL REFERENCES runs(id),
 data TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(owner_id,original_run_id)
);
CREATE INDEX IF NOT EXISTS recovery_operations_owner ON recovery_operations(owner_id,created_at);
CREATE TRIGGER IF NOT EXISTS recovery_operations_immutable_update BEFORE UPDATE ON recovery_operations BEGIN SELECT RAISE(ABORT,'Recovery audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS recovery_operations_immutable_delete BEFORE DELETE ON recovery_operations BEGIN SELECT RAISE(ABORT,'Recovery audit is append-only'); END;
