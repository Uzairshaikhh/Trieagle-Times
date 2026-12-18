/**
 * Reads an uploaded newspaper design with local, open-source tools only (pdf.js, Apache-2.0;
 * @napi-rs/canvas, MIT; sharp) — no AI service and no network calls.
 *
 * For PDFs it renders page previews and extracts what the file really contains: text runs
 * with their fonts and sizes, image placements, and page size. From that it SUGGESTS
 * regions (headline, body columns, photos, masthead, folio, imprint). Suggestions are
 * starting points for the manual reconstruction editor — they are never presented as a
 * finished editable layout. Images and SVGs carry no text layer, so their regions are
 * drawn by hand.
 *
 * Legacy Hindi fonts (Kruti Dev, Chanakya, 4C…, DV-TT, Shusha and similar) store Devanagari
 * as Latin code points; their extracted "text" is meaningless and is flagged, never used.
 */
import sharp from 'sharp';

export const PT_TO_MM = 25.4 / 72;
const LEGACY_FONT = /^(?:[A-Z]{6}\+)?(4C|Kruti|Chanakya|DV-?TT|DVB-?TT|Shusha|Walkman|Agra|APS-|Shree-|Krishna|Devlys|Aman|Akruti|Marathi-|Sanskrit-?99|Vakil)/i;
const DEVANAGARI = /[ऀ-ॿ]/;

export type RegionType = 'MASTHEAD' | 'FOLIO' | 'HEADLINE' | 'SUBHEADLINE' | 'KICKER' | 'TEXT_FLOW' | 'IMAGE' | 'CAPTION' | 'AD_ZONE' | 'IMPRINT' | 'RULE' | 'SECTION_LABEL' | 'BOX';
export const REGION_TYPES: readonly RegionType[] = ['MASTHEAD', 'FOLIO', 'HEADLINE', 'SUBHEADLINE', 'KICKER', 'TEXT_FLOW', 'IMAGE', 'CAPTION', 'AD_ZONE', 'IMPRINT', 'RULE', 'SECTION_LABEL', 'BOX'];

export interface Region {
  id: string;
  type: RegionType;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  /** Text frames: number of columns inside the frame. */
  columns?: number;
  /** Story group (headline + text + photo that belong together). */
  group?: string;
  /** Measured hints from the source (PDF text layer). */
  hint?: { fontSizePt?: number; fontName?: string; bold?: boolean; align?: 'left' | 'center' | 'justify'; sample?: string; legacyEncoding?: boolean };
  props?: Record<string, unknown>;
  source: 'auto' | 'manual';
}

export interface PageAnalysis {
  pageNumber: number;
  widthMm: number;
  heightMm: number;
  fonts: { name: string; items: number; legacyEncoding: boolean }[];
  textRuns: number;
  images: number;
  legacyHindi: boolean;
  hasTextLayer: boolean;
  suggestions: Region[];
}

export interface RenderedPage {
  analysis: PageAnalysis;
  preview: Buffer; // WebP, 1600 px wide
  thumb: Buffer; // WebP, 360 px wide
  widthPx: number;
  heightPx: number;
}

