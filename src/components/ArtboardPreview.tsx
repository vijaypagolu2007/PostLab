import type { LayoutDocument, SvgPrimitive } from '../lib/types';

interface ArtboardPreviewProps {
  doc: LayoutDocument;
}

function renderPrimitive(
  primitive: SvgPrimitive,
  index: number,
  clipIdMap: Map<number, string>,
) {
  switch (primitive.kind) {
    case 'rect':
      return (
        <rect
          key={index}
          x={primitive.x}
          y={primitive.y}
          width={primitive.width}
          height={primitive.height}
          rx={primitive.rx}
          ry={primitive.ry}
          fill={primitive.fill}
          fillOpacity={primitive.fillOpacity}
          stroke={primitive.stroke}
          strokeWidth={primitive.strokeWidth}
          strokeOpacity={primitive.strokeOpacity}
        />
      );

    case 'line':
      return (
        <line
          key={index}
          x1={primitive.x1}
          y1={primitive.y1}
          x2={primitive.x2}
          y2={primitive.y2}
          stroke={primitive.stroke}
          strokeWidth={primitive.strokeWidth}
          strokeOpacity={primitive.strokeOpacity}
          strokeDasharray={primitive.strokeDasharray}
        />
      );

    case 'path':
      return (
        <path
          key={index}
          d={primitive.d}
          fill={primitive.fill}
          stroke={primitive.stroke}
          strokeWidth={primitive.strokeWidth}
          strokeLinecap={primitive.strokeLinecap}
          strokeLinejoin={primitive.strokeLinejoin}
        />
      );

    case 'circle':
      return (
        <circle
          key={index}
          cx={primitive.cx}
          cy={primitive.cy}
          r={primitive.r}
          fill={primitive.fill}
          stroke={primitive.stroke}
          strokeWidth={primitive.strokeWidth}
          strokeOpacity={primitive.strokeOpacity}
        />
      );

    case 'image': {
      const clipId = clipIdMap.get(index);
      return (
        <image
          key={index}
          href={primitive.href}
          x={primitive.x}
          y={primitive.y}
          width={primitive.width}
          height={primitive.height}
          preserveAspectRatio="none"
          opacity={primitive.opacity}
          clipPath={clipId ? `url(#${clipId})` : undefined}
        />
      );
    }

    case 'text':
      return (
        <text
          key={index}
          x={primitive.x}
          y={primitive.y}
          fontFamily={primitive.fontFamily}
          fontSize={primitive.fontSize}
          fontWeight={primitive.fontWeight}
          fill={primitive.fill}
          fillOpacity={primitive.fillOpacity}
          textAnchor={primitive.textAnchor}
          letterSpacing={primitive.letterSpacing}
          dominantBaseline={primitive.dominantBaseline}
          xmlSpace={primitive.xmlSpacePreserve ? 'preserve' : undefined}
        >
          {primitive.runs && primitive.runs.length > 0
            ? primitive.runs.map((run, rIdx) => (
                <tspan key={rIdx} fill={run.fill} fontWeight={run.fontWeight}>
                  {run.text}
                </tspan>
              ))
            : primitive.content ?? ''}
        </text>
      );
  }
}

export function ArtboardPreview({ doc }: ArtboardPreviewProps) {
  const clipIdMap = new Map<number, string>();
  const clipDefs: Array<{ id: string; x: number; y: number; width: number; height: number; rx?: number }> = [];

  doc.primitives.forEach((primitive, idx) => {
    if (primitive.kind === 'image' && primitive.clipRect) {
      const id = `preview-img-clip-${idx}`;
      clipIdMap.set(idx, id);
      clipDefs.push({
        id,
        x: primitive.clipRect.x,
        y: primitive.clipRect.y,
        width: primitive.clipRect.width,
        height: primitive.clipRect.height,
        rx: primitive.clipRect.rx,
      });
    }
  });

  return (
    <div
      className="relative w-full h-full aspect-[4/5] rounded-[3px] overflow-hidden shadow-[0_14px_34px_-14px_rgba(25,35,44,0.22),0_1px_4px_rgba(25,35,44,0.08)] ring-1 ring-[#19232C]/12 bg-white"
      data-testid="artboard-preview"
      data-theme={doc.themeId}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={`0 0 ${doc.width} ${doc.height}`}
        role="img"
        aria-label={`${doc.title} preview`}
        className="block w-full h-full select-none"
      >
        <title>{doc.title}</title>
        {clipDefs.length > 0 && (
          <defs>
            {clipDefs.map((clip) => (
              <clipPath key={clip.id} id={clip.id}>
                <rect
                  x={clip.x}
                  y={clip.y}
                  width={clip.width}
                  height={clip.height}
                  rx={clip.rx}
                  ry={clip.rx}
                />
              </clipPath>
            ))}
          </defs>
        )}
        {doc.primitives.map((primitive, index) =>
          renderPrimitive(primitive, index, clipIdMap),
        )}
      </svg>
    </div>
  );
}
