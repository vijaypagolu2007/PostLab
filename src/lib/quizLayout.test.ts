import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCustomEmbeddedFontCss,
} from './svgFontEmbed';
import {
  detectFontMagicFormat,
  sanitizeFontLabel,
  validateFontBuffer,
  type CustomFontRecord,
} from './customFonts';
import {
  clonePresetSeed,
  createInitialWorkspace,
  postHasHighlight,
  PRESET_LIST,
  sanitizeWorkspace,
} from './defaults';
import { ARTBOARD_HEIGHT, ARTBOARD_WIDTH, buildPostLayout } from './quizLayout';
import { serializeLayoutToSvg } from './svgSerializer';
import {
  computeChartDomain,
  computeFrequencyTicks,
  computeHistogramBins,
  computeNiceTicks,
  formatScaleWarning,
  formatTickValue,
  parseNumericObservations,
  switchChartType,
} from './chartMath';
import {
  computeImagePlacement,
  detectImageMagicMime,
  MAX_IMAGE_BYTES,
  validateImageBuffer,
  type ImageRecord,
} from './imageStore';
import {
  getContrastRatio,
  getReadableTextOnAccent,
  resolveThemePalette,
  THEME_LIST,
  THEMES,
} from './themes';

test('all eight grouped presets default to Sky Paper and build cleanly at 1080 x 1350', () => {
  assert.equal(ARTBOARD_WIDTH, 1080);
  assert.equal(ARTBOARD_HEIGHT, 1350);
  assert.equal(PRESET_LIST.length, 8);

  const editorialIds = PRESET_LIST.filter((p) => p.group === 'editorial').map((p) => p.id);
  assert.deepEqual(editorialIds, ['hero-steps', 'myth-fix', 'fact-check', 'data-snapshot']);

  for (const preset of PRESET_LIST) {
    const state = clonePresetSeed(preset.id);
    assert.equal(state.themeId, 'sky');
    assert.equal(state.accentColor, undefined);
    assert.equal(resolveThemePalette(state.themeId, state.accentColor).accent, '#7DD3FC');
    const doc = buildPostLayout(state);
    assert.equal(doc.width, 1080);
    assert.equal(doc.height, 1350);
    assert.equal(doc.background, '#F8FAFC');
    assert.equal(
      doc.hasClip,
      false,
      `Preset ${preset.id} had unexpected issues: ${JSON.stringify(doc.issues)}`,
    );
  }
});

test('Sky Paper uses flat #F8FAFC cool-white background, charcoal text, and single 54px #DFE8F0 graph grid', () => {
  assert.equal(THEMES.sky.canvasBg, '#F8FAFC');
  assert.equal(THEMES.sky.gridMinor, '#DFE8F0');
  assert.equal(THEMES.sky.gridMajor, '#DFE8F0');
  assert.equal(THEMES.sky.inkPrimary, '#19232C');
  assert.equal(THEMES.sky.accent, '#7DD3FC');
  assert.equal(THEMES.sky.accentContrast, '#19232C');
  // Other themes remain untouched
  assert.equal(THEMES.paper.canvasBg, '#F6F2E9');
  assert.equal(THEMES.blueprint.canvasBg, '#0E203B');
  assert.equal(THEMES.vellum.canvasBg, '#F9FAFB');

  const state = clonePresetSeed('table');
  const doc = buildPostLayout(state);
  const gridLines = doc.primitives.filter(
    (p) => p.kind === 'line' && p.stroke === '#DFE8F0',
  );
  // 1080/54 - 1 = 19 vertical + 1350/54 - 1 = 24 horizontal = 43 exact lines
  assert.equal(gridLines.length, 43);
  const verticalXs = gridLines
    .filter((l) => l.kind === 'line' && l.x1 === l.x2)
    .map((l) => (l.kind === 'line' ? l.x1 : -1));
  assert.equal(verticalXs[0], 54);
  assert.equal(verticalXs[1] - verticalXs[0], 54);
  assert.equal(verticalXs[verticalXs.length - 1], 1026);
  // All grid lines share uniform strokeWidth (no secondary grid layer)
  assert.equal(new Set(gridLines.map((l) => l.kind === 'line' && l.strokeWidth)).size, 1);

  assert.equal(getReadableTextOnAccent('#7DD3FC'), '#19232C');
  assert.equal(getReadableTextOnAccent('#FDE68A'), '#19232C');
  assert.equal(getReadableTextOnAccent('#1D4ED8'), '#FFFFFF');
  assert.equal(getReadableTextOnAccent('#111827'), '#FFFFFF');

  const custom = resolveThemePalette('sky', '#FDE68A');
  assert.equal(custom.accent, '#FDE68A');
  assert.equal(custom.accentContrast, '#19232C');
});

test('table preset uses Membership header, states average-case, renders TAKEAWAY, and keeps single cell highlight', () => {
  const state = clonePresetSeed('table');
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false);

  const svg = serializeLayoutToSvg(doc);
  assert.equal(svg.includes('Source Sans 3'), true);
  assert.equal(svg.includes('Manrope'), true);
  assert.equal(svg.includes('<text'), true);
  assert.equal(svg.includes('Membership'), true);
  assert.equal(svg.includes('average-case'), true);
  assert.equal(svg.includes('TAKEAWAY'), true);

  // No floating white card or drop shadow on Sky Paper table
  const whiteTableCard = doc.primitives.find(
    (p) => p.kind === 'rect' && p.fill === '#FFFFFF' && p.width > 900,
  );
  assert.equal(whiteTableCard, undefined);
  const cellHighlightRects = doc.primitives.filter(
    (p) => p.kind === 'rect' && p.fill === '#7DD3FC',
  );
  assert.equal(cellHighlightRects.length, 1);
});

test('hero-steps preset renders Codeforces 3-step routine with oversized hero value and optional question', () => {
  const state = clonePresetSeed('hero-steps');
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false);
  const svg = serializeLayoutToSvg(doc);
  assert.equal(svg.includes('3 Steps'), true);
  assert.equal(svg.includes('CODEFORCES ROUTINE'), true);
  assert.equal(svg.includes('QUESTION'), true);
  assert.equal(svg.includes('TAKEAWAY'), true);
});

test('myth-fix preset emits explicit SVG strike-through line for struck rows and has zero quiz reveal controls', () => {
  const state = clonePresetSeed('myth-fix');
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false);
  const svg = serializeLayoutToSvg(doc);
  assert.equal(svg.includes('MYTH'), true);
  assert.equal(svg.includes('FIX'), true);
  assert.equal(svg.includes('Reveal Answer'), false);

  const strikeLines = doc.primitives.filter(
    (p) => p.kind === 'line' && p.y1 === p.y2 && p.strokeWidth === 2.2,
  );
  assert.ok(strikeLines.length >= 1, 'Expected at least one explicit SVG strike-through line');
});

