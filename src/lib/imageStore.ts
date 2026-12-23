import type { ImageAspectPreset, ImageFitMode, TextAlignMode } from './types';

export type SupportedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

export interface ImageRecord {
  id: string;
  fileName: string;
  mimeType: SupportedImageMime;
  dataUrl: string;
  naturalWidth: number;
  naturalHeight: number;
  sizeBytes: number;
  uploadedAt: number;
}

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB
export const MAX_IMAGE_DIMENSION = 12000;
const IDB_NAME = 'bobbys-post-lab-images';
const IDB_STORE = 'images';
const IDB_VERSION = 1;
const LS_FALLBACK_KEY = 'bobbys-post-lab:images:v1';
const LS_FALLBACK_MAX_BYTES = 1 * 1024 * 1024; // 1 MB

export function detectImageMagicMime(bytes: Uint8Array): SupportedImageMime | 'image/gif' | 'image/svg+xml' | null {
  if (bytes.length < 4) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  // WebP: 'RIFF' .... 'WEBP'
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // GIF: 'GIF87a' or 'GIF89a'
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }

  // Detect SVG text uploads so we give a clear message
  const head = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 256)))
    .trimStart()
    .toLowerCase();
  if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
    return 'image/svg+xml';
  }

  return null;
}

export function getImageExtensionHint(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 ? lower.slice(dot) : '';
}

export function validateImageBuffer(
  fileName: string,
  bytes: Uint8Array,
): { ok: true; mimeType: SupportedImageMime } | { ok: false; error: string } {
  const ext = getImageExtensionHint(fileName);
  if (ext === '.gif') {
    return {
      ok: false,
      error: 'GIF files are not supported (animated GIF export is out of scope). Upload a PNG, JPEG, or WebP image.',
    };
  }
  if (ext === '.svg') {
    return {
      ok: false,
      error: 'SVG uploads are not supported in Image blocks. Upload a PNG, JPEG, or WebP image.',
    };
  }
  if (bytes.length === 0) {
    return {
      ok: false,
      error: 'This file is empty. Upload a valid PNG, JPEG, or WebP image.',
    };
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    const mb = (bytes.length / (1024 * 1024)).toFixed(1);
    return {
      ok: false,
      error: `Image is too large (${mb} MB). Maximum supported size is 8 MB.`,
    };
  }

  const magic = detectImageMagicMime(bytes);
  if (magic === 'image/gif') {
    return {
      ok: false,
      error: 'GIF files are not supported (animated GIF export is out of scope). Upload a PNG, JPEG, or WebP image.',
    };
  }
  if (magic === 'image/svg+xml') {
    return {
      ok: false,
      error: 'SVG uploads are not supported in Image blocks. Upload a PNG, JPEG, or WebP image.',
    };
  }
  if (!magic) {
    return {
      ok: false,
      error: 'Unsupported or corrupted file. Upload a valid PNG, JPEG, or WebP image.',
    };
  }

  return { ok: true, mimeType: magic };
}

export function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

export function sanitizeImageFileName(fileName: string): string {
  const cleaned = fileName.replace(/[/\\]/g, '').trim();
  return (cleaned || 'image').slice(0, 80);
}

function decodeImageDimensions(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (width <= 0 || height <= 0) {
        reject(new Error('Image has invalid dimensions.'));
        return;
      }
      if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
        reject(new Error('Image dimensions are too large (max 12,000 px per side).'));
        return;
      }
      resolve({ width, height });
    };
    img.onerror = () => {
      reject(new Error('Could not decode this image. Ensure it is a valid PNG, JPEG, or WebP file.'));
    };
    img.src = dataUrl;
  });
}

