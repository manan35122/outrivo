-- Additive migration. Legacy browser-ID data remains intact but unclaimed.
CREATE TABLE IF NOT EXISTS app_users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS app_sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_sessions_user ON app_sessions(user_id);
CREATE TABLE IF NOT EXISTS workspace_threads (
    user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    thread_id TEXT NOT NULL,
    title TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY(user_id,thread_id)
);
CREATE TABLE IF NOT EXISTS workspace_turns (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    thread_id TEXT NOT NULL,
    message TEXT NOT NULL,
    reply TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    FOREIGN KEY(user_id,thread_id) REFERENCES workspace_threads(user_id,thread_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_workspace_turns_thread ON workspace_turns(user_id,thread_id,id);
ALTER TABLE leads ADD COLUMN IF NOT EXISTS source_ref TEXT;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS website TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_source_ref ON leads(user_id,source_ref) WHERE source_ref IS NOT NULL;
ALTER TABLE outreach ADD COLUMN IF NOT EXISTS sent_manually BOOLEAN NOT NULL DEFAULT false;
