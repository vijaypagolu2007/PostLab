import { columnWeights } from './blockLayout';
import {
  measureChartBlock,
  measureImageBlock,
  type ChartLayoutConfig,
} from './chartAndImageLayout';
import type { CustomFontRecord } from './customFonts';
import { resolveFontContext, type FontContext } from './fonts';
import type { ImageRecord } from './imageStore';
import {
  BODY_FONT_STACK,
  DISPLAY_FONT_STACK,
  estimateTextWidth,
  MONO_FONT_STACK,
  wrapText,
  type TextMeasurer,
} from './textWrap';
import { resolveThemePalette } from './themes';
import type {
  BarsBlock,
  BodyBlock,
  CodeBlock,
  ComparisonBlock,
  ComparisonLayout,
  HeadlineBlock,
  HeroBlock,
  LayoutDocument,
  LayoutIssue,
  ListBlock,
  PostBlock,
  PostState,
  SvgPrimitive,
  TableBlock,
  TagsBlock,
  ThemePalette,
} from './types';

export const ARTBOARD_WIDTH = 1080;
export const ARTBOARD_HEIGHT = 1350;

const FRAME_INSET = 30;
const MARGIN_X = 72;
const CONTENT_WIDTH = ARTBOARD_WIDTH - MARGIN_X * 2; // 936
const GRID_MINOR = 36;
const GRID_MAJOR = 180;
const SKY_GRID_STEP = 54;
const CHART_LAYOUT_CONFIG: ChartLayoutConfig = {
  marginX: MARGIN_X,
  contentWidth: CONTENT_WIDTH,
};

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'B';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 1).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function addGridPrimitives(
  primitives: SvgPrimitive[],
  minorColor: string,
  minorOpacity: number,
  majorColor: string,
  majorOpacity: number,
): void {
  const minX = FRAME_INSET;
  const maxX = ARTBOARD_WIDTH - FRAME_INSET;
  const minY = FRAME_INSET;
  const maxY = ARTBOARD_HEIGHT - FRAME_INSET;

  for (let x = minX + GRID_MINOR; x < maxX; x += GRID_MINOR) {
    const isMajor = (x - minX) % GRID_MAJOR === 0;
    primitives.push({
      kind: 'line',
      x1: x,
      y1: minY,
      x2: x,
      y2: maxY,
      stroke: isMajor ? majorColor : minorColor,
      strokeWidth: isMajor ? 1.1 : 0.8,
      strokeOpacity: isMajor ? majorOpacity : minorOpacity,
    });
  }

  for (let y = minY + GRID_MINOR; y < maxY; y += GRID_MINOR) {
    const isMajor = (y - minY) % GRID_MAJOR === 0;
    primitives.push({
      kind: 'line',
      x1: minX,
      y1: y,
      x2: maxX,
      y2: y,
      stroke: isMajor ? majorColor : minorColor,
      strokeWidth: isMajor ? 1.1 : 0.8,
      strokeOpacity: isMajor ? majorOpacity : minorOpacity,
    });
  }
}

/**
 * Sky Paper single-layer square graph-paper grid:
 * 54px spacing across the full 1080 x 1350 artboard (20 x 25 squares;
 * ~18px squares when displayed at 360px wide). No secondary grid layer.
 */
function addSkySquareGrid(primitives: SvgPrimitive[], lineColor: string): void {
  for (let x = SKY_GRID_STEP; x < ARTBOARD_WIDTH; x += SKY_GRID_STEP) {
    primitives.push({
      kind: 'line',
      x1: x,
      y1: 0,
      x2: x,
      y2: ARTBOARD_HEIGHT,
      stroke: lineColor,
      strokeWidth: 1.5,
      strokeOpacity: 1,
    });
  }

  for (let y = SKY_GRID_STEP; y < ARTBOARD_HEIGHT; y += SKY_GRID_STEP) {
    primitives.push({
      kind: 'line',
      x1: 0,
      y1: y,
      x2: ARTBOARD_WIDTH,
      y2: y,
      stroke: lineColor,
      strokeWidth: 1.5,
      strokeOpacity: 1,
    });
  }
}

function addFrameAndTicks(
  primitives: SvgPrimitive[],
  frameStroke: string,
  cornerTick: string,
): void {
  const minX = FRAME_INSET;
  const minY = FRAME_INSET;
  const sizeW = ARTBOARD_WIDTH - FRAME_INSET * 2;
  const sizeH = ARTBOARD_HEIGHT - FRAME_INSET * 2;

  primitives.push({
    kind: 'rect',
    x: minX,
    y: minY,
    width: sizeW,
    height: sizeH,
    fill: 'none',
    stroke: frameStroke,
    strokeWidth: 1.5,
  });

  const tick = 18;
  const maxX = minX + sizeW;
  const maxY = minY + sizeH;
  const corners: Array<[number, number, number, number]> = [
    [minX, minY, 1, 1],
    [maxX, minY, -1, 1],
    [minX, maxY, 1, -1],
    [maxX, maxY, -1, -1],
  ];

  for (const [cx, cy, dx, dy] of corners) {
    primitives.push(
      {
        kind: 'line',
        x1: cx,
        y1: cy,
        x2: cx + dx * tick,
        y2: cy,
        stroke: cornerTick,
        strokeWidth: 2.5,
      },
      {
        kind: 'line',
        x1: cx,
        y1: cy,
        x2: cx,
        y2: cy + dy * tick,
        stroke: cornerTick,
        strokeWidth: 2.5,
      },
    );
  }
}

function isBlockVisible(block: PostBlock): boolean {
  switch (block.type) {
    case 'headline':
    case 'body':
      return block.text.trim().length > 0;
    case 'tags':
      return block.items.some((t) => t.trim().length > 0);
    case 'comparison':
      return (
        block.label.trim().length > 0 ||
        block.title.trim().length > 0 ||
        block.body.trim().length > 0
      );
    case 'table':
      return (
        block.title.trim().length > 0 ||
        block.headers.some((h) => h.trim().length > 0) ||
        block.rows.some((r) => r.some((c) => c.trim().length > 0))
      );
    case 'hero':
      return block.value.trim().length > 0 || block.context.trim().length > 0;
    case 'list':
      return block.items.some((it) => it.text.trim().length > 0);
    case 'code':
      return (
        block.lines.some((ln) => ln.text.trim().length > 0) ||
        (block.conclusion ?? '').trim().length > 0
      );
    case 'bars':
      return true;
    case 'image':
      return Boolean(block.imageId);
  }
}

function blockWidth(block: PostBlock) {
  return CONTENT_WIDTH * (block.layout?.width ?? 100) / 100;
}

function typography(block: PostBlock) {
  const scale = (block.layout?.font ?? 100) / 100;
  const density = (block.layout?.spacing ?? 100) / 100;
  const size = (base: number) => Math.round(base * scale);
  const space = (base: number) => Math.round(base * density);
  // Scale leading separately so compact text still clears the preceding line.
  const line = (font: number, height: number) =>
    Math.round((font + (height - font) * density) * scale);
  return { size, space, line };
}

interface MeasuredItem {
  cardSpacing?: number;
  kind:
    | 'headline'
    | 'body'
    | 'takeaway'
    | 'tags'
    | 'comparison-row'
    | 'table'
    | 'hero'
    | 'list'
    | 'code'
    | 'bars'
    | 'image';
  height: number;
  draw: (startY: number, out: SvgPrimitive[]) => void;
}

interface LineOverlap {
  start: number;
  end: number;
}

function findHighlightOverlaps(lines: string[], phrase: string): Array<LineOverlap | null> {
  const target = phrase.trim().replace(/\s+/g, ' ').toLowerCase();
  if (!target) return lines.map(() => null);

  const joinedParts: string[] = [];
  const lineRanges: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const clean = lines[i].replace(/…$/, '');
    if (i > 0) {
      joinedParts.push(' ');
      cursor += 1;
    }
    const start = cursor;
    joinedParts.push(clean);
    cursor += clean.length;
    lineRanges.push({ start, end: cursor });
  }

  const joinedLower = joinedParts.join('').toLowerCase();
  const matchIdx = joinedLower.indexOf(target);
  if (matchIdx === -1) {
    return lines.map(() => null);
  }
  const matchEnd = matchIdx + target.length;

  return lineRanges.map((range) => {
    const overlapStart = Math.max(matchIdx, range.start);
    const overlapEnd = Math.min(matchEnd, range.end);
    if (overlapEnd <= overlapStart) return null;
    return {
      start: overlapStart - range.start,
      end: overlapEnd - range.start,
    };
  });
}

