import {
  computeChartDomain,
  computeFrequencyTicks,
  computeHistogramBins,
  formatChartClipNote,
  formatScaleWarning,
  formatTickValue,
  parseNumericObservations,
} from './chartMath';
import { computeImagePlacement, type ImageRecord } from './imageStore';
import { BODY_FONT_STACK, MONO_FONT_STACK, wrapText, type TextMeasurer } from './textWrap';
import { getContrastRatio, isValidHex } from './themes';
import type {
  BarsBlock,
  ChartType,
  ImageBlock,
  LayoutIssue,
  SvgPrimitive,
  ThemePalette,
} from './types';

export interface ChartLayoutConfig {
  marginX: number;
  contentWidth: number;
}

export interface RenderedBlockItem {
  kind: 'bars' | 'image';
  height: number;
  draw: (startY: number, out: SvgPrimitive[]) => void;
}

function resolveSeriesColor(block: BarsBlock, palette: ThemePalette): string {
  if (block.seriesColor && isValidHex(block.seriesColor)) {
    return block.seriesColor.toUpperCase();
  }
  return palette.accent;
}

function resolveChartStrokeForLightContrast(
  color: string,
  background: string,
  fallbackInk: string,
): string {
  return getContrastRatio(color, background) >= 2.1 ? color : fallbackInk;
}

function drawChartHeader(
  out: SvgPrimitive[],
  y: number,
  titleText: string,
  unitLabel: string,
  palette: ThemePalette,
  cfg: ChartLayoutConfig,
): number {
  if (!titleText && !unitLabel) return y;
  if (titleText) {
    out.push({
      kind: 'text',
      x: cfg.marginX,
      y: y + 16,
      content: titleText.toUpperCase(),
      fontFamily: MONO_FONT_STACK,
      fontSize: 16,
      fontWeight: 700,
      fill: palette.inkMuted,
      letterSpacing: 1.4,
    });
  }
  if (unitLabel) {
    out.push({
      kind: 'text',
      x: cfg.marginX + cfg.contentWidth,
      y: y + 16,
      content: unitLabel,
      fontFamily: MONO_FONT_STACK,
      fontSize: 14,
      fontWeight: 500,
      fill: palette.inkMuted,
      textAnchor: 'end',
    });
  }
  return y + 36;
}

function drawEmptyChartState(
  out: SvgPrimitive[],
  y: number,
  height: number,
  message: string,
  palette: ThemePalette,
  cfg: ChartLayoutConfig,
): void {
  const isDark = palette.id === 'blueprint';
  out.push({
    kind: 'rect',
    x: cfg.marginX,
    y,
    width: cfg.contentWidth,
    height,
    rx: 6,
    fill: isDark ? '#102440' : '#F1F5F9',
    stroke: palette.surfaceBorder,
    strokeWidth: 1.5,
  });
  out.push({
    kind: 'text',
    x: cfg.marginX + cfg.contentWidth / 2,
    y: y + height / 2 + 8,
    content: message,
    fontFamily: BODY_FONT_STACK,
    fontSize: 22,
    fontWeight: 500,
    fill: palette.inkMuted,
    textAnchor: 'middle',
  });
}

