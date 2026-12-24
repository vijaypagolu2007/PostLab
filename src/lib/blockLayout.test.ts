import assert from 'node:assert/strict';
import test from 'node:test';
import { columnWeights, layoutControls, resetLayout, sanitizeLayout } from './blockLayout';
import { switchChartType } from './chartMath';
import { clonePresetSeed, createBlock, createInitialWorkspace, sanitizeWorkspace } from './defaults';
import { buildPostLayout } from './quizLayout';
import { serializeLayoutToSvg } from './svgSerializer';
import { THEME_LIST } from './themes';
import type { ComparisonLayout, PostBlock, ThemeId } from './types';

function render(blocks: PostBlock[], comparisonLayout: ComparisonLayout = 'side-by-side', themeId: ThemeId = 'sky') {
  return buildPostLayout({ ...clonePresetSeed('blank'), themeId, comparisonLayout, blocks });
}

test('the eight presets render in all themes with and without saved layout overrides', () => {
  for (const { id } of THEME_LIST) {
    for (const draft of Object.values(createInitialWorkspace().drafts)) {
      draft.themeId = id;
      const original = buildPostLayout(draft);
      assert.deepEqual(original.issues, []);
      const blocks = draft.blocks.map((b) => ({
        ...b, layout: sanitizeLayout(b, { width: 96, spacing: 85, font: 95, padding: 16, plotHeight: 90 }),
      }));
      const doc = buildPostLayout({ ...draft, blocks });
      assert.deepEqual(doc.issues, []);
      const svg = serializeLayoutToSvg(doc);
      assert.doesNotMatch(svg, /NaN|Infinity/);
      assert.deepEqual(buildPostLayout({ ...draft, blocks: blocks.map(resetLayout) }), original);
    }
  }
});

test('settings survive v3 JSON storage, stay scoped to a block and ignore invalid fields', () => {
  const workspace = createInitialWorkspace();
  workspace.drafts.blank.blocks = [
    { id: 'a', type: 'body', text: 'Body', layout: { width: 77, font: 90, spacing: 80 } },
    { id: 'b', type: 'body', text: 'Original' },
    { id: 'c', type: 'table', headers: ['A', 'B'], title: '', rows: [], layout: { columns: [80, 115], padding: 9 } },
  ];
  const blocks = sanitizeWorkspace(JSON.parse(JSON.stringify(workspace))).drafts.blank.blocks;
  assert.deepEqual(blocks.map((block) => block.layout), workspace.drafts.blank.blocks.map((block) => block.layout));
  assert.deepEqual(sanitizeLayout(blocks[0], { font: 300, spacing: -2, width: NaN, plotHeight: 90 }),
    { font: 125, spacing: 65 });
  assert.deepEqual(sanitizeLayout(blocks[2], { columns: [0, 'bad', 90] }), { columns: [50, 100] });
  assert.equal(sanitizeLayout(blocks[0], { width: 100, spacing: 100 }), undefined);
});

test('table weights redistribute only available width and padding changes row height', () => {
  const table = createBlock('table');
  assert.ok(table.type === 'table');
  assert.deepEqual(columnWeights({ ...table, widthPreset: 'wide-second' }), [85, 185, 85]);
  const layout = { width: 80, columns: [100, 200, 100], padding: 8 };
  const tableDoc = (padding: number) => render([{ ...table, layout: { ...layout, padding } }]);
  const compact = tableDoc(8);
  assert.deepEqual(compact.issues, []);
  const detail = compact.primitives.find((p) => p.kind === 'text' && p.content === 'Detail');
  assert.ok(detail?.kind === 'text');
  assert.ok(Math.abs(detail.x - (72 + 936 * 0.8 / 4 + 20)) < 0.001);
  const rowY = (padding: number) => {
    const cell = tableDoc(padding).primitives.find((p) => p.kind === 'text' && p.content === 'Beta');
    assert.ok(cell?.kind === 'text');
    return cell.y;
  };
  assert.ok(rowY(8) < rowY(28));
  const tiny = render([{ ...table, layout: { width: 65, columns: [50, 200, 200] } }]);
  assert.ok(tiny.hasClip && tiny.issues.some((i) => i.blockId === table.id));
});

