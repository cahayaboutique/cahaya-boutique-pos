CREATE TABLE IF NOT EXISTS replicated_events(
 source TEXT NOT NULL,
 event_id TEXT NOT NULL,
 idempotency_key TEXT NOT NULL,
 aggregate_type TEXT NOT NULL,
 aggregate_id TEXT NOT NULL,
 operation TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 event_json TEXT NOT NULL CHECK(json_valid(event_json)),
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 created_at TEXT NOT NULL,
 received_at TEXT NOT NULL,
 PRIMARY KEY(source,event_id),
 UNIQUE(source,idempotency_key)
);
CREATE INDEX IF NOT EXISTS replicated_type_idx ON replicated_events(source,aggregate_type,created_at);
