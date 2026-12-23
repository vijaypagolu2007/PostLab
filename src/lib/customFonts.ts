export type CustomFontFormat = 'ttf' | 'otf' | 'woff2';

export interface CustomFontRecord {
  id: string;
  label: string;
  familyName: string;
  format: CustomFontFormat;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  uploadedAt: number;
}

export const MAX_CUSTOM_FONT_BYTES = 5 * 1024 * 1024; // 5 MB
export const CUSTOM_FONT_ID_PREFIX = 'custom:';
const CUSTOM_FONT_ID_PATTERN = /^custom:[a-zA-Z0-9_-]+$/;

const IDB_NAME = 'bobbys-post-lab-fonts';
const IDB_STORE = 'custom-fonts';
const IDB_VERSION = 1;
const LS_FALLBACK_KEY = 'bobbys-post-lab:custom-fonts:v1';
const LS_FALLBACK_MAX_BYTES = 1.5 * 1024 * 1024;

const registeredFaces = new Map<string, FontFace>();
const registrationPromises = new Map<string, Promise<boolean>>();

export function isCustomFontId(value: unknown): value is `custom:${string}` {
  return typeof value === 'string' && CUSTOM_FONT_ID_PATTERN.test(value);
}

export function getCustomFontId(record: Pick<CustomFontRecord, 'id'>): `custom:${string}` {
  return `${CUSTOM_FONT_ID_PREFIX}${record.id}`;
}

export function getFontMimeType(format: CustomFontFormat): string {
  switch (format) {
    case 'woff2':
      return 'font/woff2';
    case 'otf':
      return 'font/otf';
    case 'ttf':
      return 'font/ttf';
  }
}

export function getFontCssFormat(format: CustomFontFormat): string {
  switch (format) {
    case 'woff2':
      return 'woff2';
    case 'otf':
      return 'opentype';
    case 'ttf':
      return 'truetype';
  }
}

export function getFontExtension(fileName: string): CustomFontFormat | null {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith('.woff2')) return 'woff2';
  if (lower.endsWith('.otf')) return 'otf';
  if (lower.endsWith('.ttf')) return 'ttf';
  return null;
}

/**
 * Validates the leading magic bytes of a font file so renamed or corrupt files
 * are rejected before reaching document.fonts or SVG export.
 */
export function detectFontMagicFormat(bytes: Uint8Array): CustomFontFormat | null {
  if (bytes.length < 4) return null;
  const b0 = bytes[0];
  const b1 = bytes[1];
  const b2 = bytes[2];
  const b3 = bytes[3];

  // WOFF2: 'wOF2'
  if (b0 === 0x77 && b1 === 0x4f && b2 === 0x46 && b3 === 0x32) {
    return 'woff2';
  }
  // OpenType CFF: 'OTTO'
  if (b0 === 0x4f && b1 === 0x54 && b2 === 0x54 && b3 === 0x4f) {
    return 'otf';
  }
  // TrueType sfnt: 0x00010000, 'true', or 'ttcf' collection
  if (b0 === 0x00 && b1 === 0x01 && b2 === 0x00 && b3 === 0x00) {
    return 'ttf';
  }
  if (b0 === 0x74 && b1 === 0x72 && b2 === 0x75 && b3 === 0x65) {
    return 'ttf';
  }
  if (b0 === 0x74 && b1 === 0x74 && b2 === 0x63 && b3 === 0x66) {
    return 'ttf';
  }
  return null;
}

export function validateFontBuffer(
  fileName: string,
  bytes: Uint8Array,
): { ok: true; format: CustomFontFormat } | { ok: false; error: string } {
  const ext = getFontExtension(fileName);
  if (!ext) {
    return {
      ok: false,
      error: 'Unsupported file type. Upload a .ttf, .otf, or .woff2 font file.',
    };
  }
  if (bytes.length === 0) {
    return {
      ok: false,
      error: 'This file is empty. Upload a valid .ttf, .otf, or .woff2 font.',
    };
  }
  if (bytes.length > MAX_CUSTOM_FONT_BYTES) {
    return {
      ok: false,
      error: 'Font file is too large (max 5 MB). Choose a smaller font file.',
    };
  }
  const magic = detectFontMagicFormat(bytes);
  if (!magic) {
    return {
      ok: false,
      error: 'This file does not appear to be a valid .ttf, .otf, or .woff2 font.',
    };
  }
  return { ok: true, format: magic };
}

export function sanitizeFontLabel(fileName: string): string {
  const withoutExt = fileName.replace(/\.(ttf|otf|woff2)$/i, '');
  const cleaned = withoutExt
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Custom Font').slice(0, 48);
}

export function makeCustomFontFamilyName(id: string): string {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, '');
  return `BobbyCustom_${safe || 'font'}`;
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

