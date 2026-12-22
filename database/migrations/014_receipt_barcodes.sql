CREATE TABLE pos_receipt_codes(
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 sale_id TEXT NOT NULL UNIQUE REFERENCES pos_sales(id),
 CHECK(id BETWEEN 1 AND 99999999)
) STRICT;
INSERT INTO pos_receipt_codes(sale_id) SELECT id FROM pos_sales ORDER BY created_at,id;
CREATE TRIGGER pos_receipt_code_no_update BEFORE UPDATE ON pos_receipt_codes BEGIN SELECT RAISE(ABORT,'Receipt code append-only'); END;
CREATE TRIGGER pos_receipt_code_no_delete BEFORE DELETE ON pos_receipt_codes BEGIN SELECT RAISE(ABORT,'Receipt code append-only'); END;
