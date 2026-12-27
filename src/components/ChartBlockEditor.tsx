import { useRef, useState } from 'react';
import { AlertTriangle, Plus, RotateCcw, Star, X } from 'lucide-react';
import {
  computeChartDomain,
  computeHistogramBins,
  formatScaleWarning,
  parseNumericObservations,
  switchChartType,
} from '../lib/chartMath';
import { getContrastRatio, isValidHex } from '../lib/themes';
import type { BarsBlock, ChartType } from '../lib/types';

interface ChartBlockEditorProps {
  block: BarsBlock;
  accentHex: string;
  inputBase: string;
  onUpdate: (updater: (prev: BarsBlock) => BarsBlock) => void;
}

const CHART_TYPE_OPTIONS: Array<{ value: ChartType; label: string; hint: string }> = [
  { value: 'horizontal-bar', label: 'Horizontal bars', hint: 'Ranked items or long labels' },
  { value: 'vertical-bar', label: 'Vertical bars', hint: 'Category comparisons' },
  { value: 'line', label: 'Line chart', hint: 'Changes over time or order' },
  { value: 'histogram', label: 'Histogram', hint: 'Numeric distribution bins' },
];

export function ChartBlockEditor({
  block,
  accentHex,
  inputBase,
  onUpdate,
}: ChartBlockEditorProps) {
  // A native number field temporarily reads as empty while typing a sign or exponent.
  // Keep the last valid observation until entry is complete.
  const [emptyRow, setEmptyRow] = useState<number | null>(null);
  const addRow = useRef<HTMLButtonElement>(null);
  const colorInput = useRef<HTMLInputElement>(null);
  const chartType: ChartType = block.chartType ?? 'horizontal-bar';
  const isHistogram = chartType === 'histogram';
  const isLine = chartType === 'line';
  const showValues = block.showValues !== false;
  const effectiveColor =
    block.seriesColor && isValidHex(block.seriesColor) ? block.seriesColor : accentHex;

  const starColor = getContrastRatio(effectiveColor, '#FFFFFF') >= 4.5 ? '#FFFFFF' : '#000000';

  const parsedHist = isHistogram
    ? parseNumericObservations(block.histogramValues ?? '')
    : null;
  const histBins = parsedHist
    ? computeHistogramBins(parsedHist.values, block.binCount)
    : [];
  const scaleDomain = !isHistogram
    ? computeChartDomain(
        block.items.filter((it) => it.label.trim().length > 0).map((it) => it.value),
        {
          anchorZero: !isLine,
          scaleMin: block.scaleMin,
          scaleMax: block.scaleMax,
          targetTicks: 5,
        },
      )
    : null;
  const scaleWarning = scaleDomain ? formatScaleWarning(scaleDomain) : null;

  return (
    <div className="space-y-3 wrap-anywhere">
      {/* Chart type selector */}
      <div>
        <span className="block text-xs font-semibold text-secondary mb-1">Chart type</span>
        <div role="group" aria-label="Chart type" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-1.5">
          {CHART_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={chartType === opt.value}
              onClick={() => onUpdate((prev) => switchChartType(prev, opt.value))}
              className={`min-h-11 px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                chartType === opt.value
                  ? 'border-focus bg-action text-white'
                  : 'border-line bg-panel text-ink hover:border-focus'
              }`}
            >
              <span className="block text-xs font-semibold leading-tight">{opt.label}</span>
              <span
                className={`block text-xs leading-tight mt-0.5 ${
                  chartType === opt.value ? 'text-white/90' : 'text-muted'
                }`}
              >
                {opt.hint}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Title & Unit */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
        <div>
          <label
            htmlFor={`block-${block.id}-bars-title`}
            className="block text-xs font-semibold text-secondary mb-1"
          >
            Chart title <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={`block-${block.id}-bars-title`}
            type="text"
            value={block.title}
            onChange={(e) => onUpdate((prev) => ({ ...prev, title: e.target.value }))}
            placeholder={
              isHistogram
                ? 'Sample distribution'
                : isLine
                  ? 'Trend over order'
                  : 'Category comparison'
            }
            className={`${inputBase} min-h-11 text-xs border-line`}
          />
        </div>
        <div>
          <label
            htmlFor={`block-${block.id}-bars-unit`}
            className="block text-xs font-semibold text-secondary mb-1"
          >
            Units / note <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={`block-${block.id}-bars-unit`}
            type="text"
            value={block.unitLabel ?? ''}
            onChange={(e) => onUpdate((prev) => ({ ...prev, unitLabel: e.target.value }))}
            placeholder="ms, checks, requests"
            className={`${inputBase} min-h-11 text-xs border-line`}
          />
        </div>
      </div>

      {/* Axis labels */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
        <div>
          <label
            htmlFor={`block-${block.id}-xaxis`}
            className="block text-xs font-semibold text-secondary mb-1"
          >
            X-axis label <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id={`block-${block.id}-xaxis`}
            type="text"
            value={block.xAxisLabel ?? ''}
            onChange={(e) => onUpdate((prev) => ({ ...prev, xAxisLabel: e.target.value }))}
            placeholder={isHistogram ? 'Observed value range' : isLine ? 'Day / Sprint' : 'Category'}
            className={`${inputBase} min-h-11 text-xs border-line`}
          />
        </div>
        {chartType !== 'horizontal-bar' && (
          <div>
            <label
              htmlFor={`block-${block.id}-yaxis`}
              className="block text-xs font-semibold text-secondary mb-1"
            >
              Y-axis label <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id={`block-${block.id}-yaxis`}
              type="text"
              value={block.yAxisLabel ?? ''}
              onChange={(e) => onUpdate((prev) => ({ ...prev, yAxisLabel: e.target.value }))}
              placeholder={isHistogram ? 'Count (frequency)' : 'Measured value'}
              className={`${inputBase} min-h-11 text-xs border-line`}
            />
          </div>
        )}
      </div>

      {/* Series color & display toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={`block-${block.id}-series-color`}
            className="text-xs font-semibold text-secondary"
          >
            Series color
          </label>
          <input
            id={`block-${block.id}-series-color`}
            ref={colorInput}
            type="color"
            value={effectiveColor}
            onChange={(e) =>
              onUpdate((prev) => ({ ...prev, seriesColor: e.target.value.toUpperCase() }))
            }
            className="size-11 rounded border border-line cursor-pointer bg-panel p-0"
          />
          {block.seriesColor ? (
            <button
              type="button"
              onClick={() => {
                onUpdate((prev) => ({ ...prev, seriesColor: undefined }));
                colorInput.current?.focus();
              }}
              className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-muted hover:text-ink cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Use theme</span>
            </button>
          ) : (
            <span className="text-xs text-muted">Theme accent</span>
          )}
        </div>

        <label className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={showValues}
            onChange={(e) => onUpdate((prev) => ({ ...prev, showValues: e.target.checked }))}
            className="size-4 rounded border-line accent-focus"
          />
          <span>Show values</span>
        </label>
      </div>

      {/* Histogram controls OR Label/Value table */}
      {isHistogram ? (
        <div className="space-y-2.5">
          <div>
            <label
              htmlFor={`block-${block.id}-hist-values`}
              className="block text-xs font-semibold text-secondary mb-1"
            >
              Numeric observations{' '}
              <span className="font-normal text-muted">(comma, space, or newline separated)</span>
            </label>
            <textarea
              id={`block-${block.id}-hist-values`}
              rows={3}
              value={block.histogramValues ?? ''}
              onChange={(e) => onUpdate((prev) => ({ ...prev, histogramValues: e.target.value }))}
              placeholder="12, 14, 15, 18, 19, 20, 21, 22, 24"
              className={`${inputBase} resize-y font-mono text-xs leading-relaxed border-line`}
            />
            {parsedHist && (
              <p className="mt-1 font-mono text-xs text-muted tabular-nums">
                Parsed n = {parsedHist.values.length} valid values · {histBins.length} equal-width bins
              </p>
            )}
            {parsedHist && parsedHist.invalidTokens.length > 0 && (
              <p role="status" className="mt-1 flex items-center gap-1.5 text-xs font-medium text-danger">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Ignored non-numeric entries: {parsedHist.invalidTokens.slice(0, 5).join(', ')}
                  {parsedHist.invalidTokens.length > 5 ? '…' : ''}
                </span>
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={`block-${block.id}-bins`}
              className="text-xs font-semibold text-secondary"
            >
              Bins <span className="font-normal text-muted">(blank = auto)</span>
            </label>
            <input
              id={`block-${block.id}-bins`}
              type="number"
              min={2}
              max={20}
              step={1}
              value={block.binCount ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim();
                const parsed = raw === '' ? null : Number(raw);
                onUpdate((prev) => ({
                  ...prev,
                  binCount:
                    parsed !== null && Number.isFinite(parsed)
                      ? Math.max(2, Math.min(20, Math.round(parsed)))
                      : null,
                }));
              }}
              placeholder="Auto"
              className={`${inputBase} min-h-11 w-24 max-w-full font-mono text-xs border-line`}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Scale min / max */}
          <div className="space-y-2">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-2">
              <div className="min-w-0">
                <label
                  htmlFor={`block-${block.id}-bars-min`}
                  className="block text-xs font-semibold text-secondary mb-1"
                >
                  Scale min <span className="font-normal text-muted">(auto)</span>
                </label>
                <input
                  id={`block-${block.id}-bars-min`}
                  type="number"
                  step="any"
                  value={block.scaleMin ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === '' ? null : Number(raw);
                    onUpdate((prev) => ({
                      ...prev,
                      scaleMin: num !== null && Number.isFinite(num) ? num : null,
                    }));
                  }}
                  placeholder={isLine ? 'Auto' : '0'}
                  className={`${inputBase} min-h-11 w-full min-w-0 font-mono text-xs border-line`}
                />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor={`block-${block.id}-bars-max`}
                  className="block text-xs font-semibold text-secondary mb-1"
                >
                  Scale max <span className="font-normal text-muted">(auto)</span>
                </label>
                <input
                  id={`block-${block.id}-bars-max`}
                  type="number"
                  step="any"
                  value={block.scaleMax ?? ''}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const num = raw === '' ? null : Number(raw);
                    onUpdate((prev) => ({
                      ...prev,
                      scaleMax: num !== null && Number.isFinite(num) ? num : null,
                    }));
                  }}
                  placeholder="Auto"
                  className={`${inputBase} min-h-11 w-full min-w-0 font-mono text-xs border-line`}
                />
              </div>
            </div>

            {scaleWarning && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-warning-line bg-warning px-2.5 py-2 text-xs font-medium text-danger"
              >
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{scaleWarning}</span>
              </div>
            )}
          </div>

          {/* Match DOM and visual order at every inspector width. */}
          <div className="divide-y divide-divider">
            {block.items.map((item, bIdx) => (
              <div
                key={bIdx}
                role="group"
                aria-label={`Data row ${bIdx + 1}`}
                className="space-y-1.5 py-2 first:pt-0 last:pb-0"
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={item.label}
                    aria-label={`Data row ${bIdx + 1} label`}
                    onChange={(e) =>
                      onUpdate((prev) => ({
                        ...prev,
                        items: prev.items.map((it, i) =>
                          i === bIdx ? { ...it, label: e.target.value } : it,
                        ),
                      }))
                    }
                    placeholder="Label"
                    className={`${inputBase} min-h-11 min-w-0 flex-[1_1_5rem] px-2 text-xs border-line`}
                  />
                  <div className="flex items-center gap-1 ml-auto">
                    <button
                      type="button"
                      aria-label={`Feature row ${bIdx + 1}`}
                      aria-pressed={Boolean(item.featured)}
                      data-tip="Highlight this item"
                      onClick={() =>
                        onUpdate((prev) => ({
                          ...prev,
                          items: prev.items.map((it, i) =>
                            i === bIdx ? { ...it, featured: !it.featured } : it,
                          ),
                        }))
                      }
                      className={`size-[44px] shrink-0 rounded border flex items-center justify-center transition-colors cursor-pointer ${
                        item.featured
                          ? 'border-focus text-ink'
                          : 'border-line bg-panel text-strong hover:text-ink'
                      }`}
                      style={item.featured ? { backgroundColor: effectiveColor, color: starColor } : undefined}
                    >
                      <Star className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove row ${bIdx + 1}`}
                      onClick={() => {
                        onUpdate((prev) => ({
                          ...prev,
                          items: prev.items.filter((_, i) => i !== bIdx),
                        }));
                        if (bIdx === block.items.length - 1) addRow.current?.focus();
                      }}
                      className="size-[44px] shrink-0 rounded border border-line bg-panel flex items-center justify-center text-muted hover:border-danger hover:text-danger cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] gap-1.5">
                  <input
                    type="number"
                    step="any"
                    value={emptyRow === bIdx ? '' : item.value}
                    onBlur={() => setEmptyRow(null)}
                    aria-label={`Data row ${bIdx + 1} numeric value`}
                    onChange={(e) => {
                      const value = e.currentTarget.valueAsNumber;
                      if (!Number.isFinite(value)) {
                        setEmptyRow(bIdx);
                        return;
                      }
                      setEmptyRow(null);
                      onUpdate((prev) => ({
                        ...prev,
                        items: prev.items.map((it, i) => {
                          if (i !== bIdx) return it;
                          // Keep Data Snapshot's sample scores in sync. Leave custom text alone.
                          const sample = prev.id === 'ds-seed-3' && it.displayValue === it.value + '/25';
                          return { ...it, value, displayValue: sample ? value + '/25' : it.displayValue };
                        }),
                      }));
                    }}
                    placeholder="Value"
                    className={`${inputBase} min-h-11 min-w-0 px-1.5 font-mono text-xs text-right border-line`}
                  />
                  <input
                    type="text"
                    value={item.displayValue ?? ''}
                    aria-label={`Data row ${bIdx + 1} display value`}
                    onChange={(e) =>
                      onUpdate((prev) => ({
                        ...prev,
                        items: prev.items.map((it, i) =>
                          i === bIdx ? { ...it, displayValue: e.target.value } : it,
                        ),
                      }))
                    }
                    placeholder="Display text"
                    className={`${inputBase} min-h-11 min-w-0 px-1.5 font-mono text-xs text-right border-line`}
                  />
                </div>
              </div>
            ))}
          </div>

          <button
            ref={addRow}
            type="button"
            onClick={() =>
              onUpdate((prev) => ({
                ...prev,
                items: [
                  ...prev.items,
                  { label: `Item ${prev.items.length + 1}`, value: 10, displayValue: '', featured: false },
                ],
              }))
            }
            className="inline-flex min-h-11 items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-ink bg-raised hover:bg-hover cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isLine ? 'Add point' : 'Add bar'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
