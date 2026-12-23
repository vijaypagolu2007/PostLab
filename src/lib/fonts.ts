import { getCustomFontId, isCustomFontId, type CustomFontRecord } from './customFonts';
import type {
  BodyFontId,
  BuiltInBodyFontId,
  BuiltInHeadlineFontId,
  HeadlineFontId,
} from './types';

export const DEFAULT_HEADLINE_FONT: BuiltInHeadlineFontId = 'manrope';
export const DEFAULT_BODY_FONT: BuiltInBodyFontId = 'source-sans-3';

export interface HeadlineFontOption {
  id: HeadlineFontId;
  label: string;
  hint: string;
  cssName: string;
  stack: string;
  weight: number;
  boldWeight: number;
  isSerif: boolean;
  isCustom?: boolean;
}

export interface BodyFontOption {
  id: BodyFontId;
  label: string;
  hint: string;
  cssName: string;
  stack: string;
  isSerif: boolean;
  isCustom?: boolean;
}

export const HEADLINE_FONT_OPTIONS: readonly HeadlineFontOption[] = [
  {
    id: 'manrope',
    label: 'Manrope',
    hint: 'Default geometric sans',
    cssName: 'Manrope',
    stack: '"Manrope", "Liberation Sans", Arial, sans-serif',
    weight: 800,
    boldWeight: 700,
    isSerif: false,
  },
  {
    id: 'inter',
    label: 'Inter',
    hint: 'Clean neutral sans',
    cssName: 'Inter',
    stack: '"Inter", "Liberation Sans", Arial, sans-serif',
    weight: 800,
    boldWeight: 700,
    isSerif: false,
  },
  {
    id: 'dm-sans',
    label: 'DM Sans',
    hint: 'Friendly editorial sans',
    cssName: 'DM Sans',
    stack: '"DM Sans", "Liberation Sans", Arial, sans-serif',
    weight: 800,
    boldWeight: 700,
    isSerif: false,
  },
  {
    id: 'source-serif-4',
    label: 'Source Serif 4',
    hint: 'Classic editorial serif',
    cssName: 'Source Serif 4',
    stack: '"Source Serif 4", Georgia, "Times New Roman", serif',
    weight: 700,
    boldWeight: 700,
    isSerif: true,
  },
] as const;

export const BODY_FONT_OPTIONS: readonly BodyFontOption[] = [
  {
    id: 'source-sans-3',
    label: 'Source Sans 3',
    hint: 'Default readable sans',
    cssName: 'Source Sans 3',
    stack: '"Source Sans 3", "Liberation Sans", Arial, sans-serif',
    isSerif: false,
  },
  {
    id: 'inter',
    label: 'Inter',
    hint: 'Crisp modern sans',
    cssName: 'Inter',
    stack: '"Inter", "Liberation Sans", Arial, sans-serif',
    isSerif: false,
  },
  {
    id: 'dm-sans',
    label: 'DM Sans',
    hint: 'Soft geometric sans',
    cssName: 'DM Sans',
    stack: '"DM Sans", "Liberation Sans", Arial, sans-serif',
    isSerif: false,
  },
  {
    id: 'source-serif-4',
    label: 'Source Serif 4',
    hint: 'Warm editorial serif',
    cssName: 'Source Serif 4',
    stack: '"Source Serif 4", Georgia, "Times New Roman", serif',
    isSerif: true,
  },
] as const;

const HEADLINE_FONT_MAP = new Map<HeadlineFontId, HeadlineFontOption>(
  HEADLINE_FONT_OPTIONS.map((opt) => [opt.id, opt]),
);
const BODY_FONT_MAP = new Map<BodyFontId, BodyFontOption>(
  BODY_FONT_OPTIONS.map((opt) => [opt.id, opt]),
);

function findCustomFont(
  id: string | undefined,
  customFonts?: CustomFontRecord[],
): CustomFontRecord | undefined {
  if (!id || !customFonts || !isCustomFontId(id)) return undefined;
  return customFonts.find((rec) => getCustomFontId(rec) === id);
}

