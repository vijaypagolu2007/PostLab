import { BlockLayoutControls, ColumnControls } from './BlockLayoutControls';
import { columnWeights, sanitizeLayout } from '../lib/blockLayout';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckSquare,
  Highlighter,
  Minus,
  Plus,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { getCustomFontId, type CustomFontRecord } from '../lib/customFonts';
import { PRESET_LIST } from '../lib/defaults';
import {
  BODY_FONT_OPTIONS,
  DEFAULT_BODY_FONT,
  DEFAULT_HEADLINE_FONT,
  HEADLINE_FONT_OPTIONS,
  resolveBodyFont,
  resolveHeadlineFont,
} from '../lib/fonts';
import type { ImageRecord } from '../lib/imageStore';
import { ChartBlockEditor } from './ChartBlockEditor';
import { ImageBlockEditor } from './ImageBlockEditor';
import type {
  BlockType,
  BodyFontId,
  CodeLineKind,
  ComparisonLayout,
  ComparisonVariant,
  HeadlineFontId,
  LayoutIssue,
  ListRowState,
  ListStyle,
  PostBlock,
  PostState,
  PresetId,
  TableWidthPreset,
} from '../lib/types';

interface EditorPanelProps {
  activePresetId: PresetId;
  state: PostState;
  issues: LayoutIssue[];
  accentHex: string;
  customFonts: CustomFontRecord[];
  images: ReadonlyMap<string, ImageRecord>;
  onUploadCustomFont: (file: File) => Promise<CustomFontRecord>;
  onRemoveCustomFont: (fontId: string) => void;
  onUploadImage: (blockId: string, file: File) => Promise<void>;
  onRemoveImage: (blockId: string) => void;
  onSelectPreset: (presetId: PresetId) => void;
  onMetaChange: (
    patch: Partial<
      Pick<
        PostState,
        | 'name'
        | 'handle'
        | 'category'
        | 'source'
        | 'takeaway'
        | 'question'
        | 'comparisonLayout'
        | 'headlineFont'
        | 'bodyFont'
      >
    >,
  ) => void;
  onAddBlock: (type: BlockType) => void;
  onUpdateBlock: (blockId: string, updater: (block: PostBlock) => PostBlock) => void;
  onMoveBlock: (index: number, direction: -1 | 1) => void;
  onRemoveBlock: (blockId: string) => void;
}

const inputBase =
  'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#19232C] placeholder:text-[#7A8692] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] focus-visible:border-[#19232C]';

const BLOCK_TYPE_LABEL: Record<BlockType, string> = {
  headline: 'Headline',
  body: 'Body text',
  tags: 'Tags',
  comparison: 'Comparison card',
  table: 'Table',
  hero: 'Hero number',
  list: 'List / steps',
  code: 'Code / diff',
  bars: 'Chart',
  image: 'Image / meme',
};

const ADD_BLOCK_OPTIONS: Array<{ type: BlockType; label: string }> = [
  { type: 'headline', label: 'Headline' },
  { type: 'body', label: 'Body' },
  { type: 'image', label: 'Image' },
  { type: 'bars', label: 'Chart' },
  { type: 'table', label: 'Table' },
  { type: 'comparison', label: 'Card' },
  { type: 'hero', label: 'Hero' },
  { type: 'list', label: 'List' },
  { type: 'code', label: 'Code' },
  { type: 'tags', label: 'Tags' },
];

const TABLE_WIDTH_OPTIONS: Array<{ value: TableWidthPreset; label: string }> = [
  { value: 'equal', label: 'Equal' },
  { value: 'narrow-first', label: 'Narrow first' },
  { value: 'wide-first', label: 'Wide first' },
  { value: 'wide-second', label: 'Wide second' },
  { value: 'wide-last', label: 'Wide last' },
];

const LIST_STYLE_OPTIONS: Array<{ value: ListStyle; label: string }> = [
  { value: 'numbered', label: 'Numbered steps' },
  { value: 'checklist', label: 'Checklist' },
  { value: 'myth-fix', label: 'Myth vs Fix' },
  { value: 'choices', label: 'Static A / B / C / D' },
];

const CARD_VARIANT_OPTIONS: Array<{ value: ComparisonVariant; label: string }> = [
  { value: 'default', label: 'Default' },
  { value: 'muted', label: 'Muted' },
  { value: 'featured', label: 'Featured' },
];

const CODE_KIND_OPTIONS: Array<{ value: CodeLineKind; symbol: string; title: string }> = [
  { value: 'neutral', symbol: '·', title: 'Neutral / context' },
  { value: 'minus', symbol: '−', title: 'Minus group' },
  { value: 'plus', symbol: '+', title: 'Plus group' },
];

