INSERT INTO permissions VALUES ('pos.sell','Execute cash sales and own cash shifts');
INSERT INTO role_permissions VALUES ('KASIR','pos.sell'),('ADMIN','pos.sell'),('SUPERADMIN','pos.sell');
CREATE TABLE cash_shifts (
 id TEXT PRIMARY KEY, cashier_id TEXT NOT NULL REFERENCES users(id), opened_at TEXT NOT NULL,
 opening_cash INTEGER NOT NULL CHECK(opening_cash BETWEEN 0 AND 1000000000),
 closed_at TEXT, counted_cash INTEGER CHECK(counted_cash>=0), expected_cash INTEGER CHECK(expected_cash>=0),
 CHECK((closed_at IS NULL AND counted_cash IS NULL AND expected_cash IS NULL) OR (closed_at IS NOT NULL AND counted_cash IS NOT NULL AND expected_cash IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX one_open_shift ON cash_shifts(cashier_id) WHERE closed_at IS NULL;
CREATE TABLE pos_sales (
 id TEXT PRIMARY KEY, receipt_no TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL UNIQUE, request_json TEXT NOT NULL CHECK(json_valid(request_json)),
 cashier_id TEXT NOT NULL REFERENCES users(id), shift_id TEXT NOT NULL REFERENCES cash_shifts(id), created_at TEXT NOT NULL,
 total INTEGER NOT NULL CHECK(total>=0), paid INTEGER NOT NULL CHECK(paid>=total), change_due INTEGER NOT NULL CHECK(change_due=paid-total)
) STRICT;
CREATE INDEX pos_sales_shift ON pos_sales(shift_id);
CREATE TABLE pos_sale_items (
 sale_id TEXT NOT NULL REFERENCES pos_sales(id), variant_id TEXT NOT NULL REFERENCES product_variants(id),
 name TEXT NOT NULL, sku TEXT NOT NULL, barcode TEXT, color TEXT NOT NULL, size TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
 unit_price INTEGER NOT NULL CHECK(unit_price>=0), unit_cost INTEGER NOT NULL CHECK(unit_cost>=0),
 subtotal INTEGER NOT NULL CHECK(subtotal=quantity*unit_price),
 PRIMARY KEY(sale_id,variant_id)
) STRICT;
CREATE INDEX pos_items_variant ON pos_sale_items(variant_id);
CREATE TRIGGER pos_sale_no_update BEFORE UPDATE ON pos_sales BEGIN SELECT RAISE(ABORT,'Sales append-only'); END;
CREATE TRIGGER pos_sale_no_delete BEFORE DELETE ON pos_sales BEGIN SELECT RAISE(ABORT,'Sales append-only'); END;
CREATE TRIGGER pos_item_no_update BEFORE UPDATE ON pos_sale_items BEGIN SELECT RAISE(ABORT,'Sales append-only'); END;
CREATE TRIGGER pos_item_no_delete BEFORE DELETE ON pos_sale_items BEGIN SELECT RAISE(ABORT,'Sales append-only'); END;
DROP VIEW inventory_stock;
CREATE VIEW inventory_stock AS SELECT v.id AS variant_id, COALESCE(r.quantity,0)+COALESCE(c.delta,0)-COALESCE(t.quantity,0) AS quantity
 FROM product_variants v LEFT JOIN (SELECT variant_id,SUM(quantity) AS quantity FROM stock_movements GROUP BY variant_id) r ON r.variant_id=v.id
 LEFT JOIN (SELECT variant_id,SUM(delta) AS delta FROM stock_corrections GROUP BY variant_id) c ON c.variant_id=v.id
 LEFT JOIN (SELECT variant_id,SUM(quantity) AS quantity FROM pos_sale_items GROUP BY variant_id) t ON t.variant_id=v.id;
