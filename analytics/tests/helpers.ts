import assert from 'node:assert/strict';
import type { AnalyticsEnv } from '../src/app';
import { handleRequest } from '../src/app';
import { TestD1 } from './d1-adapter';

export const ORIGIN = 'https://post-lab-amber.vercel.app';
export const ENDPOINT = 'https://analytics.postlab.example/v1/events';

export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}

export function payload(event: string, eventId: string, visitorId: string): Record<string, string> {
  return { event, eventId, visitorId };
}

export function makeEnv(db: TestD1 | undefined, overrides: Partial<AnalyticsEnv> = {}): AnalyticsEnv {
  return {
    DB: db as unknown as D1Database,
    ANALYTICS_ENABLED: 'true',
    ALLOWED_ORIGINS: ORIGIN,
    RETENTION_DAYS: '90',
    MAX_EVENTS_PER_VISITOR_PER_MINUTE: '30',
    MAX_DAILY_EVENTS: '2000',
    ...overrides,
  };
}

export interface RequestOptions {
  origin?: string | null;
  method?: string;
  contentType?: string | null;
  url?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
}

export function makeRequest(body: unknown, options: RequestOptions = {}): Request {
  const method = options.method ?? 'POST';
  const headers = new Headers(options.headers);
  const origin = options.origin === undefined ? ORIGIN : options.origin;
  if (origin !== null) headers.set('origin', origin);
  const contentType = options.contentType === undefined ? 'application/json' : options.contentType;
  if (contentType !== null && method !== 'GET' && method !== 'OPTIONS') {
    headers.set('content-type', contentType);
  }
  let requestBody: BodyInit | null | undefined;
  if (options.body !== undefined) {
    requestBody = options.body;
  } else if (method !== 'GET' && method !== 'OPTIONS') {
    requestBody = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request(options.url ?? ENDPOINT, {
    method,
    headers,
    body: requestBody ?? null,
  });
}

export async function send(
  db: TestD1 | undefined,
  body: unknown,
  options: RequestOptions = {},
  nowMs = Date.UTC(2027, 0, 10, 12, 0, 0),
  envOverrides: Partial<AnalyticsEnv> = {},
): Promise<Response> {
  return handleRequest(makeRequest(body, options), makeEnv(db, envOverrides), nowMs);
}

export async function sendEvent(
  db: TestD1,
  event: string,
  eventId: string,
  visitorId: string,
  nowMs = Date.UTC(2027, 0, 10, 12, 0, 0),
  envOverrides: Partial<AnalyticsEnv> = {},
): Promise<Response> {
  return send(db, payload(event, eventId, visitorId), {}, nowMs, envOverrides);
}

export function eventCount(db: TestD1): number {
  return Number(db.query<{ count: number }>('SELECT COUNT(*) AS count FROM events')[0].count);
}

export function visitorCount(db: TestD1): number {
  return Number(db.query<{ count: number }>('SELECT COUNT(*) AS count FROM visitors')[0].count);
}

export function dailyStats(db: TestD1): Array<Record<string, number | string>> {
  return db.query('SELECT * FROM daily_stats ORDER BY day');
}

export function dailyView(db: TestD1): Array<Record<string, number | string | null>> {
  return db.query('SELECT * FROM analytics_daily ORDER BY day');
}

export function summaryView(db: TestD1): Record<string, number | string | null> {
  return db.query<Record<string, number | string | null>>('SELECT * FROM analytics_summary')[0];
}

export function rowCount(db: TestD1, table: string): number {
  return Number(db.query<{ count: number }>(`SELECT COUNT(*) AS count FROM ${table}`)[0].count);
}

export function withDb(t: { after: (fn: () => void) => void }): TestD1 {
  const db = new TestD1();
  t.after(() => db.close());
  return db;
}

export function hasCors(response: Response, origin = ORIGIN): boolean {
  return response.headers.get('Access-Control-Allow-Origin') === origin;
}

export function assertPrivateJson(response: Response): void {
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
}
