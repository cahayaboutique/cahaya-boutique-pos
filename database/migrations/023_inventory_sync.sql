-- One-way inventory journal, created atomically with local writes. No cloud transmission here.

CREATE INDEX sync_aggregate_version ON sync_queue(aggregate_type,aggregate_id,version);

CREATE INDEX sync_returns_variant ON sale_returns(variant_id);

CREATE INDEX sync_returns_replacement ON sale_returns(replacement_id);

CREATE VIEW sync_projection_product AS SELECT p.id AS id,json_object('id', p.id, 'code', p.code, 'name', p.name, 'category', p.category, 'archived', EXISTS(SELECT 1 FROM product_archives a WHERE a.product_id=p.id), 'created_at', p.created_at, 'created_by', p.created_by) AS payload FROM products p;

CREATE VIEW sync_projection_variant AS SELECT v.id AS id,json_object('id', v.id, 'product_id', v.product_id, 'sku', v.sku, 'barcode', v.barcode, 'color', v.color, 'size', v.size, 'cost', v.cost, 'price', v.price, 'archived', EXISTS(SELECT 1 FROM variant_archives a WHERE a.variant_id=v.id), 'created_at', v.created_at, 'created_by', v.created_by) AS payload FROM product_variants v;

CREATE VIEW sync_projection_supplier AS SELECT s.id AS id,json_object('id', s.id, 'name', s.name, 'created_at', s.created_at, 'created_by', s.created_by) AS payload FROM suppliers s;

CREATE VIEW sync_projection_purchase AS SELECT p.id AS id,json_object('id', p.id, 'supplier_id', p.supplier_id, 'total', p.total, 'faktur_no', printf('CBB%08d',f.id), 'created_at', p.created_at, 'created_by', p.created_by) AS payload FROM purchases p JOIN purchase_faktur_codes f ON f.purchase_id=p.id;

CREATE VIEW sync_projection_purchase_item AS SELECT i.id AS id,json_object('id', i.id, 'purchase_id', i.purchase_id, 'variant_id', i.variant_id, 'quantity', i.quantity, 'unit_cost', i.unit_cost, 'movement_id', i.movement_id, 'name', f.name, 'sku', f.sku, 'barcode', f.barcode, 'color', f.color, 'size', f.size) AS payload FROM purchase_items i JOIN purchase_faktur_items f ON f.purchase_item_id=i.id;

CREATE VIEW sync_projection_stock_receipt AS SELECT m.id AS id,json_object('id', m.id, 'variant_id', m.variant_id, 'kind', m.kind, 'quantity', m.quantity, 'created_by', m.created_by, 'created_at', m.created_at) AS payload FROM stock_movements m;

CREATE VIEW sync_projection_stock_correction AS SELECT c.id AS id,json_object('id', c.id, 'variant_id', c.variant_id, 'before_quantity', c.before_quantity, 'after_quantity', c.after_quantity, 'delta', c.delta, 'created_by', c.created_by, 'created_at', c.created_at) AS payload FROM stock_corrections c;

CREATE VIEW sync_projection_stock_opname AS SELECT o.id AS id,json_object('id', o.id, 'state', o.state, 'created_by', o.created_by, 'created_at', o.created_at, 'decided_by', o.decided_by, 'decided_at', o.decided_at) AS payload FROM stock_opnames o;

CREATE VIEW sync_projection_stock_opname_item AS SELECT i.opname_id||':'||i.variant_id AS id,json_object('id', i.opname_id||':'||i.variant_id, 'opname_id', i.opname_id, 'variant_id', i.variant_id, 'label', i.label, 'sku', i.sku, 'barcode', i.barcode, 'expected', i.expected, 'counted', i.counted) AS payload FROM stock_opname_items i;

CREATE VIEW sync_projection_variant_price_history AS SELECT a.id AS id,json_object('id', a.id, 'variant_id', a.entity_id, 'old_cost', json_extract(a.before_json,'$.cost'), 'old_price', json_extract(a.before_json,'$.price'), 'new_cost', json_extract(a.after_json,'$.cost'), 'new_price', json_extract(a.after_json,'$.price'), 'created_by', a.actor_user_id, 'created_at', a.created_at) AS payload FROM audit_logs a WHERE a.action='inventory.variant.edited' AND a.entity_id IS NOT NULL AND json_type(a.before_json,'$.cost')='integer' AND json_type(a.before_json,'$.price')='integer' AND json_type(a.after_json,'$.cost')='integer' AND json_type(a.after_json,'$.price')='integer' AND (json_extract(a.before_json,'$.cost')<>json_extract(a.after_json,'$.cost') OR json_extract(a.before_json,'$.price')<>json_extract(a.after_json,'$.price'));

CREATE VIEW sync_projection_inventory_balance AS SELECT v.id AS id,json_object('id', v.id, 'variant_id', v.id, 'quantity', COALESCE((SELECT sum(quantity) FROM stock_movements WHERE variant_id=v.id),0)+COALESCE((SELECT sum(delta) FROM stock_corrections WHERE variant_id=v.id),0)-COALESCE((SELECT sum(quantity) FROM pos_sale_items WHERE variant_id=v.id),0)+COALESCE((SELECT sum(r.quantity) FROM sale_returns r JOIN sale_return_settlements s ON s.return_id=r.id WHERE r.variant_id=v.id AND r.condition='SELLABLE'),0)-COALESCE((SELECT sum(r.replacement_qty) FROM sale_returns r JOIN sale_return_settlements s ON s.return_id=r.id WHERE r.replacement_id=v.id),0), 'damaged_quantity', COALESCE((SELECT sum(r.quantity) FROM sale_returns r JOIN sale_return_settlements s ON s.return_id=r.id WHERE r.variant_id=v.id AND r.condition='DAMAGED'),0)) AS payload FROM product_variants v;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'product:'||id||':'||version,'product',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='product' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_product p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'variant:'||id||':'||version,'variant',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='variant' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_variant p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'supplier:'||id||':'||version,'supplier',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='supplier' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_supplier p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'purchase:'||id||':'||version,'purchase',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='purchase' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_purchase p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'purchase_item:'||id||':'||version,'purchase_item',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='purchase_item' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_purchase_item p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_receipt:'||id||':'||version,'stock_receipt',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_receipt' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_receipt p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_correction:'||id||':'||version,'stock_correction',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_correction' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_correction p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_opname:'||id||':'||version,'stock_opname',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_opname' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_opname p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_opname_item:'||id||':'||version,'stock_opname_item',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_opname_item' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_opname_item p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'variant_price_history:'||id||':'||version,'variant_price_history',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='variant_price_history' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_variant_price_history p WHERE 1) ORDER BY id;

INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'inventory_balance:'||id||':'||version,'inventory_balance',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='inventory_balance' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_inventory_balance p WHERE 1) ORDER BY id;

CREATE TRIGGER sync_capture_product_new AFTER INSERT ON products BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'product:'||id||':'||version,'product',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='product' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_product p WHERE p.id=NEW.id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_product_update AFTER UPDATE ON products BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'product:'||id||':'||version,'product',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='product' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_product p WHERE p.id=NEW.id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_variant_new AFTER INSERT ON product_variants BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'variant:'||id||':'||version,'variant',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='variant' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_variant p WHERE p.id=NEW.id) ORDER BY id;
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'inventory_balance:'||id||':'||version,'inventory_balance',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='inventory_balance' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_inventory_balance p WHERE p.id=NEW.id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_variant_update AFTER UPDATE ON product_variants BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'variant:'||id||':'||version,'variant',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='variant' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_variant p WHERE p.id=NEW.id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_supplier_new AFTER INSERT ON suppliers BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'supplier:'||id||':'||version,'supplier',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='supplier' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_supplier p WHERE p.id=NEW.id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_supplier_update AFTER UPDATE ON suppliers BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'supplier:'||id||':'||version,'supplier',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='supplier' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_supplier p WHERE p.id=NEW.id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_product_archive AFTER INSERT ON product_archives BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'product:'||id||':'||version,'product',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='product' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_product p WHERE p.id=NEW.product_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_product_restore AFTER DELETE ON product_archives BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'product:'||id||':'||version,'product',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='product' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_product p WHERE p.id=OLD.product_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_variant_archive AFTER INSERT ON variant_archives BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'variant:'||id||':'||version,'variant',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='variant' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_variant p WHERE p.id=NEW.variant_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_variant_restore AFTER DELETE ON variant_archives BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'variant:'||id||':'||version,'variant',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='variant' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_variant p WHERE p.id=OLD.variant_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_purchase AFTER INSERT ON purchase_faktur_codes BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'purchase:'||id||':'||version,'purchase',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='purchase' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_purchase p WHERE p.id=NEW.purchase_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_purchase_item AFTER INSERT ON purchase_faktur_items BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'purchase_item:'||id||':'||version,'purchase_item',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='purchase_item' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_purchase_item p WHERE p.id=NEW.purchase_item_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_stock_receipt AFTER INSERT ON stock_movements BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_receipt:'||id||':'||version,'stock_receipt',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_receipt' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_receipt p WHERE p.id=NEW.id) ORDER BY id;
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'inventory_balance:'||id||':'||version,'inventory_balance',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='inventory_balance' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_inventory_balance p WHERE p.id=NEW.variant_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_stock_correction AFTER INSERT ON stock_corrections BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_correction:'||id||':'||version,'stock_correction',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_correction' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_correction p WHERE p.id=NEW.id) ORDER BY id;
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'inventory_balance:'||id||':'||version,'inventory_balance',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='inventory_balance' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_inventory_balance p WHERE p.id=NEW.variant_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_sale_balance AFTER INSERT ON pos_sale_items BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'inventory_balance:'||id||':'||version,'inventory_balance',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='inventory_balance' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_inventory_balance p WHERE p.id=NEW.variant_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_return_balance AFTER INSERT ON sale_return_settlements BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'inventory_balance:'||id||':'||version,'inventory_balance',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='inventory_balance' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_inventory_balance p WHERE p.id IN (SELECT variant_id FROM sale_returns WHERE id=NEW.return_id UNION SELECT replacement_id FROM sale_returns WHERE id=NEW.return_id)) ORDER BY id;
END;

CREATE TRIGGER sync_capture_opname AFTER INSERT ON stock_opnames BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_opname:'||id||':'||version,'stock_opname',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_opname' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_opname p WHERE p.id=NEW.id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_opname_decision AFTER UPDATE ON stock_opnames BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_opname:'||id||':'||version,'stock_opname',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_opname' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_opname p WHERE p.id=NEW.id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_opname_item AFTER INSERT ON stock_opname_items BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'stock_opname_item:'||id||':'||version,'stock_opname_item',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='stock_opname_item' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_stock_opname_item p WHERE p.id=NEW.opname_id||':'||NEW.variant_id) ORDER BY id;
END;

CREATE TRIGGER sync_capture_price_history AFTER INSERT ON audit_logs BEGIN
INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at)
 SELECT lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(2))||'-'||hex(randomblob(6))),'variant_price_history:'||id||':'||version,'variant_price_history',id,'snapshot',version,payload,strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM (SELECT p.id,p.payload,COALESCE((SELECT max(version) FROM sync_queue WHERE aggregate_type='variant_price_history' AND aggregate_id=p.id),0)+1 AS version FROM sync_projection_variant_price_history p WHERE p.id=NEW.id) ORDER BY id;
END;
