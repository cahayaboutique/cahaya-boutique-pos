CREATE TABLE pos_holds (
 id TEXT PRIMARY KEY, cashier_id TEXT NOT NULL REFERENCES users(id), shift_id TEXT NOT NULL REFERENCES cash_shifts(id),
 created_at TEXT NOT NULL, expires_at TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('HELD','CANCELLED','COMPLETED')),
 ended_at TEXT, sale_id TEXT UNIQUE REFERENCES pos_sales(id), request_json TEXT NOT NULL CHECK(json_valid(request_json)),
 CHECK((state='HELD' AND ended_at IS NULL AND sale_id IS NULL) OR (state='CANCELLED' AND ended_at IS NOT NULL AND sale_id IS NULL) OR (state='COMPLETED' AND ended_at IS NOT NULL AND sale_id IS NOT NULL))
) STRICT;
CREATE INDEX pos_holds_active ON pos_holds(state,expires_at,shift_id);
CREATE TABLE pos_hold_items (
 hold_id TEXT NOT NULL REFERENCES pos_holds(id), variant_id TEXT NOT NULL REFERENCES product_variants(id),
 quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000), price INTEGER NOT NULL CHECK(price>=0),
 PRIMARY KEY(hold_id,variant_id)
) STRICT;
CREATE INDEX pos_hold_variant ON pos_hold_items(variant_id);
CREATE VIEW active_stock_reservations AS
 SELECT h.id AS hold_id,h.cashier_id,h.shift_id,i.variant_id,i.quantity
 FROM pos_holds h JOIN pos_hold_items i ON i.hold_id=h.id JOIN cash_shifts sh ON sh.id=h.shift_id
 WHERE h.state='HELD' AND h.expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND sh.closed_at IS NULL;