test('fact-check preset renders generic editable code review diff with group legend labels', () => {
  const state = clonePresetSeed('fact-check');
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false);
  const svg = serializeLayoutToSvg(doc);
  assert.equal(svg.includes('CodeCrew'), false);
  assert.equal(svg.includes('H07'), false);
  assert.equal(svg.includes('webhook.ts'), true);
  assert.equal(svg.includes('Before'), true);
  assert.equal(svg.includes('After'), true);
  assert.equal(svg.includes('Context'), true);
  assert.equal(svg.includes('<text'), true);
});

test('data-snapshot renders sized table, right-aligned numeric column, featured row, and zero-based bars', () => {
  const state = clonePresetSeed('data-snapshot');
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false);
  const svg = serializeLayoutToSvg(doc);
  assert.equal(svg.includes('text-anchor="end"'), true);
  assert.equal(svg.includes('25/25'), true);
  assert.equal(svg.includes('24/25'), true);
  assert.equal(svg.includes('18/25'), true);
  assert.equal(svg.includes('Scale max: 25'), true);
  assert.equal(svg.includes('0'), true);
});

test('comparison supports stacked layout and muted/featured variants without clipping', () => {
  const state = clonePresetSeed('comparison');
  state.comparisonLayout = 'stacked';
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false, `Unexpected issues: ${JSON.stringify(doc.issues)}`);

  const mutedRect = doc.primitives.find((p) => p.kind === 'rect' && p.fill === '#F1F5F9');
  assert.ok(mutedRect, 'Expected muted card background');
  const offsetShadow = doc.primitives.find(
    (p) => p.kind === 'rect' && p.fill === '#19232C' && p.width > 800,
  );
  assert.ok(offsetShadow, 'Expected subtle hard offset shadow on featured stacked card');
});

test('empty optional body, takeaway, question, and source leave zero blank space', () => {
  const withEmpty = clonePresetSeed('headline');
  withEmpty.takeaway = '   ';
  withEmpty.question = '';
  withEmpty.source = '  ';
  withEmpty.blocks = [
    { id: 'h1', type: 'headline', text: 'Ship smaller PRs to review faster.' },
    { id: 'b1', type: 'body', text: '   ' },
    { id: 't1', type: 'tags', items: ['Engineering', 'Workflow'] },
  ];

  const clean = clonePresetSeed('headline');
  clean.takeaway = '';
  clean.question = '';
  clean.source = '';
  clean.blocks = [
    { id: 'h1', type: 'headline', text: 'Ship smaller PRs to review faster.' },
    { id: 't1', type: 'tags', items: ['Engineering', 'Workflow'] },
  ];

  assert.equal(
    serializeLayoutToSvg(buildPostLayout(withEmpty)),
    serializeLayoutToSvg(buildPostLayout(clean)),
  );
});

test('v2 to v3 migration preserves existing saved drafts, themes, and custom accent colors', () => {
  const oldV2Draft = {
    version: 2,
    activePresetId: 'headline',
    drafts: {
      headline: {
        name: 'Bobby',
        handle: '@bobbycodes',
        category: 'Legacy Note',
        source: '',
        showGrid: true,
        themeId: 'blueprint',
        blocks: [{ id: 'h1', type: 'headline', text: 'Keep my navy blueprint' }],
      },
      comparison: {
        name: 'Bobby',
        handle: '@bobbycodes',
        category: 'Saved',
        source: '',
        showGrid: false,
        themeId: 'paper',
        accentColor: '#1D4ED8',
        blocks: [],
      },
      table: createInitialWorkspace().drafts.table,
      blank: createInitialWorkspace().drafts.blank,
    },
  };

  const restored = sanitizeWorkspace(oldV2Draft);
  assert.equal(restored.version, 3);
  assert.equal(restored.drafts.headline.themeId, 'blueprint');
  assert.equal(restored.drafts.headline.category, 'Legacy Note');
  assert.equal(restored.drafts.comparison.themeId, 'paper');
  assert.equal(restored.drafts.comparison.accentColor, '#1D4ED8');
  assert.equal(restored.drafts.comparison.showGrid, false);
  // New editorial presets are populated cleanly alongside preserved v2 drafts
  assert.ok(restored.drafts['hero-steps'].blocks.length > 0);
  assert.ok(restored.drafts['myth-fix'].blocks.length > 0);
  assert.ok(restored.drafts['fact-check'].blocks.length > 0);
  assert.ok(restored.drafts['data-snapshot'].blocks.length > 0);
});

test('all four themes render distinct backgrounds and clean SVGs with zero external URLs', () => {
  const bgs = new Set<string>();
  for (const theme of THEME_LIST) {
    const s = clonePresetSeed('table');
    s.themeId = theme.id;
    s.accentColor = undefined;
    const doc = buildPostLayout(s);
    assert.equal(doc.hasClip, false);
    bgs.add(doc.background);

    const svg = serializeLayoutToSvg(doc);
    assert.equal(svg.includes('<foreignObject'), false);
    assert.equal(svg.includes('<image'), false);
    const withoutNs = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
    assert.equal(/https?:\/\//i.test(withoutNs), false);
  }
  assert.equal(bgs.size, 4);
});

test('Sky Paper masthead and body use upgraded feed-legible type sizes and keep headline dominant', () => {
  const state = clonePresetSeed('headline');
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false, `Unexpected issues: ${JSON.stringify(doc.issues)}`);

  const cat = doc.primitives.find((p) => p.kind === 'text' && p.content === 'FIELD NOTE');
  assert.ok(cat && cat.kind === 'text');
  assert.equal(cat.fontSize, 26);
  assert.equal(cat.fontWeight, 600);
  assert.equal(cat.letterSpacing, 0.8);

  const author = doc.primitives.find((p) => p.kind === 'text' && p.content === 'Bobby');
  assert.ok(author && author.kind === 'text');
  assert.equal(author.fontSize, 32);
  assert.equal(author.fontWeight, 700);

  const handle = doc.primitives.find((p) => p.kind === 'text' && p.content === '@bobbycodes');
  assert.ok(handle && handle.kind === 'text');
  assert.equal(handle.fontSize, 24);
  assert.equal(handle.fill, '#334155');

  const bodyLine = doc.primitives.find(
    (p) => p.kind === 'text' && (p.content ?? '').includes('Before adding'),
  );
  assert.ok(bodyLine && bodyLine.kind === 'text');
  assert.equal(bodyLine.fontSize, 38);
  assert.equal(bodyLine.fontWeight, 500);

  const headlineLine = doc.primitives.find(
    (p) => p.kind === 'text' && (p.content ?? '').includes('Most slow APIs'),
  );
  assert.ok(headlineLine && headlineLine.kind === 'text');
  assert.ok(
    headlineLine.fontSize > bodyLine.fontSize * 1.4,
    `Expected dominant headline (${headlineLine.fontSize}) over body (${bodyLine.fontSize})`,
  );
});

