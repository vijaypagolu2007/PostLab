import assert from 'node:assert/strict';
import test from 'node:test';
import {
  EVENT_PATH,
  handleRequest,
  parseAllowedOrigins,
  parseConfig,
  type AnalyticsEnv,
} from '../src/app';
import {
  ENDPOINT,
  ORIGIN,
  assertPrivateJson,
  dailyStats,
  eventCount,
  hasCors,
  makeEnv,
  makeRequest,
  payload,
  rowCount,
  send,
  uuid,
  visitorCount,
  withDb,
} from './helpers';

test('config enables only on true and clamps limits and retention', () => {
  const enabled = parseConfig(makeEnv(undefined));
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.retentionDays, 90);
  assert.equal(enabled.maxEventsPerVisitorPerMinute, 30);
  assert.equal(enabled.maxDailyEvents, 2000);

  assert.equal(parseConfig(makeEnv(undefined, { ANALYTICS_ENABLED: ' TRUE ' })).enabled, true);
  for (const value of ['false', '0', 'yes', '', undefined]) {
    const env = makeEnv(undefined, { ANALYTICS_ENABLED: value });
    assert.equal(parseConfig(env).enabled, false, String(value));
  }

  const clamped = parseConfig(
    makeEnv(undefined, {
      RETENTION_DAYS: '9999',
      MAX_EVENTS_PER_VISITOR_PER_MINUTE: '0',
      MAX_DAILY_EVENTS: '-5',
    }),
  );
  assert.equal(clamped.retentionDays, 365);
  assert.equal(clamped.maxEventsPerVisitorPerMinute, 1);
  assert.equal(clamped.maxDailyEvents, 1);

  const fallbacks = parseConfig(
    makeEnv(undefined, {
      RETENTION_DAYS: 'abc',
      MAX_EVENTS_PER_VISITOR_PER_MINUTE: '1.5',
      MAX_DAILY_EVENTS: '',
    }),
  );
  assert.equal(fallbacks.retentionDays, 90);
  assert.equal(fallbacks.maxEventsPerVisitorPerMinute, 30);
  assert.equal(fallbacks.maxDailyEvents, 2000);

  const high = parseConfig(
    makeEnv(undefined, {
      MAX_EVENTS_PER_VISITOR_PER_MINUTE: '999999',
      MAX_DAILY_EVENTS: '999999',
    }),
  );
  assert.equal(high.maxEventsPerVisitorPerMinute, 1000);
  assert.equal(high.maxDailyEvents, 10000);
});

test('origin allowlist accepts exact HTTPS origins only', () => {
  const origins = parseAllowedOrigins(
    [
      ' https://post-lab-amber.vercel.app ',
      'https://second.example,',
      'http://insecure.example',
      'https://trailing.example/',
      'https://path.example/app',
      'https://query.example/?a=1',
      'https://hash.example/#x',
      'https://user:pass@creds.example',
      'not a url',
      '',
      'https://post-lab-amber.vercel.app',
    ].join(','),
  );
  assert.deepEqual([...origins].sort(), [
    'https://post-lab-amber.vercel.app',
    'https://second.example',
  ]);
  assert.deepEqual([...parseAllowedOrigins(undefined)], []);
  assert.deepEqual([...parseAllowedOrigins('')], []);
});

test('disabled switch returns 404 without touching bindings or CORS', async () => {
  for (const value of ['false', undefined, '0']) {
    const env: AnalyticsEnv = {
      DB: undefined as unknown as D1Database,
      ANALYTICS_ENABLED: value,
      ALLOWED_ORIGINS: ORIGIN,
    };
    const validBody = payload('visit', uuid(1), uuid(2));
    for (const request of [
      makeRequest(validBody),
      makeRequest(null, { method: 'OPTIONS' }),
      makeRequest(null, { method: 'GET', url: 'https://analytics.postlab.example/v1/stats' }),
    ]) {
      const response = await handleRequest(request, env);
      assert.equal(response.status, 404);
      assert.equal(hasCors(response), false);
      assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
      assert.deepEqual(await response.json(), { error: 'not_found' });
    }
  }
});

