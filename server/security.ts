import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Generates a cryptographically strong URL-safe token for client review links or auth sessions.
 */
export function generateSecureToken(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Returns the SHA-256 hex hash of a token so raw tokens are never stored at rest.
 */
export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Constant-time hash comparison to prevent timing side-channels.
 */
export function verifyTokenHash(rawToken: string, storedHash: string): boolean {
  if (!rawToken || !storedHash || !/^[0-9a-f]{64}$/i.test(storedHash)) return false;
  const actual = Buffer.from(hashToken(rawToken), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Constant-time check against precomputed SHA-256 buffer (used to avoid repeated hashing in loops).
 */
export function timingSafeHexEquals(actualHex: string, expectedHex: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(actualHex) || !/^[0-9a-f]{64}$/i.test(expectedHex)) return false;
  const actual = Buffer.from(actualHex, 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/**
 * Constant-time string comparison for passcodes / secrets (hashes both sides first to equalize length).
 */
export function safeSecretEqual(input: string, expected: string): boolean {
  if (!input || !expected) return false;
  const a = crypto.createHash('sha256').update(input).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * Hashes a user password with per-user random salt via scrypt.
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash in constant time.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  if (!/^[0-9a-f]{16,}$/i.test(salt) || !/^[0-9a-f]{128}$/i.test(keyHex)) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(keyHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/**
 * Lightweight in-process monitoring metrics (no PII, no payloads, no secrets).
 */
const metricsState = {
  startedAtMs: Date.now(),
  totalRequests: 0,
  errors4xx: 0,
  errors5xx: 0,
  totalLatencyMs: 0,
};

export function getRequestMetricsSnapshot() {
  return {
    uptimeSeconds: Math.max(0, Math.floor((Date.now() - metricsState.startedAtMs) / 1000)),
    total: metricsState.totalRequests,
    errors4xx: metricsState.errors4xx,
    errors5xx: metricsState.errors5xx,
    avgLatencyMs:
      metricsState.totalRequests > 0
        ? Math.round((metricsState.totalLatencyMs / metricsState.totalRequests) * 10) / 10
        : 0,
  };
}

/**
 * Safe structured request logger that assigns a correlation ID and omits sensitive headers,
 * query strings, tokens, and request/response bodies.
 */
export function safeRequestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();
  const requestId = `req_${crypto.randomBytes(6).toString('hex')}`;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    if (!req.path.startsWith('/api/')) return;
    const ms = Date.now() - start;
    metricsState.totalRequests += 1;
    metricsState.totalLatencyMs += ms;
    if (res.statusCode >= 500) metricsState.errors5xx += 1;
    else if (res.statusCode >= 400) metricsState.errors4xx += 1;

    // Redact portal token path segments and strip query parameters entirely
    const sanitizedPath = req.path
      .replace(/\/api\/portal\/[^/]+/, '/api/portal/[redacted]')
      .replace(/\/api\/auth\/[^/]+/, (m) => m);
    console.info(
      JSON.stringify({
        ts: new Date().toISOString(),
        level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
        requestId,
        method: req.method,
        path: sanitizedPath,
        status: res.statusCode,
        latencyMs: ms,
      })
    );
  });
  next();
}

/**
 * Baseline HTTP security headers tailored for AI Studio iframe hosting.
 * Intentionally omits X-Frame-Options so the preview iframe renders normally.
 */
export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  if (req.path.startsWith('/api/')) {
    // Prevent browsers and proxies from caching authenticated or token-scoped API responses
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
}

/**
 * Builds an explicit allowlist of trusted origins for cross-origin API calls.
 * Never returns wildcard '*' on authenticated endpoints.
 */
function parseAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const appUrl = process.env.APP_URL;
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      origins.add(new URL(appUrl).origin);
    } catch {
      // ignore invalid APP_URL
    }
  }
  const extra = process.env.ALLOWED_ORIGINS;
  if (extra) {
    for (const part of extra.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      try {
        origins.add(new URL(trimmed).origin);
      } catch {
        // ignore invalid origin
      }
    }
  }
  return origins;
}

