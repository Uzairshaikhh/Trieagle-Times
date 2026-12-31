'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { WEB_AD_SLOTS } from '@trieagle/shared';
import { PageHeader } from '@/components/PageHeader';
import { Notice, td, th } from '@/components/Kit';
import { MediaPicker, type MediaItem } from '@/components/MediaPicker';
import { api } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';
import { errorMessage, fmtDate, useApi } from '@/lib/use-api';

interface WebAd { id: string; title: string; mediaId: string; clickUrl: string | null; slots: string[]; languages: string[]; startAt: string | null; endAt: string | null; isActive: boolean; live: boolean; views: number; clicks: number; media: { url: string | null; widthPx: number | null; heightPx: number | null } }
interface Issue { id: string; issueDate: string; status: string; language: string; edition?: { name: string } | null; pageCount: number }
interface Zones { zones: { id: string; name: string; pageNumber: number; widthMm: number; heightMm: number; placement: string; bookingId: string | null; filled: boolean; ownAd: boolean; advertiser: string | null; hidden: boolean }[] }

const slotLabel = (k: string) => WEB_AD_SLOTS.find((s) => s.key === k)?.label ?? k;
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 330 * 60_000).toISOString().slice(0, 16) : '');

/**
 * Advertisements, simply: put an ad on the website (one or more places) or in a newspaper issue's ad
 * spaces. Places without an ad show nothing on the website; empty newspaper spaces print the house ad.
 * Commercial bookings with rate cards and invoices stay under Ad Bookings.
 */
export default function AdvertisementsPage() {
  const { can } = useAuth();
  const manage = can('ad_bookings.create');
  const [tab, setTab] = useState<'website' | 'newspaper'>('website');
  return (
    <>
      <PageHeader kicker="Commercial" title="Advertisements" description="Put advertisements on the website and in the newspaper. A place without an advertisement shows nothing on the website (the page looks exactly as without ads); an empty newspaper ad space prints the house ad “Advertise here”. Paid bookings with rate cards and invoices are under Ad Bookings." />
      <div role="tablist" className="mb-6 flex gap-1 border-b border-border">
        {(['website', 'newspaper'] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('-mb-px border-b-2 px-4 py-2 text-[14px] font-semibold', tab === t ? 'border-navy text-ink' : 'border-transparent text-ink-2 hover:text-ink')}>
            {t === 'website' ? 'Website' : 'Newspaper'}
          </button>
        ))}
      </div>
      {tab === 'website' ? <WebsiteAds manage={manage} /> : <NewspaperAds manage={can('designer.use') && can('issues.update')} />}
    </>
  );
}

