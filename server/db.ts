import { Pool, type PoolConfig, type QueryResult, type QueryResultRow } from 'pg';

let pool: Pool | null = null;

export function isPostgresConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim();
  return Boolean(url && !url.includes('user:password@localhost'));
}

export function getStorageMode(): 'postgres' | 'json-local' {
  if (process.env.STORAGE_MODE === 'postgres' || isPostgresConfigured()) {
    return isPostgresConfigured() ? 'postgres' : 'json-local';
  }
  return 'json-local';
}

function buildPoolConfig(): PoolConfig {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured.');
  }

  const sslEnabled =
    process.env.DATABASE_SSL === 'true' ||
    (process.env.NODE_ENV === 'production' && process.env.DATABASE_SSL !== 'false');

  const maxConnections = Math.min(Math.max(Number(process.env.DATABASE_POOL_MAX) || 10, 2), 50);

  return {
    connectionString,
    max: maxConnections,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 15_000,
    ssl: sslEnabled
      ? {
          rejectUnauthorized: process.env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false',
        }
      : undefined,
  };
}

/**
 * Returns the singleton PostgreSQL pool for production deployments.
 * Uses strictly parameterized queries and bounded connection timeouts.
 */
export function getDbPool(): Pool {
  if (!pool) {
    pool = new Pool(buildPoolConfig());
    pool.on('error', (err) => {
      console.error(
        JSON.stringify({
          ts: new Date().toISOString(),
          level: 'error',
          event: 'pg_pool_error',
          reason: err.message,
        })
      );
    });
  }
  return pool;
}

export async function queryParameterized<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  return getDbPool().query<T>(text, params);
}

export async function checkDatabaseHealth(): Promise<{
  mode: 'postgres' | 'json-local';
  connected: boolean;
  latencyMs?: number;
}> {
  if (!isPostgresConfigured()) {
    return { mode: 'json-local', connected: true };
  }
  const start = Date.now();
  try {
    await queryParameterized('SELECT 1 AS ok');
    return {
      mode: 'postgres',
      connected: true,
      latencyMs: Date.now() - start,
    };
  } catch {
    return {
      mode: 'postgres',
      connected: false,
      latencyMs: Date.now() - start,
    };
  }
}

export async function closeDbPool(): Promise<void> {
  if (!pool) return;
  const active = pool;
  pool = null;
  await active.end();
}
