ALTER TABLE devices ADD COLUMN credential_hash TEXT CHECK(credential_hash IS NULL OR length(credential_hash)=64);
ALTER TABLE devices ADD COLUMN registered_by TEXT REFERENCES users(id);
ALTER TABLE devices ADD COLUMN approved_at TEXT;
CREATE UNIQUE INDEX devices_credential_idx ON devices(credential_hash) WHERE credential_hash IS NOT NULL;
CREATE INDEX device_sessions_idx ON user_sessions(device_id,revoked_at,expires_at);
CREATE TABLE device_policy (
 id INTEGER PRIMARY KEY CHECK(id=1),enforce INTEGER NOT NULL CHECK(enforce IN (0,1)),updated_at TEXT,updated_by TEXT REFERENCES users(id)
) STRICT;
INSERT INTO device_policy(id,enforce) VALUES(1,0);
INSERT INTO permissions VALUES ('devices.read','Read device registration and session information'),('devices.manage','Approve/revoke devices and control device enforcement');
INSERT INTO role_permissions VALUES ('ADMIN','devices.read'),('SUPERADMIN','devices.read'),('SUPERADMIN','devices.manage');