export function EditorPanel({
  activePresetId,
  state,
  issues,
  accentHex,
  customFonts,
  images,
  onUploadCustomFont,
  onRemoveCustomFont,
  onUploadImage,
  onRemoveImage,
  onSelectPreset,
  onMetaChange,
  onAddBlock,
  onUpdateBlock,
  onMoveBlock,
  onRemoveBlock,
}: EditorPanelProps) {
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const [fontUploadError, setFontUploadError] = useState<string | null>(null);
  const [fontUploading, setFontUploading] = useState<boolean>(false);

  const metaIssue = (section: string) => issues.find((i) => i.section === section);
  const blockIssues = (blockId: string) => issues.filter((i) => i.blockId === blockId);

  const resolvedHeadlineFont = resolveHeadlineFont(state.headlineFont, customFonts);
  const resolvedBodyFont = resolveBodyFont(state.bodyFont, customFonts);

  const handleFontFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFontUploadError(null);
    setFontUploading(true);
    try {
      await onUploadCustomFont(file);
    } catch (err) {
      setFontUploadError(
        err instanceof Error
          ? err.message
          : 'Could not load this font file. Upload a valid .ttf, .otf, or .woff2 font.',
      );
    } finally {
      setFontUploading(false);
    }
  };

  const borderClass = (hasErr: boolean) =>
    hasErr ? 'border-[#B42318] bg-[#FFF8F6]' : 'border-[#CBD5E1] hover:border-[#94A3B8]';

  const layoutIssue = metaIssue('layout');
  const nameplateIssue = metaIssue('nameplate');
  const categoryIssue = metaIssue('category');
  const sourceIssue = metaIssue('source');
  const takeawayIssue = metaIssue('takeaway');
  const questionIssue = metaIssue('question');

  const corePresets = PRESET_LIST.filter((p) => p.group === 'core');
  const editorialPresets = PRESET_LIST.filter((p) => p.group === 'editorial');
  const hasComparisonBlock = state.blocks.some((b) => b.type === 'comparison');
  const comparisonLayout: ComparisonLayout = state.comparisonLayout ?? 'side-by-side';

  const renderPresetButton = (preset: (typeof PRESET_LIST)[number]) => {
    const active = preset.id === activePresetId;
    return (
      <button
        key={preset.id}
        type="button"
        onClick={() => onSelectPreset(preset.id)}
        aria-pressed={active}
        className={`text-left px-3 py-2 rounded-md border transition-colors duration-100 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
          active
            ? 'bg-[#19232C] border-[#19232C] text-white'
            : 'bg-white border-[#CBD5E1] text-[#19232C] hover:border-[#19232C]'
        }`}
      >
        <span className="block text-xs font-bold leading-snug">{preset.label}</span>
        <span
          className={`block text-[11px] leading-snug mt-0.5 ${
            active ? 'text-white/75' : 'text-[#526273]'
          }`}
        >
          {preset.description}
        </span>
      </button>
    );
  };

  return (
    <div className="space-y-6">
      {/* Grouped Layout Presets */}
      <section aria-labelledby="section-presets" className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="section-presets" className="text-sm font-bold tracking-tight text-[#19232C]">
            Layout presets
          </h2>
          <span className="font-mono text-[11px] text-[#526273]">
            Per preset
          </span>
        </div>

        <div className="space-y-2.5">
          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1.5">
              Core
            </p>
            <div role="group" aria-label="Core layout presets" className="grid grid-cols-2 gap-2">
              {corePresets.map(renderPresetButton)}
            </div>
          </div>

          <div>
            <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#64748B] mb-1.5">
              Editorial templates
            </p>
            <div
              role="group"
              aria-label="Editorial template presets"
              className="grid grid-cols-2 gap-2"
            >
              {editorialPresets.map(renderPresetButton)}
            </div>
          </div>
        </div>
      </section>

      <hr className="border-[#E2E8F0]" />

      {/* Nameplate & Category */}
      <section aria-labelledby="section-identity" className="space-y-3">
        <h2 id="section-identity" className="text-sm font-bold tracking-tight text-[#19232C]">
          Masthead
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="field-name" className="block text-xs font-semibold text-[#334155] mb-1">
              Name
            </label>
            <input
              id="field-name"
              type="text"
              value={state.name}
              onChange={(e) => onMetaChange({ name: e.target.value })}
              placeholder="Bobby"
              className={`${inputBase} h-9 ${borderClass(Boolean(nameplateIssue))}`}
            />
          </div>

          <div>
            <label htmlFor="field-handle" className="block text-xs font-semibold text-[#334155] mb-1">
              X handle
            </label>
            <input
              id="field-handle"
              type="text"
              value={state.handle}
              onChange={(e) => onMetaChange({ handle: e.target.value })}
              placeholder="@bobbycodes"
              className={`${inputBase} h-9 font-mono text-[13px] ${borderClass(Boolean(nameplateIssue))}`}
            />
          </div>
        </div>

        {nameplateIssue && (
          <p className="flex items-center gap-1.5 text-xs font-medium text-[#B42318]">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{nameplateIssue.message}</span>
          </p>
        )}

        <div>
          <label htmlFor="field-category" className="block text-xs font-semibold text-[#334155] mb-1">
            Category <span className="font-normal text-[#64748B]">(optional)</span>
          </label>
          <input
            id="field-category"
            type="text"
            value={state.category}
            onChange={(e) => onMetaChange({ category: e.target.value })}
            placeholder="Quick Reference"
            className={`${inputBase} h-9 ${borderClass(Boolean(categoryIssue))}`}
          />
          {categoryIssue && (
            <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#B42318]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{categoryIssue.message}</span>
            </p>
          )}
        </div>
      </section>

      <hr className="border-[#E2E8F0]" />

      {/* Typography (per preset) */}
      <section aria-labelledby="section-typography" className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="section-typography" className="text-sm font-bold tracking-tight text-[#19232C]">
            Typography
          </h2>
          <span className="font-mono text-[11px] text-[#526273]">
            Per preset
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="min-w-0">
            <label
              htmlFor="field-headline-font"
              className="block text-xs font-semibold text-[#334155] mb-1"
            >
              Headline font
            </label>
            <select
              id="field-headline-font"
              value={resolvedHeadlineFont.id}
              title={resolvedHeadlineFont.label}
              onChange={(e) => {
                const value = e.target.value as HeadlineFontId;
                onMetaChange({
                  headlineFont: value === DEFAULT_HEADLINE_FONT ? undefined : value,
                });
              }}
              style={{ fontFamily: resolvedHeadlineFont.stack }}
              className={`${inputBase} h-9 w-full min-w-0 max-w-full truncate px-2.5 font-semibold ${borderClass(false)}`}
            >
              <optgroup label="Built-in fonts">
                {HEADLINE_FONT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                    {opt.id === DEFAULT_HEADLINE_FONT ? ' (Default)' : opt.isSerif ? ' (Serif)' : ''}
                  </option>
                ))}
              </optgroup>
              {customFonts.length > 0 && (
                <optgroup label="Custom fonts">
                  {customFonts.map((font) => {
                    const id = getCustomFontId(font);
                    return (
                      <option key={id} value={id}>
                        {font.label} ({font.format.toUpperCase()})
                      </option>
                    );
                  })}
                </optgroup>
              )}
            </select>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="field-body-font"
              className="block text-xs font-semibold text-[#334155] mb-1"
            >
              Body font
            </label>
            <select
              id="field-body-font"
              value={resolvedBodyFont.id}
              title={resolvedBodyFont.label}
              onChange={(e) => {
                const value = e.target.value as BodyFontId;
                onMetaChange({
                  bodyFont: value === DEFAULT_BODY_FONT ? undefined : value,
                });
              }}
              style={{ fontFamily: resolvedBodyFont.stack }}
              className={`${inputBase} h-9 w-full min-w-0 max-w-full truncate px-2.5 ${borderClass(false)}`}
            >
              <optgroup label="Built-in fonts">
                {BODY_FONT_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                    {opt.id === DEFAULT_BODY_FONT ? ' (Default)' : opt.isSerif ? ' (Serif)' : ''}
                  </option>
                ))}
              </optgroup>
              {customFonts.length > 0 && (
                <optgroup label="Custom fonts">
                  {customFonts.map((font) => {
                    const id = getCustomFontId(font);
                    return (
                      <option key={id} value={id}>
                        {font.label} ({font.format.toUpperCase()})
                      </option>
                    );
                  })}
                </optgroup>
              )}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fontInputRef}
            id="field-custom-font-upload"
            type="file"
            accept=".ttf,.otf,.woff2,font/ttf,font/otf,font/woff2"
            onChange={handleFontFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fontInputRef.current?.click()}
            disabled={fontUploading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#CBD5E1] bg-white text-xs font-semibold text-[#19232C] hover:border-[#19232C] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
          >
            <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{fontUploading ? 'Loading font…' : 'Upload Custom Font'}</span>
          </button>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[#64748B]">
            TTF · OTF · WOFF2
          </span>
          {(resolvedHeadlineFont.isCustom || resolvedBodyFont.isCustom) && (
            <button
              type="button"
              onClick={() => onMetaChange({ headlineFont: undefined, bodyFont: undefined })}
              className="ml-auto text-[11px] font-semibold text-[#526273] hover:text-[#19232C] underline underline-offset-2 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] rounded"
            >
              Use default fonts
            </button>
          )}
        </div>

        {fontUploadError && (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-md border border-[#E6B8B3] bg-[#FFF4F2] px-2.5 py-2 text-xs font-medium text-[#8A1C13]"
          >
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{fontUploadError}</span>
          </p>
        )}

        {customFonts.length > 0 && (
          <ul aria-label="Uploaded custom fonts" className="space-y-1.5">
            {customFonts.map((font) => {
              const fontId = getCustomFontId(font);
              const usedHeadline = state.headlineFont === fontId;
              const usedBody = state.bodyFont === fontId;
              return (
                <li
                  key={font.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1.5"
                >
                  <div className="min-w-0 flex-1 flex items-center gap-1.5">
                    <span
                      title={font.label}
                      className="min-w-0 text-xs font-semibold text-[#19232C] truncate"
                      style={{ fontFamily: `"${font.familyName}", "Liberation Sans", sans-serif` }}
                    >
                      {font.label}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] uppercase text-[#526273]">
                      {font.format}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        onMetaChange({ headlineFont: usedHeadline ? undefined : fontId })
                      }
                      aria-pressed={usedHeadline}
                      aria-label={`Use ${font.label} for headline`}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
                        usedHeadline
                          ? 'bg-[#19232C] text-white'
                          : 'bg-white border border-[#CBD5E1] text-[#334155] hover:border-[#19232C]'
                      }`}
                    >
                      Headline
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onMetaChange({ bodyFont: usedBody ? undefined : fontId })
                      }
                      aria-pressed={usedBody}
                      aria-label={`Use ${font.label} for body`}
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
                        usedBody
                          ? 'bg-[#19232C] text-white'
                          : 'bg-white border border-[#CBD5E1] text-[#334155] hover:border-[#19232C]'
                      }`}
                    >
                      Body
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveCustomFont(font.id)}
                      aria-label={`Remove ${font.label}`}
                      title={`Remove ${font.label}`}
                      className="w-6 h-6 rounded flex items-center justify-center text-[#64748B] hover:bg-[#FFF0EE] hover:text-[#B42318] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                    >
                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <p className="text-[11px] text-[#526273]">
          Code, diff rows, and short metadata labels stay monospace. Uploaded fonts stay in this browser. SVG files include the fonts used in the post.
        </p>
      </section>

      <hr className="border-[#E2E8F0]" />

      {/* Composable Content Blocks */}
      <section aria-labelledby="section-blocks" className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h2 id="section-blocks" className="text-sm font-bold tracking-tight text-[#19232C]">
            Blocks
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-[#526273]">
            {state.blocks.length} {state.blocks.length === 1 ? 'block' : 'blocks'}
          </span>
        </div>

        {layoutIssue && (
          <p role="status" className="sticky top-0 z-10 rounded-md bg-[#FFF4F2] px-3 py-2 text-xs font-semibold text-[#8A1C13] lg:hidden">
            {layoutIssue.message}
          </p>
        )}

        {hasComparisonBlock && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2">
            <span className="text-[11px] font-semibold text-[#334155]">
              Comparison layout
            </span>
            <div className="flex items-center gap-1" role="group" aria-label="Comparison layout">
              {(['side-by-side', 'stacked'] as ComparisonLayout[]).map((mode) => {
                const active = comparisonLayout === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onMetaChange({ comparisonLayout: mode })}
                    aria-pressed={active}
                    className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
                      active
                        ? 'bg-[#19232C] text-white'
                        : 'bg-white border border-[#CBD5E1] text-[#334155] hover:border-[#19232C]'
                    }`}
                  >
                    {mode === 'side-by-side' ? 'Side-by-side' : 'Stacked'}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {state.blocks.length === 0 ? (
          <p className="rounded-md border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-5 text-center text-xs text-[#526273]">
            No blocks yet. Add any block below to compose this post.
          </p>
        ) : (
          <div className="space-y-3">
            {state.blocks.map((block, index) => {
              const bIssues = blockIssues(block.id);
              const hasIssue = bIssues.length > 0;
              const isFirst = index === 0;
              const isLast = index === state.blocks.length - 1;
              const label = BLOCK_TYPE_LABEL[block.type];

              const headlinePhrase =
                block.type === 'headline' ? block.highlight?.trim() ?? '' : '';
              const phraseFound =
                block.type === 'headline' && headlinePhrase
                  ? block.text
                      .replace(/\s+/g, ' ')
                      .toLowerCase()
                      .includes(headlinePhrase.replace(/\s+/g, ' ').toLowerCase())
                  : true;

              return (
                <article
                  key={block.id}
                  aria-label={`${label} block ${index + 1}`}
                  className={`rounded-md border bg-white p-3.5 space-y-2.5 ${
                    hasIssue ? 'border-[#D9776D]' : 'border-[#CBD5E1]'
                  }`}
                >
                  {/* Block header with reorder / remove controls */}
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#526273]">
                      {index + 1}. {label}
                    </span>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onMoveBlock(index, -1)}
                        disabled={isFirst}
                        aria-label={`Move ${label} block ${index + 1} up`}
                        title="Move up"
                        className="w-7 h-7 rounded flex items-center justify-center text-[#475569] hover:bg-[#F1F5F9] hover:text-[#19232C] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                      >
                        <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onMoveBlock(index, 1)}
                        disabled={isLast}
                        aria-label={`Move ${label} block ${index + 1} down`}
                        title="Move down"
                        className="w-7 h-7 rounded flex items-center justify-center text-[#475569] hover:bg-[#F1F5F9] hover:text-[#19232C] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                      >
                        <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveBlock(block.id)}
                        aria-label={`Remove ${label} block ${index + 1}`}
                        title="Remove block"
                        className="w-7 h-7 rounded flex items-center justify-center text-[#64748B] hover:bg-[#FFF0EE] hover:text-[#B42318] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <BlockLayoutControls
                    block={block}
                    update={(updater) => onUpdateBlock(block.id, updater)}
                  />

                  {/* HEADLINE */}
                  {block.type === 'headline' && (
                    <div className="space-y-2">
                      <div>
                        <label htmlFor={`block-${block.id}-text`} className="sr-only">
                          Headline text
                        </label>
                        <textarea
                          id={`block-${block.id}-text`}
                          rows={2}
                          value={block.text}
                          onChange={(e) =>
                            onUpdateBlock(block.id, (prev) =>
                              prev.type === 'headline' ? { ...prev, text: e.target.value } : prev,
                            )
                          }
                          placeholder="Write a bold headline or short question"
                          className={`${inputBase} resize-y leading-relaxed font-semibold ${borderClass(hasIssue)}`}
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <label
                            htmlFor={`block-${block.id}-highlight`}
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#334155]"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-[2px] border border-black/15 shrink-0"
                              style={{ backgroundColor: accentHex }}
                              aria-hidden="true"
                            />
                            <span>
                              Highlight phrase{' '}
                              <span className="font-normal text-[#64748B]">(optional)</span>
                            </span>
                          </label>
                          {headlinePhrase && (
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateBlock(block.id, (prev) =>
                                  prev.type === 'headline' ? { ...prev, highlight: '' } : prev,
                                )
                              }
                              className="text-[11px] font-semibold text-[#526273] hover:text-[#19232C] cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        <input
                          id={`block-${block.id}-highlight`}
                          type="text"
                          value={block.highlight ?? ''}
                          onChange={(e) =>
                            onUpdateBlock(block.id, (prev) =>
                              prev.type === 'headline'
                                ? { ...prev, highlight: e.target.value }
                                : prev,
                            )
                          }
                          placeholder="Phrase or number to highlight"
                          className={`${inputBase} h-9 text-xs ${borderClass(false)}`}
                        />
                        {headlinePhrase && !phraseFound && (
                          <p className="mt-1 text-[11px] text-[#B45309]">
                            Phrase not found in headline above.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* BODY */}
                  {block.type === 'body' && (
                    <div>
                      <label htmlFor={`block-${block.id}-text`} className="sr-only">
                        Body text
                      </label>
                      <textarea
                        id={`block-${block.id}-text`}
                        rows={3}
                        value={block.text}
                        onChange={(e) =>
                          onUpdateBlock(block.id, (prev) =>
                            prev.type === 'body' ? { ...prev, text: e.target.value } : prev,
                          )
                        }
                        placeholder="Supporting note (leave blank to hide)"
                        className={`${inputBase} resize-y leading-relaxed ${borderClass(hasIssue)}`}
                      />
                    </div>
                  )}

                  {/* TAGS */}
                  {block.type === 'tags' && (
                    <div className="space-y-2">
                      <div className="space-y-1.5">
                        {block.items.map((tag, tIdx) => (
                          <div key={tIdx} className="flex items-center gap-1.5">
                            <label
                              htmlFor={`block-${block.id}-tag-${tIdx}`}
                              className="sr-only"
                            >
                              Tag {tIdx + 1}
                            </label>
                            <input
                              id={`block-${block.id}-tag-${tIdx}`}
                              type="text"
                              value={tag}
                              onChange={(e) =>
                                onUpdateBlock(block.id, (prev) => {
                                  if (prev.type !== 'tags') return prev;
                                  const next = [...prev.items];
                                  next[tIdx] = e.target.value;
                                  return { ...prev, items: next };
                                })
                              }
                              placeholder="Tag label"
                              className={`${inputBase} h-9 text-xs font-mono ${borderClass(hasIssue)}`}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateBlock(block.id, (prev) => {
                                  if (prev.type !== 'tags') return prev;
                                  return {
                                    ...prev,
                                    items: prev.items.filter((_, i) => i !== tIdx),
                                  };
                                })
                              }
                              aria-label={`Remove tag ${tIdx + 1}`}
                              className="w-9 h-9 shrink-0 rounded-md border border-[#CBD5E1] flex items-center justify-center text-[#64748B] hover:border-[#B42318] hover:text-[#B42318] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateBlock(block.id, (prev) =>
                            prev.type === 'tags'
                              ? { ...prev, items: [...prev.items, ''] }
                              : prev,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-[#19232C] bg-[#F1F5F9] hover:bg-[#E2E8F0] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add tag</span>
                      </button>
                    </div>
                  )}

                  {/* COMPARISON CARD */}
                  {block.type === 'comparison' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`block-${block.id}-label`}
                            className="block text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            Card label <span className="font-normal text-[#64748B]">(optional)</span>
                          </label>
                          <input
                            id={`block-${block.id}-label`}
                            type="text"
                            value={block.label}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'comparison'
                                  ? { ...prev, label: e.target.value }
                                  : prev,
                              )
                            }
                            placeholder="REST"
                            className={`${inputBase} h-9 font-mono text-xs ${borderClass(hasIssue)}`}
                          />
                        </div>

                        <div>
                          <span className="block text-[11px] font-semibold text-[#334155] mb-1">
                            Card style
                          </span>
                          <div className="grid grid-cols-3 gap-1" role="group" aria-label="Card style">
                            {CARD_VARIANT_OPTIONS.map((opt) => {
                              const current = block.variant ?? 'default';
                              const active = current === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() =>
                                    onUpdateBlock(block.id, (prev) =>
                                      prev.type === 'comparison'
                                        ? { ...prev, variant: opt.value }
                                        : prev,
                                    )
                                  }
                                  aria-pressed={active}
                                  className={`h-9 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
                                    active
                                      ? 'bg-[#19232C] border-[#19232C] text-white'
                                      : 'bg-white border-[#CBD5E1] text-[#334155] hover:border-[#19232C]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor={`block-${block.id}-title`}
                          className="block text-[11px] font-semibold text-[#334155] mb-1"
                        >
                          Card title
                        </label>
                        <input
                          id={`block-${block.id}-title`}
                          type="text"
                          value={block.title}
                          onChange={(e) =>
                            onUpdateBlock(block.id, (prev) =>
                              prev.type === 'comparison'
                                ? { ...prev, title: e.target.value }
                                : prev,
                            )
                          }
                          placeholder="Predictable HTTP endpoints"
                          className={`${inputBase} h-9 font-semibold ${borderClass(hasIssue)}`}
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`block-${block.id}-body`}
                          className="block text-[11px] font-semibold text-[#334155] mb-1"
                        >
                          Notes <span className="font-normal text-[#64748B]">(one point per line)</span>
                        </label>
                        <textarea
                          id={`block-${block.id}-body`}
                          rows={3}
                          value={block.body}
                          onChange={(e) =>
                            onUpdateBlock(block.id, (prev) =>
                              prev.type === 'comparison'
                                ? { ...prev, body: e.target.value }
                                : prev,
                            )
                          }
                          placeholder="First point&#10;Second point"
                          className={`${inputBase} resize-y text-xs leading-relaxed ${borderClass(hasIssue)}`}
                        />
                      </div>
                    </div>
                  )}

                  {/* TABLE */}
                  {block.type === 'table' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`block-${block.id}-table-title`}
                            className="block text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            Table title <span className="font-normal text-[#64748B]">(optional)</span>
                          </label>
                          <input
                            id={`block-${block.id}-table-title`}
                            type="text"
                            value={block.title}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'table' ? { ...prev, title: e.target.value } : prev,
                              )
                            }
                            placeholder="Common traits"
                            className={`${inputBase} h-9 text-xs ${borderClass(hasIssue)}`}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`block-${block.id}-width-preset`}
                            className="block text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            Column widths
                          </label>
                          <select
                            id={`block-${block.id}-width-preset`}
                            value={block.layout?.columns ? 'custom' : block.widthPreset ?? 'equal'}
                            onChange={(e) => {
                              const choice = e.currentTarget.value;
                              onUpdateBlock(block.id, (prev) => {
                                if (prev.type !== 'table') return prev;
                                const custom = choice === 'custom';
                                return {
                                  ...prev,
                                  widthPreset: custom ? prev.widthPreset : choice as TableWidthPreset,
                                  layout: sanitizeLayout(prev, {
                                    ...prev.layout,
                                    columns: custom ? columnWeights(prev) : undefined,
                                  }),
                                };
                              });
                            }}
                            className={`${inputBase} h-9 px-2 text-xs ${borderClass(false)}`}
                          >
                            {TABLE_WIDTH_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                            <option value="custom">Custom</option>
                          </select>
                        </div>
                      </div>

                      {block.layout?.columns && (
                        <ColumnControls block={block} update={(updater) => onUpdateBlock(block.id, updater)} />
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`block-${block.id}-highlight-row`}
                            className="block text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            Featured row
                          </label>
                          <select
                            id={`block-${block.id}-highlight-row`}
                            value={
                              block.highlightRow !== null && block.highlightRow !== undefined
                                ? String(block.highlightRow)
                                : ''
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              onUpdateBlock(block.id, (prev) => {
                                if (prev.type !== 'table') return prev;
                                return {
                                  ...prev,
                                  highlightRow: val === '' ? null : Number(val),
                                };
                              });
                            }}
                            className={`${inputBase} h-9 px-2 text-xs ${borderClass(false)}`}
                          >
                            <option value="">None</option>
                            {block.rows.map((row, rIdx) => (
                              <option key={rIdx} value={String(rIdx)}>
                                Row {rIdx + 1}: {(row[0] ?? '').trim() || 'Empty'}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor={`block-${block.id}-highlight-cell`}
                            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            <Highlighter className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
                            <span>Featured cell</span>
                          </label>
                          <select
                            id={`block-${block.id}-highlight-cell`}
                            value={
                              block.highlightCell
                                ? `${block.highlightCell.row}:${block.highlightCell.col}`
                                : ''
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              onUpdateBlock(block.id, (prev) => {
                                if (prev.type !== 'table') return prev;
                                if (!val) return { ...prev, highlightCell: null };
                                const [r, c] = val.split(':').map(Number);
                                return { ...prev, highlightCell: { row: r, col: c } };
                              });
                            }}
                            className={`${inputBase} h-9 px-2 text-xs ${borderClass(false)}`}
                          >
                            <option value="">None</option>
                            {block.rows.map((row, rIdx) =>
                              block.headers.map((header, cIdx) => {
                                const cellPreview = (row[cIdx] ?? '').trim() || 'Empty';
                                const rowName = (row[0] ?? '').trim() || `Row ${rIdx + 1}`;
                                const colName = header.trim() || `Col ${cIdx + 1}`;
                                return (
                                  <option key={`${rIdx}:${cIdx}`} value={`${rIdx}:${cIdx}`}>
                                    {rowName} · {colName}: {cellPreview}
                                  </option>
                                );
                              }),
                            )}
                          </select>
                        </div>
                      </div>

                      {/* Row & column controls */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateBlock(block.id, (prev) => {
                              if (prev.type !== 'table') return prev;
                              return {
                                ...prev,
                                rows: [...prev.rows, prev.headers.map(() => '')],
                              };
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-[#F1F5F9] text-[#19232C] hover:bg-[#E2E8F0] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                        >
                          <Plus className="w-3 h-3" aria-hidden="true" />
                          <span>Add row</span>
                        </button>
                        <button
                          type="button"
                          disabled={block.rows.length <= 1}
                          onClick={() =>
                            onUpdateBlock(block.id, (prev) => {
                              if (prev.type !== 'table' || prev.rows.length <= 1) return prev;
                              const nextRows = prev.rows.slice(0, -1);
                              const nextHl =
                                prev.highlightCell && prev.highlightCell.row < nextRows.length
                                  ? prev.highlightCell
                                  : null;
                              const nextRowHl =
                                prev.highlightRow !== null &&
                                prev.highlightRow !== undefined &&
                                prev.highlightRow < nextRows.length
                                  ? prev.highlightRow
                                  : null;
                              return {
                                ...prev,
                                rows: nextRows,
                                highlightCell: nextHl,
                                highlightRow: nextRowHl,
                              };
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                        >
                          <Minus className="w-3 h-3" aria-hidden="true" />
                          <span>Remove row</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateBlock(block.id, (prev) => {
                              if (prev.type !== 'table') return prev;
                              const nextColNum = prev.headers.length + 1;
                              return {
                                ...prev,
                                layout: prev.layout?.columns
                                  ? { ...prev.layout, columns: [...prev.layout.columns, 100] }
                                  : prev.layout,
                                headers: [...prev.headers, `Col ${nextColNum}`],
                                rows: prev.rows.map((r) => [...r, '']),
                              };
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-[#F1F5F9] text-[#19232C] hover:bg-[#E2E8F0] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                        >
                          <Plus className="w-3 h-3" aria-hidden="true" />
                          <span>Add column</span>
                        </button>
                        <button
                          type="button"
                          disabled={block.headers.length <= 1}
                          onClick={() =>
                            onUpdateBlock(block.id, (prev) => {
                              if (prev.type !== 'table' || prev.headers.length <= 1) return prev;
                              const nextHeaders = prev.headers.slice(0, -1);
                              const nextHl =
                                prev.highlightCell && prev.highlightCell.col < nextHeaders.length
                                  ? prev.highlightCell
                                  : null;
                              const nextNumeric = (prev.numericCols ?? []).filter(
                                (c) => c < nextHeaders.length,
                              );
                              return {
                                ...prev,
                                layout: prev.layout?.columns
                                  ? { ...prev.layout, columns: prev.layout.columns.slice(0, -1) }
                                  : prev.layout,
                                headers: nextHeaders,
                                rows: prev.rows.map((r) => r.slice(0, -1)),
                                highlightCell: nextHl,
                                numericCols: nextNumeric,
                              };
                            })
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                        >
                          <Minus className="w-3 h-3" aria-hidden="true" />
                          <span>Remove column</span>
                        </button>
                      </div>

                      {/* Editable table grid */}
                      <div className="overflow-x-auto rounded-md border border-[#CBD5E1]">
                        <table className="w-full border-collapse text-xs">
                          <thead className="bg-[#F1F5F9]">
                            <tr>
                              {block.headers.map((header, cIdx) => {
                                const isNumeric = (block.numericCols ?? []).includes(cIdx);
                                return (
                                  <th
                                    key={cIdx}
                                    className="p-1 border-b border-r last:border-r-0 border-[#CBD5E1] min-w-[82px]"
                                  >
                                    <div className="flex items-center gap-1">
                                      <label
                                        htmlFor={`tbl-${block.id}-h-${cIdx}`}
                                        className="sr-only"
                                      >
                                        Header column {cIdx + 1}
                                      </label>
                                      <input
                                        id={`tbl-${block.id}-h-${cIdx}`}
                                        type="text"
                                        value={header}
                                        onChange={(e) =>
                                          onUpdateBlock(block.id, (prev) => {
                                            if (prev.type !== 'table') return prev;
                                            const nextHeaders = [...prev.headers];
                                            nextHeaders[cIdx] = e.target.value;
                                            return { ...prev, headers: nextHeaders };
                                          })
                                        }
                                        placeholder={`Col ${cIdx + 1}`}
                                        className="w-full min-w-0 px-1.5 py-1 rounded bg-white border border-transparent focus:border-[#19232C] focus:outline-none text-xs font-bold text-[#19232C]"
                                      />
                                      <button
                                        type="button"
                                        title={
                                          isNumeric
                                            ? 'Numeric right-aligned (click to left-align)'
                                            : 'Click to right-align numeric values'
                                        }
                                        aria-label={`Toggle numeric alignment for column ${header || cIdx + 1}`}
                                        aria-pressed={isNumeric}
                                        onClick={() =>
                                          onUpdateBlock(block.id, (prev) => {
                                            if (prev.type !== 'table') return prev;
                                            const existing = prev.numericCols ?? [];
                                            const next = existing.includes(cIdx)
                                              ? existing.filter((n) => n !== cIdx)
                                              : [...existing, cIdx];
                                            return { ...prev, numericCols: next };
                                          })
                                        }
                                        className={`w-6 h-6 shrink-0 rounded font-mono text-[10px] font-bold transition-colors cursor-pointer ${
                                          isNumeric
                                            ? 'bg-[#19232C] text-white'
                                            : 'text-[#64748B] hover:bg-white hover:text-[#19232C]'
                                        }`}
                                      >
                                        #
                                      </button>
                                    </div>
                                  </th>
                                );
                              })}
                            </tr>
                          </thead>
                          <tbody>
                            {block.rows.map((row, rIdx) => {
                              const isRowHl = block.highlightRow === rIdx;
                              return (
                                <tr
                                  key={rIdx}
                                  className="border-b last:border-b-0 border-[#E2E8F0]"
                                  style={
                                    isRowHl
                                      ? { backgroundColor: `${accentHex}26` }
                                      : undefined
                                  }
                                >
                                  {block.headers.map((_, cIdx) => {
                                    const isCellHl = Boolean(
                                      block.highlightCell &&
                                        block.highlightCell.row === rIdx &&
                                        block.highlightCell.col === cIdx,
                                    );
                                    const isNumeric = (block.numericCols ?? []).includes(cIdx);
                                    return (
                                      <td
                                        key={cIdx}
                                        className="p-1 border-r last:border-r-0 border-[#E2E8F0] min-w-[82px]"
                                        style={
                                          isCellHl
                                            ? { backgroundColor: `${accentHex}55` }
                                            : undefined
                                        }
                                      >
                                        <label
                                          htmlFor={`tbl-${block.id}-r-${rIdx}-c-${cIdx}`}
                                          className="sr-only"
                                        >
                                          Row {rIdx + 1} column {cIdx + 1}
                                        </label>
                                        <input
                                          id={`tbl-${block.id}-r-${rIdx}-c-${cIdx}`}
                                          type="text"
                                          value={row[cIdx] ?? ''}
                                          onChange={(e) =>
                                            onUpdateBlock(block.id, (prev) => {
                                              if (prev.type !== 'table') return prev;
                                              const nextRows = prev.rows.map((r, ri) => {
                                                if (ri !== rIdx) return r;
                                                const copy = [...r];
                                                copy[cIdx] = e.target.value;
                                                return copy;
                                              });
                                              return { ...prev, rows: nextRows };
                                            })
                                          }
                                          className={`w-full px-1.5 py-1 rounded bg-white/90 border border-transparent focus:border-[#19232C] focus:outline-none text-xs text-[#19232C] ${
                                            isCellHl || isRowHl ? 'font-bold' : ''
                                          } ${isNumeric ? 'text-right font-mono' : ''}`}
                                        />
                                      </td>
                                    );
                                  })}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <p className="text-[11px] text-[#64748B]">
                        Click <span className="font-mono font-bold text-[#334155]">#</span> on a column header to right-align numeric values.
                      </p>
                    </div>
                  )}

                  {/* HERO NUMBER */}
                  {block.type === 'hero' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`block-${block.id}-value`}
                            className="block text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            Hero value
                          </label>
                          <input
                            id={`block-${block.id}-value`}
                            type="text"
                            value={block.value}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'hero' ? { ...prev, value: e.target.value } : prev,
                              )
                            }
                            placeholder="3 Steps"
                            className={`${inputBase} h-9 font-bold ${borderClass(hasIssue)}`}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`block-${block.id}-unit`}
                            className="block text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            Label / unit <span className="font-normal text-[#64748B]">(optional)</span>
                          </label>
                          <input
                            id={`block-${block.id}-unit`}
                            type="text"
                            value={block.unit ?? ''}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'hero' ? { ...prev, unit: e.target.value } : prev,
                              )
                            }
                            placeholder="RESULT"
                            className={`${inputBase} h-9 font-mono text-xs ${borderClass(false)}`}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#334155]">Panel tone</span>
                        <div className="flex items-center gap-1" role="group" aria-label="Hero panel tone">
                          {(['accent', 'neutral'] as const).map((tone) => {
                            const active = (block.tone ?? 'accent') === tone;
                            return (
                              <button
                                key={tone}
                                type="button"
                                onClick={() =>
                                  onUpdateBlock(block.id, (prev) =>
                                    prev.type === 'hero' ? { ...prev, tone } : prev,
                                  )
                                }
                                aria-pressed={active}
                                className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#19232C] text-white'
                                    : 'bg-white border border-[#CBD5E1] text-[#334155] hover:border-[#19232C]'
                                }`}
                              >
                                {tone === 'accent' ? 'Accent' : 'Neutral'}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor={`block-${block.id}-context`}
                          className="block text-[11px] font-semibold text-[#334155] mb-1"
                        >
                          Context <span className="font-normal text-[#64748B]">(optional)</span>
                        </label>
                        <textarea
                          id={`block-${block.id}-context`}
                          rows={2}
                          value={block.context}
                          onChange={(e) =>
                            onUpdateBlock(block.id, (prev) =>
                              prev.type === 'hero' ? { ...prev, context: e.target.value } : prev,
                            )
                          }
                          placeholder="Short context under the big number"
                          className={`${inputBase} resize-y text-xs leading-relaxed ${borderClass(false)}`}
                        />
                      </div>
                    </div>
                  )}

                  {/* LIST / STEPS / MYTH VS FIX / CHECKLIST / STATIC A/B/C/D */}
                  {block.type === 'list' && (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor={`block-${block.id}-list-title`}
                            className="block text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            Section title <span className="font-normal text-[#64748B]">(optional)</span>
                          </label>
                          <input
                            id={`block-${block.id}-list-title`}
                            type="text"
                            value={block.title}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'list' ? { ...prev, title: e.target.value } : prev,
                              )
                            }
                            placeholder="Daily loop"
                            className={`${inputBase} h-9 text-xs ${borderClass(false)}`}
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`block-${block.id}-list-style`}
                            className="block text-[11px] font-semibold text-[#334155] mb-1"
                          >
                            Row style
                          </label>
                          <select
                            id={`block-${block.id}-list-style`}
                            value={block.style}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'list'
                                  ? { ...prev, style: e.target.value as ListStyle }
                                  : prev,
                              )
                            }
                            className={`${inputBase} h-9 px-2 text-xs ${borderClass(false)}`}
                          >
                            {LIST_STYLE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="space-y-2">
                        {block.items.map((item, rIdx) => (
                          <div
                            key={rIdx}
                            className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {(block.style === 'checklist' || block.style === 'myth-fix') && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onUpdateBlock(block.id, (prev) => {
                                        if (prev.type !== 'list') return prev;
                                        const next = prev.items.map((it, i) =>
                                          i === rIdx ? { ...it, checked: !it.checked } : it,
                                        );
                                        return { ...prev, items: next };
                                      })
                                    }
                                    aria-label={`Toggle check for row ${rIdx + 1}`}
                                    title={item.checked ? 'Checked' : 'Unchecked'}
                                    className="text-[#334155] hover:text-[#19232C] cursor-pointer shrink-0"
                                  >
                                    {item.checked ? (
                                      <CheckSquare className="w-4 h-4" aria-hidden="true" />
                                    ) : (
                                      <Square className="w-4 h-4 text-[#94A3B8]" aria-hidden="true" />
                                    )}
                                  </button>
                                )}
                                <input
                                  type="text"
                                  value={item.label ?? ''}
                                  onChange={(e) =>
                                    onUpdateBlock(block.id, (prev) => {
                                      if (prev.type !== 'list') return prev;
                                      const next = prev.items.map((it, i) =>
                                        i === rIdx ? { ...it, label: e.target.value } : it,
                                      );
                                      return { ...prev, items: next };
                                    })
                                  }
                                  placeholder={
                                    block.style === 'myth-fix'
                                      ? 'MYTH / FIX'
                                      : block.style === 'choices'
                                        ? String.fromCharCode(65 + rIdx)
                                        : String(rIdx + 1).padStart(2, '0')
                                  }
                                  aria-label={`Row ${rIdx + 1} marker label`}
                                  className="w-20 h-7 px-2 rounded border border-[#CBD5E1] bg-white font-mono text-[11px] font-bold text-[#19232C] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#19232C]"
                                />
                                <select
                                  value={item.state}
                                  aria-label={`Row ${rIdx + 1} visual state`}
                                  onChange={(e) =>
                                    onUpdateBlock(block.id, (prev) => {
                                      if (prev.type !== 'list') return prev;
                                      const next = prev.items.map((it, i) =>
                                        i === rIdx
                                          ? { ...it, state: e.target.value as ListRowState }
                                          : it,
                                      );
                                      return { ...prev, items: next };
                                    })
                                  }
                                  className="h-7 px-1.5 rounded border border-[#CBD5E1] bg-white text-[11px] font-semibold text-[#334155] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#19232C]"
                                >
                                  <option value="normal">Normal</option>
                                  <option value="emphasis">Featured</option>
                                  <option value="struck">Struck</option>
                                </select>
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={rIdx === 0}
                                  aria-label={`Move row ${rIdx + 1} up`}
                                  onClick={() =>
                                    onUpdateBlock(block.id, (prev) => {
                                      if (prev.type !== 'list' || rIdx === 0) return prev;
                                      const next = [...prev.items];
                                      [next[rIdx - 1], next[rIdx]] = [next[rIdx], next[rIdx - 1]];
                                      return { ...prev, items: next };
                                    })
                                  }
                                  className="w-6 h-6 rounded flex items-center justify-center text-[#64748B] hover:bg-white hover:text-[#19232C] disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowUp className="w-3 h-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={rIdx === block.items.length - 1}
                                  aria-label={`Move row ${rIdx + 1} down`}
                                  onClick={() =>
                                    onUpdateBlock(block.id, (prev) => {
                                      if (prev.type !== 'list' || rIdx >= prev.items.length - 1)
                                        return prev;
                                      const next = [...prev.items];
                                      [next[rIdx], next[rIdx + 1]] = [next[rIdx + 1], next[rIdx]];
                                      return { ...prev, items: next };
                                    })
                                  }
                                  className="w-6 h-6 rounded flex items-center justify-center text-[#64748B] hover:bg-white hover:text-[#19232C] disabled:opacity-30 cursor-pointer"
                                >
                                  <ArrowDown className="w-3 h-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Remove row ${rIdx + 1}`}
                                  onClick={() =>
                                    onUpdateBlock(block.id, (prev) => {
                                      if (prev.type !== 'list') return prev;
                                      return {
                                        ...prev,
                                        items: prev.items.filter((_, i) => i !== rIdx),
                                      };
                                    })
                                  }
                                  className="w-6 h-6 rounded flex items-center justify-center text-[#64748B] hover:bg-[#FFF0EE] hover:text-[#B42318] cursor-pointer"
                                >
                                  <X className="w-3 h-3" aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            <input
                              type="text"
                              value={item.text}
                              aria-label={`Row ${rIdx + 1} text`}
                              onChange={(e) =>
                                onUpdateBlock(block.id, (prev) => {
                                  if (prev.type !== 'list') return prev;
                                  const next = prev.items.map((it, i) =>
                                    i === rIdx ? { ...it, text: e.target.value } : it,
                                  );
                                  return { ...prev, items: next };
                                })
                              }
                              placeholder="Row headline or step"
                              className={`${inputBase} h-8 text-xs font-semibold border-[#CBD5E1]`}
                            />
                            <input
                              type="text"
                              value={item.note ?? ''}
                              aria-label={`Row ${rIdx + 1} note`}
                              onChange={(e) =>
                                onUpdateBlock(block.id, (prev) => {
                                  if (prev.type !== 'list') return prev;
                                  const next = prev.items.map((it, i) =>
                                    i === rIdx ? { ...it, note: e.target.value } : it,
                                  );
                                  return { ...prev, items: next };
                                })
                              }
                              placeholder="Optional supporting line"
                              className={`${inputBase} h-8 text-xs border-[#CBD5E1]`}
                            />
                          </div>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateBlock(block.id, (prev) =>
                            prev.type === 'list'
                              ? {
                                  ...prev,
                                  items: [
                                    ...prev.items,
                                    { text: '', note: '', state: 'normal', label: '' },
                                  ],
                                }
                              : prev,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-[#19232C] bg-[#F1F5F9] hover:bg-[#E2E8F0] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add row</span>
                      </button>
                    </div>
                  )}

                  {/* CODE / DIFF / FACT CHECK */}
                  {block.type === 'code' && (
                    <div className="space-y-2.5">
                      <div>
                        <label
                          htmlFor={`block-${block.id}-code-title`}
                          className="block text-[11px] font-semibold text-[#334155] mb-1"
                        >
                          Panel header <span className="font-normal text-[#64748B]">(optional)</span>
                        </label>
                        <input
                          id={`block-${block.id}-code-title`}
                          type="text"
                          value={block.title}
                          onChange={(e) =>
                            onUpdateBlock(block.id, (prev) =>
                              prev.type === 'code' ? { ...prev, title: e.target.value } : prev,
                            )
                          }
                          placeholder="grading-summary.log"
                          className={`${inputBase} h-9 font-mono text-xs ${borderClass(false)}`}
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <div>
                          <label
                            htmlFor={`block-${block.id}-lbl-neutral`}
                            className="block text-[10px] font-mono font-semibold text-[#526273] mb-0.5"
                          >
                            · Neutral label
                          </label>
                          <input
                            id={`block-${block.id}-lbl-neutral`}
                            type="text"
                            value={block.groupNeutralLabel ?? ''}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'code'
                                  ? { ...prev, groupNeutralLabel: e.target.value }
                                  : prev,
                              )
                            }
                            placeholder="Context"
                            className={`${inputBase} h-8 px-2 text-[11px] border-[#CBD5E1]`}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`block-${block.id}-lbl-minus`}
                            className="block text-[10px] font-mono font-semibold text-[#9F1239] mb-0.5"
                          >
                            − Minus label
                          </label>
                          <input
                            id={`block-${block.id}-lbl-minus`}
                            type="text"
                            value={block.groupMinusLabel ?? ''}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'code'
                                  ? { ...prev, groupMinusLabel: e.target.value }
                                  : prev,
                              )
                            }
                            placeholder="Before"
                            className={`${inputBase} h-8 px-2 text-[11px] border-[#CBD5E1]`}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`block-${block.id}-lbl-plus`}
                            className="block text-[10px] font-mono font-semibold text-[#0F766E] mb-0.5"
                          >
                            + Plus label
                          </label>
                          <input
                            id={`block-${block.id}-lbl-plus`}
                            type="text"
                            value={block.groupPlusLabel ?? ''}
                            onChange={(e) =>
                              onUpdateBlock(block.id, (prev) =>
                                prev.type === 'code'
                                  ? { ...prev, groupPlusLabel: e.target.value }
                                  : prev,
                              )
                            }
                            placeholder="After"
                            className={`${inputBase} h-8 px-2 text-[11px] border-[#CBD5E1]`}
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {block.lines.map((ln, lIdx) => (
                          <div key={lIdx} className="flex items-center gap-1.5">
                            <div className="flex items-center rounded border border-[#CBD5E1] overflow-hidden shrink-0">
                              {CODE_KIND_OPTIONS.map((kOpt) => {
                                const active = ln.kind === kOpt.value;
                                return (
                                  <button
                                    key={kOpt.value}
                                    type="button"
                                    title={kOpt.title}
                                    aria-label={`Line ${lIdx + 1}: ${kOpt.title}`}
                                    aria-pressed={active}
                                    onClick={() =>
                                      onUpdateBlock(block.id, (prev) => {
                                        if (prev.type !== 'code') return prev;
                                        const next = prev.lines.map((item, i) =>
                                          i === lIdx ? { ...item, kind: kOpt.value } : item,
                                        );
                                        return { ...prev, lines: next };
                                      })
                                    }
                                    className={`w-6 h-8 font-mono text-xs font-bold transition-colors cursor-pointer ${
                                      active
                                        ? kOpt.value === 'minus'
                                          ? 'bg-[#FFE4E6] text-[#9F1239]'
                                          : kOpt.value === 'plus'
                                            ? 'bg-[#CCFBF1] text-[#0F766E]'
                                            : 'bg-[#19232C] text-white'
                                        : 'bg-white text-[#64748B] hover:bg-[#F1F5F9]'
                                    }`}
                                  >
                                    {kOpt.symbol}
                                  </button>
                                );
                              })}
                            </div>
                            <input
                              type="text"
                              value={ln.text}
                              aria-label={`Code line ${lIdx + 1}`}
                              onChange={(e) =>
                                onUpdateBlock(block.id, (prev) => {
                                  if (prev.type !== 'code') return prev;
                                  const next = prev.lines.map((item, i) =>
                                    i === lIdx ? { ...item, text: e.target.value } : item,
                                  );
                                  return { ...prev, lines: next };
                                })
                              }
                              placeholder="Enter line"
                              className={`${inputBase} h-8 px-2 font-mono text-[11px] border-[#CBD5E1]`}
                            />
                            <button
                              type="button"
                              aria-label={`Remove line ${lIdx + 1}`}
                              onClick={() =>
                                onUpdateBlock(block.id, (prev) => {
                                  if (prev.type !== 'code') return prev;
                                  return {
                                    ...prev,
                                    lines: prev.lines.filter((_, i) => i !== lIdx),
                                  };
                                })
                              }
                              className="w-8 h-8 shrink-0 rounded border border-[#CBD5E1] flex items-center justify-center text-[#64748B] hover:border-[#B42318] hover:text-[#B42318] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateBlock(block.id, (prev) =>
                            prev.type === 'code'
                              ? { ...prev, lines: [...prev.lines, { kind: 'neutral', text: '' }] }
                              : prev,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-[#19232C] bg-[#F1F5F9] hover:bg-[#E2E8F0] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Add line</span>
                      </button>

                      <div>
                        <label
                          htmlFor={`block-${block.id}-conclusion`}
                          className="block text-[11px] font-semibold text-[#334155] mb-1"
                        >
                          Short conclusion <span className="font-normal text-[#64748B]">(optional)</span>
                        </label>
                        <textarea
                          id={`block-${block.id}-conclusion`}
                          rows={2}
                          value={block.conclusion ?? ''}
                          onChange={(e) =>
                            onUpdateBlock(block.id, (prev) =>
                              prev.type === 'code'
                                ? { ...prev, conclusion: e.target.value }
                                : prev,
                            )
                          }
                          placeholder="State the takeaway clearly without overclaiming"
                          className={`${inputBase} resize-y text-xs leading-relaxed border-[#CBD5E1]`}
                        />
                      </div>
                    </div>
                  )}

                  {/* CHART (horizontal bars, vertical bars, line, histogram) */}
                  {block.type === 'bars' && (
                    <ChartBlockEditor
                      block={block}
                      accentHex={accentHex}
                      inputBase={inputBase}
                      onUpdate={(updater) =>
                        onUpdateBlock(block.id, (prev) =>
                          prev.type === 'bars' ? updater(prev) : prev,
                        )
                      }
                    />
                  )}

                  {/* IMAGE / MEME */}
                  {block.type === 'image' && (
                    <ImageBlockEditor
                      block={block}
                      imageRecord={block.imageId ? images.get(block.imageId) : undefined}
                      inputBase={inputBase}
                      onUploadImage={onUploadImage}
                      onRemoveImage={onRemoveImage}
                      onUpdate={(updater) =>
                        onUpdateBlock(block.id, (prev) =>
                          prev.type === 'image' ? updater(prev) : prev,
                        )
                      }
                    />
                  )}

                  {bIssues.map((issue, iIdx) => (
                    <p
                      key={iIdx}
                      className="flex items-center gap-1.5 text-xs font-medium text-[#B42318]"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{issue.message}</span>
                    </p>
                  ))}
                </article>
              );
            })}
          </div>
        )}

        {/* Add block controls */}
        <div className="pt-1">
          <span className="block text-[11px] font-semibold text-[#526273] mb-2">
            Add block
          </span>
          <div className="flex flex-wrap gap-1.5">
            {ADD_BLOCK_OPTIONS.map((opt) => (
              <button
                key={opt.type}
                type="button"
                onClick={() => onAddBlock(opt.type)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold border border-[#CBD5E1] bg-white text-[#19232C] hover:border-[#19232C] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <hr className="border-[#E2E8F0]" />

      {/* Optional Footer Notes */}
      <section aria-labelledby="section-footer-notes" className="space-y-3">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="section-footer-notes" className="text-sm font-bold tracking-tight text-[#19232C]">
            Footer notes
          </h2>
          <span className="text-[11px] text-[#64748B]">Leave blank to hide</span>
        </div>

        <div>
          <label htmlFor="field-takeaway" className="block text-xs font-semibold text-[#334155] mb-1">
            Takeaway <span className="font-normal text-[#64748B]">(optional)</span>
          </label>
          <textarea
            id="field-takeaway"
            rows={2}
            value={state.takeaway ?? ''}
            onChange={(e) => onMetaChange({ takeaway: e.target.value })}
            placeholder="One crisp takeaway line"
            className={`${inputBase} resize-y text-xs leading-relaxed ${borderClass(Boolean(takeawayIssue))}`}
          />
          {takeawayIssue && (
            <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#B42318]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{takeawayIssue.message}</span>
            </p>
          )}
        </div>

        <div>
          <label htmlFor="field-question" className="block text-xs font-semibold text-[#334155] mb-1">
            Question prompt <span className="font-normal text-[#64748B]">(optional)</span>
          </label>
          <input
            id="field-question"
            type="text"
            value={state.question ?? ''}
            onChange={(e) => onMetaChange({ question: e.target.value })}
            placeholder="Invite replies without adding blank space"
            className={`${inputBase} h-9 text-xs ${borderClass(Boolean(questionIssue))}`}
          />
          {questionIssue && (
            <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#B42318]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{questionIssue.message}</span>
            </p>
          )}
        </div>

        <div>
          <label htmlFor="field-source" className="block text-xs font-semibold text-[#334155] mb-1">
            Source <span className="font-normal text-[#64748B]">(optional)</span>
          </label>
          <input
            id="field-source"
            type="text"
            value={state.source}
            onChange={(e) => onMetaChange({ source: e.target.value })}
            placeholder="Docs or benchmark reference"
            className={`${inputBase} h-9 text-xs ${borderClass(Boolean(sourceIssue))}`}
          />
          {sourceIssue && (
            <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#B42318]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{sourceIssue.message}</span>
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