function measureHorizontalBars(
  block: BarsBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
  cfg: ChartLayoutConfig,
): RenderedBlockItem {
  const visibleItems = block.items.filter((it) => it.label.trim().length > 0);
  const titleText = block.title.trim();
  const unitLabel = (block.unitLabel ?? '').trim();
  const xAxisLabel = (block.xAxisLabel ?? '').trim();
  const showValues = block.showValues !== false;
  const isDark = palette.id === 'blueprint';
  const seriesColor = resolveSeriesColor(block, palette);
  const hasExplicitFeatured = visibleItems.some((it) => Boolean(it.featured));
  const hasNegative = visibleItems.some((it) => it.value < 0);

  const headerH = titleText || unitLabel ? 36 : 0;

  if (visibleItems.length === 0) {
    const emptyH = 156;
    return {
      kind: 'bars',
      height: headerH + emptyH,
      draw(startY, out) {
        const y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);
        drawEmptyChartState(
          out,
          y,
          emptyH,
          'No chart data yet. Add rows in the editor.',
          palette,
          cfg,
        );
      },
    };
  }

  const values = visibleItems.map((it) => it.value);
  const domain = computeChartDomain(values, {
    anchorZero: true,
    scaleMin: block.scaleMin,
    scaleMax: block.scaleMax,
    targetTicks: 5,
  });

  if (domain.invalidBounds) {
    const msg = formatScaleWarning(domain) ?? 'Scale min must be less than scale max.';
    issues.push({
      section: 'bars',
      blockId: block.id,
      label: titleText || 'Bar chart',
      message: msg,
    });
    const errH = 156;
    return {
      kind: 'bars',
      height: headerH + errH,
      draw(startY, out) {
        const y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);
        drawEmptyChartState(out, y, errH, msg, palette, cfg);
      },
    };
  }

  const labelColW = 224;
  const valueColW = showValues ? 112 : 0;
  const trackX = cfg.marginX + labelColW + 16;
  const trackW = cfg.contentWidth - labelColW - valueColW - (showValues ? 32 : 16);
  const heightScale = (block.layout?.plotHeight ?? 100) / 100;
  const rowH = 54 * heightScale;
  const rowGap = 14 * (block.layout?.spacing ?? 100) / 100;
  const clipNote = formatChartClipNote(domain);
  const showFullTicks =
    hasNegative ||
    domain.hasManualMin ||
    domain.min !== 0 ||
    domain.outOfRangeCount > 0;
  const footerH = xAxisLabel ? 56 : clipNote ? 48 : 30;
  const range = Math.max(1e-9, domain.max - domain.min);
  const xForValue = (v: number) => trackX + ((v - domain.min) / range) * trackW;
  const clampX = (x: number) => Math.max(trackX, Math.min(trackX + trackW, x));
  const rawZeroX = xForValue(0);
  const zeroVisible = domain.min <= 0 && domain.max >= 0;
  const anchorX = clampX(rawZeroX);
  const eps = Math.max(1e-9, range * 1e-9);

  let clippedAny = false;
  const prepared = visibleItems.map((it) => {
    const lWrap = wrapText(
      it.label.trim(),
      labelColW,
      23,
      2,
      { bold: Boolean(it.featured), weight: it.featured ? 700 : 600 },
      measure,
    );
    if (lWrap.clipped) clippedAny = true;
    const rawDisplay = it.displayValue?.trim() || formatTickValue(it.value);
    if (showValues && measure(rawDisplay, 20, { mono: true, weight: 700 }) > valueColW) {
      clippedAny = true;
    }
    const rawValX = xForValue(it.value);
    const clippedLow = it.value < domain.min - eps;
    const clippedHigh = it.value > domain.max + eps;
    return {
      item: it,
      lines: lWrap.lines,
      display: rawDisplay,
      valX: clampX(rawValX),
      clippedLow,
      clippedHigh,
    };
  });

  if (clippedAny) {
    issues.push({
      section: 'bars',
      blockId: block.id,
      label: titleText || 'Chart',
      message: 'Shorten the bar labels or displayed values to fit their columns.',
    });
  }

  const rowHeights = prepared.map((p) => (p.lines.length >= 2 ? Math.max(54, 64 * heightScale) : rowH));
  const barsH =
    rowHeights.reduce((sum, h) => sum + h, 0) +
    Math.max(0, prepared.length - 1) * rowGap;
  const height = headerH + barsH + footerH;

  return {
    kind: 'bars',
    height,
    draw(startY, out) {
      let y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);
      const barsTopY = y;

      prepared.forEach((entry, idx) => {
        if (idx > 0) y += rowGap;
        const thisRowH = rowHeights[idx];
        const barH = 34 * heightScale;
        const barY = y + (thisRowH - barH) / 2;

        // Label (1 or 2 wrapped lines)
        if (entry.lines.length >= 2) {
          entry.lines.slice(0, 2).forEach((ln, lIdx) => {
            out.push({
              kind: 'text',
              x: cfg.marginX,
              y: y + thisRowH / 2 - 7 + lIdx * 24,
              content: ln,
              fontFamily: BODY_FONT_STACK,
              fontSize: 21,
              fontWeight: entry.item.featured ? 700 : 600,
              fill: palette.inkPrimary,
            });
          });
        } else {
          out.push({
            kind: 'text',
            x: cfg.marginX,
            y: y + thisRowH / 2 + 8,
            content: entry.lines[0] ?? '',
            fontFamily: BODY_FONT_STACK,
            fontSize: 23,
            fontWeight: entry.item.featured ? 700 : 600,
            fill: palette.inkPrimary,
          });
        }

        // Subtle track
        out.push({
          kind: 'rect',
          x: trackX,
          y: barY,
          width: trackW,
          height: barH,
          rx: 3,
          fill: isDark ? '#1B3354' : '#EDF2F7',
        });

        // Proportional bar anchored at 0 (or clamped manual edge if 0 is outside manual scale)
        const barLeft = Math.min(anchorX, entry.valX);
        const barRight = Math.max(anchorX, entry.valX);
        const fillW = Math.max(0, Math.round((barRight - barLeft) * 100) / 100);
        const useAccent = hasExplicitFeatured ? Boolean(entry.item.featured) : true;
        const neutralBar = isDark ? '#9FB6D4' : '#334155';
        const barFill = useAccent ? seriesColor : neutralBar;

        if (fillW > 0.5) {
          out.push({
            kind: 'rect',
            x: barLeft,
            y: barY,
            width: fillW,
            height: barH,
            rx: 3,
            fill: barFill,
            stroke:
              useAccent && getContrastRatio(barFill, palette.canvasBg) < 1.8
                ? palette.inkPrimary
                : entry.item.featured
                  ? palette.inkPrimary
                  : undefined,
            strokeWidth:
              useAccent && (entry.item.featured || getContrastRatio(barFill, palette.canvasBg) < 1.8)
                ? 1.5
                : undefined,
          });
        }

        // Clear edge indicator marker when a value exceeds the manual scale
        if (entry.clippedHigh) {
          const ex = trackX + trackW;
          const midY = barY + barH / 2;
          out.push({
            kind: 'path',
            d: `M ${(ex - 2).toFixed(1)} ${(midY - 7).toFixed(1)} L ${(ex + 8).toFixed(1)} ${midY.toFixed(1)} L ${(ex - 2).toFixed(1)} ${(midY + 7).toFixed(1)} Z`,
            fill: isDark ? '#FCA5A5' : '#B42318',
          });
        }
        if (entry.clippedLow) {
          const ex = trackX;
          const midY = barY + barH / 2;
          out.push({
            kind: 'path',
            d: `M ${(ex + 2).toFixed(1)} ${(midY - 7).toFixed(1)} L ${(ex - 8).toFixed(1)} ${midY.toFixed(1)} L ${(ex + 2).toFixed(1)} ${(midY + 7).toFixed(1)} Z`,
            fill: isDark ? '#FCA5A5' : '#B42318',
          });
        }

        if (showValues) {
          out.push({
            kind: 'text',
            x: cfg.marginX + cfg.contentWidth,
            y: y + thisRowH / 2 + 8,
            content: entry.display,
            fontFamily: MONO_FONT_STACK,
            fontSize: 20,
            fontWeight: 700,
            fill: entry.clippedLow || entry.clippedHigh ? (isDark ? '#FCA5A5' : '#B42318') : palette.inkPrimary,
            textAnchor: 'end',
          });
        }

        y += thisRowH;
      });

      // Zero vertical baseline when 0 is strictly inside the visible scale and negative values exist
      if (zeroVisible && domain.min < 0) {
        out.push({
          kind: 'line',
          x1: anchorX,
          y1: barsTopY,
          x2: anchorX,
          y2: y + 4,
          stroke: palette.inkPrimary,
          strokeWidth: 1.5,
          strokeOpacity: 0.7,
        });
      }

      // Scale axis line + honest labels
      out.push({
        kind: 'line',
        x1: trackX,
        y1: y + 8,
        x2: trackX + trackW,
        y2: y + 8,
        stroke: isDark ? palette.surfaceBorder : '#94A3B8',
        strokeWidth: 1,
      });

      if (showFullTicks) {
        domain.ticks.forEach((tick, tIdx) => {
          const tx = xForValue(tick);
          const anchor =
            tIdx === 0 ? 'start' : tIdx === domain.ticks.length - 1 ? 'end' : 'middle';
          out.push({
            kind: 'line',
            x1: tx,
            y1: y + 4,
            x2: tx,
            y2: y + 11,
            stroke: isDark ? palette.surfaceBorder : '#94A3B8',
            strokeWidth: 1,
          });
          out.push({
            kind: 'text',
            x: tx,
            y: y + 26,
            content: formatTickValue(tick),
            fontFamily: MONO_FONT_STACK,
            fontSize: 13,
            fontWeight: Math.abs(tick) < eps ? 700 : 500,
            fill: palette.inkMuted,
            textAnchor: anchor,
          });
        });
      } else {
        out.push({
          kind: 'text',
          x: trackX,
          y: y + 26,
          content: formatTickValue(domain.min),
          fontFamily: MONO_FONT_STACK,
          fontSize: 13,
          fontWeight: 500,
          fill: palette.inkMuted,
        });
        out.push({
          kind: 'text',
          x: trackX + trackW,
          y: y + 26,
          content: `Scale max: ${formatTickValue(domain.max)}`,
          fontFamily: MONO_FONT_STACK,
          fontSize: 13,
          fontWeight: 500,
          fill: palette.inkMuted,
          textAnchor: 'end',
        });
      }

      if (xAxisLabel || clipNote) {
        const footerText =
          xAxisLabel && clipNote ? `${xAxisLabel} · ${clipNote}` : xAxisLabel || clipNote || '';
        out.push({
          kind: 'text',
          x: trackX + trackW / 2,
          y: y + 46,
          content: footerText,
          fontFamily: MONO_FONT_STACK,
          fontSize: 13,
          fontWeight: 600,
          fill: clipNote && !xAxisLabel ? (isDark ? '#FCA5A5' : '#B42318') : palette.inkSecondary,
          textAnchor: 'middle',
        });
      }
    },
  };
}

