const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const test = require('node:test');
const { openEditor } = require('./browser-helpers.cjs');

const key = 'bobbys-post-lab:drafts:v3';
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const field = page => page.locator('textarea:visible').first();
const saved = page => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
const ready = page => page.locator('[data-testid="artboard-preview"] svg').waitFor();

test('stale tabs cannot overwrite the latest draft and quota failures recover', async t => {
  const page = await openEditor(t);
  await field(page).fill('Saved before opening second tab');
  const other = await page.context().newPage();
  await other.goto(page.url());
  await field(other).fill('Latest draft');
  await page.getByRole('alert').filter({ hasText: /elsewhere/ }).waitFor();
  await field(page).fill('Stale edit');
  await page.getByRole('alert').filter({ hasText: /unsaved/ }).waitFor();
  assert.equal((await saved(page)).drafts.headline.blocks[0].text, 'Latest draft');
  await page.reload();
  assert.equal(await field(page).inputValue(), 'Latest draft');
  await page.evaluate(k => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === k) throw new DOMException('Full', 'QuotaExceededError');
      write.call(this, name, value);
    };
    window.restoreWrite = () => { Storage.prototype.setItem = write; };
  }, key);
  await field(page).fill('Unsaved');
  await page.getByRole('alert').filter({ hasText: /not saved/ }).waitFor();
  assert.equal((await saved(page)).drafts.headline.blocks[0].text, 'Latest draft');
  await page.evaluate(() => window.restoreWrite());
  await field(page).fill('Retry');
  await page.getByText('Saved locally').waitFor();
  await page.close();
  await other.reload();
  assert.equal(await field(other).inputValue(), 'Retry');
});

test('missing assets block incomplete exports only for the affected post', async t => {
  const page = await openEditor(t);
  await field(page).fill('Sample');
  const data = await saved(page);
  data.drafts.headline.blocks.push({ type: 'image', id: 'missing', imageId: 'absent' });
  data.drafts.headline.headlineFont = 'custom:absent';
  await page.evaluate(([k, value]) => localStorage.setItem(k, JSON.stringify(value)), [key, data]);
  await page.reload();
  await page.getByText(/Replace the missing image/).waitFor();
  const check = async blocked => {
    await button(page, 'Export').click();
    for (const format of ['SVG', 'PNG']) {
      const control = button(page, 'Download ' + format);
      assert.equal(await control.isDisabled(), blocked);
    }
    await page.keyboard.press('Escape');
  };
  await check(true);
  await button(page, /^Presets,/).click();
  await button(page, /^Data Snapshot/).click();
  await check(false);
  await button(page, /^Presets,/).click();
  await button(page, /^Headline /).click();
  await button(page, 'Image / meme').click();
  await button(page, /^Remove Image.*block/).click();
  await check(true);
  await button(page, 'Design').click();
  const font = page.getByLabel('Headline font', { exact: true });
  assert.equal(await font.inputValue(), 'missing');
  await font.selectOption({ label: 'Manrope (Default)' });
  await check(false);
});

test('SVG retry embeds fonts and pasted controls cannot break the XML', async t => {
  const page = await openEditor(t);
  await field(page).fill('Simple\u0001example & 🚀');
  await page.evaluate(() => document.fonts.ready);
  await page.route('**/*.woff2', route => route.abort());
  await button(page, 'Export').click();
  const svg = button(page, 'Download SVG');
  await svg.click();
  await page.getByRole('status').filter({ hasText: /Retry SVG/ }).waitFor();
  await page.unroute('**/*.woff2');
  const [file] = await Promise.all([page.waitForEvent('download'), svg.click()]);
  const xml = await fs.readFile(await file.path(), 'utf8');
  assert.match(xml, /data:font\/woff2;base64,/);
  assert.doesNotMatch(xml, /(?:href="|url\(")https?:/);
  assert.ok(await page.evaluate(source => {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
    return !doc.querySelector('parsererror') && doc.documentElement.textContent.includes('Simple�example & 🚀');
  }, xml));
});

test('keyboard reorder retains focus and mobile inspector reports visibility', async t => {
  const page = await openEditor(t);
  for (const index of [1, 2]) {
    await button(page, 'Move Headline block ' + index + ' down').press('Enter');
    await page.waitForFunction(() => document.activeElement.id.startsWith('toggle-'));
    assert.ok(await button(page, 'Headline').evaluate(el => el.matches(':focus-visible')));
  }
  await page.setViewportSize({ width: 375, height: 812 });
  const dock = button(page, 'Blocks');
  await page.locator('nav button[aria-expanded="false"]').first().waitFor();
  await dock.press('Enter');
  await page.locator('nav button[aria-expanded="true"]').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('nav button[aria-expanded="true"]').waitFor({ state: 'detached' });
  assert.ok(await dock.evaluate(el => el === document.activeElement));
});

test('zoom stays centered across sheet changes and a landscape warning leaves usable space', async t => {
  const page = await openEditor(t, { viewport: { width: 375, height: 812 } });
  await ready(page);
  await button(page, 'Zoom in').click();
  await button(page, 'Zoom in').click();
  for (const name of ['Blocks', 'Close inspector']) {
    await button(page, name).click();
    await page.waitForFunction(() => {
      const el = document.querySelector('.canvas-view');
      return Math.abs(el.scrollWidth - el.clientWidth - 2 * el.scrollLeft) <= 2;
    });
  }
  await button(page, 'Fit canvas').click();
  await page.setViewportSize({ width: 568, height: 320 });
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  await button(page, 'Blocks').click();
  await field(page).fill('many words '.repeat(100));
  await button(page, /Export blocked/).waitFor();
  const sheet = page.locator('aside');
  const small = await sheet.boundingBox();
  await button(page, 'Expand inspector').click();
  assert.ok((await sheet.boundingBox()).width > small.width);
  assert.ok((await page.locator('.paper').boundingBox()).width > 90);
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight &&
    document.documentElement.scrollWidth <= innerWidth));
});