test('Sky Paper masthead wraps long category cleanly and never collides with a long handle', () => {
  const state = clonePresetSeed('headline');
  state.category = 'Systems Performance & Benchmarking';
  state.handle = '@bobby_writes_systems_notes';
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false, `Unexpected issues: ${JSON.stringify(doc.issues)}`);

  const catLines = doc.primitives.filter(
    (p) => p.kind === 'text' && p.fontSize === 26 && p.fontWeight === 600,
  );
  assert.equal(catLines.length, 2, 'Expected long category to wrap onto two lines');

  const handle = doc.primitives.find(
    (p) => p.kind === 'text' && p.content === '@bobby_writes_systems_notes',
  );
  assert.ok(handle && handle.kind === 'text');
});

test('custom and built-in accents dynamically derive accentSoft, accentContrast, and explanationBorder', () => {
  const mint = resolveThemePalette('sky', '#86EFAC');
  assert.equal(mint.accent, '#86EFAC');
  assert.equal(mint.accentContrast, '#19232C');
  assert.notEqual(mint.accentSoft, '#E0F2FE');
  assert.notEqual(mint.explanationBorder, '#BAE6FD');

  const apricot = resolveThemePalette('sky', '#FDBA74');
  assert.equal(apricot.accent, '#FDBA74');
  assert.equal(apricot.accentContrast, '#19232C');
  assert.notEqual(apricot.accentSoft, '#E0F2FE');
  assert.notEqual(apricot.accentSoft, mint.accentSoft);

  const teal = resolveThemePalette('sky', '#0F766E');
  assert.equal(teal.accent, '#0F766E');
  assert.equal(teal.accentContrast, '#FFFFFF');
  assert.notEqual(teal.accentSoft, '#E0F2FE');
  // Quiet Sky Paper chrome stays charcoal even with a custom accent
  assert.equal(teal.mastheadMark, '#19232C');
  assert.equal(teal.monogramBg, '#19232C');
});

test('Data Snapshot featured row follows the selected Mint accent instead of hardcoded Sky Blue', () => {
  const state = clonePresetSeed('data-snapshot');
  state.accentColor = '#86EFAC';
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false);
  const svg = serializeLayoutToSvg(doc);
  assert.equal(svg.includes('#E0F2FE'), false, 'Featured row must not stay hardcoded Sky Blue');
  assert.equal(svg.includes('#86EFAC'), true);
});

test('Code Review keeps dark readable panel on Navy Blueprint and preserves semantic red/green across accents', () => {
  const base = clonePresetSeed('fact-check');
  base.themeId = 'blueprint';
  base.accentColor = '#1D4ED8';
  const baseDoc = buildPostLayout(base);
  assert.equal(baseDoc.hasClip, false);
  const baseSvg = serializeLayoutToSvg(baseDoc);

  // Dark code panel & header bar — never white/light-gray header behind off-white ink
  assert.equal(baseSvg.includes('#EDF2F7'), false);
  assert.equal(baseSvg.includes('#142A4B'), true);
  assert.equal(baseSvg.includes('#163560'), true);
  // Dark-mode semantic diff reds and greens present
  assert.equal(baseSvg.includes('#FCA5A5'), true);
  assert.equal(baseSvg.includes('#86EFAC'), true);
  assert.equal(baseSvg.includes('#F87171'), true);
  assert.equal(baseSvg.includes('#4ADE80'), true);

  // Changing accent to purple updates accent highlights but never overwrites semantic red/green
  const purple = clonePresetSeed('fact-check');
  purple.themeId = 'blueprint';
  purple.accentColor = '#7C3AED';
  const purpleSvg = serializeLayoutToSvg(buildPostLayout(purple));
  assert.equal(purpleSvg.includes('#7C3AED'), true);
  assert.equal(purpleSvg.includes('#FCA5A5'), true);
  assert.equal(purpleSvg.includes('#86EFAC'), true);
  assert.equal(purpleSvg.includes('#F87171'), true);
  assert.equal(purpleSvg.includes('#4ADE80'), true);

  // Light Sky Paper Code Review also keeps semantic red/green with custom purple accent
  const skyPurple = clonePresetSeed('fact-check');
  skyPurple.themeId = 'sky';
  skyPurple.accentColor = '#7C3AED';
  const skyPurpleSvg = serializeLayoutToSvg(buildPostLayout(skyPurple));
  assert.equal(skyPurpleSvg.includes('#7C3AED'), true);
  assert.equal(skyPurpleSvg.includes('#991B1B'), true);
  assert.equal(skyPurpleSvg.includes('#166534'), true);
});

test('Hero Number + Steps on Navy Blueprint keeps numbered badges readable without #EDF2F7', () => {
  const state = clonePresetSeed('hero-steps');
  state.themeId = 'blueprint';
  state.accentColor = '#60A5FA';
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false);
  const svg = serializeLayoutToSvg(doc);
  assert.equal(svg.includes('#EDF2F7'), false, 'Step badges must not use light gray behind white text');
  assert.equal(svg.includes('#163560'), true);
});

test('dark accent on Navy Blueprint falls back inline accent labels to readable canvas ink', () => {
  const bpCobalt = resolveThemePalette('blueprint', '#1D4ED8');
  assert.ok(
    getContrastRatio(bpCobalt.cardLabelInk, bpCobalt.canvasBg) >= 3.2,
    `cardLabelInk contrast too low: ${bpCobalt.cardLabelInk} on ${bpCobalt.canvasBg}`,
  );
  assert.ok(
    getContrastRatio(bpCobalt.tableTitleInk, bpCobalt.canvasBg) >= 3.2,
    `tableTitleInk contrast too low: ${bpCobalt.tableTitleInk} on ${bpCobalt.canvasBg}`,
  );
  assert.ok(
    getContrastRatio(bpCobalt.tagInk, bpCobalt.canvasBg) >= 3.2,
    `tagInk contrast too low: ${bpCobalt.tagInk} on ${bpCobalt.canvasBg}`,
  );
  assert.equal(bpCobalt.cardLabelInk, '#F4F1E8');
  assert.equal(bpCobalt.tableTitleInk, '#F4F1E8');
  assert.equal(bpCobalt.tagInk, '#F4F1E8');
});

test('switching theme updates background, grid, and text while preserving draft blocks and content', () => {
  const state = clonePresetSeed('headline');
  state.category = 'Custom Category';
  state.blocks = state.blocks.map((b) =>
    b.type === 'headline' ? { ...b, text: 'Keep this exact headline across themes.' } : b,
  );
  const skyDoc = buildPostLayout(state);

  const nextState = { ...state, themeId: 'blueprint' as const, accentColor: undefined };
  const bpDoc = buildPostLayout(nextState);

  assert.notEqual(bpDoc.background, skyDoc.background);
  assert.equal(bpDoc.background, '#0E203B');
  assert.deepEqual(nextState.blocks, state.blocks);
  assert.equal(serializeLayoutToSvg(bpDoc).includes('Keep this exact headline'), true);
  assert.equal(serializeLayoutToSvg(bpDoc).includes('Custom Category'), true);
});

