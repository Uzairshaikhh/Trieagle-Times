/**
 * Print PDF rendering for Trieagle Times.
 *
 * The admin's print route renders issue pages with the SAME layout engine and CSS as the
 * designer, in headless Chromium, runs preflight in that page, and Chromium prints it.
 * pdf-lib then sets the PDF print boxes (MediaBox ⊃ BleedBox ⊃ TrimBox) and metadata,
 * and we verify the result (page count and sizes) before anyone receives it.
 *
 * Colour: Chromium produces RGB PDFs. Conversion to the printer's CMYK/PDF-X profile is an
 * explicit later step (see PRINT_PRODUCTION_GUIDE.md); preflight reports the output
 * colour space honestly and never calls an RGB file PDF/X.
 */
import { chromium, type LaunchOptions } from 'playwright-core';
import { PDFDocument, PDFName } from 'pdf-lib';

export const PT_PER_MM = 72 / 25.4;

export interface PrintGeometry {
  trimWidthMm: number;
  trimHeightMm: number;
  bleedMm: number;
  /** Extra margin outside the bleed for crop/registration marks (0 = no marks). */
  slugMm: number;
}

export interface PreflightItem {
  level: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  page?: number;
  block?: string;
}

export interface ClientPreflight {
  items: PreflightItem[];
  pages: number;
  fonts: { family: string; status: string }[];
}

export interface RenderRequest {
  url: string;
  geometry: PrintGeometry;
  expectedPages: number;
  title: string;
  subject?: string;
  timeoutMs?: number;
}

export interface RenderResult {
  pdf: Buffer;
  preflight: ClientPreflight;
  pageSizesPt: { width: number; height: number }[];
}

function launchOptions(): LaunchOptions {
  const executablePath = process.env.PDF_CHROMIUM_PATH;
  if (executablePath) return { executablePath, headless: true };
  return { channel: process.env.PDF_CHROME_CHANNEL ?? 'chrome', headless: true };
}

/** Renders the print route to a PDF and returns it together with the in-page preflight. */
export async function renderPrintPdf(req: RenderRequest): Promise<RenderResult> {
  const browser = await chromium.launch(launchOptions());
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'light' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(req.url, { waitUntil: 'networkidle', timeout: req.timeoutMs ?? 120_000 });
    await page.waitForFunction(() => (window as unknown as { __TT_PRINT_READY__?: boolean }).__TT_PRINT_READY__ === true, undefined, { timeout: req.timeoutMs ?? 120_000 });
    const preflight = (await page.evaluate(() => (window as unknown as { __TT_PREFLIGHT__: unknown }).__TT_PREFLIGHT__)) as ClientPreflight;
    if (errors.length) preflight.items.push({ level: 'error', code: 'RENDER_ERROR', message: `The print renderer reported an error: ${errors[0]}` });
    const raw = await page.pdf({ preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false, tagged: false, outline: false });
    const { pdf, sizes } = await finalisePdf(Buffer.from(raw), req);
    return { pdf, preflight, pageSizesPt: sizes };
  } finally {
    await browser.close();
  }
}

/**
 * Opens an admin page that does work in the browser (the automatic Hindi issue's layout run),
 * waits until it reports `window.__TT_LAYOUT_DONE__`, and returns `window.__TT_LAYOUT_REPORT__`.
 */
export async function runBrowserTask<T>(req: { url: string; timeoutMs?: number }): Promise<T> {
  const browser = await chromium.launch(launchOptions());
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'light' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(req.url, { waitUntil: 'networkidle', timeout: req.timeoutMs ?? 600_000 });
    await page.waitForFunction(() => (window as unknown as { __TT_LAYOUT_DONE__?: boolean }).__TT_LAYOUT_DONE__ === true, undefined, { timeout: req.timeoutMs ?? 600_000, polling: 500 });
    const report = (await page.evaluate(() => (window as unknown as { __TT_LAYOUT_REPORT__: unknown }).__TT_LAYOUT_REPORT__)) as T & { errors?: string[] };
    if (errors.length && report && typeof report === 'object') report.errors = [...(report.errors ?? []), ...errors.slice(0, 3)];
    return report;
  } finally {
    await browser.close();
  }
}

export interface PageImagesRequest {
  url: string;
  expectedPages: number;
  /** Target width of the page images in pixels (trim area). */
  widthPx: number;
  trimWidthMm: number;
  bleedMm: number;
  timeoutMs?: number;
}

/**
 * Screenshots each page of the e-paper rendering (trim area only, no bleed or marks) at
 * `widthPx`, in the same engine as print, for the public e-paper reader.
 */