function measureVerticalBars(
  block: BarsBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
  cfg: ChartLayoutConfig,
): RenderedBlockItem {
  const visibleItems = block.items.filter((it) => it.label.trim().length > 0);
  const titleText = block.title.trim();
  const unitLabel = (block.unitLabel ?? '').trim();
  const xAxisLabel = (block.xAxisLabel ?? '').trim();
  const yAxisLabel = (block.yAxisLabel ?? '').trim();
  const showValues = block.showValues !== false;
  const isDark = palette.id === 'blueprint';
  const seriesColor = resolveSeriesColor(block, palette);
  const hasExplicitFeatured = visibleItems.some((it) => Boolean(it.featured));
  const headerH = titleText || unitLabel ? 36 : 0;

  if (visibleItems.length === 0) {
    const emptyH = 220;
    return {
      kind: 'bars',
      height: headerH + emptyH,
      draw(startY, out) {
        const y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);
        drawEmptyChartState(
          out,
          y,
          emptyH,
          'No chart data yet. Add categories and values in the editor.',
          palette,
          cfg,
        );
      },
    };
  }

  const values = visibleItems.map((it) => it.value);
  const domain = computeChartDomain(values, {
    anchorZero: true,
    scaleMin: block.scaleMin,
    scaleMax: block.scaleMax,
    targetTicks: 5,
  });

  if (domain.invalidBounds) {
    const msg = formatScaleWarning(domain) ?? 'Scale min must be less than scale max.';
    issues.push({
      section: 'bars',
      blockId: block.id,
      label: titleText || 'Bar chart',
      message: msg,
    });
    const errH = 220;
    return {
      kind: 'bars',
      height: headerH + errH,
      draw(startY, out) {
        const y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);
        drawEmptyChartState(out, y, errH, msg, palette, cfg);
      },
    };
  }

  const clipNote = formatChartClipNote(domain);
  const yAxisUnitH = yAxisLabel ? 24 : 0;
  const tickFontSize = 15;
  const maxTickW = Math.max(
    ...domain.ticks.map((t) =>
      measure(formatTickValue(t), tickFontSize, { mono: true, weight: 500 }),
    ),
    36,
  );
  const leftPad = Math.min(108, Math.ceil(maxTickW) + 18);
  const rightPad = 14;
  const plotX = cfg.marginX + leftPad;
  const plotW = cfg.contentWidth - leftPad - rightPad;
  const plotH = 224 * (block.layout?.plotHeight ?? 100) / 100;
  const labelOffset = 12 * ((block.layout?.spacing ?? 100) / 100 - 1);
  const topPad = showValues ? 32 : 14;

  const count = visibleItems.length;
  const slotW = plotW / count;
  const barW = Math.max(20, Math.min(116, slotW * 0.62));

  // Wrap x-axis category labels cleanly (up to 2 lines)
  const labelFontSize = count > 6 ? 16 : 19;
  const labelLineH = labelFontSize + 5;
  let clippedAny = false;
  let maxLabelLines = 1;
  const labelWraps = visibleItems.map((it) => {
    const w = wrapText(
      it.label.trim(),
      Math.max(44, slotW - 10),
      labelFontSize,
      2,
      { weight: it.featured ? 700 : 600 },
      measure,
    );
    if (w.clipped) clippedAny = true;
    maxLabelLines = Math.max(maxLabelLines, w.lines.length);
    return w.lines;
  });

  if (clippedAny) {
    issues.push({
      section: 'bars',
      blockId: block.id,
      label: titleText || 'Bar chart',
      message: 'One or more category labels clip on the X axis. Shorten them or reduce categories.',
    });
  }

  const labelBlockH = 14 + labelOffset + maxLabelLines * labelLineH;
  const xAxisLabelH = xAxisLabel || clipNote ? 28 : 0;
  const hasBelowValues =
    showValues && visibleItems.some((i) => i.value < 0 || i.value < domain.min);
  const bottomValPad = hasBelowValues ? 24 : 0;
  const totalHeight = headerH + yAxisUnitH + topPad + plotH + bottomValPad + labelBlockH + xAxisLabelH + 8;

  const range = Math.max(1e-9, domain.max - domain.min);
  const eps = Math.max(1e-9, range * 1e-9);
  const yForValue = (v: number, plotTop: number) =>
    plotTop + plotH - ((v - domain.min) / range) * plotH;
  const clampY = (yVal: number, plotTop: number) =>
    Math.max(plotTop, Math.min(plotTop + plotH, yVal));

  return {
    kind: 'bars',
    height: totalHeight,
    draw(startY, out) {
      let y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);

      if (yAxisLabel) {
        out.push({
          kind: 'text',
          x: cfg.marginX,
          y: y + 15,
          content: yAxisLabel,
          fontFamily: MONO_FONT_STACK,
          fontSize: 13,
          fontWeight: 600,
          fill: palette.inkSecondary,
        });
        y += yAxisUnitH;
      }

      const plotTop = y + topPad;
      const plotBottom = plotTop + plotH;
      const anchorY = clampY(yForValue(0, plotTop), plotTop);

      // Horizontal gridlines & Y ticks
      domain.ticks.forEach((tick) => {
        const ty = yForValue(tick, plotTop);
        const isZero = Math.abs(tick) < eps;
        out.push({
          kind: 'line',
          x1: plotX,
          y1: ty,
          x2: plotX + plotW,
          y2: ty,
          stroke: isZero ? palette.inkPrimary : isDark ? palette.surfaceBorder : '#CBD5E1',
          strokeWidth: isZero ? 1.8 : 1,
          strokeOpacity: isZero ? 0.85 : 0.75,
          strokeDasharray: isZero ? undefined : '4 4',
        });
        out.push({
          kind: 'text',
          x: plotX - 12,
          y: ty + 5,
          content: formatTickValue(tick),
          fontFamily: MONO_FONT_STACK,
          fontSize: tickFontSize,
          fontWeight: isZero ? 700 : 500,
          fill: palette.inkMuted,
          textAnchor: 'end',
        });
      });

      // Bars
      const neutralBar = isDark ? '#9FB6D4' : '#334155';
      const alertFill = isDark ? '#FCA5A5' : '#B42318';
      visibleItems.forEach((it, idx) => {
        const cx = plotX + slotW * idx + slotW / 2;
        const bx = cx - barW / 2;
        const clippedHigh = it.value > domain.max + eps;
        const clippedLow = it.value < domain.min - eps;
        const valY = clampY(yForValue(it.value, plotTop), plotTop);
        const barTop = Math.min(valY, anchorY);
        const barHeight = Math.max(0, Math.abs(anchorY - valY));

        const useAccent = hasExplicitFeatured ? Boolean(it.featured) : true;
        const fill = useAccent ? seriesColor : neutralBar;
        const lowContrast = getContrastRatio(fill, palette.canvasBg) < 1.8;

        if (barHeight > 0.5) {
          out.push({
            kind: 'rect',
            x: bx,
            y: barTop,
            width: barW,
            height: barHeight,
            rx: 3,
            fill,
            stroke: lowContrast || it.featured ? palette.inkPrimary : undefined,
            strokeWidth: lowContrast || it.featured ? 1.5 : undefined,
          });
        }

        // Clamped edge indicator arrows when outside manual scale
        if (clippedHigh) {
          out.push({
            kind: 'path',
            d: `M ${(cx - 7).toFixed(1)} ${(plotTop + 2).toFixed(1)} L ${cx.toFixed(1)} ${(plotTop - 8).toFixed(1)} L ${(cx + 7).toFixed(1)} ${(plotTop + 2).toFixed(1)} Z`,
            fill: alertFill,
          });
        }
        if (clippedLow) {
          out.push({
            kind: 'path',
            d: `M ${(cx - 7).toFixed(1)} ${(plotBottom - 2).toFixed(1)} L ${cx.toFixed(1)} ${(plotBottom + 8).toFixed(1)} L ${(cx + 7).toFixed(1)} ${(plotBottom - 2).toFixed(1)} Z`,
            fill: alertFill,
          });
        }

        if (showValues) {
          const display = it.displayValue?.trim() || formatTickValue(it.value);
          const isBelow = clippedLow || it.value < 0;
          out.push({
            kind: 'text',
            x: cx,
            y: isBelow
              ? Math.min(plotBottom + 24, valY + 22)
              : clippedHigh
                ? plotTop - 13
                : Math.max(plotTop - 8, barTop - 8),
            content: display,
            fontFamily: MONO_FONT_STACK,
            fontSize: count > 7 ? 14 : 17,
            fontWeight: 700,
            fill: clippedLow || clippedHigh ? alertFill : palette.inkPrimary,
            textAnchor: 'middle',
          });
        }

        // X category label
        const lines = labelWraps[idx];
        const labelTopY = plotBottom + bottomValPad + 26 + labelOffset;
        lines.forEach((ln, lIdx) => {
          out.push({
            kind: 'text',
            x: cx,
            y: labelTopY + lIdx * labelLineH,
            content: ln,
            fontFamily: BODY_FONT_STACK,
            fontSize: labelFontSize,
            fontWeight: it.featured ? 700 : 600,
            fill: palette.inkPrimary,
            textAnchor: 'middle',
          });
        });
      });

      if (xAxisLabel || clipNote) {
        const footerText =
          xAxisLabel && clipNote ? `${xAxisLabel} · ${clipNote}` : xAxisLabel || clipNote || '';
        out.push({
          kind: 'text',
          x: plotX + plotW / 2,
          y: plotBottom + bottomValPad + labelBlockH + 22,
          content: footerText,
          fontFamily: MONO_FONT_STACK,
          fontSize: 13,
          fontWeight: 600,
          fill: clipNote && !xAxisLabel ? alertFill : palette.inkSecondary,
          textAnchor: 'middle',
        });
      }
    },
  };
}

