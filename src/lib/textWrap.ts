export const DISPLAY_FONT_STACK =
  '"Manrope", "Liberation Sans", Arial, sans-serif';
export const BODY_FONT_STACK =
  '"Source Sans 3", "Liberation Sans", Arial, sans-serif';
export const MONO_FONT_STACK =
  '"JetBrains Mono", "Liberation Mono", Menlo, Consolas, monospace';

// Backwards-compatible aliases
export const SANS_FONT_STACK = BODY_FONT_STACK;

export interface MeasureOptions {
  mono?: boolean;
  display?: boolean;
  bold?: boolean;
  weight?: number;
  letterSpacing?: number;
  fontFamily?: string;
}

export type TextMeasurer = (
  text: string,
  fontSize: number,
  options?: MeasureOptions,
) => number;

/**
 * Pure deterministic fallback estimator for Node unit tests when no Canvas 2D
 * measurer is available. Calibrated against Manrope ExtraBold, Source Sans 3,
 * and JetBrains Mono.
 */
export function estimateTextWidth(
  text: string,
  fontSize: number,
  options: MeasureOptions = {},
): number {
  if (!text) return 0;
  const { mono = false, display = false, bold = false, letterSpacing = 0 } = options;

  let width = 0;
  if (mono) {
    width = text.length * fontSize * 0.61;
  } else if (display) {
    const scale = bold ? 1.04 : 1.0;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      let factor = 0.56;
      if (ch === ' ') factor = 0.25;
      else if ('ilIjtf!|.,:;[]()\'`'.includes(ch)) factor = 0.28;
      else if ('r"-_\\/{}'.includes(ch)) factor = 0.37;
      else if ('mwMW@%&'.includes(ch)) factor = 0.87;
      else if (ch >= 'A' && ch <= 'Z') factor = 0.68;
      else if (ch >= '0' && ch <= '9') factor = 0.59;
      else if (ch.charCodeAt(0) > 127) factor = 0.72;
      width += factor * fontSize * scale;
    }
    width *= 1.02;
  } else {
    // Source Sans 3 is clean and slightly narrower than Liberation Sans
    const scale = bold ? 1.05 : 1.0;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      let factor = 0.49;
      if (ch === ' ') factor = 0.21;
      else if ('ilIjtf!|.,:;[]()\'`'.includes(ch)) factor = 0.25;
      else if ('r"-_\\/{}'.includes(ch)) factor = 0.34;
      else if ('mwMW@%&'.includes(ch)) factor = 0.79;
      else if (ch >= 'A' && ch <= 'Z') factor = 0.59;
      else if (ch >= '0' && ch <= '9') factor = 0.51;
      else if (ch.charCodeAt(0) > 127) factor = 0.65;
      width += factor * fontSize * scale;
    }
    width *= 1.03;
  }

  if (letterSpacing !== 0 && text.length > 1) {
    width += (text.length - 1) * letterSpacing;
  }

  return width;
}

export interface WrapResult {
  lines: string[];
  totalLines: number;
  maxLines: number;
  clipped: boolean;
  overflowedToken: boolean;
}

function splitLongToken(
  token: string,
  maxWidth: number,
  fontSize: number,
  options: MeasureOptions,
  measure: TextMeasurer,
): string[] {
  const parts: string[] = [];
  let current = '';

  for (let i = 0; i < token.length; i += 1) {
    const next = current + token[i];
    if (current.length > 0 && measure(next, fontSize, options) > maxWidth) {
      parts.push(current);
      current = token[i];
    } else {
      current = next;
    }
  }

  if (current) {
    parts.push(current);
  }
  return parts;
}

/**
 * Wraps multi-paragraph text into lines fitting within maxWidth.
 * Accepts an optional Canvas 2D measurer so browser preview and PNG export
 * share the exact same font metrics.
 */
export function wrapText(
  text: string,
  maxWidth: number,
  fontSize: number,
  maxLines: number,
  options: MeasureOptions = {},
  measure: TextMeasurer = estimateTextWidth,
): WrapResult {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const paragraphs = normalized.split('\n');
  const allLines: string[] = [];
  let overflowedToken = false;

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      allLines.push('');
      continue;
    }

    const words = trimmed.split(/\s+/);
    let current = '';

    for (const word of words) {
      const wordWidth = measure(word, fontSize, options);
      if (!current) {
        if (wordWidth > maxWidth) {
          overflowedToken = true;
          const chunks = splitLongToken(word, maxWidth, fontSize, options, measure);
          for (let c = 0; c < chunks.length - 1; c += 1) {
            allLines.push(chunks[c]);
          }
          current = chunks[chunks.length - 1] ?? '';
        } else {
          current = word;
        }
        continue;
      }

      const candidate = `${current} ${word}`;
      if (measure(candidate, fontSize, options) <= maxWidth) {
        current = candidate;
      } else {
        allLines.push(current);
        if (wordWidth > maxWidth) {
          overflowedToken = true;
          const chunks = splitLongToken(word, maxWidth, fontSize, options, measure);
          for (let c = 0; c < chunks.length - 1; c += 1) {
            allLines.push(chunks[c]);
          }
          current = chunks[chunks.length - 1] ?? '';
        } else {
          current = word;
        }
      }
    }

    if (current) {
      allLines.push(current);
    }
  }

  while (allLines.length > 0 && allLines[allLines.length - 1] === '') {
    allLines.pop();
  }

  const totalLines = allLines.length;
  const clipped = totalLines > maxLines;
  const visibleLines = clipped ? allLines.slice(0, maxLines) : allLines;

  if (clipped && visibleLines.length > 0) {
    let last = visibleLines[visibleLines.length - 1];
    while (last.length > 0 && measure(`${last}…`, fontSize, options) > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    visibleLines[visibleLines.length - 1] = `${last}…`;
  }

  return {
    lines: visibleLines,
    totalLines,
    maxLines,
    clipped,
    overflowedToken,
  };
}
