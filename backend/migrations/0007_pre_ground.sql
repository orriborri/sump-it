-- Migration 0007: coffee bought ground is brewed without a grinder. A session
-- then has neither a grinder nor a grind setting; one without the other is
-- meaningless.
ALTER TABLE coffee_beans ADD COLUMN pre_ground BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE brewing_sessions
    ALTER COLUMN grinder_id DROP NOT NULL,
    ALTER COLUMN grind_setting DROP NOT NULL,
    ADD CONSTRAINT brewing_sessions_grinder_with_setting_check
        CHECK ((grinder_id IS NULL) = (grind_setting IS NULL));
