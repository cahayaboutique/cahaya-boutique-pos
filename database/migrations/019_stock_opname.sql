INSERT INTO permissions VALUES ('opname.submit','Submit physical inventory counts'),('opname.approve','Approve or reject inventory counts');
INSERT INTO role_permissions VALUES ('STOKER','opname.submit'),('ADMIN','opname.submit'),('SUPERADMIN','opname.submit'),('ADMIN','opname.approve'),('SUPERADMIN','opname.approve');
CREATE TABLE stock_opnames (
 id TEXT PRIMARY KEY, created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL,
 note TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('PENDING','APPROVED','REJECTED','CANCELLED')),
 request_json TEXT NOT NULL CHECK(json_valid(request_json)), decided_by TEXT REFERENCES users(id), decided_at TEXT, decision_note TEXT,
 CHECK((state='PENDING' AND decided_by IS NULL AND decided_at IS NULL AND decision_note IS NULL) OR (state<>'PENDING' AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_note IS NOT NULL))
) STRICT;
CREATE TABLE stock_opname_items (
 opname_id TEXT NOT NULL REFERENCES stock_opnames(id),variant_id TEXT NOT NULL REFERENCES product_variants(id),
 label TEXT NOT NULL, sku TEXT NOT NULL, barcode TEXT, expected INTEGER NOT NULL CHECK(expected>=0), counted INTEGER NOT NULL CHECK(counted>=0), snapshot TEXT NOT NULL,
 PRIMARY KEY(opname_id,variant_id)
) STRICT;
CREATE INDEX opname_state ON stock_opnames(state,created_at);
CREATE TRIGGER opname_items_no_update BEFORE UPDATE ON stock_opname_items BEGIN SELECT RAISE(ABORT,'Opname items immutable'); END;
CREATE TRIGGER opname_items_no_delete BEFORE DELETE ON stock_opname_items BEGIN SELECT RAISE(ABORT,'Opname history immutable'); END;
CREATE TRIGGER opname_no_delete BEFORE DELETE ON stock_opnames BEGIN SELECT RAISE(ABORT,'Opname history immutable'); END;
CREATE TRIGGER opname_final BEFORE UPDATE ON stock_opnames WHEN OLD.state<>'PENDING' OR NEW.state='PENDING' OR NEW.id<>OLD.id OR NEW.created_by<>OLD.created_by OR NEW.created_at<>OLD.created_at OR NEW.note<>OLD.note OR NEW.request_json<>OLD.request_json BEGIN SELECT RAISE(ABORT,'Opname history immutable'); END;