function measureLineChart(
  block: BarsBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
  cfg: ChartLayoutConfig,
): RenderedBlockItem {
  const visibleItems = block.items.filter((it) => it.label.trim().length > 0);
  const titleText = block.title.trim();
  const unitLabel = (block.unitLabel ?? '').trim();
  const xAxisLabel = (block.xAxisLabel ?? '').trim();
  const yAxisLabel = (block.yAxisLabel ?? '').trim();
  const showValues = block.showValues !== false;
  const isDark = palette.id === 'blueprint';
  const rawSeries = resolveSeriesColor(block, palette);
  const lineColor = resolveChartStrokeForLightContrast(
    rawSeries,
    palette.canvasBg,
    palette.inkPrimary,
  );
  const headerH = titleText || unitLabel ? 36 : 0;

  if (visibleItems.length === 0) {
    const emptyH = 220;
    return {
      kind: 'bars',
      height: headerH + emptyH,
      draw(startY, out) {
        const y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);
        drawEmptyChartState(
          out,
          y,
          emptyH,
          'No series points yet. Add labels and values in the editor.',
          palette,
          cfg,
        );
      },
    };
  }

  const values = visibleItems.map((it) => it.value);
  const domain = computeChartDomain(values, {
    anchorZero: false,
    scaleMin: block.scaleMin,
    scaleMax: block.scaleMax,
    targetTicks: 5,
  });

  if (domain.invalidBounds) {
    const msg = formatScaleWarning(domain) ?? 'Scale min must be less than scale max.';
    issues.push({
      section: 'bars',
      blockId: block.id,
      label: titleText || 'Line chart',
      message: msg,
    });
    const errH = 220;
    return {
      kind: 'bars',
      height: headerH + errH,
      draw(startY, out) {
        const y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);
        drawEmptyChartState(out, y, errH, msg, palette, cfg);
      },
    };
  }

  const clipNote = formatChartClipNote(domain);
  const yAxisUnitH = yAxisLabel ? 24 : 0;
  const tickFontSize = 15;
  const maxTickW = Math.max(
    ...domain.ticks.map((t) =>
      measure(formatTickValue(t), tickFontSize, { mono: true, weight: 500 }),
    ),
    36,
  );
  const leftPad = Math.min(108, Math.ceil(maxTickW) + 18);
  const rightPad = 28;
  const plotX = cfg.marginX + leftPad;
  const plotW = cfg.contentWidth - leftPad - rightPad;
  const plotH = 220 * (block.layout?.plotHeight ?? 100) / 100;
  const labelOffset = 12 * ((block.layout?.spacing ?? 100) / 100 - 1);
  const topPad = showValues ? 34 : 14;

  const count = visibleItems.length;
  const xForIndex = (idx: number) =>
    count === 1 ? plotX + plotW / 2 : plotX + (idx / (count - 1)) * plotW;

  const maxLabelW = count === 1 ? plotW * 0.5 : Math.max(54, (plotW / Math.max(1, count - 1)) - 10);
  const labelFontSize = count > 7 ? 15 : 18;
  const labelLineH = labelFontSize + 4;
  let clippedAny = false;
  let maxLabelLines = 1;
  // When many points exist, keep endpoints + evenly spaced labels to stay clean
  const labelStep = count > 8 ? Math.ceil(count / 6) : 1;
  const labelWraps = visibleItems.map((it, idx) => {
    const showTick = idx === 0 || idx === count - 1 || idx % labelStep === 0;
    if (!showTick) return [] as string[];
    const w = wrapText(
      it.label.trim(),
      labelStep > 1 ? maxLabelW * labelStep * 0.85 : maxLabelW,
      labelFontSize,
      2,
      { weight: 600 },
      measure,
    );
    if (w.clipped) clippedAny = true;
    maxLabelLines = Math.max(maxLabelLines, w.lines.length);
    return w.lines;
  });

  if (clippedAny) {
    issues.push({
      section: 'bars',
      blockId: block.id,
      label: titleText || 'Line chart',
      message: 'One or more X-axis labels clip. Shorten labels for cleaner readability.',
    });
  }

  const labelBlockH = 14 + labelOffset + maxLabelLines * labelLineH;
  const xAxisLabelH = xAxisLabel || clipNote ? 28 : 0;
  const totalHeight = headerH + yAxisUnitH + topPad + plotH + labelBlockH + xAxisLabelH + 8;

  const range = Math.max(1e-9, domain.max - domain.min);
  const eps = Math.max(1e-9, range * 1e-9);
  const yForValue = (v: number, plotTop: number) =>
    plotTop + plotH - ((v - domain.min) / range) * plotH;
  const clampY = (yVal: number, plotTop: number) =>
    Math.max(plotTop, Math.min(plotTop + plotH, yVal));

  return {
    kind: 'bars',
    height: totalHeight,
    draw(startY, out) {
      let y = drawChartHeader(out, startY, titleText, unitLabel, palette, cfg);
      if (yAxisLabel) {
        out.push({
          kind: 'text',
          x: cfg.marginX,
          y: y + 15,
          content: yAxisLabel,
          fontFamily: MONO_FONT_STACK,
          fontSize: 13,
          fontWeight: 600,
          fill: palette.inkSecondary,
        });
        y += yAxisUnitH;
      }

      const plotTop = y + topPad;
      const plotBottom = plotTop + plotH;
      const alertFill = isDark ? '#FCA5A5' : '#B42318';

      // Gridlines & Y ticks
      domain.ticks.forEach((tick) => {
        const ty = yForValue(tick, plotTop);
        const isZero = Math.abs(tick) < eps;
        out.push({
          kind: 'line',
          x1: plotX,
          y1: ty,
          x2: plotX + plotW,
          y2: ty,
          stroke: isZero ? palette.inkPrimary : isDark ? palette.surfaceBorder : '#CBD5E1',
          strokeWidth: isZero ? 1.6 : 1,
          strokeOpacity: isZero ? 0.8 : 0.75,
          strokeDasharray: isZero ? undefined : '4 4',
        });
        out.push({
          kind: 'text',
          x: plotX - 12,
          y: ty + 5,
          content: formatTickValue(tick),
          fontFamily: MONO_FONT_STACK,
          fontSize: tickFontSize,
          fontWeight: isZero ? 700 : 500,
          fill: palette.inkMuted,
          textAnchor: 'end',
        });
      });

      // Baseline x-axis
      out.push({
        kind: 'line',
        x1: plotX,
        y1: plotBottom,
        x2: plotX + plotW,
        y2: plotBottom,
        stroke: isDark ? palette.surfaceBorder : '#64748B',
        strokeWidth: 1.5,
      });

      // Continuous line path clamped strictly within the plot area
      const pts = visibleItems.map((it, idx) => ({
        x: xForIndex(idx),
        y: clampY(yForValue(it.value, plotTop), plotTop),
        clippedHigh: it.value > domain.max + eps,
        clippedLow: it.value < domain.min - eps,
        item: it,
      }));

      if (pts.length >= 2) {
        const d = pts
          .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
          .join(' ');
        out.push({
          kind: 'path',
          d,
          fill: 'none',
          stroke: lineColor,
          strokeWidth: 4,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        });
      }

      // Data vertex markers & optional value labels
      pts.forEach((p, idx) => {
        const isFeatured = Boolean(p.item.featured);
        const isClipped = p.clippedHigh || p.clippedLow;
        if (p.clippedHigh) {
          out.push({
            kind: 'path',
            d: `M ${(p.x - 7).toFixed(1)} ${(plotTop + 2).toFixed(1)} L ${p.x.toFixed(1)} ${(plotTop - 8).toFixed(1)} L ${(p.x + 7).toFixed(1)} ${(plotTop + 2).toFixed(1)} Z`,
            fill: alertFill,
          });
        } else if (p.clippedLow) {
          out.push({
            kind: 'path',
            d: `M ${(p.x - 7).toFixed(1)} ${(plotBottom - 2).toFixed(1)} L ${p.x.toFixed(1)} ${(plotBottom + 8).toFixed(1)} L ${(p.x + 7).toFixed(1)} ${(plotBottom - 2).toFixed(1)} Z`,
            fill: alertFill,
          });
        } else {
          out.push({
            kind: 'circle',
            cx: p.x,
            cy: p.y,
            r: isFeatured ? 8 : 6,
            fill: isFeatured ? rawSeries : palette.surface,
            stroke: isFeatured ? palette.inkPrimary : lineColor,
            strokeWidth: isFeatured ? 2.5 : 3,
          });
        }

        if (showValues) {
          const display = p.item.displayValue?.trim() || formatTickValue(p.item.value);
          // Place below if near top edge OR if it's the final point sloping down steeply
          const prevPt = idx > 0 ? pts[idx - 1] : null;
          const steepDropIntoEnd =
            idx === pts.length - 1 && prevPt !== null && p.y - prevPt.y > 28;
          const anchor =
            count === 1
              ? 'middle'
              : idx === 0
                ? 'start'
                : idx === count - 1
                  ? 'end'
                  : 'middle';
          let labelX = p.x;
          let labelY: number;
          if (p.clippedHigh) {
            labelY = plotTop - 13;
          } else if (p.clippedLow) {
            labelY = plotBottom - 10;
            if (steepDropIntoEnd) labelX = p.x - 10;
          } else if (steepDropIntoEnd) {
            // Pull label clear of the downward segment entering the final vertex
            labelX = p.x - 12;
            labelY = p.y + 4;
          } else if (p.y - 22 < plotTop - 10) {
            labelY = Math.min(plotBottom - 8, p.y + 26);
          } else {
            labelY = p.y - 14;
          }
          out.push({
            kind: 'text',
            x: labelX,
            y: labelY,
            content: display,
            fontFamily: MONO_FONT_STACK,
            fontSize: count > 8 ? 13 : 16,
            fontWeight: 700,
            fill: isClipped ? alertFill : palette.inkPrimary,
            textAnchor: anchor,
          });
        }

        const lines = labelWraps[idx];
        if (lines.length > 0) {
          const anchor =
            count === 1
              ? 'middle'
              : idx === 0
                ? 'start'
                : idx === count - 1
                  ? 'end'
                  : 'middle';
          lines.forEach((ln, lIdx) => {
            out.push({
              kind: 'text',
              x: p.x,
              y: plotBottom + 24 + labelOffset + lIdx * labelLineH,
              content: ln,
              fontFamily: BODY_FONT_STACK,
              fontSize: labelFontSize,
              fontWeight: 600,
              fill: palette.inkPrimary,
              textAnchor: anchor,
            });
          });
        }
      });

      if (xAxisLabel || clipNote) {
        const footerText =
          xAxisLabel && clipNote ? `${xAxisLabel} · ${clipNote}` : xAxisLabel || clipNote || '';
        out.push({
          kind: 'text',
          x: plotX + plotW / 2,
          y: plotBottom + labelBlockH + 22,
          content: footerText,
          fontFamily: MONO_FONT_STACK,
          fontSize: 13,
          fontWeight: 600,
          fill: clipNote && !xAxisLabel ? alertFill : palette.inkSecondary,
          textAnchor: 'middle',
        });
      }
    },
  };
}

