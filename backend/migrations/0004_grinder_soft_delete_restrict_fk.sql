-- Migration 0004: Grinder soft-delete and RESTRICT FK (issue #165).
--
-- Before this migration, deleting a grinder row triggered ON DELETE CASCADE on
-- brewing_sessions, silently removing every historical session that referenced
-- it and corrupting bean inventory history.
--
-- Fix: introduce an is_active flag so grinders can be "retired" without
-- removing the row, change the FK to RESTRICT so a row with active sessions can
-- never be hard-deleted (defense-in-depth), and add an index on is_active so
-- the WHERE is_active = true list/get queries stay fast.

-- Add is_active column (defaults to true so all existing grinders stay active).
ALTER TABLE grinders ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT true;

-- Index for the WHERE is_active = true filter used by list and get queries.
CREATE INDEX idx_grinders_active ON grinders(is_active);

-- Replace CASCADE with RESTRICT on the grinder FK.
ALTER TABLE brewing_sessions DROP CONSTRAINT IF EXISTS brewing_sessions_grinder_id_fkey;
ALTER TABLE brewing_sessions
    ADD CONSTRAINT brewing_sessions_grinder_id_fkey
    FOREIGN KEY (grinder_id) REFERENCES grinders(id) ON DELETE RESTRICT;
