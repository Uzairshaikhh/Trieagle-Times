'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { pageIcon } from '@/lib/icons';
import { DomMeasurer, type Measurer, fontStack, paragraphStyle, checkBlock, dropCapCss, dropCapParts, fitHeadline, flowText, runCss, runText, textCss, type FlowResult, type PlacedColumn, type TextStyleLike } from '@trieagle/layout-engine';
import { renderImprint, missingImprintFields } from '@trieagle/ui';
import { periodLabel } from '@trieagle/shared';
import { BLOCK_LABEL, MIN_PPI, PX_PER_MM, effectivePpi, styleFor, type DBlock, type DPage } from '@/lib/designer';
import { JUMP_MM, sameJson } from '@/lib/auto-layout';

/** Per-block layout result used for rendering and for the page's problem list. */
export type BlockLayout =
  | {
      kind: 'flow';
      columns: PlacedColumn[];
      flow: FlowResult;
      style: TextStyleLike;
      isLast: boolean;
      overflow: FlowResult['overflow'];
      /** The story continues on another page (its overflow is expected and shown there). */
      continued: boolean;
      /** Height reserved at the top of this frame for "Continued from page X" / at the bottom for "Continued on page X". */
      jumpTopMm: number;
      jumpBottomMm: number;
      toPage: number | null;
      fromPage: number | null;
      /** Where this page's text ends (thread head only). */
      split: { paragraph: number; offset: number } | null;
    }
  | { kind: 'fit'; fontSizePt: number; leadingPt: number; overflowLines: number; ok: boolean }
  | { kind: 'check'; overflowLines: number };

export interface Problem {
  blockId: string;
  level: 'error' | 'warning';
  message: string;
}

const textOf = (b: DBlock) => (b.content?.text ?? (typeof b.content?.props?.['text'] === 'string' ? (b.content.props['text'] as string) : null)) || null;

/**
 * Lays out every text thread of a page (shared by the designer, the print renderer and the
 * print-time continuation resolver, so all three break lines identically).
 */
export function flowThreads(data: DPage, m: Measurer): Map<string, BlockLayout> {
  const out = new Map<string, BlockLayout>();
  const lang = data.issue.language;
  const visible = data.blocks.filter((b) => !b.isHidden);
  const byId = new Map(visible.map((b) => [b.id, b]));
    const flows = visible.filter((b) => b.type === 'TEXT_FLOW');
    const heads = flows.filter((b) => !flows.some((o) => o.nextBlockId === b.id));
    for (const head of heads) {
      const chain: DBlock[] = [];
      for (let cur: DBlock | undefined = head, guard = 0; cur && guard < 50; cur = cur.nextBlockId ? byId.get(cur.nextBlockId) : undefined, guard++) chain.push(cur);
      const paras = head.content?.paragraphs ?? [];
      const style = styleFor(head, data.typography);
      const cont = head.content?.continuation;
      const continued = Boolean(cont?.toBlockId && !head.jump?.broken);
      const fromCont = Boolean(cont?.fromBlockId);
      const top = fromCont ? JUMP_MM : 0;
      const bottom = continued ? JUMP_MM : 0;
      const flow = flowText(
        paras,
        chain.map((b, i) => ({ id: b.id, widthMm: b.widthMm, heightMm: Math.max(0, b.heightMm - (i === 0 ? top : 0) - (i === chain.length - 1 ? bottom : 0)), columns: Number(b.content?.props?.['columns'] ?? 1) || 1, gutterMm: data.page.grid.gutterMm })),
        style,
        m,
        { lang, dropCap: Boolean(head.content?.props?.['dropCap']) },
      );
      const split = flow.overflow ? { paragraph: flow.overflow.paragraph, offset: flow.overflow.offset } : null;
      chain.forEach((b, i) =>
        out.set(b.id, {
          kind: 'flow',
          columns: flow.columns.filter((c) => c.frameId === b.id),
          flow,
          style,
          isLast: i === chain.length - 1,
          overflow: i === chain.length - 1 ? flow.overflow : null,
          continued,
          jumpTopMm: i === 0 ? top : 0,
          jumpBottomMm: i === chain.length - 1 ? bottom : 0,
          toPage: head.jump?.toPage ?? null,
          fromPage: head.jump?.fromPage ?? null,
          split: i === 0 ? split : null,
        }),
      );
    }
  return out;
}

