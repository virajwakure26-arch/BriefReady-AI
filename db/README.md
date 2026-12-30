# Database & Migrations Guide

By default, BriefReady runs out of the box using **atomic local JSON persistence** (`server/store.ts` and `server/exportStore.ts`), storing data under `data/` (`briefs.json`, `users.json`, `notifications.json`, `exports.json`, frozen document files in `data/exports/`, and rollback snapshots inside `data/backups/`).

Every write uses a unique PID + random temporary filename followed by an atomic rename so concurrent operations never collide on a shared `.tmp` file.

## Production PostgreSQL Adapter & Migrations

When deploying BriefReady with managed PostgreSQL (Render Postgres, Neon, Supabase Postgres, RDS, etc.):

1. Set `DATABASE_URL` and `STORAGE_MODE=postgres` in your backend environment (see `.env.example`).
   - `server/db.ts` initializes a bounded singleton `pg.Pool` with TLS enabled in production (`DATABASE_SSL=true`), connection/statement timeouts, and strictly parameterized queries.
   - `GET /api/health` automatically reports `storageMode`, `databaseConnected`, and `databaseLatencyMs`.
2. Apply all SQL migrations idempotently in order using the built-in migration runner (tracked in `schema_migrations`):
   ```bash
   npm run db:migrate
   ```
   Or apply manually with `psql`:
   ```bash
   psql "$DATABASE_URL" -f db/migrations/001_initial_schema.sql
   psql "$DATABASE_URL" -f db/migrations/002_phase1_collaboration_portal.sql
   psql "$DATABASE_URL" -f db/migrations/003_phase4_version_audit.sql
   psql "$DATABASE_URL" -f db/migrations/004_phase5_exports.sql
   psql "$DATABASE_URL" -f db/migrations/005_phase6_security_reliability.sql
   psql "$DATABASE_URL" -f db/migrations/006_phase7_production_indexes.sql
   ```
3. Preview migrating existing local JSON records to PostgreSQL without modifying any data:
   ```bash
   npm run db:migrate-json -- --dry-run
   ```
   When ready to import into a live database with migrations applied:
   ```bash
   npm run db:migrate-json
   ```
4. Store **only** SHA-256 hashes in `review_links.token_hash` and `user_sessions.token_hash` — never raw tokens.
5. Keep `verified_approvals` / `approval_records`, `audit_events`, and `document_exports` append-only and immutable (`audit_events` and `document_exports` include triggers preventing `UPDATE`/`DELETE`).

### Migrations Included
- `001_initial_schema.sql` — core projects, messages, requirements, questions, versions
- `002_phase1_collaboration_portal.sql` — hashed review links, client feedback, verified approvals, notifications
- `003_phase4_version_audit.sql` — version snapshots and immutable audit timeline
- `004_phase5_exports.sql` — frozen document export artifacts and immutability triggers
- `005_phase6_security_reliability.sql` — user roles, session revocation metadata, safety constraints
- `006_phase7_production_indexes.sql` — `schema_migrations` tracking table, `idx_briefs_is_sample`, `idx_briefs_active_updated`, and positive export size check

### Known Limitation
The default JSON file store and in-memory session table are designed for single-node deployments. Multi-instance horizontal scaling should run against PostgreSQL with a shared session table using the migrations above.

## Backup, Recovery & Cleanup

- Export safe backups from **Rules & Settings → Export backup** (`GET /api/backup/export`). Stored token hashes are stripped from exports.
- Restoring (`POST /api/backup/restore`) validates each record's schema, blocks overwriting projects owned by other users (unless caller is an administrator), preserves existing active review links and verified approvals, and automatically saves a timestamped rollback snapshot under `data/backups/` before writing.
- Permanently deleting a project (`DELETE /api/briefs/:id?permanent=true`) also removes its frozen export artifacts from `data/exports/` and `data/exports.json`.
- Check storage readiness anytime via `GET /api/health`.
