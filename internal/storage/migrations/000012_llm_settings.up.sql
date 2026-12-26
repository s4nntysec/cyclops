-- Configuração do LLM do planejador de missões, editável por administradores
-- na tela de configurações (substitui os perfis do arquivo/env de implantação).
-- A chave é um segredo: nunca é devolvida pela API, apenas "configured".
CREATE TABLE llm_settings (
    id              INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    base_url        TEXT NOT NULL DEFAULT '',
    api_key         TEXT NOT NULL DEFAULT '',
    model           TEXT NOT NULL DEFAULT '',
    timeout_seconds INTEGER NOT NULL DEFAULT 30 CHECK (timeout_seconds BETWEEN 1 AND 300),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by      TEXT NOT NULL DEFAULT ''
);
