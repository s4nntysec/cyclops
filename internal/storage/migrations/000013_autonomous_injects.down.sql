DELETE FROM mission_steps WHERE action = 'create_inject';
ALTER TABLE mission_steps DROP CONSTRAINT IF EXISTS mission_steps_action_check;
ALTER TABLE mission_steps ADD CONSTRAINT mission_steps_action_check
    CHECK (action IN ('run','stop'));
ALTER TABLE missions DROP COLUMN IF EXISTS autonomous;
DROP INDEX IF EXISTS idx_catalog_injects_mission;
ALTER TABLE catalog_injects
    DROP COLUMN IF EXISTS timeout_seconds,
    DROP COLUMN IF EXISTS cleanup_command,
    DROP COLUMN IF EXISTS command,
    DROP COLUMN IF EXISTS interpreter,
    DROP COLUMN IF EXISTS revoked_at,
    DROP COLUMN IF EXISTS auto_approved,
    DROP COLUMN IF EXISTS mission_id,
    DROP COLUMN IF EXISTS source;