test('allowed origin gets strict CORS and preflight without credentials', async (t) => {
  const db = withDb(t);
  const preflight = await send(db, null, { method: 'OPTIONS' });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(preflight.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');
  assert.equal(preflight.headers.get('Access-Control-Allow-Headers'), 'Content-Type');
  assert.equal(preflight.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(preflight.headers.get('Access-Control-Max-Age'), '600');
  assert.equal(preflight.headers.get('Cache-Control'), 'no-store');
  assert.equal(db.batchCount, 0);

  const allowed = await send(db, payload('visit', uuid(1), uuid(2)), {});
  assert.equal(allowed.status, 202);
  assert.equal(hasCors(allowed), true);
  assert.equal(allowed.headers.get('Vary'), 'Origin');
  assert.equal(allowed.headers.get('Access-Control-Allow-Credentials'), null);
  assert.equal(allowed.headers.get('Cache-Control'), 'no-store');
  assert.equal(allowed.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(await allowed.text(), '');
});

test('second allowlisted origin is accepted and reflected exactly', async (t) => {
  const db = withDb(t);
  const envOverrides = { ALLOWED_ORIGINS: `${ORIGIN}, https://second.example` };
  const response = await send(
    db,
    payload('visit', uuid(1), uuid(2)),
    { origin: 'https://second.example' },
    Date.UTC(2027, 0, 10, 12, 0, 0),
    envOverrides,
  );
  assert.equal(response.status, 202);
  assert.equal(hasCors(response, 'https://second.example'), true);
  assert.equal(eventCount(db), 1);
});

test('foreign, missing, insecure and malformed origins are rejected without CORS', async (t) => {
  const db = withDb(t);
  const envOverrides = { ALLOWED_ORIGINS: `${ORIGIN},http://localhost:3000,https://bad.example/path` };
  const origins = [
    'https://evil.example',
    `${ORIGIN}.evil.example`,
    'https://evil-post-lab-amber.vercel.app',
    'http://post-lab-amber.vercel.app',
    'http://localhost:3000',
    'https://bad.example',
    'null',
    '',
    null,
  ];
  for (const origin of origins) {
    const response = await send(
      db,
      payload('visit', uuid(1), uuid(2)),
      { origin },
      Date.UTC(2027, 0, 10, 12, 0, 0),
      envOverrides,
    );
    assert.equal(response.status, 403, String(origin));
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
    assert.equal(response.headers.get('Access-Control-Allow-Credentials'), null);
    assert.deepEqual(await response.json(), { error: 'forbidden' });
  }
  const preflight = await send(db, null, { method: 'OPTIONS', origin: 'https://evil.example' });
  assert.equal(preflight.status, 403);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(db.batchCount, 0);
  assert.equal(rowCount(db, 'events'), 0);
});

test('enabled worker with empty allowlist fails closed', async (t) => {
  const db = withDb(t);
  const response = await send(
    db,
    payload('visit', uuid(1), uuid(2)),
    {},
    Date.UTC(2027, 0, 10, 12, 0, 0),
    { ALLOWED_ORIGINS: '' },
  );
  assert.equal(response.status, 403);
  assert.equal(db.batchCount, 0);
});

test('only POST /v1/events exists and no stats endpoint is exposed', async (t) => {
  const db = withDb(t);
  const valid = payload('visit', uuid(1), uuid(2));
  const cases: Array<[Request, number, string]> = [
    [makeRequest(null, { method: 'GET' }), 405, 'method_not_allowed'],
    [makeRequest(valid, { method: 'PUT' }), 405, 'method_not_allowed'],
    [makeRequest(valid, { method: 'DELETE' }), 405, 'method_not_allowed'],
    [makeRequest(valid, { url: ENDPOINT + '?debug=1' }), 404, 'not_found'],
    [makeRequest(valid, { url: ENDPOINT + '?' }), 404, 'not_found'],
    [makeRequest(valid, { url: ENDPOINT + '/' }), 404, 'not_found'],
    [makeRequest(valid, { url: 'https://analytics.postlab.example/v1/stats' }), 404, 'not_found'],
    [makeRequest(valid, { url: 'https://analytics.postlab.example/v1/daily' }), 404, 'not_found'],
    [makeRequest(valid, { url: 'https://analytics.postlab.example/' }), 404, 'not_found'],
  ];
  for (const [request, status, code] of cases) {
    const response = await handleRequest(request, makeEnv(db), Date.UTC(2027, 0, 10, 12, 0, 0));
    assert.equal(response.status, status, `${request.method} ${request.url}`);
    assert.deepEqual(await response.json(), { error: code });
    if (status === 405) {
      assert.equal(response.headers.get('Allow'), 'POST, OPTIONS');
      assert.equal(hasCors(response), true);
    }
    assert.equal(response.headers.get('Access-Control-Allow-Origin') === ORIGIN, status === 405);
  }
  assert.equal(db.batchCount, 0);
});

test('content type must be application/json and charset suffix is accepted', async (t) => {
  const db = withDb(t);
  for (const contentType of [null, 'text/plain', 'application/x-www-form-urlencoded', 'application/jsonl']) {
    const response = await send(db, payload('visit', uuid(1), uuid(2)), { contentType });
    assert.equal(response.status, 415, String(contentType));
    assert.deepEqual(await response.json(), { error: 'unsupported_media_type' });
  }
  const accepted = await send(db, payload('visit', uuid(1), uuid(2)), {
    contentType: 'Application/JSON; charset=utf-8',
  });
  assert.equal(accepted.status, 202);
  assert.equal(eventCount(db), 1);
});

test('malformed payloads are rejected before any database write', async (t) => {
  const db = withDb(t);
  const validEvent = uuid(1);
  const validVisitor = uuid(2);
  const invalidBodies: Array<[string, unknown]> = [
    ['empty JSON object', {}],
    ['invalid JSON', '{'],
    ['JSON null', 'null'],
    ['JSON array', '[]'],
    ['JSON string', '"visit"'],
    ['JSON number', '123'],
    ['missing event', { eventId: validEvent, visitorId: validVisitor }],
    ['missing eventId', { event: 'visit', visitorId: validVisitor }],
    ['missing visitorId', { event: 'visit', eventId: validEvent }],
    [
      'extra key',
      { event: 'visit', eventId: validEvent, visitorId: validVisitor, metadata: 'secret' },
    ],
    ['unsupported event', { event: 'pageview', eventId: validEvent, visitorId: validVisitor }],
    ['non-string eventId', { event: 'visit', eventId: 123, visitorId: validVisitor }],
    ['non-string visitorId', { event: 'visit', eventId: validEvent, visitorId: null }],
    ['non-v4 eventId', { event: 'visit', eventId: '00000000-0000-1000-8000-000000000001', visitorId: validVisitor }],
    ['non-v4 visitorId', { event: 'visit', eventId: validEvent, visitorId: '00000000-0000-4000-c000-000000000001' }],
    ['short uuid', { event: 'visit', eventId: 'abc', visitorId: validVisitor }],
    ['uuid with URL', { event: 'visit', eventId: validEvent, visitorId: validVisitor + '/secret' }],
    ['prototype pollution key', `{"event":"visit","eventId":"${validEvent}","visitorId":"${validVisitor}","__proto__":{"x":1}}`],
  ];
  for (const [name, body] of invalidBodies) {
    const response = await send(db, body);
    assert.equal(response.status, 400, name);
    assert.deepEqual(await response.json(), { error: 'invalid_request' }, name);
    assert.equal(hasCors(response), true, name);
    assertPrivateJson(response);
  }
  const empty = await send(db, '');
  assert.equal(empty.status, 400);
  assert.equal(db.batchCount, 0);
  assert.equal(eventCount(db), 0);
  assert.equal(visitorCount(db), 0);
  assert.equal(dailyStats(db).length, 0);
});

test('invalid UTF-8 bodies are rejected', async (t) => {
  const db = withDb(t);
  const body = new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]);
  const response = await send(db, null, { body });
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: 'invalid_request' });
  assert.equal(db.batchCount, 0);
});

