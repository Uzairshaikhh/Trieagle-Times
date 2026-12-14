'use client';

/**
 * Print route — opened by the PDF renderer (headless Chromium), not by people. Renders every
 * page at true size with the same canvas and layout engine as the designer, adds bleed,
 * optional crop marks and a slug line, runs preflight in-page, then signals readiness.
 * Authorised by a short-lived render token issued by the API.
 */
import { periodLabel } from '@trieagle/shared';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageCanvas, flowThreads, pageProblems, usePageLayout, type Problem } from '@/components/designer/PageCanvas';
import { DomMeasurer } from '@trieagle/layout-engine';
import { loadDesignFonts } from '@/lib/auto-layout';
import { BLOCK_LABEL, type DPage } from '@/lib/designer';
import { useStaticFonts } from '@trieagle/layout-engine';
// Static font instances for print (see useStaticFonts): embedded as TrueType, not Type 3.
import '@fontsource/source-serif-4/400.css';
import '@fontsource/source-serif-4/400-italic.css';
import '@fontsource/source-serif-4/500.css';
import '@fontsource/source-serif-4/600.css';
import '@fontsource/source-serif-4/700.css';
import '@fontsource/source-serif-4/700-italic.css';
import '@fontsource/source-serif-4/800.css';
import '@fontsource/source-serif-4/900.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import '@fontsource/inter/900.css';
import '@fontsource/noto-serif-devanagari/400.css';
import '@fontsource/noto-serif-devanagari/500.css';
import '@fontsource/noto-serif-devanagari/600.css';
import '@fontsource/noto-serif-devanagari/700.css';
import '@fontsource/noto-serif-devanagari/800.css';
import '@fontsource/noto-serif-devanagari/900.css';
import '@fontsource/noto-sans-devanagari/400.css';
import '@fontsource/noto-sans-devanagari/500.css';
import '@fontsource/noto-sans-devanagari/600.css';
import '@fontsource/noto-sans-devanagari/700.css';
import '@fontsource/noto-sans-devanagari/800.css';
import '@fontsource/playfair-display/400.css';
import '@fontsource/playfair-display/400-italic.css';
import '@fontsource/playfair-display/700.css';
import '@fontsource/playfair-display/800.css';
import '@fontsource/playfair-display/900.css';
// Reference-design faces (free substitutes for the faces in the publisher's sample PDF):
// Anton ≈ Impact, Oswald ≈ Bernard MT Condensed, Arimo = Arial metrics, Tinos = Times metrics.
import '@fontsource/anton/400.css';
import '@fontsource/oswald/500.css';
import '@fontsource/oswald/600.css';
import '@fontsource/oswald/700.css';
import '@fontsource/arimo/400.css';
import '@fontsource/arimo/400-italic.css';
import '@fontsource/arimo/700.css';
import '@fontsource/arimo/700-italic.css';
import '@fontsource/tinos/400.css';
import '@fontsource/tinos/700.css';

useStaticFonts(true);

interface PrintData {
  mode: 'proof' | 'print';
  cropMarks: boolean;
  slugMm: number;
  minPpi: number;
  issue: { id: string; edition: string; publication: string; language: 'en' | 'hi'; issueNumber: number; issueDate: string; periodEnd?: string | null; version: number };
  pages: DPage[];
}
interface Item {
  level: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  page?: number;
  block?: string;
}

const MARK = 0.25; // mm line weight for crop marks

type Para = { text: string; kind: 'p' | 'h' | 'quote' | 'li' };

/**
 * Continued stories, resolved by THIS renderer: each continuation page gets exactly the text after the
 * point where this renderer's own layout of the previous part ends. Line breaking can differ slightly
 * between the editor's browser and the print renderer; deriving the split here means the printed
 * newspaper never repeats or drops a word across "Continued on / from page" — whatever browser was used.
 */
