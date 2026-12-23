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
    <div className="space-y-3">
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
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold text-white bg-[#19232C] hover:bg-[#0F172A] disabled:opacity-60 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#19232C]"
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
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-[#B42318] border border-[#FECDCA] bg-[#FEF3F2] hover:bg-[#FEE4E2] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B42318]"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Remove</span>
          </button>
        )}

        <span className="text-[11px] text-[#64748B]">PNG, JPEG, WebP · max 8 MB · local only</span>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-[#FECDCA] bg-[#FEF3F2] px-2.5 py-2 text-xs text-[#B42318]"
        >
          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {imageRecord ? (
        <div className="flex items-center gap-2.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2">
          <div className="w-12 h-12 rounded border border-[#CBD5E1] overflow-hidden shrink-0 bg-[repeating-conic-gradient(#e2e8f0_0%_25%,#ffffff_0%_50%)_50%/10px_10px] flex items-center justify-center">
            <img
              src={imageRecord.dataUrl}
              alt={block.caption?.trim() || imageRecord.fileName}
              className="w-full h-full object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p title={imageRecord.fileName} className="text-xs font-semibold text-[#19232C] truncate">
              {imageRecord.fileName}
            </p>
            <p className="font-mono text-[11px] text-[#64748B] tabular-nums">
              {imageRecord.naturalWidth} × {imageRecord.naturalHeight}px ·{' '}
              {formatBytes(imageRecord.sizeBytes)}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-md border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-3 text-center text-xs text-[#64748B]">
          No image selected yet. Stored locally in your browser — never uploaded externally.
        </div>
      )}

      {/* Layout controls */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <span className="block text-[11px] font-semibold text-[#334155] mb-1">Fit mode</span>
          <div className="inline-flex rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-0.5 w-full">
            {FIT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={fit === opt.value}
                onClick={() => onUpdate((prev) => ({ ...prev, fit: opt.value }))}
                className={`flex-1 px-2.5 py-1 rounded text-xs font-semibold transition-colors cursor-pointer ${
                  fit === opt.value
                    ? 'bg-white text-[#19232C] shadow-xs ring-1 ring-[#CBD5E1]'
                    : 'text-[#526273] hover:text-[#19232C]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <span className="block text-[11px] font-semibold text-[#334155] mb-1">Alignment</span>
          <div className="inline-flex rounded-md border border-[#CBD5E1] bg-[#F8FAFC] p-0.5 w-full">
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
                className={`flex-1 inline-flex items-center justify-center py-1 rounded transition-colors cursor-pointer ${
                  align === value
                    ? 'bg-white text-[#19232C] shadow-xs ring-1 ring-[#CBD5E1]'
                    : 'text-[#526273] hover:text-[#19232C]'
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
        <div className="flex-1 min-w-0">
          <label
            htmlFor={`block-${block.id}-aspect`}
            className="block text-[11px] font-semibold text-[#334155] mb-1"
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
            className={`${inputBase} h-8 w-full min-w-0 max-w-full truncate text-xs py-0 border-[#CBD5E1]`}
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
          className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-semibold transition-colors cursor-pointer ${
            lockAspect
              ? 'border-[#19232C] bg-[#19232C] text-white'
              : 'border-[#CBD5E1] bg-white text-[#334155] hover:border-[#19232C]'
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
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor={`block-${block.id}-width`} className="text-[11px] font-semibold text-[#334155]">
              Width
            </label>
            <span className="font-mono text-[11px] text-[#526273] tabular-nums">{widthPercent}%</span>
          </div>
          <input
            id={`block-${block.id}-width`}
            type="range"
            min={25}
            max={100}
            step={5}
            value={widthPercent}
            onChange={(e) =>
              onUpdate((prev) => ({ ...prev, widthPercent: Number(e.target.value) }))
            }
            className="w-full accent-[#19232C] cursor-pointer"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor={`block-${block.id}-maxh`} className="text-[11px] font-semibold text-[#334155]">
              Max height
            </label>
            <span className="font-mono text-[11px] text-[#526273] tabular-nums">{maxHeight}px</span>
          </div>
          <input
            id={`block-${block.id}-maxh`}
            type="range"
            min={160}
            max={640}
            step={20}
            value={maxHeight}
            onChange={(e) =>
              onUpdate((prev) => ({ ...prev, maxHeight: Number(e.target.value) }))
            }
            className="w-full accent-[#19232C] cursor-pointer"
          />
        </div>
      </div>

      {/* Crop & Pan */}
      <div className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#334155]">Crop &amp; focus</span>
          <button
            type="button"
            disabled={zoom === 1 && cropX === 0 && cropY === 0}
            onClick={() => onUpdate((prev) => ({ ...prev, zoom: 1, cropX: 0, cropY: 0 }))}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#526273] hover:text-[#19232C] disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Reset crop</span>
          </button>
        </div>

        <div>
          <div className="flex items-center justify-between mb-0.5">
            <label htmlFor={`block-${block.id}-zoom`} className="text-[11px] text-[#526273]">
              Zoom
            </label>
            <span className="font-mono text-[11px] text-[#526273] tabular-nums">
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
            onChange={(e) => onUpdate((prev) => ({ ...prev, zoom: Number(e.target.value) }))}
            className="w-full accent-[#19232C] cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <div className="flex items-center justify-between mb-0.5">
              <label htmlFor={`block-${block.id}-cropx`} className="text-[11px] text-[#526273]">
                Pan X
              </label>
              <span className="font-mono text-[11px] text-[#526273] tabular-nums">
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
              onChange={(e) => onUpdate((prev) => ({ ...prev, cropX: Number(e.target.value) }))}
              className="w-full accent-[#19232C] disabled:opacity-40 cursor-pointer"
            />
          </div>
          <div>
            <div className="flex items-center justify-between mb-0.5">
              <label htmlFor={`block-${block.id}-cropy`} className="text-[11px] text-[#526273]">
                Pan Y
              </label>
              <span className="font-mono text-[11px] text-[#526273] tabular-nums">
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
              onChange={(e) => onUpdate((prev) => ({ ...prev, cropY: Number(e.target.value) }))}
              className="w-full accent-[#19232C] disabled:opacity-40 cursor-pointer"
            />
          </div>
        </div>
        {!cropActive && (
          <p className="text-[11px] text-[#64748B]">
            Switch Fit mode to Cover or zoom above 1.0× to pan the crop window.
          </p>
        )}
      </div>

      {/* Optional caption */}
      <div>
        <label
          htmlFor={`block-${block.id}-caption`}
          className="block text-[11px] font-semibold text-[#334155] mb-1"
        >
          Caption <span className="font-normal text-[#64748B]">(optional)</span>
        </label>
        <input
          id={`block-${block.id}-caption`}
          type="text"
          value={block.caption ?? ''}
          onChange={(e) => onUpdate((prev) => ({ ...prev, caption: e.target.value }))}
          placeholder="Add a short credit or note below the image"
          className={`${inputBase} h-9 text-xs border-[#CBD5E1]`}
        />
      </div>
    </div>
  );
}