export async function parseAndValidateImageFile(file: File): Promise<ImageRecord> {
  if (file.size === 0) {
    throw new Error('This file is empty. Upload a valid PNG, JPEG, or WebP image.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    throw new Error(`Image is too large (${mb} MB). Maximum supported size is 8 MB.`);
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const check = validateImageBuffer(file.name, bytes);
  if (!check.ok) {
    throw new Error(check.error);
  }

  const dataUrl = `data:${check.mimeType};base64,${arrayBufferToBase64(buffer)}`;
  const { width, height } = await decodeImageDimensions(dataUrl);

  const id = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

  return {
    id,
    fileName: sanitizeImageFileName(file.name),
    mimeType: check.mimeType,
    dataUrl,
    naturalWidth: width,
    naturalHeight: height,
    sizeBytes: buffer.byteLength,
    uploadedAt: Date.now(),
  };
}

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImagePlacementOptions {
  containerX: number;
  containerY: number;
  containerWidth: number;
  naturalWidth: number;
  naturalHeight: number;
  widthPercent?: number;
  maxHeight?: number;
  fit?: ImageFitMode;
  align?: TextAlignMode;
  lockAspect?: boolean;
  aspectRatio?: ImageAspectPreset;
  zoom?: number;
  cropX?: number;
  cropY?: number;
}

export interface ImagePlacement {
  frame: RectBox;
  draw: RectBox;
}

const ASPECT_RATIO_VALUES: Record<Exclude<ImageAspectPreset, 'auto'>, number> = {
  '16:9': 16 / 9,
  '3:2': 3 / 2,
  '4:3': 4 / 3,
  '1:1': 1,
  '4:5': 4 / 5,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

/**
 * Pure geometry helper used by Preview SVG, Standalone SVG export, AND Canvas 2D PNG export.
 * Returns exact `frame` (clip rect) and `draw` (image rect) coordinates with zero distortion.
 */
export function computeImagePlacement(options: ImagePlacementOptions): ImagePlacement {
  const safeNatW = Math.max(1, Number.isFinite(options.naturalWidth) ? options.naturalWidth : 1);
  const safeNatH = Math.max(1, Number.isFinite(options.naturalHeight) ? options.naturalHeight : 1);
  const natAspect = safeNatW / safeNatH;

  const widthPct = clamp(options.widthPercent ?? 100, 25, 100);
  const maxH = clamp(options.maxHeight ?? 460, 140, 680);
  const fit: ImageFitMode = options.fit === 'cover' ? 'cover' : 'contain';
  const align: TextAlignMode =
    options.align === 'left' || options.align === 'right' ? options.align : 'center';
  const aspectPreset: ImageAspectPreset = options.aspectRatio ?? 'auto';
  const lockAspect = options.lockAspect ?? true;

  // Target frame ratio
  let targetAspect: number;
  if (aspectPreset !== 'auto' && aspectPreset in ASPECT_RATIO_VALUES) {
    targetAspect = ASPECT_RATIO_VALUES[aspectPreset];
  } else if (lockAspect) {
    targetAspect = natAspect;
  } else {
    targetAspect = Math.max(0.5, Math.min(2.6, natAspect));
  }

  let frameW = (options.containerWidth * widthPct) / 100;
  let frameH = frameW / targetAspect;

  if (frameH > maxH) {
    frameH = maxH;
    if (lockAspect || aspectPreset !== 'auto') {
      frameW = Math.min(options.containerWidth, frameH * targetAspect);
    }
  }

  // Ensure sensible minimums
  frameW = Math.max(80, Math.min(options.containerWidth, frameW));
  frameH = Math.max(80, Math.min(maxH, frameH));

  let frameX = options.containerX;
  if (align === 'center') {
    frameX = options.containerX + (options.containerWidth - frameW) / 2;
  } else if (align === 'right') {
    frameX = options.containerX + (options.containerWidth - frameW);
  }
  const frameY = options.containerY;

  // Compute exact un-distorted draw rect inside frame
  const zoom = clamp(options.zoom ?? 1, 1, 3);
  const cropX = clamp(options.cropX ?? 0, -1, 1);
  const cropY = clamp(options.cropY ?? 0, -1, 1);

  const scaleContain = Math.min(frameW / safeNatW, frameH / safeNatH);
  const scaleCover = Math.max(frameW / safeNatW, frameH / safeNatH);
  const baseScale = fit === 'cover' ? scaleCover : scaleContain;
  const finalScale = baseScale * zoom;

  const drawW = safeNatW * finalScale;
  const drawH = safeNatH * finalScale;

  // Pan within overflow when larger than frame, or align inside letterbox when smaller
  const extraW = frameW - drawW; // negative when overflowing
  const extraH = frameH - drawH;

  let drawX: number;
  if (extraW < 0) {
    // cropX: -1 => show left edge (drawX = frameX), +1 => show right edge (drawX = frameX + extraW)
    const t = (cropX + 1) / 2;
    drawX = frameX + extraW * t;
  } else {
    drawX = frameX + extraW / 2;
  }

  let drawY: number;
  if (extraH < 0) {
    const t = (cropY + 1) / 2;
    drawY = frameY + extraH * t;
  } else {
    drawY = frameY + extraH / 2;
  }

  return {
    frame: {
      x: Math.round(frameX * 100) / 100,
      y: Math.round(frameY * 100) / 100,
      width: Math.round(frameW * 100) / 100,
      height: Math.round(frameH * 100) / 100,
    },
    draw: {
      x: Math.round(drawX * 100) / 100,
      y: Math.round(drawY * 100) / 100,
      width: Math.round(drawW * 100) / 100,
      height: Math.round(drawH * 100) / 100,
    },
  };
}

function openImageDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function sanitizeImageRecord(raw: unknown): ImageRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    !obj.id ||
    typeof obj.fileName !== 'string' ||
    (obj.mimeType !== 'image/png' &&
      obj.mimeType !== 'image/jpeg' &&
      obj.mimeType !== 'image/webp') ||
    typeof obj.dataUrl !== 'string' ||
    !obj.dataUrl.startsWith('data:image/') ||
    typeof obj.naturalWidth !== 'number' ||
    obj.naturalWidth <= 0 ||
    typeof obj.naturalHeight !== 'number' ||
    obj.naturalHeight <= 0
  ) {
    return null;
  }
  return {
    id: obj.id,
    fileName: obj.fileName,
    mimeType: obj.mimeType,
    dataUrl: obj.dataUrl,
    naturalWidth: obj.naturalWidth,
    naturalHeight: obj.naturalHeight,
    sizeBytes: typeof obj.sizeBytes === 'number' ? obj.sizeBytes : 0,
    uploadedAt: typeof obj.uploadedAt === 'number' ? obj.uploadedAt : 0,
  };
}

function loadFromLocalStorageFallback(): ImageRecord[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeImageRecord)
      .filter((r): r is ImageRecord => r !== null);
  } catch {
    return [];
  }
}