function measureHeadline(
  block: HeadlineBlock,
  isMinimalPost: boolean,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const width = blockWidth(block);
  const type = typography(block);
  const text = block.text.trim();
  const sizes = isMinimalPost
    ? [
        { fontSize: 68, lineHeight: 80, maxLines: 5 },
        { fontSize: 58, lineHeight: 70, maxLines: 5 },
        { fontSize: 50, lineHeight: 61, maxLines: 6 },
        { fontSize: 42, lineHeight: 52, maxLines: 6 },
      ]
    : [
        { fontSize: 62, lineHeight: 74, maxLines: 4 },
        { fontSize: 56, lineHeight: 67, maxLines: 4 },
        { fontSize: 50, lineHeight: 61, maxLines: 5 },
        { fontSize: 44, lineHeight: 54, maxLines: 5 },
      ];

  for (const option of sizes) {
    option.lineHeight = type.line(option.fontSize, option.lineHeight);
    option.fontSize = type.size(option.fontSize);
  }
  let chosen = sizes[0];
  let letterSpacing = chosen.fontSize >= 48 ? -1.1 : -0.5;
  let wrap = wrapText(
    text,
    width,
    chosen.fontSize,
    chosen.maxLines,
    { display: true, bold: true, weight: 800, letterSpacing },
    measure,
  );

  for (let i = 1; i < sizes.length && wrap.clipped; i += 1) {
    chosen = sizes[i];
    letterSpacing = chosen.fontSize >= 48 ? -1.1 : -0.5;
    wrap = wrapText(
      text,
      width,
      chosen.fontSize,
      chosen.maxLines,
      { display: true, bold: true, weight: 800, letterSpacing },
      measure,
    );
  }

  if (wrap.clipped) {
    issues.push({
      section: 'headline',
      blockId: block.id,
      label: 'Headline',
      message: `Headline clips at ${plural(wrap.totalLines, 'line')} (max ${plural(wrap.maxLines, 'line')}). Shorten it to export.`,
    });
  }

  const measureOpts = { display: true, bold: true, weight: 800, letterSpacing };
  const overlaps = block.highlight?.trim()
    ? findHighlightOverlaps(wrap.lines, block.highlight)
    : wrap.lines.map(() => null);

  const height = Math.max(wrap.lines.length, 1) * chosen.lineHeight;
  return {
    kind: 'headline',
    height,
    draw(startY, out) {
      const base = startY + chosen.fontSize * 0.88;
      wrap.lines.forEach((line, idx) => {
        const baselineY = base + idx * chosen.lineHeight;
        const overlap = overlaps[idx];

        if (!overlap) {
          out.push({
            kind: 'text',
            x: MARGIN_X,
            y: baselineY,
            content: line,
            fontFamily: DISPLAY_FONT_STACK,
            fontSize: chosen.fontSize,
            fontWeight: 800,
            fill: palette.inkPrimary,
            letterSpacing,
          });
          return;
        }

        const before = line.slice(0, overlap.start);
        const match = line.slice(overlap.start, overlap.end);
        const after = line.slice(overlap.end);

        const beforeW = before ? measure(before, chosen.fontSize, measureOpts) : 0;
        const spaceJoin = before && letterSpacing !== 0 ? letterSpacing : 0;
        const matchW = measure(match, chosen.fontSize, measureOpts);
        const padX = Math.max(6, Math.round(chosen.fontSize * 0.14));
        const rectX = Math.max(MARGIN_X - padX, MARGIN_X + beforeW + spaceJoin - padX);
        const rectW = matchW + padX * 2;
        const matchCenterX = rectX + rectW / 2;
        const afterJoin = letterSpacing !== 0 ? letterSpacing : 0;
        const afterX = MARGIN_X + beforeW + spaceJoin + matchW + afterJoin;

        out.push({
          kind: 'rect',
          x: rectX,
          y: baselineY - chosen.fontSize * 0.86,
          width: rectW,
          height: chosen.fontSize * 1.14,
          rx: 5,
          fill: palette.accent,
        });

        if (before) {
          out.push({
            kind: 'text',
            x: MARGIN_X,
            y: baselineY,
            content: before,
            fontFamily: DISPLAY_FONT_STACK,
            fontSize: chosen.fontSize,
            fontWeight: 800,
            fill: palette.inkPrimary,
            letterSpacing,
            xmlSpacePreserve: true,
          });
        }

        out.push({
          kind: 'text',
          x: matchCenterX,
          y: baselineY,
          content: match,
          fontFamily: DISPLAY_FONT_STACK,
          fontSize: chosen.fontSize,
          fontWeight: 800,
          fill: palette.accentContrast,
          textAnchor: 'middle',
          letterSpacing,
          xmlSpacePreserve: true,
        });

        if (after) {
          out.push({
            kind: 'text',
            x: afterX,
            y: baselineY,
            content: after,
            fontFamily: DISPLAY_FONT_STACK,
            fontSize: chosen.fontSize,
            fontWeight: 800,
            fill: palette.inkPrimary,
            letterSpacing,
            xmlSpacePreserve: true,
          });
        }
      });
    },
  };
}

function measureTakeaway(
  block: BodyBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const width = blockWidth(block);
  const type = typography(block);
  const fontSize = type.size(28);
  const lineHeight = type.line(28, 42);
  const maxLines = 8;
  const wrap = wrapText(
    block.text.trim(),
    width,
    fontSize,
    maxLines,
    { bold: false, weight: 600 },
    measure,
  );

  if (wrap.clipped) {
    issues.push({
      section: 'body',
      blockId: block.id,
      label: 'Takeaway',
      message: `Takeaway clips at ${plural(wrap.totalLines, 'line')} (max ${plural(maxLines, 'line')}). Trim it to export.`,
    });
  }

  const headerBand = 44;
  const textHeight = Math.max(wrap.lines.length, 1) * lineHeight;
  const height = headerBand + textHeight;

  return {
    kind: 'takeaway',
    height,
    draw(startY, out) {
      out.push({
        kind: 'line',
        x1: MARGIN_X,
        y1: startY,
        x2: MARGIN_X + width,
        y2: startY,
        stroke: palette.inkPrimary,
        strokeWidth: 1.5,
      });

      out.push({
        kind: 'text',
        x: MARGIN_X,
        y: startY + 28,
        content: 'TAKEAWAY',
        fontFamily: MONO_FONT_STACK,
        fontSize: 15,
        fontWeight: 700,
        fill: palette.inkMuted,
        letterSpacing: 1.8,
      });

      const base = startY + headerBand + fontSize * 0.86;
      wrap.lines.forEach((line, idx) => {
        if (!line) return;
        out.push({
          kind: 'text',
          x: MARGIN_X,
          y: base + idx * lineHeight,
          content: line,
          fontFamily: BODY_FONT_STACK,
          fontSize,
          fontWeight: 600,
          fill: palette.inkPrimary,
        });
      });
    },
  };
}

function measureBody(
  block: BodyBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const width = blockWidth(block);
  const type = typography(block);
  const fontSize = type.size(38);
  const lineHeight = type.line(38, 52); // ~1.37 line height for crisp feed legibility
  const maxLines = 9;
  const wrap = wrapText(
    block.text.trim(),
    width - 12,
    fontSize,
    maxLines,
    { weight: 500 },
    measure,
  );

  if (wrap.clipped) {
    issues.push({
      section: 'body',
      blockId: block.id,
      label: 'Body text',
      message: `Body text clips at ${plural(wrap.totalLines, 'line')} (max ${plural(maxLines, 'line')}). Trim it to export.`,
    });
  }

  const height = Math.max(wrap.lines.length, 1) * lineHeight;
  return {
    kind: 'body',
    height,
    draw(startY, out) {
      const base = startY + fontSize * 0.85;
      wrap.lines.forEach((line, idx) => {
        if (!line) return;
        out.push({
          kind: 'text',
          x: MARGIN_X,
          y: base + idx * lineHeight,
          content: line,
          fontFamily: BODY_FONT_STACK,
          fontSize,
          fontWeight: 500,
          fill: palette.inkSecondary,
        });
      });
    },
  };
}

function measureHero(
  block: HeroBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const width = blockWidth(block);
  const type = typography(block);
  const valueText = block.value.trim();
  const unitText = (block.unit ?? '').trim().toUpperCase();
  const contextText = block.context.trim();
  const isAccent = block.tone !== 'neutral';

  const unitHeight = unitText ? 16 + type.space(12) : 0;
  if (measure(unitText, 15, { mono: true, bold: true, letterSpacing: 2 }) > width) {
    issues.push({ section: 'hero', blockId: block.id, label: 'Hero unit',
      message: 'Widen the metric or shorten its unit.' });
  }

  // Oversized Manrope ExtraBold hero value
  const valFontSize = type.size(valueText.length <= 5 ? 116 : valueText.length <= 9 ? 96 : 72);
  const valWrap = wrapText(
    valueText,
    width - (isAccent ? 40 : 0),
    valFontSize,
    1,
    { display: true, bold: true, weight: 800, letterSpacing: -2.4 },
    measure,
  );
  if (valWrap.clipped) {
    issues.push({
      section: 'hero',
      blockId: block.id,
      label: 'Hero value',
      message: 'Hero number or phrase is too wide for one line. Shorten it to export.',
    });
  }

  const valMeasuredW = measure(valWrap.lines[0] ?? '', valFontSize, {
    display: true,
    bold: true,
    weight: 800,
    letterSpacing: -2.4,
  });
  const valBoxH = isAccent ? valFontSize + type.space(24) : valFontSize;
  const valBoxW = Math.min(width, Math.ceil(valMeasuredW + (isAccent ? 44 : 0)));

  const ctxFontSize = type.size(30);
  const ctxLineHeight = type.line(30, 44);
  const ctxWrap = contextText
    ? wrapText(contextText, width, ctxFontSize, 4, { weight: 400 }, measure)
    : null;
  if (ctxWrap?.clipped) {
    issues.push({
      section: 'hero',
      blockId: block.id,
      label: 'Hero context',
      message: `Hero context clips at ${plural(ctxWrap.totalLines, 'line')} (max 4 lines).`,
    });
  }
  const ctxGap = ctxWrap && ctxWrap.lines.length > 0 ? type.space(22) : 0;
  const ctxHeight = ctxWrap ? ctxWrap.lines.length * ctxLineHeight : 0;

  const height = unitHeight + valBoxH + ctxGap + ctxHeight;

  return {
    kind: 'hero',
    height,
    draw(startY, out) {
      let y = startY;
      if (unitText) {
        out.push({
          kind: 'text',
          x: MARGIN_X,
          y: y + 16,
          content: unitText,
          fontFamily: MONO_FONT_STACK,
          fontSize: 15,
          fontWeight: 700,
          fill: palette.inkMuted,
          letterSpacing: 2,
        });
        y += unitHeight;
      }

      if (isAccent) {
        // Subtle hard offset on featured hero panel only
        out.push({
          kind: 'rect',
          x: MARGIN_X + 5,
          y: y + 5,
          width: valBoxW,
          height: valBoxH,
          rx: 4,
          fill: palette.inkPrimary,
        });
        out.push({
          kind: 'rect',
          x: MARGIN_X,
          y,
          width: valBoxW,
          height: valBoxH,
          rx: 4,
          fill: palette.accent,
          stroke: palette.inkPrimary,
          strokeWidth: 2,
        });
        out.push({
          kind: 'text',
          x: MARGIN_X + 22,
          y: y + valBoxH - 10 - type.space(12),
          content: valWrap.lines[0] ?? '',
          fontFamily: DISPLAY_FONT_STACK,
          fontSize: valFontSize,
          fontWeight: 800,
          fill: palette.accentContrast,
          letterSpacing: -2.4,
        });
      } else {
        out.push({
          kind: 'text',
          x: MARGIN_X,
          y: y + valFontSize * 0.86,
          content: valWrap.lines[0] ?? '',
          fontFamily: DISPLAY_FONT_STACK,
          fontSize: valFontSize,
          fontWeight: 800,
          fill: palette.inkPrimary,
          letterSpacing: -2.4,
        });
      }

      y += valBoxH;

      if (ctxWrap && ctxWrap.lines.length > 0) {
        y += ctxGap;
        const base = y + ctxFontSize * 0.86;
        ctxWrap.lines.forEach((line, idx) => {
          out.push({
            kind: 'text',
            x: MARGIN_X,
            y: base + idx * ctxLineHeight,
            content: line,
            fontFamily: BODY_FONT_STACK,
            fontSize: ctxFontSize,
            fontWeight: 400,
            fill: palette.inkSecondary,
          });
        });
      }
    },
  };
}

