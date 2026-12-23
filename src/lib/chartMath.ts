import type { BarsBlock, ChartType } from './types';

export interface HistogramBin {
  start: number;
  end: number;
  count: number;
  label: string;
}

export interface ParsedObservations {
  values: number[];
  invalidTokens: string[];
}

export interface ChartDomain {
  min: number;
  max: number;
  ticks: number[];
  hasManualMin: boolean;
  hasManualMax: boolean;
  invalidBounds: boolean;
  outOfRangeLow: number;
  outOfRangeHigh: number;
  outOfRangeCount: number;
}

/**
 * Formats numbers compactly without floating-point noise (e.g. 0.30000000000000004 -> "0.3").
 */
export function formatTickValue(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const cleaned = Math.abs(value) < 1e-10 ? 0 : value;
  if (Number.isInteger(cleaned)) {
    return Math.abs(cleaned) >= 10000
      ? cleaned.toLocaleString('en-US')
      : String(cleaned);
  }
  const abs = Math.abs(cleaned);
  const decimals = abs >= 100 ? 1 : abs >= 1 ? 2 : abs >= 0.01 ? 3 : 4;
  return Number(cleaned.toFixed(decimals)).toString();
}

/**
 * Generates clean human-readable tick marks spanning [min, max].
 */
export function computeNiceTicks(
  min: number,
  max: number,
  targetCount = 5,
): number[] {
  const count = Math.max(2, Math.min(10, Math.round(targetCount)));
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    return [0, 1];
  }
  if (min === max) {
    if (min === 0) return [0, 1];
    const delta = Math.abs(min) * 0.5 || 1;
    return [min - delta, min, min + delta];
  }
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  const range = high - low;
  const roughStep = range / (count - 1);
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const fraction = roughStep / magnitude;

  let niceFraction: number;
  if (fraction <= 1) niceFraction = 1;
  else if (fraction <= 2) niceFraction = 2;
  else if (fraction <= 2.5) niceFraction = 2.5;
  else if (fraction <= 5) niceFraction = 5;
  else niceFraction = 10;

  const step = niceFraction * magnitude;
  const start = Math.floor(low / step) * step;
  const end = Math.ceil(high / step) * step;

  const ticks: number[] = [];
  const safetyLimit = 30;
  for (let v = start; v <= end + step * 1e-6 && ticks.length < safetyLimit; v += step) {
    const rounded = Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(10));
    ticks.push(rounded);
  }
  return ticks.length >= 2 ? ticks : [low, high];
}

function buildTicksWithManualEndpoints(
  min: number,
  max: number,
  targetCount: number,
  hasManualMin: boolean,
  hasManualMax: boolean,
): number[] {
  if (!hasManualMin && !hasManualMax) {
    return computeNiceTicks(min, max, targetCount);
  }

  const range = Math.max(1e-9, max - min);
  const minGap = range * 0.14;
  const rawTicks = computeNiceTicks(min, max, targetCount);
  const interior = rawTicks.filter((t) => {
    if (t <= min + range * 1e-6 || t >= max - range * 1e-6) return false;
    if (hasManualMin && t - min < minGap) return false;
    if (hasManualMax && max - t < minGap) return false;
    return true;
  });

  // Ensure exact endpoints are always present and strictly sorted without duplicates
  const ticks: number[] = [Number(min.toPrecision(10)), ...interior, Number(max.toPrecision(10))];
  const unique: number[] = [];
  for (const t of ticks) {
    const cleaned = Math.abs(t) < range * 1e-10 ? 0 : t;
    if (unique.length === 0 || Math.abs(cleaned - unique[unique.length - 1]) > range * 1e-7) {
      unique.push(cleaned);
    }
  }
  return unique.length >= 2 ? unique : [min, max];
}

/**
 * Computes an honest chart domain:
 * - Automatic bounds round cleanly to nice tick intervals, and bar charts anchor zero when automatic.
 * - Explicit manual scaleMin / scaleMax values are STRICTLY respected and NEVER silently expanded.
 * - Out-of-range values are counted honestly so renderers can clamp geometry and surface clear warnings.
 * - If manual scaleMin >= scaleMax, invalidBounds is set to true.
 */
