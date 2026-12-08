'use client';

import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Select, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDate, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { inr } from '@/lib/money';
import { DeleteButton } from '@/components/DeleteButton';

interface Card { id: string; name: string; adType: string; colorMode: string; ratePerColumnCm: string | null; flatRate: string | null; gstRatePercent: string; effectiveFrom: string; effectiveTo: string | null; isActive: boolean; publication: { name: string }; edition: { name: string } | null }
interface Pub { id: string; name: string; editions: { id: string; name: string }[] }
const TYPES = ['FRONT_PAGE', 'BACK_PAGE', 'INSIDE_DISPLAY', 'CLASSIFIED', 'BUSINESS', 'SPONSORED_CONTENT', 'WEBSITE_BANNER', 'SPECIAL_EDITION'];

export default function RateCardsPage() {
  const { can } = useAuth();
  const { data, reload } = useApi<Card[]>('/ad-rate-cards?all=true');
  const { data: pubs } = useApi<Pub[]>('/publications');
  const [open, setOpen] = useState(false);
  const [pub, setPub] = useState('');
  const [mode, setMode] = useState<'cm' | 'flat'>('cm');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api('/ad-rate-cards', {
        method: 'POST',
        body: JSON.stringify({
          name: f.get('name'),
          publicationId: f.get('publicationId'),
          editionId: f.get('editionId') || null,
          adType: f.get('adType'),
          colorMode: f.get('colorMode'),
          ratePerColumnCm: mode === 'cm' ? f.get('rate') : null,
          flatRate: mode === 'flat' ? f.get('rate') : null,
          gstRatePercent: Number(f.get('gstRatePercent')),
          effectiveFrom: f.get('effectiveFrom'),
          effectiveTo: f.get('effectiveTo') || null,
        }),
      });
      setOpen(false);
      setMsg({ tone: 'success', text: 'Rate card created.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }
  const retire = async (c: Card) => {
    if (!window.confirm(`Retire “${c.name}”? Existing bookings keep their price; new bookings can no longer use it.`)) return;
    await api(`/ad-rate-cards/${c.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: false, effectiveTo: new Date().toISOString().slice(0, 10) }) });
    await reload();
  };

  return (
    <>
      <PageHeader kicker="Commercial" title="Rate cards" description="Published prices. To change a price, retire the card and create a new one — bookings keep the price they were sold at." actions={can('ad_bookings.update') && <Button onClick={() => setOpen(true)}>New rate card</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <table className="w-full border-collapse bg-paper">
        <thead><tr><th className={th}>Rate card</th><th className={th}>Applies to</th><th className={cx(th, 'text-right')}>Rate</th><th className={th}>GST</th><th className={th}>Valid</th><th className={th} /></tr></thead>
        <tbody>
          {data?.map((c) => (
            <tr key={c.id} className={cx(!c.isActive && 'text-ink-2')}>
              <td className={td}><span className="font-medium">{c.name}</span> {!c.isActive && <Badge tone="neutral">retired</Badge>}</td>
              <td className={td}>{c.publication.name}{c.edition ? ` · ${c.edition.name}` : ''}<p className="text-[12px] text-ink-2">{c.adType.replace(/_/g, ' ').toLowerCase()} · {c.colorMode === 'COLOUR' ? 'colour' : 'B/W'}</p></td>
              <td className={cx(td, 'text-right tabular-nums')}>{c.ratePerColumnCm ? `${inr(c.ratePerColumnCm)} / col-cm` : inr(c.flatRate)}</td>
              <td className={td}>{Number(c.gstRatePercent)}%</td>
              <td className={cx(td, 'whitespace-nowrap')}>{fmtDate(c.effectiveFrom)} – {c.effectiveTo ? fmtDate(c.effectiveTo) : 'open'}</td>
              <td className={cx(td, 'text-right')}>
                {c.isActive && can('ad_bookings.update') && <button className="text-[13px] text-danger hover:underline" onClick={() => void retire(c)}>Retire</button>}
                {can('ad_bookings.update') && <DeleteButton type="rate-card" id={c.id} name={c.name} warn="Bookings made with it keep their prices." onDeleted={() => void reload()} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data?.length === 0 && <p className="px-3 py-8 text-center text-[13px] text-ink-2">No rate cards yet.</p>}
      <Drawer open={open} title="New rate card" onClose={() => setOpen(false)}>
        <form onSubmit={save} className="space-y-4">
          <Field label="Name" name="name" required placeholder="Inside display — colour" />
          <Select label="Publication" name="publicationId" required value={pub} onChange={(e) => setPub(e.target.value)}>
            <option value="">Choose…</option>
            {pubs?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          <Select label="Edition (optional)" name="editionId">
            <option value="">All editions</option>
            {pubs?.find((p) => p.id === pub)?.editions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Ad type" name="adType" defaultValue="INSIDE_DISPLAY">{TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ').toLowerCase()}</option>)}</Select>
            <Select label="Colour" name="colorMode" defaultValue="COLOUR"><option value="COLOUR">Colour</option><option value="BLACK_WHITE">Black & white</option></Select>
          </div>
          <fieldset className="flex gap-4 text-[13px]">
            <legend className="mb-1 font-medium">Pricing</legend>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'cm'} onChange={() => setMode('cm')} /> Per column-centimetre</label>
            <label className="flex items-center gap-2"><input type="radio" checked={mode === 'flat'} onChange={() => setMode('flat')} /> Flat</label>
          </fieldset>
          <div className="grid grid-cols-2 gap-3">
            <Field label={mode === 'cm' ? 'Rate per col-cm (₹)' : 'Flat rate (₹)'} name="rate" required inputMode="decimal" pattern="\d+(\.\d{1,2})?" />
            <Field label="GST (%)" name="gstRatePercent" type="number" step="0.01" min={0} max={28} required />
            <Field label="Effective from" name="effectiveFrom" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} />
            <Field label="Until (optional)" name="effectiveTo" type="date" />
          </div>
          <Button type="submit">Create rate card</Button>
        </form>
      </Drawer>
    </>
  );
}
