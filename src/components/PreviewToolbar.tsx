import { Grid3X3, Maximize2, Minimize2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ACCENT_SWATCHES,
  isValidHex,
  THEME_LIST,
  THEMES,
} from '../lib/themes';
import type { ThemeId } from '../lib/types';

interface PreviewToolbarProps {
  showGrid: boolean;
  previewFit: boolean;
  themeId: ThemeId;
  accentColor?: string;
  hasHighlight: boolean;
  onToggleGrid: () => void;
  onToggleFit: () => void;
  onSelectTheme: (themeId: ThemeId) => void;
  onChangeAccent: (hex: string) => void;
  onResetAccent: () => void;
}

const SHORT_HEX_RE = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/;

function normalizeHexInput(raw: string, expandShort: boolean): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (expandShort) {
    const m = SHORT_HEX_RE.exec(withHash);
    if (m) {
      return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`.toUpperCase();
    }
  }
  return withHash.toUpperCase();
}

export function PreviewToolbar({
  showGrid,
  previewFit,
  themeId,
  accentColor,
  hasHighlight,
  onToggleGrid,
  onToggleFit,
  onSelectTheme,
  onChangeAccent,
  onResetAccent,
}: PreviewToolbarProps) {
  const themeDefaultAccent = THEMES[themeId].accent.toUpperCase();
  const hasExplicitAccent = Boolean(accentColor && isValidHex(accentColor));
  const effectiveAccent = (
    hasExplicitAccent ? accentColor! : themeDefaultAccent
  ).toUpperCase();
  const isCustomFromTheme = effectiveAccent !== themeDefaultAccent;

  const [hexDraft, setHexDraft] = useState<string>(effectiveAccent);

  useEffect(() => {
    setHexDraft(effectiveAccent);
  }, [effectiveAccent]);

  const normalizedDraft = normalizeHexInput(hexDraft, false);
  const isShortHex = SHORT_HEX_RE.test(normalizedDraft);
  const isInvalidDraft =
    normalizedDraft.length > 0 && !isValidHex(normalizedDraft) && !isShortHex;

  const handleHexChange = (value: string) => {
    setHexDraft(value);
    const candidate = normalizeHexInput(value, false);
    if (isValidHex(candidate)) {
      onChangeAccent(candidate);
    }
  };

  const commitHexDraft = () => {
    const candidate = normalizeHexInput(hexDraft, true);
    if (isValidHex(candidate)) {
      setHexDraft(candidate);
      onChangeAccent(candidate);
    }
  };

  const handleReset = () => {
    setHexDraft(themeDefaultAccent);
    onResetAccent();
  };

  return (
    <div className="space-y-2">
      {/* Row 1: Grid + Fit + Four Themes */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleGrid}
            aria-pressed={showGrid}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
              showGrid
                ? 'bg-white border-[#19232C]/25 text-[#19232C] hover:border-[#19232C]'
                : 'bg-transparent border-[#C5CFD9] text-[#5C6B77] hover:text-[#19232C] hover:border-[#94A3B8]'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Grid {showGrid ? 'On' : 'Off'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleFit}
            aria-pressed={previewFit}
            title={previewFit ? 'Switch to larger preview' : 'Fit whole canvas in view'}
            className={`hidden lg:inline-flex items-center gap-1.5 px-2.5 py-2 rounded-md text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
              previewFit
                ? 'bg-white border-[#19232C]/25 text-[#19232C] hover:border-[#19232C]'
                : 'bg-transparent border-[#C5CFD9] text-[#5C6B77] hover:text-[#19232C] hover:border-[#94A3B8]'
            }`}
          >
            {previewFit ? (
              <Minimize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{previewFit ? 'Fit' : '100%'}</span>
          </button>
        </div>

        <div
          role="group"
          aria-label="Artboard theme"
          className="flex flex-wrap items-center gap-1 p-1 rounded-md bg-[#D6DEE6]/80 border border-[#C6D0DA]"
        >
          {THEME_LIST.map((theme) => {
            const active = theme.id === themeId;
            return (
              <button
                key={theme.id}
                type="button"
                onClick={() => onSelectTheme(theme.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[4px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
                  active
                    ? 'bg-white text-[#19232C] shadow-xs'
                    : 'text-[#475569] hover:text-[#19232C]'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-[2px] border border-black/15 shrink-0"
                  style={{
                    background: `linear-gradient(135deg, ${theme.swatchBg} 55%, ${theme.swatchAccent} 55%)`,
                  }}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">{theme.label}</span>
                <span className="sm:hidden">{theme.label.split(' ')[0]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Row 2: Accent color picker with theme default + custom hex */}
      <div className="rounded-md bg-white/90 border border-[#CBD5E1] px-3 py-2 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-semibold text-[#34424E] whitespace-nowrap">
              Highlight accent
            </span>
            <div role="group" aria-label="Accent color presets" className="flex items-center gap-1.5">
              {ACCENT_SWATCHES.map((swatch) => {
                const active = effectiveAccent === swatch.hex.toUpperCase();
                return (
                  <button
                    key={swatch.hex}
                    type="button"
                    onClick={() => onChangeAccent(swatch.hex)}
                    aria-label={`Accent ${swatch.label} (${swatch.hex})`}
                    aria-pressed={active}
                    title={`${swatch.label} (${swatch.hex})`}
                    className={`w-6 h-6 rounded-[4px] border cursor-pointer transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
                      active
                        ? 'border-[#19232C] ring-1 ring-[#19232C] scale-105'
                        : 'border-black/15 hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="accent-color-native" className="sr-only">
              Pick custom accent color
            </label>
            <input
              id="accent-color-native"
              type="color"
              value={effectiveAccent}
              onChange={(e) => onChangeAccent(e.target.value.toUpperCase())}
              className="w-7 h-7 rounded border border-[#C8C6BE] bg-white p-0.5 cursor-pointer"
            />
            <label htmlFor="accent-color-hex" className="sr-only">
              Custom accent hex code
            </label>
            <input
              id="accent-color-hex"
              type="text"
              value={hexDraft}
              onChange={(e) => handleHexChange(e.target.value)}
              onBlur={commitHexDraft}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitHexDraft();
                }
              }}
              maxLength={9}
              spellCheck={false}
              placeholder={themeDefaultAccent}
              aria-invalid={isInvalidDraft}
              className={`w-24 h-7 rounded border px-2 font-mono text-[11px] bg-white text-[#19232C] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
                isInvalidDraft ? 'border-[#B42318]' : 'border-[#C8C6BE]'
              }`}
            />
            <button
              type="button"
              onClick={handleReset}
              disabled={!isCustomFromTheme && !isInvalidDraft}
              title={`Use ${THEMES[themeId].label} default accent (${themeDefaultAccent})`}
              className={`h-7 px-2 rounded border text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C] ${
                isCustomFromTheme || isInvalidDraft
                  ? 'bg-[#F1F5F9] border-[#94A3B8] text-[#19232C] hover:bg-[#E2E8F0] hover:border-[#19232C] cursor-pointer'
                  : 'bg-white border-[#E2E8F0] text-[#94A3B8] cursor-not-allowed'
              }`}
            >
              Use theme accent
            </button>
          </div>
        </div>

        {!hasHighlight && (
          <p
            role="note"
            className="text-[11px] leading-snug text-[#526273]"
          >
            Nothing is highlighted yet. Add a{' '}
            <span className="font-semibold text-[#19232C]">Highlight phrase</span>{' '}
            on a headline, or feature a table cell, row, card, list item, or bar to see this color.
          </p>
        )}
      </div>
    </div>
  );
}
