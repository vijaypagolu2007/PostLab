import assert from 'node:assert/strict';
import test from 'node:test';
import { hashVisitorId, type AnalyticsEnv } from '../src/app';
import {
  assertPrivateJson,
  dailyStats,
  dailyView,
  eventCount,
  hasCors,
  rowCount,
  sendEvent,
  summaryView,
  uuid,
  visitorCount,
  withDb,
} from './helpers';

const at = (year: number, month: number, day: number, hour = 12, minute = 0) =>
  Date.UTC(year, month - 1, day, hour, minute, 0, 0);

test('schema contains required tables, indexes, triggers, views and constraints', (t) => {
  const db = withDb(t);
  const objects = db.query<{ type: string; name: string }>(
    "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
  );
  const names = new Set(objects.map((object) => object.name));
  for (const table of ['visitors', 'events', 'visitor_days', 'daily_stats']) {
    assert.ok(names.has(table), `table ${table}`);
  }
  for (const trigger of [
    'events_after_insert',
    'visitor_days_after_insert',
    'visitor_days_after_export',
  ]) {
    assert.ok(names.has(trigger), `trigger ${trigger}`);
  }
  for (const view of ['analytics_daily', 'analytics_summary']) {
    assert.ok(names.has(view), `view ${view}`);
  }
  assert.equal(objects.filter((object) => object.type === 'index').length, 7);
  assert.equal(objects.filter((object) => object.type === 'table').length, 4);
  assert.equal(objects.filter((object) => object.type === 'trigger').length, 3);
  assert.equal(objects.filter((object) => object.type === 'view').length, 2);

  const initialSummary = summaryView(db);
  assert.equal(initialSummary.cumulative_estimated_unique_browsers, 0);
  assert.equal(initialSummary.cumulative_returning_browsers, 0);
  assert.equal(initialSummary.cumulative_successful_exports, 0);
  assert.equal(initialSummary.cumulative_visitor_to_export_rate, null);
  assert.deepEqual(dailyView(db), []);

  assert.throws(() => {
    db.run(
      `INSERT INTO visitors (
        visitor_hash, first_seen_day, first_seen_at, last_seen_day, last_seen_at, expires_at
      ) VALUES ('short', '2027-01-10', '2027-01-10T00:00:00.000Z', '2027-01-10', '2027-01-10T00:00:00.000Z', '2027-04-10T00:00:00.000Z')`,
    );
  });
  assert.throws(() => {
    db.run(
      `INSERT INTO visitors (
        visitor_hash, first_seen_day, first_seen_at, last_seen_day, last_seen_at, expires_at
      ) VALUES ('${'a'.repeat(64)}', '2027-01-10', '2027-01-10T00:00:00.000Z', '2027-01-10', '2027-01-10T00:00:00.000Z', '2027-04-10T00:00:00.000Z')`,
    );
    db.run(
      `INSERT INTO events (event_id, visitor_hash, event_type, day, created_at, expires_at)
       VALUES ('${uuid(1)}', '${'a'.repeat(64)}', 'unsupported', '2027-01-10', '2027-01-10T00:00:00.000Z', '2027-04-10T00:00:00.000Z')`,
    );
  });
  db.run('DELETE FROM visitors');
  assert.equal(rowCount(db, 'visitors'), 0);
});

