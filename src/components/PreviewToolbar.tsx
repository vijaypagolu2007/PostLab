import { Check, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ACCENT_SWATCHES,
  getReadableTextOnAccent,
  isValidHex,
  THEME_LIST,
  THEMES,
} from '../lib/themes';
import type { ThemeId } from '../lib/types';

interface PreviewToolbarProps {
  themeId: ThemeId;
  accentColor?: string;
  hasHighlight: boolean;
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
  themeId,
  accentColor,
  hasHighlight,
  onSelectTheme,
  onChangeAccent,
  onResetAccent,
}: PreviewToolbarProps) {
  const themeDefaultAccent = THEMES[themeId].accent.toUpperCase();
  const hasExplicitAccent = Boolean(accentColor && isValidHex(accentColor));
  const effectiveAccent = (
    hasExplicitAccent ? accentColor! : themeDefaultAccent
  ).toUpperCase();

  const [hexDraft, setHexDraft] = useState<string>(effectiveAccent);

  useEffect(() => {
    setHexDraft(effectiveAccent);
  }, [effectiveAccent, themeId]);

  const normalizedDraft = normalizeHexInput(hexDraft, false);
  const isShortHex = SHORT_HEX_RE.test(normalizedDraft);
  const isInvalidDraft =
    !isValidHex(normalizedDraft) && !isShortHex;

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
      if (candidate !== effectiveAccent) onChangeAccent(candidate);
    }
  };

  const handleReset = () => {
    setHexDraft(themeDefaultAccent);
    onResetAccent();
  };

  return (
    <section className="design-tools">
      <h2>Artboard theme</h2>
      <div className="theme-options">
        {THEME_LIST.map(theme => (
          <button key={theme.id} aria-pressed={themeId === theme.id} onClick={() => onSelectTheme(theme.id)}>
            <span aria-hidden="true" style={{background: theme.swatchBg, color: theme.swatchInk}}>
              Aa <i style={{background: theme.swatchAccent}} />
            </span>
            {theme.label}
          </button>
        ))}
      </div>
      <h2>Highlight accent</h2>
      <div className="swatches">
        {ACCENT_SWATCHES.map(({ hex, label }) => (
          <button key={hex} aria-label={'Accent ' + label} data-tip={label + ' ' + hex}
            aria-pressed={hex.toUpperCase() === effectiveAccent} onClick={() => onChangeAccent(hex)}>
            <span style={{background: hex, color: getReadableTextOnAccent(hex)}}>
              {hex.toUpperCase() === effectiveAccent && <Check size={16}/>}
            </span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 items-center">
        <input type="color" value={effectiveAccent} aria-label="Pick custom accent color"
          onChange={e => onChangeAccent(e.currentTarget.value.toUpperCase())} />
        <input aria-label="Custom accent hex code" className="font-mono text-sm rounded-lg border border-line px-2 w-28"
          value={hexDraft} onChange={e => handleHexChange(e.currentTarget.value)}
          onBlur={commitHexDraft} aria-invalid={isInvalidDraft}
          onKeyDown={e => { if (e.key === 'Enter') commitHexDraft(); }} />
        <button onClick={handleReset} className="flex gap-1 items-center text-sm text-secondary" disabled={!hasExplicitAccent}>
          <RotateCcw size={15}/> Use theme accent
        </button>
      </div>
      {isInvalidDraft && <p role="alert" className="text-danger">Use three or six hex digits.</p>}
      {!hasHighlight && <p className="text-muted text-sm">Add a highlight to see this accent on your post.</p>}
    </section>
  );
}
