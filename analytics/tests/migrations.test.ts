import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const analyticsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wranglerBin = path.join(analyticsDir, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

function runWrangler(args: string[]): string {
  const result = spawnSync(process.execPath, [wranglerBin, ...args], {
    cwd: analyticsDir,
    encoding: 'utf8',
    env: {
      ...process.env,
      CI: 'true',
      NO_COLOR: '1',
      WRANGLER_HIDE_BANNER: 'true',
      WRANGLER_SEND_METRICS: 'false',
    },
    timeout: 120_000,
  });
  assert.equal(
    result.status,
    0,
    `wrangler ${args.join(' ')} failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  return result.stdout;
}

function parseJsonOutput(output: string): Array<{ results?: Array<Record<string, unknown>> }> {
  const start = output.indexOf('[');
  const end = output.lastIndexOf(']');
  assert.ok(start >= 0 && end > start, `no JSON in wrangler output:\n${output}`);
  return JSON.parse(output.slice(start, end + 1));
}

test('Wrangler applies D1 migrations locally and triggers update views', () => {
  const persistDir = mkdtempSync(path.join(tmpdir(), 'postlab-analytics-migrations-'));
  try {
    runWrangler(['d1', 'migrations', 'apply', 'postlab-analytics', '--local', '--persist-to', persistDir]);

    const schemaJson = parseJsonOutput(
      runWrangler([
        'd1',
        'execute',
        'postlab-analytics',
        '--local',
        '--persist-to',
        persistDir,
        '--json',
        '--command',
        "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
      ]),
    );
    const objects = schemaJson.flatMap((entry) => entry.results ?? []);
    const names = new Set(objects.map((object) => object.name));
    for (const expected of [
      'visitors',
      'events',
      'visitor_days',
      'daily_stats',
      'analytics_daily',
      'analytics_summary',
      'events_after_insert',
      'visitor_days_after_insert',
      'visitor_days_after_export',
    ]) {
      assert.ok(names.has(expected), `missing ${expected}`);
    }
    assert.equal(objects.filter((object) => object.type === 'trigger').length, 3);
    assert.equal(objects.filter((object) => object.type === 'view').length, 2);

    const seedPath = path.join(persistDir, 'seed.sql');
    const visitorHash = 'a'.repeat(64);
    writeFileSync(
      seedPath,
      `
      INSERT INTO visitors (
        visitor_hash, first_seen_day, first_seen_at, last_seen_day, last_seen_at, expires_at
      ) VALUES (
        '${visitorHash}', '2027-01-10', '2027-01-10T12:00:00.000Z',
        '2027-01-10', '2027-01-10T12:00:00.000Z', '2027-04-10T12:00:00.000Z'
      );
      INSERT INTO events (event_id, visitor_hash, event_type, day, created_at, expires_at)
      VALUES (
        '00000000-0000-4000-8000-000000000001', '${visitorHash}', 'visit',
        '2027-01-10', '2027-01-10T12:00:00.000Z', '2027-04-10T12:00:00.000Z'
      );
      INSERT INTO events (event_id, visitor_hash, event_type, day, created_at, expires_at)
      VALUES (
        '00000000-0000-4000-8000-000000000002', '${visitorHash}', 'export_png',
        '2027-01-10', '2027-01-10T12:01:00.000Z', '2027-04-10T12:01:00.000Z'
      );
      INSERT INTO events (event_id, visitor_hash, event_type, day, created_at, expires_at)
      VALUES (
        '00000000-0000-4000-8000-000000000003', '${visitorHash}', 'visit',
        '2027-01-11', '2027-01-11T12:00:00.000Z', '2027-04-11T12:00:00.000Z'
      );
      `,
    );
    runWrangler([
      'd1',
      'execute',
      'postlab-analytics',
      '--local',
      '--persist-to',
      persistDir,
      '--file',
      seedPath,
    ]);

    const summaryJson = parseJsonOutput(
      runWrangler([
        'd1',
        'execute',
        'postlab-analytics',
        '--local',
        '--persist-to',
        persistDir,
        '--json',
        '--command',
        'SELECT * FROM analytics_summary',
      ]),
    );
    const summary = summaryJson.flatMap((entry) => entry.results ?? [])[0];
    assert.deepEqual(summary, {
      cumulative_estimated_unique_browsers: 1,
      cumulative_returning_browsers: 1,
      cumulative_png_exports: 1,
      cumulative_svg_exports: 0,
      cumulative_successful_exports: 1,
      cumulative_estimated_exporting_browsers: 1,
      cumulative_visitor_to_export_rate: 1,
    });

    const dailyJson = parseJsonOutput(
      runWrangler([
        'd1',
        'execute',
        'postlab-analytics',
        '--local',
        '--persist-to',
        persistDir,
        '--json',
        '--command',
        'SELECT day, estimated_unique_browsers, returning_browsers, new_returning_browsers, successful_exports FROM analytics_daily ORDER BY day',
      ]),
    );
    const daily = dailyJson.flatMap((entry) => entry.results ?? []);
    assert.deepEqual(daily, [
      {
        day: '2027-01-10',
        estimated_unique_browsers: 1,
        returning_browsers: 0,
        new_returning_browsers: 0,
        successful_exports: 1,
      },
      {
        day: '2027-01-11',
        estimated_unique_browsers: 1,
        returning_browsers: 1,
        new_returning_browsers: 1,
        successful_exports: 0,
      },
    ]);
  } finally {
    rmSync(persistDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
