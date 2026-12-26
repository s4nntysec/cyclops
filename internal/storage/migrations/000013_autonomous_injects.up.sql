-- Modo autônomo: injects gerados por missão (source=agent), com comando/script
-- validado em código e auto-aprovação temporária (revogada ao fim da missão,
-- no kill switch ou no restart). O catálogo YAML continua sem comandos livres.
ALTER TABLE catalog_injects
    ADD COLUMN source TEXT NOT NULL DEFAULT 'custom' CHECK (source IN ('custom','agent')),
    ADD COLUMN mission_id TEXT NOT NULL DEFAULT '',
    ADD COLUMN auto_approved BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN revoked_at TIMESTAMPTZ,
    ADD COLUMN interpreter TEXT NOT NULL DEFAULT '',
    ADD COLUMN command TEXT NOT NULL DEFAULT '',
    ADD COLUMN cleanup_command TEXT NOT NULL DEFAULT '',
    ADD COLUMN timeout_seconds INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_catalog_injects_mission ON catalog_injects (mission_id) WHERE mission_id <> '';

-- Missões autônomas (opt-in) e o passo create_inject no histórico.
ALTER TABLE missions ADD COLUMN autonomous BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE mission_steps DROP CONSTRAINT IF EXISTS mission_steps_action_check;
ALTER TABLE mission_steps ADD CONSTRAINT mission_steps_action_check
    CHECK (action IN ('run','stop','create_inject'));
