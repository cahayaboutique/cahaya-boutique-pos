INSERT INTO permissions VALUES ('purchase.manage','Manage suppliers and batch stock receipts; read supplier purchase history');
INSERT INTO role_permissions VALUES ('SUPERADMIN','purchase.manage'),('ADMIN','purchase.manage'),('STOKER','purchase.manage');
CREATE TABLE suppliers (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
 phone TEXT NOT NULL, address TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE TABLE purchases (
 id TEXT PRIMARY KEY, supplier_id TEXT NOT NULL REFERENCES suppliers(id),
 invoice TEXT NOT NULL, invoice_key TEXT NOT NULL, note TEXT NOT NULL,
 total INTEGER NOT NULL CHECK(total>=0), request_id TEXT NOT NULL UNIQUE, request_hash TEXT NOT NULL,
 created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL
) STRICT;
CREATE UNIQUE INDEX purchases_invoice_unique ON purchases(supplier_id,invoice_key) WHERE invoice_key<>'';
CREATE INDEX purchases_latest ON purchases(created_at DESC);
CREATE TABLE purchase_items (
 id TEXT PRIMARY KEY, purchase_id TEXT NOT NULL REFERENCES purchases(id), variant_id TEXT NOT NULL REFERENCES product_variants(id),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
 unit_cost INTEGER NOT NULL CHECK(unit_cost BETWEEN 0 AND 1000000000),
 movement_id TEXT NOT NULL UNIQUE REFERENCES stock_movements(id),
 UNIQUE(purchase_id,variant_id)
) STRICT;
CREATE TRIGGER purchase_no_update BEFORE UPDATE ON purchases BEGIN SELECT RAISE(ABORT,'purchase history is append-only'); END;
CREATE TRIGGER purchase_no_delete BEFORE DELETE ON purchases BEGIN SELECT RAISE(ABORT,'purchase history is append-only'); END;
CREATE TRIGGER purchase_items_no_update BEFORE UPDATE ON purchase_items BEGIN SELECT RAISE(ABORT,'purchase history is append-only'); END;
CREATE TRIGGER purchase_items_no_delete BEFORE DELETE ON purchase_items BEGIN SELECT RAISE(ABORT,'purchase history is append-only'); END;
