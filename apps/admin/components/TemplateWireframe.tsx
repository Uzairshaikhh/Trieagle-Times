import { blockRect, type BlockSpec, type PageSpec, type VariantSpec } from '@trieagle/template-schema';

const FILL: Partial<Record<BlockSpec['type'], string>> = {
  MASTHEAD: '#011C34',
  HEADLINE: '#171717',
  SUBHEADLINE: '#626262',
  KICKER: '#C60202',
  BREAKING_STRIP: '#C60202',
  IMAGE: '#BDB8AD',
  AD_ZONE: '#A6814D',
  CLASSIFIEDS: '#A6814D',
  IMPRINT: '#011C34',
  CORRECTIONS: '#183451',
  INDEX_BOX: '#F0EEE8',
  PULL_QUOTE: '#183451',
};

/** Draws a template page straight from its spec (trim box, safe area, columns, blocks). */
export function TemplateWireframe({ variant, page, width = 220 }: { variant: VariantSpec; page: PageSpec; width?: number }) {
  const { trimWidthMm: W, trimHeightMm: H, margins } = variant.page;
  const height = Math.round((width * H) / W);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={width} height={height} role="img" aria-label={`${page.role} page wireframe`} className="tt-print-scope border border-border bg-paper">
      <rect x={margins.left} y={margins.top} width={W - margins.left - margins.right} height={H - margins.top - margins.bottom} fill="none" stroke="#E7E5DF" strokeDasharray="2 2" strokeWidth={0.6} />
      {page.blocks.map((b, i) => {
        const r = blockRect(variant, page, b);
        const pal = variant.palette ?? {};
        const fill = b.type === 'KICKER' || b.type === 'BREAKING_STRIP' ? (pal['accent'] ?? FILL[b.type]) : b.type === 'HEADLINE' ? (pal['ink'] ?? FILL[b.type]) : b.type === 'INDEX_BOX' ? (pal['tint'] ?? FILL[b.type]) : FILL[b.type];
        if (b.type === 'TEXT_FLOW' || b.type === 'CAPTION' || b.type === 'BYLINE' || b.type === 'FOLIO' || b.type === 'SECTION_LABEL') {
          const lines = Math.max(1, Math.floor(r.height / 4.2));
          return (
            <g key={b.id ?? i}>
              {Array.from({ length: lines }, (_, i) => (
                <rect key={i} x={r.x} y={r.y + 1 + i * 4.2} width={i === lines - 1 ? r.width * 0.6 : r.width} height={1.3} fill="#D6D3CB" />
              ))}
            </g>
          );
        }
        return (
          <rect
            key={b.id ?? i}
            x={r.x}
            y={r.y}
            width={r.width}
            height={r.height}
            fill={fill ?? '#F4F3EF'}
            fillOpacity={b.type === 'HEADLINE' ? (b.layer === 'overlay' ? 0.6 : 0.85) : b.type === 'AD_ZONE' ? 0.25 : 1}
            stroke={b.isProtected ? '#C60202' : 'none'}
            strokeWidth={b.isProtected ? 0.8 : 0}
          />
        );
      })}
    </svg>
  );
}