export interface AnalysisResult {
  kind: 'PDF' | 'IMAGE' | 'SVG';
  pages: RenderedPage[];
  findings: { level: 'info' | 'warning'; code: string; message: string; page?: number }[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;
let seq = 0;
const rid = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;

interface TextItem {
  str: string;
  x: number;
  y: number; // top, mm
  w: number;
  h: number; // font size, pt
  font: string;
  legacy: boolean;
}

/** Groups text runs into blocks and classifies them by size and position. */
function suggestRegions(items: TextItem[], images: { x: number; y: number; w: number; h: number }[], page: { w: number; h: number; n: number }): Region[] {
  const out: Region[] = [];
  const bodySizes = items.filter((i) => i.str.trim().length > 3).map((i) => r1(i.h));
  const mode = (() => {
    const c = new Map<number, number>();
    for (const s of bodySizes) c.set(s, (c.get(s) ?? 0) + 1);
    return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
  })();
  // 1a) Words → lines (justified text arrives word by word). The gap limit stays below a column gutter.
  type Line = { x1: number; x2: number; y: number; h: number; font: string; legacy: boolean; text: string };
  const lines: Line[] = [];
  for (const it of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    if (!it.str.trim()) continue;
    const hMm = it.h * PT_TO_MM;
    const l = lines.find((k) => Math.abs(k.y - it.y) < hMm * 0.35 && Math.abs(k.h - it.h) < Math.max(1, k.h * 0.15) && it.x - k.x2 < hMm * 0.7 && it.x - k.x2 > -hMm);
    if (l) {
      l.x2 = Math.max(l.x2, it.x + it.w);
      l.text += ` ${it.str}`;
    } else lines.push({ x1: it.x, x2: it.x + it.w, y: it.y, h: it.h, font: it.font, legacy: it.legacy, text: it.str });
  }
  // 1b) Lines → blocks: same size class, vertically close, and really in the same column (≥ 50 % horizontal overlap).
  type Blk = { x1: number; y1: number; x2: number; y2: number; size: number; font: string; legacy: boolean; text: string; lines: number };
  const blocks: Blk[] = [];
  const klass = (size: number) => (size > mode * 1.6 ? 'head' : size > mode * 1.15 ? 'sub' : 'body');
  for (const it of lines.sort((a, b) => a.y - b.y || a.x1 - b.x1)) {
    const hMm = it.h * PT_TO_MM;
    const cls = klass(it.h);
    const b = blocks.find((k) => {
      const overlap = Math.min(k.x2, it.x2) - Math.max(k.x1, it.x1);
      return klass(k.size) === cls && it.y >= k.y1 - hMm && it.y - k.y2 < hMm * (cls === 'body' ? 1.2 : 0.9) && overlap > 0.5 * Math.min(k.x2 - k.x1, it.x2 - it.x1) && it.x2 - it.x1 <= (cls === 'body' ? 2.5 : 8) * Math.max(1, k.x2 - k.x1) && Math.abs(it.h - k.size) < Math.max(1.5, k.size * 0.25);
    });
    if (b) {
      b.x1 = Math.min(b.x1, it.x1);
      b.x2 = Math.max(b.x2, it.x2);
      b.lines++;
      b.y2 = Math.max(b.y2, it.y + hMm);
      b.text += ` ${it.text}`;
    } else blocks.push({ x1: it.x1, y1: it.y, x2: it.x2, y2: it.y + hMm, size: it.h, font: it.font, legacy: it.legacy, text: it.text, lines: 1 });
  }
  // 2) Body blocks side by side with matching tops → one text frame with N columns.
  const used = new Set<Blk>();
  const isImprint = (b: Blk) => !b.legacy && /printed|published|मुद्रित|प्रकाशित/i.test(b.text) && b.y1 > page.h * 0.8;
  const body = blocks.filter((b) => b.size <= mode * 1.15 && b.lines >= 2 && !isImprint(b)).sort((a, b) => a.y1 - b.y1 || a.x1 - b.x1);
  for (const b of body) {
    if (used.has(b)) continue;
    const row = body.filter((o) => !used.has(o) && Math.abs(o.y1 - b.y1) < 6 && Math.abs(o.y2 - b.y2) < 40 && Math.abs(o.x2 - o.x1 - (b.x2 - b.x1)) < 8);
    // Consecutive columns starting at this block, each within a gutter of the previous one.
    const cols = [b];
    for (const o of row.filter((x) => x !== b && x.x1 > b.x1).sort((a, c) => a.x1 - c.x1)) {
      const prev = cols[cols.length - 1]!;
      if (o.x1 - prev.x2 < 12 && o.x1 > prev.x2 - 2) cols.push(o);
      else break;
    }
    for (const c of cols) used.add(c);
    const x1 = Math.min(...cols.map((c) => c.x1));
    const x2 = Math.max(...cols.map((c) => c.x2));
    out.push({ id: rid(), type: 'TEXT_FLOW', xMm: r1(x1), yMm: r1(Math.min(...cols.map((c) => c.y1))), widthMm: r1(x2 - x1), heightMm: r1(Math.max(...cols.map((c) => c.y2)) - Math.min(...cols.map((c) => c.y1))), columns: cols.length, hint: { fontSizePt: r1(b.size), fontName: b.font, align: 'justify', legacyEncoding: b.legacy, sample: b.legacy ? undefined : b.text.slice(0, 80) }, source: 'auto' });
  }
  for (const b of blocks) {
    if (used.has(b)) continue;
    const isHead = b.size > mode * 1.6;
    const isSub = !isHead && b.size > mode * 1.15;
    const imprint = isImprint(b);
    const type: RegionType = imprint ? 'IMPRINT' : b.y2 < page.h * 0.07 && page.n > 1 ? 'FOLIO' : isHead ? 'HEADLINE' : isSub ? 'SUBHEADLINE' : b.lines < 2 && b.text.length < 40 ? 'KICKER' : 'TEXT_FLOW';
    out.push({ id: rid(), type, xMm: r1(b.x1), yMm: r1(b.y1), widthMm: r1(Math.max(4, b.x2 - b.x1)), heightMm: r1(Math.max(3, b.y2 - b.y1)), ...(type === 'TEXT_FLOW' ? { columns: 1 } : {}), hint: { fontSizePt: r1(b.size), fontName: b.font, bold: /bold|black|heavy|impact|hed/i.test(b.font), legacyEncoding: b.legacy, sample: b.legacy ? undefined : b.text.slice(0, 80) }, source: 'auto' });
  }
  for (const im of images) out.push({ id: rid(), type: 'IMAGE', xMm: r1(im.x), yMm: r1(im.y), widthMm: r1(im.w), heightMm: r1(im.h), source: 'auto' });
  // 3) Front page: everything in the top band around a wide logo image is the masthead.
  if (page.n === 1) {
    const logo = images.find((i) => i.y < page.h * 0.15 && i.w > page.w * 0.3);
    if (logo) {
      const bandBottom = Math.max(logo.y + logo.h, ...out.filter((r) => r.yMm < logo.y + logo.h + 25 && r.type !== 'IMAGE' && (r.hint?.fontSizePt ?? 99) < mode * 1.6).map((r) => r.yMm + r.heightMm)) + 1;
      const inBand = out.filter((r) => r.yMm + r.heightMm <= bandBottom + 0.5);
      for (const r of inBand) out.splice(out.indexOf(r), 1);
      out.unshift({ id: rid(), type: 'MASTHEAD', xMm: 0, yMm: 0, widthMm: r1(page.w), heightMm: r1(bandBottom), props: { composition: 'trieagle-official', infoStrip: true }, source: 'auto' });
    }
  }
  // 3b) Inside pages: the pieces of the running head (page number, date, small logo) form one folio.
  if (page.n > 1) {
    const top = out.filter((r) => r.yMm + r.heightMm < page.h * 0.075 && (r.type === 'FOLIO' || (r.type === 'IMAGE' && r.heightMm < 15)));
    if (top.some((r) => r.type === 'FOLIO')) {
      for (const r of top) out.splice(out.indexOf(r), 1);
      const y1 = Math.min(...top.map((r) => r.yMm));
      const y2 = Math.max(...top.map((r) => r.yMm + r.heightMm));
      const x1 = Math.min(...top.map((r) => r.xMm));
      const x2 = Math.max(...top.map((r) => r.xMm + r.widthMm));
      out.unshift({ id: rid(), type: 'FOLIO', xMm: r1(Math.min(x1, page.w * 0.04)), yMm: r1(Math.max(0, y1 - 1)), widthMm: r1(Math.max(x2, page.w * 0.96) - Math.min(x1, page.w * 0.04)), heightMm: r1(y2 - y1 + 2), props: { variant: top.some((r) => r.type === 'IMAGE') ? 'blue-bar' : 'rule', logo: top.some((r) => r.type === 'IMAGE') }, source: 'auto' });
    }
  }
  // 3c) Absorb body-size fragments (widely justified lines) into the text column they belong to,
  //     then join stacked pieces of the same column.
  const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
  for (let changed = true, guard = 0; changed && guard < 200; guard++) {
    changed = false;
    for (const f of out) {
      if (!((f.type === 'KICKER' || f.type === 'TEXT_FLOW') && (f.hint?.fontSizePt ?? 0) <= mode * 1.15 && f.heightMm < 12)) continue;
      const host = out.find((r) => r !== f && r.type === 'TEXT_FLOW' && r.heightMm >= f.heightMm && f.xMm >= r.xMm - 2 && f.xMm + f.widthMm <= r.xMm + r.widthMm + 2 && f.yMm >= r.yMm - 7 && f.yMm <= r.yMm + r.heightMm + 7);
      if (!host) continue;
      const y2 = Math.max(host.yMm + host.heightMm, f.yMm + f.heightMm);
      host.yMm = Math.min(host.yMm, f.yMm);
      host.heightMm = r1(y2 - host.yMm);
      out.splice(out.indexOf(f), 1);
      changed = true;
      break;
    }
    if (changed) continue;
    for (const a of out) {
      const b = out.find((r) => r !== a && r.type === 'TEXT_FLOW' && a.type === 'TEXT_FLOW' && near(r.xMm, a.xMm, 2) && near(r.widthMm, a.widthMm, 3) && r.yMm > a.yMm && r.yMm - (a.yMm + a.heightMm) < 7);
      if (!b) continue;
      a.heightMm = r1(b.yMm + b.heightMm - a.yMm);
      a.columns = Math.max(a.columns ?? 1, b.columns ?? 1);
      out.splice(out.indexOf(b), 1);
      changed = true;
      break;
    }
  }
  // 3e) Story structure: a headline set inside a photograph is that photo's overlay headline;
  //     a smaller headline or a short bold text block right under a headline is its deck.
  const inRect = (a: Region, b: Region, tol = 2) => a.xMm >= b.xMm - tol && a.yMm >= b.yMm - tol && a.xMm + a.widthMm <= b.xMm + b.widthMm + tol && a.yMm + a.heightMm <= b.yMm + b.heightMm + tol;
  const xOverlap = (a: Region, b: Region) => Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
  // A "deck" with no headline above it is the headline of a smaller story (e.g. a sidebar).
  for (const d of out.filter((r) => r.type === 'SUBHEADLINE'))
    if (!out.some((h) => h.type === 'HEADLINE' && d.yMm >= h.yMm + h.heightMm - 3 && d.yMm - (h.yMm + h.heightMm) < 6 && xOverlap(d, h) > 0.5 * Math.min(d.widthMm, h.widthMm))) d.type = 'HEADLINE';
  for (const h of out.filter((r) => r.type === 'HEADLINE').sort((a, b) => a.yMm - b.yMm)) {
    const g = h.group ?? `g-${h.id}`;
    h.group = g;
    const img = out.find((r) => r.type === 'IMAGE' && inRect(h, r));
    if (img) {
      img.group = g;
      h.props = { ...(h.props ?? {}), layer: 'overlay', textShadow: 'dark' };
    }
    for (const d of out) {
      if (d === h || d.group) continue;
      const below = d.yMm >= h.yMm + h.heightMm - 3 && d.yMm - (h.yMm + h.heightMm) < 5 && xOverlap(d, h) > 0.5 * Math.min(d.widthMm, h.widthMm);
      const smallerHead = d.type === 'HEADLINE' && (d.hint?.fontSizePt ?? 0) < (h.hint?.fontSizePt ?? 0);
      const boldBlurb = d.type === 'TEXT_FLOW' && /bold/i.test(d.hint?.fontName ?? '') && d.heightMm < 22;
      if (below && (smallerHead || boldBlurb || d.type === 'SUBHEADLINE')) {
        d.type = 'SUBHEADLINE';
        delete d.columns;
        d.group = g;
        if (img && inRect(d, img)) d.props = { ...(d.props ?? {}), layer: 'overlay', textShadow: 'light' };
      }
    }
  }
  // 3d) Overlapping text frames: the upper one ends just above the lower one.
  for (const a of out) for (const b of out) {
    if (a === b || a.type !== 'TEXT_FLOW' || b.type !== 'TEXT_FLOW' || b.yMm <= a.yMm) continue;
    const xo = Math.min(a.xMm + a.widthMm, b.xMm + b.widthMm) - Math.max(a.xMm, b.xMm);
    if (xo > 2 && b.yMm < a.yMm + a.heightMm) a.heightMm = r1(Math.max(4, b.yMm - a.yMm - 1));
  }
  // 4) Drop text fragments that sit inside a larger region (shadows, stray words).
  const inside = (a: Region, b: Region) => a !== b && a.xMm >= b.xMm - 1 && a.yMm >= b.yMm - 1 && a.xMm + a.widthMm <= b.xMm + b.widthMm + 1 && a.yMm + a.heightMm <= b.yMm + b.heightMm + 1;
  const kept = out.filter((r) => r.type === 'IMAGE' || r.type === 'MASTHEAD' || !out.some((o) => o.type !== 'IMAGE' && o.widthMm * o.heightMm > r.widthMm * r.heightMm && inside(r, o)))
    // Single words left over from widely justified lines are not frames.
    .filter((r) => !((r.type === 'KICKER' || r.type === 'TEXT_FLOW') && r.widthMm < 18 && r.heightMm < 8));
  return kept.sort((a, b) => a.yMm - b.yMm || a.xMm - b.xMm);
}

async function webp(png: Buffer) {
  const preview = await sharp(png).resize({ width: 1600, withoutEnlargement: false }).flatten({ background: '#ffffff' }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  const thumb = await sharp(png).resize({ width: 360 }).flatten({ background: '#ffffff' }).webp({ quality: 78 }).toBuffer();
  return { preview: preview.data, thumb, widthPx: preview.info.width, heightPx: preview.info.height };
}

export async function analysePdf(buf: Buffer, maxPages = 24): Promise<AnalysisResult> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // pdf.js 6 never evaluates code from the file; fonts are not installed, only read.
  const task = pdfjs.getDocument({ data: new Uint8Array(buf), disableFontFace: true, fontExtraProperties: true, useSystemFonts: false, stopAtErrors: false });
  const doc = await task.promise;
  try {
    if (doc.numPages > maxPages) throw Object.assign(new Error(`The PDF has ${doc.numPages} pages; upload at most ${maxPages} pages at a time`), { code: 'TOO_MANY_PAGES' });
    const findings: AnalysisResult['findings'] = [];
    const pages: RenderedPage[] = [];
    const O = pdfjs.OPS;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const ops = await page.getOperatorList();
      const tc = await page.getTextContent();
      const fontName = (k: string) => {
        try {
          return String((page.commonObjs.get(k) as { name?: string } | undefined)?.name ?? k);
        } catch {
          return k;
        }
      };
      const fonts = new Map<string, { name: string; items: number; legacyEncoding: boolean }>();
      const items: TextItem[] = [];
      for (const raw of tc.items as { str: string; transform: number[]; width: number; height: number; fontName: string }[]) {
        if (!raw.str?.trim()) continue;
        const name = fontName(raw.fontName).replace(/^[A-Z]{6}\+/, '');
        const legacy = LEGACY_FONT.test(name) || (!DEVANAGARI.test(raw.str) && /[ -ÿ]{2,}|[¸fYZX]{3,}/.test(raw.str) && /[¸´¶µ]/.test(raw.str));
        const f = fonts.get(name) ?? { name, items: 0, legacyEncoding: false };
        f.items++;
        f.legacyEncoding ||= legacy;
        fonts.set(name, f);
        const size = Math.hypot(raw.transform[2]!, raw.transform[3]!) || raw.height;
        items.push({ str: raw.str, x: raw.transform[4]! * PT_TO_MM, y: (vp.height - raw.transform[5]! - size * 0.85) * PT_TO_MM, w: raw.width * PT_TO_MM, h: size, font: name, legacy });
      }
      // Image placements from the content stream (current transform at each image paint).
      const mul = (a: number[], b: number[]) => [a[0]! * b[0]! + a[2]! * b[1]!, a[1]! * b[0]! + a[3]! * b[1]!, a[0]! * b[2]! + a[2]! * b[3]!, a[1]! * b[2]! + a[3]! * b[3]!, a[0]! * b[4]! + a[2]! * b[5]! + a[4]!, a[1]! * b[4]! + a[3]! * b[5]! + a[5]!];
      let ctm = [1, 0, 0, 1, 0, 0];
      const stack: number[][] = [];
      const images: { x: number; y: number; w: number; h: number }[] = [];
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        if (fn === O.save) stack.push(ctm);
        else if (fn === O.restore) ctm = stack.pop() ?? ctm;
        else if (fn === O.transform) ctm = mul(ctm, ops.argsArray[i] as number[]);
        else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject || fn === O.paintImageMaskXObject) {
          const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => [ctm[0]! * x! + ctm[2]! * y! + ctm[4]!, ctm[1]! * x! + ctm[3]! * y! + ctm[5]!]);
          const xs = pts.map((p) => p[0]!);
          const ys = pts.map((p) => p[1]!);
          const w = (Math.max(...xs) - Math.min(...xs)) * PT_TO_MM;
          const h = (Math.max(...ys) - Math.min(...ys)) * PT_TO_MM;
          if (w > 8 && h > 8) images.push({ x: Math.min(...xs) * PT_TO_MM, y: (vp.height - Math.max(...ys)) * PT_TO_MM, w, h });
        }
      }
      const widthMm = vp.width * PT_TO_MM;
      const heightMm = vp.height * PT_TO_MM;
      const legacyHindi = [...fonts.values()].some((f) => f.legacyEncoding);
      if (legacyHindi) findings.push({ level: 'warning', code: 'LEGACY_HINDI_FONT', page: n, message: `Page ${n} sets Hindi in legacy (non-Unicode) fonts: ${[...fonts.values()].filter((f) => f.legacyEncoding).map((f) => f.name).join(', ')}. Its text cannot be reused — the design is rebuilt with Unicode Devanagari faces, and stories are typed or pasted in Unicode.` });
      if (!items.length) findings.push({ level: 'info', code: 'NO_TEXT_LAYER', page: n, message: `Page ${n} has no text layer (it is artwork only); draw its regions by hand.` });
      // Preview at 1600 px wide.
      const scale = 1600 / vp.width;
      const v2 = page.getViewport({ scale });
      const cf = (doc as unknown as { canvasFactory: { create(w: number, h: number): { canvas: { toBuffer(t: string): Buffer }; context: unknown } } }).canvasFactory;
      const { canvas, context } = cf.create(Math.round(v2.width), Math.round(v2.height));
      await page.render({ canvasContext: context as never, viewport: v2, canvas: canvas as never }).promise;
      const img = await webp(canvas.toBuffer('image/png'));
      pages.push({ ...img, analysis: { pageNumber: n, widthMm: r1(widthMm), heightMm: r1(heightMm), fonts: [...fonts.values()], textRuns: items.length, images: images.length, legacyHindi, hasTextLayer: items.length > 0, suggestions: suggestRegions(items, images, { w: widthMm, h: heightMm, n }) } });
      page.cleanup();
    }
    return { kind: 'PDF', pages, findings };
  } finally {
    await task.destroy();
  }
}