export async function parseAndValidateFontFile(file: File): Promise<CustomFontRecord> {
  const ext = getFontExtension(file.name);
  if (!ext) {
    throw new Error('Unsupported file type. Upload a .ttf, .otf, or .woff2 font file.');
  }
  if (file.size === 0) {
    throw new Error('This file is empty. Upload a valid .ttf, .otf, or .woff2 font.');
  }
  if (file.size > MAX_CUSTOM_FONT_BYTES) {
    throw new Error('Font file is too large (max 5 MB). Choose a smaller font file.');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const check = validateFontBuffer(file.name, bytes);
  if (!check.ok) {
    throw new Error(check.error);
  }

  const id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const familyName = makeCustomFontFamilyName(id);
  const label = sanitizeFontLabel(file.name);
  const format = check.format;
  const mimeType = getFontMimeType(format);
  const dataUrl = `data:${mimeType};base64,${arrayBufferToBase64(buffer)}`;

  // Validate parsing with the browser's FontFace decoder before accepting
  if (typeof FontFace !== 'undefined') {
    const testFace = new FontFace(familyName, buffer.slice(0));
    try {
      await testFace.load();
    } catch {
      throw new Error(
        'Could not decode this font file. Make sure it is an uncorrupted .ttf, .otf, or .woff2 font.',
      );
    }
  }

  return {
    id,
    label,
    familyName,
    format,
    mimeType,
    dataUrl,
    sizeBytes: buffer.byteLength,
    uploadedAt: Date.now(),
  };
}

export async function registerCustomFontFace(record: CustomFontRecord): Promise<boolean> {
  if (typeof document === 'undefined' || !document.fonts || typeof FontFace === 'undefined') {
    return false;
  }
  if (registeredFaces.has(record.familyName)) {
    return true;
  }
  const existing = registrationPromises.get(record.familyName);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const cssFormat = getFontCssFormat(record.format);
      const face = new FontFace(
        record.familyName,
        `url("${record.dataUrl}") format("${cssFormat}")`,
        { style: 'normal', weight: '100 900' },
      );
      await face.load();
      document.fonts.add(face);
      registeredFaces.set(record.familyName, face);
      return true;
    } catch {
      // Fallback for engines that reject variable weight descriptors on static fonts
      try {
        const cssFormat = getFontCssFormat(record.format);
        const face = new FontFace(
          record.familyName,
          `url("${record.dataUrl}") format("${cssFormat}")`,
          { style: 'normal', weight: 'normal' },
        );
        await face.load();
        document.fonts.add(face);
        registeredFaces.set(record.familyName, face);
        return true;
      } catch {
        return false;
      }
    } finally {
      registrationPromises.delete(record.familyName);
    }
  })();

  registrationPromises.set(record.familyName, promise);
  return promise;
}

export function unregisterCustomFontFace(record: CustomFontRecord): void {
  const face = registeredFaces.get(record.familyName);
  if (face && typeof document !== 'undefined' && document.fonts) {
    try {
      document.fonts.delete(face);
    } catch {
      // ignore
    }
  }
  registeredFaces.delete(record.familyName);
}

function openFontDb(): Promise<IDBDatabase | null> {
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

function sanitizeStoredRecord(raw: unknown): CustomFontRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    !obj.id ||
    typeof obj.label !== 'string' ||
    typeof obj.familyName !== 'string' ||
    !obj.familyName.startsWith('BobbyCustom_') ||
    (obj.format !== 'ttf' && obj.format !== 'otf' && obj.format !== 'woff2') ||
    typeof obj.mimeType !== 'string' ||
    typeof obj.dataUrl !== 'string' ||
    !obj.dataUrl.startsWith('data:font/')
  ) {
    return null;
  }
  return {
    id: obj.id,
    label: obj.label,
    familyName: obj.familyName,
    format: obj.format,
    mimeType: obj.mimeType,
    dataUrl: obj.dataUrl,
    sizeBytes: typeof obj.sizeBytes === 'number' ? obj.sizeBytes : 0,
    uploadedAt: typeof obj.uploadedAt === 'number' ? obj.uploadedAt : 0,
  };
}

function loadFromLocalStorageFallback(): CustomFontRecord[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(LS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(sanitizeStoredRecord)
      .filter((r): r is CustomFontRecord => r !== null);
  } catch {
    return [];
  }
}

function saveToLocalStorageFallback(records: CustomFontRecord[]): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const totalBytes = records.reduce((s, r) => s + r.sizeBytes, 0);
    if (totalBytes > LS_FALLBACK_MAX_BYTES) return false;
    window.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(records));
    return true;
  } catch {
    return false;
  }
}

export async function loadCustomFonts(): Promise<CustomFontRecord[]> {
  const db = await openFontDb();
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
          .map(sanitizeStoredRecord)
          .filter((r): r is CustomFontRecord => r !== null)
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

export async function saveCustomFont(
  record: CustomFontRecord,
  currentList: CustomFontRecord[],
): Promise<boolean> {
  const db = await openFontDb();
  if (!db) {
    return saveToLocalStorageFallback([...currentList, record]);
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
        resolve(saveToLocalStorageFallback([...currentList, record]));
      };
    } catch {
      db.close();
      resolve(saveToLocalStorageFallback([...currentList, record]));
    }
  });
}

export async function deleteCustomFont(
  id: string,
  remainingList: CustomFontRecord[],
): Promise<boolean> {
  const db = await openFontDb();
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