test('accepted events are deduplicated across retries and simultaneous tabs', async (t) => {
  const db = withDb(t);
  const now = at(2027, 1, 10);
  const visitorA = uuid(1);
  const visitorB = uuid(2);
  const retryId = uuid(100);

  const duplicateResponses = await Promise.all(
    Array.from({ length: 5 }, () => sendEvent(db, 'visit', retryId, visitorA, now)),
  );
  duplicateResponses.forEach((response) => assert.equal(response.status, 202));
  assert.equal(eventCount(db), 1);
  assert.equal(visitorCount(db), 1);
  assert.equal(rowCount(db, 'visitor_days'), 1);
  assert.equal(Number(dailyStats(db)[0].visit_events), 1);
  assert.equal(Number(dailyStats(db)[0].accepted_events), 1);

  const visits = await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      sendEvent(db, 'visit', uuid(200 + index), visitorA, now),
    ),
  );
  visits.forEach((response) => assert.equal(response.status, 202));

  const pngExports = await Promise.all(
    Array.from({ length: 3 }, (_, index) =>
      sendEvent(db, 'export_png', uuid(300 + index), visitorA, now),
    ),
  );
  pngExports.forEach((response) => assert.equal(response.status, 202));

  const svgExports = await Promise.all(
    Array.from({ length: 2 }, (_, index) =>
      sendEvent(db, 'export_svg', uuid(400 + index), visitorA, now),
    ),
  );
  svgExports.forEach((response) => assert.equal(response.status, 202));

  const otherVisitor = await sendEvent(db, 'export_svg', uuid(500), visitorB, now);
  assert.equal(otherVisitor.status, 202);

  const stats = dailyStats(db)[0];
  assert.equal(stats.day, '2027-01-10');
  assert.equal(Number(stats.active_browsers), 2);
  assert.equal(Number(stats.new_browsers), 2);
  assert.equal(Number(stats.returning_browsers), 0);
  assert.equal(Number(stats.new_returning_browsers), 0);
  assert.equal(Number(stats.visit_events), 11);
  assert.equal(Number(stats.png_exports), 3);
  assert.equal(Number(stats.svg_exports), 3);
  assert.equal(Number(stats.exporting_browsers), 2);
  assert.equal(Number(stats.new_exporting_browsers), 2);
  assert.equal(Number(stats.accepted_events), 17);

  const visitorRows = db.query<{
    visitor_hash: string;
    exported: number;
    exports_total: number;
    first_export_day: string | null;
  }>('SELECT visitor_hash, exported, exports_total, first_export_day FROM visitors');
  const hashA = await hashVisitorId(visitorA);
  const hashB = await hashVisitorId(visitorB);
  const rowA = visitorRows.find((row) => row.visitor_hash === hashA);
  const rowB = visitorRows.find((row) => row.visitor_hash === hashB);
  assert.deepEqual(rowA, {
    visitor_hash: hashA,
    exported: 1,
    exports_total: 5,
    first_export_day: '2027-01-10',
  });
  assert.deepEqual(rowB, {
    visitor_hash: hashB,
    exported: 1,
    exports_total: 1,
    first_export_day: '2027-01-10',
  });

  const summary = summaryView(db);
  assert.equal(summary.cumulative_estimated_unique_browsers, 2);
  assert.equal(summary.cumulative_returning_browsers, 0);
  assert.equal(summary.cumulative_png_exports, 3);
  assert.equal(summary.cumulative_svg_exports, 3);
  assert.equal(summary.cumulative_successful_exports, 6);
  assert.equal(summary.cumulative_estimated_exporting_browsers, 2);
  assert.equal(summary.cumulative_visitor_to_export_rate, 1);

  const rowADays = db.query<{
    day: string;
    is_new_browser: number;
    is_returning: number;
    is_new_returning: number;
    has_export: number;
    is_new_exporter: number;
  }>(
    `SELECT day, is_new_browser, is_returning, is_new_returning, has_export, is_new_exporter
     FROM visitor_days WHERE visitor_hash = ?`,
    hashA,
  );
  assert.deepEqual(rowADays, [
    {
      day: '2027-01-10',
      is_new_browser: 1,
      is_returning: 0,
      is_new_returning: 0,
      has_export: 1,
      is_new_exporter: 1,
    },
  ]);
});