/** PNG/JPEG/SVG artwork: preview only; regions are drawn by hand. `sizeMm` comes from the uploader (or the image's DPI). */
export async function analyseImage(buf: Buffer, kind: 'IMAGE' | 'SVG', sizeMm?: { widthMm: number; heightMm: number }): Promise<AnalysisResult> {
  const src = kind === 'SVG' ? await sharp(buf, { density: 200 }).png().toBuffer() : buf;
  const meta = await sharp(src, { limitInputPixels: 120_000_000 }).metadata();
  if (!meta.width || !meta.height) throw Object.assign(new Error('The image could not be read'), { code: 'UNREADABLE' });
  const dpi = meta.density && meta.density > 30 ? meta.density : null;
  const widthMm = sizeMm?.widthMm ?? (dpi ? (meta.width / dpi) * 25.4 : 254);
  const heightMm = sizeMm?.heightMm ?? (dpi ? (meta.height / dpi) * 25.4 : (254 * meta.height) / meta.width);
  const img = await webp(await sharp(src).png().toBuffer());
  return {
    kind,
    pages: [{ ...img, analysis: { pageNumber: 1, widthMm: r1(widthMm), heightMm: r1(heightMm), fonts: [], textRuns: 0, images: 0, legacyHindi: false, hasTextLayer: false, suggestions: [] } }],
    findings: [{ level: 'info', code: 'NO_TEXT_LAYER', page: 1, message: `${kind === 'SVG' ? 'SVG artwork is' : 'Images are'} used as a reference only: there is no text layer to read, so the editable regions are drawn by hand in the reconstruction editor.${!sizeMm && !dpi ? ' The page size was assumed to be 254 mm (10 in) wide — set the real size if it differs.' : ''}` }],
  };
}

/** Rejects SVGs that could run code or load anything external. */
export function unsafeSvg(text: string): string | null {
  if (/<script\b/i.test(text)) return 'contains a script';
  if (/\son[a-z]+\s*=/i.test(text)) return 'contains event handlers';
  if (/<foreignObject\b/i.test(text)) return 'contains embedded HTML';
  if (/(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/|javascript:|file:|data:text\/html)/i.test(text)) return 'references external or executable content';
  if (/<!ENTITY/i.test(text)) return 'declares XML entities';
  return null;
}

export function sniff(buf: Buffer, name: string): 'PDF' | 'PNG' | 'JPEG' | 'SVG' | null {
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'PDF';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'PNG';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'JPEG';
  const head = buf.subarray(0, 1024).toString('utf8').trimStart();
  if (/\.svg$/i.test(name) && (head.startsWith('<?xml') || head.startsWith('<svg') || head.startsWith('<!--'))) return /<svg[\s>]/i.test(buf.toString('utf8')) ? 'SVG' : null;
  return null;
}
