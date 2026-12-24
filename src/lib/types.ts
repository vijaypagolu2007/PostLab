export type ThemeId = 'sky' | 'paper' | 'blueprint' | 'vellum';

export type CustomFontId = `custom:${string}`;
export type BuiltInHeadlineFontId = 'manrope' | 'inter' | 'dm-sans' | 'source-serif-4';
export type BuiltInBodyFontId = 'source-sans-3' | 'inter' | 'dm-sans' | 'source-serif-4';
export type HeadlineFontId = BuiltInHeadlineFontId | CustomFontId;
export type BodyFontId = BuiltInBodyFontId | CustomFontId;

export type PresetId =
  | 'headline'
  | 'comparison'
  | 'table'
  | 'blank'
  | 'hero-steps'
  | 'myth-fix'
  | 'fact-check'
  | 'data-snapshot';

export type BlockType =
  | 'headline'
  | 'body'
  | 'tags'
  | 'comparison'
  | 'table'
  | 'hero'
  | 'list'
  | 'code'
  | 'bars'
  | 'image';

export type ComparisonLayout = 'side-by-side' | 'stacked';
export type ComparisonVariant = 'default' | 'muted' | 'featured';

export type TableWidthPreset =
  | 'equal'
  | 'narrow-first'
  | 'wide-first'
  | 'wide-second'
  | 'wide-last';

export type ListStyle = 'numbered' | 'checklist' | 'myth-fix' | 'choices';
export type ListRowState = 'normal' | 'emphasis' | 'struck';

export type CodeLineKind = 'neutral' | 'minus' | 'plus';

export type ChartType = 'horizontal-bar' | 'vertical-bar' | 'line' | 'histogram';
export type ImageFitMode = 'contain' | 'cover';
export type TextAlignMode = 'left' | 'center' | 'right';
export type ImageAspectPreset = 'auto' | '16:9' | '3:2' | '4:3' | '1:1' | '4:5';

export interface TableCellCoord {
  row: number;
  col: number;
}

export interface BlockLayout {
  width?: number;
  font?: number;
  spacing?: number;
  padding?: number;
  plotHeight?: number;
  columns?: number[];
}

interface AdjustableBlock {
  layout?: BlockLayout;
}

export interface HeadlineBlock extends AdjustableBlock {
  id: string;
  type: 'headline';
  text: string;
  highlight?: string;
}

export interface BodyBlock extends AdjustableBlock {
  id: string;
  type: 'body';
  text: string;
}

export interface TagsBlock extends AdjustableBlock {
  id: string;
  type: 'tags';
  items: string[];
}

export interface ComparisonBlock extends AdjustableBlock {
  id: string;
  type: 'comparison';
  label: string;
  title: string;
  body: string;
  variant?: ComparisonVariant;
}

export interface TableBlock extends AdjustableBlock {
  id: string;
  type: 'table';
  title: string;
  headers: string[];
  rows: string[][];
  highlightCell?: TableCellCoord | null;
  highlightRow?: number | null;
  widthPreset?: TableWidthPreset;
  numericCols?: number[];
}

export interface HeroBlock extends AdjustableBlock {
  id: string;
  type: 'hero';
  value: string;
  unit?: string;
  context: string;
  tone?: 'accent' | 'neutral';
}

export interface ListItem {
  text: string;
  note?: string;
  state: ListRowState;
  label?: string;
  checked?: boolean;
}

export interface ListBlock extends AdjustableBlock {
  id: string;
  type: 'list';
  title: string;
  style: ListStyle;
  items: ListItem[];
}

export interface CodeLine {
  kind: CodeLineKind;
  text: string;
}

export interface CodeBlock extends AdjustableBlock {
  id: string;
  type: 'code';
  title: string;
  groupNeutralLabel?: string;
  groupMinusLabel?: string;
  groupPlusLabel?: string;
  lines: CodeLine[];
  conclusion?: string;
}

export interface BarItem {
  label: string;
  value: number;
  displayValue?: string;
  featured?: boolean;
}

