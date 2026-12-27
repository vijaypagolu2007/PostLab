import {
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Lock,
  RotateCcw,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { ImageRecord } from '../lib/imageStore';
import type { ImageAspectPreset, ImageBlock, ImageFitMode, TextAlignMode } from '../lib/types';

interface ImageBlockEditorProps {
  block: ImageBlock;
  imageRecord?: ImageRecord;
  inputBase: string;
  onUploadImage: (blockId: string, file: File) => Promise<void>;
  onRemoveImage: (blockId: string) => void;
  onUpdate: (updater: (prev: ImageBlock) => ImageBlock) => void;
}

const ASPECT_OPTIONS: Array<{ value: ImageAspectPreset; label: string }> = [
  { value: 'auto', label: 'Auto (natural)' },
  { value: '16:9', label: '16:9' },
  { value: '3:2', label: '3:2' },
  { value: '4:3', label: '4:3' },
  { value: '1:1', label: '1:1' },
  { value: '4:5', label: '4:5' },
];

const FIT_OPTIONS: Array<{ value: ImageFitMode; label: string }> = [
  { value: 'contain', label: 'Contain' },
  { value: 'cover', label: 'Cover' },
];

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function ImageBlockEditor({
  block,
  imageRecord,
  inputBase,
  onUploadImage,
  onRemoveImage,
  onUpdate,
}: ImageBlockEditorProps) {
  const uploadButton = useRef<HTMLButtonElement>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const hasImage = Boolean(imageRecord);
  const zoom = block.zoom ?? 1;
  const cropX = block.cropX ?? 0;
  const cropY = block.cropY ?? 0;
  const fit = block.fit ?? 'contain';
  const align = block.align ?? 'center';
  const aspectRatio = block.aspectRatio ?? 'auto';
  const lockAspect = block.lockAspect ?? true;
  const widthPercent = block.widthPercent ?? 100;
  const maxHeight = block.maxHeight ?? 420;
  const cropActive = fit === 'cover' || zoom > 1.01;

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setErrorMsg(null);
    setUploading(true);
    try {
      await onUploadImage(block.id, file);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not load that image. Use a PNG, JPEG, or WebP file.',
      );
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-3 wrap-anywhere">
      {/* Hidden accessible file input (no duplicate native button) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
        className="hidden"
        aria-label="Upload local image file"
        onChange={(e) => void handleFileSelected(e.target.files?.[0])}
      />

      {/* Upload / preview row */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          ref={uploadButton}
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex min-h-11 items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white bg-action hover:bg-action-hover disabled:opacity-60 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{uploading ? 'Loading…' : hasImage ? 'Replace image' : 'Upload image'}</span>
        </button>

        {hasImage && (
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              onRemoveImage(block.id);
              uploadButton.current?.focus();
            }}
            className="inline-flex min-h-11 items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-danger border border-warning-line bg-warning hover:bg-warning transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-danger"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Remove</span>
          </button>
        )}

        <span className="text-xs text-muted">PNG, JPEG, WebP · max 8 MB · local only</span>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-warning-line bg-warning px-2.5 py-2 text-xs text-danger"
        >
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {imageRecord ? (
        <div className="flex items-center gap-2.5 rounded-md border border-divider bg-subtle p-2">
          <div className="w-12 h-12 rounded border border-line overflow-hidden shrink-0 bg-[repeating-conic-gradient(var(--color-divider)_0%_25%,var(--color-panel)_0%_50%)_50%/10px_10px] flex items-center justify-center">
            <img
              src={imageRecord.dataUrl}
              alt={block.caption?.trim() || imageRecord.fileName}
              className="w-full h-full object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p data-tip={imageRecord.fileName} className="text-xs font-semibold text-ink truncate">
              {imageRecord.fileName}
            </p>
            <p className="font-mono text-xs text-muted tabular-nums">
              {imageRecord.naturalWidth} × {imageRecord.naturalHeight}px ·{' '}
              {formatBytes(imageRecord.sizeBytes)}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-dashed border-line bg-subtle px-3 py-3 text-center text-xs text-muted">
          Images stay in this browser.
        </div>
      )}

      {/* Layout controls */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-2.5">
        <div>
          <span className="block text-xs font-semibold text-secondary mb-1">Fit mode</span>
          <div role="group" aria-label="Fit mode" className="flex flex-wrap rounded-md border border-line bg-subtle p-0.5">
            {FIT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={fit === opt.value}
                onClick={() => onUpdate((prev) => ({ ...prev, fit: opt.value }))}
                className={`min-h-11 flex-auto px-1.5 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  fit === opt.value
                    ? 'bg-panel text-ink shadow-xs ring-1 ring-focus'
                    : 'text-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-xs font-semibold text-secondary mb-1">Alignment</span>
          <div role="group" aria-label="Alignment" className="flex rounded-md border border-line bg-subtle p-0.5">
            {(
              [
                { value: 'left', icon: AlignLeft, label: 'Align left' },
                { value: 'center', icon: AlignCenter, label: 'Align center' },
                { value: 'right', icon: AlignRight, label: 'Align right' },
              ] as Array<{ value: TextAlignMode; icon: typeof AlignLeft; label: string }>
            ).map(({ value, icon: Icon, label }) => (
              <button
                key={value}
                type="button"
                aria-label={label}
                aria-pressed={align === value}
                onClick={() => onUpdate((prev) => ({ ...prev, align: value }))}
                className={`min-h-11 flex-1 inline-flex items-center justify-center py-1 rounded transition-colors cursor-pointer ${
                  align === value
                    ? 'bg-panel text-ink shadow-xs ring-1 ring-focus'
                    : 'text-muted hover:text-ink'
                }`}
              >
                <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Aspect ratio & lock */}
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex-[1_1_9rem] min-w-0">
          <label
            htmlFor={`block-${block.id}-aspect`}
            className="block text-xs font-semibold text-secondary mb-1"
          >
            Aspect ratio
          </label>
          <select
            id={`block-${block.id}-aspect`}
            value={aspectRatio}
            onChange={(e) =>
              onUpdate((prev) => ({
                ...prev,
                aspectRatio: e.target.value as ImageAspectPreset,
              }))
            }
            className={`${inputBase} min-h-11 w-full min-w-0 max-w-full truncate text-xs py-0 border-line`}
          >
            {ASPECT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          aria-pressed={lockAspect}
          onClick={() => onUpdate((prev) => ({ ...prev, lockAspect: !lockAspect }))}
          className={`inline-flex min-h-11 items-center gap-1.5 px-2.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
            lockAspect
              ? 'border-focus bg-action text-white'
              : 'border-line bg-panel text-secondary hover:border-focus'
          }`}
        >
          {lockAspect ? (
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{lockAspect ? 'Ratio locked' : 'Free ratio'}</span>
        </button>
      </div>

      {/* Size sliders */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-3">
        <div>
          <div className="flex flex-wrap items-center justify-between mb-1">
            <label htmlFor={`block-${block.id}-width`} className="text-xs font-semibold text-secondary">
              Width
            </label>
            <span className="font-mono text-xs text-muted tabular-nums">{widthPercent}%</span>
          </div>
          <input
            id={`block-${block.id}-width`}
            type="range"
            min={25}
            max={100}
            step={5}
            value={widthPercent}
            aria-valuetext={widthPercent + '%'}
            onChange={(e) =>
              onUpdate((prev) => ({ ...prev, widthPercent: Number(e.target.value) }))
            }
            className="block min-h-11 w-full accent-focus cursor-pointer"
          />
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between mb-1">
            <label htmlFor={`block-${block.id}-maxh`} className="text-xs font-semibold text-secondary">
              Max height
            </label>
            <span className="font-mono text-xs text-muted tabular-nums">{maxHeight}px</span>
          </div>
          <input
            id={`block-${block.id}-maxh`}
            type="range"
            min={160}
            max={640}
            step={20}
            value={maxHeight}
            aria-valuetext={maxHeight + ' pixels'}
            onChange={(e) =>
              onUpdate((prev) => ({ ...prev, maxHeight: Number(e.target.value) }))
            }
            className="block min-h-11 w-full accent-focus cursor-pointer"
          />
        </div>
      </div>

      {/* Crop & Pan */}
      <div className="rounded-md border border-divider bg-subtle p-2.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-secondary">Crop &amp; focus</span>
          <button
            type="button"
            disabled={zoom === 1 && cropX === 0 && cropY === 0}
            onClick={() => onUpdate((prev) => ({ ...prev, zoom: 1, cropX: 0, cropY: 0 }))}
            className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-muted hover:text-ink disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Reset crop</span>
          </button>
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between mb-0.5">
            <label htmlFor={`block-${block.id}-zoom`} className="text-xs text-muted">
              Zoom
            </label>
            <span className="font-mono text-xs text-muted tabular-nums">
              {zoom.toFixed(1)}×
            </span>
          </div>
          <input
            id={`block-${block.id}-zoom`}
            type="range"
            min={1}
            max={3}
            step={0.1}
            value={zoom}
            aria-valuetext={zoom.toFixed(1) + '×'}
            onChange={(e) => onUpdate((prev) => ({ ...prev, zoom: Number(e.target.value) }))}
            className="block min-h-11 w-full accent-focus cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2.5">
          <div>
            <div className="flex flex-wrap items-center justify-between mb-0.5">
              <label htmlFor={`block-${block.id}-cropx`} className="text-xs text-muted">
                Pan X
              </label>
              <span className="font-mono text-xs text-muted tabular-nums">
                {Math.round(cropX * 100)}%
              </span>
            </div>
            <input
              id={`block-${block.id}-cropx`}
              type="range"
              min={-1}
              max={1}
              step={0.05}
              disabled={!cropActive}
              value={cropX}
              aria-valuetext={Math.round(cropX * 100) + '%'}
              onChange={(e) => onUpdate((prev) => ({ ...prev, cropX: Number(e.target.value) }))}
              className="block min-h-11 w-full accent-focus disabled:opacity-40 cursor-pointer"
            />
          </div>
          <div>
            <div className="flex flex-wrap items-center justify-between mb-0.5">
              <label htmlFor={`block-${block.id}-cropy`} className="text-xs text-muted">
                Pan Y
              </label>
              <span className="font-mono text-xs text-muted tabular-nums">
                {Math.round(cropY * 100)}%
              </span>
            </div>
            <input
              id={`block-${block.id}-cropy`}
              type="range"
              min={-1}
              max={1}
              step={0.05}
              disabled={!cropActive}
              value={cropY}
              aria-valuetext={Math.round(cropY * 100) + '%'}
              onChange={(e) => onUpdate((prev) => ({ ...prev, cropY: Number(e.target.value) }))}
              className="block min-h-11 w-full accent-focus disabled:opacity-40 cursor-pointer"
            />
          </div>
        </div>
        {!cropActive && (
          <p className="text-xs text-muted">
            Switch Fit mode to Cover or zoom above 1.0× to pan the crop window.
          </p>
        )}
      </div>

      {/* Optional caption */}
      <div>
        <label
          htmlFor={`block-${block.id}-caption`}
          className="block text-xs font-semibold text-secondary mb-1"
        >
          Caption <span className="font-normal text-muted">(optional)</span>
        </label>
        <input
          id={`block-${block.id}-caption`}
          type="text"
          value={block.caption ?? ''}
          onChange={(e) => onUpdate((prev) => ({ ...prev, caption: e.target.value }))}
          placeholder="Add a short credit or note below the image"
          className={`${inputBase} min-h-11 text-xs border-line`}
        />
      </div>
    </div>
  );
}