test('daily and cumulative metrics cover rollover, returning browsers and conversion', async (t) => {
  const db = withDb(t);
  const visitorA = uuid(1);
  const visitorB = uuid(2);
  const visitorC = uuid(3);
  const visitorD = uuid(4);
  let nextEvent = 100;
  const emit = (event: string, visitor: string, now: number) =>
    sendEvent(db, event, uuid(nextEvent++), visitor, now);

  const day1 = at(2027, 1, 10);
  for (const [event, visitor] of [
    ['visit', visitorA],
    ['export_png', visitorA],
    ['export_png', visitorA],
    ['export_svg', visitorA],
    ['visit', visitorB],
    ['export_png', visitorB],
  ]) {
    assert.equal((await emit(event, visitor, day1)).status, 202);
  }

  const day2 = at(2027, 1, 11);
  for (const [event, visitor] of [
    ['visit', visitorA],
    ['visit', visitorC],
    ['export_svg', visitorC],
    ['visit', visitorD],
  ]) {
    assert.equal((await emit(event, visitor, day2)).status, 202);
  }

  const day3 = at(2027, 1, 12);
  assert.equal((await emit('visit', visitorA, day3)).status, 202);

  const daily = dailyView(db);
  assert.equal(daily.length, 3);
  const pick = (row: Record<string, unknown>) => ({
    day: row.day,
    estimated_unique_browsers: row.estimated_unique_browsers,
    new_estimated_browsers: row.new_estimated_browsers,
    returning_browsers: row.returning_browsers,
    new_returning_browsers: row.new_returning_browsers,
    visit_events: row.visit_events,
    png_exports: row.png_exports,
    svg_exports: row.svg_exports,
    successful_exports: row.successful_exports,
    estimated_exporting_browsers: row.estimated_exporting_browsers,
    new_exporting_browsers: row.new_exporting_browsers,
    accepted_events: row.accepted_events,
    visitor_to_export_rate: row.visitor_to_export_rate,
  });
  assert.deepEqual(pick(daily[0]), {
    day: '2027-01-10',
    estimated_unique_browsers: 2,
    new_estimated_browsers: 2,
    returning_browsers: 0,
    new_returning_browsers: 0,
    visit_events: 2,
    png_exports: 3,
    svg_exports: 1,
    successful_exports: 4,
    estimated_exporting_browsers: 2,
    new_exporting_browsers: 2,
    accepted_events: 6,
    visitor_to_export_rate: 1,
  });
  assert.deepEqual(pick(daily[1]), {
    day: '2027-01-11',
    estimated_unique_browsers: 3,
    new_estimated_browsers: 2,
    returning_browsers: 1,
    new_returning_browsers: 1,
    visit_events: 3,
    png_exports: 0,
    svg_exports: 1,
    successful_exports: 1,
    estimated_exporting_browsers: 1,
    new_exporting_browsers: 1,
    accepted_events: 4,
    visitor_to_export_rate: 0.333333,
  });
  assert.deepEqual(pick(daily[2]), {
    day: '2027-01-12',
    estimated_unique_browsers: 1,
    new_estimated_browsers: 0,
    returning_browsers: 1,
    new_returning_browsers: 0,
    visit_events: 1,
    png_exports: 0,
    svg_exports: 0,
    successful_exports: 0,
    estimated_exporting_browsers: 0,
    new_exporting_browsers: 0,
    accepted_events: 1,
    visitor_to_export_rate: 0,
  });

  const summary = summaryView(db);
  assert.equal(summary.cumulative_estimated_unique_browsers, 4);
  assert.equal(summary.cumulative_returning_browsers, 1);
  assert.equal(summary.cumulative_png_exports, 3);
  assert.equal(summary.cumulative_svg_exports, 2);
  assert.equal(summary.cumulative_successful_exports, 5);
  assert.equal(summary.cumulative_estimated_exporting_browsers, 3);
  assert.equal(summary.cumulative_visitor_to_export_rate, 0.75);

  const hashA = await hashVisitorId(visitorA);
  const daysA = db.query<{
    day: string;
    is_new_browser: number;
    is_returning: number;
    is_new_returning: number;
  }>(
    `SELECT day, is_new_browser, is_returning, is_new_returning
     FROM visitor_days WHERE visitor_hash = ? ORDER BY day`,
    hashA,
  );
  assert.deepEqual(daysA, [
    { day: '2027-01-10', is_new_browser: 1, is_returning: 0, is_new_returning: 0 },
    { day: '2027-01-11', is_new_browser: 0, is_returning: 1, is_new_returning: 1 },
    { day: '2027-01-12', is_new_browser: 0, is_returning: 1, is_new_returning: 0 },
  ]);
});

