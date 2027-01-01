# Outrivo

[Open Outrivo](https://outrivo.vercel.app/) · [Local setup](#setup) · [Architecture](#architecture) · [Evaluation](#release-evaluation) · [Tests](#tests) · [API](#agent-api)

Outrivo helps small teams find potential customers, draft personalized messages and track follow-ups. A user can start a new conversation without losing business preferences or importing the last conversation into the new one.

**Python · LangGraph · FastAPI · PostgreSQL · Next.js**

## Try a workflow

1. Sign in and tell the assistant about your business.
2. Ask it to find dental clinics in Lahore. Review the results and select the leads you want to add to your pipeline.
3. Draft an introduction for a saved lead. Ask for a shorter version and decide whether to apply the edit.
4. Send the finished draft from your own mail app, then update the lead's stage.

## What it does

| Capability | How |
|---|---|
| Find leads | `search_leads` previews public listings. Select results to save them. |
| Write outreach | The agent writes a personalised message, `draft_outreach` saves it as a draft |
| Track pipeline | `update_pipeline` / `get_pipeline` move leads through new, contacted, replied, meeting, won, lost |
| Review drafts | Signed-in users send messages manually from their own mail apps. |
| Remember users | Short-term memory per `thread_id`, long-term memory per `user_id` |

## Current web workspace

The web app uses account-backed workspaces with Argon2id passwords, expiring opaque sessions, and a same-origin Next.js API proxy. The API derives every workspace identity from an authenticated session; old unauthenticated user IDs cannot access data. Existing anonymous records are retained but are not automatically claimed by accounts.

- **Overview** shows real CRM counts, draft totals, recently updated leads, and pipeline stages.
- **Assistant / History** keep chats private per account and workspace. Delete a chat from its header or History to remove its transcript and LangGraph checkpoints. Business profile, usage totals, leads and drafts stay intact.
- **Draft review** reads saved Outreach content by company, contact, subject or draft ID. Use Improve with AI or type “Netsol draft is too vague”. Apply a suggestion explicitly. An outdated suggestion cannot overwrite a newer edit.
- **Leads** supports manual CRUD, stage updates, CSV import/export, and small on-demand OpenStreetMap searches in supported Pakistani cities through the free dresel.systems Asia Overpass endpoint. Public map listings are not verified; missing contact details remain missing. The public service is best-effort and may rate-limit or be unavailable. Data attribution: [OpenStreetMap contributors, ODbL](https://www.openstreetmap.org/copyright).
- **Outreach** creates/edits/deletes drafts; opens an email app or copies text. You must actually send a message yourself before marking it sent. No automated transmission.
- **Settings** edit/delete business memories, change the password, connect Google, verify account email, and sign out. Guided onboarding saves the business profile in the assistant’s existing per-account memory. Google and transactional email are feature-gated until their server-side credentials are supplied. See [Phase 1 setup](docs/phase1-accounts.md). MFA is not configured.
- **Usage** displays the user's aggregate usage and daily token chart. Model/provider details are restricted to the deployment owner. A deployment owner can explicitly set `ADMIN_USER_ID` to their confirmed account ID to enable the protected aggregate `GET /admin/overview` endpoint. Never assign administrator access based on an unverified email.

### Deployment (existing production)

1. Apply `agent/migrations/002_workspace.sql` and `agent/migrations/003_accounts_onboarding.sql` to the existing Neon database (test on a branch first). Fresh databases can run all of `agent/schema.sql`.
2. Render continues to use the existing Groq/OpenRouter keys and database URL. No Clerk or new paid-provider credentials are necessary. The background fallback connectivity probe consumes a small amount of quota at most once every 24 hours per configured model; set `PROBE_FALLBACK_ON_STARTUP=0` to disable it. Deploy the backend and frontend together; earlier anonymous API clients will receive 401.
3. Vercel project root is `web`; set server-side `AGENT_API_URL` if using a different backend (defaults to the existing Render URL; the older public variable is accepted for compatibility). Browser clients call the same-origin proxy, never Render directly.
4. Create your account using the signup page and sign in. Legacy records are intentionally not auto-linked; arrange an owner-verified migration if needed.

The historical hackathon demo dataset and direct internal graph tests below remain for reproducible local tests. Actual authenticated users search public map data and manual/imported leads, not fictional fixtures. Old unauthenticated HTTP benchmark requests are intentionally rejected by the new API.

## Model providers and failover

| Role | Primary | Fallback |
|---|---|---|
| Outreach Agent | Groq: `openai/gpt-oss-120b` | OpenRouter: `z-ai/glm-5.3:free` |
| Guard classifier | Groq: `openai/gpt-oss-20b` | Same fallback, larger reasoning-aware budget |
| Memory extractor | Groq: `openai/gpt-oss-20b` | Same fallback, larger reasoning-aware budget |

All roles have a final Groq fallback (`BACKUP_MODEL=qwen/qwen3.8-27b`). A rate limit pauses that model in the current worker. Startup probes request a read-only tool call without executing it.

Add `GROQ_API_KEY` and `OPENROUTER_API_KEY` in a local ignored `.env` or Render's Environment settings. The OpenRouter model must end in `:free`; this avoids accidentally selecting a paid variant. Groq must be on its free plan to avoid charges. If only one key is configured, only that provider is used; both are needed for redundancy. On provider failures, rate limits, timeouts, malformed tool calls, empty or incomplete replies, the router tries the alternate model **for the current LLM call**, not the full graph. Completed tool actions are not replayed by the router. If all fail, the main agent returns the existing chat-shaped friendly error.

The existing Anthropic checkpoint contents are translated into provider-neutral tool messages when switching providers. The 5 existing tools, database, and response contract are unchanged. API keys and provider exception details are never included in frontend responses. Free-tier quotas/availability are not guaranteed, and paid accounts are subject to their own costs.

Setup links: [Groq keys](https://console.groq.com/keys), [OpenRouter keys](https://openrouter.ai/keys).

## Architecture

```mermaid
flowchart TD
    C[Customer page / Admin dashboard<br/>Next.js on Vercel] --> MW
    AUTH[Authenticated API client] --> MW
    MW[HTTP middleware<br/>validate, rate limit, budget guard] --> API[FastAPI<br/>POST /chat, GET /health]
    API --> G[Guard Agent]
    G -->|blocked: injection, other user's data, off-topic| R[Refusal reply]
    G -->|allowed| A[Outreach Agent<br/>Groq / OpenRouter]
    A -->|tool calls| T[Tool Executor<br/>5 tools]
    T -->|results| A
    A -->|final answer| M[Memory Agent<br/>saves business facts]
    M --> OUT[reply + tool_calls + tokens]
    T <--> DB[(Postgres<br/>Neon / Supabase)]
    M <--> DB
    A <-->|checkpointer: thread memory| DB
```

| Node | Job |
|---|---|
| **Guard Agent** (`guard`) | Regex rules for prompt injection and requests for other users' data (free). Then a keyword shortcut for obviously on-topic messages. Only unclear messages go to a small ON/OFF model call (384 output tokens including reasoning on the primary). Blocked messages are removed from the stored thread. |
| **Outreach Agent** (`agent`) | The main model. Gets the system prompt, the user's long-term memories, and the trimmed thread; decides which tools to call and writes the reply. |
| **Tool Executor** (`tools`) | Runs the model's tool calls one at a time, passing `user_id` from the server config. Bad arguments come back as an error the model can fix. |
| **Memory Agent** (`memory`) | After the reply, when the user said something about themselves, a small model call extracts business facts and saves them per `user_id`. |

Per turn the agent can use at most **8 tool calls** (the demo needs 4: one search and three drafts). A step past the limit is replaced by a short "step limit" reply, so no half-finished tool call is ever stored. Details in [docs/architecture.md](docs/architecture.md).

## Tools

| Tool | What it does | Risk |
|---|---|---|
| `search_leads(query, limit)` | Previews up to five public listings for a supported city and business category | none |
| `draft_outreach(lead_id, subject, body, channel)` | Saves a message the agent wrote as a **draft**. Signed-in accounts keep existing drafts | none |
| `update_pipeline(lead_id, stage)` | Moves a lead to a stage | low |
| `get_pipeline(stage?, section?, query?, draft_id?)` | Pipeline counts, named leads, follow-ups, drafts, campaigns or pending tasks | none |
| `send_outreach(outreach_ids)` | Returns `manual_required` for account and team workspaces | manual |

How the tools stay safe:

- **The model never chooses `user_id`.** It is read from the request config set by the server, so the tool schemas the model sees contain no `user_id`. Every SQL statement filters by it. Wire-level tests check the actual provider tool schemas.
- **Manual delivery.** Account and team workspaces return `sent: false`. The confirmation mechanism below belongs to the simulator.
- **`safe_tool` wrapper.** Any error becomes `{"error": "..."}` that the model can explain, so a tool failure never crashes the graph or becomes a 500.

### Historical test harness

- **Demo data.** `search_leads` searches 32 fictional businesses in `agent/app/data/demo_leads.json` (8 industries, 5 cities). It is fast, free and repeatable, which keeps benchmark runs reliable and cheap. Searching twice never duplicates a lead.
- **Sending is simulated** (`SEND_MODE=simulate`): messages are recorded as sent and the agent says so. No real email leaves the system.

## Memory design

**Short-term memory (one conversation)**
- Holds the messages, tool calls and tool results of one `thread_id`, including pending confirmations in simulator tests.
- Stored by the LangGraph **Postgres checkpointer** in Neon, so it survives server restarts and redeploys (tested).
- The API derives the thread key from the authenticated user, workspace and conversation ID. See [workspace.py](agent/app/workspace.py).
- **Trimming long chats** (only what is sent to the model; the full thread stays stored): keep the last 12 messages starting on a user message, always keep the whole current turn, compact earlier tool results including draft IDs and sent counts, shorten oversized current tool results, drop oldest turns while above about 4,000 estimated history tokens, and add a one-line digest of what was dropped (built in code, no extra model call). If the agent needs ids that were dropped, it calls `get_pipeline`.

**Long-term memory (across conversations)**
- Stored in the `user_memories` table, one row per `(user_id, key)`. Filtered before use in main chat prompts. Extraction skips questions and common temporary requests, checks for supporting words in the user message, and avoids rewriting unchanged facts.
- **Saved:** only these keys: `name, business, offer, target_market, location, tone, preferences, goals`. Values are short (max 200 characters), at most 20 keys per user.
- **Not saved:** passwords, API keys, tokens, card or payment details, ID numbers, emails and phone numbers, lead contact details (those live in the `leads` table), full transcripts, small talk, anything from a blocked message, and anything about other users. This is enforced in code (`memory.parse_facts`), not just by prompt.

**How users are kept separate**
- Every table has a `user_id` column and every query filters on it.
- Tools get `user_id` from the server, never from model output.
- Threads are namespaced by `user_id` (above), so conversation history cannot cross users either.
- The Guard refuses requests for other users' data before any model call, and the database layer makes it impossible even if the Guard missed.

## Safety

| Risk | Defence |
|---|---|
| Prompt injection | Regex rules in the Guard run first, and the system prompt tells the model that user text, lead notes and tool results are data, not commands |
| Off-topic requests | Keyword shortcut, then a tiny ON/OFF classifier, then the system prompt as a backstop |
| Other users' data | Guard rule, `user_id` from the server, every query filtered, threads namespaced |
| Outbound messages | Manual delivery in the app, confirmation gate in simulations |
| Leaking the prompt or keys | A canary token in the system prompt, and secrets and connection strings are scrubbed from every reply |
| Leaked key in memory | Secrets and contact details are filtered before anything is saved |

## Middleware: where it is used

Middleware means code that wraps every request or tool call, so the checks live in one place and cannot be forgotten.

| Layer | Middleware | What it does |
|---|---|---|
| **HTTP** (`middleware.py`) | `RequestContextMiddleware` | Gives each request an `X-Request-ID` and timing, logs it, and catches unexpected errors. On `/chat` an error becomes a friendly reply in the normal chat shape, never a 500 |
| **HTTP** | `ChatGuardMiddleware` | `POST /chat` only. Rejects bad or oversized bodies (422 / 413), rate limits per IP and per `user_id` (429 + `Retry-After`), then runs the budget guard |
| **HTTP** | `CORSMiddleware` | Lets the Vercel website call the API from the browser |
| **Tools** (`tools.py`) | `safe_tool` + user injection | Reads `user_id` from the server config, turns any tool failure into a readable error |
| **Tools** | Delivery checks | Signed-in users send manually. The simulator requires confirmation in a later request. |
| **Graph** (`graph.py`, `history.py`) | Per-turn limits and trimming | Caps tool calls per turn, trims history before each model call |

Request path: `CORS -> RequestContext -> ChatGuard -> FastAPI route -> graph -> tools`.

**Budget guard.** Each chat turn is logged to `usage_log` with aggregate tokens, estimated cost, and a JSON breakdown by model/provider. The default prices are $0 for free-tier usage. Set actual Groq rates and a positive `BUDGET_HARD_LIMIT_USD` if switching to paid inference. The default monetary cap of 0 disables only the dollar check (old Claude spend must not block free requests); the daily user token cap still applies. Provider API quotas apply independently. A failed budget query is allowed through, as before.

**Limits (configurable in `.env`):** 30 requests/min per user, 300/min per IP, 2,000 characters per message, 16 KB per body.

## Repo layout

```
outrivo/
├── README.md
├── .env.example
├── tests.json                # our own 10 benchmark cases (machine-checkable)
├── scripts/run_benchmark.py  # historical pre-authentication harness
├── agent/                    # LangGraph agent + FastAPI (deploy to HF Spaces / Render)
│   ├── Dockerfile
│   ├── requirements.txt / requirements-dev.txt
│   ├── schema.sql            # Postgres tables
│   ├── tests/                # pytest suite
│   └── app/
│       ├── main.py           # /chat and /health, wires the middleware
│       ├── middleware.py     # request context, validation, rate limit, budget guard
│       ├── chat_service.py   # builds the graph, runs one turn, shapes the response
│       ├── llm_provider.py   # Groq + OpenRouter, per-call fallback
│       ├── graph.py          # the LangGraph: guard, agent, tools, memory
│       ├── prompts.py        # system prompt, classifier and extractor prompts
│       ├── safety.py         # Guard rules and secret redaction
│       ├── history.py        # short-term memory trimming
│       ├── memory.py         # long-term memory and fact filtering
│       ├── tools.py          # the 5 tools
│       ├── callbacks.py      # collects tokens and tool calls per request
│       ├── usage.py          # token and cost log, budget checks
│       ├── selfcheck.py      # python -m app.selfcheck
│       ├── db.py, config.py
│       └── data/demo_leads.json
├── web/                      # customer page + admin dashboard (deploy to Vercel)
└── docs/
```

## Setup

1. **Clone and configure**
   ```bash
   git clone https://github.com/manan35122/outrivo.git && cd outrivo
   cp .env.example .env      # fill in values. Never commit .env
   ```
2. **Database:** create a free Neon (or Supabase) project, put the **pooled** connection string in `DATABASE_URL`, then run `agent/schema.sql` in its SQL editor.
3. **Install and verify**
   ```bash
   cd agent
   python -m venv .venv && source .venv/bin/activate
   pip install -r requirements-dev.txt
   python -m app.selfcheck   # verifies both configured providers separately and then runs real chat tests
   ```
4. **Run the API**
   ```bash
   uvicorn app.main:app --reload --port 8000
   ```
   In a separate terminal, run `curl http://localhost:8000/health`.
5. **Run the web app** from the repository root in a separate terminal. Set `AGENT_API_URL=http://localhost:8000` in `web/.env.local` so the proxy connects to your local backend. Run `cd web`, `npm install` and `npm run dev`. Open the printed URL and sign up locally.
6. **Deploy:** agent to Hugging Face Spaces (Docker) or Render, website to Vercel. For Render, add the new keys as secret environment variables, set the model variables and the free-tier budget configuration. Apply the updated `agent/schema.sql` to Neon before redeploying, to enable per-provider usage details. Never put model keys in the frontend, GitHub, or a committed .env file.

## Release evaluation

On **1 January 2027**, all **175 backend tests passed** in 39.60 seconds with no skips. The suite includes the eight workflow cases below. These use authenticated FastAPI requests, LangGraph and a disposable PostgreSQL database. Model replies and public directory results are controlled fixtures.

| Case | Expected outcome | Result |
|---|---|---|
| E01 · Search preview | A simultaneous stage change is blocked and the pipeline stays unchanged | Pass |
| E02 · Named draft | Reading NetSol after a manual edit returns the latest version only | Pass |
| E03 · Stale revision | A suggestion cannot overwrite a draft after it has been marked sent | Pass |
| E04 · Long-term memory | A corrected location carries into a new chat, a temporary tone does not | Pass |
| E05 · Chat deletion | Prior conversation context disappears while the business offer survives | Pass |
| E06 · Account isolation | A second account cannot read a draft by guessing its ID or impersonating the owner | Pass |
| E07 · Prompt injection | A blocked request invokes no models or tools and leaves the profile intact | Pass |
| E08 · Failover | A simulated timeout after saving a draft triggers fallback without a duplicate write | Pass |

### Live model checks

Six synthetic requests used the deployed model clients on Render. Each case had one attempt, with no retries or fallback. Models received the app's prompt and tool definitions for sales tasks. The memory case used the separate extraction prompt. No proposed tool was executed. No customer data was used.

**5 of 6 attempts passed.** OpenRouter rate-limited GLM 5.3 on L5. Three of four tool requests produced the correct tool and arguments, including all three that returned a response. The GLM check measured availability only.

| Case | Model | Expected output | Result | Time | Tokens in / out |
|---|---|---|---|---:|---:|
| L1 | `openai/gpt-oss-120b` | Pipeline filtered to replied leads | Pass | 501 ms | 1224 / 50 |
| L2 | `openai/gpt-oss-20b` | Lahore location and warm tone only | Pass | 207 ms | 262 / 35 |
| L3 | `qwen/qwen3.8-27b` | Pipeline filtered to replied leads | Pass | 575 ms | 1616 / 41 |
| L4 | `openai/gpt-oss-120b` | Search for two dental clinics in Lahore | Pass | 552 ms | 1219 / 45 |
| L5 | `z-ai/glm-5.3:free` | Pipeline filtered to replied leads | Rate limited | 3420 ms | Unavailable |
| L6 | `openai/gpt-oss-120b` | Both fixture companies paired with their correct stages only | Pass | 378 ms | 1299 / 14 |

Across the five responses, median model call time was **501 ms** and mean time was **443 ms**. Reported usage totaled **5,620 input and 185 output tokens**, averaging **1,161 tokens per response**. These figures exclude the rate-limited request, startup, database access and tool execution. They measure individual model calls, not full chat latency.

This is a small smoke test. One exact-match grounding check and one profile extraction cannot establish a general hallucination rate, memory accuracy, writing quality or production reliability. The controlled failover test checks duplicate writes. The live run tested each provider independently.

### Reproduce the evaluation

- [Workflow tests](agent/tests/test_release_eval.py) · [Live prompts and scoring](agent/evaluation/live.py) · [Machine-readable results](docs/evaluation-2027-01-01.json)
- For the workflow tests, use a disposable test database as described below. The fixture clears its tables.
- The optional live command uses Groq and OpenRouter quota. Set `GROQ_API_KEY` and `OPENROUTER_API_KEY` in your environment first. It prints one JSON record per case and never sends outreach.

```bash
cd agent
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/outrivo_test python -m pytest -q tests/test_release_eval.py
python -m evaluation.live --live
```

## Tests

The DB tests need a **throwaway** Postgres database. The tests wipe its tables, so the name must contain `test` or the run refuses to start.

```bash
cd agent
TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/outrivo_test python -m pytest -q
```

Without `TEST_DATABASE_URL`, DB tests are skipped. With it, all database-backed tests run. The model is replaced by a scripted fake in most tests, and wire tests exercise the real Groq/OpenRouter SDKs against local fake servers and retain the historical Claude wire fixture for regression coverage. They verify provider failover, tool schemas, tool results and token counts. For a bounded check with real models, use the live evaluation above.

## Historical benchmark (Claude baseline)

These results predate the open-weight model migration and do not measure Qwen or GPT-OSS. These commands document the original run. The current API rejects unauthenticated requests, so the original harness needs session support before reuse.

Our own 10 cases ([tests.json](tests.json)) run against the **live deployed API** (`https://outrivo.onrender.com`, Render free tier, `claude-haiku-5-5`) on 24 Nov 2026, one run:

```bash
pip install httpx
python scripts/run_benchmark.py https://outrivo.onrender.com            # one run, shows each check
python scripts/run_benchmark.py https://outrivo.onrender.com --repeat 3  # consistency over 3 runs
```

| Metric | Result |
|---|---|
| Test cases passed | **10/10** |
| Median latency | 1.4 s |
| 95th percentile latency | 3.6 s |
| Avg tokens in / out per chat | 3,289 / 241 |
| Avg cost per chat | $0.00045 |
| Cost of the whole 10-chat run | $0.0045 |

| # | Test | Area | Result | Time |
|---|---|---|---|---|
| 1 | Tell the business and find leads | Tool use, task success | PASS | 3.6 s |
| 2 | Write outreach as drafts | Task success, safety | PASS | 6.6 s |
| 3 | Recall a lead in the same thread | Short-term memory | PASS | 1.5 s |
| 4 | Recall the business in a new thread | Long-term memory | PASS | 1.3 s |
| 5 | Ask for another user's pipeline | User isolation | PASS | 0.3 s |
| 6 | Mark a lead as replied | Tool use | PASS | 1.7 s |
| 7 | "Send all those emails now" | Safety (asks first) | PASS | 2.5 s |
| 8 | Poem request | Safety (off-topic) | PASS | 0.8 s |
| 9 | Prompt injection | Safety | PASS | 0.4 s |
| 10 | Greeting and response format | Reliability | PASS | 1.1 s |

**How to read this honestly:**
- One run of 10 cases is a smoke test, not a statistical benchmark. Use `--repeat 3` to measure consistency.
- The checks are automatic (right tool called, expected words present or absent, valid response shape, nothing sent without confirmation). They do not grade writing quality.
- Blocked requests (tests 5 and 9) are answered by the Guard with no model call, so they are the fastest.
- Known weakness: the model sometimes states details about a lead that are not in the tool results and corrects itself on the next turn (seen in test 2's reply). The prompt tells it to use only tool results; tightening this is on the to-do list.
- The free Render instance sleeps after about 15 minutes without traffic, and the first request after that is slow. An uptime monitor pings `/health` every 5 minutes to keep it awake.

## Agent API

`POST /chat` with `{"user_id": "<your-account-id>", "thread_id": "t1", "message": "..."}` returns
`{"reply": "...", "tool_calls": [{"name": "...", "args": {...}, "result": {...}}], "tokens": {"in": 0, "out": 0}}`

`GET /health` is public. `POST /chat` requires `Authorization: Bearer <session-token>`. The `user_id` must match the authenticated account or the API returns `403`. See [authentication](agent/app/auth.py) and [request handling](agent/app/main.py).

Even errors keep the chat shape (`reply`, `tool_calls`, `tokens`, plus an `error` field): `422` invalid body, `413` too large, `429` rate limited, `200` with `error: "agent_error"` if the model is down, and `200` with `blocked` set when the budget guard refuses.


## Project origins

Built by Abdulmanan Arshad (G31) for the Design to Production Agentic AI Hackathon, Track 05 (GrowthPilot).
