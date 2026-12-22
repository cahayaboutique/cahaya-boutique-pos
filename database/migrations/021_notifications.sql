INSERT INTO permissions VALUES ('notifications.read','Read authorized local operational notifications');
INSERT INTO role_permissions SELECT id,'notifications.read' FROM roles;
CREATE TABLE notification_reads (
 user_id TEXT NOT NULL REFERENCES users(id),
 notice_id TEXT NOT NULL,
 revision TEXT NOT NULL,
 read_at TEXT NOT NULL,
 PRIMARY KEY(user_id,notice_id)
) STRICT;
CREATE INDEX notifications_reads_time ON notification_reads(read_at);
