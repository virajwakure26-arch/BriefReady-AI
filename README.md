# BriefReady — Stop building on guesses

Built for **HACKTHEFUTURE 2026** by **Team DoomHackers** (Arjun Sharma, Viraj Wakure, Koushik Sanapala, Yash Rathod).

BriefReady converts vague client messages into quote-verified project briefs, protects approved scope with **Scope Guard**, generates professional client-ready PDF reports, and collects **token-verified client approvals** through isolated shareable review links.

**Core Rule:** *"AI can suggest. Evidence must prove. Humans decide. No exact quote from the client, no Confirmed label."*

---

## Production Architecture

```text
+-----------------------------------------------------------------------+
|  Browser (Developer Workspace + Isolated Client Portal /client-review) |
+------------------------------------+----------------------------------+
                                     | HTTPS (TLS + HSTS)
                                     v
+-----------------------------------------------------------------------+
|  Frontend SPA (React 19 + Vite + TypeScript + Tailwind CSS v4)        |
|  Hosting: Vercel (`vercel.json`) or Netlify (`netlify.toml`)          |
|  Rewrites: /api/* -> Backend API origin | /* -> /index.html (SPA)     |
+------------------------------------+----------------------------------+
                                     | REST / JSON (Bearer session /
                                     | expiring review token)
                                     v
+-----------------------------------------------------------------------+
|  Backend API (Node.js 22 + Express — `server.ts`, Dockerized)         |
|  Hosting: Render Web Service (`render.yaml`) or Google Cloud Run      |
|  - Deterministic Quote Verifier (`server/verifier.ts`)                |
|  - Scope Change Intelligence (`server/scopeGuard.ts`)                 |
|  - Version History & Append-Only Audit (`server/history.ts`)          |
|  - PDF & Report Engine (`pdfkit` + Noto/DejaVu Unicode fonts)         |
|  - Security, RBAC, Rate Limits, Graceful Shutdown (`server/security`) |
+----------+-------------------------+-----------------------+----------+
           |                         |                       |
           v                         v                       v
+--------------------+   +----------------------+   +------------------+
| Persistence        |   | AI Extraction Engine |   | File / Doc Store |
| Default: Atomic    |   | Google Gemini API    |   | Frozen PDF/HTML/ |
| JSON (`data/`)     |   | (`@google/genai`,    |   | MD/JSON exports  |
| Production:        |   | server-side only,    |   | Mounted volume   |
| Managed PostgreSQL |   | timeouts + retries + |   | `/app/data/      |
| (`server/db.ts`,   |   | rule-based fallback) |   | exports`         |
| `db/migrations/`)  |   |                      |   |                  |
+--------------------+   +----------------------+   +------------------+
```

### Why These Platforms?
- **Vercel / Netlify (Frontend)**: Global CDN edge caching for immutable Vite hashed assets, zero-config SPA rewrites (`vercel.json` / `netlify.toml`), automatic HTTPS, and `/api/*` reverse-proxy routing.
- **Render / Google Cloud Run (Backend)**: Runs the provided multi-stage `Dockerfile` (with `fonts-noto-core` & `fonts-dejavu-core` for Unicode PDF fidelity), supports `GET /api/health` readiness probes, automatic TLS termination, and clean `SIGTERM` graceful shutdown.
- **Managed PostgreSQL (Render Postgres / Neon / Supabase Postgres / RDS)**: Transactional ACID integrity for append-only `audit_events`, `document_exports`, hashed `review_links`, and multi-instance horizontal scaling.
- **Persistent Disk / Object Storage**: Keeps frozen PDF/HTML/Markdown/JSON artifacts durable across container restarts (`EXPORT_STORAGE_DIR=/app/data/exports`). Note: when deploying across multiple backend instances, switch artifact storage to S3/GCS-compatible object storage.

---

## Key Capabilities

