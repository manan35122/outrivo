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