/** Runs the layout engine over every block of the page (in the browser's own text engine). */
export function usePageLayout(data: DPage | null) {
  const [layout, setLayout] = useState<Map<string, BlockLayout>>(new Map());
  const [doneKey, setDoneKey] = useState<string | null>(null);
  const [fontsReady, setFontsReady] = useState(false);
  const measurer = useRef<DomMeasurer | null>(null);
  useEffect(() => {
    let alive = true;
    void document.fonts.ready.then(() => alive && setFontsReady(true));
    return () => {
      alive = false;
      measurer.current?.dispose();
      measurer.current = null;
    };
  }, []);
  const key = useMemo(() => (data ? JSON.stringify(data.blocks.map((b) => [b.id, b.widthMm, b.heightMm, b.isHidden, b.nextBlockId, b.style, b.content])) + data.issue.language : ''), [data]);
  useEffect(() => {
    if (!data || !fontsReady) return;
    measurer.current ??= new DomMeasurer(document, data.palette);
    const m = measurer.current;
    const lang = data.issue.language;
    const out = new Map<string, BlockLayout>();
    const visible = data.blocks.filter((b) => !b.isHidden);
    const byId = new Map(visible.map((b) => [b.id, b]));
    for (const [id, l] of flowThreads(data, m)) out.set(id, l);
    for (const b of visible) {
      const text = textOf(b);
      if (!text || !['HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'CAPTION', 'PULL_QUOTE', 'SECTION_LABEL'].includes(b.type)) continue;
      const style = styleFor(b, data.typography);
      const t = lang === 'en' && style.transform === 'uppercase' ? text.toUpperCase() : text;
      if (b.type === 'HEADLINE') {
        const f = fitHeadline(t, style, b, m, lang);
        out.set(b.id, { kind: 'fit', fontSizePt: f.fontSizePt, leadingPt: f.leadingPt, overflowLines: f.overflowLines, ok: f.ok });
      } else out.set(b.id, { kind: 'check', overflowLines: checkBlock(t, style, b, m, lang).overflowLines });
    }
    setLayout(out);
    setDoneKey(key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fontsReady]);
  /** `done`: fonts are loaded and the current blocks have been laid out. */
  return { layout, ready: fontsReady, done: Boolean(data) && fontsReady && doneKey === key };
}

/** Problems a designer must see before sending the page on (preflight proper is Phase 9). */
export function pageProblems(data: DPage, layout: Map<string, BlockLayout>, minPpi = MIN_PPI): Problem[] {
  const out: Problem[] = [];
  for (const b of data.blocks) {
    if (b.isHidden) continue;
    const l = layout.get(b.id);
    if (l?.kind === 'flow' && l.overflow && !l.continued) out.push({ blockId: b.id, level: 'error', message: `“${b.name}”: story overset by ${l.overflow.lines} line${l.overflow.lines === 1 ? '' : 's'} (${l.overflow.words} words). Use Auto fit article, or Continue article on another page.` });
    if (b.jump?.broken) out.push({ blockId: b.id, level: 'error', message: `“${b.name}”: the ${b.content?.continuation?.toBlockId ? 'continuation page of this story was removed' : 'start of this continued story was removed'}. Continue the story again or remove it.` });
    const cont = b.content?.continuation;
    if (l?.kind === 'flow' && cont?.toBlockId && !b.jump?.broken && l.split !== null && !sameJson(l.split, cont.split ?? null))
      out.push({ blockId: b.id, level: 'error', message: `“${b.name}”: the continuation on page ${b.jump?.toPage ?? '?'} is out of date with this page's layout. Open this page in the designer (it updates automatically) before printing.` });
    if (l?.kind === 'flow' && cont?.toBlockId && !b.jump?.broken && l.split === null && l.flow.overflow === null)
      out.push({ blockId: b.id, level: 'warning', message: `“${b.name}”: the story now fits on this page; its continuation on page ${b.jump?.toPage ?? '?'} is empty. Stop the continuation.` });
    if (b.type === 'IMAGE' && !b.media && !b.isHidden && b.content?.slot?.group && data.blocks.some((x) => x.content?.slot?.group === b.content?.slot?.group && x.articleId))
      out.push({ blockId: b.id, level: 'warning', message: `“${b.name}”: empty photo space in a placed story. Use Auto fit article (it gives the space to the text) or choose a photo.` });
    if (l?.kind === 'fit' && !l.ok) out.push({ blockId: b.id, level: 'error', message: `“${b.name}”: headline does not fit even at ${l.fontSizePt} pt (${l.overflowLines} line${l.overflowLines === 1 ? '' : 's'} over).` });
    if (l?.kind === 'check' && l.overflowLines > 0) out.push({ blockId: b.id, level: 'error', message: `“${b.name}”: text runs ${l.overflowLines} line${l.overflowLines === 1 ? '' : 's'} beyond the frame.` });
    if (b.type === 'IMAGE' && b.media) {
      const ppi = Math.min(effectivePpi(b.media.widthPx, b.widthMm) ?? Infinity, effectivePpi(b.media.heightPx, b.heightMm) ?? Infinity);
      if (ppi < minPpi) out.push({ blockId: b.id, level: 'warning', message: `“${b.name}”: photo is only ${Math.round(ppi)} ppi at this size (minimum ${minPpi}). It will print soft.` });
    }
    if (b.type === 'AD_ZONE' && !b.media) out.push({ blockId: b.id, level: 'warning', message: `“${b.name}”: advertisement space is empty — it prints the house ad (“Advertise here”). Add an advertisement in Advertisements → Newspaper, or keep the house ad.` });
    if (b.article?.changedSincePlacement) out.push({ blockId: b.id, level: 'warning', message: `“${b.name}”: the story was edited after it was placed. Re-place it to update the page.` });
    if (b.type === 'IMPRINT' && data.profile && (missingImprintFields(data.profile).length || !renderImprint(data.profile))) out.push({ blockId: b.id, level: 'error', message: 'Imprint incomplete: complete the publication profile (Settings) before printing.' });
    if (b.type === 'MASTHEAD' && data.profile && !data.profile.registrationVerified && (data.profile.registrationNumber || data.profile.registrationStatement)) out.push({ blockId: b.id, level: 'warning', message: 'Registration details on the masthead are not yet verified by the publisher.' });
  }
  // Unintended blank areas: a placed story much shorter than its space (after automatic fitting).
  for (const b of data.blocks) {
    const l = layout.get(b.id);
    if (b.type !== 'TEXT_FLOW' || b.isHidden || l?.kind !== 'flow' || !l.isLast || l.overflow || l.continued || !b.articleId) continue;
    const base = b.content?.props?.['autoBase'] as { yMm: number; heightMm: number } | undefined;
    // Extra photos placed under the text fill that room.
    const below = data.blocks.filter((x) => !x.isHidden && x.content?.props?.['extraPhoto'] && x.content?.slot?.group === b.content?.slot?.group && x.yMm >= b.yMm + b.heightMm - 0.5 && Math.min(x.xMm + x.widthMm, b.xMm + b.widthMm) - Math.max(x.xMm, b.xMm) > 1);
    const filledTo = Math.max(b.yMm + b.heightMm, ...below.map((x) => x.yMm + x.heightMm));
    const empty = base ? base.yMm + base.heightMm - filledTo : (1 - l.flow.fill) * b.heightMm;
    if (empty > 20) out.push({ blockId: b.id, level: 'warning', message: `“${b.name}”: the story is short for its space and leaves about ${Math.round(empty)} mm empty. Use a longer story here, move this one to a smaller space, or add a brief below it.` });
  }
  // Overlapping elements: two different stories (or a story and an advertisement) must never share space.
  const SOLID = ['HEADLINE', 'SUBHEADLINE', 'KICKER', 'BYLINE', 'TEXT_FLOW', 'IMAGE', 'CAPTION', 'PULL_QUOTE', 'AD_ZONE'];
  const solid = data.blocks.filter((b) => !b.isHidden && SOLID.includes(b.type) && b.content?.layer !== 'overlay');
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i]!;
      const c = solid[j]!;
      const ga = a.type === 'AD_ZONE' ? `ad:${a.id}` : a.content?.slot?.group;
      const gc = c.type === 'AD_ZONE' ? `ad:${c.id}` : c.content?.slot?.group;
      if (!ga || !gc || ga === gc) continue;
      const ox = Math.min(a.xMm + a.widthMm, c.xMm + c.widthMm) - Math.max(a.xMm, c.xMm);
      const oy = Math.min(a.yMm + a.heightMm, c.yMm + c.heightMm) - Math.max(a.yMm, c.yMm);
      if (ox > 1 && oy > 1) out.push({ blockId: a.id, level: 'error', message: `“${a.name}” overlaps “${c.name}” (${ox.toFixed(0)} × ${oy.toFixed(0)} mm). Move or resize one of them.` });
    }
  return out.filter((p, i, a) => a.findIndex((q) => q.message === p.message) === i);
}

// ── Rendering ───────────────────────────────────────────────
function css(s: TextStyleLike, lang: 'en' | 'hi', palette: Record<string, string>, extra: Record<string, string> = {}) {
  return { ...textCss(s, lang, palette), ...extra } as React.CSSProperties;
}

function Placeholder({ label }: { label: string }) {
  return (
    <div data-designer-only className="flex h-full w-full items-center justify-center border border-dashed border-[#9db1c7] bg-[#f3f6fa] text-center font-sans text-[9pt] text-[#5b7590]">
      {label}
    </div>
  );
}

/**
 * Sample text for an empty block, set in the design's own type and colours so every template
 * shows its character before content is placed. Editor-only: never printed or measured.
 */
const SAMPLE: Record<string, { en: string; hi: string }> = {
  HEADLINE: { en: 'Your headline goes here in this design', hi: 'यहाँ इस डिज़ाइन में आपका शीर्षक आएगा' },
  SUBHEADLINE: { en: 'A short summary line sits under the headline', hi: 'शीर्षक के नीचे एक छोटी सार-पंक्ति' },
  KICKER: { en: 'SECTION', hi: 'विभाग' },
  BYLINE: { en: 'By Staff Reporter', hi: 'संवाददाता' },
  CAPTION: { en: 'Photo caption and credit', hi: 'फ़ोटो कैप्शन और श्रेय' },
  PULL_QUOTE: { en: '“A memorable line from the story”', hi: '“ख़बर की एक यादगार पंक्ति”' },
  BODY: { en: 'Story text appears here in this design’s body type. ', hi: 'यहाँ इस डिज़ाइन के अक्षरों में ख़बर का पाठ दिखाई देगा। ' },
};
function SampleText({ b, data, flow }: { b: DBlock; data: DPage; flow?: boolean }) {
  const lang = data.issue.language;
  const style = styleFor(b, data.typography);
  const sample = SAMPLE[flow ? 'BODY' : b.type];
  if (!style || !sample) return <Placeholder label={flow ? 'Text frame' : (BLOCK_LABEL[b.type] ?? b.type)} />;
  const cols = Number(b.content?.props?.['columns'] ?? 1) || 1;
  const t = flow ? sample[lang].repeat(60) : lang === 'en' && style.transform === 'uppercase' ? sample.en.toUpperCase() : sample[lang];
  const extra: Record<string, string> = { opacity: '0.42', overflow: 'hidden', height: '100%' };
  if (flow && cols > 1) Object.assign(extra, { columnCount: String(cols), columnGap: `${data.page.grid.gutterMm}mm` });
  return (
    <div data-designer-only data-sample aria-hidden className="h-full w-full" style={{ outline: '0.25mm dashed #9db1c7', outlineOffset: '-0.25mm' }}>
      <div style={css(style, lang, data.palette, extra)} lang={lang}>{t}</div>
    </div>
  );
}

function FlowBlock({ b, l, data }: { b: DBlock; l: Extract<BlockLayout, { kind: 'flow' }>; data: DPage }) {
  const lang = data.issue.language;
  const gutter = data.page.grid.gutterMm;
  const nCols = Number(b.content?.props?.['columns'] ?? 1) || 1;
  const colW = (b.widthMm - gutter * (nCols - 1)) / nCols;
  if (!l.flow.paragraphs.length && !l.fromPage) return <SampleText b={b} data={data} flow />;
  const jumpStyle = { position: 'absolute', left: 0, right: 0, height: `${JUMP_MM}mm`, display: 'flex', alignItems: 'center', fontFamily: fontStack(l.style.fontFamily), fontStyle: 'italic', fontWeight: 600, fontSize: '7.5pt', color: data.palette['ink'] ?? '#111', whiteSpace: 'nowrap' } as React.CSSProperties;
  return (
    <>
      {l.jumpTopMm > 0 && (
        <div data-jump="from" style={{ ...jumpStyle, top: 0, justifyContent: 'flex-start' }} lang={lang}>
          {lang === 'hi' ? `पृष्ठ ${l.fromPage ?? '?'} से आगे` : `Continued from page ${l.fromPage ?? '?'}`}
        </div>
      )}
      {l.jumpBottomMm > 0 && (
        <div data-jump="to" style={{ ...jumpStyle, bottom: 0, justifyContent: 'flex-end' }} lang={lang}>
          {lang === 'hi' ? `शेष पृष्ठ ${l.toPage ?? '?'} पर` : `Continued on page ${l.toPage ?? '?'}`}
        </div>
      )}
      {l.columns.map((c) => (
        <div key={c.column} style={{ position: 'absolute', left: `${c.column * (colW + gutter)}mm`, top: `${l.jumpTopMm}mm`, width: `${colW}mm` }} lang={lang}>
          {c.runs.map((run, i) => {
            const para = l.flow.paragraphs[run.paragraph]!;
            const text = runText(para.text, run);
            const ps = paragraphStyle(l.style, para.kind);
            return (
              <p key={i} style={css(ps, lang, data.palette, runCss(ps, run))}>
                {run.dropCap ? (
                  <>
                    <span style={dropCapCss(l.style, run.dropCap) as React.CSSProperties}>{dropCapParts(text).letter}</span>
                    {dropCapParts(text).rest}
                  </>
                ) : (
                  text
                )}
              </p>
            );
          })}
        </div>
      ))}
    </>
  );
}

const BLUE = '#2459A8';
const RED = '#C8102E';
const cityOf = (data: DPage) => data.issue.edition?.city || data.issue.edition?.name?.replace(/\s*\(.*\)$/, '') || '';

/**
 * The publisher's official masthead (TT-REF-001): every particular is live data from the
 * publication profile and the issue; nothing is baked into an image except the logo,
 * which keeps its natural aspect ratio. Missing particulars are left out, never invented.
 */
function OfficialMasthead({ b, data }: { b: DBlock; data: DPage }) {
  const p = data.profile;
  const lang = data.issue.language;
  const hi = lang === 'hi';
  const props = b.content?.props ?? {};
  const stripH = props['infoStrip'] === false ? 0 : Math.min(10, b.heightMm * 0.16);
  const ear = { fontFamily: fontStack(hi ? 'Noto Sans Devanagari' : 'Tinos'), fontWeight: 700, fontSize: '9.5pt', lineHeight: '11.5pt', textTransform: hi ? 'none' : 'uppercase', borderLeft: `1.2mm solid ${RED}`, paddingLeft: '2.5mm' } as React.CSSProperties;
  const items = [
    data.issue.volumeNumber ? (hi ? `वर्ष ${data.issue.volumeNumber}` : `Vol-${data.issue.volumeNumber}`) : null,
    hi ? `अंक ${data.issue.issueNumber}` : `Issue ${data.issue.issueNumber}`,
    [cityOf(data), periodLabel(data.issue.issueDate, data.issue.periodEnd, lang)].filter(Boolean).join(', '),
    hi ? `कुल पृष्ठ ${data.issue.pageCount}` : `Pages ${data.issue.pageCount}`, // total pages in the issue, as Indian mastheads print it
    p?.coverPrice ? `${hi ? 'मूल्य' : 'Price'} ${p.coverPrice}` : null,
  ].filter(Boolean);
  return (
    <div className="flex h-full w-full flex-col" lang={lang}>
      <div className="grid min-h-0 flex-1 items-center" style={{ gridTemplateColumns: '1fr auto 1fr', gap: '5mm' }}>
        <div style={ear}>
          {props['showSections'] !== false && (p?.sectionLabels ?? []).slice(0, 6).map((s) => <div key={s}>{s}</div>)}
        </div>
        <div className="flex flex-col items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/trieagle-times-logo.png" alt="Trieagle Times" draggable={false} style={{ height: `${Math.min((b.heightMm - stripH) * 0.62, 34)}mm`, width: 'auto', maxWidth: `${b.widthMm * 0.55}mm`, objectFit: 'contain' }} />
          {props['showTagline'] !== false && p?.tagline && (
            <div style={{ marginTop: '2mm', fontFamily: fontStack(hi ? 'Noto Sans Devanagari' : 'Tinos'), fontWeight: 700, fontSize: '11pt', letterSpacing: hi ? 0 : '0.32em', whiteSpace: 'nowrap', wordSpacing: hi ? 0 : '0.4em' }}>{p.tagline}</div>
          )}
        </div>
        <div style={{ ...ear, fontFamily: fontStack(hi ? 'Noto Sans Devanagari' : 'Arimo'), fontSize: '7.5pt', lineHeight: '9pt', textTransform: 'none', justifySelf: 'end', maxWidth: '48mm' }}>
          {props['showRegistration'] !== false && (p?.registrationNumber || p?.registrationStatement) && (
            <>
              {p.registrationNumber && (
                <div>
                  RNI NO.
                  <br />
                  {p.registrationNumber}
                </div>
              )}
              {p.registrationStatement && <div>{p.registrationStatement}</div>}
              {!p.registrationVerified && (
                <span data-designer-only style={{ color: RED }}>
                  [UNVERIFIED]
                </span>
              )}
            </>
          )}
          <SocialCorner b={b} data={data} align="left" size={3.6} />
        </div>
      </div>
      {stripH > 0 && (
        <div className="flex items-center justify-between" style={{ height: `${stripH}mm`, marginTop: '2mm', background: BLUE, color: '#fff', padding: '0 3mm', fontFamily: fontStack(hi ? 'Mukta' : 'Arimo'), fontWeight: 700, fontSize: '11pt', whiteSpace: 'nowrap', overflow: 'hidden' }}>
          <span>{items.join(' | ')}</span>
          {p?.editorName && <span>{hi ? 'संपादक' : 'Editor'} : {p.editorName}</span>}
        </div>
      )}
    </div>
  );
}

/** Blue folio bar: page number on the outer edge, the small logo on the inner edge (TT-REF-001). */
function BlueFolio({ data }: { data: DPage }) {
  const lang = data.issue.language;
  const n = data.page.pageNumber;
  const even = n % 2 === 0;
  const label = [cityOf(data), periodLabel(data.issue.issueDate, data.issue.periodEnd, lang)].filter(Boolean).join(', ');
  const bar = (
    <div className="flex h-full flex-1 items-center" style={{ background: BLUE, color: '#fff', padding: '0 3mm', fontFamily: fontStack(lang === 'hi' ? 'Mukta' : 'Arimo'), fontWeight: 700, fontSize: '11pt', justifyContent: even ? 'flex-start' : 'flex-end', gap: '2mm', whiteSpace: 'nowrap' }}>
      {even ? (
        <>
          <span style={{ fontSize: '16pt' }}>{n}</span>
          <span style={{ borderLeft: '0.6mm solid #fff', paddingLeft: '2mm' }}>{label}</span>
        </>
      ) : (
        <>
          <span>{label}</span>
          <span style={{ borderLeft: '0.6mm solid #fff', paddingLeft: '2mm', fontSize: '16pt' }}>{n}</span>
        </>
      )}
    </div>
  );
  // eslint-disable-next-line @next/next/no-img-element
  const logo = <img src="/brand/trieagle-times-logo.png" alt="Trieagle Times" draggable={false} style={{ height: '100%', width: 'auto', objectFit: 'contain', padding: '0.8mm 2mm', background: '#fff' }} />;
  return (
    <div className="flex h-full w-full items-stretch" lang={lang} style={{ gap: '2mm' }}>
      {even ? (
        <>
          {bar}
          {logo}
        </>
      ) : (
        <>
          {logo}
          {bar}
        </>
      )}
    </div>
  );
}

/**
 * Top-right corner of the masthead: the paper's social logos with its handle, and its website
 * (vector icons, so they print sharp). Shown by default; `props.showSocial: false` hides it.
 */
function SocialCorner({ b, data, align = 'right', size = 3.4 }: { b: DBlock; data: DPage; align?: 'left' | 'right'; size?: number }) {
  const s = data.social;
  if (!s || b.content?.props?.['showSocial'] === false) return null;
  const hi = data.issue.language === 'hi';
  const text = { fontFamily: fontStack(hi ? 'Mukta' : 'Inter'), fontWeight: 600, fontSize: `${(size * 0.78 * 72) / 25.4}pt`, lineHeight: 1, color: '#171717', whiteSpace: 'nowrap' } as React.CSSProperties;
  const glyph = (k: string) => {
    const i = pageIcon(k);
    return i ? <svg key={k} viewBox="0 0 24 24" style={{ height: `${size}mm`, width: `${size}mm`, flex: 'none' }} role="img" aria-label={i.label}><path d={i.path} fill={i.brand} /></svg> : null;
  };
  const row = { display: 'flex', alignItems: 'center', gap: '0.9mm', justifyContent: align === 'right' ? 'flex-end' : 'flex-start' } as React.CSSProperties;
  return (
    <div data-testid="masthead-social" style={{ display: 'flex', flexDirection: 'column', gap: '0.9mm', alignItems: align === 'right' ? 'flex-end' : 'flex-start', marginTop: '1.4mm' }}>
      {s.networks.length > 0 && (
        <div style={row}>
          {s.networks.map(glyph)}
          <span style={{ ...text, marginLeft: '0.6mm' }}>{s.handle}</span>
        </div>
      )}
      {s.website && (
        <div style={row}>
          {glyph('website')}
          <span style={{ ...text, marginLeft: '0.6mm' }}>{s.website}</span>
        </div>
      )}
    </div>
  );
}

/**
 * The publisher's masthead banner (their own design: logo, sections, RNI, tagline, website and social
 * handles): full width at its natural shape — never stretched — with a thin strip under it for what a
 * banner cannot carry: date, volume, issue number, pages, price and editor.
 */
function BannerMasthead({ b, data }: { b: DBlock; data: DPage }) {
  const bn = data.mastheadBanner!;
  const p = data.profile;
  const lang = data.issue.language;
  const hi = lang === 'hi';
  // The publisher's banner box at its true shape: 234 × 77.84 mm at the house width (in proportion otherwise).
  const imgH = bn.boxWidthMm && bn.boxHeightMm ? (b.widthMm * bn.boxHeightMm) / bn.boxWidthMm : (b.widthMm * bn.heightPx) / bn.widthPx;
  const items = [
    data.issue.volumeNumber ? (hi ? `वर्ष ${data.issue.volumeNumber}` : `Vol. ${data.issue.volumeNumber}`) : null,
    hi ? `अंक ${data.issue.issueNumber}` : `Issue ${data.issue.issueNumber}`,
    [cityOf(data), periodLabel(data.issue.issueDate, data.issue.periodEnd, lang, { weekday: true })].filter(Boolean).join(', '),
    hi ? `कुल पृष्ठ ${data.issue.pageCount}` : `Pages ${data.issue.pageCount}`,
    p?.coverPrice ? `${hi ? 'मूल्य' : 'Price'} ${p.coverPrice}` : null,
  ].filter(Boolean);
  return (
    <div className="flex h-full w-full flex-col" lang={lang} data-testid="masthead-banner" style={{ background: '#fff' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={bn.url} alt="Trieagle Times" draggable={false} style={{ width: '100%', height: `${imgH}mm`, objectFit: 'contain', flex: 'none', display: 'block' }} />
      <div className="flex items-center justify-between" style={{ height: `${bn.stripMm}mm`, flex: 'none', background: '#0b2545', color: '#ffffff', padding: '0 2.5mm', fontFamily: fontStack(hi ? 'Mukta' : 'Arimo'), fontWeight: 700, fontSize: '9.5pt', whiteSpace: 'nowrap', overflow: 'hidden', gap: '3mm' }}>
        <span>{items.join('  |  ')}</span>
        {p?.editorName && <span>{hi ? 'संपादक' : 'Editor'}: {p.editorName}</span>}
      </div>
    </div>
  );
}

function Masthead({ b, data }: { b: DBlock; data: DPage }) {
  if (data.mastheadBanner && b.content?.props?.['banner'] !== false) return <BannerMasthead b={b} data={data} />;
  if (b.content?.props?.['composition'] === 'trieagle-official') return <OfficialMasthead b={b} data={data} />;
  const p = data.profile;
  const lang = data.issue.language;
  const h = b.heightMm;
  return (
    <div className="flex h-full w-full flex-col items-center justify-center" style={{ borderBottom: '0.6mm double #171717' }} lang={lang}>
      <div className="grid w-full items-center" style={{ gridTemplateColumns: '1fr auto 1fr', gap: '4mm' }}>
        <div style={{ borderLeft: '0.8mm solid #C60202', paddingLeft: '2mm', fontFamily: lang === 'hi' ? fontStack('Noto Serif Devanagari') : fontStack('Inter'), fontSize: '6.5pt', lineHeight: '8.5pt', fontWeight: 600, letterSpacing: lang === 'en' ? '0.08em' : 0, textTransform: lang === 'en' ? 'uppercase' : 'none' }}>
          {(p?.sectionLabels ?? []).slice(0, 4).map((s) => (
            <div key={s}>{s}</div>
          ))}
        </div>
        {/* The official logo at its natural aspect ratio: height is set, width follows. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/trieagle-times-logo.png" alt="Trieagle Times" draggable={false} style={{ height: `${Math.min(h * 0.55, 34)}mm`, width: 'auto', maxWidth: `${b.widthMm * 0.62}mm`, objectFit: 'contain' }} />
        <div style={{ textAlign: 'right', fontFamily: fontStack('Inter'), fontSize: '6.5pt', lineHeight: '8.5pt' }}>
          <div style={{ fontWeight: 600 }}>{periodLabel(data.issue.issueDate, data.issue.periodEnd, lang, { weekday: true })}</div>
          <div>
            {data.issue.volumeNumber ? `${lang === 'hi' ? 'वर्ष' : 'Vol.'} ${data.issue.volumeNumber} • ` : ''}
            {lang === 'hi' ? 'अंक' : 'No.'} {data.issue.issueNumber} • {data.issue.pageCount} {lang === 'hi' ? 'पृष्ठ' : 'pages'}
          </div>
          {(p?.registrationNumber || p?.registrationStatement) && (
            <div>
              {p.registrationStatement ?? p.registrationNumber}
              {!p.registrationVerified && (
                <span data-designer-only style={{ marginLeft: '1mm', color: '#C60202', fontWeight: 700 }}>
                  [UNVERIFIED]
                </span>
              )}
            </div>
          )}
          <SocialCorner b={b} data={data} />
        </div>
      </div>
      {p?.tagline && (
        <div style={{ marginTop: '1.5mm', fontFamily: lang === 'hi' ? fontStack('Noto Serif Devanagari') : fontStack('Source Serif 4'), fontSize: '8pt', fontWeight: 600, letterSpacing: lang === 'en' ? '0.25em' : 0 }}>{p.tagline}</div>
      )}
    </div>
  );
}

function BlockBody({ b, l, data }: { b: DBlock; l?: BlockLayout; data: DPage }): ReactNode {
  const lang = data.issue.language;
  const style = styleFor(b, data.typography);
  const text = textOf(b);
  switch (b.type) {
    case 'MASTHEAD':
      return <Masthead b={b} data={data} />;
    case 'TEXT_FLOW':
      return l?.kind === 'flow' ? <FlowBlock b={b} l={l} data={data} /> : <SampleText b={b} data={data} flow />;
    case 'IMAGE':
      return b.media ? (
        <div style={{ width: '100%', height: '100%', overflow: 'hidden' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={b.media.url}
          alt={b.media.alt}
          draggable={false}
          className="h-full w-full"
          style={(() => {
            // Crop: focus point (x, y as 0–1) and zoom (1–8). Same drawing for screen and print.
            const c = b.content?.crop;
            if (!c) {
              // Fit modes: 'fit' shows the whole photo; 'smart' crops around its subject; 'fill' (default) fills the area.
              const mode = b.content?.props?.['imageFit'];
              if (mode === 'fit') return { objectFit: 'contain' as const };
              if (mode === 'smart' && b.media?.focal) return { objectFit: 'cover' as const, objectPosition: `${(b.media.focal.x * 100).toFixed(1)}% ${(b.media.focal.y * 100).toFixed(1)}%` };
              return { objectFit: 'cover' as const };
            }
            const pos = `${(c.x * 100).toFixed(1)}% ${(c.y * 100).toFixed(1)}%`;
            return { objectFit: 'cover' as const, objectPosition: pos, transform: c.zoom > 1 ? `scale(${c.zoom})` : undefined, transformOrigin: pos };
          })()}
        />
        </div>
      ) : (
        <Placeholder label="Photo" />
      );
    case 'AD_ZONE':
      if (b.media)
        return (
          <div className="flex h-full w-full flex-col">
            <span style={{ fontFamily: fontStack('Inter'), fontSize: '5.5pt', letterSpacing: '0.2em', fontWeight: 600, textAlign: 'center', color: '#626262' }}>{String(b.content?.props?.['label'] ?? (lang === 'hi' ? 'विज्ञापन' : 'ADVERTISEMENT'))}</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={b.media.url} alt={`${String(b.content?.props?.['label'] ?? 'Advertisement')}: ${String(b.content?.props?.['advertiser'] ?? '')}`} draggable={false} className="min-h-0 w-full flex-1" style={{ objectFit: 'contain' }} />
          </div>
        );
      return (
        // No advertisement booked: the space prints the newspaper's own house advertisement (never a blank box).
        <div data-house-ad className="flex h-full w-full flex-col items-center justify-center overflow-hidden border border-[#1d2b4f] bg-white text-center" style={{ padding: '2mm', gap: `${Math.min(3, b.heightMm / 20)}mm` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/trieagle-times-logo.webp" alt="Trieagle Times" style={{ width: `${Math.min(b.widthMm * 0.7, 90)}mm`, height: 'auto', maxHeight: `${b.heightMm * 0.4}mm`, objectFit: 'contain' }} />
          <span style={{ fontFamily: fontStack(lang === 'hi' ? 'Mukta' : 'Source Serif 4'), fontWeight: 700, fontSize: `${Math.max(9, Math.min(22, b.heightMm / 4))}pt`, color: '#C8102E', lineHeight: 1.1 }}>{lang === 'hi' ? 'यहाँ विज्ञापन दें' : 'Advertise here'}</span>
          {b.heightMm > 30 && <span style={{ fontFamily: fontStack(lang === 'hi' ? 'Mukta' : 'Inter'), fontSize: `${Math.max(7, Math.min(11, b.heightMm / 8))}pt`, color: '#1d2b4f' }}>{lang === 'hi' ? 'Trieagle Times के पाठकों तक पहुँचें' : 'Reach the readers of Trieagle Times'} · trieagletimes.com</span>}
          <span data-designer-only style={{ fontFamily: fontStack('Inter'), fontSize: '7pt', color: '#626262' }}>
            Empty ad space — prints this house ad · {String(b.content?.props?.['placement'] ?? '')} · {b.widthMm.toFixed(0)} × {b.heightMm.toFixed(0)} mm
          </span>
        </div>
      );
    case 'FOLIO':
      if (b.content?.props?.['variant'] === 'blue-bar') return <BlueFolio data={data} />;
      return (
        <div className="flex h-full w-full items-center justify-between" style={{ borderBottom: '0.25mm solid #171717', fontFamily: fontStack('Inter'), fontSize: '6.5pt' }} lang={lang}>
          <span style={{ fontWeight: 700 }}>{data.page.pageNumber}</span>
          <span style={{ fontWeight: 600, letterSpacing: lang === 'en' ? '0.12em' : 0 }}>{String(b.content?.props?.['section'] ?? '')}</span>
          <span>{periodLabel(data.issue.issueDate, data.issue.periodEnd, lang, { weekday: true })}</span>
        </div>
      );
    case 'IMPRINT': {
      const t = data.profile ? renderImprint(data.profile) : null;
      return t ? (
        <div style={b.style?.key && style ? css(style, lang, data.palette, { borderTop: '0.3mm solid #171717', paddingTop: '1.2mm' }) : { borderTop: '0.25mm solid #171717', paddingTop: '0.8mm', fontFamily: fontStack('Inter'), fontSize: '6pt', lineHeight: '7.5pt' }} lang={lang}>
          {t}
        </div>
      ) : (
        <div data-designer-only className="flex h-full items-center justify-center border border-danger font-sans text-[7pt] font-semibold text-danger">Imprint incomplete — complete the publication profile</div>
      );
    }
    case 'RULE':
      return b.content?.props?.['style'] === 'dotted' ? <div style={{ position: 'relative', top: '50%', borderTop: '0.6mm dotted #333', width: '100%' }} /> : <div style={{ borderTop: '0.3mm solid #171717', width: '100%' }} />;
    case 'BOX': {
      // An icon ("+ Icon"): the mark drawn as a vector at the box height, optionally with a label beside it.
      const icon = pageIcon(b.content?.props?.['icon']);
      if (icon) {
        const colour = hexColour(b.content?.props?.['iconColor']) ?? icon.brand;
        const label = String(b.content?.props?.['label'] ?? '').slice(0, 80);
        const bg = hexColour(b.content?.props?.['fill']);
        const labelColour = hexColour(b.content?.props?.['labelColor']) ?? '#171717';
        return (
          <div className="flex h-full w-full items-center" style={{ gap: '1.2mm', background: bg ?? undefined, overflow: 'hidden', whiteSpace: 'nowrap' }} lang={lang}>
            <svg viewBox="0 0 24 24" style={{ height: '100%', width: 'auto', flex: 'none' }} role="img" aria-label={icon.label}>
              <path d={icon.path} fill={colour} />
            </svg>
            {label && <span style={{ fontFamily: fontStack(lang === 'hi' ? 'Mukta' : 'Inter'), fontWeight: 600, fontSize: `${(b.heightMm * 0.62 * 72) / 25.4}pt`, lineHeight: 1, color: labelColour }}>{label}</span>}
          </div>
        );
      }
      // A colour block (Fill columns) or an outlined box; colours are checked to be plain #hex.
      const fill = hexColour(b.content?.props?.['fill']);
      const border = b.content?.props?.['border'] === false ? undefined : '0.3mm solid #171717';
      return <div className="h-full w-full" style={{ background: fill ?? undefined, border: fill && b.content?.props?.['border'] !== true ? undefined : border }} />;
    }
    case 'BREAKING_STRIP':
      return text ? <div className="flex h-full items-center px-[2mm]" style={css(style, lang, data.palette, { background: '#C60202', color: '#fff' })}>{text}</div> : <Placeholder label="Breaking strip" />;
    case 'INDEX_BOX':
    case 'CORRECTIONS':
    case 'CLASSIFIEDS':
      return (
        <div className="h-full w-full" style={{ borderTop: '0.8mm solid #171717', paddingTop: '1mm' }}>
          <div style={{ fontFamily: fontStack('Inter'), fontSize: '7pt', fontWeight: 700, letterSpacing: lang === 'en' ? '0.1em' : 0 }}>{String(b.content?.props?.['title'] ?? b.content?.props?.['label'] ?? BLOCK_LABEL[b.type])}</div>
          {text ? <div style={css(style, lang, data.palette)}>{text}</div> : <div data-designer-only className="mt-1 font-sans text-[7pt] text-[#5b7590]">{b.type === 'CORRECTIONS' ? 'Corrections for this issue appear here' : 'Content to be added'}</div>}
        </div>
      );
    default: {
      if (!text) return SAMPLE[b.type] ? <SampleText b={b} data={data} /> : <Placeholder label={BLOCK_LABEL[b.type] ?? b.type} />;
      const extra: Record<string, string> = l?.kind === 'fit' ? { fontSize: `${l.fontSizePt}pt`, lineHeight: `${l.leadingPt}pt` } : {};
      const shadow = b.content?.props?.['textShadow'];
      if (shadow === 'dark') extra['textShadow'] = '0 0.4mm 1.2mm rgba(0,0,0,0.75), 0 0 0.3mm rgba(0,0,0,0.9)';
      else if (shadow === 'light') extra['textShadow'] = '0 0 0.8mm #fff, 0 0 0.8mm #fff, 0 0 1.6mm #fff';
      if (b.content?.props?.['frame'] === 'box') Object.assign(extra, { outline: '0.3mm solid #171717', outlineOffset: '1.2mm', height: '100%' }); // drawn outside the measured frame so fitting stays exact
      return <div style={css(style, lang, data.palette, extra)} lang={lang}>{text}</div>;
    }
  }
}

export interface CanvasProps {
  data: DPage;
  layout: Map<string, BlockLayout>;
  zoom: number;
  guides?: boolean;
  selectedId?: string | null;
  interactive?: boolean;
  onBlockPointerDown?: (b: DBlock, e: RPointerEvent, mode: 'move' | 'resize') => void;
  onBackgroundPointerDown?: () => void;
  canEditProtected?: boolean;
  /** Print output: white bleed, no guides, outlines or problem highlighting. */
  print?: boolean;
  /** Opacity of the original reference artwork under the page (0 = hidden). Never printed. */
  referenceOpacity?: number;
}

/** One newspaper page at true size (mm/pt), scaled for the screen. */
export function PageCanvas({ data, layout, zoom, guides = true, selectedId, interactive, onBlockPointerDown, onBackgroundPointerDown, canEditProtected, print, referenceOpacity = 0 }: CanvasProps) {
  const { page } = data;
  const b = page.bleedMm;
  const W = page.widthMm + 2 * b;
  const H = page.heightMm + 2 * b;
  const g = page.grid;
  const liveW = page.widthMm - g.margins.left - g.margins.right;
  const colW = (liveW - g.gutterMm * (g.columns - 1)) / g.columns;
  const problemIds = print ? new Set<string>() : new Set(pageProblems(data, layout).filter((p) => p.level === 'error').map((p) => p.blockId));
  return (
    <div style={{ width: W * PX_PER_MM * zoom, height: H * PX_PER_MM * zoom }} className="tt-print-scope relative">
      <div
        lang={data.issue.language}
        onPointerDown={(e) => e.target === e.currentTarget && onBackgroundPointerDown?.()}
        style={{ width: `${W}mm`, height: `${H}mm`, transform: `scale(${zoom})`, transformOrigin: '0 0', position: 'absolute', left: 0, top: 0, background: print ? (page.background ?? '#fff') : '#e9e7e1' }}
      >
        {/* Trim (paper) */}
        <div onPointerDown={(e) => e.target === e.currentTarget && onBackgroundPointerDown?.()} style={{ position: 'absolute', left: `${b}mm`, top: `${b}mm`, width: `${page.widthMm}mm`, height: `${page.heightMm}mm`, background: page.background ?? '#fff', isolation: 'isolate', boxShadow: print ? 'none' : '0 0 0 0.2mm #b9b4a8' }}>
          {!print && referenceOpacity > 0 && data.reference && (
            // eslint-disable-next-line @next/next/no-img-element
            <img data-designer-only data-testid="reference-layer" src={data.reference.url} alt="" aria-hidden draggable={false} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: referenceOpacity, pointerEvents: 'none', zIndex: 0 }} />
          )}
          {guides && (
            <div data-designer-only aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
              <div style={{ position: 'absolute', left: `${g.margins.left}mm`, top: `${g.margins.top}mm`, right: `${g.margins.right}mm`, bottom: `${g.margins.bottom}mm`, outline: '0.2mm solid rgba(198,2,2,0.35)' }} />
              {Array.from({ length: g.columns }, (_, i) => (
                <div key={i} style={{ position: 'absolute', top: `${g.margins.top}mm`, bottom: `${g.margins.bottom}mm`, left: `${g.margins.left + i * (colW + g.gutterMm)}mm`, width: `${colW}mm`, background: 'rgba(42,120,214,0.05)' }} />
              ))}
            </div>
          )}
          {[...data.blocks]
            .sort((x, y) => x.zIndex - y.zIndex)
            .map((blk) => {
              const l = layout.get(blk.id);
              const selected = blk.id === selectedId;
              const bad = problemIds.has(blk.id);
              return (
                <div
                  key={blk.id}
                  data-block={blk.name}
                  onPointerDown={interactive ? (e) => onBlockPointerDown?.(blk, e, 'move') : undefined}
                  style={{
                    position: 'absolute',
                    left: `${blk.xMm}mm`,
                    top: `${blk.yMm}mm`,
                    width: `${blk.widthMm}mm`,
                    height: `${blk.heightMm}mm`,
                    zIndex: bad || selected ? 50 + blk.zIndex : blk.zIndex, // problems are drawn on top so overflow is never hidden
                    opacity: blk.isHidden ? 0.25 : 1,
                    // A text box or headline filled with a colour (Fill columns / Inspector).
                    background: blk.type !== 'BOX' ? (hexColour(blk.content?.props?.['fill']) ?? undefined) : undefined,
                    cursor: interactive ? (blk.isLocked || (blk.isProtected && !canEditProtected) ? 'default' : 'move') : undefined,
                    outline: selected ? '0.5mm solid #2a78d6' : bad ? '1mm solid #C60202' : undefined,
                    outlineOffset: '0.3mm',
                  }}
                >
                  <BlockBody b={blk} l={l} data={data} />
                  {l?.kind === 'flow' && l.overflow && !l.continued && (
                    <span data-designer-only data-testid="overset-tag" title="This text does not fit its box: shorten it, fit it, or continue it on another page" style={{ position: 'absolute', right: 0, bottom: 0, background: '#C60202', color: '#fff', fontFamily: 'Inter Variable, sans-serif', fontSize: '10pt', fontWeight: 700, padding: '0.8mm 2mm', boxShadow: '0 0 0 0.6mm #fff', zIndex: 200 }}>
                      ⚠ {l.overflow.lines} line{l.overflow.lines === 1 ? '' : 's'} do{l.overflow.lines === 1 ? 'es' : ''} not fit
                    </span>
                  )}
                  {selected && interactive && !blk.isLocked && (!blk.isProtected || canEditProtected) && (
                    <span
                      data-designer-only
                      aria-label="Resize"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onBlockPointerDown?.(blk, e, 'resize');
                      }}
                      style={{ position: 'absolute', right: '-1.5mm', bottom: '-1.5mm', width: '3mm', height: '3mm', background: '#2a78d6', cursor: 'nwse-resize', zIndex: 201 }}
                    />
                  )}
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}

/** A plain #rgb / #rrggbb colour, or null (never passes anything else into styles). */
export function hexColour(v: unknown): string | null {
  return typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : null;
}