test('retention purges expired pseudonymous rows while aggregates remain', async (t) => {
  const db = withDb(t);
  const env = { RETENTION_DAYS: '30' };
  const visitorA = uuid(1);
  const visitorB = uuid(2);
  const visitorC = uuid(3);
  const hashA = await hashVisitorId(visitorA);

  const start = at(2027, 1, 1, 0, 0);
  assert.equal((await sendEvent(db, 'visit', uuid(100), visitorA, start, env)).status, 202);
  assert.equal((await sendEvent(db, 'export_png', uuid(101), visitorA, start, env)).status, 202);

  const beforeExpiry = at(2027, 1, 30, 23, 59) + 59_999;
  assert.equal((await sendEvent(db, 'visit', uuid(102), visitorB, beforeExpiry, env)).status, 202);
  assert.equal(visitorCount(db), 2);
  assert.equal(rowCount(db, 'events'), 3);

  const expiry = at(2027, 1, 31, 0, 0);
  assert.equal((await sendEvent(db, 'visit', uuid(103), visitorC, expiry, env)).status, 202);

  assert.equal(visitorCount(db), 2);
  assert.equal(eventCount(db), 2);
  assert.equal(rowCount(db, 'visitor_days'), 2);
  const remainingHashes = db
    .query<{ visitor_hash: string }>('SELECT visitor_hash FROM visitors')
    .map((row) => row.visitor_hash);
  assert.equal(remainingHashes.includes(hashA), false);
  assert.equal(db.query('SELECT * FROM events WHERE visitor_hash = ?', hashA).length, 0);
  assert.equal(db.query('SELECT * FROM visitor_days WHERE visitor_hash = ?', hashA).length, 0);

  const firstDay = db.query<Record<string, number>>(
    "SELECT * FROM daily_stats WHERE day = '2027-01-01'",
  )[0];
  assert.equal(Number(firstDay.active_browsers), 1);
  assert.equal(Number(firstDay.new_browsers), 1);
  assert.equal(Number(firstDay.visit_events), 1);
  assert.equal(Number(firstDay.png_exports), 1);
  assert.equal(Number(firstDay.exporting_browsers), 1);
  assert.equal(Number(firstDay.accepted_events), 2);

  const summary = summaryView(db);
  assert.equal(summary.cumulative_estimated_unique_browsers, 3);
  assert.equal(summary.cumulative_png_exports, 1);
  assert.equal(summary.cumulative_estimated_exporting_browsers, 1);
  assert.equal(summary.cumulative_visitor_to_export_rate, 0.333333);
});

test('retention slides with activity and old events expire independently', async (t) => {
  const db = withDb(t);
  const env = { RETENTION_DAYS: '30' };
  const visitorD = uuid(4);
  const visitorE = uuid(5);
  const visitorF = uuid(6);
  const hashD = await hashVisitorId(visitorD);

  assert.equal(
    (await sendEvent(db, 'visit', uuid(200), visitorD, at(2027, 1, 1, 0, 0), env)).status,
    202,
  );
  assert.equal(
    (await sendEvent(db, 'visit', uuid(201), visitorD, at(2027, 1, 20, 0, 0), env)).status,
    202,
  );

  const jan31 = at(2027, 1, 31, 0, 0);
  assert.equal((await sendEvent(db, 'visit', uuid(202), visitorE, jan31, env)).status, 202);
  assert.equal(visitorCount(db), 2);
  assert.equal(eventCount(db), 2);
  const dEvents = db.query<{ day: string }>(
    'SELECT day FROM events WHERE visitor_hash = ? ORDER BY day',
    hashD,
  );
  assert.deepEqual(dEvents, [{ day: '2027-01-20' }]);
  assert.equal(db.query('SELECT * FROM visitor_days WHERE visitor_hash = ?', hashD).length, 2);

  const feb19 = at(2027, 2, 19, 12, 0);
  assert.equal((await sendEvent(db, 'visit', uuid(203), visitorF, feb19, env)).status, 202);
  const remainingHashes = db
    .query<{ visitor_hash: string }>('SELECT visitor_hash FROM visitors')
    .map((row) => row.visitor_hash);
  assert.equal(remainingHashes.includes(hashD), false);
  assert.equal(remainingHashes.length, 2);
  assert.equal(eventCount(db), 2);
  assert.equal(db.query('SELECT * FROM visitor_days WHERE visitor_hash = ?', hashD).length, 0);

  const summary = summaryView(db);
  assert.equal(summary.cumulative_estimated_unique_browsers, 3);
  assert.equal(summary.cumulative_returning_browsers, 1);
});