function WebsiteAds({ manage }: { manage: boolean }) {
  const { data: ads, reload } = useApi<WebAd[]>('/web-ads');
  const [editing, setEditing] = useState<WebAd | 'new' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      await reload();
      setMsg({ tone: 'success', text: ok });
      return true;
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
      return false;
    }
  };
  const liveIn = (slot: string) => ads?.filter((a) => a.live && a.slots.includes(slot)) ?? [];
  return (
    <div className="space-y-8" data-testid="website-ads">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <section>
        <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider">Places on the website</h2>
        <ul className="grid gap-2 md:grid-cols-2" data-testid="ad-places">
          {WEB_AD_SLOTS.map((s) => {
            const live = liveIn(s.key);
            return (
              <li key={s.key} className="border border-border bg-paper p-2.5 text-[13px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{s.label}</span>
                  {live.length ? <Badge tone="success">{live.length} live</Badge> : <Badge tone="neutral">Empty — shows nothing</Badge>}
                </div>
                <p className="mt-0.5 text-ink-2">{s.hint}</p>
                {live.length > 0 && <p className="mt-1 text-ink-2">{live.map((a) => a.title).join(', ')}{live.length > 1 ? ' (take turns)' : ''}</p>}
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-[12px] font-semibold uppercase tracking-wider">Advertisements ({ads?.length ?? 0})</h2>
          {manage && !editing && <Button size="sm" onClick={() => setEditing('new')}>Add advertisement</Button>}
        </div>
        {editing && <WebAdForm ad={editing === 'new' ? null : editing} onCancel={() => setEditing(null)} onSave={async (body, id) => (await run(() => api(id ? `/web-ads/${id}` : '/web-ads', { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) }), id ? 'Advertisement updated.' : 'Advertisement added. It appears on the website within a minute.')) && setEditing(null)} />}
        <table className="mt-3 w-full border-collapse bg-paper text-[13px]">
          <thead><tr><th className={th}>Advertisement</th><th className={th}>Places</th><th className={th}>Languages · dates</th><th className={th}>Seen · clicks</th><th className={th}></th></tr></thead>
          <tbody>
            {ads?.map((a) => (
              <tr key={a.id} data-testid="web-ad-row">
                <td className={td}>
                  <div className="flex items-center gap-2">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {a.media.url && <img src={a.media.url} alt="" className="h-12 w-20 object-contain" />}
                    <div>
                      <div className="font-semibold">{a.title}</div>
                      {a.live ? <Badge tone="success">On the website</Badge> : a.isActive ? <Badge tone="warning">Scheduled / ended</Badge> : <Badge tone="neutral">Paused</Badge>}
                    </div>
                  </div>
                </td>
                <td className={td}>{a.slots.map(slotLabel).join(' · ')}</td>
                <td className={td}>{a.languages.map((l) => (l === 'hi' ? 'Hindi' : 'English')).join(' + ')}<br /><span className="text-ink-2">{a.startAt ? fmtDate(a.startAt) : 'now'} – {a.endAt ? fmtDate(a.endAt) : 'no end'}</span></td>
                <td className={td}>{a.views} · {a.clicks}<br /><a href={`/advertisements/${a.id}/report`} className="text-[12px] text-navy underline" data-testid="ad-report-link">Results report</a></td>
                <td className={td}>
                  {manage && (
                    <div className="flex flex-wrap gap-1">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(a)}>Edit</Button>
                      <Button size="sm" variant="ghost" onClick={() => void run(() => api(`/web-ads/${a.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !a.isActive }) }), a.isActive ? 'Paused.' : 'Switched on.')}>{a.isActive ? 'Pause' : 'Switch on'}</Button>
                      <Button size="sm" variant="ghost" onClick={() => window.confirm(`Remove “${a.title}” from the website?`) && void run(() => api(`/web-ads/${a.id}`, { method: 'DELETE' }), 'Removed.')}>Remove</Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {ads && ads.length === 0 && <p className="mt-3 text-ink-2">No advertisements yet. The website shows no ad spaces until you add one.</p>}
      </section>
    </div>
  );
}

function WebAdForm({ ad, onCancel, onSave }: { ad: WebAd | null; onCancel: () => void; onSave: (body: Record<string, unknown>, id?: string) => Promise<unknown> }) {
  const [media, setMedia] = useState<{ id: string; url: string | null } | null>(ad ? { id: ad.mediaId, url: ad.media.url } : null);
  const [picking, setPicking] = useState(false);
  const [slots, setSlots] = useState<string[]>(ad?.slots ?? []);
  const [langs, setLangs] = useState<string[]>(ad?.languages ?? ['en', 'hi']);
  const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  return (
    <form
      className="grid gap-3 border border-border bg-warm p-4 text-[13px]"
      data-testid="web-ad-form"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const date = (k: string) => (f.get(k) ? new Date(`${String(f.get(k))}:00+05:30`).toISOString() : null);
        void onSave({ title: f.get('title'), mediaId: media?.id, clickUrl: String(f.get('clickUrl') ?? '') || null, slots, languages: langs, startAt: date('startAt'), endAt: date('endAt') }, ad?.id);
      }}
    >
      <Field label="Advertiser / campaign" name="title" required minLength={2} defaultValue={ad?.title} />
      <div>
        <span className="font-medium">Advertisement image</span>
        <div className="mt-1 flex items-center gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {media?.url && <img src={media.url} alt="" className="h-16 w-28 border border-border object-contain" />}
          <Button size="sm" type="button" variant="secondary" onClick={() => setPicking(true)}>{media ? 'Change image' : 'Choose or upload image'}</Button>
        </div>
      </div>
      <Field label="Link when clicked (optional)" name="clickUrl" type="url" placeholder="https://" defaultValue={ad?.clickUrl ?? ''} />
      <fieldset>
        <legend className="font-medium">Where on the website (one or more)</legend>
        <div className="mt-1 grid gap-1 md:grid-cols-2">
          {WEB_AD_SLOTS.map((s) => (
            <label key={s.key} className="flex items-start gap-2"><input type="checkbox" checked={slots.includes(s.key)} onChange={() => setSlots(toggle(slots, s.key))} className="mt-0.5" /><span>{s.label}<span className="block text-[11.5px] text-ink-2">{s.hint}</span></span></label>
          ))}
        </div>
      </fieldset>
      <fieldset className="flex gap-4">
        <legend className="font-medium">Website language</legend>
        {(['en', 'hi'] as const).map((l) => <label key={l} className="flex items-center gap-1"><input type="checkbox" checked={langs.includes(l)} onChange={() => setLangs(toggle(langs, l))} /> {l === 'en' ? 'English' : 'Hindi'}</label>)}
      </fieldset>
      <div className="flex flex-wrap gap-3">
        <Field label="Start (optional, India time)" name="startAt" type="datetime-local" defaultValue={toLocal(ad?.startAt ?? null)} />
        <Field label="End (optional)" name="endAt" type="datetime-local" defaultValue={toLocal(ad?.endAt ?? null)} />
      </div>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!media || !slots.length || !langs.length}>{ad ? 'Save' : 'Add advertisement'}</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
      <MediaPicker open={picking} onClose={() => setPicking(false)} onPick={(m: MediaItem) => { setPicking(false); setMedia({ id: m.id, url: m.urls.thumb ?? m.urls.web }); }} />
    </form>
  );
}

function NewspaperAds({ manage }: { manage: boolean }) {
  const { data: issues } = useApi<{ items: Issue[] } | Issue[]>('/newspapers');
  const list = (Array.isArray(issues) ? issues : issues?.items ?? []).filter((i) => !['PUBLISHED', 'ARCHIVED', 'REJECTED'].includes(i.status));
  const [issueId, setIssueId] = useState<string>('');
  const id = issueId || list[0]?.id || '';
  const { data: z, reload } = useApi<Zones>(id ? `/newspapers/${id}/print-ads` : null);
  const [placing, setPlacing] = useState<{ blockId: string; advertiser: string } | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  return (
    <div className="space-y-4" data-testid="newspaper-ads">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {list.length === 0 ? (
        <p className="text-ink-2">No newspaper issue is being prepared. Create one under Issues & Designer; its ad spaces appear here.</p>
      ) : (
        <>
          <label className="flex items-center gap-2 text-[13px]">Issue
            <select className="h-9 border border-border px-2" value={id} onChange={(e) => setIssueId(e.target.value)}>
              {list.map((i) => <option key={i.id} value={i.id}>{fmtDate(i.issueDate)} · {i.edition?.name ?? ''} · {i.language === 'hi' ? 'Hindi' : 'English'} · {i.status.replace(/_/g, ' ').toLowerCase()}</option>)}
            </select>
          </label>
          <table className="w-full border-collapse bg-paper text-[13px]">
            <thead><tr><th className={th}>Page</th><th className={th}>Ad space</th><th className={th}>Size</th><th className={th}>Now</th><th className={th}></th></tr></thead>
            <tbody>
              {z?.zones.filter((x) => !x.hidden).map((x) => (
                <tr key={x.id} data-testid="ad-space">
                  <td className={td}><Link className="text-navy underline" href={`/issues/${id}/pages/${x.pageNumber}`}>Page {x.pageNumber}</Link></td>
                  <td className={td}>{x.name}{x.placement ? ` · ${x.placement}` : ''}</td>
                  <td className={td}>{x.widthMm.toFixed(0)} × {x.heightMm.toFixed(0)} mm</td>
                  <td className={td}>{x.bookingId ? <Badge tone="navy">Booked ad</Badge> : x.filled ? <Badge tone="success">{x.advertiser ?? 'Advertisement'}</Badge> : <Badge tone="neutral">House ad (“Advertise here”)</Badge>}</td>
                  <td className={td}>
                    {manage && !x.bookingId && (
                      <div className="flex gap-1">
                        <Button size="sm" variant="secondary" onClick={() => setPlacing({ blockId: x.id, advertiser: x.advertiser ?? '' })}>{x.filled ? 'Change' : 'Put an ad here'}</Button>
                        {x.filled && <Button size="sm" variant="ghost" onClick={() => void api(`/newspapers/${id}/print-ads/unplace`, { method: 'POST', body: JSON.stringify({ blockId: x.id }) }).then(() => { setMsg({ tone: 'success', text: 'Removed; the space prints the house ad.' }); void reload(); }).catch((e) => setMsg({ tone: 'error', text: errorMessage(e) }))}>Remove</Button>}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {z && z.zones.length === 0 && <p className="text-ink-2">This issue’s design has no ad spaces. Add one on a page in the designer (+ Advertisement).</p>}
          {placing && (
            <div className="flex flex-wrap items-end gap-2 border border-border bg-warm p-3 text-[13px]">
              <Field label="Advertiser" value={placing.advertiser} onChange={(e) => setPlacing({ ...placing, advertiser: e.target.value })} />
              <PlaceButton onPick={async (m) => {
                try {
                  await api(`/newspapers/${id}/own-ads/place`, { method: 'POST', body: JSON.stringify({ blockId: placing.blockId, mediaId: m.id, advertiser: placing.advertiser || 'Advertisement' }) });
                  setPlacing(null);
                  setMsg({ tone: 'success', text: 'Advertisement placed in the newspaper.' });
                  void reload();
                } catch (e) {
                  setMsg({ tone: 'error', text: errorMessage(e) });
                }
              }} disabled={placing.advertiser.trim().length < 2} />
              <Button size="sm" variant="ghost" onClick={() => setPlacing(null)}>Cancel</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PlaceButton({ onPick, disabled }: { onPick: (m: MediaItem) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" disabled={disabled} onClick={() => setOpen(true)}>Choose the ad image</Button>
      <MediaPicker open={open} onClose={() => setOpen(false)} onPick={(m) => { setOpen(false); onPick(m); }} />
    </>
  );
}
