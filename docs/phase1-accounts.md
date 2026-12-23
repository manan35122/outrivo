# Phase 1 — accounts and business onboarding

## Release
1. Apply `agent/migrations/003_accounts_onboarding.sql` to a test branch, then to production before deploying the changed backend. The migration preserves existing accounts, hashes, sessions, lead records and chat history. Existing addresses remain unverified until verified.
2. Deploy Render and Vercel from the same commit. Existing email/password login works without any new provider credentials.
3. New email signups and first-time Google accounts enter guided onboarding. Existing accounts can start or revisit the wizard from the dashboard or Settings. Non-empty answers update only allowed business memory keys. Skip preserves all existing facts.

## Google sign-in (optional; no paid service required for basic OAuth)
Create an OAuth 2.0 **Web application** client in [Google Cloud Console](https://console.cloud.google.com/auth/clients). Configure Branding and Audience for Outrivo. If using Testing, add test accounts and use those to test the flow; publish when appropriate.

Authorized origin: `https://outrivo.vercel.app`

Authorized redirect URI (exact): `https://outrivo.vercel.app/api/auth/google/callback`

Set the following server-side only in the existing Render Outrivo service:
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `PUBLIC_WEB_URL=https://outrivo.vercel.app` (default already matches)

The sign-in button activates when both credentials are configured. OAuth uses a server-side code exchange, a short-lived HttpOnly state/nonce/PKCE cookie, Google-auth ID token validation, and a stable Google subject identifier. No access or refresh tokens are stored. Only openid, email and profile scopes are requested. An existing account with the same email must first sign in by password and explicitly connect matching Google in Settings; accounts are never silently merged. Google-only accounts use Google to sign in; email/password recovery applies only to verified password accounts. Verify addresses not authoritative through Google separately.

## Email verification and recovery (optional)
Create a [Resend](https://resend.com/) sending API key and verify your sending domain/address as required by Resend. Resend's test sender is not a substitute for public delivery to arbitrary users. Configure Render:
- `RESEND_API_KEY` (sending-only, not public)
- `AUTH_EMAIL_FROM` (e.g. `Outrivo <accounts@your-verified-domain.example>`)

When configured, password signup automatically sends a verification email. Existing users can request verification from Settings, and users can request password recovery. Disable provider click tracking for these account messages. These are transactional account emails only; no prospect outreach is automatically sent.

Verification links last 24 hours and require the corresponding signed-in account. Reset links last 30 minutes, are single-use, stored only as hashes, and revoke all sessions when consumed. Reset requests return the same generic response for unknown, unverified, Google-only and verified password addresses. Existing users should verify their email before relying on email recovery. Users can request a new verification email after a one-minute cooldown. Failed deliveries should be retried, not marked verified.

## Smoke tests
- Sign in with an existing email/password; click the workspace logo; you should remain signed in at Overview. Visit the public homepage and check for Open workspace; visiting Login with a valid session redirects to Overview.
- Use a disposable account for signup/onboarding and confirm supplied business information appears in Settings and is used as AI memory.
- Verify email and reset password only after configuring Resend. Old sessions should fail after a successful reset.
- With Google credentials configured, test new user signup, repeat login, same-email collision, explicit linking from Settings, cancel, and invalid state.
- Run `pytest` with a disposable test database (name must include `test`); run `npm run build` from `web`.

Do not commit OAuth secrets, provider keys, real reset links, or database connection strings. Do not enable public Google OAuth until the correct consent screen and callback have been tested.
