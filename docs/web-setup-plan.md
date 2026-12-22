# Outrivo web workspace

Next.js App Router (Vercel). Routes: landing, login, signup, dashboard, assistant, leads, outreach, history, settings, and usage. The authenticated same-origin proxy exchanges an HttpOnly Secure session cookie for a bearer token to FastAPI. Set AGENT_API_URL on Vercel when using a different backend. See README for migration and account setup. The public business directory is best effort; CSV and manual leads always remain available. No automatic sending.

Production database change: agent/migrations/002_workspace.sql. Existing anonymous data is preserved but not automatically assigned to new accounts.
