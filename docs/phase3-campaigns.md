# Phase 3: Campaign management

Apply `agent/migrations/005_campaigns.sql` before deploying this application version. It is additive; existing accounts, leads, messages, and drafts remain intact. Fresh installations use `agent/schema.sql`.

## Campaign workflow
1. In **Campaigns → New campaign**, enter a goal and configure 1–10 email steps. Each step has a delay in calendar days and editable subject/body.
2. Enroll real CRM leads in New or Contacted (up to 100 per enrollment, 500 per campaign; duplicate enrollment is idempotent; overlapping active sequences are blocked). The first step is due on the enrollment start date plus its delay. The sequence is locked after enrollment or activation.
3. Activate the campaign. The **Today** view includes due campaign steps and the CRM's scheduled lead follow-ups. Dates are local calendar dates; the activity chart uses UTC dates. Pausing preserves dates. No scheduler, worker, or outgoing email API is required.
4. Prepare a draft from a pending step. The same step returns the same draft until it is manually deleted. Review or edit in Outreach, open your own email application, and confirm manually that you sent it. Confirmation advances the sequence exactly once in a database transaction. The next due date is based on the confirmed local calendar date and the next step delay; skip advances without sending. Reschedule changes only the current task date.
5. Record reply, meeting, won, lost, or stop in the campaign recipient list. This stops pending steps, and outcomes except stop also update the lead's global CRM stage. A global CRM stage of replied, meeting, won, or lost suppresses draft creation and confirmation even if altered elsewhere. Completing a campaign cancels remaining steps without deleting history. Completed campaigns accept later outcome updates but not new enrollments or sequence edits.

## Templates and analytics
- Save up to 100 templates. Steps copy template text; later library edits do not rewrite active campaigns. Supported merge fields: name, company, industry, city, business, offer, sender, enclosed in double curly braces. Review all generated drafts. No verified contact discovery, bulk sending, delivery/reply tracking, email open tracking, or click tracking is introduced.
- Campaign metrics derive from manually confirmed sends and the latest recorded outcome for each recipient. Replied-or-later and meeting-or-won are cumulative stage groups, not inferred tracking events; the won/recipient rate does not establish causal attribution. Activity chart counts confirmed sends over the last 30 UTC days.
- Today shows up to 100 due active campaign tasks and 100 due CRM follow-ups. AI prioritization sends only task keys, redacted titles, dates and draft availability to the existing model router, validates returned ordering and keeps all real tasks accessible. Model usage is logged and limited by existing budget and three attempts per local date plus a one-minute cooldown. Fallback is the live chronological list. No new model or API key required.

## Tests
Run the backend suite against a disposable Postgres database (name containing test). `tests/test_phase3_campaigns.py` covers tenant isolation, malformed placeholders, enrollment, overlapping sequences, campaign draft protection, paused send rollback, manual confirmed progression, reschedule, skip, delete/recreate, conversion and daily plan. Run `npm run build` in web.