test('body size limit is 1024 bytes for both declared and streamed bodies', async (t) => {
  const db = withDb(t);
  const base = JSON.stringify(payload('visit', uuid(1), uuid(2)));
  const padded1024 = base + ' '.repeat(1024 - base.length);
  const padded1025 = base + ' '.repeat(1025 - base.length);
  assert.equal(new TextEncoder().encode(padded1024).byteLength, 1024);
  assert.equal(new TextEncoder().encode(padded1025).byteLength, 1025);

  const accepted = await send(db, padded1024);
  assert.equal(accepted.status, 202);

  const rejected = await send(db, padded1025);
  assert.equal(rejected.status, 413);
  assert.deepEqual(await rejected.json(), { error: 'payload_too_large' });
  assert.equal(hasCors(rejected), true);

  const declared = await send(db, base, { headers: { 'content-length': '2048' } });
  assert.equal(declared.status, 413);

  const bytes = new TextEncoder().encode(padded1025);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let offset = 0; offset < bytes.length; offset += 200) {
        controller.enqueue(bytes.subarray(offset, offset + 200));
      }
      controller.close();
    },
  });
  const streamedRequest = new Request(ENDPOINT, {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: stream,
    duplex: 'half',
  } as RequestInit);
  const streamed = await handleRequest(streamedRequest, makeEnv(db), Date.UTC(2027, 0, 10, 12, 0, 0));
  assert.equal(streamed.status, 413);
  assert.deepEqual(await streamed.json(), { error: 'payload_too_large' });

  assert.equal(eventCount(db), 1);
  assert.equal(EVENT_PATH, '/v1/events');
});

