import type { ThemeId, ThemePalette } from './types';

export const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const ACCENT_SWATCHES: Array<{ hex: string; label: string }> = [
  { hex: '#7DD3FC', label: 'Sky' },
  { hex: '#86EFAC', label: 'Mint' },
  { hex: '#FDE68A', label: 'Sun' },
  { hex: '#FDBA74', label: 'Apricot' },
  { hex: '#C4B5FD', label: 'Iris' },
  { hex: '#1D4ED8', label: 'Cobalt' },
];

export function isValidHex(value: string): boolean {
  return HEX_COLOR_RE.test(value.trim());
}

function hexToRgb(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function getRelativeLuminance(hex: string): number {
  if (!HEX_COLOR_RE.test(hex)) return 1;
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const n = c / 255;
    return n <= 0.03928 ? n / 12.92 : Math.pow((n + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * Blends targetHex into baseHex by ratio (0..1) and returns uppercase #RRGGBB.
 */
export function mixHex(baseHex: string, targetHex: string, ratio: number): string {
  if (!HEX_COLOR_RE.test(baseHex) || !HEX_COLOR_RE.test(targetHex)) return targetHex;
  const t = Math.min(1, Math.max(0, ratio));
  const [br, bg, bb] = hexToRgb(baseHex);
  const [tr, tg, tb] = hexToRgb(targetHex);
  const r = Math.round(br + (tr - br) * t);
  const g = Math.round(bg + (tg - bg) * t);
  const b = Math.round(bb + (tb - bb) * t);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

/**
 * Returns WCAG-high-contrast text color (#19232C charcoal or #FFFFFF white)
 * for any 6-digit hex accent background.
 */
export function getReadableTextOnAccent(hex: string): string {
  if (!HEX_COLOR_RE.test(hex)) return '#19232C';
  const luminance = getRelativeLuminance(hex);
  // Bright colors (like #7DD3FC sky blue, luminance ~0.58) get crisp dark charcoal text
  return luminance > 0.36 ? '#19232C' : '#FFFFFF';
}

export const THEMES: Record<ThemeId, ThemePalette> = {
  sky: {
    id: 'sky',
    label: 'Sky Paper',
    swatchBg: '#F8FAFC',
    swatchAccent: '#7DD3FC',
    swatchInk: '#19232C',
    canvasBg: '#F8FAFC',
    gridMinor: '#DFE8F0',
    gridMinorOpacity: 1,
    gridMajor: '#DFE8F0',
    gridMajorOpacity: 1,
    frameStroke: '#CBD5E1',
    cornerTick: '#19232C',
    divider: '#CBD5E1',
    inkPrimary: '#19232C',
    inkSecondary: '#334155',
    inkMuted: '#64748B',
    accent: '#7DD3FC',
    accentContrast: '#19232C',
    accentSoft: '#E0F2FE',
    accentSoftStroke: '#7DD3FC',
    surface: '#F8FAFC',
    surfaceBorder: '#CBD5E1',
    surfaceShadow: 'none',
    cardTopRule: '#19232C',
    cardLabelInk: '#475569',
    cardBullet: '#19232C',
    tableHeaderBg: '#EDF2F7',
    tableHeaderInk: '#19232C',
    tableTitleInk: '#475569',
    tagBg: '#EDF2F7',
    tagStroke: '#CBD5E1',
    tagInk: '#334155',
    mastheadMark: '#19232C',
    monogramBg: '#19232C',
    monogramInk: '#F8FAFC',
    explanationBorder: '#BAE6FD',
  },
  paper: {
    id: 'paper',
    label: 'Warm Paper',
    swatchBg: '#F6F2E9',
    swatchAccent: '#1D4ED8',
    swatchInk: '#13233E',
    canvasBg: '#F6F2E9',
    gridMinor: '#13233E',
    gridMinorOpacity: 0.065,
    gridMajor: '#13233E',
    gridMajorOpacity: 0.125,
    frameStroke: '#C9C2B3',
    cornerTick: '#1D4ED8',
    divider: '#D2CBBC',
    inkPrimary: '#111E36',
    inkSecondary: '#2C3E5C',
    inkMuted: '#53627A',
    accent: '#1D4ED8',
    accentContrast: '#FFFFFF',
    accentSoft: '#EBF1FF',
    accentSoftStroke: '#1D4ED8',
    surface: '#FFFDF8',
    surfaceBorder: '#C7D0DF',
    surfaceShadow: '#DCE2EC',
    cardTopRule: '#1D4ED8',
    cardLabelInk: '#1D4ED8',
    cardBullet: '#1D4ED8',
    tableHeaderBg: '#EBF1FF',
    tableHeaderInk: '#111E36',
    tableTitleInk: '#1D4ED8',
    tagBg: '#EBF1FF',
    tagStroke: '#B9CCF8',
    tagInk: '#1D4ED8',
    mastheadMark: '#1D4ED8',
    monogramBg: '#1D4ED8',
    monogramInk: '#FFFFFF',
    explanationBorder: '#B9CCF8',
  },
  blueprint: {
    id: 'blueprint',
    label: 'Navy Blueprint',
    swatchBg: '#0E203B',
    swatchAccent: '#60A5FA',
    swatchInk: '#F4F1E8',
    canvasBg: '#0E203B',
    gridMinor: '#93C5FD',
    gridMinorOpacity: 0.085,
    gridMajor: '#93C5FD',
    gridMajorOpacity: 0.17,
    frameStroke: '#2E4A73',
    cornerTick: '#60A5FA',
    divider: '#2B456B',
    inkPrimary: '#F4F1E8',
    inkSecondary: '#D5E2F5',
    inkMuted: '#9FB6D4',
    accent: '#60A5FA',
    accentContrast: '#0A1628',
    accentSoft: '#163560',
    accentSoftStroke: '#60A5FA',
    surface: '#142A4B',
    surfaceBorder: '#355685',
    surfaceShadow: '#081427',
    cardTopRule: '#60A5FA',
    cardLabelInk: '#60A5FA',
    cardBullet: '#60A5FA',
    tableHeaderBg: '#163560',
    tableHeaderInk: '#F4F1E8',
    tableTitleInk: '#93C5FD',
    tagBg: '#163560',
    tagStroke: '#3B649B',
    tagInk: '#93C5FD',
    mastheadMark: '#60A5FA',
    monogramBg: '#60A5FA',
    monogramInk: '#0A1628',
    explanationBorder: '#4A82C9',
  },
  vellum: {
    id: 'vellum',
    label: 'Studio Vellum',
    swatchBg: '#F9FAFB',
    swatchAccent: '#1E40AF',
    swatchInk: '#0F172A',
    canvasBg: '#F9FAFB',
    gridMinor: '#1E293B',
    gridMinorOpacity: 0.055,
    gridMajor: '#1E293B',
    gridMajorOpacity: 0.11,
    frameStroke: '#CBD5E1',
    cornerTick: '#1E40AF',
    divider: '#D6DEE8',
    inkPrimary: '#0F172A',
    inkSecondary: '#334155',
    inkMuted: '#526074',
    accent: '#1E40AF',
    accentContrast: '#FFFFFF',
    accentSoft: '#EEF2FF',
    accentSoftStroke: '#1E40AF',
    surface: '#FFFFFF',
    surfaceBorder: '#CBD5E1',
    surfaceShadow: '#E2E8F0',
    cardTopRule: '#1E40AF',
    cardLabelInk: '#1E40AF',
    cardBullet: '#1E40AF',
    tableHeaderBg: '#EEF2FF',
    tableHeaderInk: '#0F172A',
    tableTitleInk: '#1E40AF',
    tagBg: '#EEF2FF',
    tagStroke: '#C7D2FE',
    tagInk: '#1E40AF',
    mastheadMark: '#1E40AF',
    monogramBg: '#1E40AF',
    monogramInk: '#FFFFFF',
    explanationBorder: '#C7D2FE',
  },
};

export const THEME_LIST: ThemePalette[] = [
  THEMES.sky,
  THEMES.paper,
  THEMES.blueprint,
  THEMES.vellum,
];

/**
 * Resolves a theme palette with an optional user-selected custom accent hex.
 * Preserves quiet chrome on Sky Paper so the accent draws attention to one focal point.
 */
export function resolveThemePalette(
  themeId: ThemeId,
  accentOverride?: string,
): ThemePalette {
  const base = THEMES[themeId] ?? THEMES.sky;
  if (!accentOverride || !isValidHex(accentOverride)) {
    return base;
  }
  const normalized = accentOverride.trim().toUpperCase();
  const contrast = getReadableTextOnAccent(normalized);
  const isDark = getRelativeLuminance(base.canvasBg) < 0.25;
  const softTint = mixHex(base.canvasBg, normalized, isDark ? 0.26 : 0.2);
  const softBorder = mixHex(base.canvasBg, normalized, isDark ? 0.5 : 0.45);

  if (base.id === 'sky') {
    return {
      ...base,
      accent: normalized,
      accentContrast: contrast,
      accentSoft: softTint,
      accentSoftStroke: normalized,
      explanationBorder: softBorder,
    };
  }

  // Ensure inline accent labels (card labels, table titles, tags) stay readable on the canvas
  const readableInk =
    getContrastRatio(normalized, base.canvasBg) >= 3.2
      ? normalized
      : base.inkPrimary;

  return {
    ...base,
    accent: normalized,
    accentContrast: contrast,
    accentSoft: softTint,
    accentSoftStroke: normalized,
    cornerTick: readableInk,
    cardTopRule: normalized,
    cardLabelInk: readableInk,
    cardBullet: normalized,
    tableTitleInk: readableInk,
    tagBg: mixHex(base.canvasBg, normalized, isDark ? 0.2 : 0.14),
    tagStroke: mixHex(base.canvasBg, normalized, isDark ? 0.45 : 0.35),
    tagInk: readableInk,
    mastheadMark: normalized,
    monogramBg: normalized,
    monogramInk: contrast,
    explanationBorder: softBorder,
  };
}