function measureList(
  block: ListBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const width = blockWidth(block);
  const type = typography(block);
  const visibleItems = block.items.filter((it) => it.text.trim().length > 0);
  const titleText = block.title.trim();
  const titleHeight = titleText ? 34 : 0;
  if (measure(titleText.toUpperCase(), 15, { mono: true, bold: true, letterSpacing: 1.8 }) > width) {
    issues.push({ section: 'list', blockId: block.id, label: 'List title',
      message: 'Widen the list or shorten its title.' });
  }

  const padX = 20;
  const padY = type.space(18);
  const rowGap = type.space(12);

  // Marker column width depends on style
  const markerColW =
    block.style === 'myth-fix'
      ? 92
      : block.style === 'numbered'
        ? 58
        : block.style === 'choices'
          ? 52
          : 44;

  const textColW = width - padX * 2 - markerColW - 14;
  const textFontSize = type.size(27);
  const textLineHeight = type.line(27, 36);
  const noteFontSize = type.size(22);
  const noteLineHeight = type.line(22, 30);

  let clippedAny = false;

  const measuredRows = visibleItems.map((item, idx) => {
    const tWrap = wrapText(
      item.text.trim(),
      textColW,
      textFontSize,
      Math.ceil(ARTBOARD_HEIGHT / textLineHeight),
      { bold: item.state === 'emphasis', weight: item.state === 'emphasis' ? 700 : 600 },
      measure,
    );
    if (tWrap.clipped) clippedAny = true;

    const noteClean = (item.note ?? '').trim();
    const nWrap = noteClean
      ? wrapText(noteClean, textColW, noteFontSize, Math.ceil(ARTBOARD_HEIGHT / noteLineHeight), { weight: 400 }, measure)
      : null;
    if (nWrap?.clipped) clippedAny = true;

    const noteGap = nWrap && nWrap.lines.length > 0 ? 6 : 0;
    const textH = tWrap.lines.length * textLineHeight;
    const noteH = nWrap ? nWrap.lines.length * noteLineHeight : 0;
    const rowH = Math.max(66, padY * 2 + textH + noteGap + noteH);

    // Derive visible marker label / icon (never color alone!)
    let markerLabel = '';
    if (block.style === 'numbered') {
      markerLabel = item.label?.trim() || String(idx + 1).padStart(2, '0');
    } else if (block.style === 'choices') {
      markerLabel = item.label?.trim() || String.fromCharCode(65 + idx);
    } else if (block.style === 'myth-fix') {
      markerLabel =
        item.label?.trim().toUpperCase() ||
        (item.state === 'struck' ? 'MYTH' : item.state === 'emphasis' ? 'FIX' : 'NOTE');
    }

    const pill = block.style === 'myth-fix';
    const markerWidth = pill ? 78 : block.style === 'numbered' ? 44 : 38;
    if (measure(markerLabel, pill ? 13 : 16, { mono: true, bold: true }) > markerWidth - 4) {
      issues.push({ section: 'list', blockId: block.id, label: 'List marker',
        message: 'Shorten the marker in row ' + (idx + 1) + ' to fit its badge.' });
    }
    return { item, tWrap, nWrap, noteGap, rowH, markerLabel };
  });

  if (clippedAny) {
    issues.push({
      section: 'list',
      blockId: block.id,
      label: titleText || 'List',
      message: 'A list row exceeds the artboard height. Reduce text size or shorten the row.',
    });
  }

  const rowsTotalH = measuredRows.reduce(
    (sum, r, idx) => sum + r.rowH + (idx > 0 ? rowGap : 0),
    0,
  );
  const height = titleHeight + rowsTotalH;

  return {
    kind: 'list',
    height,
    draw(startY, out) {
      let y = startY;
      if (titleText) {
        out.push({
          kind: 'text',
          x: MARGIN_X,
          y: y + 15,
          content: titleText.toUpperCase(),
          fontFamily: MONO_FONT_STACK,
          fontSize: 15,
          fontWeight: 700,
          fill: palette.inkMuted,
          letterSpacing: 1.8,
        });
        y += titleHeight;
      }

      measuredRows.forEach((row, rIdx) => {
        if (rIdx > 0) y += rowGap;
        const { item, tWrap, nWrap, noteGap, rowH, markerLabel } = row;
        const isStruck = item.state === 'struck';
        const isEmphasis = item.state === 'emphasis';
        const isDark = palette.id === 'blueprint';

        // Row background & thin border (single quiet system, status carried by label/icon too)
        const bgFill = isEmphasis
          ? palette.accent
          : isStruck
            ? isDark
              ? '#172840'
              : '#F1F5F9'
            : palette.surface;
        const strokeColor = isEmphasis
          ? isDark
            ? palette.accent
            : palette.inkPrimary
          : isStruck
            ? isDark
              ? palette.surfaceBorder
              : '#CBD5E1'
            : palette.surfaceBorder;

        if (isEmphasis) {
          out.push({
            kind: 'rect',
            x: MARGIN_X + 3,
            y: y + 3,
            width,
            height: rowH,
            rx: 4,
            fill: isDark ? '#071120' : palette.inkPrimary,
          });
        }

        out.push({
          kind: 'rect',
          x: MARGIN_X,
          y,
          width,
          height: rowH,
          rx: 4,
          fill: bgFill,
          stroke: strokeColor,
          strokeWidth: isEmphasis ? 1.8 : 1.2,
        });

        const markerX = MARGIN_X + padX;
        const markerCenterY = y + rowH / 2;
        const inkColor = isEmphasis
          ? palette.accentContrast
          : isStruck
            ? isDark
              ? '#94A3B8'
              : '#64748B'
            : palette.inkPrimary;
        const noteColor = isEmphasis
          ? palette.accentContrast
          : isStruck
            ? isDark
              ? '#94A3B8'
              : '#64748B'
            : palette.inkSecondary;

        // Draw style marker with explicit shape/text
        if (block.style === 'numbered' || block.style === 'choices') {
          const badgeW = block.style === 'numbered' ? 44 : 38;
          const badgeH = 38;
          out.push({
            kind: 'rect',
            x: markerX,
            y: markerCenterY - badgeH / 2,
            width: badgeW,
            height: badgeH,
            rx: 4,
            fill: isEmphasis
              ? palette.accentContrast
              : isDark
                ? palette.tableHeaderBg
                : '#EDF2F7',
            stroke: isEmphasis
              ? palette.accentContrast
              : isDark
                ? palette.surfaceBorder
                : '#CBD5E1',
            strokeWidth: 1,
          });
          out.push({
            kind: 'text',
            x: markerX + badgeW / 2,
            y: markerCenterY + 6.5,
            content: markerLabel,
            fontFamily: MONO_FONT_STACK,
            fontSize: 16,
            fontWeight: 700,
            fill: isEmphasis
              ? palette.accent
              : isStruck
                ? isDark
                  ? '#94A3B8'
                  : '#64748B'
                : palette.inkPrimary,
            textAnchor: 'middle',
          });
        } else if (block.style === 'checklist') {
          const boxSize = 26;
          const boxY = markerCenterY - boxSize / 2;
          const checked = Boolean(item.checked) && !isStruck;
          out.push({
            kind: 'rect',
            x: markerX + 2,
            y: boxY,
            width: boxSize,
            height: boxSize,
            rx: 4,
            fill: checked
              ? isEmphasis
                ? palette.accentContrast
                : isDark
                  ? '#15803D'
                  : '#047857'
              : isDark
                ? palette.tableHeaderBg
                : '#FFFFFF',
            stroke: checked
              ? isEmphasis
                ? palette.accentContrast
                : isDark
                  ? '#4ADE80'
                  : '#047857'
              : isDark
                ? '#94A3B8'
                : '#64748B',
            strokeWidth: 1.8,
          });
          if (checked) {
            out.push({
              kind: 'path',
              d: `M ${markerX + 8} ${boxY + 13} L ${markerX + 12.5} ${boxY + 18} L ${markerX + 22} ${boxY + 8}`,
              fill: 'none',
              stroke: isEmphasis ? palette.accent : '#FFFFFF',
              strokeWidth: 2.8,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            });
          } else if (isStruck) {
            out.push({
              kind: 'line',
              x1: markerX + 7,
              y1: boxY + 13,
              x2: markerX + 23,
              y2: boxY + 13,
              stroke: isDark ? '#94A3B8' : '#64748B',
              strokeWidth: 2.2,
            });
          }
        } else {
          // myth-fix labeled pill badge (status carried by label + semantic color)
          const isMyth = markerLabel === 'MYTH' || isStruck;
          const isFix = markerLabel === 'FIX' || (isEmphasis && !isMyth);
          const pillBg = isEmphasis
            ? palette.accentContrast
            : isMyth
              ? isDark
                ? '#4C1D24'
                : '#FEE2E2'
              : isFix
                ? isDark
                  ? '#14532D'
                  : '#DCFCE7'
                : isDark
                  ? '#1E3A5F'
                  : '#EDF2F7';
          const pillInk = isEmphasis
            ? palette.accent
            : isMyth
              ? isDark
                ? '#FCA5A5'
                : '#991B1B'
              : isFix
                ? isDark
                  ? '#86EFAC'
                  : '#166534'
                : isDark
                  ? '#D5E2F5'
                  : '#334155';
          const pillStroke = isEmphasis
            ? palette.accentContrast
            : isMyth
              ? isDark
                ? '#F87171'
                : '#FCA5A5'
              : isFix
                ? isDark
                  ? '#4ADE80'
                  : '#86EFAC'
                : isDark
                  ? palette.surfaceBorder
                  : '#CBD5E1';
          const pillW = 78;
          const pillH = 30;
          out.push({
            kind: 'rect',
            x: markerX,
            y: markerCenterY - pillH / 2,
            width: pillW,
            height: pillH,
            rx: 4,
            fill: pillBg,
            stroke: pillStroke,
            strokeWidth: 1,
          });
          out.push({
            kind: 'text',
            x: markerX + pillW / 2,
            y: markerCenterY + 5,
            content: markerLabel,
            fontFamily: MONO_FONT_STACK,
            fontSize: 13,
            fontWeight: 700,
            fill: pillInk,
            textAnchor: 'middle',
            letterSpacing: 1.2,
          });
        }

        const textX = MARGIN_X + padX + markerColW + 14;
        const innerTextH =
          tWrap.lines.length * textLineHeight +
          noteGap +
          (nWrap ? nWrap.lines.length * noteLineHeight : 0);
        let textY = y + (rowH - innerTextH) / 2 + textFontSize * 0.84;

        tWrap.lines.forEach((line) => {
          out.push({
            kind: 'text',
            x: textX,
            y: textY,
            content: line,
            fontFamily: BODY_FONT_STACK,
            fontSize: textFontSize,
            fontWeight: isEmphasis ? 700 : 600,
            fill: inkColor,
          });
          // Explicit SVG strike-through line so PNG and SVG match identically
          if (isStruck && line) {
            const lineW = measure(line, textFontSize, { bold: false, weight: 600 });
            out.push({
              kind: 'line',
              x1: textX,
              y1: textY - textFontSize * 0.28,
              x2: textX + lineW,
              y2: textY - textFontSize * 0.28,
              stroke: palette.id === 'blueprint' ? '#CBD5E1' : '#475569',
              strokeWidth: 2.2,
            });
          }
          textY += textLineHeight;
        });

        if (nWrap && nWrap.lines.length > 0) {
          textY += noteGap - (textLineHeight - noteLineHeight) * 0.35;
          nWrap.lines.forEach((line) => {
            out.push({
              kind: 'text',
              x: textX,
              y: textY,
              content: line,
              fontFamily: BODY_FONT_STACK,
              fontSize: noteFontSize,
              fontWeight: 400,
              fill: noteColor,
              fillOpacity: isEmphasis ? 0.9 : 1,
            });
            textY += noteLineHeight;
          });
        }

        y += rowH;
      });
    },
  };
}