test('uppercase UUID payloads are validated and normalised for deduplication', async (t) => {
  const db = withDb(t);
  const eventId = uuid(10);
  const visitorId = uuid(11);
  const first = await send(db, payload('visit', eventId.toUpperCase(), visitorId.toUpperCase()));
  assert.equal(first.status, 202);
  const second = await send(db, payload('visit', eventId, visitorId));
  assert.equal(second.status, 202);
  assert.equal(eventCount(db), 1);
  const stored = db.query<{ event_id: string; visitor_hash: string }>(
    'SELECT event_id, visitor_hash FROM events',
  )[0];
  assert.equal(stored.event_id, eventId);
  assert.equal(stored.visitor_hash, stored.visitor_hash.toLowerCase());
});

test('raw visitor IDs and IP headers are never stored', async (t) => {
  const db = withDb(t);
  const visitorId = uuid(20);
  const response = await send(
    db,
    payload('visit', uuid(21), visitorId),
    {
      headers: {
        'cf-connecting-ip': '203.0.113.9',
        'x-forwarded-for': '198.51.100.7',
        'user-agent': 'Private Test Browser',
      },
    },
  );
  assert.equal(response.status, 202);
  const dump = JSON.stringify([
    db.query('SELECT * FROM visitors'),
    db.query('SELECT * FROM events'),
    db.query('SELECT * FROM visitor_days'),
    db.query('SELECT * FROM daily_stats'),
  ]);
  assert.equal(dump.includes(visitorId), false);
  assert.equal(dump.includes(visitorId.toUpperCase()), false);
  assert.equal(dump.includes('203.0.113.9'), false);
  assert.equal(dump.includes('198.51.100.7'), false);
  assert.equal(dump.includes('Private Test Browser'), false);
  const visitor = db.query<{ visitor_hash: string }>('SELECT visitor_hash FROM visitors')[0];
  assert.match(visitor.visitor_hash, /^[0-9a-f]{64}$/);
  const columns = db.query<{ name: string }>("PRAGMA table_info(events)").map((c) => c.name);
  assert.deepEqual(columns, [
    'event_id',
    'visitor_hash',
    'event_type',
    'day',
    'created_at',
    'expires_at',
  ]);
});

test('response echoing is absent and errors use generic JSON', async (t) => {
  const db = withDb(t);
  const secret = 'do-not-echo';
  const response = await send(db, { event: secret, eventId: uuid(1), visitorId: uuid(2) });
  assert.equal(response.status, 400);
  const text = await response.text();
  assert.equal(text.includes(secret), false);
  assert.deepEqual(JSON.parse(text), { error: 'invalid_request' });
});
