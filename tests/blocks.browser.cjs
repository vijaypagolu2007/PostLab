const assert = require('node:assert/strict');
const test = require('node:test');
const { openEditor } = require('./browser-helpers.cjs');

test('PostLab block inspector', async t => {
  const page = await openEditor(t, { viewport: { width: 1440, height: 900 } });
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' });
  const dialog = page.locator('dialog[open]');
  const open = page.locator('article[data-open="true"]');
  const art = page.locator('[data-testid="artboard-preview"] svg');
  const draft = () => page.evaluate(() => {
    const { drafts, activePresetId } = JSON.parse(localStorage.getItem('bobbys-post-lab:drafts:v3'));
    return drafts[activePresetId];
  });

  async function preset(name) {
    await button(/^Presets,/).click();
    await button(name, dialog).click();
  }

  async function add(name) {
    await button('Add block').click();
    await button(name, dialog).click();
  }
  const slider = name => open.getByRole('slider', { name, exact: true });
  const field = name => open.getByRole('textbox', { name, exact: true });
  const remove = () => button(/^Remove .* block \d+$/, open).click();
  const resize = async () => {
    const details = open.locator('details').filter({ hasText: 'Size & spacing' });
    if (!(await details.evaluate(el => el.open))) await details.locator('summary').click();
    const sliders = await details.getByRole('slider').all();
    for (const control of sliders) await control.press('ArrowLeft');
  };

  t.beforeEach(async () => {
    await page.evaluate(() => localStorage.removeItem('bobbys-post-lab:drafts:v3'));
    await page.reload();
    await preset(/^Blank Post/);
  });

  await t.test('each preset opens with its own usable preview', async () => {
    const previews = new Set();
    for (const name of [/^Headline/, /^Comparison/, /^Table/, /^Hero Number/, /^Myth vs Fix/,
                        /^Code Review/, /^Data Snapshot/, /^Blank Post/]) {
      await preset(name);
      assert.equal(await button(/Export blocked/).count(), 0);
      assert.equal(await page.getByRole('article').count(), (await draft()).blocks.length);
      previews.add(await art.innerHTML());
    }
    assert.equal(previews.size, 8);
  });

  await t.test('text, hero, list, code and tag edits reflow and survive layout reset', async () => {
    for (const [name, label] of [
      ['Headline', 'Headline text'], ['Body', 'Body text'], ['Hero', 'Hero value'],
      ['List', 'Row 1 text'], ['Code', 'Code line 1'], ['Tags', 'Tag 1'],
    ]) {
      await add(name);
      await field(label).fill('Sample');
      if (name === 'Code') await button('Line 1: Plus group').click();
      if (name === 'List') {
        await open.getByLabel('Row style').selectOption('checklist');
        const check = button('Toggle check for row 1');
        const wasChecked = await check.getAttribute('aria-pressed');
        await check.click();
        assert.equal(await check.getAttribute('aria-pressed'), String(wasChecked === 'false'));
        const size = await check.boundingBox();
        assert.ok(size.width >= 24 && size.height >= 24);
        await page.setViewportSize({ width: 320, height: 640 });
        await button('Blocks').click();
        const touch = await check.boundingBox();
        assert.ok(touch.width >= 44 && touch.height >= 44);
        await page.setViewportSize({ width: 1440, height: 900 });
      }
      const before = await art.innerHTML();
      assert.match(before, /Sample/i);
      await resize();
      await slider('Text size').press('Home');
      assert.deepEqual((await draft()).blocks[0].layout, { width: 99, font: 75, spacing: 99 }, name);
      assert.notEqual(await art.innerHTML(), before, name);
      await button('Reset layout').click();
      assert.equal(await art.innerHTML(), before, name);
      await remove();
    }
  });

  await t.test('table keeps custom weights aligned with added and removed columns', async () => {
    await add('Table');
    const widths = open.getByLabel('Column widths');
    await widths.selectOption('wide-second');
    const original = await art.innerHTML();
    await widths.selectOption('custom');
    await slider('1. Item').press('ArrowRight');
    await resize();
    await button('Add column').click();
    await button('Add row').click();
    const table = (await draft()).blocks[0];
    assert.deepEqual(table.layout, { width: 99, padding: 19, columns: [86, 185, 85, 100] });
    assert.equal(table.rows.length, 3);
    assert.ok(table.rows.every(row => row.length === 4));
    await button('Remove column').click();
    await button('Remove row').click();
    assert.deepEqual((await draft()).blocks[0].layout.columns, [86, 185, 85]);
    await button('Reset layout').click();
    assert.equal(await widths.inputValue(), 'wide-second');
    assert.equal(await art.innerHTML(), original);
  });

  await t.test('comparison layout, reordering and individual card settings stay independent', async () => {
    await add('Card');
    await add('Card');
    await field('Card title').fill('Second');
    await button('Featured').click();
    const sideBySide = await art.innerHTML();
    await button('Stacked').click();
    assert.notEqual(await art.innerHTML(), sideBySide);
    await resize();
    await button(/Move .* block 2 up/).click();
    const [first, second] = (await draft()).blocks;
    assert.equal(first.title, 'Second');
    assert.deepEqual(first.layout, { width: 99, spacing: 99, padding: 27 });
    assert.equal(second.layout, undefined);
    await button('Side-by-side').click();
    await button('Reset layout').click();
    await button(/Move .* block 1 down/).click();
    assert.equal(await art.innerHTML(), sideBySide);
  });

  await t.test('chart resizing preserves labels and values for all four plot types', async () => {
    await add('Chart');
    await open.getByLabel('Data row 1 numeric value').fill('10');
    for (const name of [/^Horizontal bars/, /^Vertical bars/, /^Line chart/, /^Histogram/]) {
      await button(name, open).click();
      const before = await art.innerHTML();
      const labels = await art.locator('text').allTextContents();
      const original = (await draft()).blocks[0];
      await resize();
      const { layout, ...content } = (await draft()).blocks[0];
      assert.deepEqual(layout, { width: 99, plotHeight: 99, spacing: 99 });
      assert.deepEqual(content, original);
      assert.notEqual(await art.innerHTML(), before);
      assert.deepEqual(await art.locator('text').allTextContents(), labels);
      await button('Reset layout').click();
      assert.equal(await art.innerHTML(), before);
    }
  });

  await t.test('keyboard entry preserves signed decimals and an unfinished edit keeps the last value', async () => {
    await add('Chart');
    const value = open.getByLabel('Data row 1 numeric value');
    await value.fill('');
    await value.pressSequentially('-5.6');
    await value.press('Tab');
    assert.equal((await draft()).blocks[0].items[0].value, -5.6);
    assert.ok((await art.locator('text').allTextContents()).includes('-5.6'));
    await value.fill('');
    await value.press('Tab');
    assert.equal(await value.inputValue(), '-5.6');
  });

  await t.test('Data Snapshot scores follow edits while custom labels survive scale changes', async () => {
    await preset(/^Data Snapshot/);
    await button('Chart').click();
    const value = open.getByLabel('Data row 1 numeric value');
    const label = field('Data row 1 display value');
    await value.fill('10');
    assert.equal(await label.inputValue(), '10/25');
    assert.ok((await art.locator('text').allTextContents()).includes('10/25'));
    await label.fill('10 ms');
    await open.getByLabel(/Scale max/).fill('30');
    await value.fill('12');
    assert.equal(await label.inputValue(), '10 ms');
    assert.ok((await art.locator('text').allTextContents()).includes('10 ms'));
    await open.getByLabel(/Scale min/).fill('31');
    await button(/Export blocked/).waitFor();
    await open.getByLabel(/Scale min/).fill('0');
    await button(/Export blocked/).waitFor({ state: 'detached' });
  });

  await t.test('image sizing, alignment and zoom reset without dropping the caption', async () => {
    await add('Image');
    await field('Caption (optional)').fill('Sample');
    await button('Cover').click();
    await button('Align right').click();
    await slider('Width').press('ArrowLeft');
    await slider('Zoom').press('End');
    const image = (await draft()).blocks[0];
    assert.equal(image.align, 'right');
    assert.equal(image.zoom, 3);
    assert.ok(image.widthPercent < 100);
    await button('Reset layout').click();
    const reset = (await draft()).blocks[0];
    assert.equal(reset.widthPercent, 100);
    assert.equal(reset.zoom, 1);
    assert.equal(reset.align, 'center');
    assert.equal(reset.caption, 'Sample');
  });
});
