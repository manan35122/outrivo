# Phase 4 — collaboration, operations and support

## Release
Apply `agent/migrations/006_teams_support_monitoring.sql` before deploying the new agent and web release. Existing personal records retain their IDs. The campaign/template/daily-plan foreign keys now reference `data_scopes`, whose personal rows are backfilled from app_users. New sessions create personal scope rows; CRM mutations repair the scope of accounts created during a rolling deployment. No pricing, subscription or billing functionality is added.

## Teams
- Verify the account email, open Teams, create a team, enter a business profile, then invite a verified email. The invitee signs into Outrivo and accepts in Teams. Invitations expire after seven days and can be revoked. No invitation email is automatically transmitted.
- The owner manages data and membership; members can edit shared CRM records, campaigns and drafts. Owner removal/leave is blocked, and members may leave.
- Team scope is supplied explicitly with a request header. The API checks authenticated membership before returning or modifying team records. New teams start empty; personal leads, chats, memory, and usage remain separate. Team CRM, campaign templates, manual outreach and Today’s due lists are shared.
- Ask Outrivo uses the selected workspace. Team chats stay private to the account and use the shared business profile without updating personal memories. Usage is charged to the requesting account. AI lead assessment and planning remain personal features.
- Team selection is tab-local. Changing scope resets the workspace screen. Owners can create five teams, and a team can hold up to 25 members and pending invitations.

## Admin and support
- `/admin` continues to show personal usage; normal users cannot see model names. `/owner` is restricted by the existing server-side ADMIN_USER_ID and displays platform adoption, model usage, internal monitoring and support inbox.
- Users can submit private questions, feedback or bug reports under `/support`. The platform owner can reply, set status and resolve tickets. Users see replies in-app. The landing and support pages link to mananarshad351@gmail.com. No ticket emails are automatically sent.
- Request events are buffered in a bounded queue and periodically aggregated by hour and route template; failures include server errors and structured chat errors. Recent error reports are limited to 10,000 records and 30 days, purged as new request batches arrive. Client error boundary reports send only a fixed route category and error code. Credentials, message bodies, actual URLs, stack traces, IP addresses and account identifiers are not included in telemetry.
- Capture is best effort and cannot measure external availability, incidents when the app/DB are offline, or traffic outside the backend. Existing Render/Vercel health and logs remain the independent diagnostic surfaces. No third-party monitoring subscription or paid service is required.