test('per-visitor minute limit allows retries, other visitors and the next minute', async (t) => {
  const db = withDb(t);
  const env = { MAX_EVENTS_PER_VISITOR_PER_MINUTE: '2' };
  const visitorA = uuid(1);
  const visitorB = uuid(2);
  const base = at(2027, 1, 10, 12, 0);

  assert.equal((await sendEvent(db, 'visit', uuid(100), visitorA, base + 10_000, env)).status, 202);
  assert.equal((await sendEvent(db, 'visit', uuid(101), visitorA, base + 20_000, env)).status, 202);

  const limited = await sendEvent(db, 'visit', uuid(102), visitorA, base + 30_000, env);
  assert.equal(limited.status, 429);
  assert.deepEqual(await limited.json(), { error: 'rate_limited' });
  assert.equal(hasCors(limited), true);
  assertPrivateJson(limited);
  assert.equal(eventCount(db), 2);

  const retry = await sendEvent(db, 'visit', uuid(101), visitorA, base + 40_000, env);
  assert.equal(retry.status, 202);
  assert.equal(eventCount(db), 2);
  assert.equal(Number(dailyStats(db)[0].accepted_events), 2);

  assert.equal((await sendEvent(db, 'visit', uuid(103), visitorB, base + 45_000, env)).status, 202);
  assert.equal(eventCount(db), 3);

  assert.equal((await sendEvent(db, 'visit', uuid(104), visitorA, base + 71_000, env)).status, 202);
  assert.equal(eventCount(db), 4);
  const aVisits = db.query<{ count: number }>(
    'SELECT COUNT(*) AS count FROM events WHERE visitor_hash = ?',
    await hashVisitorId(visitorA),
  )[0];
  assert.equal(Number(aVisits.count), 3);
});

test('global daily cap rejects burst writes and resets on the next UTC day', async (t) => {
  const db = withDb(t);
  const env = { MAX_DAILY_EVENTS: '2' };
  const day1 = at(2027, 1, 10);
  const visitorA = uuid(1);
  const visitorB = uuid(2);
  const visitorC = uuid(3);

  assert.equal((await sendEvent(db, 'visit', uuid(100), visitorA, day1, env)).status, 202);
  assert.equal((await sendEvent(db, 'visit', uuid(101), visitorB, day1, env)).status, 202);

  const blocked = await sendEvent(db, 'visit', uuid(102), visitorC, day1, env);
  assert.equal(blocked.status, 429);
  assert.deepEqual(await blocked.json(), { error: 'rate_limited' });
  assert.equal(eventCount(db), 2);
  assert.equal(visitorCount(db), 2, 'blocked requests must not create visitor rows');
  assert.equal(Number(dailyStats(db)[0].accepted_events), 2);

  const retry = await sendEvent(db, 'visit', uuid(100), visitorA, day1, env);
  assert.equal(retry.status, 202);
  assert.equal(eventCount(db), 2);

  const day2 = at(2027, 1, 11);
  assert.equal((await sendEvent(db, 'visit', uuid(103), visitorC, day2, env)).status, 202);
  assert.equal(eventCount(db), 3);
  const summary = summaryView(db);
  assert.equal(summary.cumulative_estimated_unique_browsers, 3);
});

test('platform rate limiter is keyed by visitor hash and denial avoids D1', async (t) => {
  const db = withDb(t);
  const visitorA = uuid(1);
  const expectedHash = await hashVisitorId(visitorA);
  const calls: string[] = [];
  const limiter = {
    async limit(options: { key: string }) {
      calls.push(options.key);
      return { success: calls.length === 1 };
    },
  };
  const env: Partial<AnalyticsEnv> = { INGEST_RATE_LIMITER: limiter };

  assert.equal(
    (await sendEvent(db, 'visit', uuid(100), visitorA, at(2027, 1, 10), env)).status,
    202,
  );
  const limited = await sendEvent(db, 'visit', uuid(101), visitorA, at(2027, 1, 10), env);
  assert.equal(limited.status, 429);
  assert.deepEqual(calls, [expectedHash, expectedHash]);
  assert.equal(expectedHash.includes(visitorA), false);
  assert.equal(eventCount(db), 1);
  assert.equal(db.batchCount, 1);

  const deniedDb = withDb(t);
  let deniedCalls = 0;
  const denied = await sendEvent(
    deniedDb,
    'visit',
    uuid(102),
    visitorA,
    at(2027, 1, 10),
    {
      INGEST_RATE_LIMITER: {
        async limit() {
          deniedCalls += 1;
          return { success: false };
        },
      },
    },
  );
  assert.equal(denied.status, 429);
  assert.equal(deniedCalls, 1);
  assert.equal(deniedDb.batchCount, 0);
  assert.equal(visitorCount(deniedDb), 0);
});

