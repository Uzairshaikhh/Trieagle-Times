'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { BOOKING_TRANSITIONS, priceAd, toPaise } from '@trieagle/shared';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Pagination, Select, TextArea, td, th } from '@/components/Kit';
import { api, getAccessToken } from '@/lib/api-client';
import { errorMessage, fmtDate, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { inr, paiseToInr } from '@/lib/money';
import { WEB_AD_SLOTS } from '@trieagle/shared';
import { DeleteButton } from '@/components/DeleteButton';

const AD_TYPES: Record<string, string> = {
  FRONT_PAGE: 'Front page',
  BACK_PAGE: 'Back page',
  INSIDE_DISPLAY: 'Inside display',
  CLASSIFIED: 'Classified',
  BUSINESS: 'Business',
  SPONSORED_CONTENT: 'Sponsored content',
  WEBSITE_BANNER: 'Website banner',
  SPECIAL_EDITION: 'Special edition',
};
const STATUS_TONE: Record<string, 'neutral' | 'navy' | 'gold' | 'success' | 'red'> = { ENQUIRY: 'neutral', RESERVED: 'navy', CONFIRMED: 'gold', PLACED: 'gold', PUBLISHED: 'success', CANCELLED: 'red' };
const WEB_SLOTS = WEB_AD_SLOTS.map((x) => x.key) as string[]; // shared with Advertisements → Website
const SLOT_LABEL: Record<string, string> = { 'home-top-banner': 'Homepage: top banner', 'home-between-sections': 'Homepage: between sections', sidebar: 'Homepage: beside most-read', 'in-feed': 'Homepage: in the feed', footer: 'Homepage: above the footer', 'article-inline': 'Story pages: after the story text', 'article-sidebar': 'Story pages: sidebar', 'category-top': 'Section pages: top', 'video-page': 'Video pages: below the player' };

interface Row {
  id: string;
  bookingNumber: string;
  channel: 'PRINT' | 'WEB';
  adType: string;
  status: string;
  publishDate: string | null;
  webSlot: string | null;
  webStartAt: string | null;
  webEndAt: string | null;
  pageNumber: number | null;
  placement: string | null;
  sizeLabel: string | null;
  totalAmount: string;
  advertiser: { companyName: string };
  edition: { name: string } | null;
  creatives: { status: string }[];
}
interface Creative {
  id: string;
  version: number;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  media: { urls: { thumb: string | null; web: string | null }; mimeType: string; widthPx: number | null; heightPx: number | null };
}
interface Detail extends Row {
  columnCm: string | null;
  rate: string;
  grossAmount: string;
  discountAmount: string;
  taxableAmount: string;
  gstRatePercent: string;
  taxAmount: string;
  colorMode: string | null;
  notes: string | null;
  cancelReason: string | null;
  widthColumns: number | null;
  heightCm: string | null;
  rateCard: { name: string } | null;
  creatives: Creative[];
  invoice: { id: string; invoiceNumber: string; status: string } | null;
  hasApprovedCreative: boolean;
  advertiser: { companyName: string } & { id?: string };
}
interface RateCard { id: string; name: string; publicationId: string; adType: string; colorMode: string; ratePerColumnCm: string | null; flatRate: string | null; gstRatePercent: string; publication: { name: string } }
interface Pub { id: string; name: string; language: string; editions: { id: string; name: string; isActive: boolean }[] }

function NewBooking({ onDone, advertiserId }: { onDone: (msg: string) => void; advertiserId?: string }) {
  const { data: advs } = useApi<{ items: { id: string; companyName: string; status: string }[] }>('/advertisers?pageSize=100&status=ACTIVE');
  const { data: cards } = useApi<RateCard[]>('/ad-rate-cards');
  const { data: pubs } = useApi<Pub[]>('/publications');
  const { data: supplier } = useApi<{ defaultGstRatePercent: number } | null>('/billing/supplier');
  const [channel, setChannel] = useState<'PRINT' | 'WEB'>('PRINT');
  const [f, setF] = useState({ advertiserId: advertiserId ?? '', adType: 'INSIDE_DISPLAY', editionId: '', dates: '', pageNumber: '', placement: '', widthColumns: '', heightCm: '', colorMode: 'COLOUR', rateCardId: '', ratePerColumnCm: '', flatRate: '', discountPercent: '', gstRatePercent: '', webSlot: WEB_SLOTS[0]!, webStart: '', webEnd: '', clickUrl: '', notes: '', status: 'RESERVED', allowOverlap: false });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }));
  const card = cards?.find((c) => c.id === f.rateCardId);
  const dates = f.dates.split(/[\s,]+/).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));

  // Same pricing function as the server, so the preview equals the saved amount.
  const preview = useMemo(() => {
    try {
      const gst = f.gstRatePercent !== '' ? Number(f.gstRatePercent) : card ? Number(card.gstRatePercent) : supplier?.defaultGstRatePercent;
      if (gst === undefined) return { error: 'Set a GST rate' };
      const perCm = card?.ratePerColumnCm ?? (f.ratePerColumnCm || null);
      const flat = card?.flatRate ?? (f.flatRate || null);
      const r = priceAd({
        widthColumns: f.widthColumns ? Number(f.widthColumns) : null,
        heightCm: f.heightCm ? Number(f.heightCm) : null,
        ratePerColumnCmPaise: perCm ? toPaise(perCm) : null,
        flatRatePaise: !perCm && flat ? toPaise(flat) : null,
        discountPercent: f.discountPercent ? Number(f.discountPercent) : null,
        gstRatePercent: gst,
      });
      return { r, n: channel === 'PRINT' ? Math.max(1, dates.length) : 1 };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [f, card, supplier, channel, dates.length]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const body: Record<string, unknown> = {
      advertiserId: f.advertiserId,
      channel,
      adType: channel === 'WEB' ? 'WEBSITE_BANNER' : f.adType,
      status: f.status,
      notes: f.notes || null,
      discountPercent: f.discountPercent ? Number(f.discountPercent) : undefined,
      gstRatePercent: f.gstRatePercent !== '' ? Number(f.gstRatePercent) : undefined,
      rateCardId: f.rateCardId || undefined,
      ratePerColumnCm: !f.rateCardId && f.ratePerColumnCm ? f.ratePerColumnCm : undefined,
      flatRate: !f.rateCardId && !f.ratePerColumnCm && f.flatRate ? f.flatRate : undefined,
      allowOverlap: f.allowOverlap || undefined,
    };
    if (channel === 'PRINT') Object.assign(body, { editionId: f.editionId, publishDates: dates, pageNumber: f.pageNumber ? Number(f.pageNumber) : undefined, placement: f.placement || undefined, widthColumns: f.widthColumns ? Number(f.widthColumns) : undefined, heightCm: f.heightCm ? Number(f.heightCm) : undefined, colorMode: f.colorMode });
    else Object.assign(body, { clickUrl: f.clickUrl || undefined, webSlot: f.webSlot, webStartAt: f.webStart ? new Date(f.webStart).toISOString() : undefined, webEndAt: f.webEnd ? new Date(f.webEnd).toISOString() : undefined });
    try {
      const r = await api<{ bookings: { bookingNumber: string }[] }>('/ad-bookings', { method: 'POST', body: JSON.stringify(body) });
      onDone(`Created ${r.bookings.map((b) => b.bookingNumber).join(', ')}.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div role="tablist" aria-label="Channel" className="flex border border-border">
        {(['PRINT', 'WEB'] as const).map((c) => (
          <button type="button" key={c} role="tab" aria-selected={channel === c} onClick={() => setChannel(c)} className={cx('flex-1 py-2 text-[13px]', channel === c ? 'bg-navy-solid text-white' : 'bg-paper')}>
            {c === 'PRINT' ? 'Newspaper' : 'Website'}
          </button>
        ))}
      </div>
      <Select label="Advertiser" name="advertiserId" required value={f.advertiserId} onChange={(e) => set('advertiserId', e.target.value)}>
        <option value="">Choose…</option>
        {advs?.items.map((a) => <option key={a.id} value={a.id}>{a.companyName}</option>)}
      </Select>
      {channel === 'PRINT' ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Ad type" name="adType" value={f.adType} onChange={(e) => set('adType', e.target.value)}>
              {Object.entries(AD_TYPES).filter(([k]) => k !== 'WEBSITE_BANNER').map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
            <Select label="Edition" name="editionId" required value={f.editionId} onChange={(e) => set('editionId', e.target.value)}>
              <option value="">Choose…</option>
              {pubs?.map((p) => (
                <optgroup key={p.id} label={p.name}>
                  {p.editions.filter((x) => x.isActive).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </optgroup>
              ))}
            </Select>
          </div>
          <Field label="Publication dates" name="dates" value={f.dates} onChange={(e) => set('dates', e.target.value)} placeholder="2026-12-01, 2026-12-08" hint={`One booking per date (repeats are linked). ${dates.length} valid date(s).`} required />
          <div className="grid grid-cols-4 gap-3">
            <Field label="Page" name="pageNumber" type="number" min={1} value={f.pageNumber} onChange={(e) => set('pageNumber', e.target.value)} />
            <Field label="Placement" name="placement" value={f.placement} onChange={(e) => set('placement', e.target.value)} placeholder="bottom-half" className="col-span-3" />
            <Field label="Columns" name="widthColumns" type="number" min={1} max={12} value={f.widthColumns} onChange={(e) => set('widthColumns', e.target.value)} />
            <Field label="Height (cm)" name="heightCm" type="number" min={1} step="0.5" value={f.heightCm} onChange={(e) => set('heightCm', e.target.value)} />
            <Select label="Colour" name="colorMode" value={f.colorMode} onChange={(e) => set('colorMode', e.target.value)} className="col-span-2">
              <option value="COLOUR">Colour</option>
              <option value="BLACK_WHITE">Black & white</option>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={f.allowOverlap} onChange={(e) => set('allowOverlap', e.target.checked)} /> Shared position (e.g. classifieds column)
          </label>
        </>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <Select label="Website slot" name="webSlot" value={f.webSlot} onChange={(e) => set('webSlot', e.target.value)} className="col-span-2">
            {WEB_SLOTS.map((s) => <option key={s} value={s}>{SLOT_LABEL[s] ?? s}</option>)}
          </Select>
          <Field label="Starts" name="webStart" type="datetime-local" required value={f.webStart} onChange={(e) => set('webStart', e.target.value)} />
          <Field label="Ends" name="webEnd" type="datetime-local" required value={f.webEnd} onChange={(e) => set('webEnd', e.target.value)} />
          <Field label="Click-through link (https://…)" name="clickUrl" type="url" value={f.clickUrl} onChange={(e) => set('clickUrl', e.target.value)} className="col-span-2" />
        </div>
      )}
      <fieldset className="space-y-3 border-t border-border pt-4">
        <legend className="mb-1 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Price</legend>
        <Select label="Rate card" name="rateCardId" value={f.rateCardId} onChange={(e) => set('rateCardId', e.target.value)}>
          <option value="">Manual rate</option>
          {cards?.filter((c) => channel === 'WEB' ? c.adType === 'WEBSITE_BANNER' : c.adType === f.adType).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} — {c.ratePerColumnCm ? `${inr(c.ratePerColumnCm)}/col-cm` : inr(c.flatRate)} + {Number(c.gstRatePercent)}% GST
            </option>
          ))}
        </Select>
        {!f.rateCardId && (
          <div className="grid grid-cols-2 gap-3">
            {channel === 'PRINT' && <Field label="Rate per col-cm (₹)" name="ratePerColumnCm" inputMode="decimal" value={f.ratePerColumnCm} onChange={(e) => set('ratePerColumnCm', e.target.value)} />}
            <Field label="Flat rate (₹)" name="flatRate" inputMode="decimal" value={f.flatRate} onChange={(e) => set('flatRate', e.target.value)} disabled={Boolean(f.ratePerColumnCm)} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Discount (%)" name="discountPercent" type="number" min={0} max={100} step="0.01" value={f.discountPercent} onChange={(e) => set('discountPercent', e.target.value)} />
          <Field label="GST (%)" name="gstRatePercent" type="number" min={0} max={28} step="0.01" value={f.gstRatePercent} onChange={(e) => set('gstRatePercent', e.target.value)} placeholder={card ? String(Number(card.gstRatePercent)) : supplier ? String(supplier.defaultGstRatePercent) : ''} hint="Leave empty to use the rate card / default" />
        </div>
        <div aria-live="polite" className="border border-border bg-warm px-4 py-3 text-[13px]">
          {'error' in preview ? (
            <span className="text-ink-2">{preview.error}</span>
          ) : (
            <dl className="grid grid-cols-[1fr_auto] gap-y-0.5 tabular-nums">
              {preview.r.columnCm != null && (<><dt>Size</dt><dd>{preview.r.columnCm} col-cm</dd></>)}
              <dt>Gross</dt><dd>{paiseToInr(preview.r.grossPaise)}</dd>
              <dt>Discount</dt><dd>− {paiseToInr(preview.r.discountPaise)}</dd>
              <dt>Taxable</dt><dd>{paiseToInr(preview.r.taxablePaise)}</dd>
              <dt>GST</dt><dd>{paiseToInr(preview.r.taxPaise)}</dd>
              <dt className="font-semibold">Total per insertion</dt><dd className="font-semibold">{paiseToInr(preview.r.totalPaise)}</dd>
              {preview.n > 1 && (<><dt className="font-semibold">× {preview.n} dates</dt><dd className="font-semibold">{paiseToInr(preview.r.totalPaise * preview.n)}</dd></>)}
            </dl>
          )}
        </div>
      </fieldset>
      <Select label="Start as" name="status" value={f.status} onChange={(e) => set('status', e.target.value)}>
        <option value="RESERVED">Reserved (holds the space)</option>
        <option value="ENQUIRY">Enquiry</option>
      </Select>
      <TextArea label="Notes" name="notes" value={f.notes} onChange={(e) => set('notes', e.target.value)} />
      <Notice>{error}</Notice>
      <Button type="submit">Create booking</Button>
    </form>
  );
}

function Bookings() {
  const { can } = useAuth();
  const params = useSearchParams();
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  const [page, setPage] = useState(1);
  const qs = new URLSearchParams({ page: String(page), pageSize: '25', ...(status ? { status } : {}), ...(channel ? { channel } : {}) });
  const { data, reload } = useApi<{ items: Row[]; total: number; page: number; pageSize: number }>(`/ad-bookings?${qs}`);
  const [creating, setCreating] = useState(Boolean(params.get('new')));
  const [openId, setOpenId] = useState<string | null>(params.get('id'));
  const [d, setD] = useState<Detail | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const load = (id: string) => api<Detail>(`/ad-bookings/${id}`).then(setD).catch((e) => setMsg({ tone: 'error', text: errorMessage(e) }));
  useEffect(() => {
    if (openId) void load(openId);
    else setD(null);
  }, [openId]);

  const run = async (fn: () => Promise<Detail>) => {
    try {
      setD(await fn());
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  const move = (to: string) => {
    if (!d) return;
    const reason = to === 'CANCELLED' ? window.prompt('Reason for cancelling this booking?') : null;
    if (to === 'CANCELLED' && !reason) return;
    void run(() => api(`/ad-bookings/${d.id}/status`, { method: 'POST', body: JSON.stringify({ status: to, reason }) }));
  };
  const upload = (file?: File) => {
    if (!d || !file) return;
    const fd = new FormData();
    fd.append('file', file);
    void run(() => api(`/ad-bookings/${d.id}/creatives`, { method: 'POST', body: fd }));
  };
  const review = (c: Creative, decision: 'APPROVE' | 'REJECT') => {
    const reason = decision === 'REJECT' ? window.prompt('What needs to change?') : null;
    if (decision === 'REJECT' && !reason) return;
    void run(() => api(`/ad-creatives/${c.id}/review`, { method: 'POST', body: JSON.stringify({ decision, reason }) }));
  };
  const download = async (c: Creative) => {
    const res = await fetch(`/api/v1/ad-creatives/${c.id}/original`, { headers: { Authorization: `Bearer ${getAccessToken()}` } });
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: `${d?.bookingNumber.replace(/\//g, '-')}-v${c.version}` }).click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHeader kicker="Commercial" title="Ad bookings" description="Newspaper space and website slots. A position can be sold only once per edition and date; ads are placed only after the creative is approved." actions={can('ad_bookings.create') && <Button onClick={() => setCreating(true)}>New booking</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="mb-4 flex gap-3">
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
          <option value="">All statuses</option>
          {Object.keys(STATUS_TONE).map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}
        </select>
        <select aria-label="Channel" value={channel} onChange={(e) => { setChannel(e.target.value); setPage(1); }} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
          <option value="">Newspaper & website</option>
          <option value="PRINT">Newspaper</option>
          <option value="WEB">Website</option>
        </select>
      </div>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Booking</th>
            <th className={th}>Advertiser</th>
            <th className={th}>Where & when</th>
            <th className={th}>Creative</th>
            <th className={th}>Status</th>
            <th className={cx(th, 'text-right')}>Total</th>
            <th className={th}></th>
          </tr>
        </thead>
        <tbody>
          {data?.items.map((b) => {
            const cs = b.creatives.map((c) => c.status);
            return (
              <tr key={b.id} className="cursor-pointer hover:bg-warm" onClick={() => setOpenId(b.id)}>
                <td className={cx(td, 'font-mono text-[12.5px]')}>{b.bookingNumber}</td>
                <td className={td}>{b.advertiser.companyName}</td>
                <td className={td}>
                  {b.channel === 'PRINT' ? `${b.edition?.name} · ${fmtDate(b.publishDate)}${b.pageNumber ? ` · p${b.pageNumber}` : ''}${b.placement ? ` ${b.placement}` : ''}` : `Web · ${b.webSlot} · ${fmtDate(b.webStartAt)}–${fmtDate(b.webEndAt)}`}
                  <p className="text-[12px] text-ink-2">{AD_TYPES[b.adType]}{b.sizeLabel ? ` · ${b.sizeLabel}` : ''}</p>
                </td>
                <td className={td}>{cs.includes('APPROVED') ? <Badge tone="success">approved</Badge> : cs.includes('SUBMITTED') ? <Badge tone="warning">to review</Badge> : <span className="text-[12px] text-ink-2">none</span>}</td>
                <td className={td}><Badge tone={STATUS_TONE[b.status]}>{b.status.toLowerCase()}</Badge></td>
                <td className={cx(td, 'text-right tabular-nums')}>{inr(b.totalAmount)}</td>
                <td className={td} onClick={(e) => e.stopPropagation()}>{can('ad_bookings.cancel') && <DeleteButton type="booking" id={b.id} name={b.bookingNumber} onDeleted={() => void reload()} />}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {data && data.items.length === 0 && <p className="border-b border-border bg-paper px-3 py-8 text-center text-[13px] text-ink-2">No bookings.</p>}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      <Drawer open={creating} title="New booking" onClose={() => setCreating(false)} width={640}>
        {creating && <NewBooking advertiserId={params.get('new') ?? undefined} onDone={(m) => { setCreating(false); setMsg({ tone: 'success', text: m }); void reload(); }} />}
      </Drawer>

      <Drawer open={Boolean(openId)} title={d?.bookingNumber ?? 'Booking'} onClose={() => setOpenId(null)} width={640}>
        {d && (
          <div className="space-y-6 text-[13.5px]">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={STATUS_TONE[d.status]}>{d.status.toLowerCase()}</Badge>
              <span className="text-ink-2">{d.advertiser.companyName}</span>
              {d.invoice && <Link href={`/invoices/${d.invoice.id}`} className="text-navy hover:underline">Invoice {d.invoice.invoiceNumber}</Link>}
            </div>
            <dl className="grid grid-cols-[150px_1fr] gap-y-1">
              <dt className="text-ink-2">Placement</dt>
              <dd>{d.channel === 'PRINT' ? `${d.edition?.name}, ${fmtDate(d.publishDate)}, page ${d.pageNumber ?? '—'} ${d.placement ?? ''}` : `${d.webSlot}, ${fmtDateTime(d.webStartAt)} – ${fmtDateTime(d.webEndAt)}`}</dd>
              <dt className="text-ink-2">Type / size</dt>
              <dd>{AD_TYPES[d.adType]}{d.sizeLabel ? `, ${d.sizeLabel}` : ''}{d.colorMode ? `, ${d.colorMode === 'COLOUR' ? 'colour' : 'B/W'}` : ''}</dd>
              <dt className="text-ink-2">Rate</dt>
              <dd>{inr(d.rate)}{d.columnCm ? ` per col-cm × ${Number(d.columnCm)}` : ' flat'}{d.rateCard ? ` (${d.rateCard.name})` : ''}</dd>
            </dl>
            <dl className="grid grid-cols-[1fr_auto] gap-y-0.5 border-y border-border py-3 tabular-nums">
              <dt>Gross</dt><dd>{inr(d.grossAmount)}</dd>
              <dt>Discount</dt><dd>− {inr(d.discountAmount)}</dd>
              <dt>Taxable</dt><dd>{inr(d.taxableAmount)}</dd>
              <dt>GST {Number(d.gstRatePercent)}%</dt><dd>{inr(d.taxAmount)}</dd>
              <dt className="font-semibold">Total</dt><dd className="font-semibold">{inr(d.totalAmount)}</dd>
            </dl>
            {d.cancelReason && <Notice tone="info">Cancelled: {d.cancelReason}</Notice>}
            <div>
              <p className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Creative</p>
              <ul className="space-y-3">
                {d.creatives.map((c) => (
                  <li key={c.id} className={cx('flex gap-3', c.status === 'SUPERSEDED' && 'opacity-50')}>
                    <span className="flex h-20 w-28 shrink-0 items-center justify-center border border-border bg-warm">
                      {c.media.urls.thumb ? <img src={c.media.urls.thumb} alt={`Creative version ${c.version}`} className="max-h-full max-w-full" /> : <span className="text-[11px]">PDF</span>}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p>v{c.version} · <Badge tone={c.status === 'APPROVED' ? 'success' : c.status === 'REJECTED' ? 'red' : c.status === 'SUBMITTED' ? 'warning' : 'neutral'}>{c.status.toLowerCase()}</Badge></p>
                      {c.rejectionReason && <p className="text-[12.5px] text-danger">“{c.rejectionReason}”</p>}
                      <p className="text-[11.5px] text-ink-2">{fmtDateTime(c.createdAt)}{c.media.widthPx ? ` · ${c.media.widthPx}×${c.media.heightPx}px` : ''}</p>
                      <div className="mt-1 flex gap-3 text-[12.5px]">
                        <button className="text-navy hover:underline" onClick={() => void download(c)}>Download</button>
                        {c.status === 'SUBMITTED' && can('ad_bookings.approve_creative') && (
                          <>
                            <button className="text-success hover:underline" onClick={() => review(c, 'APPROVE')}>Approve</button>
                            <button className="text-danger hover:underline" onClick={() => review(c, 'REJECT')}>Reject</button>
                          </>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {can('ad_bookings.update') && !['PUBLISHED', 'CANCELLED'].includes(d.status) && (
                <label className="mt-3 inline-flex cursor-pointer items-center rounded-sm border border-border px-3 py-1.5 text-[13px] hover:bg-neutral-50">
                  Upload {d.creatives.length ? 'new version' : 'creative'}
                  <input type="file" accept="image/jpeg,image/png,image/tiff,image/webp,application/pdf" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} />
                </label>
              )}
            </div>
            {d.notes && <p className="whitespace-pre-wrap text-ink-2">{d.notes}</p>}
            <div className="flex flex-wrap gap-2 border-t border-border pt-4">
              {(BOOKING_TRANSITIONS[d.status] ?? []).filter((s) => (s === 'CANCELLED' ? can('ad_bookings.cancel') : can('ad_bookings.update'))).map((s) => (
                <Button key={s} size="sm" variant={s === 'CANCELLED' ? 'danger' : 'secondary'} onClick={() => move(s)} disabled={s === 'PLACED' && !d.hasApprovedCreative} title={s === 'PLACED' && !d.hasApprovedCreative ? 'Needs an approved creative' : undefined}>
                  {s === 'CANCELLED' ? 'Cancel booking' : `Mark ${s.toLowerCase()}`}
                </Button>
              ))}
            </div>
          </div>
        )}
      </Drawer>
    </>
  );
}

export default function AdBookingsPage() {
  return (
    <Suspense>
      <Bookings />
    </Suspense>
  );
}
