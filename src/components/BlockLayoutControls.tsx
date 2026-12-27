import { RotateCcw } from 'lucide-react';
import {
  columnWeights, layoutControls, MAX_WEIGHT, MIN_WEIGHT, resetLayout, sanitizeLayout,
} from '../lib/blockLayout';
import type { PostBlock, TableBlock } from '../lib/types';

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  display: string;
  onChange: (value: number) => void;
}

function Slider({ label, value, min, max, display, onChange }: SliderProps) {
  return (
    <label className="block min-w-0 text-xs font-medium">
      <span className="flex flex-wrap justify-between items-baseline gap-x-2">
        <span className="wrap-anywhere">{label}</span>
        <span className="font-mono tabular-nums text-muted">{display}</span>
      </span>
      <input
        type="range"
        className="block min-h-11 w-full cursor-pointer accent-focus"
        min={min}
        max={max}
        value={value}
        aria-label={label}
        aria-valuetext={display}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </label>
  );
}

interface Props {
  block: PostBlock;
  update: (updater: (prev: PostBlock) => PostBlock) => void;
}

export function BlockLayoutControls({ block, update }: Props) {
  const reset = (
    <button
      type="button"
      onClick={() => update(resetLayout)}
      className="inline-flex min-h-11 items-center gap-1 rounded px-2 py-1.5 text-xs font-semibold text-muted hover:bg-hover cursor-pointer"
    >
      <RotateCcw size={14} aria-hidden="true" /> Reset layout
    </button>
  );
  if (block.type === 'image') return reset;
  return (
    <details className="rounded-md border border-divider bg-subtle text-secondary">
      <summary className="cursor-pointer min-h-11 px-3 py-3 text-xs font-semibold">
        Size &amp; spacing
        {block.layout && <span className="ml-2 text-xs font-normal">Custom</span>}
      </summary>
      <div className="px-3 pb-2 space-y-1.5">
        {layoutControls(block).map(([key, label, min, max, initial]) => {
          const value = block.layout?.[key] ?? initial;
          return (
            <Slider
              key={key}
              label={label}
              min={min}
              max={max}
              value={value}
              display={value + (key === 'padding' ? ' px' : '%')}
              onChange={(next) => update((prev) => ({
                ...prev, layout: sanitizeLayout(prev, { ...prev.layout, [key]: next }),
              }))}
            />
          );
        })}
        {block.type === 'comparison' && (
          <p className="text-xs text-muted">
            Width uses the available column. Adjacent cards share the gap.
          </p>
        )}
        {reset}
      </div>
    </details>
  );
}

export function ColumnControls({ block, update }: Props & { block: TableBlock }) {
  const weights = columnWeights(block);
  const total = weights.reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-1 rounded-md bg-subtle p-3">
      <p className="text-xs text-muted">Adjust one column to redistribute the remaining width.</p>
      {weights.map((value, i) => (
        <Slider
          key={i}
          label={String(i + 1) + '. ' + (block.headers[i] || 'Column')}
          min={MIN_WEIGHT}
          max={MAX_WEIGHT}
          value={value}
          display={(100 * value / total).toFixed(1) + '%'}
          onChange={(next) => update((prev) => {
            if (prev.type !== 'table') return prev;
            const columns = columnWeights(prev);
            columns[i] = next;
            return { ...prev, layout: { ...prev.layout, columns } };
          })}
        />
      ))}
    </div>
  );
}
