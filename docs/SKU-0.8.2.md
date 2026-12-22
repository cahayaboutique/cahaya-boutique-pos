# Automatic SKU 0.8.2
Blank variant SKU is allocated inside the existing SQLite write transaction, using product code, normalized color and size; collisions receive a numeric suffix. Manual SKU still accepted and checked for uniqueness. Existing SKUs unchanged. Product code remains manual. Unique product/color/size rule still applies. No schema migration. Automatic barcode remains independent.