function measureHistogram(
  block: BarsBlock,
  palette: ThemePalette,
  _issues: LayoutIssue[],
  measure: TextMeasurer,
  cfg: ChartLayoutConfig,
): RenderedBlockItem {
  const titleText = block.title.trim();
  const unitLabel = (block.unitLabel ?? '').trim();
  const xAxisLabel = (block.xAxisLabel ?? '').trim();
  const yAxisLabel = (block.yAxisLabel ?? '').trim() || 'Count (frequency)';
  const showValues = block.showValues !== false;
  const isDark = palette.id === 'blueprint';
  const seriesColor = resolveSeriesColor(block, palette);
  const parsed = parseNumericObservations(block.histogramValues ?? '');
  const bins = computeHistogramBins(parsed.values, block.binCount);

  const metaNote =
    parsed.values.length > 0
      ? unitLabel
        ? `${unitLabel} · n=${parsed.values.length}, ${bins.length} bins`
        : `n=${parsed.values.length} observations · ${bins.length} equal bins`
      : unitLabel;

  const headerH = titleText || metaNote ? 36 : 0;

  if (bins.length === 0) {
    const emptyH = 220;
    return {
      kind: 'bars',
      height: headerH + emptyH,
      draw(startY, out) {
        const y = drawChartHeader(out, startY, titleText, metaNote, palette, cfg);
        drawEmptyChartState(
          out,
          y,
          emptyH,
          'Enter numeric observations in the editor to build histogram bins.',
          palette,
          cfg,
        );
      },
    };
  }

  const maxCount = bins.reduce((m, b) => Math.max(m, b.count), 0);
  const yTicks = computeFrequencyTicks(maxCount, 4);
  const yMax = yTicks[yTicks.length - 1] ?? 1;

  const yAxisUnitH = 24;
  const tickFontSize = 15;
  const maxTickW = Math.max(
    ...yTicks.map((t) => measure(String(t), tickFontSize, { mono: true, weight: 500 })),
    30,
  );
  const leftPad = Math.min(90, Math.ceil(maxTickW) + 18);
  const rightPad = 24;
  const plotX = cfg.marginX + leftPad;
  const plotW = cfg.contentWidth - leftPad - rightPad;
  const plotH = 220 * (block.layout?.plotHeight ?? 100) / 100;
  const labelOffset = 12 * ((block.layout?.spacing ?? 100) / 100 - 1);
  const topPad = showValues ? 28 : 12;
  const xTickH = 30 + labelOffset;
  const xAxisLabelH = xAxisLabel ? 28 : 0;
  const totalHeight = headerH + yAxisUnitH + topPad + plotH + xTickH + xAxisLabelH + 10;

  const binW = plotW / bins.length;
  const yForCount = (c: number, plotTop: number) => plotTop + plotH - (c / Math.max(1, yMax)) * plotH;

  // Compute bin boundary tick labels skipping intermediates cleanly if > 7 bins
  const edgeStep = bins.length > 7 ? Math.ceil(bins.length / 6) : 1;

  return {
    kind: 'bars',
    height: totalHeight,
    draw(startY, out) {
      let y = drawChartHeader(out, startY, titleText, metaNote, palette, cfg);

      out.push({
        kind: 'text',
        x: cfg.marginX,
        y: y + 15,
        content: yAxisLabel,
        fontFamily: MONO_FONT_STACK,
        fontSize: 13,
        fontWeight: 600,
        fill: palette.inkSecondary,
      });
      y += yAxisUnitH;

      const plotTop = y + topPad;
      const plotBottom = plotTop + plotH;

      // Y gridlines & integer frequency ticks
      yTicks.forEach((tick) => {
        const ty = yForCount(tick, plotTop);
        const isZero = tick === 0;
        out.push({
          kind: 'line',
          x1: plotX,
          y1: ty,
          x2: plotX + plotW,
          y2: ty,
          stroke: isZero ? palette.inkPrimary : isDark ? palette.surfaceBorder : '#CBD5E1',
          strokeWidth: isZero ? 1.8 : 1,
          strokeOpacity: isZero ? 0.85 : 0.75,
          strokeDasharray: isZero ? undefined : '4 4',
        });
        out.push({
          kind: 'text',
          x: plotX - 12,
          y: ty + 5,
          content: String(tick),
          fontFamily: MONO_FONT_STACK,
          fontSize: tickFontSize,
          fontWeight: isZero ? 700 : 500,
          fill: palette.inkMuted,
          textAnchor: 'end',
        });
      });

      // Contiguous numeric histogram bars (separated by hairline stroke in canvas background)
      const lowContrast = getContrastRatio(seriesColor, palette.canvasBg) < 1.8;
      bins.forEach((bin, idx) => {
        const bx = plotX + idx * binW;
        const barTop = yForCount(bin.count, plotTop);
        const barH = Math.max(0, plotBottom - barTop);

        if (barH > 0.5) {
          out.push({
            kind: 'rect',
            x: bx,
            y: barTop,
            width: binW,
            height: barH,
            fill: seriesColor,
            stroke: lowContrast ? palette.inkPrimary : palette.canvasBg,
            strokeWidth: lowContrast ? 1.5 : 2,
          });
        }

        if (showValues && bin.count > 0) {
          out.push({
            kind: 'text',
            x: bx + binW / 2,
            y: Math.max(plotTop - 8, barTop - 8),
            content: String(bin.count),
            fontFamily: MONO_FONT_STACK,
            fontSize: bins.length > 10 ? 13 : 16,
            fontWeight: 700,
            fill: palette.inkPrimary,
            textAnchor: 'middle',
          });
        }
      });

      // X-axis numeric bin edge ticks
      for (let edgeIdx = 0; edgeIdx <= bins.length; edgeIdx += 1) {
        const showEdge =
          edgeIdx === 0 || edgeIdx === bins.length || edgeIdx % edgeStep === 0;
        const ex = plotX + edgeIdx * binW;
        out.push({
          kind: 'line',
          x1: ex,
          y1: plotBottom,
          x2: ex,
          y2: plotBottom + (showEdge ? 7 : 4),
          stroke: palette.inkPrimary,
          strokeWidth: showEdge ? 1.4 : 1,
          strokeOpacity: showEdge ? 0.8 : 0.4,
        });

        if (showEdge) {
          const val = edgeIdx < bins.length ? bins[edgeIdx].start : bins[bins.length - 1].end;
          const anchor =
            edgeIdx === 0 ? 'start' : edgeIdx === bins.length ? 'end' : 'middle';
          out.push({
            kind: 'text',
            x: ex,
            y: plotBottom + 24 + labelOffset,
            content: formatTickValue(val),
            fontFamily: MONO_FONT_STACK,
            fontSize: 14,
            fontWeight: 600,
            fill: palette.inkSecondary,
            textAnchor: anchor,
          });
        }
      }

      if (xAxisLabel) {
        out.push({
          kind: 'text',
          x: plotX + plotW / 2,
          y: plotBottom + xTickH + 20,
          content: xAxisLabel,
          fontFamily: MONO_FONT_STACK,
          fontSize: 13,
          fontWeight: 600,
          fill: palette.inkSecondary,
          textAnchor: 'middle',
        });
      }
    },
  };
}