test('card widths and shared gutters work in both directions without affecting sibling content', () => {
  const a = createBlock('comparison');
  const b = createBlock('comparison');
  const cards = [{ ...a, layout: { width: 80, spacing: 150, padding: 20 } }, b];
  for (const mode of ['side-by-side', 'stacked'] as const) {
    const doc = render(cards, mode);
    assert.deepEqual(doc.issues, []);
    const frames = doc.primitives.filter((p) => p.kind === 'rect' && p.fill === 'none' && p.rx === 4);
    const [first, second] = frames;
    assert.ok(first?.kind === 'rect' && second?.kind === 'rect');
    assert.ok(Math.abs(first.width - second.width * 0.8) < 0.001);
    if (mode === 'side-by-side') assert.equal(Math.round(second.x - first.x - first.width), 30);
    else assert.equal(second.y - first.y - first.height, 25);
  }
});

test('text blocks remeasure type and reflow, and growing content blocks overflow exports', () => {
  for (const kind of ['tags', 'headline', 'body', 'hero', 'code', 'list'] as const) {
    const block = createBlock(kind);
    const sizes = (b: PostBlock) => render([b]).primitives.flatMap((p) => p.kind === 'text' ? [p.fontSize] : []);
    const small = { ...block, layout: { width: 85, spacing: 70, font: 80 } };
    assert.notDeepEqual(sizes(block), sizes(small), kind);
    assert.deepEqual(render([small]).issues, []);
    assert.equal(layoutControls(block).length, 3);
  }
  const long = { id: 'long', type: 'body' as const, text: 'A sentence about measuring text. '.repeat(80) };
  assert.ok(render([{ ...long, layout: { width: 50 } }]).hasClip);
  const blocks = Array.from({ length: 15 }, () => createBlock('code'));
  assert.ok(render(blocks).issues.some((i) => i.section === 'layout'));
});

test('narrow comparison bullets wrap past four lines without silent truncation', () => {
  const block = { id: 'c', type: 'comparison' as const, title: '', label: '', body: 'wrap '.repeat(40),
    layout: { width: 70 } };
  const doc = render([block]);
  assert.deepEqual(doc.issues, []);
  const text = doc.primitives.flatMap((p) => p.kind === 'text' ? [p.content] : []).join(' ');
  assert.equal(text.match(/wrap/g)?.length, 40);
  assert.ok(render([{ ...block, body: block.body.repeat(6) }]).hasClip);
});

test('chart resizing preserves ticks, labels, data and bin counts in every theme', () => {
  const bars = createBlock('bars');
  assert.ok(bars.type === 'bars');
  for (const type of ['horizontal-bar', 'vertical-bar', 'line', 'histogram'] as const) {
    const chart = switchChartType(bars, type);
    const snapshot = JSON.stringify(chart);
    for (const theme of THEME_LIST) {
      const original = render([chart], 'stacked', theme.id);
      const resized = render([{ ...chart, layout: { plotHeight: 140, width: 90, spacing: 125 } }], 'stacked', theme.id);
      assert.deepEqual(resized.issues, []);
      const labels = (doc: typeof original) => doc.primitives.flatMap((p) => p.kind === 'text' ? [p.content] : []);
      assert.deepEqual(labels(resized), labels(original));
      assert.notDeepEqual(resized.primitives, original.primitives);
      assert.equal(JSON.stringify(chart), snapshot);
    }
  }
  const longValues = bars.items.map((item) => ({ ...item, displayValue: 'Too wide for a value' }));
  assert.ok(render([{ ...bars, items: longValues, showValues: true }]).hasClip);
  assert.ok(render([{ ...bars, title: 'Very long chart header '.repeat(6), layout: { width: 65 } }]).hasClip);
});

test('image layout reset retains the upload and caption', () => {
  const image = resetLayout({ id: 'img', type: 'image', caption: 'Note', imageId: 'asset',
    widthPercent: 60, zoom: 2, cropY: 0.4, fit: 'cover' });
  assert.ok(image.type === 'image');
  assert.equal(image.imageId, 'asset');
  assert.equal(image.caption, 'Note');
  assert.equal(image.widthPercent, 100);
  assert.equal(image.zoom, 1);
  assert.equal(image.cropY, 0);
});