test('Sky -> Warm -> Sky preserves explicit #E84279 accent and readable contrast without altering Code Review red/green', () => {
  const sky = clonePresetSeed('fact-check');
  sky.accentColor = '#E84279';
  const warm = { ...sky, themeId: 'paper' as const };
  const backToSky = { ...warm, themeId: 'sky' as const };

  for (const state of [sky, warm, backToSky]) {
    assert.equal(state.accentColor, '#E84279');
    const doc = buildPostLayout(state);
    assert.equal(doc.hasClip, false, `Clipped on theme ${state.themeId}`);
    const palette = resolveThemePalette(state.themeId, state.accentColor);
    assert.equal(palette.accent, '#E84279');
    assert.equal(palette.accentContrast, '#FFFFFF');
    const svg = serializeLayoutToSvg(doc);
    assert.equal(svg.includes('#E84279'), true);
    assert.equal(svg.includes('#991B1B'), true);
    assert.equal(svg.includes('#166534'), true);
    assert.equal(svg.includes('#DC2626'), true);
    assert.equal(svg.includes('#16A34A'), true);
  }
});

test('Code Review uses phone-legible 36px diff text, wraps long lines cleanly, and uses generic sample copy', () => {
  const state = clonePresetSeed('fact-check');
  const doc = buildPostLayout(state);
  assert.equal(doc.hasClip, false, `Unexpected issues: ${JSON.stringify(doc.issues)}`);

  const svg = serializeLayoutToSvg(doc);
  const textOnly = [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)]
    .map((m) => m[1].replace(/<[^>]+>/g, ''))
    .join(' ')
    .replace(/\s+/g, ' ');
  assert.equal(textOnly.includes('CodeCrew'), false);
  assert.equal(textOnly.includes('H07'), false);
  assert.equal(textOnly.includes('Docker re-grade'), false);
  assert.equal(textOnly.includes('Send event with a short request timeout'), true);
  assert.equal(textOnly.includes('await post(url, payload) // no retry'), true);
  assert.equal(textOnly.includes('await retry(() =&gt; post(url, payload))'), true);

  // Confirm diff rows use 36px mono (12px at 360px wide phone feed)
  const diffTexts = doc.primitives.filter(
    (p) => p.kind === 'text' && p.fontSize === 36 && p.fontFamily.includes('JetBrains Mono'),
  );
  assert.ok(diffTexts.length >= 4, `Expected >=4 36px mono diff lines, got ${diffTexts.length}`);

  // Confirm a long diff line wraps cleanly without clipping
  const longState = clonePresetSeed('fact-check');
  const codeBlock = longState.blocks.find((b) => b.type === 'code');
  assert.ok(codeBlock && codeBlock.type === 'code');
  codeBlock.lines.push({
    kind: 'neutral',
    text: 'details: wrapped cleanly across lines without shrinking text',
  });
  const longDoc = buildPostLayout(longState);
  assert.equal(longDoc.hasClip, false, `Long diff line clipped: ${JSON.stringify(longDoc.issues)}`);

  // Confirm saved edits in v3 workspace are never overwritten by updated default seed
  const ws = createInitialWorkspace();
  const savedFc = clonePresetSeed('fact-check');
  const savedCode = savedFc.blocks.find((b) => b.type === 'code');
  assert.ok(savedCode && savedCode.type === 'code');
  savedCode.lines[0].text = 'User custom saved line';
  ws.drafts['fact-check'] = savedFc;
  const restored = sanitizeWorkspace(ws);
  const restoredCode = restored.drafts['fact-check'].blocks.find((b) => b.type === 'code');
  assert.ok(restoredCode && restoredCode.type === 'code');
  assert.equal(restoredCode.lines[0].text, 'User custom saved line');
});

test('postHasHighlight detects active highlights accurately across presets', () => {
  assert.equal(postHasHighlight(clonePresetSeed('headline')), true);
  assert.equal(postHasHighlight(clonePresetSeed('table')), true);
  assert.equal(postHasHighlight(clonePresetSeed('comparison')), true);
  assert.equal(postHasHighlight(clonePresetSeed('fact-check')), true);
  assert.equal(postHasHighlight(clonePresetSeed('hero-steps')), true);
  assert.equal(postHasHighlight(clonePresetSeed('myth-fix')), true);
  assert.equal(postHasHighlight(clonePresetSeed('data-snapshot')), true);
  assert.equal(postHasHighlight(clonePresetSeed('blank')), false);

  const clearedHl = clonePresetSeed('headline');
  const hlBlock = clearedHl.blocks.find((b) => b.type === 'headline');
  assert.ok(hlBlock && hlBlock.type === 'headline');
  hlBlock.highlight = '';
  assert.equal(postHasHighlight(clearedHl), false);

  hlBlock.highlight = 'phrase that does not exist';
  assert.equal(postHasHighlight(clearedHl), false);

  hlBlock.highlight = 'ONE CHATTY LOOP';
  assert.equal(postHasHighlight(clearedHl), true);
});

test('headline and body font choices apply to preview/SVG with system fallbacks while keeping code/diff monospace', () => {
  const defaultState = clonePresetSeed('headline');
  const defaultDoc = buildPostLayout(defaultState);
  const defaultSvg = serializeLayoutToSvg(defaultDoc);
  assert.ok(defaultSvg.includes('Manrope'));
  assert.ok(defaultSvg.includes('Source Sans 3'));

  const customState = clonePresetSeed('fact-check');
  customState.headlineFont = 'source-serif-4';
  customState.bodyFont = 'dm-sans';
  customState.accentColor = '#E84279';

  const customDoc = buildPostLayout(customState);
  assert.equal(customDoc.hasClip, false, `Unexpected clip: ${JSON.stringify(customDoc.issues)}`);
  const customSvg = serializeLayoutToSvg(customDoc);

  // Selected fonts appear with safe generic/system fallbacks and no external URLs
  assert.ok(customSvg.includes('&quot;Source Serif 4&quot;, Georgia, &quot;Times New Roman&quot;, serif'));
  assert.ok(customSvg.includes('&quot;DM Sans&quot;, &quot;Liberation Sans&quot;, Arial, sans-serif'));
  assert.equal(customSvg.includes('<foreignObject'), false);
  assert.equal(customSvg.includes('<image'), false);
  assert.equal(customSvg.includes('https://'), false);

  // Highlight accent updates highlight rect only; canvas bg and semantic red/green diff stay intact
  assert.equal(customDoc.background, '#F8FAFC');
  assert.ok(customSvg.includes('#E84279'));
  assert.ok(customSvg.includes('#DC2626'));
  assert.ok(customSvg.includes('#16A34A'));

  // Code/diff rows stay monospace JetBrains Mono at 36px
  const diffTexts = customDoc.primitives.filter(
    (p) => p.kind === 'text' && p.fontSize === 36,
  );
  assert.ok(diffTexts.length >= 4);
  for (const row of diffTexts) {
    assert.equal(row.kind, 'text');
    assert.ok(row.fontFamily.includes('JetBrains Mono'));
    assert.ok(row.fontFamily.includes('monospace'));
  }

  // Font weight for Source Serif 4 headline maps cleanly to 700 (not faux 800)
  // and highlighted match is centered inside its accent rect for viewer portability
  const headlineText = customDoc.primitives.find(
    (p) => p.kind === 'text' && p.content === 'retry fix',
  );
  assert.ok(headlineText && headlineText.kind === 'text');
  assert.equal(headlineText.fontWeight, 700);
  assert.equal(headlineText.textAnchor, 'middle');

  // Embedded @font-face CSS serializes cleanly inside <defs><style>
  const embeddedSvg = serializeLayoutToSvg(
    customDoc,
    '@font-face{font-family:"Source Serif 4";src:url("data:font/woff2;base64,AA==") format("woff2");}',
  );
  assert.ok(embeddedSvg.includes('<defs><style type="text/css"><![CDATA['));
  assert.ok(embeddedSvg.includes('data:font/woff2;base64,AA=='));
  assert.equal(embeddedSvg.includes('https://'), false);
});