// Check the actual labels, including custom values, at their final anchors.
// This never changes observations, ticks, domains or histogram boundaries.
function labelsOverlap(items: SvgPrimitive[], measure: TextMeasurer, cfg: ChartLayoutConfig) {
  const boxes = [];
  for (const p of items) {
    if (p.kind !== 'text' || !p.content) continue;
    const w = measure(p.content, p.fontSize, {
      mono: p.fontFamily === MONO_FONT_STACK, weight: p.fontWeight, letterSpacing: p.letterSpacing,
    });
    const left = p.x - (p.textAnchor === 'end' ? w : p.textAnchor === 'middle' ? w / 2 : 0);
    if (left < cfg.marginX - 1 || left + w > cfg.marginX + cfg.contentWidth + 1) return true;
    boxes.push({ left, right: left + w, top: p.y - p.fontSize * 0.78, bottom: p.y + p.fontSize * 0.15 });
  }
  boxes.sort((a, b) => a.top - b.top);
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i];
    for (let j = i + 1; j < boxes.length && boxes[j].top < a.bottom; j++) {
      if (boxes[j].left < a.right && boxes[j].right > a.left) return true;
    }
  }
  return false;
}

export function measureChartBlock(
  block: BarsBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
  config: ChartLayoutConfig,
): RenderedBlockItem {
  const cfg = { ...config, contentWidth: config.contentWidth * (block.layout?.width ?? 100) / 100 };
  const chart = measurePlot(block, palette, issues, measure, cfg);
  return {
    ...chart,
    draw(startY, out) {
      const first = out.length;
      chart.draw(startY, out);
      if (labelsOverlap(out.slice(first), measure, cfg)) {
        issues.push({ section: 'bars', blockId: block.id, label: 'Chart labels',
          message: 'Labels overlap or extend beyond the chart. Increase its size or shorten the labels.' });
      }
    },
  };
}