function resolveContinuations(pages: DPage[]): DPage[] {
  const out = pages.map((p) => structuredClone(p));
  const shown = new Map<string, Para[]>();
  const splits = new Map<string, { paragraph: number; offset: number } | null>();
  const nonEmpty = (ps: Para[] | null | undefined) => (ps ?? []).filter((x) => x.text.trim());
  for (let pass = 0; pass < 3; pass++) {
    for (const pg of out) {
      const m = new DomMeasurer(document, pg.palette);
      for (const b of pg.blocks) {
        const from = b.content?.continuation?.fromBlockId;
        if (!from || !splits.has(from) || !shown.has(from)) continue;
        const sp = splits.get(from);
        const src = shown.get(from)!;
        b.content!.paragraphs = sp && sp.paragraph < src.length ? nonEmpty([{ ...src[sp.paragraph]!, text: src[sp.paragraph]!.text.slice(sp.offset) }, ...src.slice(sp.paragraph + 1)]) : [];
      }
      const flows = flowThreads(pg, m);
      for (const b of pg.blocks) {
        if (b.type !== 'TEXT_FLOW' || pg.blocks.some((o) => o.nextBlockId === b.id)) continue;
        shown.set(b.id, nonEmpty(b.content?.paragraphs as Para[] | undefined));
        const l = flows.get(b.id);
        if (b.content?.continuation?.toBlockId && l?.kind === 'flow') {
          splits.set(b.id, l.split);
          b.content.continuation = { ...b.content.continuation, split: l.split };
        }
      }
      m.dispose();
    }
  }
  return out;
}

function CropMarks({ w, h, bleed, slug }: { w: number; h: number; bleed: number; slug: number }) {
  // Marks sit in the slug, offset from the bleed, aligned with the trim edges.
  const off = slug + bleed;
  const len = Math.max(3, slug - 2);
  const lines: [number, number, number, number][] = [];
  for (const x of [off, off + w])
    for (const top of [true, false]) {
      const y1 = top ? 0.5 : off + h + bleed + 1.5;
      lines.push([x, y1, MARK, len]);
    }
  for (const y of [off, off + h])
    for (const left of [true, false]) {
      const x1 = left ? 0.5 : off + w + bleed + 1.5;
      lines.push([x1, y, len, MARK]);
    }
  return (
    <>
      {lines.map(([x, y, ww, hh], i) => (
        <span key={i} style={{ position: 'absolute', left: `${x - (ww === MARK ? MARK / 2 : 0)}mm`, top: `${y - (hh === MARK ? MARK / 2 : 0)}mm`, width: `${ww}mm`, height: `${hh}mm`, background: '#000' }} />
      ))}
    </>
  );
}

