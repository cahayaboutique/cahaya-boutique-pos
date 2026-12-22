INSERT INTO permissions VALUES ('barcode.manage','Generate internal variant barcodes and print labels');
INSERT INTO role_permissions VALUES ('ADMIN','barcode.manage'),('STOKER','barcode.manage'),('SUPERADMIN','barcode.manage');
CREATE TABLE internal_barcode_counter (
 id INTEGER PRIMARY KEY CHECK(id=1), next_number INTEGER NOT NULL CHECK(next_number BETWEEN 1 AND 10000000000)
) STRICT;
INSERT INTO internal_barcode_counter VALUES(1,1);