function measurePlot(
  block: BarsBlock,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
  cfg: ChartLayoutConfig,
): RenderedBlockItem {
  const chartType: ChartType = block.chartType ?? 'horizontal-bar';
  switch (chartType) {
    case 'vertical-bar':
      return measureVerticalBars(block, palette, issues, measure, cfg);
    case 'line':
      return measureLineChart(block, palette, issues, measure, cfg);
    case 'histogram':
      return measureHistogram(block, palette, issues, measure, cfg);
    case 'horizontal-bar':
    default:
      return measureHorizontalBars(block, palette, issues, measure, cfg);
  }
}

export function measureImageBlock(
  block: ImageBlock,
  images: ReadonlyMap<string, ImageRecord> | undefined,
  palette: ThemePalette,
  issues: LayoutIssue[],
  measure: TextMeasurer,
  cfg: ChartLayoutConfig,
): RenderedBlockItem {
  const record = block.imageId ? images?.get(block.imageId) : undefined;
  if (!record) {
    return { kind: 'image', height: 0, draw: () => undefined };
  }

  const caption = (block.caption ?? '').trim();
  const placement = computeImagePlacement({
    containerX: cfg.marginX,
    containerY: 0,
    containerWidth: cfg.contentWidth,
    naturalWidth: record.naturalWidth,
    naturalHeight: record.naturalHeight,
    widthPercent: block.widthPercent,
    maxHeight: block.maxHeight,
    fit: block.fit,
    align: block.align,
    lockAspect: block.lockAspect,
    aspectRatio: block.aspectRatio,
    zoom: block.zoom,
    cropX: block.cropX,
    cropY: block.cropY,
  });

  const captionFontSize = 24;
  const captionLineHeight = 32;
  let captionLines: string[] = [];
  let captionHeight = 0;

  if (caption) {
    const cWrap = wrapText(
      caption,
      Math.max(200, placement.frame.width),
      captionFontSize,
      3,
      { weight: 500 },
      measure,
    );
    if (cWrap.clipped) {
      issues.push({
        section: 'image',
        blockId: block.id,
        label: block.fileName || 'Image caption',
        message: 'Image caption exceeds 3 lines and clips. Shorten it to export.',
      });
    }
    captionLines = cWrap.lines;
    captionHeight = 14 + captionLines.length * captionLineHeight;
  }

  const totalHeight = placement.frame.height + captionHeight;

  return {
    kind: 'image',
    height: totalHeight,
    draw(startY, out) {
      // No opaque frame fill behind the image so transparent PNGs show the actual paper/grid.
      out.push({
        kind: 'image',
        href: record.dataUrl,
        x: placement.draw.x,
        y: startY + placement.draw.y,
        width: placement.draw.width,
        height: placement.draw.height,
        clipRect: {
          x: placement.frame.x,
          y: startY + placement.frame.y,
          width: placement.frame.width,
          height: placement.frame.height,
          rx: 4,
        },
      });

      if (captionLines.length > 0) {
        const align = block.align ?? 'center';
        const tx =
          align === 'left'
            ? placement.frame.x
            : align === 'right'
              ? placement.frame.x + placement.frame.width
              : placement.frame.x + placement.frame.width / 2;
        const textAnchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
        const baseY = startY + placement.frame.height + 14 + captionFontSize * 0.85;
        captionLines.forEach((ln, idx) => {
          out.push({
            kind: 'text',
            x: tx,
            y: baseY + idx * captionLineHeight,
            content: ln,
            fontFamily: BODY_FONT_STACK,
            fontSize: captionFontSize,
            fontWeight: 500,
            fill: palette.inkSecondary,
            textAnchor,
          });
        });
      }
    },
  };
}
