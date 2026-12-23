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
