-- Migration 0005: a brew can be started before it is rated, by a named person,
-- for up to two drinkers.
ALTER TABLE brewing_sessions
    ADD COLUMN in_progress BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN brewed_by TEXT,
    ADD COLUMN second_rating REAL,
    ADD CONSTRAINT brewing_sessions_second_rating_check
        CHECK (second_rating IS NULL OR (second_rating >= 1.0 AND second_rating <= 10.0));

-- The brew page and the kitchen board look up open brews; there are few.
CREATE INDEX idx_sessions_in_progress ON brewing_sessions(created_at DESC) WHERE in_progress;
