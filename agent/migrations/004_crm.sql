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
