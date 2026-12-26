CREATE TABLE app_settings (
    id              INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    siem_config     JSONB NOT NULL DEFAULT '{}',
    openaev_config  JSONB NOT NULL DEFAULT '{}',
    scope_config    JSONB NOT NULL DEFAULT '{}',
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by      TEXT NOT NULL
);
