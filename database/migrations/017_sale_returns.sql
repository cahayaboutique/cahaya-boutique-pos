CREATE TABLE sale_returns (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 request_id TEXT NOT NULL UNIQUE, sale_id TEXT NOT NULL, variant_id TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
 replacement_id TEXT REFERENCES product_variants(id), replacement_qty INTEGER NOT NULL CHECK(replacement_qty>=0),
 replacement_price INTEGER NOT NULL CHECK(replacement_price>=0), replacement_name TEXT,
 reason TEXT NOT NULL, requested_by TEXT NOT NULL REFERENCES users(id), requested_at TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('PENDING','INSPECTED','APPROVED','REJECTED','CANCELLED','COMPLETED')),
 condition TEXT CHECK(condition IN ('SELLABLE','DAMAGED')), inspected_by TEXT REFERENCES users(id), inspected_at TEXT,
 approved_by TEXT REFERENCES users(id), approved_at TEXT, decision_note TEXT,
 FOREIGN KEY(sale_id,variant_id) REFERENCES pos_sale_items(sale_id,variant_id),
 CHECK((replacement_id IS NULL AND replacement_qty=0 AND replacement_price=0 AND replacement_name IS NULL) OR (replacement_id IS NOT NULL AND replacement_qty>0 AND replacement_name IS NOT NULL))
) STRICT;
CREATE INDEX sale_returns_sale ON sale_returns(sale_id,variant_id,status);
CREATE TABLE sale_return_settlements(
 return_id INTEGER PRIMARY KEY REFERENCES sale_returns(id),
 shift_id TEXT NOT NULL REFERENCES cash_shifts(id), processed_by TEXT NOT NULL REFERENCES users(id), processed_at TEXT NOT NULL,
 returned_value INTEGER NOT NULL CHECK(returned_value>=0), replacement_value INTEGER NOT NULL CHECK(replacement_value>=0),
 difference INTEGER NOT NULL CHECK(difference=replacement_value-returned_value),
 method TEXT NOT NULL CHECK(method IN ('CASH','QRIS','TRANSFER','DEBIT','CREDIT')), reference TEXT,
 CHECK((difference=0 AND reference IS NULL) OR (difference<>0 AND ((method='CASH' AND reference IS NULL) OR (method<>'CASH' AND length(trim(reference)) BETWEEN 1 AND 100))))
) STRICT;
CREATE INDEX return_settlement_shift ON sale_return_settlements(shift_id);
CREATE UNIQUE INDEX return_settlement_ref ON sale_return_settlements(method,reference COLLATE NOCASE) WHERE reference IS NOT NULL;
CREATE TRIGGER return_settlement_no_update BEFORE UPDATE ON sale_return_settlements BEGIN SELECT RAISE(ABORT,'Return settlements append-only'); END;
CREATE TRIGGER return_settlement_no_delete BEFORE DELETE ON sale_return_settlements BEGIN SELECT RAISE(ABORT,'Return settlements append-only'); END;
CREATE TRIGGER return_completed_no_update BEFORE UPDATE ON sale_returns WHEN OLD.status IN ('COMPLETED','REJECTED','CANCELLED') BEGIN SELECT RAISE(ABORT,'Final return immutable'); END;
CREATE TRIGGER return_no_delete BEFORE DELETE ON sale_returns BEGIN SELECT RAISE(ABORT,'Return history append-only'); END;
CREATE TABLE sale_return_prints(id TEXT PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES sale_return_settlements(return_id), actor_id TEXT NOT NULL REFERENCES users(id), requested_at TEXT NOT NULL, paper_width INTEGER NOT NULL CHECK(paper_width IN(58,80))) STRICT;
CREATE TRIGGER return_print_no_update BEFORE UPDATE ON sale_return_prints BEGIN SELECT RAISE(ABORT,'Return print history append-only'); END;
CREATE TRIGGER return_print_no_delete BEFORE DELETE ON sale_return_prints BEGIN SELECT RAISE(ABORT,'Return print history append-only'); END;
DROP VIEW inventory_stock;
CREATE VIEW inventory_stock AS SELECT v.id AS variant_id,
 COALESCE(r.quantity,0)+COALESCE(c.delta,0)-COALESCE(t.quantity,0)+COALESCE(g.quantity,0)-COALESCE(x.quantity,0) AS quantity
 FROM product_variants v LEFT JOIN (SELECT variant_id,SUM(quantity) AS quantity FROM stock_movements GROUP BY variant_id) r ON r.variant_id=v.id
 LEFT JOIN (SELECT variant_id,SUM(delta) AS delta FROM stock_corrections GROUP BY variant_id) c ON c.variant_id=v.id
 LEFT JOIN (SELECT variant_id,SUM(quantity) AS quantity FROM pos_sale_items GROUP BY variant_id) t ON t.variant_id=v.id
 LEFT JOIN (SELECT sr.variant_id,SUM(sr.quantity) AS quantity FROM sale_returns sr JOIN sale_return_settlements ss ON ss.return_id=sr.id WHERE sr.condition='SELLABLE' GROUP BY sr.variant_id) g ON g.variant_id=v.id
 LEFT JOIN (SELECT sr.replacement_id,SUM(sr.replacement_qty) AS quantity FROM sale_returns sr JOIN sale_return_settlements ss ON ss.return_id=sr.id GROUP BY sr.replacement_id) x ON x.replacement_id=v.id;
CREATE VIEW damaged_return_stock AS SELECT sr.variant_id,SUM(sr.quantity) AS quantity FROM sale_returns sr JOIN sale_return_settlements ss ON ss.return_id=sr.id WHERE sr.condition='DAMAGED' GROUP BY sr.variant_id;