export function apiCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const origin = req.headers.origin;
  if (!origin) {
    next();
    return;
  }

  const allowed = parseAllowedOrigins();
  const host = req.get('host');
  const isSameHost = (() => {
    if (!host) return false;
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  })();

  if (isSameHost || allowed.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
    return;
  }

  if (req.path.startsWith('/api/')) {
    if (req.method === 'OPTIONS') {
      res.status(403).end();
      return;
    }
    // Reject cross-origin state-changing requests from untrusted origins
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(403).json({ error: 'Cross-origin request denied.' });
      return;
    }
  }
  next();
}

/**
 * Centralized Express error handler that returns safe JSON errors without leaking stack traces.
 */
export function centralErrorHandler(
  err: Error & { status?: number; statusCode?: number; type?: string },
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (res.headersSent) return;

  const isJsonParseError = err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400);
  const isTooLarge = err.type === 'entity.too.large' || err.status === 413;

  const status = isTooLarge
    ? 413
    : isJsonParseError
      ? 400
      : typeof err.statusCode === 'number' && err.statusCode >= 400 && err.statusCode < 600
        ? err.statusCode
        : typeof err.status === 'number' && err.status >= 400 && err.status < 600
          ? err.status
          : 500;

  const safePath = req.path.replace(/\/api\/portal\/[^/]+/, '/api/portal/[redacted]');
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      level: 'error',
      event: 'unhandled_route_error',
      method: req.method,
      path: safePath,
      status,
      reason: isJsonParseError ? 'invalid_json' : isTooLarge ? 'payload_too_large' : err.name || 'Error',
    })
  );

  const message = isTooLarge
    ? 'Request payload is too large. Reduce the message or file size and retry.'
    : isJsonParseError
      ? 'Invalid JSON in request body.'
      : status >= 500
        ? 'An unexpected server error occurred. Please try again.'
        : err.message || 'Request could not be completed.';

  res.status(status).json({ error: message });
}

interface BucketEntry {
  count: number;
  resetAt: number;
}

const DEFAULT_MAX_KEYS = 5_000;

/**
 * Sliding-window in-memory rate limiter keyed by client IP + route group,
 * with a bounded bucket map to prevent memory exhaustion from spoofed IP floods.
 */
export function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  label: string;
  maxKeys?: number;
}) {
  const buckets = new Map<string, BucketEntry>();
  const maxKeys = options.maxKeys ?? DEFAULT_MAX_KEYS;

  // Periodic cleanup to avoid unbounded memory growth
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of buckets.entries()) {
      if (v.resetAt <= now) buckets.delete(k);
    }
  }, Math.max(options.windowMs, 60_000));
  if (typeof cleanup.unref === 'function') cleanup.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim().slice(0, 64)
        : req.socket.remoteAddress) || 'unknown';
    const key = `${options.label}:${ip}`;
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      if (buckets.size >= maxKeys) {
        // Evict oldest inserted entry to keep memory strictly bounded
        const oldestKey = buckets.keys().next().value;
        if (oldestKey) buckets.delete(oldestKey);
      }
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    if (existing.count >= options.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}

/**
 * Strips any potential control characters and caps string length safely.
 */
export function sanitizePlainText(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

/**
 * Parses safe optional pagination query parameters.
 */
export function parsePaginationParams(
  query: Record<string, unknown>,
  defaults: { limit: number; maxLimit: number } = { limit: 50, maxLimit: 200 }
): { paginated: boolean; page: number; limit: number; offset: number } {
  const hasExplicit = query.page !== undefined || query.limit !== undefined;
  const rawPage = Number(query.page);
  const rawLimit = Number(query.limit);
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? Math.min(rawPage, 10_000) : 1;
  const limit =
    Number.isInteger(rawLimit) && rawLimit >= 1
      ? Math.min(rawLimit, defaults.maxLimit)
      : defaults.limit;
  return {
    paginated: hasExplicit,
    page,
    limit,
    offset: (page - 1) * limit,
  };
}
