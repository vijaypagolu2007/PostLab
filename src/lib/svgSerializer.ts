import type { LayoutDocument, SvgPrimitive } from './types';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt(num: number): string {
  return Number.isInteger(num) ? String(num) : Number(num.toFixed(2)).toString();
}

function attr(name: string, value: string | number | undefined): string {
  if (value === undefined) return '';
  return ` ${name}="${typeof value === 'number' ? fmt(value) : escapeXml(value)}"`;
}

function serializePrimitive(
  primitive: SvgPrimitive,
  clipIdMap: Map<number, string>,
  index: number,
): string {
  switch (primitive.kind) {
    case 'rect':
      return `<rect${attr('x', primitive.x)}${attr('y', primitive.y)}${attr('width', primitive.width)}${attr('height', primitive.height)}${attr('rx', primitive.rx)}${attr('ry', primitive.ry)}${attr('fill', primitive.fill)}${attr('fill-opacity', primitive.fillOpacity)}${attr('stroke', primitive.stroke)}${attr('stroke-width', primitive.strokeWidth)}${attr('stroke-opacity', primitive.strokeOpacity)} />`;

    case 'line':
      return `<line${attr('x1', primitive.x1)}${attr('y1', primitive.y1)}${attr('x2', primitive.x2)}${attr('y2', primitive.y2)}${attr('stroke', primitive.stroke)}${attr('stroke-width', primitive.strokeWidth)}${attr('stroke-opacity', primitive.strokeOpacity)}${attr('stroke-dasharray', primitive.strokeDasharray)} />`;

    case 'path':
      return `<path${attr('d', primitive.d)}${attr('fill', primitive.fill)}${attr('stroke', primitive.stroke)}${attr('stroke-width', primitive.strokeWidth)}${attr('stroke-linecap', primitive.strokeLinecap)}${attr('stroke-linejoin', primitive.strokeLinejoin)} />`;

    case 'circle':
      return `<circle${attr('cx', primitive.cx)}${attr('cy', primitive.cy)}${attr('r', primitive.r)}${attr('fill', primitive.fill)}${attr('stroke', primitive.stroke)}${attr('stroke-width', primitive.strokeWidth)}${attr('stroke-opacity', primitive.strokeOpacity)} />`;

    case 'image': {
      const clipId = clipIdMap.get(index);
      const clipAttr = clipId ? ` clip-path="url(#${clipId})"` : '';
      return `<image${attr('href', primitive.href)}${attr('x', primitive.x)}${attr('y', primitive.y)}${attr('width', primitive.width)}${attr('height', primitive.height)} preserveAspectRatio="none"${attr('opacity', primitive.opacity)}${clipAttr} />`;
    }

    case 'text': {
      const openAttrs = [
        attr('x', primitive.x),
        attr('y', primitive.y),
        attr('font-family', primitive.fontFamily),
        attr('font-size', primitive.fontSize),
        attr('font-weight', primitive.fontWeight),
        attr('fill', primitive.fill),
        attr('fill-opacity', primitive.fillOpacity),
        attr('text-anchor', primitive.textAnchor),
        attr('letter-spacing', primitive.letterSpacing),
        attr('dominant-baseline', primitive.dominantBaseline),
        primitive.xmlSpacePreserve ? ' xml:space="preserve"' : '',
      ].join('');

      if (primitive.runs && primitive.runs.length > 0) {
        const inner = primitive.runs
          .map((run) => {
            const runAttrs = [
              attr('fill', run.fill),
              attr('font-weight', run.fontWeight),
            ].join('');
            return `<tspan${runAttrs}>${escapeXml(run.text)}</tspan>`;
          })
          .join('');
        return `<text${openAttrs}>${inner}</text>`;
      }

      return `<text${openAttrs}>${escapeXml(primitive.content ?? '')}</text>`;
    }
  }
}

/**
 * Serializes a LayoutDocument into a standalone SVG XML document with
 * vector primitives, text, and optional embedded data-URI <image> blocks —
 * zero foreignObject and zero external URLs.
 */
export function serializeLayoutToSvg(
  doc: LayoutDocument,
  embeddedFontCss?: string,
): string {
  const clipIdMap = new Map<number, string>();
  const clipDefs: string[] = [];

  doc.primitives.forEach((p, idx) => {
    if (p.kind === 'image' && p.clipRect) {
      const id = `img-clip-${idx}`;
      clipIdMap.set(idx, id);
      const c = p.clipRect;
      clipDefs.push(
        `    <clipPath id="${id}"><rect${attr('x', c.x)}${attr('y', c.y)}${attr('width', c.width)}${attr('height', c.height)}${attr('rx', c.rx)}${attr('ry', c.rx)} /></clipPath>`,
      );
    }
  });

  const defsParts: string[] = [];
  if (embeddedFontCss) {
    defsParts.push(`    <style type="text/css"><![CDATA[${embeddedFontCss}]]></style>`);
  }
  if (clipDefs.length > 0) {
    defsParts.push(...clipDefs);
  }

  const body = doc.primitives
    .map((p, idx) => `  ${serializePrimitive(p, clipIdMap, idx)}`)
    .join('\n');
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${doc.width}" height="${doc.height}" viewBox="0 0 ${doc.width} ${doc.height}" role="img">`,
    `  <title>${escapeXml(doc.title)}</title>`,
  ];
  if (clipDefs.length === 0 && embeddedFontCss) {
    lines.push(`  <defs><style type="text/css"><![CDATA[${embeddedFontCss}]]></style></defs>`);
  } else if (defsParts.length > 0) {
    lines.push('  <defs>');
    lines.push(...defsParts);
    lines.push('  </defs>');
  }
  lines.push(body);
  lines.push('</svg>');
  return lines.join('\n');
}