function measureCode(
  block: CodeBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const width = blockWidth(block);
  const type = typography(block);
  const titleText = block.title.trim();
  const visibleLines = block.lines.filter((ln) => ln.text.trim().length > 0);
  const conclusionText = (block.conclusion ?? '').trim();

  const codePadX = 20;
  const headerH = 58;
  if (measure(titleText, 20, { mono: true, bold: true, letterSpacing: 0.6 }) > width - 2 * codePadX) {
    issues.push({ section: 'code', blockId: block.id, label: 'Code title',
      message: 'Widen the code block or shorten its title.' });
  }
  const hasMinus = visibleLines.some((l) => l.kind === 'minus');
  const hasPlus = visibleLines.some((l) => l.kind === 'plus');
  const hasNeutral = visibleLines.some((l) => l.kind === 'neutral');

  const isDark = palette.id === 'blueprint';
  const legendEntries: Array<{ sym: string; label: string; bg: string; ink: string }> = [];
  if (hasMinus && block.groupMinusLabel?.trim()) {
    legendEntries.push({
      sym: '−',
      label: block.groupMinusLabel.trim(),
      bg: isDark ? '#4C1D24' : '#FEE2E2',
      ink: isDark ? '#FCA5A5' : '#991B1B',
    });
  }
  if (hasPlus && block.groupPlusLabel?.trim()) {
    legendEntries.push({
      sym: '+',
      label: block.groupPlusLabel.trim(),
      bg: isDark ? '#14532D' : '#DCFCE7',
      ink: isDark ? '#86EFAC' : '#166534',
    });
  }
  if (hasNeutral && block.groupNeutralLabel?.trim()) {
    legendEntries.push({
      sym: '·',
      label: block.groupNeutralLabel.trim(),
      bg: isDark ? '#1E3A5F' : '#F1F5F9',
      ink: isDark ? '#D5E2F5' : '#475569',
    });
  }

  // Wrap legend pills across rows when custom labels are long
  const legendFontSize = 17;
  const legendPillH = 32;
  const legendGapX = 12;
  const legendGapY = 10;
  const legendPadY = 11;
  const maxLegendW = width - codePadX * 2;
  const legendRows: Array<Array<{ item: (typeof legendEntries)[number]; txt: string; pw: number }>> = [];
  if (legendEntries.length > 0) {
    let curRow: Array<{ item: (typeof legendEntries)[number]; txt: string; pw: number }> = [];
    let curW = 0;
    for (const item of legendEntries) {
      const txt = `${item.sym} ${item.label}`;
      const pw = Math.ceil(measure(txt, legendFontSize, { mono: true, bold: true }) + 22);
      if (pw > maxLegendW) {
        issues.push({ section: 'code', blockId: block.id, label: 'Code legend',
          message: 'Widen the code block or shorten the group label.' });
      }
      if (curRow.length > 0 && curW + legendGapX + pw > maxLegendW) {
        legendRows.push(curRow);
        curRow = [{ item, txt, pw }];
        curW = pw;
      } else {
        curW += (curRow.length > 0 ? legendGapX : 0) + pw;
        curRow.push({ item, txt, pw });
      }
    }
    if (curRow.length > 0) legendRows.push(curRow);
  }
  const legendH =
    legendRows.length > 0
      ? legendPadY * 2 + legendRows.length * legendPillH + (legendRows.length - 1) * legendGapY
      : 0;

  const monoFontSize = type.size(36);
  const monoLineHeight = type.line(36, 46);
  const rowPadY = type.space(22);
  const gutterW = 44;
  const maxCodeTextW = width - codePadX * 2 - gutterW;

  let codeClipped = false;
  const wrappedLines = visibleLines.map((ln) => {
    const w = wrapText(
      ln.text,
      maxCodeTextW,
      monoFontSize,
      Math.ceil(ARTBOARD_HEIGHT / monoLineHeight),
      { mono: true, weight: ln.kind === 'neutral' ? 500 : 700 },
      measure,
    );
    if (w.clipped) codeClipped = true;
    return { kind: ln.kind, lines: w.lines.length > 0 ? w.lines : [''] };
  });

  if (codeClipped) {
    issues.push({
      section: 'code',
      blockId: block.id,
      label: titleText || 'Code block',
      message: 'A code line exceeds the artboard height. Reduce text size or shorten the line.',
    });
  }

  const rowsH = wrappedLines.reduce(
    (sum, entry) => sum + entry.lines.length * monoLineHeight + rowPadY,
    0,
  );
  const panelTopRowPad = 8;
  const panelBottomPad = 14;
  const panelH = headerH + legendH + panelTopRowPad + Math.max(rowsH, 60) + panelBottomPad;

  const concFontSize = type.size(30);
  const concLineHeight = type.line(30, 44);
  // Reserve slight horizontal slack so standalone SVGs viewed with wider fallback fonts never clip
  const concWrap = conclusionText
    ? wrapText(conclusionText, width - 96, concFontSize, 4, { weight: 600 }, measure)
    : null;
  if (concWrap?.clipped) {
    issues.push({
      section: 'code',
      blockId: block.id,
      label: 'Conclusion',
      message: 'Code conclusion clips beyond 4 lines. Shorten it to export.',
    });
  }
  const concGap = concWrap && concWrap.lines.length > 0 ? 28 : 0;
  const concH = concWrap ? concWrap.lines.length * concLineHeight : 0;

  const height = panelH + concGap + concH;

  return {
    kind: 'code',
    height,
    draw(startY, out) {
      let y = startY;

      // Crisp flat code panel (no glow/gradient)
      out.push({
        kind: 'rect',
        x: MARGIN_X,
        y,
        width,
        height: panelH,
        rx: 4,
        fill: isDark ? palette.surface : '#FFFFFF',
        stroke: isDark ? palette.surfaceBorder : palette.inkPrimary,
        strokeWidth: 1.5,
      });

      // Header bar
      out.push({
        kind: 'rect',
        x: MARGIN_X + 1,
        y: y + 1,
        width: width - 2,
        height: headerH - 1,
        fill: isDark ? palette.tableHeaderBg : '#EDF2F7',
      });
      out.push({
        kind: 'line',
        x1: MARGIN_X,
        y1: y + headerH,
        x2: MARGIN_X + width,
        y2: y + headerH,
        stroke: palette.divider,
        strokeWidth: 1.2,
      });
      out.push({
        kind: 'text',
        x: MARGIN_X + codePadX,
        y: y + 36,
        content: titleText || 'FACT CHECK / DIFF',
        fontFamily: MONO_FONT_STACK,
        fontSize: 20,
        fontWeight: 700,
        fill: palette.inkPrimary,
        letterSpacing: 0.6,
      });

      y += headerH;

      // Custom group legend labels (so +/- NEVER silently implies proof)
      // Semantic red/green are intentionally preserved independently of highlight accent
      if (legendH > 0) {
        legendRows.forEach((row, rIdx) => {
          let lx = MARGIN_X + codePadX;
          const ry = y + legendPadY + rIdx * (legendPillH + legendGapY);
          for (const entry of row) {
            out.push({
              kind: 'rect',
              x: lx,
              y: ry,
              width: entry.pw,
              height: legendPillH,
              rx: 4,
              fill: entry.item.bg,
            });
            out.push({
              kind: 'text',
              x: lx + 11,
              y: ry + 22,
              content: entry.txt,
              fontFamily: MONO_FONT_STACK,
              fontSize: legendFontSize,
              fontWeight: 700,
              fill: entry.item.ink,
            });
            lx += entry.pw + legendGapX;
          }
        });
        out.push({
          kind: 'line',
          x1: MARGIN_X,
          y1: y + legendH,
          x2: MARGIN_X + width,
          y2: y + legendH,
          stroke: palette.divider,
          strokeWidth: 1,
        });
        y += legendH;
      }

      y += panelTopRowPad;

      wrappedLines.forEach((entry) => {
        const rowH = entry.lines.length * monoLineHeight + rowPadY;
        const isMinus = entry.kind === 'minus';
        const isPlus = entry.kind === 'plus';

        if (isMinus || isPlus) {
          out.push({
            kind: 'rect',
            x: MARGIN_X + 2,
            y,
            width: width - 4,
            height: rowH,
            fill: isMinus
              ? isDark
                ? '#3B1920'
                : '#FEF2F2'
              : isDark
                ? '#113128'
                : '#F0FDF4',
          });
          // Left semantic edge bar
          out.push({
            kind: 'rect',
            x: MARGIN_X + 2,
            y,
            width: 6,
            height: rowH,
            fill: isMinus
              ? isDark
                ? '#F87171'
                : '#DC2626'
              : isDark
                ? '#4ADE80'
                : '#16A34A',
          });
        }

        const sym = isMinus ? '−' : isPlus ? '+' : '·';
        const symInk = isMinus
          ? isDark
            ? '#FCA5A5'
            : '#B91C1C'
          : isPlus
            ? isDark
              ? '#86EFAC'
              : '#15803D'
            : isDark
              ? '#94A3B8'
              : '#64748B';
        const textInk = isMinus
          ? isDark
            ? '#FEE2E2'
            : '#7F1D1D'
          : isPlus
            ? isDark
              ? '#DCFCE7'
              : '#14532D'
            : palette.inkPrimary;

        const firstLineY = y + rowPadY / 2 + monoFontSize * 0.85;
        out.push({
          kind: 'text',
          x: MARGIN_X + codePadX + 6,
          y: firstLineY,
          content: sym,
          fontFamily: MONO_FONT_STACK,
          fontSize: monoFontSize + 2,
          fontWeight: 700,
          fill: symInk,
        });

        entry.lines.forEach((ln, lIdx) => {
          out.push({
            kind: 'text',
            x: MARGIN_X + codePadX + gutterW,
            y: firstLineY + lIdx * monoLineHeight,
            content: ln,
            fontFamily: MONO_FONT_STACK,
            fontSize: monoFontSize,
            fontWeight: isMinus || isPlus ? 700 : 500,
            fill: textInk,
          });
        });

        y += rowH;
      });

      if (concWrap && concWrap.lines.length > 0) {
        const concStartY = startY + panelH + concGap;
        out.push({
          kind: 'rect',
          x: MARGIN_X,
          y: concStartY + 3,
          width: 5,
          height: concWrap.lines.length * concLineHeight - 6,
          fill: palette.accent,
        });
        const base = concStartY + concFontSize * 0.86;
        concWrap.lines.forEach((ln, idx) => {
          out.push({
            kind: 'text',
            x: MARGIN_X + 22,
            y: base + idx * concLineHeight,
            content: ln,
            fontFamily: BODY_FONT_STACK,
            fontSize: concFontSize,
            fontWeight: 600,
            fill: palette.inkPrimary,
          });
        });
      }
    },
  };
}

