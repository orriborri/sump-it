-- Migration 0008: many bags, supermarket coffee above all, show only a
-- best-before date. An unknown roast date is left empty rather than invented.
ALTER TABLE coffee_beans ALTER COLUMN roast_date DROP NOT NULL;