- **Clarity Canvas & Evidence Lens**: Side-by-side workspace mapping verbatim client text to structured requirement branches (`Confirmed`, `Unclear`, `Missing`, `Conflict`).
- **AI Suggestion vs. Client Quote Separation**: Displays AI-suggested interpretations separately from verified verbatim client quotes, along with plain-language verification explanations.
- **Scope Guard**: Compare new client requests against the locked baseline, classify (`In Scope`, `Out of Scope`, `Needs Clarification`, `Possible Conflict`), keep unestimated impacts explicitly blank (`"Impact not yet estimated."`), confirm before accepting changes into new versions, and record full audit events.
- **Client Collaboration Portal (`/client-review/:token`, legacy `/review/:token`)**: Generate, revoke, or regenerate expiring random review links (only SHA-256 hashes stored). Clients see an isolated, chrome-free document to confirm items, request clarification, suggest changes, comment in threads, request scope changes, and submit explicit **idempotent, token-verified final approval** (`verifiedByToken: true`).
- **AI Trust Lab**: Runs **10 live deterministic test scenarios** against the real verifier, contradiction detector, and Scope Guard rules — displaying exact Pass/Fail counts with zero fabricated accuracy percentages.
- **Automatic Version History, Side-by-Side Comparison & Safe Restore**: Captures immutable brief snapshots (SHA-256 duplicate prevention) on meaningful changes, supports side-by-side diffing, and restores older snapshots non-destructively as new versions.
- **Immutable Append-Only Audit Timeline**: Tracks 20 audit event types with server UTC timestamps, actor roles, multi-criteria filtering, and HTTP `405` rejection on mutation attempts.
- **Professional PDF Export Center**: Multi-page consultancy PDFs (`pdfkit` + embedded Unicode fonts, cover page, clickable Table of Contents, running headers/footers, repeating table headers) plus Markdown, JSON, and XSS-safe print-friendly HTML exports.
- **Safe Hackathon Demo Environment**: Dedicated `[DEMO] Artisan Bakery Website — Hackathon Showcase` launcher (`POST /api/demo/seed`) and non-destructive **Reset demo data** button (`POST /api/demo/reset`) that refreshes demo items while strictly preserving every real project.

> **Note:** `backend_fastapi/` is kept only as a deprecated historical reference from the initial prototype. Express (`server.ts`) is the single authoritative backend.

---

## Environment Variables & Hosting Dashboard Mapping

Copy `.env.example` to `.env` for local runs. Never commit `.env` with real secrets.

| Variable | Where to Set | Purpose |
| --- | --- | --- |
| `PORT` | Backend (Render / Cloud Run) | HTTP listen port (default `3000`). |
| `NODE_ENV` | Backend | Set to `production` in hosted deployments. |
| `APP_URL` | Backend | Public HTTPS URL of the app (no trailing slash). Used in review links & CORS. |
| `ALLOWED_ORIGINS` | Backend | Comma-separated extra trusted browser origins (e.g. Vercel/Netlify URL). |
| `FORCE_HTTPS` | Backend | `true` behind TLS proxies to redirect plain HTTP → HTTPS (308) and set HSTS. |
| `GEMINI_API_KEY` | Backend Secret | Server-side Gemini key. If unset, falls back cleanly to rule-based analysis. |
| `GEMINI_TIMEOUT_MS` | Backend | Per-attempt AI timeout in ms (`3000..120000`, default `25000`). |
| `STORAGE_MODE` | Backend | `json-local` (single-node default) or `postgres` (with `DATABASE_URL`). |
| `DATABASE_URL` | Backend Secret | Managed PostgreSQL connection string (`?sslmode=require`). |
| `DATABASE_SSL` | Backend | `true` for managed Postgres TLS (default `true` in production). |
| `DATABASE_POOL_MAX` | Backend | Max `pg.Pool` connections (`2..50`, default `10`). |
| `EXPORT_STORAGE_DIR` | Backend | Directory for frozen export artifacts (e.g. `/app/data/exports`). |
| `ADMIN_PASSCODE` | Backend Secret | Optional passcode (8+ chars) for `POST /api/auth/claim-admin`. |
| `SESSION_TTL_HOURS` | Backend | Developer session lifetime in hours (`1..720`, default `168`). |
| `REVIEW_TOKEN_MAX_DAYS` | Backend | Max client review link duration in days (`1..365`, default `90`). |
| `VITE_API_BASE_URL` | Frontend (Vercel / Netlify) | Leave empty for same-origin or `/api/*` proxy rewrites; set only for cross-origin API calls. |

---

## Setup, Database Migration & Verification Commands

```bash
npm install
cp .env.example .env

# Run locally (Express + Vite on port 3000)
npm run dev

# Build production SPA & type-check
npm run lint
npm run build
npm start

# Run automated unit & security tests (39 tests across 6 suites)
npm test

# Run 16-check end-to-end production smoke test against a live server
npm run smoke-test
# Or target a deployed URL:
# SMOKE_BASE_URL="https://your-live-domain.example.com" npm run smoke-test

# PostgreSQL migrations (requires DATABASE_URL)
npm run db:migrate

# Preview migrating existing data/*.json into PostgreSQL (no writes)
npm run db:migrate-json -- --dry-run
```