export function buildCustomFontStack(record: CustomFontRecord): string {
  return `"${record.familyName}", "Liberation Sans", Arial, sans-serif`;
}

export function isHeadlineFontId(value: unknown): value is HeadlineFontId {
  return (
    typeof value === 'string' &&
    (HEADLINE_FONT_MAP.has(value as HeadlineFontId) || isCustomFontId(value))
  );
}

export function isBodyFontId(value: unknown): value is BodyFontId {
  return (
    typeof value === 'string' &&
    (BODY_FONT_MAP.has(value as BodyFontId) || isCustomFontId(value))
  );
}

export function resolveHeadlineFont(
  id?: HeadlineFontId,
  customFonts?: CustomFontRecord[],
): HeadlineFontOption {
  const custom = findCustomFont(id, customFonts);
  if (custom) {
    return {
      id: getCustomFontId(custom),
      label: custom.label,
      hint: `Uploaded ${custom.format.toUpperCase()}`,
      cssName: custom.familyName,
      stack: buildCustomFontStack(custom),
      weight: 800,
      boldWeight: 700,
      isSerif: false,
      isCustom: true,
    };
  }
  if (id && HEADLINE_FONT_MAP.has(id)) {
    return HEADLINE_FONT_MAP.get(id)!;
  }
  return HEADLINE_FONT_MAP.get(DEFAULT_HEADLINE_FONT)!;
}

export function resolveBodyFont(
  id?: BodyFontId,
  customFonts?: CustomFontRecord[],
): BodyFontOption {
  const custom = findCustomFont(id, customFonts);
  if (custom) {
    return {
      id: getCustomFontId(custom),
      label: custom.label,
      hint: `Uploaded ${custom.format.toUpperCase()}`,
      cssName: custom.familyName,
      stack: buildCustomFontStack(custom),
      isSerif: false,
      isCustom: true,
    };
  }
  if (id && BODY_FONT_MAP.has(id)) {
    return BODY_FONT_MAP.get(id)!;
  }
  return BODY_FONT_MAP.get(DEFAULT_BODY_FONT)!;
}

export interface FontContext {
  headlineId: HeadlineFontId;
  headlineStack: string;
  headlineWeight: number;
  headlineBoldWeight: number;
  headlineIsSerif: boolean;
  bodyId: BodyFontId;
  bodyStack: string;
  bodyIsSerif: boolean;
}

export function resolveFontContext(
  headlineFont?: HeadlineFontId,
  bodyFont?: BodyFontId,
  customFonts?: CustomFontRecord[],
): FontContext {
  const headline = resolveHeadlineFont(headlineFont, customFonts);
  const body = resolveBodyFont(bodyFont, customFonts);
  return {
    headlineId: headline.id,
    headlineStack: headline.stack,
    headlineWeight: headline.weight,
    headlineBoldWeight: headline.boldWeight,
    headlineIsSerif: headline.isSerif,
    bodyId: body.id,
    bodyStack: body.stack,
    bodyIsSerif: body.isSerif,
  };
}

export function getFontSpecStrings(
  headlineFont?: HeadlineFontId,
  bodyFont?: BodyFontId,
  customFonts?: CustomFontRecord[],
): string[] {
  const headline = resolveHeadlineFont(headlineFont, customFonts);
  const body = resolveBodyFont(bodyFont, customFonts);
  return [
    `${headline.boldWeight} 32px "${headline.cssName}"`,
    `${headline.weight} 62px "${headline.cssName}"`,
    `400 28px "${body.cssName}"`,
    `500 38px "${body.cssName}"`,
    `600 24px "${body.cssName}"`,
    `700 22px "${body.cssName}"`,
    '500 24px "JetBrains Mono"',
    '600 26px "JetBrains Mono"',
    '700 18px "JetBrains Mono"',
  ];
}
