INSERT INTO permissions VALUES ('inventory.manage','Edit inventory, correct stock and archive zero-stock products and variants');
INSERT INTO role_permissions VALUES ('SUPERADMIN','inventory.manage'),('ADMIN','inventory.manage');
CREATE TABLE product_archives (
 product_id TEXT PRIMARY KEY REFERENCES products(id), reason TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE variant_archives (
 variant_id TEXT PRIMARY KEY REFERENCES product_variants(id), reason TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE stock_corrections (
 id TEXT PRIMARY KEY, variant_id TEXT NOT NULL REFERENCES product_variants(id),
 before_quantity INTEGER NOT NULL CHECK(before_quantity>=0), after_quantity INTEGER NOT NULL CHECK(after_quantity>=0),
 delta INTEGER NOT NULL CHECK(delta=after_quantity-before_quantity AND delta<>0), reason TEXT NOT NULL,
 request_id TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE INDEX stock_corrections_variant ON stock_corrections(variant_id);
CREATE TRIGGER corrections_no_update BEFORE UPDATE ON stock_corrections BEGIN SELECT RAISE(ABORT,'Stock correction history is append-only'); END;
CREATE TRIGGER corrections_no_delete BEFORE DELETE ON stock_corrections BEGIN SELECT RAISE(ABORT,'Stock correction history is append-only'); END;
CREATE VIEW active_products AS SELECT p.* FROM products p WHERE NOT EXISTS(SELECT 1 FROM product_archives a WHERE a.product_id=p.id);
CREATE VIEW active_variants AS SELECT v.* FROM product_variants v JOIN active_products p ON p.id=v.product_id WHERE NOT EXISTS(SELECT 1 FROM variant_archives a WHERE a.variant_id=v.id);
DROP VIEW inventory_stock;
CREATE VIEW inventory_stock AS SELECT v.id AS variant_id, COALESCE(r.quantity,0)+COALESCE(c.delta,0) AS quantity
 FROM product_variants v LEFT JOIN (SELECT variant_id,SUM(quantity) AS quantity FROM stock_movements GROUP BY variant_id) r ON r.variant_id=v.id
 LEFT JOIN (SELECT variant_id,SUM(delta) AS delta FROM stock_corrections GROUP BY variant_id) c ON c.variant_id=v.id;
