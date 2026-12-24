import { sanitizeLayout } from './blockLayout';
import { isBodyFontId, isHeadlineFontId } from './fonts';
import { isValidHex } from './themes';
import type {
  BlockType,
  BodyFontId,
  ChartType,
  CodeLineKind,
  ComparisonLayout,
  ComparisonVariant,
  HeadlineFontId,
  ImageAspectPreset,
  ImageFitMode,
  ListRowState,
  ListStyle,
  PostBlock,
  PostState,
  PresetId,
  TableCellCoord,
  TableWidthPreset,
  TextAlignMode,
  ThemeId,
  WorkspaceStore,
} from './types';

export const STORAGE_KEY = 'bobbys-post-lab:drafts:v3';
export const LEGACY_STORAGE_KEY_V2 = 'bobbys-post-lab:drafts:v2';
export const LEGACY_STORAGE_KEY_V1 = 'bobbys-post-lab:quiz:v1';

export type PresetGroup = 'core' | 'editorial';

export interface PresetMeta {
  id: PresetId;
  group: PresetGroup;
  label: string;
  description: string;
}

export const PRESET_LIST: PresetMeta[] = [
  // Core presets
  { id: 'headline', group: 'core', label: 'Headline', description: 'Short take with tags' },
  { id: 'comparison', group: 'core', label: 'Comparison', description: 'Side-by-side or stacked cards' },
  { id: 'table', group: 'core', label: 'Table', description: 'Printed reference grid' },
  { id: 'blank', group: 'core', label: 'Blank Post', description: 'Clean empty sheet' },
  // Editorial templates (requested order)
  {
    id: 'hero-steps',
    group: 'editorial',
    label: 'Hero Number + Steps',
    description: 'Big value and numbered steps',
  },
  {
    id: 'myth-fix',
    group: 'editorial',
    label: 'Myth vs Fix / Checklist',
    description: 'Normal, featured, or struck rows',
  },
  {
    id: 'fact-check',
    group: 'editorial',
    label: 'Code Review / Fact Check',
    description: 'Diff rows with custom group labels',
  },
  {
    id: 'data-snapshot',
    group: 'editorial',
    label: 'Data Snapshot',
    description: 'Editable tables and charts',
  },
];

const VALID_THEMES: ReadonlySet<string> = new Set<ThemeId>([
  'sky',
  'paper',
  'blueprint',
  'vellum',
]);

const VALID_PRESETS: ReadonlySet<string> = new Set<PresetId>([
  'headline',
  'comparison',
  'table',
  'blank',
  'hero-steps',
  'myth-fix',
  'fact-check',
  'data-snapshot',
]);

const VALID_TABLE_WIDTHS: ReadonlySet<string> = new Set<TableWidthPreset>([
  'equal',
  'narrow-first',
  'wide-first',
  'wide-second',
  'wide-last',
]);

const VALID_LIST_STYLES: ReadonlySet<string> = new Set<ListStyle>([
  'numbered',
  'checklist',
  'myth-fix',
  'choices',
]);

const VALID_LIST_STATES: ReadonlySet<string> = new Set<ListRowState>([
  'normal',
  'emphasis',
  'struck',
]);

const VALID_CODE_KINDS: ReadonlySet<string> = new Set<CodeLineKind>([
  'neutral',
  'minus',
  'plus',
]);

const VALID_CARD_VARIANTS: ReadonlySet<string> = new Set<ComparisonVariant>([
  'default',
  'muted',
  'featured',
]);

const VALID_CHART_TYPES: ReadonlySet<string> = new Set<ChartType>([
  'horizontal-bar',
  'vertical-bar',
  'line',
  'histogram',
]);

const VALID_IMAGE_FITS: ReadonlySet<string> = new Set<ImageFitMode>([
  'contain',
  'cover',
]);

const VALID_ALIGNS: ReadonlySet<string> = new Set<TextAlignMode>([
  'left',
  'center',
  'right',
]);

const VALID_ASPECT_PRESETS: ReadonlySet<string> = new Set<ImageAspectPreset>([
  'auto',
  '16:9',
  '3:2',
  '4:3',
  '1:1',
  '4:5',
]);

let blockCounter = 0;

