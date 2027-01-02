export const EVENT_PATH = '/v1/events';
export const ANALYTICS_EVENTS = ['visit', 'export_png', 'export_svg'] as const;
export type AnalyticsEventType = (typeof ANALYTICS_EVENTS)[number];

const MAX_BODY_BYTES = 1024;
const HASH_DOMAIN = 'postlab-analytics-v1:';
const DEFAULT_RETENTION_DAYS = 90;
const DEFAULT_MAX_EVENTS_PER_VISITOR_PER_MINUTE = 30;
const DEFAULT_MAX_DAILY_EVENTS = 2000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface RateLimiterBinding {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface AnalyticsEnv {
  DB: D1Database;
  ANALYTICS_ENABLED?: string;
  ALLOWED_ORIGINS?: string;
  RETENTION_DAYS?: string;
  MAX_EVENTS_PER_VISITOR_PER_MINUTE?: string;
  MAX_DAILY_EVENTS?: string;
  INGEST_RATE_LIMITER?: RateLimiterBinding;
}

export interface AnalyticsConfig {
  enabled: boolean;
  allowedOrigins: Set<string>;
  retentionDays: number;
  maxEventsPerVisitorPerMinute: number;
  maxDailyEvents: number;
}

function clampInteger(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw.trim());
  if (!Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function parseAllowedOrigins(raw: string | undefined): Set<string> {
  const origins = new Set<string>();
  for (const part of (raw ?? '').split(',')) {
    const candidate = part.trim();
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.protocol !== 'https:') continue;
      if (url.username || url.password || url.search || url.hash) continue;
      if (url.pathname !== '/' || candidate !== url.origin) continue;
      origins.add(url.origin);
    } catch {
      // Ignore malformed allowlist entries instead of opening access.
    }
  }
  return origins;
}

export function parseConfig(env: AnalyticsEnv): AnalyticsConfig {
  return {
    enabled: (env.ANALYTICS_ENABLED ?? '').trim().toLowerCase() === 'true',
    allowedOrigins: parseAllowedOrigins(env.ALLOWED_ORIGINS),
    retentionDays: clampInteger(env.RETENTION_DAYS, DEFAULT_RETENTION_DAYS, 1, 365),
    maxEventsPerVisitorPerMinute: clampInteger(
      env.MAX_EVENTS_PER_VISITOR_PER_MINUTE,
      DEFAULT_MAX_EVENTS_PER_VISITOR_PER_MINUTE,
      1,
      1000,
    ),
    maxDailyEvents: clampInteger(env.MAX_DAILY_EVENTS, DEFAULT_MAX_DAILY_EVENTS, 1, 10000),
  };
}

export async function hashVisitorId(visitorId: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${HASH_DOMAIN}${visitorId.toLowerCase()}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface ValidatedPayload {
  event: AnalyticsEventType;
  eventId: string;
  visitorId: string;
}

function validatePayload(text: string): ValidatedPayload | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.length !== 3 ||
    !keys.includes('event') ||
    !keys.includes('eventId') ||
    !keys.includes('visitorId')
  ) {
    return null;
  }
  const { event, eventId, visitorId } = record;
  if (typeof event !== 'string' || !ANALYTICS_EVENTS.includes(event as AnalyticsEventType)) {
    return null;
  }
  if (typeof eventId !== 'string' || typeof visitorId !== 'string') return null;
  if (!UUID_V4.test(eventId) || !UUID_V4.test(visitorId)) return null;
  return {
    event: event as AnalyticsEventType,
    eventId: eventId.toLowerCase(),
    visitorId: visitorId.toLowerCase(),
  };
}

type BodyReadResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'invalid' | 'too_large' };

