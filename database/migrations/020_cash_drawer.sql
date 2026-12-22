INSERT INTO permissions VALUES ('cash.drawer.record','Record manual cash movements in own open shift'),('cash.drawer.read','Monitor all cashier cash drawers');
INSERT INTO role_permissions VALUES ('KASIR','cash.drawer.record'),('ADMIN','cash.drawer.record'),('SUPERADMIN','cash.drawer.record'),('ADMIN','cash.drawer.read'),('SUPERADMIN','cash.drawer.read');
CREATE TABLE cash_drawer_movements (
 id TEXT PRIMARY KEY,request_id TEXT NOT NULL UNIQUE,shift_id TEXT NOT NULL REFERENCES cash_shifts(id),
 actor_id TEXT NOT NULL REFERENCES users(id),kind TEXT NOT NULL CHECK(kind IN ('IN','OUT','DEPOSIT')),
 amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 1000000000),
 reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 200),
 created_at TEXT NOT NULL
) STRICT;
CREATE INDEX drawer_shift_idx ON cash_drawer_movements(shift_id,created_at,id);
CREATE INDEX drawer_time_idx ON cash_drawer_movements(created_at);
CREATE TRIGGER drawer_no_update BEFORE UPDATE ON cash_drawer_movements BEGIN SELECT RAISE(ABORT,'Cash drawer history is append-only'); END;
CREATE TRIGGER drawer_no_delete BEFORE DELETE ON cash_drawer_movements BEGIN SELECT RAISE(ABORT,'Cash drawer history is append-only'); END;
CREATE TRIGGER drawer_open_owner BEFORE INSERT ON cash_drawer_movements WHEN NOT EXISTS(SELECT 1 FROM cash_shifts s WHERE s.id=NEW.shift_id AND s.cashier_id=NEW.actor_id AND s.closed_at IS NULL) BEGIN SELECT RAISE(ABORT,'Require own open shift'); END;
CREATE VIEW cash_drawer_totals AS SELECT shift_id,
 SUM(CASE WHEN kind='IN' THEN amount ELSE 0 END) AS cash_in,
 SUM(CASE WHEN kind='OUT' THEN amount ELSE 0 END) AS cash_out,
 SUM(CASE WHEN kind='DEPOSIT' THEN amount ELSE 0 END) AS deposits
 FROM cash_drawer_movements GROUP BY shift_id;
CREATE VIEW cash_drawer_balances AS SELECT sh.*,
 COALESCE(d.cash_in,0) AS cash_in,COALESCE(d.cash_out,0) AS cash_out,COALESCE(d.deposits,0) AS deposits,
 COALESCE((SELECT SUM(p.amount) FROM pos_payments p JOIN pos_sales s ON s.id=p.sale_id WHERE s.shift_id=sh.id AND p.method='CASH'),0)
 + COALESCE((SELECT SUM(r.difference) FROM sale_return_settlements r WHERE r.shift_id=sh.id AND r.method='CASH'),0) AS net_cash_sales,
 COALESCE(sh.expected_cash,sh.opening_cash
 + COALESCE((SELECT SUM(p.amount) FROM pos_payments p JOIN pos_sales s ON s.id=p.sale_id WHERE s.shift_id=sh.id AND p.method='CASH'),0)
 + COALESCE((SELECT SUM(r.difference) FROM sale_return_settlements r WHERE r.shift_id=sh.id AND r.method='CASH'),0)
 + COALESCE(d.cash_in,0)-COALESCE(d.cash_out,0)-COALESCE(d.deposits,0)) AS drawer_expected
 FROM cash_shifts sh LEFT JOIN cash_drawer_totals d ON d.shift_id=sh.id;
