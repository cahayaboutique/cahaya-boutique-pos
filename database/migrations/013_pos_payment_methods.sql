CREATE TABLE pos_payments (
 sale_id TEXT PRIMARY KEY REFERENCES pos_sales(id),
 method TEXT NOT NULL CHECK(method IN ('CASH','QRIS','TRANSFER','DEBIT','CREDIT')),
 amount INTEGER NOT NULL CHECK(amount>=0),
 reference TEXT,
 confirmed_by TEXT NOT NULL REFERENCES users(id),
 confirmed_at TEXT NOT NULL,
 CHECK((method='CASH' AND reference IS NULL) OR (method<>'CASH' AND reference IS NOT NULL AND length(trim(reference)) BETWEEN 1 AND 100))
) STRICT;
INSERT INTO pos_payments(sale_id,method,amount,reference,confirmed_by,confirmed_at)
 SELECT id,'CASH',total,NULL,cashier_id,created_at FROM pos_sales;
CREATE INDEX pos_payments_method ON pos_payments(method);
CREATE UNIQUE INDEX pos_payment_reference_unique ON pos_payments(method,reference COLLATE NOCASE) WHERE method<>'CASH';
CREATE TRIGGER pos_payment_no_update BEFORE UPDATE ON pos_payments BEGIN SELECT RAISE(ABORT,'Payments append-only'); END;
CREATE TRIGGER pos_payment_no_delete BEFORE DELETE ON pos_payments BEGIN SELECT RAISE(ABORT,'Payments append-only'); END;
