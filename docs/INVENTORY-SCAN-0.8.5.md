# Inventory scan 0.8.5 (development)
Prerequisite 0.8.4 with migration 011 applied. No new migration. USB/Bluetooth keyboard-HID scanner with Enter suffix, or type barcode and press Cari barcode.
- Tambah barang opens barcode lookup. Exact match, case-insensitive, leading zeros preserved. Existing active variants offer stock receipt or supplier purchase. No stock mutation until explicitly saved.
- Unknown barcode: choose existing product and + Varian or create product, then complete variant. Barcode prefilled; SKU/product codes remain automatic if blank. Cancel discards pending scan. Product creation and variant creation are separate saves.
- Archived barcode cannot be reused. Admin can restore. Database validates duplicates even if two staff scan simultaneously.
- On variant form scan directly; Enter checks barcode, not submit. No camera scanning or automatic stock increment. Scanner test on physical Windows hardware still required.
- Scope Superadmin, Admin, Stoker with inventory.write. Cashier keeps catalog search read-only.
