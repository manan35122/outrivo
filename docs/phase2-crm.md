# Phase 2 — CRM and lead intelligence

Deploy `agent/migrations/004_crm.sql` before the application update. It is additive and preserves existing users and leads. A fresh database can use `agent/schema.sql`.

- Leads: six-stage board and table, drag/drop plus keyboard-accessible stage selectors, search and filters, selected or filtered CSV export.
- Lead profile: editable contact information, calendar-date follow-ups, separate timestamped notes, stage/follow-up history and outreach history. Won/lost leads are excluded from overdue indicators.
- Duplicate checks: same normalized email, source reference, or business name plus city within an account. Legacy duplicates are retained; different branches sharing one name and city may need manual review.
- Baseline fit: target-market keyword match (60), location match/unspecified (20/15), email/phone/website presence (8/7/5). No target market means no fit score. On-demand AI assessment uses the existing provider router and usage accounting. It receives saved listing and business profile data, not contact values or private lead notes. AI scores are estimates; changing relevant lead or profile details invalidates the assessment. No live website crawl, verified contact discovery, or guaranteed conversion prediction.
- Bulk operations: up to 100 selected leads, including stage changes, follow-up dates or clearing dates, and templated editable email drafts. Existing email drafts are not replaced by the bulk operation. Sending remains manual.
- New endpoints: GET `/leads/{id}`, POST `/leads/{id}/notes`, POST `/leads/{id}/analyze`, POST `/leads/bulk`. GET `/leads` supports limit/offset; the UI loads up to 2,000 leads and explicitly indicates when only part of the pipeline is loaded.
- No new API keys or services are required; existing model quotas and provider availability apply. Analysis requests are limited to three per account per minute, plus the existing usage budget.

Test in a throwaway database using `TEST_DATABASE_URL` and `python -m pytest`; run `npm run build` inside web.