function saveToLocalStorageFallback(records: ImageRecord[]): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const total = records.reduce((s, r) => s + r.sizeBytes, 0);
    if (total > LS_FALLBACK_MAX_BYTES) return false;
    window.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export async function loadStoredImages(): Promise<ImageRecord[]> {
  const db = await openImageDb();
  if (!db) {
    return loadFromLocalStorageFallback();
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.getAll();
      req.onsuccess = () => {
        db.close();
        const rows = Array.isArray(req.result) ? req.result : [];
        const clean = rows
          .map(sanitizeImageRecord)
          .filter((r): r is ImageRecord => r !== null)
          .sort((a, b) => a.uploadedAt - b.uploadedAt);
        resolve(clean);
      };
      req.onerror = () => {
        db.close();
        resolve(loadFromLocalStorageFallback());
      };
    } catch {
      db.close();
      resolve(loadFromLocalStorageFallback());
    }
  });
}

export async function saveStoredImage(
  record: ImageRecord,
  currentList: ImageRecord[],
): Promise<boolean> {
  const db = await openImageDb();
  if (!db) {
    return saveToLocalStorageFallback([...currentList.filter((r) => r.id !== record.id), record]);
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(record);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(
          saveToLocalStorageFallback([...currentList.filter((r) => r.id !== record.id), record]),
        );
      };
    } catch {
      db.close();
      resolve(
        saveToLocalStorageFallback([...currentList.filter((r) => r.id !== record.id), record]),
      );
    }
  });
}

export async function deleteStoredImage(
  id: string,
  remainingList: ImageRecord[],
): Promise<boolean> {
  const db = await openImageDb();
  if (!db) {
    return saveToLocalStorageFallback(remainingList);
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(saveToLocalStorageFallback(remainingList));
      };
    } catch {
      db.close();
      resolve(saveToLocalStorageFallback(remainingList));
    }
  });
}
