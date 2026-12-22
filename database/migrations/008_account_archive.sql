CREATE TABLE archived_accounts (
 user_id TEXT PRIMARY KEY REFERENCES users(id),
 archived_at TEXT NOT NULL,
 archived_by TEXT NOT NULL REFERENCES users(id)
) STRICT;
CREATE TRIGGER archive_protect_account BEFORE INSERT ON archived_accounts
WHEN NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.user_id AND active=0 AND role_id IN ('ADMIN','KASIR','STOKER'))
BEGIN SELECT RAISE(ABORT,'Only inactive non-Superadmin accounts may be archived'); END;
CREATE TRIGGER archive_prevent_activation BEFORE UPDATE OF active ON users
WHEN NEW.active=1 AND EXISTS (SELECT 1 FROM archived_accounts WHERE user_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'Restore archived account before activation'); END;
