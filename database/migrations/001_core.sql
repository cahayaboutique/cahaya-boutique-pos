CREATE TABLE roles (
  id TEXT PRIMARY KEY, label TEXT NOT NULL UNIQUE, description TEXT NOT NULL
) STRICT;
INSERT INTO roles VALUES
 ('SUPERADMIN','Developer','Technical administration; no implicit business permissions'),
 ('ADMIN','Owner','Business administration'),
 ('KASIR','Kasir','Cashier'),
 ('STOKER','Stoker','Inventory');
CREATE TABLE permissions (
  code TEXT PRIMARY KEY, description TEXT NOT NULL
) STRICT;
CREATE TABLE role_permissions (
  role_id TEXT NOT NULL REFERENCES roles(id),
  permission_code TEXT NOT NULL REFERENCES permissions(code),
  PRIMARY KEY(role_id, permission_code)
) STRICT;
CREATE TABLE users (
  id TEXT PRIMARY KEY, username TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(trim(username)) BETWEEN 1 AND 100),
  password_hash TEXT NOT NULL CHECK(length(password_hash)>0),
  role_id TEXT NOT NULL REFERENCES roles(id),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE user_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  full_name TEXT NOT NULL, gender TEXT,
  avatar_type TEXT NOT NULL DEFAULT 'builtin' CHECK(avatar_type IN ('builtin','personal')),
  avatar_style TEXT NOT NULL DEFAULT 'neutral', avatar_path TEXT,
  updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE devices (
  id TEXT PRIMARY KEY, label TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','revoked')),
  approved_by TEXT REFERENCES users(id), created_at TEXT NOT NULL, last_seen_at TEXT
) STRICT;
CREATE TABLE user_sessions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  device_id TEXT REFERENCES devices(id), token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT
) STRICT;
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY, actor_user_id TEXT REFERENCES users(id),
  actor_role TEXT REFERENCES roles(id), device_id TEXT REFERENCES devices(id),
  action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT,
  before_json TEXT CHECK(before_json IS NULL OR json_valid(before_json)),
  after_json TEXT CHECK(after_json IS NULL OR json_valid(after_json)),
  reason TEXT, created_at TEXT NOT NULL
) STRICT;
CREATE INDEX audit_entity_idx ON audit_logs(entity_type, entity_id, created_at);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_logs
BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_logs
BEGIN SELECT RAISE(ABORT,'audit is append-only'); END;
CREATE TABLE sync_queue (
  event_id TEXT PRIMARY KEY, idempotency_key TEXT NOT NULL UNIQUE,
  aggregate_type TEXT NOT NULL, aggregate_id TEXT NOT NULL,
  operation TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json)),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','acked','error')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
  created_at TEXT NOT NULL, next_attempt_at TEXT, acked_at TEXT, last_error TEXT,
  CHECK((status='acked' AND acked_at IS NOT NULL) OR (status<>'acked' AND acked_at IS NULL))
) STRICT;
CREATE INDEX sync_pending_idx ON sync_queue(status,next_attempt_at,created_at);
