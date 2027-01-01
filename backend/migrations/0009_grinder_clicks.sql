-- Migration 0009: some dials click between their numbers (a Fellow Ode has
-- three clicks per number: 4, 4.1, 4.2, 5). The decimal of a grind setting
-- counts the clicks past the number, so it stays below clicks_per_number.
ALTER TABLE grinders
    ADD COLUMN clicks_per_number INTEGER NOT NULL DEFAULT 1
        CHECK (clicks_per_number BETWEEN 1 AND 10);

ALTER TABLE brewing_sessions
    ALTER COLUMN grind_setting TYPE DOUBLE PRECISION;
