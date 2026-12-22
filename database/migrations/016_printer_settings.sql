CREATE TABLE receipt_printer_settings (
 id INTEGER PRIMARY KEY CHECK(id=1),
 printer_name TEXT NOT NULL CHECK(length(printer_name) BETWEEN 1 AND 150),
 connection TEXT NOT NULL CHECK(connection IN ('USB','BLUETOOTH')),
 paper_width INTEGER NOT NULL CHECK(paper_width IN (58,80)),
 page_profile TEXT NOT NULL CHECK(page_profile IN ('POS80','STANDARD')),
 font_size INTEGER NOT NULL CHECK(font_size BETWEEN 10 AND 13),
 updated_at TEXT,
 updated_by TEXT REFERENCES users(id)
) STRICT;
INSERT INTO receipt_printer_settings(id,printer_name,connection,paper_width,page_profile,font_size)
VALUES(1,'Cahaya Kasir','USB',80,'POS80',11);
