import { AlertTriangle, Plus, RotateCcw, Star, X } from 'lucide-react';
import {
  computeChartDomain,
  computeHistogramBins,
  formatScaleWarning,
  parseNumericObservations,
  switchChartType,
} from '../lib/chartMath';
import { isValidHex } from '../lib/themes';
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
  const chartType: ChartType = block.chartType ?? 'horizontal-bar';
  const isHistogram = chartType === 'histogram';
  const isLine = chartType === 'line';
  const showValues = block.showValues !== false;
  const effectiveColor =
    block.seriesColor && isValidHex(block.seriesColor) ? block.seriesColor : accentHex;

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
    <div className="space-y-3">
      {/* Chart type selector */}
      <div>
        <span className="block text-[11px] font-semibold text-[#334155] mb-1">Chart type</span>
        <div className="grid grid-cols-2 gap-1.5">
          {CHART_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={chartType === opt.value}
              onClick={() => onUpdate((prev) => switchChartType(prev, opt.value))}
              className={`px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                chartType === opt.value
                  ? 'border-[#19232C] bg-[#19232C] text-white'
                  : 'border-[#CBD5E1] bg-white text-[#19232C] hover:border-[#19232C]'
              }`}
            >
              <span className="block text-xs font-semibold leading-tight">{opt.label}</span>
              <span
                className={`block text-[10px] leading-tight mt-0.5 ${
                  chartType === opt.value ? 'text-[#CBD5E1]' : 'text-[#64748B]'
                }`}
              >
                {opt.hint}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Title & Unit */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label
            htmlFor={`block-${block.id}-bars-title`}
            className="block text-[11px] font-semibold text-[#334155] mb-1"
          >
            Chart title <span className="font-normal text-[#64748B]">(optional)</span>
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
            className={`${inputBase} h-9 text-xs border-[#CBD5E1]`}
          />
        </div>
        <div>
          <label
            htmlFor={`block-${block.id}-bars-unit`}
            className="block text-[11px] font-semibold text-[#334155] mb-1"
          >
            Units / note <span className="font-normal text-[#64748B]">(optional)</span>
          </label>
          <input
            id={`block-${block.id}-bars-unit`}
            type="text"
            value={block.unitLabel ?? ''}
            onChange={(e) => onUpdate((prev) => ({ ...prev, unitLabel: e.target.value }))}
            placeholder="ms, checks, requests"
            className={`${inputBase} h-9 text-xs border-[#CBD5E1]`}
          />
        </div>
      </div>

      {/* Axis labels */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label
            htmlFor={`block-${block.id}-xaxis`}
            className="block text-[11px] font-semibold text-[#334155] mb-1"
          >
            X-axis label <span className="font-normal text-[#64748B]">(optional)</span>
          </label>
          <input
            id={`block-${block.id}-xaxis`}
            type="text"
            value={block.xAxisLabel ?? ''}
            onChange={(e) => onUpdate((prev) => ({ ...prev, xAxisLabel: e.target.value }))}
            placeholder={isHistogram ? 'Observed value range' : isLine ? 'Day / Sprint' : 'Category'}
            className={`${inputBase} h-8 text-xs border-[#CBD5E1]`}
          />
        </div>
        {chartType !== 'horizontal-bar' && (
          <div>
            <label
              htmlFor={`block-${block.id}-yaxis`}
              className="block text-[11px] font-semibold text-[#334155] mb-1"
            >
              Y-axis label <span className="font-normal text-[#64748B]">(optional)</span>
            </label>
            <input
              id={`block-${block.id}-yaxis`}
              type="text"
              value={block.yAxisLabel ?? ''}
              onChange={(e) => onUpdate((prev) => ({ ...prev, yAxisLabel: e.target.value }))}
              placeholder={isHistogram ? 'Count (frequency)' : 'Measured value'}
              className={`${inputBase} h-8 text-xs border-[#CBD5E1]`}
            />
          </div>
        )}
      </div>

      {/* Series color & display toggles */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2">
        <div className="flex items-center gap-2">
          <label
            htmlFor={`block-${block.id}-series-color`}
            className="text-[11px] font-semibold text-[#334155]"
          >
            Series color
          </label>
          <input
            id={`block-${block.id}-series-color`}
            type="color"
            value={effectiveColor}
            onChange={(e) =>
              onUpdate((prev) => ({ ...prev, seriesColor: e.target.value.toUpperCase() }))
            }
            className="w-7 h-6 rounded border border-[#CBD5E1] cursor-pointer bg-white p-0"
          />
          {block.seriesColor ? (
            <button
              type="button"
              onClick={() => onUpdate((prev) => ({ ...prev, seriesColor: undefined }))}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#526273] hover:text-[#19232C] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>Use theme</span>
            </button>
          ) : (
            <span className="text-[11px] text-[#64748B]">Theme accent</span>
          )}
        </div>

        <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#334155] cursor-pointer">
          <input
            type="checkbox"
            checked={showValues}
            onChange={(e) => onUpdate((prev) => ({ ...prev, showValues: e.target.checked }))}
            className="rounded border-[#CBD5E1] accent-[#19232C]"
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
              className="block text-[11px] font-semibold text-[#334155] mb-1"
            >
              Numeric observations{' '}
              <span className="font-normal text-[#64748B]">(comma, space, or newline separated)</span>
            </label>
            <textarea
              id={`block-${block.id}-hist-values`}
              rows={3}
              value={block.histogramValues ?? ''}
              onChange={(e) => onUpdate((prev) => ({ ...prev, histogramValues: e.target.value }))}
              placeholder="12, 14, 15, 18, 19, 20, 21, 22, 24"
              className={`${inputBase} resize-y font-mono text-xs leading-relaxed border-[#CBD5E1]`}
            />
            {parsedHist && (
              <p className="mt-1 font-mono text-[11px] text-[#526273] tabular-nums">
                Parsed n = {parsedHist.values.length} valid values · {histBins.length} equal-width bins
              </p>
            )}
            {parsedHist && parsedHist.invalidTokens.length > 0 && (
              <p className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-[#B42318]">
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
              className="text-[11px] font-semibold text-[#334155]"
            >
              Bins <span className="font-normal text-[#64748B]">(blank = auto)</span>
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
              className={`${inputBase} h-8 w-24 font-mono text-xs border-[#CBD5E1]`}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Scale min / max */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div className="min-w-0">
                <label
                  htmlFor={`block-${block.id}-bars-min`}
                  className="block text-[11px] font-semibold text-[#334155] mb-1"
                >
                  Scale min <span className="font-normal text-[#64748B]">(auto)</span>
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
                  className={`${inputBase} h-8 w-full min-w-0 font-mono text-xs border-[#CBD5E1]`}
                />
              </div>
              <div className="min-w-0">
                <label
                  htmlFor={`block-${block.id}-bars-max`}
                  className="block text-[11px] font-semibold text-[#334155] mb-1"
                >
                  Scale max <span className="font-normal text-[#64748B]">(auto)</span>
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
                  className={`${inputBase} h-8 w-full min-w-0 font-mono text-xs border-[#CBD5E1]`}
                />
              </div>
            </div>

            {scaleWarning && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-2.5 py-2 text-[11px] font-medium text-[#B42318]"
              >
                <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                <span>{scaleWarning}</span>
              </div>
            )}
          </div>

          {/* Data rows table — stacked cleanly on narrow phones, single-line on sm+ */}
          <div className="space-y-2 sm:space-y-1.5">
            {block.items.map((item, bIdx) => (
              <div
                key={bIdx}
                className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-1.5 sm:border-0 sm:bg-transparent sm:p-0 space-y-1.5 sm:space-y-0 sm:grid sm:grid-cols-[1fr_80px_80px_auto_auto] sm:gap-1.5 sm:items-center"
              >
                <div className="flex items-center gap-1.5 sm:contents">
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
                    className={`${inputBase} h-8 min-w-0 flex-1 px-2 text-xs border-[#CBD5E1]`}
                  />
                  <div className="flex items-center gap-1 sm:contents">
                    <button
                      type="button"
                      aria-label={`Feature row ${bIdx + 1}`}
                      aria-pressed={Boolean(item.featured)}
                      title="Highlight this item"
                      onClick={() =>
                        onUpdate((prev) => ({
                          ...prev,
                          items: prev.items.map((it, i) =>
                            i === bIdx ? { ...it, featured: !it.featured } : it,
                          ),
                        }))
                      }
                      className={`w-8 h-8 shrink-0 rounded border flex items-center justify-center transition-colors cursor-pointer sm:order-4 ${
                        item.featured
                          ? 'border-[#19232C] text-[#19232C]'
                          : 'border-[#CBD5E1] bg-white text-[#94A3B8] hover:text-[#19232C]'
                      }`}
                      style={item.featured ? { backgroundColor: effectiveColor } : undefined}
                    >
                      <Star className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove row ${bIdx + 1}`}
                      onClick={() =>
                        onUpdate((prev) => ({
                          ...prev,
                          items: prev.items.filter((_, i) => i !== bIdx),
                        }))
                      }
                      className="w-8 h-8 shrink-0 rounded border border-[#CBD5E1] bg-white flex items-center justify-center text-[#64748B] hover:border-[#B42318] hover:text-[#B42318] cursor-pointer sm:order-5"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:contents">
                  <input
                    type="number"
                    step="any"
                    value={Number.isFinite(item.value) ? item.value : 0}
                    aria-label={`Data row ${bIdx + 1} numeric value`}
                    onChange={(e) => {
                      const parsed = Number(e.target.value);
                      onUpdate((prev) => ({
                        ...prev,
                        items: prev.items.map((it, i) =>
                          i === bIdx
                            ? { ...it, value: Number.isFinite(parsed) ? parsed : 0 }
                            : it,
                        ),
                      }));
                    }}
                    placeholder="Value"
                    className={`${inputBase} h-8 min-w-0 px-1.5 font-mono text-xs text-right border-[#CBD5E1] sm:order-2`}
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
                    className={`${inputBase} h-8 min-w-0 px-1.5 font-mono text-xs text-right border-[#CBD5E1] sm:order-3`}
                  />
                </div>
              </div>
            ))}
          </div>

          <button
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
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-[#19232C] bg-[#F1F5F9] hover:bg-[#E2E8F0] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{isLine ? 'Add point' : 'Add bar'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
