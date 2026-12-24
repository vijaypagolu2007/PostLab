import type { BlockLayout, PostBlock, TableBlock } from './types';

type Key = Exclude<keyof BlockLayout, 'columns'>;
type Control = [key: Key, label: string, min: number, max: number, initial: number];

export function layoutControls(block: PostBlock): Control[] {
  switch (block.type) {
    case 'image': return [];
    case 'table': return [
      ['width', 'Table width', 65, 100, 100],
      ['padding', 'Row padding', 6, 32, 20],
    ];
    case 'comparison': return [
      ['width', 'Card width', 70, 100, 100],
      ['spacing', 'Card spacing', 50, 200, 100],
      ['padding', 'Inner padding', 14, 42, 28],
    ];
    case 'bars': return [
      ['width', 'Chart width', 65, 100, 100],
      ['plotHeight', 'Plot height', 75, 180, 100],
      ['spacing', (block.chartType ?? 'horizontal-bar') === 'horizontal-bar'
        ? 'Bar spacing' : 'Axis label spacing', 50, 200, 100],
    ];
    default: return [
      ['width', 'Block width', 50, 100, 100],
      ['font', 'Text size', 75, 125, 100],
      ['spacing', block.type === 'headline' || block.type === 'body'
        ? 'Line spacing' : 'Spacing', 65, 150, 100],
    ];
  }
}

export const MIN_WEIGHT = 50;
export const MAX_WEIGHT = 200;

export function sanitizeLayout(block: PostBlock, raw: unknown): BlockLayout | undefined {
  if (!raw || typeof raw !== 'object') return;
  const input = raw as Record<string, unknown>;
  const result: BlockLayout = {};
  for (const [key, , min, max, initial] of layoutControls(block)) {
    const value = input[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const bounded = Math.min(max, Math.max(min, Math.round(value)));
    if (bounded !== initial) result[key] = bounded;
  }
  if (block.type === 'table' && Array.isArray(input.columns)) {
    const weights = input.columns;
    result.columns = block.headers.map((_, i) => Number.isFinite(weights[i])
      ? Math.min(MAX_WEIGHT, Math.max(MIN_WEIGHT, Math.round(weights[i]))) : 100);
  }
  return Object.keys(result).length ? result : undefined;
}

export function columnWeights(block: TableBlock): number[] {
  return block.headers.map((_, i) => {
    if (block.layout?.columns) return block.layout.columns[i] ?? 100;
    switch (block.widthPreset) {
      case 'narrow-first': return i === 0 ? 68 : 115;
      case 'wide-first': return i === 0 ? 170 : 85;
      case 'wide-second': return i === 1 ? 185 : 85;
      case 'wide-last': return i === block.headers.length - 1 ? 175 : 85;
      default: return 100;
    }
  });
}

export function resetLayout(block: PostBlock): PostBlock {
  if (block.type === 'image') {
    return { ...block, widthPercent: 100, maxHeight: 420, fit: 'contain', align: 'center',
      aspectRatio: 'auto', lockAspect: true, zoom: 1, cropX: 0, cropY: 0 };
  }
  return { ...block, layout: undefined };
}