export interface BarsBlock extends AdjustableBlock {
  id: string;
  type: 'bars';
  chartType?: ChartType;
  title: string;
  unitLabel?: string;
  xAxisLabel?: string;
  yAxisLabel?: string;
  scaleMin?: number | null;
  scaleMax?: number | null;
  showValues?: boolean;
  seriesColor?: string;
  items: BarItem[];
  histogramValues?: string;
  binCount?: number | null;
}

export interface ImageBlock extends AdjustableBlock {
  id: string;
  type: 'image';
  imageId?: string;
  fileName?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  caption?: string;
  widthPercent?: number;
  maxHeight?: number;
  fit?: ImageFitMode;
  align?: TextAlignMode;
  lockAspect?: boolean;
  aspectRatio?: ImageAspectPreset;
  zoom?: number;
  cropX?: number;
  cropY?: number;
}

export type PostBlock =
  | HeadlineBlock
  | BodyBlock
  | TagsBlock
  | ComparisonBlock
  | TableBlock
  | HeroBlock
  | ListBlock
  | CodeBlock
  | BarsBlock
  | ImageBlock;

export interface PostState {
  name: string;
  handle: string;
  category: string;
  source: string;
  takeaway?: string;
  question?: string;
  comparisonLayout?: ComparisonLayout;
  showGrid: boolean;
  themeId: ThemeId;
  accentColor?: string;
  headlineFont?: HeadlineFontId;
  bodyFont?: BodyFontId;
  blocks: PostBlock[];
}

export interface WorkspaceStore {
  version: 3;
  activePresetId: PresetId;
  drafts: Record<PresetId, PostState>;
}

export interface ThemePalette {
  id: ThemeId;
  label: string;
  swatchBg: string;
  swatchAccent: string;
  swatchInk: string;
  canvasBg: string;
  gridMinor: string;
  gridMinorOpacity: number;
  gridMajor: string;
  gridMajorOpacity: number;
  frameStroke: string;
  cornerTick: string;
  divider: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  accent: string;
  accentContrast: string;
  accentSoft: string;
  accentSoftStroke: string;
  surface: string;
  surfaceBorder: string;
  surfaceShadow: string;
  cardTopRule: string;
  cardLabelInk: string;
  cardBullet: string;
  tableHeaderBg: string;
  tableHeaderInk: string;
  tableTitleInk: string;
  tagBg: string;
  tagStroke: string;
  tagInk: string;
  mastheadMark: string;
  monogramBg: string;
  monogramInk: string;
  explanationBorder: string;
}

export interface TextRun {
  text: string;
  fill?: string;
  fontWeight?: number;
}

export interface RectPrimitive {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  rx?: number;
  ry?: number;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
}

export interface LinePrimitive {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  strokeDasharray?: string;
}

export interface PathPrimitive {
  kind: 'path';
  d: string;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeLinecap?: 'round' | 'butt' | 'square';
  strokeLinejoin?: 'round' | 'miter' | 'bevel';
}

export interface CirclePrimitive {
  kind: 'circle';
  cx: number;
  cy: number;
  r: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
}

export interface TextPrimitive {
  kind: 'text';
  x: number;
  y: number;
  content?: string;
  runs?: TextRun[];
  fontFamily: string;
  fontSize: number;
  fontWeight?: number;
  fill: string;
  fillOpacity?: number;
  textAnchor?: 'start' | 'middle' | 'end';
  letterSpacing?: number;
  dominantBaseline?: 'auto' | 'alphabetic' | 'central' | 'middle';
  xmlSpacePreserve?: boolean;
}

export interface ImageClipRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rx?: number;
}

export interface ImagePrimitive {
  kind: 'image';
  href: string;
  x: number;
  y: number;
  width: number;
  height: number;
  clipRect?: ImageClipRect;
  opacity?: number;
}

export type SvgPrimitive =
  | RectPrimitive
  | LinePrimitive
  | PathPrimitive
  | CirclePrimitive
  | TextPrimitive
  | ImagePrimitive;

export interface LayoutIssue {
  section: string;
  blockId?: string;
  label: string;
  message: string;
}

export interface LayoutDocument {
  width: 1080;
  height: 1350;
  themeId: ThemeId;
  background: string;
  title: string;
  primitives: SvgPrimitive[];
  issues: LayoutIssue[];
  hasClip: boolean;
}
