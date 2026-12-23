import {
  registerCustomFontFace,
  type CustomFontRecord,
} from './customFonts';
import {
  DEFAULT_BODY_FONT,
  DEFAULT_HEADLINE_FONT,
  getFontSpecStrings,
  resolveBodyFont,
  resolveHeadlineFont,
} from './fonts';
import type { MeasureOptions, TextMeasurer } from './textWrap';
import type { BodyFontId, HeadlineFontId, LayoutDocument } from './types';

export const ARTBOARD_FONT_SPECS = getFontSpecStrings(
  DEFAULT_HEADLINE_FONT,
  DEFAULT_BODY_FONT,
);

export function buildCanvasFontString(
  fontFamily: string,
  fontSize: number,
  fontWeight: number,
): string {
  return `${fontWeight} ${fontSize}px ${fontFamily}`;
}

export function pickMeasureFont(
  options: MeasureOptions,
  headlineFont?: HeadlineFontId,
  bodyFont?: BodyFontId,
  customFonts?: CustomFontRecord[],
): {
  family: string;
  weight: number;
} {
  if (options.mono) {
    return {
      family: '"JetBrains Mono", "Liberation Mono", Menlo, Consolas, monospace',
      weight: options.weight ?? (options.bold ? 700 : 500),
    };
  }
  if (options.display) {
    const hl = resolveHeadlineFont(headlineFont, customFonts);
    return {
      family: options.fontFamily ?? hl.stack,
      weight: options.weight ?? (options.bold ? hl.weight : hl.boldWeight),
    };
  }
  const body = resolveBodyFont(bodyFont, customFonts);
  return {
    family: options.fontFamily ?? body.stack,
    weight: options.weight ?? (options.bold ? 700 : 400),
  };
}

const loadedFontCache = new Map<string, Promise<boolean>>();

async function loadFontSpecs(specs: string[]): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts) {
    return false;
  }
  const key = specs.join('|');
  const existing = loadedFontCache.get(key);
  if (existing) return existing;

  const promise = (async () => {
    try {
      await Promise.all(
        specs.map((spec) =>
          document.fonts.load(spec).catch(() => []),
        ),
      );
      await document.fonts.ready;
      return specs.every((spec) => document.fonts.check(spec));
    } catch {
      return false;
    }
  })();

  loadedFontCache.set(key, promise);
  return promise;
}

/**
 * Ensures bundled @fontsource fonts and any selected custom fonts (plus
 * JetBrains Mono) are loaded into document.fonts before measuring or PNG export.
 */
export async function ensureArtboardFontsLoaded(
  headlineFont?: HeadlineFontId,
  bodyFont?: BodyFontId,
  customFonts?: CustomFontRecord[],
): Promise<boolean> {
  if (customFonts && customFonts.length > 0) {
    await Promise.all(customFonts.map((rec) => registerCustomFontFace(rec)));
  }
  const specs = getFontSpecStrings(headlineFont, bodyFont, customFonts);
  return loadFontSpecs(specs);
}

/**
 * Ensures every font family/weight/size referenced by a LayoutDocument is loaded
 * before rendering to Canvas 2D for PNG export.
 */
export async function ensureDocumentFontsLoaded(
  doc: LayoutDocument,
  customFonts?: CustomFontRecord[],
): Promise<boolean> {
  if (customFonts && customFonts.length > 0) {
    await Promise.all(customFonts.map((rec) => registerCustomFontFace(rec)));
  }
  const specSet = new Set<string>();
  for (const p of doc.primitives) {
    if (p.kind !== 'text') continue;
    const primaryFamily = p.fontFamily.split(',')[0]?.trim();
    if (!primaryFamily) continue;
    const baseWeight = p.fontWeight ?? 400;
    specSet.add(`${baseWeight} ${p.fontSize}px ${primaryFamily}`);
    if (p.runs) {
      for (const run of p.runs) {
        if (run.fontWeight) {
          specSet.add(`${run.fontWeight} ${p.fontSize}px ${primaryFamily}`);
        }
      }
    }
  }
  if (specSet.size === 0) return ensureArtboardFontsLoaded(undefined, undefined, customFonts);
  return loadFontSpecs(Array.from(specSet));
}

/**
 * Creates a browser Canvas 2D text measurer using the exact same fonts
 * and letter spacing used by the preview SVG and exported PNG.
 */
export function createCanvasMeasurer(
  headlineFont?: HeadlineFontId,
  bodyFont?: BodyFontId,
  customFonts?: CustomFontRecord[],
): TextMeasurer | undefined {
  if (typeof document === 'undefined') {
    return undefined;
  }
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return undefined;
  }

  return (text: string, fontSize: number, options: MeasureOptions = {}): number => {
    if (!text) return 0;
    const { family, weight } = pickMeasureFont(options, headlineFont, bodyFont, customFonts);
    ctx.font = buildCanvasFontString(family, fontSize, weight);
    const letterSpacing = options.letterSpacing ?? 0;
    const baseWidth = ctx.measureText(text).width;
    const spacingWidth =
      letterSpacing !== 0 && text.length > 1 ? (text.length - 1) * letterSpacing : 0;
    return baseWidth + spacingWidth;
  };
}