---

## Custom Domain & HTTPS Checklist

1. **Frontend (Vercel / Netlify)**: Add your domain (e.g. `briefready.yourdomain.com`), create the `CNAME`/`A` DNS record shown in the dashboard, wait for automatic Let's Encrypt TLS issuance, and confirm `/api/*` rewrite points to your backend HTTPS origin in `vercel.json` / `netlify.toml`.
2. **Backend (Render / Cloud Run)**: Attach your API subdomain (e.g. `api.briefready.yourdomain.com`) if hosting separately, set `APP_URL`, `ALLOWED_ORIGINS`, and `FORCE_HTTPS=true`.
3. **Verify TLS & Health**: Confirm `curl -sI https://YOUR_DOMAIN/api/health` returns `200 OK` with `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store`.

---

## Hackathon Presentation — 13-Step Live Demo Script

1. **Open Projects Dashboard** — Introduce the core problem (*vague client messages lead to scope disputes*) and click **Open showcase demo** (`[DEMO] Artisan Bakery Website — Hackathon Showcase`).
2. **Clarity Canvas** — Show structured branches separated into `Confirmed`, `Unclear`, `Missing`, and `Conflict` with **zero hallucinated requirements**.
3. **Evidence Lens** — Click a `Confirmed` item to highlight the exact verbatim quote inside the original client message.
4. **Show Contradiction** — Point to the live `5 pages` vs. `single-page` conflict caught deterministically between the initial request and follow-up reply.
5. **Fake-Quote Downgrade Proof** — Open **AI Trust Lab** and run the 10 live deterministic scenarios showing every unverified quote is downgraded automatically.
6. **Generate Secure Client Review Link** — In **Client Alignment**, generate an expiring link (note only the SHA-256 hash is stored on the server).
7. **Open Isolated Client Portal (`/client-review/:token`)** — Show the clean client-only document with zero developer dashboard access.
8. **Submit Client Feedback** — Mark an item as confirmed / request clarification and show it arrive in the developer dashboard notifications.
9. **Verify Locked Baseline v1** — Show the immutable `Approved Baseline v1` snapshot created with timestamp and actor attribution.
10. **Scope Guard Check** — Paste *"Also add online ordering and Stripe payment gateway"* and show Scope Guard flags it as `OUT OF SCOPE` against Baseline v1 without inventing costs.
11. **Version Comparison** — Open **Version History → Compare v1 vs. v2** to inspect Added / Modified / Unchanged diffs side by side.
12. **Audit Timeline** — Show the append-only audit trail (filtering by role/event) and note mutation attempts return HTTP `405`.
13. **Export Professional PDF & Safe Reset** — Generate a version-pinned **Complete Project Brief PDF** in the Export Center, then click **Reset demo data** (confirm inline) to show real projects stay untouched.

---

## Security, Reliability & Known Limitations

- **API Keys & Tokens**: `GEMINI_API_KEY` stays strictly server-side; client sessions stay in browser memory; review links are generated with 32 random bytes, shown once, and stored only as SHA-256 hashes checked in constant time.
- **Role-Based Access Control (RBAC)**: Least-privilege `developer` role assigned server-side; admin endpoints require first-run claim or `ADMIN_PASSCODE`.
- **Production Server Hardening**: Bounded HTTP timeouts (`requestTimeout`, `headersTimeout`, `keepAliveTimeout`), `SIGTERM`/`SIGINT` graceful shutdown draining `pg.Pool`, optional `FORCE_HTTPS` + HSTS, rate limiting, CORS origin validation, correlation-ID structured redacted logs, and safe JSON error responses.
- **Known Limitations**:
  - The default local JSON file store (`data/`) and in-memory session map are built for single-node deployments. Multi-instance production scaling requires switching persistence and session storage to managed PostgreSQL (`DATABASE_URL` + `db/migrations/001`–`006`).
  - Export artifacts are stored on disk under `EXPORT_STORAGE_DIR` (mount a persistent disk on Render/Cloud Run, or swap to S3/GCS for horizontally scaled fleets).
  - External hosting accounts (Vercel, Netlify, Render, Cloud Run, custom DNS) are configured in their respective provider dashboards; this repository ships ready-to-use configs (`Dockerfile`, `render.yaml`, `vercel.json`, `netlify.toml`) but does not automatically deploy to external accounts.