test('saved v3 font choices persist per preset and legacy drafts without fonts load safely', () => {
  const ws = createInitialWorkspace();
  ws.drafts.headline.headlineFont = 'inter';
  ws.drafts.headline.bodyFont = 'inter';
  ws.drafts.table.headlineFont = 'source-serif-4';
  ws.drafts.table.bodyFont = undefined;

  // Simulate older v3 draft with an invalid font string
  const raw = JSON.parse(JSON.stringify(ws));
  raw.drafts.comparison.headlineFont = 'unknown-font';
  delete raw.drafts.comparison.bodyFont;

  const restored = sanitizeWorkspace(raw);
  assert.equal(restored.drafts.headline.headlineFont, 'inter');
  assert.equal(restored.drafts.headline.bodyFont, 'inter');
  assert.equal(restored.drafts.table.headlineFont, 'source-serif-4');
  assert.equal(restored.drafts.table.bodyFont, undefined);
  assert.equal(restored.drafts.comparison.headlineFont, undefined);
  assert.equal(restored.drafts.comparison.bodyFont, undefined);
  assert.equal(restored.drafts.headline.blocks.length, ws.drafts.headline.blocks.length);
});

test('all four themes share identical Sky Paper masthead, headline, body, and table geometry', () => {
  const base = clonePresetSeed('table');
  base.blocks.push({
    id: 'extra-body',
    type: 'body',
    text: 'Same supporting takeaway text across every theme.',
  });
  base.headlineFont = 'inter';
  base.bodyFont = 'dm-sans';

  const extractGeometry = (themeId: 'sky' | 'paper' | 'blueprint' | 'vellum') => {
    const doc = buildPostLayout({ ...base, themeId });
    assert.equal(doc.hasClip, false, `Unexpected clip on theme ${themeId}: ${JSON.stringify(doc.issues)}`);
    const texts = doc.primitives
      .filter((p) => p.kind === 'text')
      .map((p) => ({
        content: p.content ?? p.runs?.map((r) => r.text).join('') ?? '',
        x: p.x,
        y: p.y,
        fontSize: p.fontSize,
        fontWeight: p.fontWeight,
        textAnchor: p.textAnchor ?? 'start',
        fontFamily: p.fontFamily,
      }));
    const monogram = doc.primitives.find(
      (p) => p.kind === 'rect' && p.width === 54 && p.height === 54,
    );
    const headerBar = doc.primitives.find(
      (p) => p.kind === 'rect' && p.width === 936 && p.height >= 64 && p.height <= 90,
    );
    const cellHighlight = doc.primitives.find(
      (p) => p.kind === 'rect' && p.rx === 3 && p.width > 100 && p.width < 400,
    );
    return {
      texts,
      monogramRect:
        monogram && monogram.kind === 'rect'
          ? { x: monogram.x, y: monogram.y, width: monogram.width, height: monogram.height }
          : null,
      headerBarRect:
        headerBar && headerBar.kind === 'rect'
          ? { x: headerBar.x, y: headerBar.y, width: headerBar.width, height: headerBar.height }
          : null,
      cellHighlightRect:
        cellHighlight && cellHighlight.kind === 'rect'
          ? {
              x: cellHighlight.x,
              y: cellHighlight.y,
              width: cellHighlight.width,
              height: cellHighlight.height,
            }
          : null,
    };
  };

  const skyGeo = extractGeometry('sky');
  assert.ok(skyGeo.monogramRect, 'Expected top masthead monogram on Sky Paper');
  assert.ok(skyGeo.monogramRect.y < 100, 'Masthead must sit at the top');
  assert.ok(skyGeo.headerBarRect, 'Expected printed table header bar on Sky Paper');
  assert.ok(skyGeo.cellHighlightRect, 'Expected highlighted cell rect on Sky Paper');

  for (const themeId of ['paper', 'blueprint', 'vellum'] as const) {
    const geo = extractGeometry(themeId);
    assert.deepEqual(geo.monogramRect, skyGeo.monogramRect, `${themeId} monogram geometry mismatch`);
    assert.deepEqual(geo.headerBarRect, skyGeo.headerBarRect, `${themeId} table header geometry mismatch`);
    assert.deepEqual(
      geo.cellHighlightRect,
      skyGeo.cellHighlightRect,
      `${themeId} highlighted cell geometry mismatch`,
    );
    assert.deepEqual(geo.texts, skyGeo.texts, `${themeId} text/typography/position geometry mismatch`);
  }
});

test('all four themes unify comparison and list geometry while preserving theme colors', () => {
  const cmp = clonePresetSeed('comparison');
  const extractCards = (themeId: 'sky' | 'paper' | 'blueprint' | 'vellum') => {
    const doc = buildPostLayout({ ...cmp, themeId });
    assert.equal(doc.hasClip, false, `Comparison clipped on ${themeId}`);
    return doc.primitives
      .filter((p) => p.kind === 'rect' && p.rx === 4 && p.height > 120)
      .map((p) =>
        p.kind === 'rect'
          ? { x: p.x, y: p.y, width: p.width, height: p.height }
          : null,
      );
  };
  const skyCards = extractCards('sky');
  assert.equal(skyCards.length, 5, 'Expected featured offset + 2 card fills + 2 strokes');
  for (const themeId of ['paper', 'blueprint', 'vellum'] as const) {
    assert.deepEqual(extractCards(themeId), skyCards, `${themeId} comparison geometry mismatch`);
  }
});

