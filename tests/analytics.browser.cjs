// Optional browser checks for the build-time-gated privacy analytics client.
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { after, before, test } = require('node:test');
const { chromium } = require('playwright-core');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_ORIGIN = 'http://localhost:4173';
const EDITOR_ORIGIN = 'https://post-lab-amber.vercel.app';
const ANALYTICS_ORIGIN = 'https://analytics.postlab.example';
const ANALYTICS_ENDPOINT = ANALYTICS_ORIGIN + '/v1/events';
const CONSENT_KEY = 'bobbys-post-lab:analytics:consent:v1';
const VISITOR_KEY = 'bobbys-post-lab:analytics:visitor:v1';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let enabledDir = '';

before(async () => {
  enabledDir = fs.mkdtempSync(path.join(os.tmpdir(), 'postlab-analytics-build-'));
  const viteBin = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const result = spawnSync(
    process.execPath,
    [viteBin, 'build', '--outDir', enabledDir, '--emptyOutDir'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        VITE_ANALYTICS_ENABLED: 'true',
        VITE_ANALYTICS_ENDPOINT: ANALYTICS_ENDPOINT,
        VITE_ANALYTICS_PRODUCTION_HOST: 'post-lab-amber.vercel.app',
      },
      timeout: 120000,
    },
  );
  assert.equal(
    result.status,
    0,
    `analytics test build failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
  assert.ok(fs.existsSync(path.join(enabledDir, 'index.html')));
});

after(() => {
  if (enabledDir) fs.rmSync(enabledDir, { recursive: true, force: true });
});

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function serveFile(route, directory, pathname) {
  if (pathname === '/favicon.ico') return route.abort();
  let relative = pathname;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return route.fulfill({ status: 400, body: 'Bad request' });
  }
  const local = relative === '/' ? 'index.html' : relative.replace(/^\/+/, '');
  const file = path.resolve(directory, local);
  const base = path.resolve(directory) + path.sep;
  if (!file.startsWith(base) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    return route.fulfill({ status: 404, body: 'Not found' });
  }
  const contentType = CONTENT_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
  return route.fulfill({ path: file, contentType });
}

function analyticsCorsHeaders() {
  return {
    'Access-Control-Allow-Origin': EDITOR_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    'Cache-Control': 'no-store',
  };
}

async function installStorageProbe(context) {
  await context.addInitScript(() => {
    const calls = [];
    window.__analyticsStorageCalls = calls;
    window.__analyticsStoragePaused = false;
    try {
      const proto = Storage.prototype;
      for (const method of ['getItem', 'setItem', 'removeItem']) {
        const original = proto[method];
        proto[method] = function patchedStorageMethod(key, ...rest) {
          if (
            !window.__analyticsStoragePaused &&
            typeof key === 'string' &&
            key.startsWith('bobbys-post-lab:analytics:')
          ) {
            calls.push({ method, key });
          }
          return original.call(this, key, ...rest);
        };
      }
    } catch {
      // The probe is best-effort; assertions also inspect localStorage values.
    }
  });
}

async function openAnalyticsEditor(t, options = {}) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 800 },
    ...options.contextOptions,
  });
  const errors = [];
  const unexpected = [];
  const analytics = {
    posts: [],
    preflights: [],
    otherMethods: [],
    handler: null,
    respond(route, status) {
      return route.fulfill({ status, headers: analyticsCorsHeaders() });
    },
  };
  context.on('weberror', (event) => errors.push(event.error().message));
  context.setDefaultTimeout(10000);
  await installStorageProbe(context);
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === ANALYTICS_ORIGIN) {
      if (url.pathname !== '/v1/events' || url.search) {
        unexpected.push(request.url());
        return route.abort();
      }
      if (request.method() === 'OPTIONS') {
        analytics.preflights.push({ url: request.url(), headers: request.headers() });
        return route.fulfill({ status: 204, headers: analyticsCorsHeaders() });
      }
      if (request.method() !== 'POST') {
        analytics.otherMethods.push(request.method());
        return route.fulfill({ status: 405, headers: analyticsCorsHeaders() });
      }
      const body = request.postDataJSON();
      const record = {
        url: request.url(),
        body,
        headers: request.headers(),
      };
      analytics.posts.push(record);
      if (analytics.handler) return analytics.handler(route, record, analytics);
      return analytics.respond(route, 202);
    }
    if (url.origin === EDITOR_ORIGIN) {
      return serveFile(route, enabledDir, url.pathname);
    }
    unexpected.push(request.url());
    return route.abort();
  });
  t.after(() => browser.close());
  t.after(() => assert.deepEqual(errors, []));
  t.after(() => assert.deepEqual(unexpected, []));
  const page = await context.newPage();
  await page.goto(EDITOR_ORIGIN);
  await page.locator('[data-testid="artboard-preview"] svg').waitFor();
  return { page, context, analytics, errors };
}

async function openDefaultEditor(t) {
  const distDir = path.join(ROOT, 'dist');
  assert.ok(
    fs.existsSync(path.join(distDir, 'index.html')),
    'run npm run build before the browser suites so dist/ exists',
  );
  const browser = await chromium.launch({ channel: 'chrome' });
  const context = await browser.newContext({
    colorScheme: 'light',
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 800 },
  });
  const errors = [];
  const requests = [];
  context.on('weberror', (event) => errors.push(event.error().message));
  context.setDefaultTimeout(10000);
  await installStorageProbe(context);
  await context.route('**/*', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    requests.push(request.url());
    if (url.origin === DEFAULT_ORIGIN) return serveFile(route, distDir, url.pathname);
    errors.push('Unexpected request to ' + url.origin);
    return route.abort();
  });
  t.after(() => browser.close());
  t.after(() => assert.deepEqual(errors, []));
  const page = await context.newPage();
  await page.goto(DEFAULT_ORIGIN);
  await page.locator('[data-testid="artboard-preview"] svg').waitFor();
  return { page, context, requests };
}

async function until(predicate, label, timeout = 6000) {
  const started = Date.now();
  while (true) {
    const value = await predicate();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('Timed out waiting for ' + label);
    await delay(20);
  }
}

function assertExactEvent(record, event, visitorId) {
  assert.equal(record.url, ANALYTICS_ENDPOINT);
  assert.deepEqual(Object.keys(record.body), ['event', 'eventId', 'visitorId']);
  assert.equal(record.body.event, event);
  assert.match(record.body.eventId, UUID_V4);
  assert.equal(record.body.visitorId, visitorId);
  assert.match(record.body.visitorId, UUID_V4);
  assert.equal(record.headers.origin, EDITOR_ORIGIN);
  assert.equal(record.headers['content-type'], 'application/json');
  assert.equal(record.headers.cookie, undefined);
  assert.ok(!record.headers.referer, 'referrer must not be sent');
}

async function storageSnapshot(page) {
  return page.evaluate(
    ([consentKey, visitorKey]) => {
      const previousPaused = window.__analyticsStoragePaused;
      window.__analyticsStoragePaused = true;
      let rawConsent;
      let rawVisitor;
      const analyticsKeys = Object.keys(localStorage).filter((key) =>
        key.startsWith('bobbys-post-lab:analytics:'),
      );
      try {
        rawConsent = localStorage.getItem(consentKey);
        rawVisitor = localStorage.getItem(visitorKey);
      } finally {
        window.__analyticsStoragePaused = previousPaused;
      }
      let visitor = null;
      if (rawVisitor) {
        try {
          visitor = JSON.parse(rawVisitor);
        } catch {
          visitor = 'malformed';
        }
      }
      return {
        consent: rawConsent,
        visitor,
        analyticsKeys,
        calls: (window.__analyticsStorageCalls || []).map((call) => ({ ...call })),
      };
    },
    [CONSENT_KEY, VISITOR_KEY],
  );
}

function callsSince(snapshot, earlier) {
  return snapshot.calls.slice(earlier.calls.length);
}

async function exportDownload(page, format) {
  const exportButton = page.getByRole('button', { name: 'Export', exact: true });
  if (!(await page.locator('dialog[open]').count())) await exportButton.click();
  const dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    dialog.getByRole('button', { name: 'Download ' + format, exact: true }).click(),
  ]);
  assert.equal(await download.failure(), null);
  assert.match(download.suggestedFilename(), new RegExp('\\.' + format.toLowerCase() + '$'));
  return download;
}

async function assertPngDownload(download) {
  const bytes = fs.readFileSync(await download.path());
  assert.deepEqual([...bytes.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(bytes.readUInt32BE(16), 1080);
  assert.equal(bytes.readUInt32BE(20), 1350);
}

async function assertSvgDownload(download) {
  const xml = fs.readFileSync(await download.path(), 'utf8');
  assert.match(xml, /<svg[\s>]/);
  assert.doesNotMatch(xml, /(?:href="|url\(")https?:/);
}

test('default build has no privacy UI, analytics requests or analytics storage access', async (t) => {
  const { page, requests } = await openDefaultEditor(t);
  assert.equal(await page.getByRole('button', { name: 'Privacy settings' }).count(), 0);
  assert.equal(await page.locator('.privacy-banner').count(), 0);
  assert.equal(await page.locator('.privacy-dialog').count(), 0);

  const field = page.locator('textarea:visible').first();
  await field.fill('Offline default edit');
  await until(
    async () =>
      (await page.locator('[data-testid="artboard-preview"] svg').textContent()).includes(
        'Offline default edit',
      ),
    'edited default preview',
  );
  const png = await exportDownload(page, 'PNG');
  await assertPngDownload(png);
  await page.locator('dialog[open]').getByRole('status').filter({ hasText: 'Downloaded PNG' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'detached' });

  const snapshot = await storageSnapshot(page);
  assert.equal(snapshot.consent, null);
  assert.equal(snapshot.visitor, null);
  assert.deepEqual(snapshot.analyticsKeys, []);
  assert.deepEqual(snapshot.calls, []);
  assert.ok(requests.length > 0);
  assert.deepEqual(
    requests.filter((url) => !url.startsWith(DEFAULT_ORIGIN + '/')),
    [],
  );
  assert.equal(requests.some((url) => url.includes('/v1/events')), false);
  await delay(200);
  assert.deepEqual((await storageSnapshot(page)).calls, []);
});

test('enabled build waits for consent, then reports only completed PNG and SVG exports', async (t) => {
  const { page, analytics } = await openAnalyticsEditor(t);
  const banner = page.locator('.privacy-banner');
  const privacyButton = page.getByRole('button', { name: 'Privacy settings' });
  await privacyButton.waitFor();
  await banner.waitFor();
  assert.equal(await page.locator('dialog[open]').count(), 0);
  assert.equal(await banner.getByRole('button', { name: 'Allow analytics', exact: true }).count(), 1);
  assert.equal(await banner.getByRole('button', { name: 'Decline', exact: true }).count(), 1);
  assert.equal(await banner.getByRole('button', { name: 'Details', exact: true }).count(), 1);

  const field = page.locator('textarea:visible').first();
  await field.fill('Private draft sentence');
  await until(
    async () =>
      (await page.locator('[data-testid="artboard-preview"] svg').textContent()).includes(
        'Private draft sentence',
      ),
    'edited preview before consent',
  );
  await delay(200);
  assert.equal(analytics.posts.length, 0);
  assert.equal(analytics.preflights.length, 0);

  let snapshot = await storageSnapshot(page);
  assert.equal(snapshot.consent, null);
  assert.equal(snapshot.visitor, null);
  assert.deepEqual(snapshot.analyticsKeys, []);
  assert.equal(snapshot.calls.some((call) => call.method === 'setItem'), false);
  assert.equal(
    snapshot.calls.some((call) => call.key === VISITOR_KEY && call.method !== 'removeItem'),
    false,
  );
  assert.equal(
    snapshot.calls.some((call) => call.key === CONSENT_KEY && call.method === 'getItem'),
    true,
  );

  await privacyButton.click();
  let dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ');
  for (const expected of [
    'Privacy settings',
    'No analytics choice has been saved in this browser yet.',
    'What is measured',
    'What is not collected',
    'Storage and retention',
    'How to read the numbers',
  ]) {
    assert.ok(dialogText.includes(expected), 'missing dialog copy: ' + expected);
  }
  assert.ok(dialogText.includes('Worker does not log or store IP addresses or user agents'));
  assert.ok(dialogText.includes('Estimates browsers, not people') ||
    dialogText.includes('Counts estimate browsers, not people'));
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.equal(analytics.posts.length, 0);

  await banner.getByRole('button', { name: 'Allow analytics', exact: true }).click();
  await banner.waitFor({ state: 'detached' });
  await until(() => analytics.posts.length === 1, 'visit event after consent');

  snapshot = await storageSnapshot(page);
  assert.equal(snapshot.consent, 'granted');
  assert.ok(snapshot.visitor && typeof snapshot.visitor === 'object');
  const visitorId = snapshot.visitor.id;
  assert.match(visitorId, UUID_V4);
  assert.ok(Math.abs(Date.now() - snapshot.visitor.lastUsedAt) < 60000);
  assert.deepEqual([...snapshot.analyticsKeys].sort(), [CONSENT_KEY, VISITOR_KEY].sort());
  assertExactEvent(analytics.posts[0], 'visit', visitorId);
  assert.equal(analytics.otherMethods.length, 0);
  assert.equal(JSON.stringify(analytics.posts).includes('Private draft sentence'), false);

  const png = await exportDownload(page, 'PNG');
  await assertPngDownload(png);
  const exportDialog = page.locator('dialog[open]');
  await exportDialog.getByRole('status').filter({ hasText: 'Downloaded PNG' }).waitFor();
  await until(() => analytics.posts.length === 2, 'PNG export event');
  assertExactEvent(analytics.posts[1], 'export_png', visitorId);
  assert.notEqual(analytics.posts[1].body.eventId, analytics.posts[0].body.eventId);

  const svg = await exportDownload(page, 'SVG');
  await assertSvgDownload(svg);
  await exportDialog.getByRole('status').filter({ hasText: 'Downloaded SVG' }).waitFor();
  await until(() => analytics.posts.length === 3, 'SVG export event');
  assertExactEvent(analytics.posts[2], 'export_svg', visitorId);

  await page.keyboard.press('Escape');
  await exportDialog.waitFor({ state: 'detached' });

  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    window.__restoreToBlob = () => {
      HTMLCanvasElement.prototype.toBlob = original;
    };
    HTMLCanvasElement.prototype.toBlob = function patchedToBlob(callback) {
      callback(null);
    };
  });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const failedExportDialog = page.locator('dialog[open]');
  await failedExportDialog.getByRole('button', { name: 'Download PNG', exact: true }).click();
  await failedExportDialog
    .getByRole('status')
    .filter({ hasText: 'Failed to encode PNG output.' })
    .waitFor();
  await delay(200);
  assert.equal(analytics.posts.length, 3, 'failed PNG must not count as an export');

  await page.evaluate(() => window.__restoreToBlob());
  const retriedPng = await exportDownload(page, 'PNG');
  await assertPngDownload(retriedPng);
  await failedExportDialog
    .getByRole('status')
    .filter({ hasText: 'Downloaded PNG' })
    .waitFor();
  await until(() => analytics.posts.length === 4, 'retried PNG export event');
  assertExactEvent(analytics.posts[3], 'export_png', visitorId);
  assert.equal(new Set(analytics.posts.map((post) => post.body.eventId)).size, 4);
  assert.equal(analytics.otherMethods.length, 0);
  assert.equal(analytics.posts.every((post) => post.body.visitorId === visitorId), true);
});

test('declining, reloading and turning analytics off stop tracking; opting back in uses a new ID', async (t) => {
  const { page, analytics } = await openAnalyticsEditor(t);
  const banner = page.locator('.privacy-banner');
  const privacyButton = page.getByRole('button', { name: 'Privacy settings' });

  await banner.getByRole('button', { name: 'Decline', exact: true }).click();
  await banner.waitFor({ state: 'detached' });
  let snapshot = await storageSnapshot(page);
  assert.equal(snapshot.consent, 'denied');
  assert.equal(snapshot.visitor, null);
  assert.deepEqual(snapshot.analyticsKeys, [CONSENT_KEY]);
  await delay(250);
  assert.equal(analytics.posts.length, 0);
  assert.equal(analytics.preflights.length, 0);

  const field = page.locator('textarea:visible').first();
  await field.fill('Declined edit still works');
  await until(
    async () =>
      (await page.locator('[data-testid="artboard-preview"] svg').textContent()).includes(
        'Declined edit still works',
      ),
    'editing after decline',
  );

  await page.reload();
  await page.locator('[data-testid="artboard-preview"] svg').waitFor();
  assert.equal(await page.locator('.privacy-banner').count(), 0);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await delay(250);
  assert.equal(analytics.posts.length, 0);
  assert.equal(analytics.preflights.length, 0);
  snapshot = await storageSnapshot(page);
  assert.equal(snapshot.consent, 'denied');
  assert.equal(snapshot.visitor, null);

  await privacyButton.click();
  let dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Analytics is off for this browser/);
  await dialog.getByRole('button', { name: 'Allow analytics', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await until(() => analytics.posts.length === 1, 'visit after opting in');
  snapshot = await storageSnapshot(page);
  assert.equal(snapshot.consent, 'granted');
  const firstId = snapshot.visitor.id;
  assert.match(firstId, UUID_V4);
  assertExactEvent(analytics.posts[0], 'visit', firstId);

  await privacyButton.click();
  dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Analytics is on for this browser/);
  await dialog.getByRole('button', { name: 'Turn off analytics', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  snapshot = await storageSnapshot(page);
  assert.equal(snapshot.consent, 'denied');
  assert.equal(snapshot.visitor, null);
  assert.deepEqual(snapshot.analyticsKeys, [CONSENT_KEY]);

  const postsBeforeExport = analytics.posts.length;
  const svg = await exportDownload(page, 'SVG');
  await assertSvgDownload(svg);
  await page.locator('dialog[open]').getByRole('status').filter({ hasText: 'Downloaded SVG' }).waitFor();
  await delay(250);
  assert.equal(analytics.posts.length, postsBeforeExport, 'opted-out export sends nothing');
  snapshot = await storageSnapshot(page);
  assert.equal(snapshot.visitor, null);
  await page.keyboard.press('Escape');
  await page.locator('dialog[open]').waitFor({ state: 'detached' });

  await privacyButton.click();
  dialog = page.locator('dialog[open]');
  await dialog.waitFor();
  await dialog.getByRole('button', { name: 'Allow analytics', exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
  await until(() => analytics.posts.length === postsBeforeExport + 1, 'visit after re-allowing');
  snapshot = await storageSnapshot(page);
  assert.equal(snapshot.consent, 'granted');
  assert.match(snapshot.visitor.id, UUID_V4);
  assert.notEqual(snapshot.visitor.id, firstId);
  assertExactEvent(analytics.posts[postsBeforeExport], 'visit', snapshot.visitor.id);
  assert.notEqual(
    analytics.posts[postsBeforeExport].body.eventId,
    analytics.posts[0].body.eventId,
  );
  assert.equal(
    analytics.posts.some((post) => post.body.event === 'export_svg' || post.body.event === 'export_png'),
    false,
  );
});

test('analytics never blocks offline export and retries server errors without duplicate events', async (t) => {
  const { page, context, analytics } = await openAnalyticsEditor(t);
  await page.locator('.privacy-banner').getByRole('button', { name: 'Allow analytics', exact: true }).click();
  await until(() => analytics.posts.length === 1, 'initial visit event');
  const initial = await storageSnapshot(page);
  const visitorId = initial.visitor.id;

  await context.setOffline(true);
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  const offlinePng = await exportDownload(page, 'PNG');
  await assertPngDownload(offlinePng);
  const exportDialog = page.locator('dialog[open]');
  await exportDialog.getByRole('status').filter({ hasText: 'Downloaded PNG' }).waitFor();
  await delay(250);
  assert.equal(analytics.posts.length, 1, 'offline export must queue without a request');

  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await until(() => analytics.posts.length === 2, 'queued export flushed online');
  assertExactEvent(analytics.posts[1], 'export_png', visitorId);
  await page.keyboard.press('Escape');
  await exportDialog.waitFor({ state: 'detached' });

  const svgAttempts = [];
  const pngAttempts = [];
  analytics.handler = (route, record) => {
    if (record.body.event === 'export_svg') {
      svgAttempts.push(record);
      return analytics.respond(route, svgAttempts.length === 1 ? 503 : 202);
    }
    if (record.body.event === 'export_png') {
      pngAttempts.push(record);
      return analytics.respond(route, 429);
    }
    return analytics.respond(route, 202);
  };

  const retryStarted = Date.now();
  const svg = await exportDownload(page, 'SVG');
  await assertSvgDownload(svg);
  const retryDialog = page.locator('dialog[open]');
  await retryDialog.getByRole('status').filter({ hasText: 'Downloaded SVG' }).waitFor();
  await until(() => svgAttempts.length === 1, 'first SVG attempt');
  assert.equal(analytics.posts.length, 3);
  assert.equal(
    await retryDialog.getByRole('button', { name: 'Download PNG', exact: true }).isEnabled(),
    true,
    'pending analytics retry does not block export controls',
  );
  await until(() => svgAttempts.length === 2, 'second SVG attempt', 6000);
  assert.ok(Date.now() - retryStarted >= 1200, 'retry waited for the backoff delay');
  assert.deepEqual(svgAttempts[1].body, svgAttempts[0].body);
  assertExactEvent(svgAttempts[1], 'export_svg', visitorId);
  assert.equal(analytics.posts.length, 4);
  await retryDialog.getByRole('status').filter({ hasText: 'Downloaded SVG' }).waitFor();

  const rateLimitedPng = await exportDownload(page, 'PNG');
  await assertPngDownload(rateLimitedPng);
  await retryDialog.getByRole('status').filter({ hasText: 'Downloaded PNG' }).waitFor();
  await until(
    () => analytics.posts.filter((post) => post.body.event === 'export_png').length === 2,
    'rate limited PNG attempt',
  );
  const dropped = analytics.posts.at(-1);
  assertExactEvent(dropped, 'export_png', visitorId);

  const svgCount = analytics.posts.filter((post) => post.body.event === 'export_svg').length;
  const afterRateLimitSvg = await exportDownload(page, 'SVG');
  await assertSvgDownload(afterRateLimitSvg);
  await until(
    () =>
      analytics.posts.filter((post) => post.body.event === 'export_svg').length === svgCount + 1,
    'event after rate-limited drop',
  );
  assertExactEvent(analytics.posts.at(-1), 'export_svg', visitorId);
  await retryDialog.getByRole('status').filter({ hasText: 'Downloaded SVG' }).waitFor();
  await delay(250);
  assert.equal(
    analytics.posts.filter((post) => post.body.eventId === dropped.body.eventId).length,
    1,
    '429 event is dropped without retrying',
  );
  assert.equal(
    analytics.posts.filter((post) => post.body.event === 'export_png').length,
    2,
  );
});

test('privacy banner, buttons and dialog fit small screens with normal and doubled text', async (t) => {
  const { page, analytics } = await openAnalyticsEditor(t);
  const sizes = [
    [320, 640],
    [375, 812],
    [768, 1024],
    [1440, 960],
  ];
  for (const scale of [100, 200]) {
    await page.evaluate((value) => {
      document.documentElement.style.fontSize = value + '%';
    }, scale);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      const banner = page.locator('.privacy-banner');
      await banner.waitFor();
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
      const label = width + 'px at ' + scale + '% text';

      const layout = await page.evaluate(() => {
        const elements = [
          ['html', document.documentElement],
          ['header', document.querySelector('.studio-header')],
          ['banner', document.querySelector('.privacy-banner')],
          ['studio', document.querySelector('.studio')],
        ];
        const overflow = elements
          .filter(([, element]) => element && element.scrollWidth > element.clientWidth + 1)
          .map(([name, element]) => name + ':' + element.scrollWidth + '>' + element.clientWidth);
        const paper = document.querySelector('.paper').getBoundingClientRect();
        const box = (selector) => {
          const rect = document.querySelector(selector)?.getBoundingClientRect();
          return rect
            ? [rect.top, rect.bottom, rect.width, rect.height].map((value) => Math.round(value))
            : null;
        };
        const viewport = { width: innerWidth, height: innerHeight };
        return {
          overflow,
          scrollHeight: document.documentElement.scrollHeight,
          viewport,
          boxes: {
            html: document.documentElement.scrollHeight,
            body: document.body.scrollHeight,
            studio: box('.studio'),
            header: box('.studio-header'),
            banner: box('.privacy-banner'),
            workspace: box('.workspace'),
            canvas: box('.studio-canvas'),
            paper: box('.paper'),
            inspector: box('.inspector'),
          },
          paper: {
            width: paper.width,
            height: paper.height,
            top: paper.top,
            bottom: paper.bottom,
          },
        };
      });
      assert.deepEqual(layout.overflow, [], label);
      assert.ok(
        layout.scrollHeight <= height + 1,
        label +
          ' vertical overflow: ' +
          layout.scrollHeight +
          ' > ' +
          height +
          ' viewport=' +
          JSON.stringify(layout.viewport) +
          ' boxes=' +
          JSON.stringify(layout.boxes),
      );
      assert.ok(layout.paper.width > 0 && layout.paper.height > 0, label + ' artboard width');
      assert.ok(layout.paper.bottom > 0 && layout.paper.top < height, label + ' artboard visibility');

      const privacyBox = await page.getByRole('button', { name: 'Privacy settings' }).boundingBox();
      assert.ok(privacyBox && privacyBox.width > 0 && privacyBox.height > 0, label + ' privacy button');
      if (width <= 900) {
        assert.ok(
          privacyBox.width >= 44 && privacyBox.height >= 44,
          label + ' privacy button touch target ' + JSON.stringify(privacyBox),
        );
      } else {
        assert.ok(privacyBox.height >= 40, label + ' privacy button height');
      }
      const bannerButtons = banner.locator('button');
      assert.equal(await bannerButtons.count(), 3, label + ' banner buttons');
      for (let index = 0; index < 3; index += 1) {
        const box = await bannerButtons.nth(index).boundingBox();
        assert.ok(box && box.width > 0 && box.height > 0, label + ' banner button ' + index);
        if (width <= 900) {
          assert.ok(
            box.width >= 44 && box.height >= 44,
            label + ' banner touch target ' + index + ' ' + JSON.stringify(box),
          );
        }
      }

      await page.getByRole('button', { name: 'Privacy settings' }).click();
      const dialog = page.locator('dialog[open]');
      await dialog.waitFor();
      const dialogBox = await dialog.boundingBox();
      assert.ok(dialogBox, label + ' dialog box');
      assert.ok(
        dialogBox.x >= -1 &&
          dialogBox.y >= -1 &&
          dialogBox.x + dialogBox.width <= width + 1 &&
          dialogBox.y + dialogBox.height <= height + 1,
        label + ' dialog inside viewport ' + JSON.stringify(dialogBox),
      );
      const allow = dialog.getByRole('button', { name: 'Allow analytics', exact: true });
      await allow.scrollIntoViewIfNeeded();
      const allowBox = await allow.boundingBox();
      assert.ok(
        allowBox &&
          allowBox.y >= 0 &&
          allowBox.y + allowBox.height <= height + 1 &&
          allowBox.x >= 0 &&
          allowBox.x + allowBox.width <= width + 1,
        label + ' dialog action reachable ' + JSON.stringify(allowBox),
      );
      if (width <= 900) {
        const dialogButtons = dialog.locator('.privacy-dialog button');
        const count = await dialogButtons.count();
        assert.ok(count >= 1);
        for (let index = 0; index < count; index += 1) {
          const box = await dialogButtons.nth(index).boundingBox();
          assert.ok(
            box && box.width >= 44 && box.height >= 44,
            label + ' dialog touch target ' + index + ' ' + JSON.stringify(box),
          );
        }
      }
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await dialog.waitFor({ state: 'detached' });
    }
  }
  assert.equal(analytics.posts.length, 0);
});