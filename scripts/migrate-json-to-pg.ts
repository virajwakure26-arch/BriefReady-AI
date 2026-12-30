import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { closeDbPool, getDbPool, isPostgresConfigured } from '../server/db.js';
import type { BriefRecord, DeveloperNotification, ExportHistoryRecord } from '../shared/types.js';
import type { StoredUserRecord } from '../server/store.js';

dotenv.config();

const DRY_RUN = process.argv.includes('--dry-run');
const DATA_DIR = path.resolve(process.cwd(), 'data');

function readJsonArray<T>(filename: string): T[] {
  const target = path.join(DATA_DIR, filename);
  if (!fs.existsSync(target)) return [];
  const parsed = JSON.parse(fs.readFileSync(target, 'utf-8'));
  return Array.isArray(parsed) ? (parsed as T[]) : [];
}

async function main() {
  const users = readJsonArray<StoredUserRecord>('users.json');
  const briefs = readJsonArray<BriefRecord>('briefs.json');
  const notifications = readJsonArray<DeveloperNotification>('notifications.json');
  const exportsList = readJsonArray<ExportHistoryRecord>('exports.json');

  console.info(
    JSON.stringify({
      event: 'migration_plan',
      dryRun: DRY_RUN,
      users: users.length,
      briefs: briefs.length,
      notifications: notifications.length,
      exports: exportsList.length,
    })
  );

  if (DRY_RUN) {
    console.info('Dry run complete. No database records were modified.');
    return;
  }

  if (!isPostgresConfigured()) {
    console.error('DATABASE_URL is not configured. Run with --dry-run to preview counts.');
    process.exit(1);
  }

  const client = await getDbPool().connect();
  try {
    await client.query('BEGIN');

    for (const u of users) {
      await client.query(
        `INSERT INTO users (id, name, email, password_hash, role, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, role = EXCLUDED.role`,
        [u.id, u.name, u.email.toLowerCase(), u.passwordHash, u.role === 'admin' ? 'admin' : 'developer', u.createdAt]
      );
    }

    for (const b of briefs) {
      // Never migrate unverified raw tokens; reviewLinks only contain SHA-256 tokenHash
      await client.query(
        `INSERT INTO briefs (id, owner_id, title, analysis_mode, model_used, is_sample, approval_status, approved_version_number, payload, last_client_feedback_at, trashed_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           approval_status = EXCLUDED.approval_status,
           approved_version_number = EXCLUDED.approved_version_number,
           payload = EXCLUDED.payload,
           updated_at = EXCLUDED.updated_at`,
        [
          b.id,
          b.ownerId ?? null,
          b.title,
          b.analysisMode ?? 'gemini',
          b.modelUsed ?? 'gemini-helium',
          Boolean(b.isSample),
          b.approvalStatus ?? 'draft',
          b.approvedVersionNumber ?? null,
          JSON.stringify(b),
          b.lastClientFeedbackAt ?? null,
          b.trashedAt ?? null,
          b.createdAt,
          b.updatedAt,
        ]
      );

      for (const link of b.reviewLinks ?? []) {
        await client.query(
          `INSERT INTO review_links (id, brief_id, token_hash, token_preview, label, client_name, client_email, expires_at, revoked_at, last_accessed_at, used_for_approval_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
           ON CONFLICT (id) DO NOTHING`,
          [
            link.id,
            b.id,
            link.tokenHash,
            link.tokenPreview,
            link.label,
            link.clientName ?? '',
            link.clientEmail ?? '',
            link.expiresAt,
            link.revokedAt ?? null,
            link.lastAccessedAt ?? null,
            link.usedForApprovalAt ?? null,
            link.createdAt,
          ]
        );
      }
    }

    for (const n of notifications) {
      await client.query(
        `INSERT INTO notifications (id, brief_id, brief_title, type, actor_name, message, read, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
        [n.id, n.briefId, n.briefTitle, n.type, n.actorName, n.message, Boolean(n.read), n.createdAt]
      );
    }

    await client.query('COMMIT');
    console.info('Migration from local JSON to PostgreSQL completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
    await closeDbPool();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