export function computeChartDomain(
  values: number[],
  options: {
    anchorZero: boolean;
    scaleMin?: number | null;
    scaleMax?: number | null;
    targetTicks?: number;
  },
): ChartDomain {
  const finite = values.filter((v) => Number.isFinite(v));
  const targetTicks = options.targetTicks ?? 5;
  const hasManualMin =
    typeof options.scaleMin === 'number' && Number.isFinite(options.scaleMin);
  const hasManualMax =
    typeof options.scaleMax === 'number' && Number.isFinite(options.scaleMax);
  const manualMin = hasManualMin ? (options.scaleMin as number) : undefined;
  const manualMax = hasManualMax ? (options.scaleMax as number) : undefined;

  if (hasManualMin && hasManualMax && (manualMin as number) >= (manualMax as number)) {
    return {
      min: manualMin as number,
      max: manualMax as number,
      ticks: [manualMin as number, manualMax as number],
      hasManualMin,
      hasManualMax,
      invalidBounds: true,
      outOfRangeLow: 0,
      outOfRangeHigh: 0,
      outOfRangeCount: 0,
    };
  }

  let dataMin = finite.length > 0 ? Math.min(...finite) : 0;
  let dataMax = finite.length > 0 ? Math.max(...finite) : 10;

  if (options.anchorZero && finite.length > 0) {
    dataMin = Math.min(0, dataMin);
    dataMax = Math.max(0, dataMax);
  }

  // Derive automatic side if only one manual bound is provided
  let min: number;
  if (hasManualMin) {
    min = manualMin as number;
  } else {
    min = dataMin;
    if (hasManualMax && min >= (manualMax as number)) {
      // Data is entirely at/above the manual max: keep automatic lower side valid below manualMax
      if (options.anchorZero && (manualMax as number) > 0) {
        min = 0;
      } else {
        const span = Math.abs(manualMax as number) * 0.25 || 1;
        min = (manualMax as number) - span;
      }
    }
  }

  let max: number;
  if (hasManualMax) {
    max = manualMax as number;
  } else {
    max = dataMax;
    if (hasManualMin && max <= (manualMin as number)) {
      if (options.anchorZero && (manualMin as number) < 0) {
        max = 0;
      } else {
        const span = Math.abs(manualMin as number) * 0.25 || 1;
        max = (manualMin as number) + span;
      }
    }
  }

  if (min === max) {
    if (hasManualMin && !hasManualMax) {
      max = min + (Math.abs(min) * 0.5 || 1);
    } else if (hasManualMax && !hasManualMin) {
      min = max - (Math.abs(max) * 0.5 || 1);
    } else if (options.anchorZero) {
      if (min === 0) {
        max = 1;
      } else if (min > 0) {
        min = 0;
      } else {
        max = 0;
      }
    } else {
      const pad = Math.abs(min) * 0.1 || 1;
      min -= pad;
      max += pad;
    }
  }

  let resolvedMin = min;
  let resolvedMax = max;
  let ticks: number[];

  if (hasManualMin || hasManualMax) {
    // Only round the AUTOMATIC side to a nice tick; never expand a manual bound.
    if (!hasManualMin || !hasManualMax) {
      const nice = computeNiceTicks(min, max, targetTicks);
      if (!hasManualMin && nice[0] < resolvedMin) {
        resolvedMin = nice[0];
      }
      if (!hasManualMax && nice[nice.length - 1] > resolvedMax) {
        resolvedMax = nice[nice.length - 1];
      }
    }
    ticks = buildTicksWithManualEndpoints(
      resolvedMin,
      resolvedMax,
      targetTicks,
      hasManualMin,
      hasManualMax,
    );
  } else {
    ticks = computeNiceTicks(min, max, targetTicks);
    resolvedMin = Math.min(min, ticks[0]);
    resolvedMax = Math.max(max, ticks[ticks.length - 1]);
  }

  const eps = Math.max(1e-9, (resolvedMax - resolvedMin) * 1e-9);
  const outOfRangeLow = finite.filter((v) => v < resolvedMin - eps).length;
  const outOfRangeHigh = finite.filter((v) => v > resolvedMax + eps).length;

  return {
    min: resolvedMin,
    max: resolvedMax,
    ticks,
    hasManualMin,
    hasManualMax,
    invalidBounds: false,
    outOfRangeLow,
    outOfRangeHigh,
    outOfRangeCount: outOfRangeLow + outOfRangeHigh,
  };
}