test('custom font validation accepts valid TTF/OTF/WOFF2 magic headers and rejects invalid files', () => {
  assert.equal(detectFontMagicFormat(new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x00])), 'woff2');
  assert.equal(detectFontMagicFormat(new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0x00])), 'otf');
  assert.equal(detectFontMagicFormat(new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x00])), 'ttf');
  assert.equal(detectFontMagicFormat(new Uint8Array([0x74, 0x72, 0x75, 0x65, 0x00])), 'ttf');
  assert.equal(detectFontMagicFormat(new Uint8Array([0x50, 0x4b, 0x03, 0x04])), null);

  assert.equal(
    validateFontBuffer('my-font.woff2', new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x01])).ok,
    true,
  );
  assert.equal(
    validateFontBuffer('bad-ext.txt', new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0x01])).ok,
    false,
  );
  assert.equal(
    validateFontBuffer('renamed-junk.ttf', new Uint8Array([0x68, 0x65, 0x6c, 0x6c, 0x6f])).ok,
    false,
  );
  assert.equal(validateFontBuffer('empty.otf', new Uint8Array([])).ok, false);
  assert.equal(sanitizeFontLabel('My_Brand-Display_Bold.woff2'), 'My Brand Display Bold');
});

test('custom font applies separately to headline/body, embeds base64 @font-face in SVG, and survives sanitizeWorkspace', () => {
  const customFont: CustomFontRecord = {
    id: 'abc123_demo',
    label: 'Brand Sans',
    familyName: 'BobbyCustom_abc123_demo',
    format: 'woff2',
    mimeType: 'font/woff2',
    dataUrl: 'data:font/woff2;base64,d09GMgABAAAAAA==',
    sizeBytes: 128,
    uploadedAt: 1700000000000,
  };

  const state = clonePresetSeed('fact-check');
  state.headlineFont = 'custom:abc123_demo';
  state.bodyFont = 'custom:abc123_demo';

  const doc = buildPostLayout(state, undefined, [customFont]);
  assert.equal(doc.hasClip, false);

  const embeddedCss = buildCustomEmbeddedFontCss(doc, [customFont]);
  assert.ok(embeddedCss.includes('font-family:"BobbyCustom_abc123_demo"'));
  assert.ok(embeddedCss.includes('data:font/woff2;base64,d09GMgABAAAAAA=='));
  assert.ok(embeddedCss.includes('format("woff2")'));

  const svg = serializeLayoutToSvg(doc, embeddedCss);
  assert.ok(svg.includes('<defs><style type="text/css"><![CDATA['));
  assert.ok(svg.includes('BobbyCustom_abc123_demo'));
  assert.equal(svg.includes('<foreignObject'), false);
  assert.equal(svg.includes('<image'), false);
  assert.equal(svg.includes('https://'), false);

  // Code/diff rows remain monospace JetBrains Mono even with custom headline/body font
  const diffRows = doc.primitives.filter((p) => p.kind === 'text' && p.fontSize === 36);
  assert.ok(diffRows.length >= 4);
  for (const row of diffRows) {
    assert.equal(row.kind, 'text');
    assert.ok(row.fontFamily.includes('JetBrains Mono'));
  }

  // Persisted draft keeps custom:<id> assignment cleanly
  const ws = createInitialWorkspace();
  ws.drafts['fact-check'] = state;
  const restored = sanitizeWorkspace(JSON.parse(JSON.stringify(ws)));
  assert.equal(restored.drafts['fact-check'].headlineFont, 'custom:abc123_demo');
  assert.equal(restored.drafts['fact-check'].bodyFont, 'custom:abc123_demo');
});

test('image validation accepts PNG/JPEG/WebP and rejects GIF, SVG, empty, corrupt, and oversized files', () => {
  const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const jpgBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const webpBytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  const gifBytes = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00]);
  const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

  assert.equal(detectImageMagicMime(pngBytes), 'image/png');
  assert.equal(detectImageMagicMime(jpgBytes), 'image/jpeg');
  assert.equal(detectImageMagicMime(webpBytes), 'image/webp');
  assert.equal(detectImageMagicMime(gifBytes), 'image/gif');
  assert.equal(detectImageMagicMime(svgBytes), 'image/svg+xml');

  assert.equal(validateImageBuffer('photo.png', pngBytes).ok, true);
  assert.equal(validateImageBuffer('meme.jpg', jpgBytes).ok, true);
  assert.equal(validateImageBuffer('sticker.webp', webpBytes).ok, true);

  const gifCheck = validateImageBuffer('anim.gif', gifBytes);
  assert.equal(gifCheck.ok, false);
  if (!gifCheck.ok) assert.match(gifCheck.error, /GIF/i);

  const disguisedGif = validateImageBuffer('tricky.png', gifBytes);
  assert.equal(disguisedGif.ok, false);

  assert.equal(validateImageBuffer('vector.svg', svgBytes).ok, false);
  assert.equal(validateImageBuffer('empty.png', new Uint8Array([])).ok, false);
  assert.equal(
    validateImageBuffer('junk.jpg', new Uint8Array([0x01, 0x02, 0x03, 0x04])).ok,
    false,
  );
  assert.equal(
    validateImageBuffer('huge.png', new Uint8Array(MAX_IMAGE_BYTES + 1)).ok,
    false,
  );
});

test('computeImagePlacement preserves aspect ratio across portrait, landscape, cover/crop, and alignment', () => {
  // Portrait in contain mode fits height with zero distortion
  const portrait = computeImagePlacement({
    containerX: 72,
    containerY: 0,
    containerWidth: 936,
    naturalWidth: 800,
    naturalHeight: 1600,
    maxHeight: 400,
    fit: 'contain',
    align: 'center',
    lockAspect: true,
    aspectRatio: 'auto',
  });
  assert.equal(portrait.frame.height, 400);
  assert.equal(portrait.frame.width, 200);
  assert.equal(portrait.draw.width / portrait.draw.height, 0.5);
  assert.equal(portrait.frame.x, 72 + (936 - 200) / 2);

  // Landscape meme aligned left at 60% width
  const landscape = computeImagePlacement({
    containerX: 72,
    containerY: 0,
    containerWidth: 936,
    naturalWidth: 1200,
    naturalHeight: 600,
    widthPercent: 60,
    maxHeight: 420,
    fit: 'contain',
    align: 'left',
  });
  assert.equal(landscape.frame.x, 72);
  assert.ok(Math.abs(landscape.draw.width / landscape.draw.height - 2) < 0.001);

  // Cover mode on 16:9 frame with landscape photo zoomed and panned right
  const cropped = computeImagePlacement({
    containerX: 72,
    containerY: 0,
    containerWidth: 936,
    naturalWidth: 1000,
    naturalHeight: 1000,
    aspectRatio: '16:9',
    maxHeight: 420,
    fit: 'cover',
    zoom: 1.5,
    cropX: 1,
    cropY: -1,
  });
  assert.ok(cropped.draw.width > cropped.frame.width);
  assert.ok(cropped.draw.height > cropped.frame.height);
  assert.ok(Math.abs(cropped.draw.width - cropped.draw.height) < 0.01);
  // Panning cropX=1 shows the right edge inside frame
  assert.ok(Math.abs((cropped.draw.x + cropped.draw.width) - (cropped.frame.x + cropped.frame.width)) < 0.1);
  // Panning cropY=-1 aligns top edge with frame top
  assert.ok(Math.abs(cropped.draw.y - cropped.frame.y) < 0.1);
});

