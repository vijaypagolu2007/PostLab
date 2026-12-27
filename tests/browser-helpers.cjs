const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');

// Keep tests on a fresh local origin. Nothing is read from an existing Chrome profile.
async function openEditor(t, options = {}) {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const context = await browser.newContext({ colorScheme: 'light', reducedMotion: 'reduce', ...options });
  const errors = [];
  context.on('weberror', event => errors.push(event.error().message));
  t.after(() => assert.deepEqual(errors, []));
  context.setDefaultTimeout(10000);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === 'http://localhost:4173') {
      if (url.pathname === '/') return route.fulfill({ path: 'dist/index.html' });
      if (/^\/assets\/[\w.-]+$/.test(url.pathname)) return route.fulfill({ path: 'dist' + url.pathname });
      if (url.pathname === '/favicon.ico') return route.abort();
    }
    errors.push('Unexpected request to ' + url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  await page.goto('http://localhost:4173');
  return page;
}

module.exports = { openEditor };
