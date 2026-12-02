-- Griffe Food only. No references or bindings to Cube Data MAIN.
ALTER TABLE brands ADD COLUMN active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1));
ALTER TABLE brands ADD COLUMN config_version INTEGER NOT NULL DEFAULT 1 CHECK(config_version > 0);
ALTER TABLE brands ADD COLUMN config_hash TEXT NOT NULL DEFAULT '';
CREATE TRIGGER brands_configuration_revision
BEFORE UPDATE ON brands
WHEN NEW.config_version < OLD.config_version OR
  (OLD.config_hash <> '' AND NEW.config_hash <> OLD.config_hash
  AND NEW.config_version <= OLD.config_version)
BEGIN
  SELECT RAISE(ABORT, 'CONFIG_VERSION_MUST_INCREASE');
END;

CREATE TABLE access_users (
  subject TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('admin','manager','viewer','operator')),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE user_brand_access (
  subject TEXT NOT NULL REFERENCES access_users(subject),
  brand_id TEXT NOT NULL REFERENCES brands(id),
  PRIMARY KEY(subject,brand_id)
);
ALTER TABLE opening_checks ADD COLUMN subject_id TEXT;
ALTER TABLE opening_checks ADD COLUMN idempotency_key TEXT;
ALTER TABLE opening_checks ADD COLUMN payload_hash TEXT;
ALTER TABLE opening_checks ADD COLUMN config_version INTEGER;
CREATE UNIQUE INDEX opening_check_idempotency
  ON opening_checks(subject_id,idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL,
  action TEXT NOT NULL,
  brand_id TEXT REFERENCES brands(id),
  check_id TEXT REFERENCES opening_checks(id),
  occurred_at TEXT NOT NULL
);
CREATE INDEX audit_events_by_date ON audit_events(occurred_at,subject_id);
ALTER TABLE opening_alerts ADD COLUMN resolved_at TEXT;
CREATE TABLE backend_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO backend_metadata VALUES ('territory','GRIFFE_FOOD'),('schema_version','4');