test('preview keeps the original image but SVG serialization rejects unprocessed crops across themes', () => {
  const imgRec: ImageRecord = {
    id: 'img_test_1',
    fileName: 'diagram.png',
    mimeType: 'image/png',
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    naturalWidth: 640,
    naturalHeight: 480,
    sizeBytes: 70,
    uploadedAt: 1700000000000,
  };
  const images = new Map<string, ImageRecord>([[imgRec.id, imgRec]]);

  const state = clonePresetSeed('headline');
  state.blocks.push({
    id: 'img-blk-1',
    type: 'image',
    imageId: imgRec.id,
    fileName: imgRec.fileName,
    naturalWidth: 640,
    naturalHeight: 480,
    caption: 'Local transparent PNG diagram',
    widthPercent: 80,
    maxHeight: 380,
    fit: 'contain',
    align: 'center',
  });

  for (const theme of THEME_LIST) {
    state.themeId = theme.id;
    const doc = buildPostLayout(state, undefined, undefined, images);
    assert.equal(doc.hasClip, false, `theme ${theme.id} clipped`);
    const imgPrim = doc.primitives.find((p) => p.kind === 'image');
    assert.ok(imgPrim && imgPrim.kind === 'image');
    assert.equal(imgPrim.href, imgRec.dataUrl);
    assert.ok(imgPrim.clipRect);

    assert.throws(() => serializeLayoutToSvg(doc), /Prepare cropped images/);
    const svg = serializeLayoutToSvg({
      ...doc,
      primitives: doc.primitives.map((p) => p.kind === 'image'
        ? { ...p, href: 'data:image/png;base64,AA==', clipRect: undefined }
        : p),
    });
    assert.ok(svg.includes('<image href="data:image/png;base64,AA=="'));
    assert.ok(!svg.includes(imgRec.dataUrl));
    assert.equal(svg.includes('https://'), false);
    assert.equal(svg.includes('<foreignObject'), false);
  }
});

test('chartMath computes honest ticks, domains, observations, and true equal-width histogram bins', () => {
  assert.equal(formatTickValue(0.1 + 0.2), '0.3');
  assert.equal(formatTickValue(-0), '0');

  const ticks = computeNiceTicks(-12.5, 42, 5);
  assert.ok(ticks[0] <= -12.5);
  assert.ok(ticks[ticks.length - 1] >= 42);

  // Bar domains always include 0
  const posBar = computeChartDomain([15, 30], { anchorZero: true });
  assert.equal(posBar.min, 0);
  assert.ok(posBar.max >= 30);

  const negBar = computeChartDomain([-15, 25], { anchorZero: true });
  assert.ok(negBar.min <= -15);
  assert.ok(negBar.max >= 25);
  assert.ok(negBar.ticks.includes(0));

  // Frequency ticks are integers starting at 0
  const freq = computeFrequencyTicks(7, 4);
  assert.equal(freq[0], 0);
  assert.ok(freq.every((t) => Number.isInteger(t)));
  assert.ok(freq[freq.length - 1] >= 7);

  // Observations parser flags invalid tokens without inventing numbers
  const parsed = parseNumericObservations('1, -2.5, foo; 10\n20 bar 30.25');
  assert.deepEqual(parsed.values, [1, -2.5, 10, 20, 30.25]);
  assert.deepEqual(parsed.invalidTokens, ['foo', 'bar']);

  // True equal-width histogram bins sum to exact total observation count
  const samples = [0, 1, 2, 2, 3, 5, 6, 8, 9, 10];
  const bins = computeHistogramBins(samples, 5);
  assert.equal(bins.length, 5);
  assert.equal(bins.reduce((s, b) => s + b.count, 0), samples.length);
  assert.equal(bins[0].start, 0);
  assert.equal(bins[bins.length - 1].end, 10);

  // Empty and single-value edge cases handled honestly
  assert.deepEqual(computeHistogramBins([]), []);
  const single = computeHistogramBins([42, 42, 42]);
  assert.equal(single.length, 1);
  assert.equal(single[0].count, 3);
});

test('all four chart types render honestly with negatives, decimals, empty data, and custom seriesColor', () => {
  const chartTypes = ['horizontal-bar', 'vertical-bar', 'line', 'histogram'] as const;

  for (const chartType of chartTypes) {
    const state = clonePresetSeed('blank');
    state.category = 'Chart Check';
    state.blocks = [
      {
        id: 'hl-chart',
        type: 'headline',
        text: `Checking ${chartType}`,
      },
      {
        id: `chart-${chartType}`,
        type: 'bars',
        chartType,
        title: `${chartType} sample`,
        unitLabel: 'Units',
        xAxisLabel: 'Axis X',
        yAxisLabel: 'Axis Y',
        seriesColor: '#0F766E',
        showValues: true,
        items: [
          { label: 'Q1', value: -4.5, featured: false },
          { label: 'Q2', value: 0, featured: false },
          { label: 'Q3', value: 12.25, featured: true },
          { label: 'Q4', value: 8.5, featured: false },
        ],
        histogramValues: '-2, -1, 0, 0.5, 1.2, 1.5, 2, 2.5, 3, 3.1, 4, 5',
        binCount: 6,
      },
    ];

    const doc = buildPostLayout(state);
    assert.equal(doc.hasClip, false, `${chartType} should not clip`);
    const svg = serializeLayoutToSvg(doc);
    assert.ok(svg.includes('#0F766E'), `${chartType} should use custom seriesColor`);

    // Empty state should never crash or invent fake data
    const emptyState = clonePresetSeed('blank');
    emptyState.blocks = [
      {
        id: `empty-${chartType}`,
        type: 'bars',
        chartType,
        title: 'Empty chart',
        items: [],
        histogramValues: '',
      },
    ];
    const emptyDoc = buildPostLayout(emptyState);
    assert.equal(emptyDoc.hasClip, false);
  }
});

test('Data Snapshot preset description reflects tables and all chart types', () => {
  const ds = PRESET_LIST.find((p) => p.id === 'data-snapshot');
  assert.ok(ds);
  assert.equal(ds.description, 'Editable tables and charts');
});