async function readLimitedBody(request: Request, limit: number): Promise<BodyReadResult> {
  const declared = request.headers.get('content-length');
  if (declared !== null) {
    if (!/^\d+$/.test(declared)) return { ok: false, reason: 'invalid' };
    if (Number(declared) > limit) return { ok: false, reason: 'too_large' };
  }
  if (!request.body) return { ok: false, reason: 'invalid' };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        try {
          await reader.cancel();
        } catch {
          // The request is already rejected; ignore stream cancellation errors.
        }
        return { ok: false, reason: 'too_large' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (total === 0) return { ok: false, reason: 'invalid' };
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

function headersFor(origin: string | null, allowOrigin: boolean): Headers {
  const headers = new Headers();
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (allowOrigin && origin) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.append('Vary', 'Origin');
  }
  return headers;
}

function errorResponse(
  status: number,
  code: string,
  origin: string | null,
  allowOrigin: boolean,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = headersFor(origin, allowOrigin);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  for (const [name, value] of Object.entries(extraHeaders ?? {})) headers.set(name, value);
  return new Response(JSON.stringify({ error: code }), { status, headers });
}

function emptyResponse(
  status: number,
  origin: string | null,
  allowOrigin: boolean,
  extraHeaders?: Record<string, string>,
): Response {
  const headers = headersFor(origin, allowOrigin);
  for (const [name, value] of Object.entries(extraHeaders ?? {})) headers.set(name, value);
  return new Response(null, { status, headers });
}

export async function handleRequest(
  request: Request,
  env: AnalyticsEnv,
  nowMs: number = Date.now(),
): Promise<Response> {
  const config = parseConfig(env);
  if (!config.enabled) return errorResponse(404, 'not_found', null, false);

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return errorResponse(404, 'not_found', null, false);
  }
  if (url.pathname !== EVENT_PATH || url.search !== '' || request.url.includes('?')) {
    return errorResponse(404, 'not_found', null, false);
  }

  const origin = request.headers.get('origin');
  if (!origin || !config.allowedOrigins.has(origin)) {
    return errorResponse(403, 'forbidden', null, false);
  }

  if (request.method === 'OPTIONS') {
    return emptyResponse(204, origin, true, {
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '600',
    });
  }
  if (request.method !== 'POST') {
    return errorResponse(405, 'method_not_allowed', origin, true, { Allow: 'POST, OPTIONS' });
  }

  const contentType = (request.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return errorResponse(415, 'unsupported_media_type', origin, true);
  }

  const body = await readLimitedBody(request, MAX_BODY_BYTES);
  if (!body.ok) {
    if (body.reason === 'too_large') return errorResponse(413, 'payload_too_large', origin, true);
    return errorResponse(400, 'invalid_request', origin, true);
  }
  const payload = validatePayload(body.text);
  if (!payload) return errorResponse(400, 'invalid_request', origin, true);

  try {
    const visitorHash = await hashVisitorId(payload.visitorId);

    if (env.INGEST_RATE_LIMITER) {
      try {
        const { success } = await env.INGEST_RATE_LIMITER.limit({ key: visitorHash });
        if (!success) return errorResponse(429, 'rate_limited', origin, true);
      } catch {
        // The binding is approximate per-location defense in depth. Strict D1
        // limits below still apply if the binding is unavailable.
      }
    }

    const now = new Date(nowMs);
    const nowIso = now.toISOString();
    const day = nowIso.slice(0, 10);
    const expiresIso = new Date(nowMs + config.retentionDays * 86_400_000).toISOString();
    const minuteStartIso = new Date(Math.floor(nowMs / 60_000) * 60_000).toISOString();

    const results = await env.DB.batch([
      env.DB.prepare('DELETE FROM events WHERE expires_at <= ?').bind(nowIso),
      env.DB.prepare('DELETE FROM visitors WHERE expires_at <= ?').bind(nowIso),
      env.DB.prepare(
        `INSERT INTO visitors (
          visitor_hash, first_seen_day, first_seen_at, last_seen_day, last_seen_at, expires_at
        )
        SELECT ?, ?, ?, ?, ?, ?
        WHERE COALESCE((SELECT accepted_events FROM daily_stats WHERE day = ?), 0) < ?
          AND NOT EXISTS (SELECT 1 FROM events WHERE event_id = ?)
        ON CONFLICT(visitor_hash) DO NOTHING`,
      ).bind(
        visitorHash,
        day,
        nowIso,
        day,
        nowIso,
        expiresIso,
        day,
        config.maxDailyEvents,
        payload.eventId,
      ),
      env.DB.prepare(
        `INSERT INTO events (
          event_id, visitor_hash, event_type, day, created_at, expires_at
        )
        SELECT ?, ?, ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM events WHERE event_id = ?)
          AND (
            SELECT COUNT(*) FROM events
            WHERE visitor_hash = ? AND created_at >= ?
          ) < ?
          AND COALESCE((SELECT accepted_events FROM daily_stats WHERE day = ?), 0) < ?
        ON CONFLICT(event_id) DO NOTHING
        RETURNING event_id`,
      ).bind(
        payload.eventId,
        visitorHash,
        payload.event,
        day,
        nowIso,
        expiresIso,
        payload.eventId,
        visitorHash,
        minuteStartIso,
        config.maxEventsPerVisitorPerMinute,
        day,
        config.maxDailyEvents,
      ),
    ]);

    const inserted = results[3]?.results ?? [];
    if (inserted.length > 0) return emptyResponse(202, origin, true);

    const existing = await env.DB.prepare('SELECT event_id FROM events WHERE event_id = ?')
      .bind(payload.eventId)
      .all();
    if ((existing.results?.length ?? 0) > 0) return emptyResponse(202, origin, true);

    return errorResponse(429, 'rate_limited', origin, true);
  } catch {
    return errorResponse(500, 'server_error', origin, true);
  }
}