function measureBars(
  block: BarsBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  return measureChartBlock(block, palette, issues, measure, CHART_LAYOUT_CONFIG);
}

interface MeasuredCard {
  block: ComparisonBlock;
  width: number;
  x: number;
  labelLine: string | null;
  titleFontSize: number;
  titleLineHeight: number;
  titleLines: string[];
  bodyLines: Array<{ text: string; isBullet: boolean }>;
  bodyFontSize: number;
  bodyLineHeight: number;
  padX: number;
  padY: number;
  naturalHeight: number;
}

function measureComparisonCard(
  block: ComparisonBlock,
  x: number,
  width: number,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredCard {
  const padX = block.layout?.padding ?? 28;
  const padY = padX - 2;
  const innerW = width - padX * 2;
  const isHalf = width <= CONTENT_WIDTH / 2;

  const rawLabel = block.label.trim();
  let labelLine: string | null = null;
  let labelHeight = 0;

  if (rawLabel) {
    const labelText = rawLabel.toUpperCase();
    const labelWrap = wrapText(
      labelText,
      innerW - 22,
      15,
      1,
      { mono: true, bold: true, letterSpacing: 1.8 },
      measure,
    );
    if (labelWrap.clipped) {
      issues.push({
        section: 'comparison',
        blockId: block.id,
        label: `Card "${rawLabel.slice(0, 18)}"`,
        message: 'Comparison card label is too long and clips.',
      });
    }
    labelLine = labelWrap.lines[0] ?? '';
    labelHeight = 28;
  }

  const rawTitle = block.title.trim();
  let titleFontSize = isHalf ? 30 : 34;
  let titleLineHeight = isHalf ? 38 : 42;
  let titleLines: string[] = [];
  let titleHeight = 0;

  if (rawTitle) {
    const sizes = isHalf
      ? [
          { fontSize: 30, lineHeight: 38, maxLines: 3 },
          { fontSize: 26, lineHeight: 34, maxLines: 4 },
          { fontSize: 23, lineHeight: 30, maxLines: 4 },
        ]
      : [
          { fontSize: 34, lineHeight: 42, maxLines: 3 },
          { fontSize: 28, lineHeight: 35, maxLines: 3 },
        ];

    let chosen = sizes[0];
    let wrap = wrapText(
      rawTitle,
      innerW,
      chosen.fontSize,
      chosen.maxLines,
      { display: true, bold: true, weight: 800, letterSpacing: -0.4 },
      measure,
    );
    for (let i = 1; i < sizes.length && wrap.clipped; i += 1) {
      chosen = sizes[i];
      wrap = wrapText(
        rawTitle,
        innerW,
        chosen.fontSize,
        chosen.maxLines,
        { display: true, bold: true, weight: 800, letterSpacing: -0.4 },
        measure,
      );
    }
    if (wrap.clipped) {
      issues.push({
        section: 'comparison',
        blockId: block.id,
        label: `Card "${(rawLabel || rawTitle).slice(0, 20)}"`,
        message: `Card title clips at ${plural(wrap.totalLines, 'line')} (max ${plural(wrap.maxLines, 'line')}). Shorten it to export.`,
      });
    }
    titleFontSize = chosen.fontSize;
    titleLineHeight = chosen.lineHeight;
    titleLines = wrap.lines;
    titleHeight = titleLines.length * titleLineHeight;
  }

  const rawBodyLines = block.body
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const bodyFontSize = isHalf ? 26 : 27;
  const bodyLineHeight = isHalf ? 36 : 38;
  const maxTotalBodyLines = 9;
  const bulletIndent = 20;
  const bodyLines: Array<{ text: string; isBullet: boolean }> = [];
  let totalRawWrapped = 0;

  for (const rawLine of rawBodyLines) {
    const cleaned = rawLine.replace(/^[-•*]\s+/, '');
    const wrap = wrapText(
      cleaned,
      innerW - bulletIndent,
      bodyFontSize,
      maxTotalBodyLines,
      { weight: 400 },
      measure,
    );
    totalRawWrapped += wrap.totalLines;
    wrap.lines.forEach((line, idx) => {
      if (bodyLines.length < maxTotalBodyLines) {
        bodyLines.push({ text: line, isBullet: idx === 0 });
      }
    });
  }

  if (totalRawWrapped > maxTotalBodyLines) {
    issues.push({
      section: 'comparison',
      blockId: block.id,
      label: `Card "${(rawLabel || rawTitle || 'Comparison').slice(0, 20)}"`,
      message: `Card notes clip at ${plural(totalRawWrapped, 'line')} (max ${plural(maxTotalBodyLines, 'line')}). Shorten them to export.`,
    });
  }

  const gapAfterLabel = labelLine && (titleLines.length > 0 || bodyLines.length > 0) ? 12 : 0;
  const gapAfterTitle = titleLines.length > 0 && bodyLines.length > 0 ? 24 : 0;
  const bodyHeight =
    bodyLines.length > 0
      ? bodyLines.length * bodyLineHeight + Math.max(0, rawBodyLines.length - 1) * 10
      : 0;

  const naturalHeight =
    padY * 2 + labelHeight + gapAfterLabel + titleHeight + gapAfterTitle + bodyHeight;

  return {
    block,
    width,
    x,
    labelLine,
    titleFontSize,
    titleLineHeight,
    titleLines,
    bodyLines,
    bodyFontSize,
    bodyLineHeight,
    padX,
    padY,
    naturalHeight,
  };
}

function measureComparisonRow(
  cards: ComparisonBlock[],
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const isPair = cards.length === 2;
  // Each neighbor contributes half the gutter. Keep the pair centered.
  const gap = cards.reduce((sum, card) => sum + 12 * (card.layout?.spacing ?? 100) / 100, 0);
  const slot = isPair ? (CONTENT_WIDTH - gap) / 2 : CONTENT_WIDTH;
  const widths = cards.map((card) => slot * (card.layout?.width ?? 100) / 100);
  const left = isPair ? (CONTENT_WIDTH - widths[0] - widths[1] - gap) / 2 : 0;

  const measured = cards.map((card, idx) =>
    measureComparisonCard(
      card,
      MARGIN_X + left + idx * (widths[0] + gap),
      widths[idx],
      issues,
      measure,
    ),
  );

  const rowHeight = Math.max(...measured.map((c) => c.naturalHeight), 152);

  return {
    kind: 'comparison-row',
    cardSpacing: (cards[0].layout?.spacing ?? 100) / 10,
    height: rowHeight,
    draw(startY, out) {
      measured.forEach((card) => {
        const variant = card.block.variant ?? 'default';
        const isFeatured = variant === 'featured';
        const isMuted = variant === 'muted';
        const isDarkCard = palette.id === 'blueprint';

        // Hard subtle offset ONLY on featured panel across all themes
        if (isFeatured) {
          out.push({
            kind: 'rect',
            x: card.x + 4,
            y: startY + 4,
            width: card.width,
            height: rowHeight,
            rx: 4,
            fill: isDarkCard ? '#071120' : palette.inkPrimary,
          });
        }

        // Card background
        out.push({
          kind: 'rect',
          x: card.x,
          y: startY,
          width: card.width,
          height: rowHeight,
          rx: 4,
          fill: isMuted ? (isDarkCard ? '#102440' : '#F1F5F9') : palette.surface,
        });

        // Clean inner top accent stripe on featured/normal cards (never cuts across border corners)
        if (isFeatured || !isMuted) {
          out.push({
            kind: 'rect',
            x: card.x + 1,
            y: startY + 1,
            width: card.width - 2,
            height: isFeatured ? 7 : 3,
            rx: 2,
            fill: isFeatured ? palette.accent : palette.cardTopRule,
          });
        }

        // Crisp outer card stroke drawn last so corners stay razor-sharp
        out.push({
          kind: 'rect',
          x: card.x,
          y: startY,
          width: card.width,
          height: rowHeight,
          rx: 4,
          fill: 'none',
          stroke: isFeatured
            ? isDarkCard
              ? palette.accent
              : palette.inkPrimary
            : palette.surfaceBorder,
          strokeWidth: isFeatured ? 2 : 1.25,
        });

        let cy = startY + card.padY;

        if (card.labelLine) {
          out.push({
            kind: 'rect',
            x: card.x + card.padX,
            y: cy + 5,
            width: 9,
            height: 9,
            fill: isFeatured ? palette.accent : isMuted ? '#94A3B8' : palette.cardBullet,
          });
          out.push({
            kind: 'text',
            x: card.x + card.padX + 18,
            y: cy + 15,
            content: card.labelLine,
            fontFamily: MONO_FONT_STACK,
            fontSize: 15,
            fontWeight: 700,
            fill: isMuted ? (isDarkCard ? '#9FB6D4' : '#64748B') : palette.cardLabelInk,
            letterSpacing: 1.8,
          });
          cy += 28 + (card.titleLines.length > 0 || card.bodyLines.length > 0 ? 12 : 0);
        }

        if (card.titleLines.length > 0) {
          const titleBase = cy + card.titleFontSize * 0.86;
          card.titleLines.forEach((line, idx) => {
            out.push({
              kind: 'text',
              x: card.x + card.padX,
              y: titleBase + idx * card.titleLineHeight,
              content: line,
              fontFamily: DISPLAY_FONT_STACK,
              fontSize: card.titleFontSize,
              fontWeight: 800,
              fill: isMuted ? (isDarkCard ? '#D5E2F5' : '#475569') : palette.inkPrimary,
              letterSpacing: -0.4,
            });
          });
          cy +=
            card.titleLines.length * card.titleLineHeight +
            (card.bodyLines.length > 0 ? 16 : 0);

          if (card.bodyLines.length > 0) {
            out.push({
              kind: 'line',
              x1: card.x + card.padX,
              y1: cy - 8,
              x2: card.x + card.width - card.padX,
              y2: cy - 8,
              stroke: palette.divider,
              strokeWidth: 1,
            });
            cy += 8;
          }
        }

        if (card.bodyLines.length > 0) {
          const bodyBase = cy + card.bodyFontSize * 0.83;
          let extraY = 0;
          card.bodyLines.forEach((entry, idx) => {
            if (idx > 0 && entry.isBullet) {
              extraY += 10;
            }
            const y = bodyBase + idx * card.bodyLineHeight + extraY;
            if (entry.isBullet) {
              out.push({
                kind: 'rect',
                x: card.x + card.padX + 2,
                y: y - 10,
                width: 6,
                height: 6,
                fill: isFeatured ? palette.accent : isMuted ? '#94A3B8' : palette.cardBullet,
              });
            }
            out.push({
              kind: 'text',
              x: card.x + card.padX + 20,
              y,
              content: entry.text,
              fontFamily: BODY_FONT_STACK,
              fontSize: card.bodyFontSize,
              fontWeight: 400,
              fill: isMuted ? (isDarkCard ? '#9FB6D4' : '#475569') : palette.inkSecondary,
            });
          });
        }
      });
    },
  };
}

function measureTable(
  block: TableBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const width = blockWidth(block);
  const colCount = Math.max(block.headers.length, 1);
  const weights = block.headers.length ? columnWeights(block) : [100];
  const total = weights.reduce((sum, value) => sum + value, 0);
  const colWidths = weights.map((value) => width * value / total);
  const colStarts: number[] = [];
  let accX = MARGIN_X;
  for (let i = 0; i < colCount; i += 1) {
    colStarts.push(accX);
    accX += colWidths[i];
  }
  const numericSet = new Set(block.numericCols ?? []);
  const cellPadX = colCount >= 5 ? 14 : colCount === 4 ? 18 : 20;
  const cellPadY = block.layout?.padding ?? 20;
  if (colWidths.some((w) => w < 2 * cellPadX + 40)) {
    issues.push({ section: 'table', blockId: block.id, label: 'Column too narrow',
      message: 'Widen the narrowest column or increase the table width.' });
  }

  if (colCount > 6) {
    issues.push({
      section: 'table',
      blockId: block.id,
      label: 'Table',
      message: `Table has ${colCount} columns (max 6 columns fit cleanly at 1080px). Remove a column to export.`,
    });
  }

  const headerFontSize = colCount >= 5 ? 19 : colCount === 4 ? 22 : 24;
  const headerLineHeight = headerFontSize + 8;
  const cellFontSize = colCount >= 5 ? 22 : colCount === 4 ? 25 : 27;
  const cellLineHeight = cellFontSize + 10;

  const titleText = block.title.trim();
  const titleHeight = titleText ? 32 : 0;
  let titleWrapLines: string[] = [];
  if (titleText) {
    const tWrap = wrapText(
      titleText.toUpperCase(),
      width,
      15,
      1,
      { mono: true, bold: true, letterSpacing: 1.8 },
      measure,
    );
    if (tWrap.clipped) {
      issues.push({
        section: 'table',
        blockId: block.id,
        label: 'Table title',
        message: 'Table title is too long for one line and clips.',
      });
    }
    titleWrapLines = tWrap.lines;
  }

  let headerClipped = false;
  const wrappedHeaders = Array.from({ length: colCount }, (_, cIdx) => {
    const raw = (block.headers[cIdx] ?? '').trim();
    const innerColW = Math.max(colWidths[cIdx] - cellPadX * 2, 40);
    const wrap = wrapText(
      raw,
      innerColW,
      headerFontSize,
      2,
      { bold: true, weight: 700 },
      measure,
    );
    if (wrap.clipped || wrap.overflowedToken) headerClipped = true;
    return wrap.lines.length > 0 ? wrap.lines : [''];
  });

  if (headerClipped) {
    issues.push({
      section: 'table',
      blockId: block.id,
      label: 'Table headers',
      message: 'One or more table headers clip or exceed their column width. Shorten them or adjust column widths.',
    });
  }

  const maxHeaderLines = Math.max(...wrappedHeaders.map((h) => h.length), 1);
  const headerHeight = Math.max(
    40,
    maxHeaderLines * headerLineHeight + cellPadY * 2 - 4,
  );

  const maxCellLines = 4;
  let bodyClipped = false;
  const wrappedRows = block.rows.map((row) => {
    const cells = Array.from({ length: colCount }, (_, cIdx) => {
      const raw = (row[cIdx] ?? '').trim();
      const innerColW = Math.max(colWidths[cIdx] - cellPadX * 2, 40);
      const wrap = wrapText(
        raw,
        innerColW,
        cellFontSize,
        maxCellLines,
        { bold: cIdx === 0, weight: cIdx === 0 ? 700 : 400 },
        measure,
      );
      if (wrap.clipped) bodyClipped = true;
      return wrap.lines.length > 0 ? wrap.lines : [''];
    });
    const maxLines = Math.max(...cells.map((c) => c.length), 1);
    const height = Math.max(
      44,
      maxLines * cellLineHeight + cellPadY * 2 - 2,
    );
    return { cells, height };
  });

  if (bodyClipped) {
    issues.push({
      section: 'table',
      blockId: block.id,
      label: 'Table cells',
      message: `One or more table cells clip beyond ${maxCellLines} lines. Shorten cell text or widen the column.`,
    });
  }

  const totalBodyHeight = wrappedRows.reduce((sum, r) => sum + r.height, 0);
  const totalHeight = titleHeight + headerHeight + totalBodyHeight;
  const hl = block.highlightCell ?? null;
  const hlRow = typeof block.highlightRow === 'number' ? block.highlightRow : null;

  return {
    kind: 'table',
    height: totalHeight,
    draw(startY, out) {
      // Unified printed editorial table across all four themes (Sky Paper geometry)
      let y = startY;
      if (titleHeight > 0) {
        out.push({
          kind: 'text',
          x: MARGIN_X,
          y: y + 14,
          content: titleWrapLines[0] ?? '',
          fontFamily: MONO_FONT_STACK,
          fontSize: 15,
          fontWeight: 700,
          fill: palette.tableTitleInk,
          letterSpacing: 1.8,
        });
        y += titleHeight;
      }

      const headerStartY = y;

      out.push({
        kind: 'rect',
        x: MARGIN_X,
        y,
        width,
        height: headerHeight,
        fill: palette.tableHeaderBg,
      });
      out.push({
        kind: 'line',
        x1: MARGIN_X,
        y1: y,
        x2: MARGIN_X + width,
        y2: y,
        stroke: palette.inkPrimary,
        strokeWidth: 2,
      });

      wrappedHeaders.forEach((lines, cIdx) => {
        const isNumeric = numericSet.has(cIdx);
        const cellX = isNumeric
          ? colStarts[cIdx] + colWidths[cIdx] - cellPadX
          : colStarts[cIdx] + cellPadX;
        const textH = lines.length * headerLineHeight;
        const firstBase = y + (headerHeight - textH) / 2 + headerFontSize * 0.84;
        lines.forEach((line, lIdx) => {
          out.push({
            kind: 'text',
            x: cellX,
            y: firstBase + lIdx * headerLineHeight,
            content: line,
            fontFamily: BODY_FONT_STACK,
            fontSize: headerFontSize,
            fontWeight: 700,
            fill: palette.tableHeaderInk,
            textAnchor: isNumeric ? 'end' : 'start',
          });
        });
      });

      y += headerHeight;

      out.push({
        kind: 'line',
        x1: MARGIN_X,
        y1: y,
        x2: MARGIN_X + width,
        y2: y,
        stroke: palette.id === 'blueprint' ? palette.surfaceBorder : '#94A3B8',
        strokeWidth: 1.5,
      });

      wrappedRows.forEach((row, rIdx) => {
        const isRowFeatured = hlRow === rIdx;

        if (isRowFeatured) {
          out.push({
            kind: 'rect',
            x: MARGIN_X,
            y: y + 1,
            width,
            height: row.height - 2,
            fill: palette.accentSoft,
          });
          out.push({
            kind: 'rect',
            x: MARGIN_X,
            y: y + 1,
            width: 5,
            height: row.height - 2,
            fill: palette.accent,
          });
        }

        if (rIdx > 0) {
          out.push({
            kind: 'line',
            x1: MARGIN_X,
            y1: y,
            x2: MARGIN_X + width,
            y2: y,
            stroke: palette.divider,
            strokeWidth: 1.2,
          });
        }

        row.cells.forEach((lines, cIdx) => {
          const isHighlighted = Boolean(hl && hl.row === rIdx && hl.col === cIdx);
          const isNumeric = numericSet.has(cIdx);
          const colStartX = colStarts[cIdx];
          const cw = colWidths[cIdx];

          if (isHighlighted) {
            out.push({
              kind: 'rect',
              x: colStartX + 4,
              y: y + 5,
              width: cw - 8,
              height: row.height - 10,
              rx: 3,
              fill: palette.accent,
            });
          }

          const cellX = isNumeric ? colStartX + cw - cellPadX : colStartX + cellPadX;
          const textH = lines.length * cellLineHeight;
          const firstBase = y + (row.height - textH) / 2 + cellFontSize * 0.82;
          lines.forEach((line, lIdx) => {
            if (!line) return;
            out.push({
              kind: 'text',
              x: cellX,
              y: firstBase + lIdx * cellLineHeight,
              content: line,
              fontFamily: isNumeric ? MONO_FONT_STACK : BODY_FONT_STACK,
              fontSize: isNumeric ? cellFontSize - 2 : cellFontSize,
              fontWeight: isHighlighted || isRowFeatured || cIdx === 0 ? 700 : 400,
              fill: isHighlighted
                ? palette.accentContrast
                : cIdx === 0 || isRowFeatured
                  ? palette.inkPrimary
                  : palette.inkSecondary,
              textAnchor: isNumeric ? 'end' : 'start',
            });
          });
        });

        y += row.height;
      });

      out.push({
        kind: 'line',
        x1: MARGIN_X,
        y1: y,
        x2: MARGIN_X + width,
        y2: y,
        stroke: palette.divider,
        strokeWidth: 1.2,
      });

      if (colCount >= 2) {
        const dividerX = colStarts[1];
        out.push({
          kind: 'line',
          x1: dividerX,
          y1: headerStartY,
          x2: dividerX,
          y2: y,
          stroke: palette.divider,
          strokeWidth: 1.2,
          strokeOpacity: 0.9,
        });
      }
    },
  };
}

function measureTags(
  block: TagsBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const width = blockWidth(block);
  const type = typography(block);
  const cleanTags = block.items.map((t) => t.trim()).filter(Boolean);
  const fontSize = type.size(16);
  const letterSpacing = 1.4;
  const padX = type.space(16);
  const tagHeight = fontSize + type.space(22);
  const gapX = type.space(10);
  const gapY = type.space(10);
  const maxRows = Math.ceil(ARTBOARD_HEIGHT / (tagHeight + gapY));

  interface PlacedTag {
    text: string;
    x: number;
    yOffset: number;
    width: number;
  }

  const placed: PlacedTag[] = [];
  let row = 0;
  let cursorX = 0;
  let clipped = false;

  for (const rawTag of cleanTags) {
    const label = rawTag.toUpperCase();
    const textW = measure(label, fontSize, {
      mono: true,
      bold: true,
      letterSpacing,
    });
    const tagW = Math.min(width, Math.ceil(textW + padX * 2));

    if (textW + padX * 2 > width) {
      clipped = true;
    }

    if (cursorX > 0 && cursorX + tagW > width) {
      row += 1;
      cursorX = 0;
    }

    if (row >= maxRows) {
      clipped = true;
      continue;
    }

    placed.push({
      text: label,
      x: MARGIN_X + cursorX,
      yOffset: row * (tagHeight + gapY),
      width: tagW,
    });
    cursorX += tagW + gapX;
  }

  if (clipped) {
    issues.push({
      section: 'tags',
      blockId: block.id,
      label: 'Tags',
      message: `Tags overflow past ${plural(maxRows, 'row')} or exceed the artboard width.`,
    });
  }

  const totalRows = placed.length > 0 ? row + 1 : 0;
  const cappedRows = Math.min(totalRows, maxRows);
  const height = cappedRows > 0 ? cappedRows * tagHeight + (cappedRows - 1) * gapY : 0;

  return {
    kind: 'tags',
    height,
    draw(startY, out) {
      for (const tag of placed) {
        const y = startY + tag.yOffset;
        out.push({
          kind: 'rect',
          x: tag.x,
          y,
          width: tag.width,
          height: tagHeight,
          rx: 5,
          fill: palette.tagBg,
          stroke: palette.tagStroke,
          strokeWidth: 1.2,
        });
        out.push({
          kind: 'text',
          x: tag.x + tag.width / 2,
          y: y + tagHeight / 2 + fontSize * (5.5 / 16),
          content: tag.text,
          fontFamily: MONO_FONT_STACK,
          fontSize,
          fontWeight: 700,
          fill: palette.tagInk,
          textAnchor: 'middle',
          letterSpacing,
        });
      }
    },
  };
}

function measureOptionalFooterNote(
  label: string,
  text: string,
  palette: ThemePalette,
  section: string,
  issues: LayoutIssue[],
  measure: TextMeasurer,
): MeasuredItem {
  const fontSize = label === 'TAKEAWAY' ? 27 : 26;
  const lineHeight = label === 'TAKEAWAY' ? 40 : 38;
  const wrap = wrapText(text.trim(), CONTENT_WIDTH, fontSize, 4, { bold: false, weight: 600 }, measure);
  if (wrap.clipped) {
    issues.push({
      section,
      label,
      message: `${label} clips beyond 4 lines. Shorten it to export.`,
    });
  }
  const headerBand = 40;
  return {
    kind: 'takeaway',
    height: headerBand + wrap.lines.length * lineHeight,
    draw(startY, out) {
      out.push({
        kind: 'line',
        x1: MARGIN_X,
        y1: startY,
        x2: ARTBOARD_WIDTH - MARGIN_X,
        y2: startY,
        stroke: label === 'TAKEAWAY' ? palette.inkPrimary : palette.divider,
        strokeWidth: label === 'TAKEAWAY' ? 1.5 : 1.2,
      });
      out.push({
        kind: 'text',
        x: MARGIN_X,
        y: startY + 25,
        content: label,
        fontFamily: MONO_FONT_STACK,
        fontSize: 14,
        fontWeight: 700,
        fill: palette.inkMuted,
        letterSpacing: 1.8,
      });
      const base = startY + headerBand + fontSize * 0.85;
      wrap.lines.forEach((ln, idx) => {
        out.push({
          kind: 'text',
          x: MARGIN_X,
          y: base + idx * lineHeight,
          content: ln,
          fontFamily: BODY_FONT_STACK,
          fontSize,
          fontWeight: 600,
          fill: palette.inkPrimary,
        });
      });
    },
  };
}

function collectMeasuredBlocks(
  visibleBlocks: PostBlock[],
  isMinimalPost: boolean,
  comparisonLayout: ComparisonLayout,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
  images?: ReadonlyMap<string, ImageRecord>,
): MeasuredItem[] {
  const measuredItems: MeasuredItem[] = [];
  let idx = 0;
  while (idx < visibleBlocks.length) {
    const block = visibleBlocks[idx];
    const prev = idx > 0 ? visibleBlocks[idx - 1] : null;

    if (block.type === 'headline') {
      measuredItems.push(measureHeadline(block, isMinimalPost, palette, issues, measure));
      idx += 1;
    } else if (block.type === 'body') {
      if (prev && prev.type === 'table') {
        measuredItems.push(measureTakeaway(block, palette, issues, measure));
      } else {
        measuredItems.push(measureBody(block, palette, issues, measure));
      }
      idx += 1;
    } else if (block.type === 'tags') {
      const item = measureTags(block, palette, issues, measure);
      if (item.height > 0) measuredItems.push(item);
      idx += 1;
    } else if (block.type === 'comparison') {
      const next = visibleBlocks[idx + 1];
      if (comparisonLayout === 'side-by-side' && next && next.type === 'comparison') {
        measuredItems.push(measureComparisonRow([block, next], palette, issues, measure));
        idx += 2;
      } else {
        measuredItems.push(measureComparisonRow([block], palette, issues, measure));
        idx += 1;
      }
    } else if (block.type === 'table') {
      measuredItems.push(measureTable(block, palette, issues, measure));
      idx += 1;
    } else if (block.type === 'hero') {
      measuredItems.push(measureHero(block, palette, issues, measure));
      idx += 1;
    } else if (block.type === 'list') {
      const item = measureList(block, palette, issues, measure);
      if (item.height > 0) measuredItems.push(item);
      idx += 1;
    } else if (block.type === 'code') {
      measuredItems.push(measureCode(block, palette, issues, measure));
      idx += 1;
    } else if (block.type === 'bars') {
      const item = measureBars(block, palette, issues, measure);
      if (item.height > 0) measuredItems.push(item);
      idx += 1;
    } else if (block.type === 'image') {
      const item = measureImageBlock(block, images, palette, issues, measure, CHART_LAYOUT_CONFIG);
      if (item.height > 0) measuredItems.push(item);
      idx += 1;
    } else {
      idx += 1;
    }
  }
  return measuredItems;
}

/**
 * Pure, single-source-of-truth SVG layout engine for both live preview and exports.
 * Accepts an optional Canvas 2D TextMeasurer so wrapping in preview and PNG export
 * uses the exact same loaded Manrope, Source Sans 3, and JetBrains Mono metrics.
 */
function applyFontContextToPrimitives(
  primitives: SvgPrimitive[],
  fonts: FontContext,
): SvgPrimitive[] {
  if (fonts.headlineId === 'manrope' && fonts.bodyId === 'source-sans-3') {
    return primitives;
  }
  return primitives.map((primitive) => {
    if (primitive.kind !== 'text') return primitive;
    if (primitive.fontFamily === DISPLAY_FONT_STACK) {
      const isHeavy = (primitive.fontWeight ?? 400) >= 800;
      const mappedWeight = isHeavy ? fonts.headlineWeight : primitive.fontWeight;
      return {
        ...primitive,
        fontFamily: fonts.headlineStack,
        fontWeight: mappedWeight,
        runs: primitive.runs?.map((run) =>
          run.fontWeight && run.fontWeight >= 800
            ? { ...run, fontWeight: fonts.headlineWeight }
            : run,
        ),
      };
    }
    if (primitive.fontFamily === BODY_FONT_STACK) {
      return {
        ...primitive,
        fontFamily: fonts.bodyStack,
      };
    }
    return primitive;
  });
}

export function buildPostLayout(
  state: PostState,
  rawMeasure: TextMeasurer = estimateTextWidth,
  customFonts?: CustomFontRecord[],
  images?: ReadonlyMap<string, ImageRecord>,
): LayoutDocument {
  const fonts = resolveFontContext(state.headlineFont, state.bodyFont, customFonts);
  const measure: TextMeasurer = (text, fontSize, options = {}) => {
    if (options.mono) return rawMeasure(text, fontSize, options);
    if (options.display) {
      return rawMeasure(text, fontSize, {
        ...options,
        weight: options.weight === 800 ? fonts.headlineWeight : options.weight,
        fontFamily: options.fontFamily ?? fonts.headlineStack,
      });
    }
    return rawMeasure(text, fontSize, {
      ...options,
      fontFamily: options.fontFamily ?? fonts.bodyStack,
    });
  };
  const palette = resolveThemePalette(state.themeId, state.accentColor);
  const isSky = palette.id === 'sky';
  const primitives: SvgPrimitive[] = [];
  const issues: LayoutIssue[] = [];

  // 1. Background fill
  primitives.push({
    kind: 'rect',
    x: 0,
    y: 0,
    width: ARTBOARD_WIDTH,
    height: ARTBOARD_HEIGHT,
    fill: palette.canvasBg,
  });

  // 2. Grid (Sky Paper: single 54px square graph grid; other themes keep their themed grid & subtle outer frame)
  if (state.showGrid) {
    if (isSky) {
      addSkySquareGrid(primitives, palette.gridMinor);
    } else {
      addGridPrimitives(
        primitives,
        palette.gridMinor,
        palette.gridMinorOpacity,
        palette.gridMajor,
        palette.gridMajorOpacity,
      );
    }
  }
  if (!isSky) {
    addFrameAndTicks(primitives, palette.frameStroke, palette.cornerTick);
  }

  const displayName = state.name.trim() || 'Bobby';
  const displayHandle = state.handle.trim() || '@bobbycodes';
  const categoryTrimmed = state.category.trim();
  const sourceTrimmed = state.source.trim();
  const takeawayTrimmed = (state.takeaway ?? '').trim();
  const questionTrimmed = (state.question ?? '').trim();
  const comparisonLayout: ComparisonLayout =
    state.comparisonLayout === 'stacked' ? 'stacked' : 'side-by-side';
  const visibleBlocks = state.blocks.filter(isBlockVisible);

  const isMinimalPost =
    visibleBlocks.length > 0 &&
    visibleBlocks.every((b) => b.type === 'headline' || b.type === 'tags');

  // 3. Unified editorial masthead across ALL themes (Sky Paper geometry):
  // Category left (26px Mono 600), Bobby/@handle right (32px Headline 700 / 24px Mono)
  const mastheadCenterY = 86;
  const monogramSize = 54;
  const monogramX = ARTBOARD_WIDTH - MARGIN_X - monogramSize;
  const authorTextRight = monogramX - 16;
  const categoryTextX = MARGIN_X + 24;
  const minGutter = 40;
  const totalAvailableTextW = authorTextRight - categoryTextX - minGutter;

  const categoryFontSize = 26;
  const categoryLineHeight = 32;
  const categoryLetterSpacing = 0.8;
  const categoryMeasureOpts = {
    mono: true,
    weight: 600,
    letterSpacing: categoryLetterSpacing,
  };

  const nameFontSize = 32;
  const nameMeasureOpts = { display: true, bold: true, weight: 700 };
  const handleFontSize = 24;
  const handleLetterSpacing = -0.4;
  const handleMeasureOpts = {
    mono: true,
    weight: 500,
    letterSpacing: handleLetterSpacing,
  };

  const categoryText = categoryTrimmed.toUpperCase();
  const naturalCatW = categoryText
    ? measure(categoryText, categoryFontSize, categoryMeasureOpts)
    : 0;
  const naturalAuthorW = Math.max(
    measure(displayName, nameFontSize, nameMeasureOpts),
    measure(displayHandle, handleFontSize, handleMeasureOpts),
  );

  // Allocate horizontal widths cleanly so long category and long handle never collide
  let authorColW: number;
  let catColW: number;
  if (!categoryText) {
    authorColW = Math.min(totalAvailableTextW + minGutter, Math.max(220, naturalAuthorW));
    catColW = 0;
  } else if (naturalCatW + naturalAuthorW <= totalAvailableTextW) {
    authorColW = Math.max(200, Math.ceil(naturalAuthorW));
    catColW = totalAvailableTextW - authorColW;
  } else {
    const maxAuthorShare = Math.round(totalAvailableTextW * 0.52);
    authorColW = Math.min(maxAuthorShare, Math.max(200, Math.ceil(naturalAuthorW)));
    catColW = totalAvailableTextW - authorColW;
  }

  const nameWrap = wrapText(displayName, authorColW, nameFontSize, 1, nameMeasureOpts, measure);
  const handleWrap = wrapText(
    displayHandle,
    authorColW,
    handleFontSize,
    1,
    handleMeasureOpts,
    measure,
  );
  if (nameWrap.clipped || handleWrap.clipped) {
    issues.push({
      section: 'nameplate',
      label: 'Nameplate',
      message: 'Name or X handle is too long for the masthead and clips.',
    });
  }

  let categoryLines: string[] = [];
  if (categoryText) {
    const categoryWrap = wrapText(
      categoryText,
      catColW,
      categoryFontSize,
      2,
      categoryMeasureOpts,
      measure,
    );
    if (categoryWrap.clipped) {
      issues.push({
        section: 'category',
        label: 'Category',
        message: 'Category label is too long for the masthead and clips.',
      });
    }
    categoryLines = categoryWrap.lines;
  }

  const isTwoLineCategory = categoryLines.length >= 2;
  const effectiveCenterY = isTwoLineCategory ? mastheadCenterY + 6 : mastheadCenterY;
  const monogramY = effectiveCenterY - monogramSize / 2;

  if (categoryLines.length > 0) {
    const firstLineBaseline = isTwoLineCategory
      ? effectiveCenterY - 8
      : effectiveCenterY + 9;
    primitives.push({
      kind: 'rect',
      x: MARGIN_X,
      y: firstLineBaseline - 15,
      width: 12,
      height: 12,
      fill: palette.mastheadMark,
    });
    categoryLines.forEach((line, idx) => {
      if (!line) return;
      primitives.push({
        kind: 'text',
        x: categoryTextX,
        y: firstLineBaseline + idx * categoryLineHeight,
        content: line,
        fontFamily: MONO_FONT_STACK,
        fontSize: categoryFontSize,
        fontWeight: 600,
        fill: palette.inkSecondary,
        letterSpacing: categoryLetterSpacing,
      });
    });
  }

  primitives.push({
    kind: 'text',
    x: authorTextRight,
    y: effectiveCenterY - 6,
    content: nameWrap.lines[0] ?? '',
    fontFamily: DISPLAY_FONT_STACK,
    fontSize: nameFontSize,
    fontWeight: 700,
    fill: palette.inkPrimary,
    textAnchor: 'end',
  });
  primitives.push({
    kind: 'text',
    x: authorTextRight,
    y: effectiveCenterY + 23,
    content: handleWrap.lines[0] ?? '',
    fontFamily: MONO_FONT_STACK,
    fontSize: handleFontSize,
    fontWeight: 500,
    fill: palette.inkSecondary,
    letterSpacing: handleLetterSpacing,
    textAnchor: 'end',
  });

  primitives.push({
    kind: 'rect',
    x: monogramX,
    y: monogramY,
    width: monogramSize,
    height: monogramSize,
    rx: 8,
    fill: palette.monogramBg,
  });
  primitives.push({
    kind: 'text',
    x: monogramX + monogramSize / 2,
    y: effectiveCenterY + 8.5,
    content: getInitials(displayName),
    fontFamily: DISPLAY_FONT_STACK,
    fontSize: 24,
    fontWeight: 800,
    fill: palette.monogramInk,
    textAnchor: 'middle',
  });

  const mastheadRuleY = isTwoLineCategory ? 156 : 138;
  primitives.push({
    kind: 'line',
    x1: MARGIN_X,
    y1: mastheadRuleY,
    x2: ARTBOARD_WIDTH - MARGIN_X,
    y2: mastheadRuleY,
    stroke: palette.divider,
    strokeWidth: 1.5,
  });

  const contentStartY = mastheadRuleY + 34;
  const contentFloorY = sourceTrimmed ? 1244 : 1290;
  const availableHeight = contentFloorY - contentStartY;

  const measuredItems = collectMeasuredBlocks(
    visibleBlocks,
    isMinimalPost,
    comparisonLayout,
    palette,
    issues,
    measure,
    images,
  );

  if (takeawayTrimmed) {
    measuredItems.push(
      measureOptionalFooterNote('TAKEAWAY', takeawayTrimmed, palette, 'takeaway', issues, measure),
    );
  }
  if (questionTrimmed) {
    measuredItems.push(
      measureOptionalFooterNote('QUESTION', questionTrimmed, palette, 'question', issues, measure),
    );
  }

  const gapFor = (prev: MeasuredItem, next: MeasuredItem): number => {
    if (prev.kind === 'headline' && next.kind === 'table') return 32;
    if (prev.kind === 'headline' && next.kind === 'body') return 26;
    if (prev.kind === 'headline' && next.kind === 'list') return 28;
    if (prev.kind === 'headline' && next.kind === 'code') return 28;
    if (prev.kind === 'headline' && next.kind === 'tags') return 32;
    if (prev.kind === 'headline' && next.kind === 'comparison-row') return 30;
    if (prev.kind === 'comparison-row' && next.kind === 'comparison-row') {
      return (prev.cardSpacing ?? 10) + (next.cardSpacing ?? 10);
    }
    if (prev.kind === 'table' && next.kind === 'takeaway') return 32;
    if (next.kind === 'takeaway') return 30;
    return 30;
  };

  let totalHeight = 0;
  for (let k = 0; k < measuredItems.length; k += 1) {
    totalHeight += measuredItems[k].height;
    if (k < measuredItems.length - 1) {
      totalHeight += gapFor(measuredItems[k], measuredItems[k + 1]);
    }
  }

  if (totalHeight > availableHeight) {
    issues.push({
      section: 'layout',
      label: 'Vertical overflow',
      message: `Content exceeds the artboard height by ${Math.ceil(totalHeight - availableHeight)}px. Reduce spacing, text size or content to export.`,
    });
  }

  const topOffset = isMinimalPost
    ? Math.min(Math.round(Math.max(0, availableHeight - totalHeight) * 0.16), 88)
    : 0;

  let cursorY = contentStartY + topOffset;
  for (let k = 0; k < measuredItems.length; k += 1) {
    measuredItems[k].draw(cursorY, primitives);
    cursorY += measuredItems[k].height;
    if (k < measuredItems.length - 1) {
      cursorY += gapFor(measuredItems[k], measuredItems[k + 1]);
    }
  }

  if (sourceTrimmed) {
    const sourceLabel = `Source: ${sourceTrimmed}`;
    const sourceWrap = wrapText(
      sourceLabel,
      CONTENT_WIDTH,
      14,
      1,
      { mono: true, letterSpacing: 0.3 },
      measure,
    );
    if (sourceWrap.clipped) {
      issues.push({
        section: 'source',
        label: 'Source',
        message: 'Source citation is too long for one line and clips.',
      });
    }
    primitives.push({
      kind: 'text',
      x: MARGIN_X,
      y: Math.min(cursorY + 38, ARTBOARD_HEIGHT - 56),
      content: sourceWrap.lines[0] ?? '',
      fontFamily: MONO_FONT_STACK,
      fontSize: 14,
      fontWeight: 500,
      fill: palette.inkMuted,
      letterSpacing: 0.3,
    });
  }

  const docTitle = categoryTrimmed
    ? `${displayName} — ${categoryTrimmed}`
    : `${displayName} — Post`;

  return {
    width: ARTBOARD_WIDTH,
    height: ARTBOARD_HEIGHT,
    themeId: palette.id,
    background: palette.canvasBg,
    title: docTitle,
    primitives: applyFontContextToPrimitives(primitives, fonts),
    issues,
    hasClip: issues.length > 0,
  };
}