export function makeBlockId(prefix: string): string {
  blockCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${blockCounter}`;
}

export function createBlock(type: BlockType): PostBlock {
  switch (type) {
    case 'headline':
      return {
        id: makeBlockId('hl'),
        type: 'headline',
        text: 'Your headline here',
        highlight: '',
      };
    case 'body':
      return {
        id: makeBlockId('body'),
        type: 'body',
        text: 'Add a concise supporting note.',
      };
    case 'tags':
      return { id: makeBlockId('tags'), type: 'tags', items: ['Engineering', 'Notes'] };
    case 'comparison':
      return {
        id: makeBlockId('cmp'),
        type: 'comparison',
        label: 'Option',
        title: 'Card title',
        body: 'First key detail\nSecond key detail',
        variant: 'default',
      };
    case 'table':
      return {
        id: makeBlockId('tbl'),
        type: 'table',
        title: '',
        headers: ['Item', 'Detail', 'Value'],
        rows: [
          ['Alpha', 'Short summary', '12'],
          ['Beta', 'Second summary', '24'],
        ],
        highlightCell: null,
        highlightRow: null,
        widthPreset: 'equal',
        numericCols: [2],
      };
    case 'hero':
      return {
        id: makeBlockId('hero'),
        type: 'hero',
        value: '24/25',
        unit: 'RESULT',
        context: 'Short context explaining what this number measures.',
        tone: 'accent',
      };
    case 'list':
      return {
        id: makeBlockId('list'),
        type: 'list',
        title: 'Steps',
        style: 'numbered',
        items: [
          { text: 'First step or point', note: '', state: 'normal' },
          { text: 'Second emphasized point', note: '', state: 'emphasis' },
          { text: 'Old approach to retire', note: '', state: 'struck' },
        ],
      };
    case 'code':
      return {
        id: makeBlockId('code'),
        type: 'code',
        title: 'review.diff',
        groupNeutralLabel: 'Context',
        groupMinusLabel: 'Before',
        groupPlusLabel: 'After',
        lines: [
          { kind: 'neutral', text: '# Compare two states honestly' },
          { kind: 'minus', text: 'timeout = 5  # previous limit' },
          { kind: 'plus', text: 'timeout = 30 # updated limit' },
        ],
        conclusion: '',
      };
    case 'bars':
      return {
        id: makeBlockId('bars'),
        type: 'bars',
        chartType: 'horizontal-bar',
        title: 'Comparison',
        unitLabel: 'Measured value',
        xAxisLabel: '',
        yAxisLabel: '',
        scaleMin: null,
        scaleMax: null,
        showValues: true,
        seriesColor: '',
        items: [
          { label: 'Option A', value: 12, featured: false },
          { label: 'Option B', value: 24, featured: true },
        ],
        histogramValues: '12, 14, 15, 18, 19, 20, 21, 22, 24, 24, 27, 30',
        binCount: null,
      };
    case 'image':
      return {
        id: makeBlockId('img'),
        type: 'image',
        caption: '',
        widthPercent: 100,
        maxHeight: 420,
        fit: 'contain',
        align: 'center',
        lockAspect: true,
        aspectRatio: 'auto',
        zoom: 1,
        cropX: 0,
        cropY: 0,
      };
  }
}

export const PRESET_SEEDS: Record<PresetId, PostState> = {
  headline: {
    name: 'Bobby',
    handle: '@bobbycodes',
    category: 'Field Note',
    source: '',
    takeaway: '',
    question: '',
    showGrid: true,
    themeId: 'sky',
    blocks: [
      {
        id: 'hl-seed-1',
        type: 'headline',
        text: 'Most slow APIs are not CPU bound. They are waiting on one chatty loop.',
        highlight: 'one chatty loop',
      },
      {
        id: 'hl-seed-2',
        type: 'body',
        text: 'Before adding a cache layer or scaling up instances, measure how many sequential queries fire for a single request. Batching turns 40 round-trips into one.',
      },
      {
        id: 'hl-seed-3',
        type: 'tags',
        items: ['Performance', 'Backend'],
      },
    ],
  },
  comparison: {
    name: 'Bobby',
    handle: '@bobbycodes',
    category: 'Architecture',
    source: '',
    takeaway: 'Start with REST unless clients genuinely need custom response shapes.',
    question: '',
    comparisonLayout: 'side-by-side',
    showGrid: true,
    themeId: 'sky',
    blocks: [
      {
        id: 'cmp-seed-1',
        type: 'headline',
        text: 'REST vs GraphQL: which contract fits your team?',
        highlight: 'REST vs GraphQL',
      },
      {
        id: 'cmp-seed-2',
        type: 'comparison',
        label: 'REST',
        title: 'Predictable HTTP endpoints',
        body: 'Easy CDN caching out of the box\nSimple mental model per resource\nCan over-fetch on nested UI views',
        variant: 'featured',
      },
      {
        id: 'cmp-seed-3',
        type: 'comparison',
        label: 'GraphQL',
        title: 'Client-driven single query',
        body: 'Clients fetch only the fields needed\nStrong typed schema and tooling\nRequires careful query depth limits',
        variant: 'muted',
      },
      {
        id: 'cmp-seed-4',
        type: 'tags',
        items: ['API Design', 'Systems'],
      },
    ],
  },
  table: {
    name: 'Bobby',
    handle: '@bobbycodes',
    category: 'Quick Reference',
    source: 'Python Docs — Built-in Types (average-case hash table membership)',
    takeaway:
      'Use set or dict for repeated membership checks: O(1) is average-case hash lookup. list and tuple scan linearly in O(n).',
    question: '',
    showGrid: true,
    themeId: 'sky',
    blocks: [
      {
        id: 'tbl-seed-1',
        type: 'headline',
        text: 'Python core collections for fast membership checks',
        highlight: '',
      },
      {
        id: 'tbl-seed-2',
        type: 'table',
        title: 'Built-in traits (*average-case)',
        headers: ['Type', 'Ordered', 'Mutable', 'Membership'],
        rows: [
          ['list', 'Yes', 'Yes', 'O(n)'],
          ['tuple', 'Yes', 'No', 'O(n)'],
          ['set', 'No', 'Yes', 'O(1) avg*'],
          ['dict', 'Yes', 'Yes', 'O(1) avg*'],
        ],
        highlightCell: { row: 3, col: 3 },
        highlightRow: null,
        widthPreset: 'equal',
        numericCols: [],
      },
    ],
  },
  blank: {
    name: 'Bobby',
    handle: '@bobbycodes',
    category: '',
    source: '',
    takeaway: '',
    question: '',
    showGrid: true,
    themeId: 'sky',
    blocks: [],
  },
  'hero-steps': {
    name: 'Bobby',
    handle: '@bobbycodes',
    category: 'Practice Note',
    source: '',
    takeaway: 'Consistency beats weekend cramming when climbing ratings.',
    question: 'Which step do you skip most often after a contest?',
    showGrid: true,
    themeId: 'sky',
    blocks: [
      {
        id: 'hs-seed-1',
        type: 'hero',
        value: '3 Steps',
        unit: 'CODEFORCES ROUTINE',
        context: 'A focused 45-minute loop for steady rating gains without grinding random problems.',
        tone: 'accent',
      },
      {
        id: 'hs-seed-2',
        type: 'list',
        title: 'Daily loop',
        style: 'numbered',
        items: [
          {
            label: '01',
            text: 'Solve one problem +100 above your rating',
            note: 'Stay on paper for 20 minutes before coding.',
            state: 'normal',
          },
          {
            label: '02',
            text: 'Upsolve the first contest task you missed',
            note: 'Implement it cleanly without reading code.',
            state: 'emphasis',
          },
          {
            label: '03',
            text: 'Write a two-line invariant note',
            note: 'Record the trick that unlocked the proof.',
            state: 'normal',
          },
        ],
      },
    ],
  },
  'myth-fix': {
    name: 'Bobby',
    handle: '@bobbycodes',
    category: 'Myth vs Fix',
    source: '',
    takeaway: 'Fix data access and measurement before reaching for heavier infrastructure.',
    question: '',
    showGrid: true,
    themeId: 'sky',
    blocks: [
      {
        id: 'mf-seed-1',
        type: 'headline',
        text: 'What actually speeds up slow API endpoints in practice',
        highlight: '',
      },
      {
        id: 'mf-seed-2',
        type: 'list',
        title: 'Drop vs keep',
        style: 'myth-fix',
        items: [
          {
            label: 'MYTH',
            text: 'Throw Redis in front of every slow route',
            note: 'Hides N+1 queries and adds stale-data bugs.',
            state: 'struck',
          },
          {
            label: 'FIX',
            text: 'Count SQL queries per request first',
            note: 'Batch sequential loops into one JOIN or IN query.',
            state: 'emphasis',
            checked: true,
          },
          {
            label: 'FIX',
            text: 'Check p95 latency after adding an index',
            note: 'Verify EXPLAIN ANALYZE uses the expected scan.',
            state: 'normal',
            checked: true,
          },
          {
            label: 'CHECK',
            text: 'Cache only read-heavy results that stay stable',
            note: 'Define TTL and invalidation up front.',
            state: 'normal',
            checked: false,
          },
        ],
      },
    ],
  },
  'fact-check': {
    name: 'Bobby',
    handle: '@bobbycodes',
    category: 'Code Review',
    source: '',
    takeaway: '',
    question: '',
    showGrid: true,
    themeId: 'sky',
    blocks: [
      {
        id: 'fc-seed-1',
        type: 'headline',
        text: 'One small retry fix cut flaky webhook failures',
        highlight: 'retry fix',
      },
      {
        id: 'fc-seed-2',
        type: 'code',
        title: 'webhook.ts · diff review',
        groupNeutralLabel: 'Context',
        groupMinusLabel: 'Before',
        groupPlusLabel: 'After',
        lines: [
          { kind: 'neutral', text: 'Send event with a short request timeout' },
          { kind: 'minus', text: 'await post(url, payload) // no retry' },
          { kind: 'plus', text: 'await retry(() => post(url, payload))' },
          { kind: 'neutral', text: 'note: edit any line to fit your own post' },
        ],
        conclusion:
          'Keep retries idempotent so a timed-out request never creates duplicate records.',
      },
    ],
  },
  'data-snapshot': {
    name: 'Bobby',
    handle: '@bobbycodes',
    category: 'Data Snapshot',
    source: 'Sample local benchmark values (replace with your run)',
    takeaway: 'Use common scales starting at zero so bar lengths stay honest.',
    question: '',
    showGrid: true,
    themeId: 'sky',
    blocks: [
      {
        id: 'ds-seed-1',
        type: 'headline',
        text: 'Pass counts across three test suites on a 25-point scale',
        highlight: '',
      },
      {
        id: 'ds-seed-2',
        type: 'table',
        title: 'Suite breakdown',
        headers: ['Suite', 'Notes', 'Score'],
        rows: [
          ['Unit tests', 'Fast local assertions', '25'],
          ['Integration', 'Containerized DB checks', '24'],
          ['Smoke run', 'Initial tight timeout', '18'],
        ],
        highlightCell: null,
        highlightRow: 1,
        widthPreset: 'wide-second',
        numericCols: [2],
      },
      {
        id: 'ds-seed-3',
        type: 'bars',
        title: 'Scores out of 25',
        unitLabel: 'Passed checks (max 25)',
        scaleMax: 25,
        items: [
          { label: 'Unit tests', value: 25, displayValue: '25/25', featured: false },
          { label: 'Integration', value: 24, displayValue: '24/25', featured: true },
          { label: 'Smoke run', value: 18, displayValue: '18/25', featured: false },
        ],
      },
    ],
  },
};

export function clonePostState(state: PostState): PostState {
  return {
    ...state,
    blocks: state.blocks.map((block) => {
      switch (block.type) {
        case 'tags':
          return { ...block, items: [...block.items] };
        case 'table':
          return {
            ...block,
            headers: [...block.headers],
            rows: block.rows.map((row) => [...row]),
            highlightCell: block.highlightCell ? { ...block.highlightCell } : null,
            numericCols: block.numericCols ? [...block.numericCols] : [],
          };
        case 'list':
          return { ...block, items: block.items.map((item) => ({ ...item })) };
        case 'code':
          return { ...block, lines: block.lines.map((line) => ({ ...line })) };
        case 'bars':
          return { ...block, items: block.items.map((item) => ({ ...item })) };
        default:
          return { ...block };
      }
    }),
  };
}

export function clonePresetSeed(presetId: PresetId): PostState {
  return clonePostState(PRESET_SEEDS[presetId]);
}

export function createInitialWorkspace(): WorkspaceStore {
  return {
    version: 3,
    activePresetId: 'headline',
    drafts: {
      headline: clonePresetSeed('headline'),
      comparison: clonePresetSeed('comparison'),
      table: clonePresetSeed('table'),
      blank: clonePresetSeed('blank'),
      'hero-steps': clonePresetSeed('hero-steps'),
      'myth-fix': clonePresetSeed('myth-fix'),
      'fact-check': clonePresetSeed('fact-check'),
      'data-snapshot': clonePresetSeed('data-snapshot'),
    },
  };
}

function sanitizeCellCoord(
  raw: unknown,
  rowCount: number,
  colCount: number,
): TableCellCoord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const row = typeof obj.row === 'number' && Number.isInteger(obj.row) ? obj.row : -1;
  const col = typeof obj.col === 'number' && Number.isInteger(obj.col) ? obj.col : -1;
  if (row < 0 || row >= rowCount || col < 0 || col >= colCount) return null;
  return { row, col };
}

function sanitizeBlock(raw: unknown, idx: number): PostBlock | null {
  const block = sanitizeContent(raw, idx);
  if (!block) return null;
  const layout = sanitizeLayout(block, (raw as Record<string, unknown>).layout);
  return layout ? { ...block, layout } : block;
}

function sanitizeContent(raw: unknown, idx: number): PostBlock | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id ? obj.id : `blk-${idx}`;

  switch (obj.type) {
    case 'headline':
      return {
        id,
        type: 'headline',
        text: typeof obj.text === 'string' ? obj.text : '',
        highlight: typeof obj.highlight === 'string' ? obj.highlight : undefined,
      };
    case 'body':
      return { id, type: 'body', text: typeof obj.text === 'string' ? obj.text : '' };
    case 'tags':
      return {
        id,
        type: 'tags',
        items: Array.isArray(obj.items)
          ? obj.items.filter((v): v is string => typeof v === 'string')
          : [],
      };
    case 'comparison': {
      const variant: ComparisonVariant =
        typeof obj.variant === 'string' && VALID_CARD_VARIANTS.has(obj.variant)
          ? (obj.variant as ComparisonVariant)
          : 'default';
      return {
        id,
        type: 'comparison',
        label: typeof obj.label === 'string' ? obj.label : '',
        title: typeof obj.title === 'string' ? obj.title : '',
        body: typeof obj.body === 'string' ? obj.body : '',
        variant,
      };
    }
    case 'table': {
      const headers = Array.isArray(obj.headers)
        ? obj.headers.map((h) => (typeof h === 'string' ? h : ''))
        : ['Column A', 'Column B'];
      const colCount = Math.max(headers.length, 1);
      const rows = Array.isArray(obj.rows)
        ? obj.rows.map((r) => {
            const cells = Array.isArray(r) ? r : [];
            return Array.from({ length: colCount }, (_, cIdx) =>
              typeof cells[cIdx] === 'string' ? cells[cIdx] : '',
            );
          })
        : [];
      const widthPreset: TableWidthPreset =
        typeof obj.widthPreset === 'string' && VALID_TABLE_WIDTHS.has(obj.widthPreset)
          ? (obj.widthPreset as TableWidthPreset)
          : 'equal';
      const highlightRow =
        typeof obj.highlightRow === 'number' &&
        Number.isInteger(obj.highlightRow) &&
        obj.highlightRow >= 0 &&
        obj.highlightRow < rows.length
          ? obj.highlightRow
          : null;
      const numericCols = Array.isArray(obj.numericCols)
        ? obj.numericCols.filter(
            (n): n is number =>
              typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < colCount,
          )
        : [];
      return {
        id,
        type: 'table',
        title: typeof obj.title === 'string' ? obj.title : '',
        headers: headers.length > 0 ? headers : ['Column A'],
        rows,
        highlightCell: sanitizeCellCoord(obj.highlightCell, rows.length, colCount),
        highlightRow,
        widthPreset,
        numericCols,
      };
    }
    case 'hero':
      return {
        id,
        type: 'hero',
        value: typeof obj.value === 'string' ? obj.value : '',
        unit: typeof obj.unit === 'string' ? obj.unit : '',
        context: typeof obj.context === 'string' ? obj.context : '',
        tone: obj.tone === 'neutral' ? 'neutral' : 'accent',
      };
    case 'list': {
      const style: ListStyle =
        typeof obj.style === 'string' && VALID_LIST_STYLES.has(obj.style)
          ? (obj.style as ListStyle)
          : 'numbered';
      const items = Array.isArray(obj.items)
        ? obj.items
            .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
            .map((it) => ({
              text: typeof it.text === 'string' ? it.text : '',
              note: typeof it.note === 'string' ? it.note : '',
              state:
                typeof it.state === 'string' && VALID_LIST_STATES.has(it.state)
                  ? (it.state as ListRowState)
                  : 'normal',
              label: typeof it.label === 'string' ? it.label : undefined,
              checked: typeof it.checked === 'boolean' ? it.checked : undefined,
            }))
        : [];
      return {
        id,
        type: 'list',
        title: typeof obj.title === 'string' ? obj.title : '',
        style,
        items,
      };
    }
    case 'code': {
      const lines = Array.isArray(obj.lines)
        ? obj.lines
            .filter((ln): ln is Record<string, unknown> => Boolean(ln && typeof ln === 'object'))
            .map((ln) => ({
              kind:
                typeof ln.kind === 'string' && VALID_CODE_KINDS.has(ln.kind)
                  ? (ln.kind as CodeLineKind)
                  : 'neutral',
              text: typeof ln.text === 'string' ? ln.text : '',
            }))
        : [];
      return {
        id,
        type: 'code',
        title: typeof obj.title === 'string' ? obj.title : '',
        groupNeutralLabel:
          typeof obj.groupNeutralLabel === 'string' ? obj.groupNeutralLabel : 'Context',
        groupMinusLabel:
          typeof obj.groupMinusLabel === 'string' ? obj.groupMinusLabel : 'Before',
        groupPlusLabel:
          typeof obj.groupPlusLabel === 'string' ? obj.groupPlusLabel : 'After',
        lines,
        conclusion: typeof obj.conclusion === 'string' ? obj.conclusion : '',
      };
    }
    case 'bars': {
      const chartType: ChartType =
        typeof obj.chartType === 'string' && VALID_CHART_TYPES.has(obj.chartType)
          ? (obj.chartType as ChartType)
          : 'horizontal-bar';
      const items = Array.isArray(obj.items)
        ? obj.items
            .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
            .map((it) => ({
              label: typeof it.label === 'string' ? it.label : '',
              value:
                typeof it.value === 'number' && Number.isFinite(it.value)
                  ? it.value
                  : 0,
              displayValue:
                typeof it.displayValue === 'string' ? it.displayValue : undefined,
              featured: typeof it.featured === 'boolean' ? it.featured : false,
            }))
        : [];
      const scaleMin =
        typeof obj.scaleMin === 'number' && Number.isFinite(obj.scaleMin)
          ? obj.scaleMin
          : null;
      const scaleMax =
        typeof obj.scaleMax === 'number' && Number.isFinite(obj.scaleMax)
          ? obj.scaleMax
          : null;
      const seriesColor =
        typeof obj.seriesColor === 'string' && isValidHex(obj.seriesColor)
          ? obj.seriesColor.toUpperCase()
          : undefined;
      const binCount =
        typeof obj.binCount === 'number' &&
        Number.isFinite(obj.binCount) &&
        obj.binCount >= 2 &&
        obj.binCount <= 20
          ? Math.round(obj.binCount)
          : null;
      return {
        id,
        type: 'bars',
        chartType,
        title: typeof obj.title === 'string' ? obj.title : '',
        unitLabel: typeof obj.unitLabel === 'string' ? obj.unitLabel : '',
        xAxisLabel: typeof obj.xAxisLabel === 'string' ? obj.xAxisLabel : '',
        yAxisLabel: typeof obj.yAxisLabel === 'string' ? obj.yAxisLabel : '',
        scaleMin,
        scaleMax,
        showValues: typeof obj.showValues === 'boolean' ? obj.showValues : true,
        seriesColor,
        items,
        histogramValues:
          typeof obj.histogramValues === 'string' ? obj.histogramValues : '',
        binCount,
      };
    }
    case 'image': {
      const fit: ImageFitMode =
        typeof obj.fit === 'string' && VALID_IMAGE_FITS.has(obj.fit)
          ? (obj.fit as ImageFitMode)
          : 'contain';
      const align: TextAlignMode =
        typeof obj.align === 'string' && VALID_ALIGNS.has(obj.align)
          ? (obj.align as TextAlignMode)
          : 'center';
      const aspectRatio: ImageAspectPreset =
        typeof obj.aspectRatio === 'string' && VALID_ASPECT_PRESETS.has(obj.aspectRatio)
          ? (obj.aspectRatio as ImageAspectPreset)
          : 'auto';
      const clampNum = (v: unknown, min: number, max: number, def: number) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def;
      return {
        id,
        type: 'image',
        imageId: typeof obj.imageId === 'string' && obj.imageId ? obj.imageId : undefined,
        fileName: typeof obj.fileName === 'string' ? obj.fileName : undefined,
        naturalWidth:
          typeof obj.naturalWidth === 'number' && obj.naturalWidth > 0
            ? obj.naturalWidth
            : undefined,
        naturalHeight:
          typeof obj.naturalHeight === 'number' && obj.naturalHeight > 0
            ? obj.naturalHeight
            : undefined,
        caption: typeof obj.caption === 'string' ? obj.caption : '',
        widthPercent: clampNum(obj.widthPercent, 25, 100, 100),
        maxHeight: clampNum(obj.maxHeight, 140, 680, 420),
        fit,
        align,
        lockAspect: typeof obj.lockAspect === 'boolean' ? obj.lockAspect : true,
        aspectRatio,
        zoom: clampNum(obj.zoom, 1, 3, 1),
        cropX: clampNum(obj.cropX, -1, 1, 0),
        cropY: clampNum(obj.cropY, -1, 1, 0),
      };
    }
    default:
      return null;
  }
}

export function sanitizePostState(raw: unknown, presetId: PresetId): PostState {
  const fallback = clonePresetSeed(presetId);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;

  const blocks: PostBlock[] = Array.isArray(obj.blocks)
    ? obj.blocks
        .map((b, i) => sanitizeBlock(b, i))
        .filter((b): b is PostBlock => b !== null)
    : fallback.blocks;

  // Preserve existing saved themeId! Do NOT silently overwrite older drafts.
  const themeId: ThemeId =
    typeof obj.themeId === 'string' && VALID_THEMES.has(obj.themeId)
      ? (obj.themeId as ThemeId)
      : fallback.themeId;

  const accentColor =
    typeof obj.accentColor === 'string' && isValidHex(obj.accentColor)
      ? obj.accentColor.toUpperCase()
      : undefined;

  const headlineFont: HeadlineFontId | undefined = isHeadlineFontId(obj.headlineFont)
    ? obj.headlineFont
    : undefined;

  const bodyFont: BodyFontId | undefined = isBodyFontId(obj.bodyFont)
    ? obj.bodyFont
    : undefined;

  const comparisonLayout: ComparisonLayout =
    obj.comparisonLayout === 'stacked' ? 'stacked' : 'side-by-side';

  return {
    name: typeof obj.name === 'string' ? obj.name : fallback.name,
    handle: typeof obj.handle === 'string' ? obj.handle : fallback.handle,
    category: typeof obj.category === 'string' ? obj.category : fallback.category,
    source: typeof obj.source === 'string' ? obj.source : fallback.source,
    takeaway: typeof obj.takeaway === 'string' ? obj.takeaway : '',
    question: typeof obj.question === 'string' ? obj.question : '',
    comparisonLayout,
    showGrid: typeof obj.showGrid === 'boolean' ? obj.showGrid : fallback.showGrid,
    themeId,
    accentColor,
    headlineFont,
    bodyFont,
    blocks,
  };
}

export function sanitizeWorkspace(raw: unknown): WorkspaceStore {
  const fallback = createInitialWorkspace();
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;

  if ((obj.version === 3 || obj.version === 2) && obj.drafts && typeof obj.drafts === 'object') {
    const rawDrafts = obj.drafts as Record<string, unknown>;
    const activePresetId: PresetId =
      typeof obj.activePresetId === 'string' && VALID_PRESETS.has(obj.activePresetId)
        ? (obj.activePresetId as PresetId)
        : 'headline';

    return {
      version: 3,
      activePresetId,
      drafts: {
        headline: sanitizePostState(rawDrafts.headline, 'headline'),
        comparison: sanitizePostState(rawDrafts.comparison, 'comparison'),
        table: sanitizePostState(rawDrafts.table, 'table'),
        blank: sanitizePostState(rawDrafts.blank, 'blank'),
        'hero-steps': sanitizePostState(rawDrafts['hero-steps'], 'hero-steps'),
        'myth-fix': sanitizePostState(rawDrafts['myth-fix'], 'myth-fix'),
        'fact-check': sanitizePostState(rawDrafts['fact-check'], 'fact-check'),
        'data-snapshot': sanitizePostState(rawDrafts['data-snapshot'], 'data-snapshot'),
      },
    };
  }

  return fallback;
}

function readWorkspace(rawV3: string | null): WorkspaceStore {
  if (rawV3 !== null) {
    const parsed = JSON.parse(rawV3);
    if (parsed?.version !== 3 || !parsed.drafts || typeof parsed.drafts !== 'object' ||
        Array.isArray(parsed.drafts) || !Object.keys(parsed.drafts).length ||
        Object.entries(parsed.drafts).some(([key, draft]) =>
          !VALID_PRESETS.has(key) || !Array.isArray((draft as PostState)?.blocks))) {
      throw new Error('Unknown draft format');
    }
    return sanitizeWorkspace(parsed);
  }

  // Seamless versioned migration from v2 drafts (preserves all user content, themes, & colors)
  const rawV2 = window.localStorage.getItem(LEGACY_STORAGE_KEY_V2);
  if (rawV2) {
    return sanitizeWorkspace(JSON.parse(rawV2));
  }

  const rawV1 = window.localStorage.getItem(LEGACY_STORAGE_KEY_V1);
  if (rawV1) {
    const legacy = JSON.parse(rawV1) as Record<string, unknown>;
    const fresh = createInitialWorkspace();
    const name = typeof legacy?.name === 'string' ? legacy.name : fresh.drafts.headline.name;
    const handle =
      typeof legacy?.handle === 'string' ? legacy.handle : fresh.drafts.headline.handle;
    const themeId: ThemeId =
      typeof legacy?.themeId === 'string' && VALID_THEMES.has(legacy.themeId)
        ? (legacy.themeId as ThemeId)
        : fresh.drafts.headline.themeId;
    const showGrid =
      typeof legacy?.showGrid === 'boolean' ? legacy.showGrid : fresh.drafts.headline.showGrid;

    for (const preset of Object.keys(fresh.drafts) as PresetId[]) {
      fresh.drafts[preset].name = name;
      fresh.drafts[preset].handle = handle;
      fresh.drafts[preset].themeId = themeId;
      fresh.drafts[preset].showGrid = showGrid;
      fresh.drafts[preset].accentColor = undefined;
    }
    return fresh;
  }

  return createInitialWorkspace();
}

export function openWorkspace() {
  let snapshot: string | null;
  try {
    snapshot = window.localStorage.getItem(STORAGE_KEY);
    return { initial: readWorkspace(snapshot), snapshot };
  } catch {
    // Protect unreadable data from being replaced with the sample presets.
    return { initial: createInitialWorkspace(), snapshot: undefined };
  }
}

export function imageIds(workspace: WorkspaceStore): Set<string> {
  const ids = new Set<string>();
  for (const draft of Object.values(workspace.drafts)) {
    for (const block of draft.blocks) {
      if (block.type === 'image' && block.imageId) ids.add(block.imageId);
    }
  }
  return ids;
}

export function saveDrafts(session: ReturnType<typeof openWorkspace>, workspace: WorkspaceStore) {
  try {
    if (session.snapshot === undefined) return 'Cannot read local drafts. Changes are temporary.';
    if (window.localStorage.getItem(STORAGE_KEY) !== session.snapshot) {
      return 'Drafts changed in another tab. Changes here are unsaved. Export before reloading.';
    }
    const next = JSON.stringify(workspace);
    if (next !== session.snapshot) window.localStorage.setItem(STORAGE_KEY, next);
    session.snapshot = next;
    return '';
  } catch {
    return 'Draft not saved. Check browser storage or export before leaving.';
  }
}

// Recheck persisted drafts after opening IndexedDB, including legacy drafts
// retained for migration. Fail closed if the snapshot is stale or unreadable.
export function canReleaseAsset(session: ReturnType<typeof openWorkspace>, id: string) {
  try {
    const current = window.localStorage.getItem(STORAGE_KEY);
    const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY_V2);
    if (current !== session.snapshot) return false;
    for (const raw of [current, legacy]) {
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!parsed.drafts || typeof parsed.drafts !== 'object') return false;
      for (const draft of Object.values(parsed.drafts) as PostState[]) {
        if (draft.headlineFont === id || draft.bodyFont === id ||
            draft.blocks?.some((block) => block.type === 'image' && block.imageId === id)) {
          return false;
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

export function presetChanged(state: PostState, id: PresetId): boolean {
  // Restored drafts have explicit defaults and a stable field order.
  const normalize = (post: PostState) => JSON.stringify(sanitizePostState(post, id));
  return normalize(state) !== normalize(PRESET_SEEDS[id]);
}

/**
 * Returns true if the post currently has at least one visible element that uses
 * the Highlight accent color (matching headline phrase, featured table row/cell,
 * accent hero panel, featured comparison card, emphasized list row, featured bar,
 * or code review conclusion).
 */
export function postHasHighlight(state: PostState): boolean {
  for (const block of state.blocks) {
    if (block.type === 'headline') {
      const phrase = block.highlight?.trim().replace(/\s+/g, ' ').toLowerCase();
      if (!phrase) continue;
      const headline = block.text.replace(/\s+/g, ' ').toLowerCase();
      if (headline.includes(phrase)) return true;
    } else if (block.type === 'table') {
      if (
        block.highlightCell &&
        block.highlightCell.row >= 0 &&
        block.highlightCell.row < block.rows.length &&
        block.highlightCell.col >= 0 &&
        block.highlightCell.col < block.headers.length
      ) {
        return true;
      }
      if (
        block.highlightRow !== null &&
        block.highlightRow !== undefined &&
        block.highlightRow >= 0 &&
        block.highlightRow < block.rows.length
      ) {
        return true;
      }
    } else if (block.type === 'hero') {
      const hasContent = Boolean(
        block.value.trim() || block.unit?.trim() || block.context.trim(),
      );
      if (hasContent && (block.tone ?? 'accent') === 'accent') return true;
    } else if (block.type === 'comparison') {
      if (block.variant === 'featured') return true;
    } else if (block.type === 'list') {
      if (block.items.some((item) => item.state === 'emphasis' && item.text.trim())) {
        return true;
      }
    } else if (block.type === 'bars') {
      const chartType = block.chartType ?? 'horizontal-bar';
      if (chartType === 'horizontal-bar') {
        if (block.items.some((item) => Boolean(item.featured))) return true;
      } else if (!block.seriesColor) {
        return true;
      }
    } else if (block.type === 'code') {
      if (Boolean(block.conclusion?.trim())) return true;
    }
  }
  return false;
}
