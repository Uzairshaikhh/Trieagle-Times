'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { Button } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';
import { textCss } from '@trieagle/layout-engine';
import type { VariantSpec } from '@trieagle/template-schema';
import { cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice } from '@/components/Kit';
import { TemplateWireframe } from '@/components/TemplateWireframe';
import { useAuth } from '@/lib/auth-context';
import { useApi } from '@/lib/use-api';
import { CATEGORY_LABEL, TEMPLATE_STATUS } from '@/lib/templates';

interface Detail {
  id: string;
  familyKey: string;
  name: string;
  category: string;
  description: string;
  styleTags: string[];
  usedBy: number;
  status: string;
  isSystem: boolean;
  createdAt: string;
  createdBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  clonedFrom: { id: string; name: string; familyKey: string } | null;
  versions: { id: string; language: 'en' | 'hi'; version: number; isCurrent: boolean; reviewStatus: string; changeNote: string | null; createdAt: string; createdBy: string | null; spec: VariantSpec & { identity?: Record<string, string> } }[];
  references: { id: string; title: string; pageIndex: number | null; language: string | null; url: string | null }[];
  editions: { id: string; name: string }[];
  designUploads: { id: string; name: string; status: string; version: number }[];
}
interface Edition { id: string; name: string }

const ROLE: Record<string, string> = { FRONT: 'Front', NATIONAL_STATE: 'National & State', CITY_REGIONAL: 'City & Region', BACK: 'Back', INSIDE: 'Inside' };
const SAMPLE = {
  en: { headlineLead: 'Monsoon session opens with a busy agenda', headline: 'City water board approves new pipeline', kicker: 'National', bodyText: 'Body text sample: the quick setting of a column shows colour, rhythm and how the face sits on the page at reading size.', caption: 'Caption sample: photograph credit and place line.' },
  hi: { headlineLead: 'व्यस्त कार्यसूची के साथ मानसून सत्र शुरू', headline: 'जल बोर्ड ने नई पाइपलाइन को मंज़ूरी दी', kicker: 'देश', bodyText: 'मुख्य पाठ का नमूना: स्तंभ में अक्षरों का रंग, लय और पढ़ने के आकार पर फ़ॉन्ट का संतुलन दिखता है।', caption: 'कैप्शन का नमूना: फ़ोटो क्रेडिट और स्थान।' },
};

