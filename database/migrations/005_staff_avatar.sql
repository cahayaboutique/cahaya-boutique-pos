CREATE TABLE staff_avatars (
 user_id TEXT PRIMARY KEY REFERENCES users(id),
 png BLOB NOT NULL CHECK(length(png) BETWEEN 60 AND 160000),
 updated_at TEXT NOT NULL
) STRICT;
