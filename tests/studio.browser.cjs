// Optional smoke tests against the production build, using local Chrome and playwright-core.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const test = require('node:test');
const { openEditor } = require('./browser-helpers.cjs');

test('PostLab workspace', async t => {
  const page = await openEditor(t);
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  const appearance = page.getByLabel('Editor appearance');
  const press = key => page.keyboard.press(key);
  const dialog = page.locator('dialog[open]');
  const draft = () => page.evaluate(() => localStorage.getItem('bobbys-post-lab:drafts:v3'));
  const art = page.locator('[data-testid="artboard-preview"] svg');
  const color = () => page.locator('aside').evaluate(node => getComputedStyle(node).backgroundColor);

  async function snapshot() {
    await button('Export').click();
    const files = [];
    for (const format of ['PNG', 'SVG']) {
      const [file] = await Promise.all([
        page.waitForEvent('download'), button('Download ' + format).click(),
      ]);
      files.push(await fs.readFile(await file.path()));
    }
    await press('Escape');
    assert.equal(files[0].readUInt32BE(16), 1080);
    assert.equal(files[0].readUInt32BE(20), 1350);
    return [await draft(), await art.innerHTML(), ...files];
  }

  await t.test('keyboard navigation and dialog focus restoration', async () => {
    await press('Tab');
    const presets = button(/^Presets,/);
    assert.ok(await presets.evaluate(el => el.matches(':focus-visible')));
    await press('Enter');
    await dialog.waitFor();
    for (let i = 0; i < 12; i++) {
      await press('Tab');
      assert.ok(await dialog.evaluate(d => d.contains(document.activeElement) || document.activeElement === document.body));
    }
    await press('Escape');
    assert.ok(await presets.evaluate(el => el === document.activeElement));
    await press('Enter');
    await button(/Data Snapshot Editable/).click();
  });

  await t.test('appearance changes preserve draft, preview and both downloads', async () => {
    assert.equal(await appearance.inputValue(), 'system');
    const light = await color();
    const original = await snapshot();
    await page.emulateMedia({ colorScheme: 'dark' });
    for (const mode of ['system', 'light', 'dark']) {
      await appearance.selectOption(mode);
      assert.equal((await color()) === light, mode === 'light');
      const next = await snapshot();
      next.forEach((item, i) => assert.ok(Buffer.from(item).equals(Buffer.from(original[i]))));
    }
    await page.reload();
    await art.waitFor();
    assert.equal(await appearance.inputValue(), 'dark');
    assert.equal(await draft(), original[0]);
  });

  await t.test('System follows device changes at each width and manual modes override them', async () => {
    for (const [width, height] of [[320,640], [375,812], [768,1024], [1440,960]]) {
      await page.setViewportSize({ width, height });
      const before = await art.innerHTML();
      await appearance.selectOption('system');
      await page.emulateMedia({ colorScheme: 'light' });
      const light = await color();
      await page.emulateMedia({ colorScheme: 'dark' });
      const dark = await color();
      assert.notEqual(light, dark);
      await appearance.selectOption('light');
      assert.equal(await color(), light);
      await appearance.selectOption('dark');
      await page.emulateMedia({ colorScheme: 'light' });
      assert.equal(await color(), dark);
      assert.equal(await art.innerHTML(), before);
      await button('Export').click();
      assert.equal(await dialog.evaluate(d => getComputedStyle(d).animationName), 'none');
      await press('Escape');
    }
  });

  await t.test('all inspector pages fit at normal and doubled text sizes', async () => {
    const sizes = [[320,640], [375,812], [390,844], [768,1024], [1024,768], [1440,960]];
    for (const scale of [100, 200]) {
      await page.evaluate(n => { document.documentElement.style.fontSize = n + '%'; }, scale);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        for (const name of ['Design', 'Details', 'Blocks', 'Table', 'Chart']) {
          const control = button(name);
          if (await control.getAttribute('aria-expanded') !== 'true') await control.click();
          const overflow = await page.evaluate(() =>
            ['html', 'header', 'nav', '.inspector-body'].filter(selector => {
              const el = document.querySelector(selector);
              return el.scrollWidth > el.clientWidth + 1;
            }));
          assert.deepEqual(overflow, [], name + ' at ' + width + 'px / ' + scale + '%');
          assert.ok(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight));
          assert.ok((await art.boundingBox()).width > 0);
        }
      }
    }
  });

  await t.test('sheet resizing, block creation and persistence', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await button('Blocks').click();
    await button('Expand inspector').click();
    assert.ok((await art.boundingBox()).height > 0);
    await button('Add block').click();
    await dialog.getByRole('button', { name: 'Image' }).click();
    await button('Image / meme').waitFor();
    await button('Close inspector').click();
    await button('Zoom in').click();
    await button('Fit canvas').click();
    await page.reload();
    await art.waitFor();
    assert.equal(JSON.parse(await draft()).drafts['data-snapshot'].blocks.at(-1).type, 'image');
  });
  await t.test('overflow is readable at 320px with 200% text and both downloads are blocked', async () => {
    await page.setViewportSize({ width: 320, height: 640 });
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await button('Blocks').click();
    await page.locator('textarea:visible').first().fill('too many words '.repeat(170));
    const warning = button(/Export blocked/);
    await warning.waitFor();
    assert.ok(await warning.evaluate(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth));
    await warning.click();
    await dialog.getByRole('alert').waitFor();
    assert.ok(await button('Download PNG').isDisabled());
    assert.ok(await button('Download SVG').isDisabled());
    await press('Escape');
    assert.ok(await warning.evaluate(el => el === document.activeElement));
  });

  await t.test('new font and image uploads survive reload and export a cropped SVG', async () => {
    await page.setViewportSize({ width: 1440, height: 960 });
    await button(/^Presets,/).click();
    await button(/Blank Post/).click();
    await button('Add block').click();
    await dialog.getByRole('button', { name: 'Headline', exact: true }).click();
    await page.locator('textarea:visible').first().fill('Custom font test');
    await button('Design').click();
    const font = 'node_modules/@fontsource/inter/files/inter-latin-700-normal.woff2';
    await page.locator('input[accept*="woff2"]').setInputFiles(font);
    await button(/^Use .* for headline$/).click();
    await button('Blocks').click();
    await button('Add block').click();
    await dialog.getByRole('button', { name: 'Image', exact: true }).click();
    const sample = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 800;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'red';
      ctx.fillRect(0, 0, 800, 400);
      ctx.fillStyle = 'blue';
      ctx.fillRect(160, 0, 480, 400);
      return canvas.toDataURL().split(',')[1];
    });
    await page.locator('input[accept*="png"]').setInputFiles({
      name: 'crop.png', mimeType: 'image/png', buffer: Buffer.from(sample, 'base64'),
    });
    await art.locator('image').waitFor();
    await button('Cover').click();
    await page.locator('input[max="3"]:visible').press('End');
    await page.locator('[id$="-caption"]:visible').fill('Image caption');
    await page.reload();
    await art.locator('image').waitFor();
    const svg = (await snapshot())[3].toString();
    assert.ok(svg.includes((await fs.readFile(font)).toString('base64')));
    assert.ok(svg.includes('Image caption'));
    const crop = svg.match(/<image href="([^"]+)"/)[1];
    assert.notEqual(crop.split(',')[1], sample);
    const colors = await page.evaluate(async src => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
      return {
        red: pixels.some((v, i) => i % 4 === 0 && v > 0),
        blue: pixels.some((v, i) => i % 4 === 2 && v === 255),
      };
    }, crop);
    assert.deepEqual(colors, { red: false, blue: true });

    // Simulate an older saved workspace referencing the same file from two presets.
    const data = JSON.parse(await draft());
    const shared = data.drafts.blank.blocks.find(block => block.type === 'image');
    data.drafts.headline.blocks = [{ ...shared, id: 'shared-copy' }];
    await page.evaluate(value => localStorage.setItem('bobbys-post-lab:drafts:v3', JSON.stringify(value)), data);
    await page.reload();
    await art.locator('image').waitFor();
    await button('Image / meme').click();
    await button(/^Remove Image.*block/).click();
    await button(/^Presets,/).click();
    await button(/^Headline /).click();
    await page.reload();
    await art.locator('image').waitFor();
    assert.ok((await snapshot())[3].toString().includes('Image caption'));
  });

});