export default function TemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useAuth();
  const router = useRouter();
  const { data, error, reload } = useApi<Detail>(`/template-library/${id}`);
  const { data: editions } = useApi<Edition[]>(can('templates.update') ? '/editions' : null);
  const [lang, setLang] = useState<'en' | 'hi'>('en');
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (error) return <Notice>{error}</Notice>;
  if (!data) return null;
  const v = data.versions.find((x) => x.language === lang && x.isCurrent) ?? data.versions.find((x) => x.isCurrent) ?? data.versions[0]!;
  const spec = v.spec;
  const pendingVersions = data.versions.filter((x) => x.reviewStatus === 'PENDING');
  const st = TEMPLATE_STATUS[data.status];
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fn();
      setMsg({ tone: 'success', text: ok });
      await reload();
      return r;
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <PageHeader
        kicker={`${data.familyKey} · ${CATEGORY_LABEL[data.category] ?? data.category}`}
        title={data.name}
        description={data.description}
        actions={
          <div className="flex flex-wrap gap-2">
            {can('issues.create') && data.status === 'ACTIVE' && (
              <Link href={`/issues?template=${data.id}`} className="bg-navy-solid px-4 py-2 text-[14px] font-medium text-white hover:bg-brand-navy">
                New issue with this design
              </Link>
            )}
            {can('templates.create') && (
              <Button variant="secondary" disabled={busy} onClick={async () => {
                const r = (await act(() => api<{ id: string }>(`/template-library/${id}/duplicate`, { method: 'POST', body: JSON.stringify({}) }), 'Duplicated')) as { id: string } | undefined;
                if (r?.id) router.push(`/templates/${r.id}`);
              }}>
                Duplicate
              </Button>
            )}
          </div>
        }
      />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <section aria-label="Status" className="mb-6 border border-border bg-warm p-4 text-[13.5px]">
        <div className="flex flex-wrap items-center gap-3">
          {st && <span className={`border px-2 py-0.5 text-[12px] font-semibold ${st.tone}`}>{st.label}</span>}
          <span className="text-ink-2">
            {data.isSystem ? 'Shipped with the platform' : `Created by ${data.createdBy ?? '—'} on ${new Date(data.createdAt).toLocaleDateString('en-IN')}`}
            {data.clonedFrom && <> · based on <Link className="underline" href={`/templates/${data.clonedFrom.id}`}>{data.clonedFrom.familyKey}</Link></>}
            {data.designUploads[0] && <> · rebuilt from the upload <Link className="underline" href={`/design-library/${data.designUploads[0].id}`}>{data.designUploads[0].name} (v{data.designUploads[0].version})</Link></>}
          </span>
        </div>
        {data.reviewedBy && <p className="mt-2 text-ink-2">Last decision by {data.reviewedBy}{data.reviewedAt ? ` on ${new Date(data.reviewedAt).toLocaleString('en-IN')}` : ''}{data.reviewNote ? ` — “${data.reviewNote}”` : ''}</p>}
        {pendingVersions.length > 0 && <p className="mt-2 font-semibold text-gold-ink">A change to this approved design is waiting for approval ({pendingVersions.map((x) => `${x.language.toUpperCase()} v${x.version}`).join(', ')}). Issues keep using the approved version until then.</p>}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {!data.isSystem && ['DRAFT', 'REJECTED'].includes(data.status) && can('templates.update') && (
            <Button disabled={busy} onClick={() => act(() => api(`/template-library/${id}/submit`, { method: 'POST' }), 'Submitted to the Super Admin for approval')}>Submit for approval</Button>
          )}
          {can('templates.approve') && (data.status === 'PENDING_APPROVAL' || pendingVersions.length > 0) && (
            <>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required to reject)" aria-label="Review note" className="h-9 w-72 border border-border px-3" />
              <Button disabled={busy} onClick={() => act(() => api(`/template-library/${id}/review`, { method: 'POST', body: JSON.stringify({ decision: 'APPROVE', note: note || undefined }) }), 'Approved — the design can now be used for issues')}>Approve design</Button>
              <Button variant="secondary" disabled={busy} onClick={() => act(() => api(`/template-library/${id}/review`, { method: 'POST', body: JSON.stringify({ decision: 'REJECT', note }) }), 'Not approved')}>Reject</Button>
            </>
          )}
          {data.status !== 'ARCHIVED' && data.status !== 'PENDING_APPROVAL' && can('templates.archive') && !data.isSystem && (
            <Button variant="secondary" disabled={busy} onClick={() => act(() => api(`/template-library/${id}/status`, { method: 'POST', body: JSON.stringify({ status: 'ARCHIVED' }) }), 'Archived')}>Archive</Button>
          )}
          {data.status === 'ARCHIVED' && can('templates.approve') && (
            <Button variant="secondary" disabled={busy} onClick={() => act(() => api(`/template-library/${id}/status`, { method: 'POST', body: JSON.stringify({ status: 'ACTIVE' }) }), 'Available again')}>Reactivate</Button>
          )}
        </div>
        {can('templates.update') && editions && (
          <details className="mt-3">
            <summary className="cursor-pointer font-semibold">Editions this design is offered for: {data.editions.length ? data.editions.map((e) => e.name).join(', ') : 'all editions'}</summary>
            <form
              className="mt-2 flex flex-wrap gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const ids = new FormData(e.currentTarget).getAll('ed') as string[];
                void act(() => api(`/template-library/${id}/editions`, { method: 'PUT', body: JSON.stringify({ editionIds: ids }) }), 'Editions saved');
              }}
            >
              {editions.map((e) => (
                <label key={e.id} className="flex items-center gap-1">
                  <input type="checkbox" name="ed" value={e.id} defaultChecked={data.editions.some((x) => x.id === e.id)} /> {e.name}
                </label>
              ))}
              <Button type="submit" variant="secondary" disabled={busy}>Save editions</Button>
            </form>
          </details>
        )}
      </section>
      <div className="mb-5 flex items-center gap-4 text-[13px]">
        <div className="flex border border-border" role="group" aria-label="Language variant">
          {data.versions.filter((x) => x.isCurrent).map((x) => (
            <button key={x.language} onClick={() => setLang(x.language)} aria-pressed={lang === x.language} className={cx('px-3 py-2', lang === x.language ? 'bg-navy-solid text-white' : 'hover:bg-warm')}>
              {x.language === 'en' ? 'English' : 'हिन्दी'} v{x.version}
            </button>
          ))}
        </div>
        <span className="text-ink-2">Used by {data.usedBy} issue{data.usedBy === 1 ? '' : 's'} · {data.styleTags.join(' · ')}</span>
      </div>
      <h2 className="mb-3 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Editable layout (frames you can fill and edit)</h2>
      <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
        {spec.pages.map((p, i) => (
          <figure key={i}>
            <TemplateWireframe variant={spec} page={p} width={280} />
            <figcaption className="mt-1 text-[13px] font-semibold">
              {i + 1}. {ROLE[p.role] ?? p.role} · {p.grid.columns} columns
            </figcaption>
          </figure>
        ))}
      </div>
      {data.references.length > 0 && (
        <section className="mt-10" aria-labelledby="refs">
          <h2 id="refs" className="mb-1 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Original reference artwork (kept unchanged — not editable)</h2>
          <p className="mb-3 text-[13px] text-ink-2">These are the pages of the uploaded original. The editable layout above was rebuilt from them; the designer can show them as a faint reference layer, which never prints.</p>
          <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
            {data.references.map((r) => (
              <figure key={r.id}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {r.url && <img src={r.url} alt={r.title} className="w-full border border-border" />}
                <figcaption className="mt-1 text-[12.5px]">{r.title}{r.language ? ` · ${r.language === 'hi' ? 'Hindi' : 'English'}` : ''}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
      <section className="mt-10">
        <h2 className="mb-3 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Version history</h2>
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="text-left text-ink-2"><th className="py-1">Language</th><th>Version</th><th>Status</th><th>Change</th><th>By</th><th>Date</th></tr>
          </thead>
          <tbody>
            {data.versions.map((x) => (
              <tr key={x.id} className="border-t border-border">
                <td className="py-1">{x.language.toUpperCase()}</td>
                <td>v{x.version}{x.isCurrent ? ' (current)' : ''}</td>
                <td>{x.reviewStatus === 'PENDING' ? 'Awaiting approval' : x.reviewStatus === 'REJECTED' ? 'Not approved' : 'Approved'}</td>
                <td>{x.changeNote ?? '—'}</td>
                <td>{x.createdBy ?? (data.isSystem ? 'Library' : '—')}</td>
                <td>{new Date(x.createdAt).toLocaleDateString('en-IN')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="mt-10 grid gap-10 lg:grid-cols-2">
        <section>
          <h2 className="mb-3 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Typography ({lang === 'en' ? 'English' : 'Hindi'})</h2>
          <div className="tt-print-scope space-y-4 bg-paper p-4" lang={lang}>
            {Object.keys(spec.typography).slice(0, 10).map((k) => {
              const s = spec.typography[k];
              if (!s) return null;
              return (
                <div key={k}>
                  <p className="font-mono text-[11px] text-ink-2">
                    {k} · {s.fontFamily} {s.fontWeight} · {s.fontSizePt}/{s.leadingPt} pt{s.fit ? ` · fits ${s.fit.minSizePt}–${s.fit.maxSizePt}` : ''}
                  </p>
                  <p style={{ ...(textCss({ ...s, fontSizePt: Math.min(s.fontSizePt, 40), leadingPt: Math.min(s.leadingPt, 44) }, lang, spec.palette) as React.CSSProperties), ...(s.color === 'paper' ? { background: '#2459A8' } : {}) }}>{k.startsWith('body') ? SAMPLE[lang].bodyText : k.startsWith('caption') ? SAMPLE[lang].caption : k.startsWith('kicker') || k.startsWith('dateline') || k.startsWith('folio') ? SAMPLE[lang].kicker : SAMPLE[lang].headline}</p>
                </div>
              );
            })}
          </div>
        </section>
        <section>
          <h2 className="mb-3 border-b border-ink pb-1 text-[12px] font-semibold uppercase tracking-wider">Palette</h2>
          <ul className="flex flex-wrap gap-3">
            {Object.entries(spec.palette).map(([k, c]) => (
              <li key={k} className="text-center text-[11.5px]">
                <span className="tt-swatch block h-12 w-16 border border-border" style={{ background: c }} />
                {k}
                <span className="block font-mono text-ink-2">{c}</span>
              </li>
            ))}
          </ul>
          {spec.identity && (
            <dl className="mt-6 space-y-2 text-[13px]">
              {Object.entries(spec.identity).map(([k, val]) => (
                <div key={k}>
                  <dt className="font-semibold">{k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase())}</dt>
                  <dd className="text-ink-2">{val}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      </div>
    </>
  );
}