test('limiter binding failure still enforces strict D1 limits', async (t) => {
  const db = withDb(t);
  const visitorA = uuid(1);
  const env: Partial<AnalyticsEnv> = {
    MAX_EVENTS_PER_VISITOR_PER_MINUTE: '1',
    INGEST_RATE_LIMITER: {
      async limit() {
        throw new Error('limiter unavailable');
      },
    },
  };
  const base = at(2027, 1, 10);
  assert.equal((await sendEvent(db, 'visit', uuid(100), visitorA, base, env)).status, 202);
  const limited = await sendEvent(db, 'visit', uuid(101), visitorA, base + 1000, env);
  assert.equal(limited.status, 429);
  assert.equal(eventCount(db), 1);
});

test('D1 failure returns a generic 500 without leaking details and recovers', async (t) => {
  const db = withDb(t);
  const visitorA = uuid(1);
  const eventId = uuid(100);
  const now = at(2027, 1, 10);

  db.nextBatchError = new Error('D1_ERROR: database or disk is full: SQLITE_FULL');
  const failed = await sendEvent(db, 'visit', eventId, visitorA, now);
  assert.equal(failed.status, 500);
  assert.equal(hasCors(failed), true);
  assertPrivateJson(failed);
  const body = await failed.text();
  assert.equal(body.includes('disk'), false);
  assert.equal(body.includes('SQLITE'), false);
  assert.equal(body.includes('D1_ERROR'), false);
  assert.deepEqual(JSON.parse(body), { error: 'server_error' });
  assert.equal(eventCount(db), 0);
  assert.equal(visitorCount(db), 0);

  const recovered = await sendEvent(db, 'visit', eventId, visitorA, now);
  assert.equal(recovered.status, 202);
  assert.equal(eventCount(db), 1);
  assert.equal(visitorCount(db), 1);
});

test('batch failures roll back all writes and do not expose internal errors', async (t) => {
  const db = withDb(t);
  db.run(
    `CREATE TRIGGER fail_svg BEFORE INSERT ON events
     WHEN NEW.event_type = 'export_svg'
     BEGIN
       SELECT RAISE(ABORT, 'simulated storage quota failure');
     END`,
  );
  const now = at(2027, 1, 10);
  const failed = await sendEvent(db, 'export_svg', uuid(100), uuid(1), now);
  assert.equal(failed.status, 500);
  const body = await failed.text();
  assert.match(body, /"server_error"/);
  assert.equal(body.includes('simulated'), false);
  assert.equal(body.includes('quota'), false);
  assert.equal(body.includes('RAISE'), false);
  assert.equal(rowCount(db, 'visitors'), 0);
  assert.equal(rowCount(db, 'events'), 0);
  assert.equal(rowCount(db, 'visitor_days'), 0);
  assert.equal(rowCount(db, 'daily_stats'), 0);

  db.run('DROP TRIGGER fail_svg');
  assert.equal((await sendEvent(db, 'visit', uuid(100), uuid(1), now)).status, 202);
  assert.equal(eventCount(db), 1);
});

test('duplicate lookup failure returns a generic 500 and retry still dedupes', async (t) => {
  const db = withDb(t);
  const visitorA = uuid(1);
  const eventId = uuid(100);
  const now = at(2027, 1, 10);
  assert.equal((await sendEvent(db, 'visit', eventId, visitorA, now)).status, 202);

  db.nextQueryError = new Error('D1_ERROR: connection lost');
  const failed = await sendEvent(db, 'visit', eventId, visitorA, now);
  assert.equal(failed.status, 500);
  const body = await failed.text();
  assert.equal(body.includes('connection'), false);
  assert.equal(body.includes('D1_ERROR'), false);
  assert.equal(eventCount(db), 1);

  const retry = await sendEvent(db, 'visit', eventId, visitorA, now);
  assert.equal(retry.status, 202);
  assert.equal(eventCount(db), 1);
});

test('foreign key cascade removes pseudonymous children but keeps aggregates', async (t) => {
  const db = withDb(t);
  const now = at(2027, 1, 10);
  assert.equal((await sendEvent(db, 'visit', uuid(100), uuid(1), now)).status, 202);
  db.run('DELETE FROM visitors');
  assert.equal(rowCount(db, 'visitors'), 0);
  assert.equal(rowCount(db, 'events'), 0);
  assert.equal(rowCount(db, 'visitor_days'), 0);
  assert.equal(rowCount(db, 'daily_stats'), 1);
  assert.deepEqual(db.query('PRAGMA foreign_key_check'), []);
});