/**
 * Computes integer-only y-axis ticks for histogram frequencies (always starting at 0).
 */
export function computeFrequencyTicks(maxCount: number, targetCount = 4): number[] {
  const safeMax = Math.max(1, Math.ceil(Number.isFinite(maxCount) ? maxCount : 1));
  if (safeMax <= 4) {
    return Array.from({ length: safeMax + 1 }, (_, i) => i);
  }
  const step = Math.max(1, Math.ceil(safeMax / Math.max(2, targetCount)));
  const top = Math.ceil(safeMax / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top; v += step) {
    ticks.push(v);
  }
  return ticks;
}

/**
 * Parses comma-, whitespace-, or newline-separated numeric observations honestly.
 * Invalid non-numeric tokens are surfaced instead of silently inventing values.
 */
export function parseNumericObservations(raw: string): ParsedObservations {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const values: number[] = [];
  const invalidTokens: string[] = [];

  for (const token of tokens) {
    const normalized = token.replace(/^\+/, '');
    if (!/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(normalized)) {
      invalidTokens.push(token);
      continue;
    }
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) {
      invalidTokens.push(token);
      continue;
    }
    values.push(parsed);
  }

  return { values, invalidTokens };
}

/**
 * Builds true equal-width contiguous numeric histogram bins:
 * [edge_i, edge_{i+1}) with the final bin closed [edge_{n-1}, edge_n].
 */
export function computeHistogramBins(
  values: number[],
  requestedBinCount?: number | null,
): HistogramBin[] {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return [];

  const minVal = Math.min(...finite);
  const maxVal = Math.max(...finite);

  // Auto bin count via Sturges' rule clamped to [4, 10]
  const autoBins = Math.max(4, Math.min(10, Math.ceil(Math.log2(finite.length) + 1)));
  const rawBins =
    typeof requestedBinCount === 'number' && Number.isFinite(requestedBinCount)
      ? Math.round(requestedBinCount)
      : autoBins;
  const binCount = Math.max(2, Math.min(20, rawBins));

  // If all observations are identical, produce a single honest bin centered around that value
  if (minVal === maxVal) {
    const half = 0.5;
    const start = minVal - half;
    const end = minVal + half;
    return [
      {
        start,
        end,
        count: finite.length,
        label: formatTickValue(minVal),
      },
    ];
  }

  const range = maxVal - minVal;
  const binWidth = range / binCount;

  const bins: HistogramBin[] = Array.from({ length: binCount }, (_, i) => {
    const start = minVal + i * binWidth;
    const end = i === binCount - 1 ? maxVal : minVal + (i + 1) * binWidth;
    return {
      start,
      end,
      count: 0,
      label: `${formatTickValue(start)}–${formatTickValue(end)}`,
    };
  });

  for (const v of finite) {
    const rawIdx = Math.floor((v - minVal) / binWidth);
    const idx = Math.max(0, Math.min(binCount - 1, rawIdx));
    bins[idx].count += 1;
  }

  return bins;
}

export const DEFAULT_HISTOGRAM_VALUES = '12, 14, 15, 18, 19, 20, 21, 22, 24, 24, 27, 30';

const DEFAULT_CHART_TITLES = new Set([
  '',
  'Scores out of 25',
  'Sample distribution',
  'Category comparison',
  'Trend over order',
]);

const DEFAULT_UNIT_LABELS = new Set([
  '',
  'Passed checks (max 25)',
  'Observed values',
  'Measured value',
]);

const DEFAULT_Y_AXIS_LABELS = new Set([
  '',
  'Count (frequency)',
  'Score / value',
  'Measured value',
]);

function isUntouchedDataSnapshotItems(block: BarsBlock): boolean {
  if (block.items.length !== 3) return false;
  return (
    block.items[0]?.value === 25 &&
    block.items[1]?.value === 24 &&
    block.items[2]?.value === 18
  );
}

