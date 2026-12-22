ALTER TABLE pos_receipt_codes ADD COLUMN prefix TEXT NOT NULL DEFAULT 'CBI' CHECK(prefix IN ('CBI','CBJ'));
CREATE TABLE purchase_faktur_codes (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 purchase_id TEXT NOT NULL UNIQUE REFERENCES purchases(id),
 CHECK(id BETWEEN 1 AND 99999999)
) STRICT;
INSERT INTO purchase_faktur_codes(purchase_id) SELECT id FROM purchases ORDER BY created_at,id;
CREATE TRIGGER purchase_faktur_no_update BEFORE UPDATE ON purchase_faktur_codes BEGIN SELECT RAISE(ABORT,'Faktur append-only'); END;
CREATE TRIGGER purchase_faktur_no_delete BEFORE DELETE ON purchase_faktur_codes BEGIN SELECT RAISE(ABORT,'Faktur append-only'); END;
CREATE TABLE faktur_print_requests(
 id TEXT PRIMARY KEY,
 sale_id TEXT REFERENCES pos_sales(id),
 purchase_id TEXT REFERENCES purchases(id),
 requested_by TEXT NOT NULL REFERENCES users(id),
 requested_at TEXT NOT NULL,
 paper_width INTEGER NOT NULL CHECK(paper_width IN (58,80)),
 CHECK((sale_id IS NULL)!=(purchase_id IS NULL))
) STRICT;
CREATE INDEX faktur_print_sale ON faktur_print_requests(sale_id,requested_at);
CREATE INDEX faktur_print_purchase ON faktur_print_requests(purchase_id,requested_at);
CREATE TRIGGER faktur_print_no_update BEFORE UPDATE ON faktur_print_requests BEGIN SELECT RAISE(ABORT,'Print history append-only'); END;
CREATE TRIGGER faktur_print_no_delete BEFORE DELETE ON faktur_print_requests BEGIN SELECT RAISE(ABORT,'Print history append-only'); END;
CREATE TABLE purchase_faktur_items (
 purchase_item_id TEXT PRIMARY KEY REFERENCES purchase_items(id),
 name TEXT NOT NULL, sku TEXT NOT NULL, barcode TEXT, color TEXT NOT NULL, size TEXT NOT NULL
) STRICT;
INSERT INTO purchase_faktur_items SELECT i.id,p.name,v.sku,v.barcode,v.color,v.size
 FROM purchase_items i JOIN product_variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id;
CREATE TRIGGER purchase_faktur_item_no_update BEFORE UPDATE ON purchase_faktur_items BEGIN SELECT RAISE(ABORT,'Faktur item snapshot append-only'); END;
CREATE TRIGGER purchase_faktur_item_no_delete BEFORE DELETE ON purchase_faktur_items BEGIN SELECT RAISE(ABORT,'Faktur item snapshot append-only'); END;
