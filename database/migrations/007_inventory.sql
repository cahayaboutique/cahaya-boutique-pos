INSERT INTO permissions VALUES ('inventory.read','Read catalog and stock counts'),('inventory.cost.read','Read variant acquisition costs'),('inventory.write','Create products and variants and receive stock');
INSERT INTO role_permissions SELECT id,'inventory.read' FROM roles;
INSERT INTO role_permissions VALUES ('ADMIN','inventory.cost.read'),('ADMIN','inventory.write'),('STOKER','inventory.cost.read'),('STOKER','inventory.write'),('SUPERADMIN','inventory.cost.read'),('SUPERADMIN','inventory.write');
CREATE TABLE products (
 id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
 category TEXT NOT NULL, created_at TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id)
) STRICT;
CREATE TABLE product_variants (
 id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), sku TEXT NOT NULL UNIQUE,
 barcode TEXT UNIQUE, color TEXT NOT NULL, size TEXT NOT NULL, color_key TEXT NOT NULL, size_key TEXT NOT NULL,
 cost INTEGER NOT NULL CHECK(cost BETWEEN 0 AND 1000000000), price INTEGER NOT NULL CHECK(price BETWEEN 0 AND 1000000000),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id),
 UNIQUE(product_id,color_key,size_key)
) STRICT;
CREATE TABLE stock_movements (
 id TEXT PRIMARY KEY, variant_id TEXT NOT NULL REFERENCES product_variants(id), kind TEXT NOT NULL CHECK(kind='RECEIPT'),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000), reference TEXT NOT NULL,
 request_id TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE INDEX stock_movements_variant_idx ON stock_movements(variant_id);
CREATE TRIGGER stock_movements_no_update BEFORE UPDATE ON stock_movements BEGIN SELECT RAISE(ABORT,'stock history is append-only'); END;
CREATE TRIGGER stock_movements_no_delete BEFORE DELETE ON stock_movements BEGIN SELECT RAISE(ABORT,'stock history is append-only'); END;
CREATE VIEW inventory_stock AS SELECT v.id AS variant_id,COALESCE(SUM(m.quantity),0) AS quantity FROM product_variants v LEFT JOIN stock_movements m ON m.variant_id=v.id GROUP BY v.id;