export async function renderPageImages(req: PageImagesRequest): Promise<{ images: Buffer[]; preflight: ClientPreflight }> {
  const scale = req.widthPx / (req.trimWidthMm * (96 / 25.4));
  const browser = await chromium.launch(launchOptions());
  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: scale, colorScheme: 'light' });
    const page = await context.newPage();
    await page.goto(req.url, { waitUntil: 'networkidle', timeout: req.timeoutMs ?? 120_000 });
    await page.waitForFunction(() => (window as unknown as { __TT_PRINT_READY__?: boolean }).__TT_PRINT_READY__ === true, undefined, { timeout: req.timeoutMs ?? 120_000 });
    const preflight = (await page.evaluate(() => (window as unknown as { __TT_PREFLIGHT__: unknown }).__TT_PREFLIGHT__)) as ClientPreflight;
    const sheets = page.locator('.sheet');
    const n = await sheets.count();
    if (n !== req.expectedPages) throw new Error(`Rendered ${n} pages, expected ${req.expectedPages}`);
    const images: Buffer[] = [];
    const bleedPx = req.bleedMm * (96 / 25.4);
    for (let i = 0; i < n; i++) {
      // Document coordinates + fullPage so the clip may extend beyond the viewport.
      const box = await sheets.nth(i).evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
      });
      images.push(await page.screenshot({ fullPage: true, clip: { x: box.x + bleedPx, y: box.y + bleedPx, width: box.width - 2 * bleedPx, height: box.height - 2 * bleedPx }, type: 'png' }));
    }
    return { images, preflight };
  } finally {
    await browser.close();
  }
}

/** Sets TrimBox/BleedBox on every page, writes metadata and verifies geometry. */
export async function finalisePdf(raw: Buffer, req: Pick<RenderRequest, 'geometry' | 'expectedPages' | 'title' | 'subject'>) {
  const doc = await PDFDocument.load(raw, { updateMetadata: false });
  const g = req.geometry;
  const W = (g.trimWidthMm + 2 * (g.bleedMm + g.slugMm)) * PT_PER_MM;
  const H = (g.trimHeightMm + 2 * (g.bleedMm + g.slugMm)) * PT_PER_MM;
  const pages = doc.getPages();
  if (pages.length !== req.expectedPages) throw new Error(`Rendered ${pages.length} pages, expected ${req.expectedPages}`);
  const sizes: { width: number; height: number }[] = [];
  for (const p of pages) {
    const { width, height } = p.getSize();
    sizes.push({ width, height });
    if (Math.abs(width - W) > 1.5 || Math.abs(height - H) > 1.5) throw new Error(`Page size ${width.toFixed(1)}×${height.toFixed(1)} pt does not match ${W.toFixed(1)}×${H.toFixed(1)} pt`);
    const s = g.slugMm * PT_PER_MM;
    const b = g.bleedMm * PT_PER_MM;
    p.setMediaBox(0, 0, width, height);
    p.setBleedBox(s, s, width - 2 * s, height - 2 * s);
    p.setTrimBox(s + b, s + b, width - 2 * (s + b), height - 2 * (s + b));
    p.node.set(PDFName.of('ArtBox'), p.node.lookup(PDFName.of('TrimBox')) ?? p.node.get(PDFName.of('TrimBox'))!);
  }
  doc.setTitle(req.title);
  if (req.subject) doc.setSubject(req.subject);
  doc.setProducer('Trieagle Times pdf-engine (Chromium + pdf-lib)');
  doc.setCreator('Trieagle Times newsroom');
  doc.setCreationDate(new Date());
  doc.setModificationDate(new Date());
  const pdf = Buffer.from(await doc.save({ useObjectStreams: false }));
  return { pdf, sizes };
}

/** Facts about a finished PDF, for preflight records and tests. */
export async function inspectPdf(buf: Buffer) {
  const doc = await PDFDocument.load(buf, { updateMetadata: false });
  const box = (p: ReturnType<typeof doc.getPages>[number], k: 'TrimBox' | 'BleedBox') => {
    const a = p.node.lookup(PDFName.of(k));
    return a ? String(a) : null;
  };
  const text = buf.toString('latin1');
  const fonts = [...new Set([...text.matchAll(/\/BaseFont\s*\/([A-Za-z0-9+_-]+)/g)].map((m) => m[1]!))];
  return {
    pages: doc.getPageCount(),
    sizesPt: doc.getPages().map((p) => p.getSize()),
    trimBoxes: doc.getPages().map((p) => box(p, 'TrimBox')),
    bleedBoxes: doc.getPages().map((p) => box(p, 'BleedBox')),
    title: doc.getTitle(),
    producer: doc.getProducer(),
    /** Embedded font names (subset prefix like ABCDEF+ means the glyphs used are embedded). */
    fonts,
    allFontsEmbedded: fonts.length > 0 && /\/FontFile[23]?\b/.test(text),
  };
}