/**
 * Switches chart type while replacing ONLY empty or known untouched default labels
 * so misleading inherited labels (e.g. "Scores out of 25" on a histogram containing 30)
 * never persist, and user-edited text is NEVER overwritten.
 */
export function switchChartType(block: BarsBlock, nextType: ChartType): BarsBlock {
  const prevType: ChartType = block.chartType ?? 'horizontal-bar';
  if (prevType === nextType) return block;

  const isUntouchedTitle = DEFAULT_CHART_TITLES.has(block.title.trim());
  const isUntouchedUnit = DEFAULT_UNIT_LABELS.has((block.unitLabel ?? '').trim());
  const isUntouchedYAxis = DEFAULT_Y_AXIS_LABELS.has((block.yAxisLabel ?? '').trim());
  const looksLikeSuiteSample = isUntouchedDataSnapshotItems(block);

  let nextTitle = block.title;
  let nextUnit = block.unitLabel;
  let nextYAxis = block.yAxisLabel;

  if (nextType === 'histogram') {
    if (isUntouchedTitle) nextTitle = 'Sample distribution';
    if (isUntouchedUnit) nextUnit = 'Observed values';
    if (isUntouchedYAxis) nextYAxis = 'Count (frequency)';
  } else if (nextType === 'line') {
    if (isUntouchedTitle) {
      nextTitle = looksLikeSuiteSample ? 'Scores out of 25' : 'Trend over order';
    }
    if (isUntouchedUnit) {
      nextUnit = looksLikeSuiteSample ? 'Passed checks (max 25)' : 'Measured value';
    }
    if (isUntouchedYAxis) nextYAxis = '';
  } else {
    // horizontal-bar or vertical-bar
    if (isUntouchedTitle) {
      nextTitle = looksLikeSuiteSample ? 'Scores out of 25' : 'Category comparison';
    }
    if (isUntouchedUnit) {
      nextUnit = looksLikeSuiteSample ? 'Passed checks (max 25)' : 'Measured value';
    }
    if (isUntouchedYAxis) nextYAxis = '';
  }

  return {
    ...block,
    chartType: nextType,
    title: nextTitle,
    unitLabel: nextUnit,
    yAxisLabel: nextYAxis,
    histogramValues:
      nextType === 'histogram' && !block.histogramValues?.trim()
        ? DEFAULT_HISTOGRAM_VALUES
        : block.histogramValues,
  };
}

/**
 * Formats an honest human-readable warning when manual scale limits are invalid
 * or exclude one or more plotted data points.
 */
export function formatScaleWarning(domain: ChartDomain): string | null {
  if (domain.invalidBounds) {
    return `Scale min (${formatTickValue(domain.min)}) must be less than scale max (${formatTickValue(domain.max)}).`;
  }
  if (domain.outOfRangeCount === 0) return null;

  const parts: string[] = [];
  if (domain.outOfRangeLow > 0) {
    parts.push(`${domain.outOfRangeLow} below ${formatTickValue(domain.min)}`);
  }
  if (domain.outOfRangeHigh > 0) {
    parts.push(`${domain.outOfRangeHigh} above ${formatTickValue(domain.max)}`);
  }
  const noun = domain.outOfRangeCount === 1 ? 'value is' : 'values are';
  return `${domain.outOfRangeCount} ${noun} outside the manual scale (${parts.join(', ')}). Geometry is clamped at the axis edge.`;
}

/**
 * Compact footer note drawn directly on the exported artwork when values are clamped.
 */
export function formatChartClipNote(domain: ChartDomain): string | null {
  if (domain.outOfRangeCount === 0) return null;
  if (domain.outOfRangeLow > 0 && domain.outOfRangeHigh > 0) {
    return `${domain.outOfRangeCount} clipped outside scale`;
  }
  if (domain.outOfRangeHigh > 0) {
    return `${domain.outOfRangeHigh} clipped > ${formatTickValue(domain.max)}`;
  }
  return `${domain.outOfRangeLow} clipped < ${formatTickValue(domain.min)}`;
}
