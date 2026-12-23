-- Run once in the Supabase / Neon SQL editor. Safe to re-run.
-- The LangGraph checkpointer creates its own tables (call checkpointer.setup()).

-- Long-term memory: durable facts per user
CREATE TABLE IF NOT EXISTS user_memories (
    id          BIGSERIAL PRIMARY KEY,
    user_id     TEXT NOT NULL,
    key         TEXT NOT NULL,          -- e.g. 'business', 'target_market', 'tone'
    value       TEXT NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, key)
);
CREATE INDEX IF NOT EXISTS idx_user_memories_user ON user_memories (user_id);

-- Note: there is no threads table. Conversations are stored by the LangGraph checkpointer under
-- "<len(user_id)>:<user_id>:<thread_id>", so a thread can never be shared between users.
-- (An older version of this file created an unused "threads" table; it is safe to drop.)

-- Leads found for a user
CREATE TABLE IF NOT EXISTS leads (
    id          BIGSERIAL PRIMARY KEY,
    user_id     TEXT NOT NULL,
    name        TEXT NOT NULL,
    company     TEXT,
    industry    TEXT,
    city        TEXT,
    email       TEXT,
    phone       TEXT,
    source      TEXT,
    stage       TEXT NOT NULL DEFAULT 'new',   -- new, contacted, replied, meeting, won, lost
    notes       TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (user_id, email)                    -- searching twice never duplicates a lead
);
CREATE INDEX IF NOT EXISTS idx_leads_user ON leads (user_id);

-- Drafted / sent outreach messages
CREATE TABLE IF NOT EXISTS outreach (
    id          BIGSERIAL PRIMARY KEY,
    user_id     TEXT NOT NULL,
    lead_id     BIGINT REFERENCES leads(id) ON DELETE CASCADE,
    channel     TEXT NOT NULL DEFAULT 'email',
    subject     TEXT,
    body        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'draft',  -- draft, sent
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_outreach_user ON outreach (user_id);
CREATE INDEX IF NOT EXISTS idx_outreach_lead ON outreach (lead_id);

-- Token and cost log, one row per chat turn (budget guard + admin usage page)
CREATE TABLE IF NOT EXISTS usage_log (
    id          BIGSERIAL PRIMARY KEY,
    user_id     TEXT NOT NULL,
    thread_id   TEXT,
    tokens_in   INTEGER NOT NULL DEFAULT 0,
    tokens_out  INTEGER NOT NULL DEFAULT 0,
    cost_usd    NUMERIC(12, 6) NOT NULL DEFAULT 0,
    model_usage JSONB NOT NULL DEFAULT '[]'::jsonb, -- provider/model/role per attempted call
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Existing Neon deployments can safely apply this same file as a migration.
ALTER TABLE usage_log ADD COLUMN IF NOT EXISTS model_usage JSONB NOT NULL DEFAULT '[]'::jsonb;
CREATE INDEX IF NOT EXISTS idx_usage_user_time ON usage_log (user_id, created_at);

-- Risky actions waiting for the user's confirmation (two-turn gate)
CREATE TABLE IF NOT EXISTS pending_actions (
    id          BIGSERIAL PRIMARY KEY,
    user_id     TEXT NOT NULL,
    action      TEXT NOT NULL,                  -- e.g. 'send_outreach'
    payload     TEXT NOT NULL,                  -- JSON of the exact ids to act on
    request_id  TEXT,                           -- the /chat request that asked for confirmation
    status      TEXT NOT NULL DEFAULT 'pending',-- pending, done
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pending_user ON pending_actions (user_id, action, status);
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
-- Additive account enhancements. Existing users and sessions remain valid.
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS google_sub TEXT;
ALTER TABLE app_users ADD COLUMN IF NOT EXISTS onboarding_completed_at TIMESTAMPTZ;
ALTER TABLE app_users ALTER COLUMN password_hash DROP NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_app_users_google_sub ON app_users(google_sub) WHERE google_sub IS NOT NULL;
CREATE TABLE IF NOT EXISTS auth_action_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('verify', 'reset')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    UNIQUE (user_id, purpose)
);
-- Phase 2: additive CRM fields and account-scoped timeline.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS follow_up_on DATE;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS analysis JSONB;
ALTER TABLE leads ADD COLUMN IF NOT EXISTS analyzed_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS lead_activity (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_activity_timeline ON lead_activity(user_id,lead_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_activity_rate ON lead_activity(user_id,kind,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_leads_followup ON leads(user_id,follow_up_on);
CREATE INDEX IF NOT EXISTS idx_leads_normalized_email ON leads(user_id,lower(btrim(email)));
