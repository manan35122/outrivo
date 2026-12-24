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
-- Phase 3: manual campaign execution, reusable templates and daily planning.
CREATE TABLE IF NOT EXISTS campaign_templates (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_campaign_templates_user ON campaign_templates(user_id);
CREATE TABLE IF NOT EXISTS campaigns (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    goal TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','completed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_campaigns_user ON campaigns(user_id,updated_at DESC);
CREATE TABLE IF NOT EXISTS campaign_steps (
    id BIGSERIAL PRIMARY KEY,
    campaign_id BIGINT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    position INTEGER NOT NULL CHECK (position BETWEEN 1 AND 10),
    delay_days INTEGER NOT NULL CHECK (delay_days BETWEEN 0 AND 90),
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    UNIQUE(campaign_id,position)
);
CREATE TABLE IF NOT EXISTS campaign_members (
    id BIGSERIAL PRIMARY KEY,
    campaign_id BIGINT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
    lead_id BIGINT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','stopped')),
    outcome TEXT NOT NULL DEFAULT 'none' CHECK (outcome IN ('none','replied','meeting','won','lost')),
    enrolled_on DATE NOT NULL,
    UNIQUE(campaign_id,lead_id)
);
CREATE INDEX IF NOT EXISTS idx_campaign_members_lead ON campaign_members(lead_id);
CREATE TABLE IF NOT EXISTS campaign_tasks (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL REFERENCES campaign_members(id) ON DELETE CASCADE,
    step_id BIGINT NOT NULL REFERENCES campaign_steps(id) ON DELETE CASCADE,
    due_on DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','skipped','cancelled')),
    finished_at TIMESTAMPTZ,
    UNIQUE(member_id,step_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_campaign_tasks_one_pending ON campaign_tasks(member_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS idx_campaign_tasks_due ON campaign_tasks(due_on) WHERE status='pending';
ALTER TABLE outreach ADD COLUMN IF NOT EXISTS campaign_task_id BIGINT REFERENCES campaign_tasks(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_outreach_campaign_task ON outreach(campaign_task_id) WHERE campaign_task_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS daily_plans (
    user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    plan_date DATE NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_attempt_at TIMESTAMPTZ,
    guidance JSONB,
    generated_at TIMESTAMPTZ,
    PRIMARY KEY(user_id,plan_date)
);
-- Phase 4. Existing account IDs remain their personal data scopes.
CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY CHECK (id ~ '^team_[0-9a-f]{32}$'),
    name TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES app_users(id),
    offer TEXT NOT NULL DEFAULT '',
    target_market TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS team_members (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY(team_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_team_members_user ON team_members(user_id);
CREATE TABLE IF NOT EXISTS team_invites (
    id BIGSERIAL PRIMARY KEY,
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now()+interval '7 days',
    UNIQUE(team_id,email)
);
CREATE INDEX IF NOT EXISTS idx_team_invites_email ON team_invites(email);
-- One namespace for personal and team campaign data, with referential integrity.
CREATE TABLE IF NOT EXISTS data_scopes (
    id TEXT PRIMARY KEY,
    account_id TEXT UNIQUE REFERENCES app_users(id) ON DELETE CASCADE,
    team_id TEXT UNIQUE REFERENCES teams(id) ON DELETE CASCADE,
    CHECK ((account_id IS NOT NULL AND team_id IS NULL AND id=account_id)
        OR (team_id IS NOT NULL AND account_id IS NULL AND id=team_id))
);
INSERT INTO data_scopes(id,account_id) SELECT id,id FROM app_users ON CONFLICT DO NOTHING;
INSERT INTO data_scopes(id,team_id) SELECT id,id FROM teams ON CONFLICT DO NOTHING;
ALTER TABLE campaign_templates DROP CONSTRAINT IF EXISTS campaign_templates_user_id_fkey;
ALTER TABLE campaign_templates ADD CONSTRAINT campaign_templates_user_id_fkey FOREIGN KEY(user_id) REFERENCES data_scopes(id) ON DELETE CASCADE;
ALTER TABLE campaigns DROP CONSTRAINT IF EXISTS campaigns_user_id_fkey;
ALTER TABLE campaigns ADD CONSTRAINT campaigns_user_id_fkey FOREIGN KEY(user_id) REFERENCES data_scopes(id) ON DELETE CASCADE;
ALTER TABLE daily_plans DROP CONSTRAINT IF EXISTS daily_plans_user_id_fkey;
ALTER TABLE daily_plans ADD CONSTRAINT daily_plans_user_id_fkey FOREIGN KEY(user_id) REFERENCES data_scopes(id) ON DELETE CASCADE;

CREATE TABLE IF NOT EXISTS support_tickets (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    category TEXT NOT NULL CHECK(category IN ('bug','feedback','question')),
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','resolved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_user ON support_tickets(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS support_replies (
    id BIGSERIAL PRIMARY KEY,
    ticket_id BIGINT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    from_admin BOOLEAN NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_support_replies_ticket ON support_replies(ticket_id,id);
CREATE TABLE IF NOT EXISTS api_hourly_metrics (
    hour TIMESTAMPTZ NOT NULL,
    route TEXT NOT NULL,
    requests BIGINT NOT NULL DEFAULT 0,
    failures BIGINT NOT NULL DEFAULT 0,
    latency_ms BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY(hour,route)
);
CREATE TABLE IF NOT EXISTS service_errors (
    id BIGSERIAL PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    source TEXT NOT NULL CHECK(source IN ('api','browser','proxy')),
    route TEXT NOT NULL,
    code TEXT NOT NULL,
    request_id TEXT,
    status INTEGER
);
CREATE INDEX IF NOT EXISTS idx_service_errors_time ON service_errors(created_at DESC);
