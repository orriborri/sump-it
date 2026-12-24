-- Migration 0006: the product barcode (EAN/UPC) printed on a bag. Not unique:
-- each bean row is one bag, and bags of the same coffee share a barcode.
ALTER TABLE coffee_beans
    ADD COLUMN barcode TEXT CHECK (barcode ~ '^[0-9]{8,14}$');
