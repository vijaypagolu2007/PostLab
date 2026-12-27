import { getFontCssFormat, type CustomFontRecord } from './customFonts';
import type { LayoutDocument } from './types';

const dataUrlCache = new Map<string, Promise<string | null>>();

function unquoteFontFamily(raw: string): string {
  return raw.trim().replace(/^["']|["']$/g, '').trim();
}

function isLatinUnicodeRange(range: string): boolean {
  const normalized = range.trim().toUpperCase();
  if (!normalized) return true;
  // Chromium normalizes U+0000-00FF to U+0-FF; accept both and skip cyrillic/greek/vietnamese
  return normalized.includes('U+0-FF') || normalized.includes('U+0000-00FF');
}

function extractWoff2Url(srcValue: string): string | null {
  const re = /url\(\s*["']?([^"')]+?\.woff2(?:\?[^"')]*)?)["']?\s*\)/gi;
  const match = re.exec(srcValue);
  return match ? match[1] : null;
}

async function fetchAsBase64DataUrl(url: string): Promise<string | null> {
  const existing = dataUrlCache.get(url);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const response = await fetch(url, { credentials: 'same-origin' });
      if (!response.ok) return null;
      const buf = await response.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let binary = '';
      const chunkSize = 0x8000;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
        binary += String.fromCharCode(...sub);
      }
      return `data:font/woff2;base64,${btoa(binary)}`;
    } catch {
      return null;
    }
  })();

  dataUrlCache.set(url, promise);
  const result = await promise;
  if (!result) dataUrlCache.delete(url);
  return result;
}

function collectUsedFontKeys(doc: LayoutDocument): Map<string, Set<string>> {
  const used = new Map<string, Set<string>>();
  const add = (familyRaw: string, weightNum: number | undefined) => {
    const family = unquoteFontFamily(familyRaw.split(',')[0] ?? '');
    if (!family) return;
    const weight = String(weightNum ?? 400);
    let set = used.get(family);
    if (!set) {
      set = new Set<string>();
      used.set(family, set);
    }
    set.add(weight);
  };

  for (const p of doc.primitives) {
    if (p.kind !== 'text') continue;
    add(p.fontFamily, p.fontWeight);
    if (p.runs) {
      for (const run of p.runs) {
        if (run.fontWeight) {
          add(p.fontFamily, run.fontWeight);
        }
      }
    }
  }
  return used;
}

/**
 * Pure helper that builds embedded @font-face rules for any uploaded custom
 * fonts referenced by the LayoutDocument. Emits explicit rules for each used
 * weight so standalone SVG viewers render identically without substitution.
 */
export function buildCustomEmbeddedFontCss(
  doc: LayoutDocument,
  customFonts?: CustomFontRecord[],
): string {
  if (!customFonts || customFonts.length === 0) return '';
  const used = collectUsedFontKeys(doc);
  if (used.size === 0) return '';

  const customByFamily = new Map<string, CustomFontRecord>(
    customFonts.map((rec) => [rec.familyName, rec]),
  );

  const rules: string[] = [];
  for (const [family, weights] of used.entries()) {
    const record = customByFamily.get(family);
    if (!record) continue;
    const cssFormat = getFontCssFormat(record.format);
    const sortedWeights = Array.from(weights).sort((a, b) => Number(a) - Number(b));
    for (const weight of sortedWeights) {
      rules.push(
        `@font-face{font-family:"${record.familyName}";font-style:normal;font-weight:${weight};src:url("${record.dataUrl}") format("${cssFormat}");}`,
      );
    }
  }
  return rules.join('');
}

/**
 * Builds self-contained @font-face CSS (base64 data URIs) for every bundled
 * font and uploaded custom font family/weight used in the LayoutDocument.
 * Zero external URLs, zero network dependencies once downloaded.
 */
export async function buildEmbeddedFontCss(
  doc: LayoutDocument,
  customFonts?: CustomFontRecord[],
): Promise<string> {
  const customCss = buildCustomEmbeddedFontCss(doc, customFonts);
  if (typeof document === 'undefined' || !document.styleSheets) {
    return customCss;
  }

  const used = collectUsedFontKeys(doc);
  if (used.size === 0) return customCss;

  const customFamilies = new Set((customFonts ?? []).map((rec) => rec.familyName));
  const jobs: Array<{ family: string; weight: string; url: string }> = [];
  const seen = new Set<string>();

  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const family = unquoteFontFamily(rule.style.getPropertyValue('font-family'));
      if (customFamilies.has(family)) continue;
      const weight = rule.style.getPropertyValue('font-weight').trim() || '400';
      const fontStyle = rule.style.getPropertyValue('font-style').trim() || 'normal';
      if (fontStyle !== 'normal') continue;

      const wantedWeights = used.get(family);
      if (!wantedWeights || !wantedWeights.has(weight)) continue;

      const unicodeRange = rule.style.getPropertyValue('unicode-range');
      if (!isLatinUnicodeRange(unicodeRange)) continue;

      const key = `${family}|${weight}`;
      if (seen.has(key)) continue;

      const rawUrl = extractWoff2Url(rule.style.getPropertyValue('src'));
      if (!rawUrl) continue;

      const absoluteUrl = new URL(rawUrl, sheet.href || window.location.href).href;
      seen.add(key);
      jobs.push({ family, weight, url: absoluteUrl });
    }
  }

  const entries =
    jobs.length === 0
      ? []
      : await Promise.all(
          jobs.map(async (job) => {
            const dataUrl = await fetchAsBase64DataUrl(job.url);
            if (!dataUrl) throw new Error('Could not embed a font. Retry SVG or download PNG.');
            return `@font-face{font-family:"${job.family}";font-style:normal;font-weight:${job.weight};src:url("${dataUrl}") format("woff2");}`;
          }),
        );

  return [customCss, ...entries].join('');
}