test('manual chart scaleMin/scaleMax never silently expand and flag out-of-range or invalid bounds', () => {
  // Exact manual max matching data stays 25 (must NOT round up to 30)
  const exact25 = computeChartDomain([25, 24, 18], {
    anchorZero: true,
    scaleMax: 25,
  });
  assert.equal(exact25.min, 0);
  assert.equal(exact25.max, 25);
  assert.equal(exact25.outOfRangeCount, 0);
  assert.equal(exact25.invalidBounds, false);
  assert.equal(exact25.ticks[exact25.ticks.length - 1], 25);

  // Manual max BELOW data MUST stay exact and count out-of-range high
  const clippedHigh = computeChartDomain([10, 20, 32], {
    anchorZero: true,
    scaleMin: 0,
    scaleMax: 25,
  });
  assert.equal(clippedHigh.min, 0);
  assert.equal(clippedHigh.max, 25);
  assert.equal(clippedHigh.outOfRangeLow, 0);
  assert.equal(clippedHigh.outOfRangeHigh, 1);
  assert.equal(clippedHigh.outOfRangeCount, 1);
  assert.match(formatScaleWarning(clippedHigh) ?? '', /1 value is outside/);

  // Negative & decimal manual limits stay exact and report both ends
  const negDec = computeChartDomain([-1.5, -0.2, 0, 0.75, 2.4], {
    anchorZero: false,
    scaleMin: -0.5,
    scaleMax: 1.8,
  });
  assert.equal(negDec.min, -0.5);
  assert.equal(negDec.max, 1.8);
  assert.equal(negDec.ticks[0], -0.5);
  assert.equal(negDec.ticks[negDec.ticks.length - 1], 1.8);
  assert.equal(negDec.outOfRangeLow, 1);
  assert.equal(negDec.outOfRangeHigh, 1);
  assert.equal(negDec.outOfRangeCount, 2);

  // Zero-only data with manual scale stays exact
  const zeroOnly = computeChartDomain([0, 0, 0], {
    anchorZero: true,
    scaleMin: -2,
    scaleMax: 5,
  });
  assert.equal(zeroOnly.min, -2);
  assert.equal(zeroOnly.max, 5);
  assert.equal(zeroOnly.outOfRangeCount, 0);

  // Invalid bounds (min >= max) flagged honestly
  const invalidEqual = computeChartDomain([1, 2, 3], {
    anchorZero: true,
    scaleMin: 10,
    scaleMax: 10,
  });
  assert.equal(invalidEqual.invalidBounds, true);
  assert.match(formatScaleWarning(invalidEqual) ?? '', /must be less than/);

  const invalidInverted = computeChartDomain([1, 2, 3], {
    anchorZero: false,
    scaleMin: 5,
    scaleMax: -1,
  });
  assert.equal(invalidInverted.invalidBounds, true);
});

test('chart renderers enforce manual scale limits, preserve real labels, and block invalid bounds', () => {
  for (const chartType of ['horizontal-bar', 'vertical-bar', 'line'] as const) {
    const state = clonePresetSeed('blank');
    state.blocks = [
      {
        id: `manual-${chartType}`,
        type: 'bars',
        chartType,
        title: 'Strict manual scale',
        scaleMin: -1,
        scaleMax: 2.5,
        showValues: true,
        items: [
          { label: 'Low', value: -3.25 },
          { label: 'Zero', value: 0 },
          { label: 'Mid', value: 1.2 },
          { label: 'High', value: 4.8 },
        ],
      },
    ];
    const doc = buildPostLayout(state);
    assert.equal(doc.hasClip, false, `${chartType} should render cleanly with clamped values`);
    const svg = serializeLayoutToSvg(doc);
    // Exact manual axis ticks appear, real data labels remain honest, clip note is rendered
    assert.ok(svg.includes('>-1<'), `${chartType} missing manual min tick -1`);
    assert.ok(svg.includes('>2.5<'), `${chartType} missing manual max tick 2.5`);
    assert.ok(svg.includes('-3.25'), `${chartType} lost true low value label`);
    assert.ok(svg.includes('4.8'), `${chartType} lost true high value label`);
    assert.ok(svg.includes('2 clipped outside scale'), `${chartType} missing clip note`);

    // Invalid bounds produce a blocking issue instead of rendering an inverted axis
    const badState = clonePresetSeed('blank');
    badState.blocks = [
      {
        id: `bad-${chartType}`,
        type: 'bars',
        chartType,
        title: 'Bad scale',
        scaleMin: 10,
        scaleMax: 5,
        items: [{ label: 'A', value: 7 }],
      },
    ];
    const badDoc = buildPostLayout(badState);
    assert.equal(badDoc.hasClip, true, `${chartType} should flag invalid manual scale bounds`);
    assert.ok(badDoc.issues.some((i) => /must be less than/i.test(i.message)));
  }

  // Default Data Snapshot retains exact "0" and "Scale max: 25" caption
  const dsDoc = buildPostLayout(clonePresetSeed('data-snapshot'));
  assert.equal(dsDoc.hasClip, false);
  const dsSvg = serializeLayoutToSvg(dsDoc);
  assert.ok(dsSvg.includes('Scale max: 25'));
});

test('switchChartType updates misleading default labels on Data Snapshot without overwriting user edits', () => {
  const ds = clonePresetSeed('data-snapshot');
  const bars = ds.blocks.find((b) => b.type === 'bars');
  assert.ok(bars && bars.type === 'bars');
  assert.equal(bars.title, 'Scores out of 25');
  assert.equal(bars.unitLabel, 'Passed checks (max 25)');

  // Switching to Histogram replaces untouched 25-point labels so values up to 30 are not misrepresented
  const hist = switchChartType(bars, 'histogram');
  assert.equal(hist.chartType, 'histogram');
  assert.equal(hist.title, 'Sample distribution');
  assert.equal(hist.unitLabel, 'Observed values');
  assert.equal(hist.yAxisLabel, 'Count (frequency)');
  assert.ok(hist.histogramValues?.includes('30'));

  // Switching back to Horizontal bars restores untouched suite-sample labels
  const backToBars = switchChartType(hist, 'horizontal-bar');
  assert.equal(backToBars.title, 'Scores out of 25');
  assert.equal(backToBars.unitLabel, 'Passed checks (max 25)');
  assert.equal(backToBars.yAxisLabel, '');

  // User-edited text must NEVER be overwritten across chart switches
  const edited = {
    ...bars,
    title: 'Latency distribution (ms)',
    unitLabel: 'p95 run #4',
    yAxisLabel: 'Requests',
  };
  const editedHist = switchChartType(edited, 'histogram');
  assert.equal(editedHist.title, 'Latency distribution (ms)');
  assert.equal(editedHist.unitLabel, 'p95 run #4');
  assert.equal(editedHist.yAxisLabel, 'Requests');
  const editedLine = switchChartType(editedHist, 'line');
  assert.equal(editedLine.title, 'Latency distribution (ms)');
  assert.equal(editedLine.unitLabel, 'p95 run #4');
  assert.equal(editedLine.yAxisLabel, 'Requests');
});

test('SVG escapes pasted controls and lone surrogates while preserving valid Unicode', () => {
  const doc = buildPostLayout(clonePresetSeed('headline'));
  doc.title = '🚀 & <test>\u0001\uD800\uFFFF\n';
  const svg = serializeLayoutToSvg(doc);
  assert.ok(svg.includes('<title>🚀 &amp; &lt;test&gt;\uFFFD\uFFFD\uFFFD\n</title>'));
});