function Sheet({ data, page, index, onReport }: { data: PrintData; page: DPage; index: number; onReport: (i: number, items: Item[]) => void }) {
  const { layout, done } = usePageLayout(page);
  const ref = useRef<HTMLDivElement>(null);
  const reported = useRef(false);
  const { widthMm: W, heightMm: H, bleedMm: B } = page.page;
  const S = data.slugMm;

  useEffect(() => {
    if (!done || reported.current) return;
    const el = ref.current!;
    const imgs = [...el.querySelectorAll('img')];
    void Promise.all(imgs.map((im) => (im.complete ? Promise.resolve() : new Promise((r) => { im.onload = im.onerror = () => r(null); })))).then(() => {
      if (reported.current) return;
      reported.current = true;
      const n = page.page.pageNumber;
      const items: Item[] = pageProblems(page, layout, data.minPpi).map((p: Problem) => ({ level: p.level, code: p.message.includes('overset') || p.message.includes('does not fit') || p.message.includes('beyond the frame') ? 'PRINT-NO-OVERFLOW' : p.message.includes('ppi') ? 'IMAGE-RESOLUTION' : /continuation|continued story/.test(p.message) ? 'CONTINUATION' : p.message.includes('overlaps') ? 'OVERLAP' : p.message.includes('empty photo space') ? 'EMPTY-PHOTO' : p.message.includes('short for its space') ? 'BLANK-AREA' : 'PAGE-CHECK', message: p.message, page: n, block: page.blocks.find((b) => b.id === p.blockId)?.name }));
      // Images that failed to load would print as holes.
      for (const im of imgs) if (!im.naturalWidth) items.push({ level: 'error', code: 'IMAGE-MISSING', message: `An image did not load (${im.alt || 'no description'}).`, page: n });
      // Artwork outside photo blocks (masthead logo, ad creatives): effective resolution at printed size.
      for (const im of imgs) {
        const blockEl = im.closest('[data-block]');
        const blk = page.blocks.find((x) => x.name === blockEl?.getAttribute('data-block'));
        if (!im.naturalWidth || !blk || blk.type === 'IMAGE') continue;
        const widthMm = im.getBoundingClientRect().width / (96 / 25.4);
        const ppi = Math.min(im.naturalWidth / (widthMm / 25.4), im.naturalHeight / (im.getBoundingClientRect().height / (96 / 25.4) / 25.4));
        if (ppi < data.minPpi) items.push({ level: 'warning', code: blk.type === 'MASTHEAD' ? 'LOGO-RESOLUTION' : 'ARTWORK-RESOLUTION', message: blk.type === 'MASTHEAD' ? `The masthead logo prints at about ${Math.round(ppi)} ppi (minimum ${data.minPpi}). Supply a vector or ≥ 3000 px logo master.` : `Artwork in “${blk.name}” prints at about ${Math.round(ppi)} ppi (minimum ${data.minPpi}).`, page: n, block: blk.name });
      }
      // Empty frames print blank (placeholders never print).
      for (const b of page.blocks) {
        if (b.isHidden) continue;
        const empty = (b.type === 'TEXT_FLOW' && !b.content?.paragraphs?.length && !page.blocks.some((x) => x.nextBlockId === b.id)) || (['HEADLINE', 'CAPTION'].includes(b.type) && !b.content?.text && !b.content?.props?.['text']) || (b.type === 'IMAGE' && !b.media);
        if (empty) items.push({ level: 'warning', code: 'EMPTY-FRAME', message: `${BLOCK_LABEL[b.type] ?? b.type} “${b.name}” is empty and will print blank.`, page: n, block: b.name });
        // A block ending just short of the trim edge leaves a hairline of paper (needs to reach into the bleed).
        const edges = [b.xMm, b.yMm, W - (b.xMm + b.widthMm), H - (b.yMm + b.heightMm)];
        if ((b.type === 'IMAGE' || b.type === 'BOX' || b.type === 'BREAKING_STRIP') && edges.some((d) => d > 0.01 && d < 1)) items.push({ level: 'warning', code: 'NEAR-TRIM', message: `“${b.name}” stops less than 1 mm from the trim edge; extend it into the bleed or pull it back to the margin.`, page: n, block: b.name });
        const m = page.page.grid.margins;
        if (['HEADLINE', 'TEXT_FLOW', 'CAPTION', 'BYLINE', 'KICKER'].includes(b.type) && (b.xMm < m.left - 0.5 || b.yMm < m.top - 0.5 || b.xMm + b.widthMm > W - m.right + 0.5 || b.yMm + b.heightMm > H - m.bottom + 0.5)) items.push({ level: 'warning', code: 'OUTSIDE-SAFE-AREA', message: `Text block “${b.name}” extends outside the safe area and may be trimmed.`, page: n, block: b.name });
      }
      onReport(index, items);
    });
  }, [done, layout, page, data.minPpi, index, onReport, W, H]);

  return (
    <div className="sheet" ref={ref} style={{ position: 'relative', width: `${W + 2 * (B + S)}mm`, height: `${H + 2 * (B + S)}mm`, overflow: 'hidden', background: '#fff', breakAfter: 'page' }}>
      <div style={{ position: 'absolute', left: `${S}mm`, top: `${S}mm` }}>
        <PageCanvas data={page} layout={layout} zoom={1} guides={false} print />
      </div>
      {S > 0 && (
        <>
          <CropMarks w={W} h={H} bleed={B} slug={S} />
          <span style={{ position: 'absolute', left: `${S + B + 4}mm`, bottom: `${2}mm`, fontFamily: "Inter, Arial, sans-serif", fontSize: '6pt', color: '#000', whiteSpace: 'nowrap' }}>
            Trieagle Times · {data.issue.edition} · No. {data.issue.issueNumber} · {periodLabel(data.issue.issueDate, data.issue.periodEnd, 'en')} · page {page.page.pageNumber}/{data.pages.length} · version {data.issue.version} · {data.mode === 'proof' ? 'PROOF' : 'PRINT'}
          </span>
        </>
      )}
      {data.mode === 'proof' && (
        <span aria-hidden style={{ position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%) rotate(-35deg)', fontFamily: "Inter, Arial, sans-serif", fontSize: '64pt', fontWeight: 800, letterSpacing: '0.1em', color: 'rgba(198,2,2,0.12)', whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 1000 }}>
          PROOF — NOT FOR PRINT
        </span>
      )}
    </div>
  );
}

export default function PrintPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ token?: string }> }) {
  const { id } = use(params);
  const { token } = use(searchParams);
  const [data, setData] = useState<PrintData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reports = useRef<Map<number, Item[]>>(new Map());

  useEffect(() => {
    void fetch(`/api/v1/print-data/${id}?token=${encodeURIComponent(token ?? '')}`)
      .then(async (r) => {
        if (!r.ok) return setError(`Print data: ${r.status}`);
        const d = (await r.json()) as PrintData;
        // Fonts first: continuations are measured with the exact faces that print.
        await Promise.all(d.pages.map((p) => loadDesignFonts(p)));
        await document.fonts.ready;
        setData({ ...d, pages: resolveContinuations(d.pages) });
      })
      .catch((e: Error) => setError(e.message));
  }, [id, token]);

  const finish = useCallback(async (d: PrintData) => {
    await document.fonts.ready;
    const items = [...reports.current.values()].flat();
    const used = new Set<string>();
    for (const p of d.pages) for (const s of [...Object.values(p.typography), ...p.blocks.map((b) => b.style?.text).filter(Boolean)]) if (s) used.add((s as { fontFamily: string }).fontFamily);
    const faces = [...document.fonts].map((f) => ({ family: f.family.replace(/["']/g, ''), status: f.status }));
    for (const fam of used) {
      const mine = faces.filter((f) => f.family === fam || f.family === `${fam} Variable`);
      if (!mine.length) items.push({ level: 'error', code: 'FONT-MISSING', message: `Font “${fam}” is not installed for printing.` });
      else if (mine.some((f) => f.status === 'error')) items.push({ level: 'error', code: 'FONT-FAILED', message: `Font “${fam}” failed to load; text would print in a substitute face.` });
    }
    (window as unknown as { __TT_PREFLIGHT__: unknown }).__TT_PREFLIGHT__ = { items, pages: d.pages.length, fonts: faces.filter((f) => f.status === 'loaded') };
    (window as unknown as { __TT_PRINT_READY__: boolean }).__TT_PRINT_READY__ = true;
  }, []);

  const onReport = useCallback(
    (i: number, items: Item[]) => {
      reports.current.set(i, items);
      if (data && reports.current.size === data.pages.length) void finish(data);
    },
    [data, finish],
  );

  const pageCss = useMemo(() => {
    if (!data?.pages[0]) return '';
    const p = data.pages[0].page;
    const w = p.widthMm + 2 * (p.bleedMm + data.slugMm);
    const h = p.heightMm + 2 * (p.bleedMm + data.slugMm);
    return `@page { size: ${w}mm ${h}mm; margin: 0 } html, body { margin: 0 !important; padding: 0 !important; background: #fff !important } [data-designer-only] { display: none !important } .sheet:last-child { break-after: auto !important }`;
  }, [data]);

  if (error) return <p id="print-error">{error}</p>;
  if (!data) return null;
  return (
    <main lang={data.issue.language} className="tt-print-scope">
      <style>{pageCss}</style>
      {data.pages.map((p, i) => (
        <Sheet key={p.page.id} data={data} page={p} index={i} onReport={onReport} />
      ))}
    </main>
  );
}
