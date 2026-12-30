# BriefReady — Production Launch & Hackathon Demo Guide

## 1. Deployment Artifacts Included

| File | Target Platform | Purpose |
| --- | --- | --- |
| `Dockerfile` | Render / Cloud Run / Docker | Multi-stage Node 22 build with `fonts-noto-core` & `fonts-dejavu-core` for Unicode PDF generation, non-root `node` user, built-in `HEALTHCHECK`. |
| `.dockerignore` | Docker | Keeps `node_modules`, `.env`, local `data/`, and tests out of container images. |
| `render.yaml` | Render | Blueprint for Web Service + managed PostgreSQL + persistent disk mounted at `/app/data/exports`. |
| `vercel.json` | Vercel | SPA routing fallback, `/api/*` rewrite template, HSTS & security headers. |
| `netlify.toml` | Netlify | SPA routing fallback, `/api/*` proxy template, HSTS & security headers. |
| `db/migrations/001..006*.sql` | PostgreSQL | Full idempotent schema including `schema_migrations`, immutability triggers, and Phase 7 indexes. |
| `scripts/migrate-db.ts` | CLI / CI | Transactional SQL migration runner (`npm run db:migrate`). |
| `scripts/migrate-json-to-pg.ts` | CLI | Safe parameterized local-JSON-to-PostgreSQL importer with `--dry-run`. |
| `scripts/smoke-test.ts` | CLI / CI | 16-check live end-to-end verification (`npm run smoke-test`). |

## 2. Deployment Checklist (External Hosting)

1. Provision a **managed PostgreSQL** database and note `DATABASE_URL` (`?sslmode=require`).
2. Deploy the backend container (`Dockerfile`) to **Render** (via `render.yaml`) or **Google Cloud Run**.
3. Set backend environment variables from `.env.example` (`NODE_ENV=production`, `APP_URL`, `ALLOWED_ORIGINS`, `FORCE_HTTPS=true`, `GEMINI_API_KEY`, `STORAGE_MODE=postgres`, `DATABASE_URL`, `ADMIN_PASSCODE`).
4. Run `npm run db:migrate` once against the live database (and optionally `npm run db:migrate-json -- --dry-run` before importing existing local projects).
5. Deploy the React frontend to **Vercel** or **Netlify** and update the `/api/*` rewrite destination in `vercel.json` or `netlify.toml` to your live backend HTTPS URL.
6. Attach your custom domain and verify TLS + `GET /api/health`.
7. Run the live smoke test against the deployed URL:
   ```bash
   SMOKE_BASE_URL="https://YOUR_LIVE_DOMAIN" npm run smoke-test
   ```

> **Status Transparency:** External deployments (Vercel, Netlify, Render, Cloud Run, DNS) are **not** run automatically from inside this workspace and must be triggered in your hosting dashboards. Only local builds, unit tests, and loopback smoke tests are marked verified below.

## 3. Verification Results (Local Runtime — `http://127.0.0.1:3000`)

- **Production build (`compile_applet`)**: Succeeded.
- **Type check (`tsc --noEmit`)**: Passed with 0 errors.
- **Automated suite (`npm test`)**: **39/39 passed, 0 failed** across 6 test suites.
- **JSON → PostgreSQL migration preview (`npm run db:migrate-json -- --dry-run`)**: Succeeded with no writes (`users: 0, briefs: 10, notifications: 0, exports: 0`).
- **End-to-end smoke test (`npm run smoke-test`)**: **16/16 passed** (run in its own rate-limit window after `npm test`):
  1. Homepage & SPA entry loads — HTTP 200, HTML title verified
  2. Health check & storage status — `status=healthy`, `storageMode=json-local`, `aiConfigured=true`
  3. Developer register & login — registered + logged in as `role=developer`
  4. Project creation & rule-based fallback analysis — created 10 items
  5. Evidence verification enforces verbatim quotes — fake quote downgraded to `unclear`
  6. AI Trust Lab executes deterministic suite — `10/10` trust checks passed
  7. Client review link generation & isolation — sanitized portal loaded (no token hashes exposed)
  8. Client feedback submission works — recorded
  9. Client verified approval locks baseline — `verifiedByToken: true` persisted
  10. Scope Guard detects out-of-scope addition — flagged `out_of_scope`
  11. Version history & comparison work — 2 version snapshots persisted
  12. Audit timeline & 405 immutability guard — 12 audit events; `DELETE` blocked (`405`)
  13. PDF export generates real binary PDF — valid `%PDF-` downloaded (`81,641` bytes)
  14. Unauthorized access blocked (`403`/`401`) — private brief (`403`) & admin overview (`401`) blocked
  15. Demo showcase seed & non-destructive reset work — all 4 real projects preserved intact
  16. Cleanup synthetic smoke brief & logout — temporary brief, exports, and smoke user removed; session revoked
- **Note on external hosting**: Docker image build, Vercel/Netlify deploys, Render/Cloud Run deploys, managed PostgreSQL migration execution, and custom domain DNS/TLS still require configuration and execution inside your external provider dashboards.

