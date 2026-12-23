import type { CustomFontRecord } from './customFonts';
import { buildCanvasFontString, ensureDocumentFontsLoaded } from './fontMetrics';
import { ARTBOARD_HEIGHT, ARTBOARD_WIDTH } from './quizLayout';
import { buildEmbeddedFontCss } from './svgFontEmbed';
import { serializeLayoutToSvg } from './svgSerializer';
import type { LayoutDocument, SvgPrimitive, TextPrimitive } from './types';

function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || 'bobby-post';
}

export function getExportFilename(label: string, ext: 'png' | 'svg'): string {
  return `${slugify(label)}.${ext}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function applyLetterSpacing(
  ctx: CanvasRenderingContext2D,
  letterSpacing: number,
): void {
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing =
      letterSpacing ? `${letterSpacing}px` : '0px';
  }
}

function drawTextPrimitive(
  ctx: CanvasRenderingContext2D,
  primitive: TextPrimitive,
): void {
  ctx.save();
  ctx.globalAlpha = primitive.fillOpacity ?? 1;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign =
    primitive.textAnchor === 'middle'
      ? 'center'
      : primitive.textAnchor === 'end'
        ? 'right'
        : 'left';

  const ls = primitive.letterSpacing ?? 0;
  applyLetterSpacing(ctx, ls);

  if (primitive.runs && primitive.runs.length > 0) {
    // Compute total width if centered/right-aligned
    let totalW = 0;
    if (primitive.textAnchor === 'middle' || primitive.textAnchor === 'end') {
      for (const run of primitive.runs) {
        const weight = run.fontWeight ?? primitive.fontWeight ?? 400;
        ctx.font = buildCanvasFontString(primitive.fontFamily, primitive.fontSize, weight);
        totalW += ctx.measureText(run.text).width;
      }
    }

    let cursorX =
      primitive.textAnchor === 'middle'
        ? primitive.x - totalW / 2
        : primitive.textAnchor === 'end'
          ? primitive.x - totalW
          : primitive.x;

    ctx.textAlign = 'left';
    for (let i = 0; i < primitive.runs.length; i += 1) {
      const run = primitive.runs[i];
      const weight = run.fontWeight ?? primitive.fontWeight ?? 400;
      ctx.font = buildCanvasFontString(primitive.fontFamily, primitive.fontSize, weight);
      ctx.fillStyle = run.fill ?? primitive.fill;
      ctx.fillText(run.text, cursorX, primitive.y);
      cursorX += ctx.measureText(run.text).width;
    }
    ctx.restore();
    return;
  }

  ctx.font = buildCanvasFontString(
    primitive.fontFamily,
    primitive.fontSize,
    primitive.fontWeight ?? 400,
  );
  ctx.fillStyle = primitive.fill;
  ctx.fillText(primitive.content ?? '', primitive.x, primitive.y);
  ctx.restore();
}

function loadImageElement(href: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode embedded image for export.'));
    img.src = href;
  });
}

function drawPrimitive(
  ctx: CanvasRenderingContext2D,
  primitive: SvgPrimitive,
  loadedImages: Map<string, HTMLImageElement>,
): void {
  switch (primitive.kind) {
    case 'rect': {
      ctx.save();
      const radius = primitive.rx ?? 0;
      ctx.beginPath();
      if (radius > 0 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(primitive.x, primitive.y, primitive.width, primitive.height, radius);
      } else {
        ctx.rect(primitive.x, primitive.y, primitive.width, primitive.height);
      }
      if (primitive.fill && primitive.fill !== 'none') {
        ctx.globalAlpha = primitive.fillOpacity ?? 1;
        ctx.fillStyle = primitive.fill;
        ctx.fill();
      }
      if (primitive.stroke && primitive.stroke !== 'none') {
        ctx.globalAlpha = primitive.strokeOpacity ?? 1;
        ctx.strokeStyle = primitive.stroke;
        ctx.lineWidth = primitive.strokeWidth ?? 1;
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'line': {
      ctx.save();
      ctx.globalAlpha = primitive.strokeOpacity ?? 1;
      ctx.strokeStyle = primitive.stroke;
      ctx.lineWidth = primitive.strokeWidth ?? 1;
      if (primitive.strokeDasharray) {
        const parts = primitive.strokeDasharray
          .split(/[\s,]+/)
          .map(Number)
          .filter((n) => Number.isFinite(n) && n >= 0);
        if (parts.length > 0 && typeof ctx.setLineDash === 'function') {
          ctx.setLineDash(parts);
        }
      }
      ctx.beginPath();
      ctx.moveTo(primitive.x1, primitive.y1);
      ctx.lineTo(primitive.x2, primitive.y2);
      ctx.stroke();
      ctx.restore();
      break;
    }

    case 'path': {
      ctx.save();
      const p2d = new Path2D(primitive.d);
      if (primitive.fill && primitive.fill !== 'none') {
        ctx.fillStyle = primitive.fill;
        ctx.fill(p2d);
      }
      if (primitive.stroke && primitive.stroke !== 'none') {
        ctx.strokeStyle = primitive.stroke;
        ctx.lineWidth = primitive.strokeWidth ?? 1;
        ctx.lineCap = primitive.strokeLinecap ?? 'butt';
        ctx.lineJoin = primitive.strokeLinejoin ?? 'miter';
        ctx.stroke(p2d);
      }
      ctx.restore();
      break;
    }

    case 'circle': {
      ctx.save();
      ctx.beginPath();
      ctx.arc(primitive.cx, primitive.cy, primitive.r, 0, Math.PI * 2);
      if (primitive.fill && primitive.fill !== 'none') {
        ctx.fillStyle = primitive.fill;
        ctx.fill();
      }
      if (primitive.stroke && primitive.stroke !== 'none') {
        ctx.globalAlpha = primitive.strokeOpacity ?? 1;
        ctx.strokeStyle = primitive.stroke;
        ctx.lineWidth = primitive.strokeWidth ?? 1;
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case 'image': {
      const img = loadedImages.get(primitive.href);
      if (!img) break;
      ctx.save();
      if (primitive.clipRect) {
        const c = primitive.clipRect;
        const r = c.rx ?? 0;
        ctx.beginPath();
        if (r > 0 && typeof ctx.roundRect === 'function') {
          ctx.roundRect(c.x, c.y, c.width, c.height, r);
        } else {
          ctx.rect(c.x, c.y, c.width, c.height);
        }
        ctx.clip();
      }
      ctx.globalAlpha = primitive.opacity ?? 1;
      ctx.drawImage(img, primitive.x, primitive.y, primitive.width, primitive.height);
      ctx.restore();
      break;
    }

    case 'text':
      drawTextPrimitive(ctx, primitive);
      break;
  }
}

// SVG clip paths alone leave the entire uploaded file recoverable. Render only
// the frame, at up to 4x artboard density, and discard the original bytes.
export async function prepareSvgImages(doc: LayoutDocument): Promise<LayoutDocument> {
  const primitives: SvgPrimitive[] = [];
  for (const p of doc.primitives) {
    if (p.kind !== 'image') {
      primitives.push(p);
      continue;
    }
    const image = await loadImageElement(p.href);
    const { x, y, width, height } = p.clipRect ?? p;
    const density = Math.min(4, Math.max(1, image.naturalWidth / p.width, image.naturalHeight / p.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * density);
    canvas.height = Math.ceil(height * density);
    const ctx = canvas.getContext('2d');
    if (!ctx || (p.clipRect?.rx && !ctx.roundRect)) {
      throw new Error('Cannot safely crop this image in this browser. Try PNG.');
    }
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.translate(-x, -y);
    ctx.imageSmoothingQuality = 'high';
    drawPrimitive(ctx, p, new Map([[p.href, image]]));
    const href = canvas.toDataURL('image/png');
    if (!href.startsWith('data:image/png;base64,')) throw new Error('Could not encode cropped image.');
    primitives.push({ kind: 'image', x, y, width, height, href });
    canvas.width = 0;
  }
  return { ...doc, primitives };
}

export async function downloadLayoutSvg(
  doc: LayoutDocument,
  label: string,
  customFonts?: CustomFontRecord[],
): Promise<void> {
  if (doc.hasClip) {
    throw new Error('Cannot export while text clips. Shorten flagged blocks first.');
  }
  await ensureDocumentFontsLoaded(doc, customFonts);
  const embeddedFontCss = await buildEmbeddedFontCss(doc, customFonts);
  const svgString = serializeLayoutToSvg(await prepareSvgImages(doc), embeddedFontCss || undefined);
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(blob, getExportFilename(label, 'svg'));
}

/**
 * Renders the typed LayoutDocument directly onto a 1080x1350 Canvas 2D context
 * AFTER ensuring all bundled @fontsource fonts, custom uploaded fonts, and
 * embedded local images are loaded.
 */
export async function renderLayoutToPngBlob(
  doc: LayoutDocument,
  customFonts?: CustomFontRecord[],
): Promise<Blob> {
  if (doc.hasClip) {
    throw new Error('Cannot export while text clips. Shorten flagged blocks first.');
  }

  await ensureDocumentFontsLoaded(doc, customFonts);

  const uniqueImageHrefs = new Set<string>();
  for (const primitive of doc.primitives) {
    if (primitive.kind === 'image' && primitive.href) {
      uniqueImageHrefs.add(primitive.href);
    }
  }
  const loadedImages = new Map<string, HTMLImageElement>();
  await Promise.all(
    Array.from(uniqueImageHrefs).map(async (href) => {
      const img = await loadImageElement(href);
      loadedImages.set(href, img);
    }),
  );

  const canvas = document.createElement('canvas');
  canvas.width = ARTBOARD_WIDTH;
  canvas.height = ARTBOARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  ctx.fillStyle = doc.background;
  ctx.fillRect(0, 0, ARTBOARD_WIDTH, ARTBOARD_HEIGHT);

  for (const primitive of doc.primitives) {
    drawPrimitive(ctx, primitive, loadedImages);
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode PNG output.'));
          return;
        }
        resolve(blob);
      },
      'image/png',
      1,
    );
  });
}

export async function downloadLayoutPng(
  doc: LayoutDocument,
  label: string,
  customFonts?: CustomFontRecord[],
): Promise<void> {
  const blob = await renderLayoutToPngBlob(doc, customFonts);
  triggerDownload(blob, getExportFilename(label, 'png'));
}
