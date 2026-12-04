'use client';

import { AiSettings } from '@/components/AiSettings';
import { SocialSettings } from '@/components/SocialSettings';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, ImprintLine } from '@trieagle/ui';
import { COMPLIANCE_DISCLAIMER } from '@trieagle/shared';
import { PageHeader } from '@/components/PageHeader';
import { Notice, TextArea } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';

interface Profile {
  id: string;
  mastheadTitle: string;
  tagline: string;
  sectionLabels: string[];
  registrationNumber: string | null;
  registrationStatement: string | null;
  registrationVerified: boolean;
  registrationVerifiedAt: string | null;
  ownerName: string | null;
  publisherName: string | null;
  printerName: string | null;
  printingPress: string | null;
  placeOfPrinting: string | null;
  placeOfPublication: string | null;
  editorName: string | null;
  publicationAddress: string | null;
  coverPrice: string | null;
  imprintTemplate: string | null;
  footerText: string | null;
  volumeNumber: number | null;
}
interface Pub {
  id: string;
  slug: string;
  name: string;
  language: 'en' | 'hi';
  frequency: string;
  profile: Profile;
}

const IMPRINT_FIELDS: [keyof Profile, string][] = [
  ['ownerName', 'Owner'],
  ['publisherName', 'Publisher'],
  ['printerName', 'Printer'],
  ['printingPress', 'Printing press'],
  ['placeOfPrinting', 'Place of printing'],
  ['placeOfPublication', 'Place of publication'],
  ['editorName', 'Editor'],
];

export default function SettingsPage() {
  const { can } = useAuth();
  const { data: pubs, reload } = useApi<Pub[]>('/settings/publications');
  const { data: policy, reload: reloadPolicy } = useApi<{ allowSelfApproval: boolean }>('/settings/editorial');
  const { data: careers, reload: reloadCareers } = useApi<{ retentionMonths: number }>(can('careers.read') ? '/careers/settings' : null);
  const { data: supplier, reload: reloadSupplier } = useApi<Record<string, string | number | null> | null>(can('settings.read') ? '/billing/supplier' : null);
  const [sel, setSel] = useState(0);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const canEdit = can('settings.update_publication');
  const pub = pubs?.[sel];
  const p = pub?.profile;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!pub) return;
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {};
    for (const k of ['mastheadTitle', 'tagline', 'registrationNumber', 'registrationStatement', 'publicationAddress', 'coverPrice', 'imprintTemplate', 'footerText', ...IMPRINT_FIELDS.map(([k]) => k)]) body[k] = f.get(k as string) ?? null;
    body['sectionLabels'] = String(f.get('sectionLabels') ?? '').split('\n').map((s) => s.trim()).filter(Boolean);
    const vol = String(f.get('volumeNumber') ?? '');
    body['volumeNumber'] = vol ? Number(vol) : null;
    try {
      const after = await api<Profile>(`/settings/publications/${pub.id}/profile`, { method: 'PATCH', body: JSON.stringify(body) });
      setMsg({ tone: 'success', text: after.registrationVerified || !p?.registrationVerified ? 'Saved.' : 'Saved. Registration details changed, so they must be verified again.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  async function verify() {
    if (!pub) return;
    const evidence = window.prompt('Where did you check these registration details? (e.g. "PRGI certificate dated 12-03-2026, original seen")');
    if (!evidence || evidence.trim().length < 5) return;
    try {
      await api(`/settings/publications/${pub.id}/verify-registration`, { method: 'POST', body: JSON.stringify({ evidence }) });
      setMsg({ tone: 'success', text: 'Registration details marked as verified. This is recorded in the audit log with your note.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  return (
    <>
      <PageHeader kicker="Governance" title="Settings" description="Masthead, registration and imprint particulars for each publication, and editorial policy." />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="mb-6 flex flex-wrap gap-2">
        {pubs?.map((x, i) => (
          <button key={x.id} onClick={() => setSel(i)} className={`border px-3 py-1.5 text-[13px] ${i === sel ? 'border-navy bg-navy-solid text-white' : 'border-border bg-paper'}`}>
            {x.name}
          </button>
        ))}
      </div>

      {pub && p && (
        <form key={pub.id} onSubmit={save} className="grid max-w-5xl gap-8 lg:grid-cols-2">
          <fieldset disabled={!canEdit} className="space-y-4" lang={pub.language}>
            <legend className="mb-2 font-serif text-[20px] font-semibold">Masthead</legend>
            <Field label="Publication title" name="mastheadTitle" defaultValue={p.mastheadTitle} required />
            <Field label="Tagline" name="tagline" defaultValue={p.tagline} required />
            <TextArea label="Section ear (one per line)" name="sectionLabels" defaultValue={p.sectionLabels.join('\n')} rows={6} />
            <Field label="Volume number" name="volumeNumber" type="number" min={1} defaultValue={p.volumeNumber ?? ''} />
            <Field label="Footer text" name="footerText" defaultValue={p.footerText ?? ''} />
          </fieldset>

          <fieldset disabled={!canEdit} className="space-y-4">
            <legend className="mb-2 flex items-center gap-2 font-serif text-[20px] font-semibold">
              Registration {p.registrationVerified ? <Badge tone="success">Verified</Badge> : <Badge tone="warning">Not verified</Badge>}
            </legend>
            <p className="text-[12.5px] text-ink-2">
              These details were supplied by the publisher. Confirm them against the registration certificate before they are printed. Editing them clears the verification.
            </p>
            <Field label="Registration number" name="registrationNumber" defaultValue={p.registrationNumber ?? ''} />
            <TextArea label="Registration statement" name="registrationStatement" defaultValue={p.registrationStatement ?? ''} hint="The supplied artwork names the RNI. Under the 2023 Act the authority is the Press Registrar General of India — confirm the wording with counsel." />
            {p.registrationVerified ? (
              <p className="text-[12.5px] text-success">Verified {fmtDateTime(p.registrationVerifiedAt)}.</p>
            ) : (
              canEdit && (
                <Button type="button" variant="secondary" size="sm" onClick={() => void verify()}>
                  I have checked these against the certificate
                </Button>
              )
            )}
          </fieldset>

          <fieldset disabled={!canEdit} className="space-y-4 lg:col-span-2">
            <legend className="mb-2 font-serif text-[20px] font-semibold">Imprint particulars</legend>
            <div className="grid gap-4 md:grid-cols-2">
              {IMPRINT_FIELDS.map(([k, label]) => (
                <Field key={k} label={label} name={k} defaultValue={(p[k] as string | null) ?? ''} />
              ))}
              <Field label="Publication address" name="publicationAddress" defaultValue={p.publicationAddress ?? ''} />
              <Field label="Cover price (shown in the masthead strip, e.g. ₹ 5/-)" name="coverPrice" defaultValue={p.coverPrice ?? ''} />
            </div>
            <TextArea
              label="Imprint wording"
              name="imprintTemplate"
              defaultValue={p.imprintTemplate ?? ''}
              hint="Legal-approved wording with placeholders such as {{printerName}}, {{placeOfPrinting}}, {{publisherName}}, {{editorName}}. The platform does not supply statutory wording."
              rows={4}
            />
            <div>
              <p className="mb-1.5 text-[13px] font-medium">Preview</p>
              <ImprintLine particulars={p} language={pub.language} mode="preview" />
              <ImprintLine particulars={p} language={pub.language} />
            </div>
            <p className="border-l-[3px] border-gold bg-paper px-3 py-2 text-[12.5px]">{COMPLIANCE_DISCLAIMER}</p>
          </fieldset>
          {canEdit && (
            <div className="lg:col-span-2">
              <Button type="submit">Save {pub.name}</Button>
            </div>
          )}
        </form>
      )}

      <SocialSettings canEdit={can('settings.update_system')} />
      <AiSettings canEdit={can('settings.update_system')} />
      <section className="mt-12 max-w-3xl border-t-2 border-ink pt-5">
        <h2 className="font-serif text-[20px] font-semibold">Editorial policy</h2>
        <label className="mt-3 flex items-start gap-3 text-[14px]">
          <input
            type="checkbox"
            className="mt-1"
            checked={Boolean(policy?.allowSelfApproval)}
            disabled={!can('settings.update_system') || !policy}
            onChange={async (e) => {
              try {
                await api('/settings/editorial', { method: 'PUT', body: JSON.stringify({ allowSelfApproval: e.target.checked }) });
                await reloadPolicy();
              } catch (err) {
                setMsg({ tone: 'error', text: errorMessage(err) });
              }
            }}
          />
          <span>
            Allow editors to approve and publish their own stories
            <span className="block text-[12.5px] text-ink-2">Off by default: a second editor must approve anything an editor writes (separation of duties).</span>
          </span>
        </label>
      </section>

      {can('settings.read') && (
        <section className="mt-10 max-w-3xl border-t-2 border-ink pt-5">
          <h2 className="font-serif text-[20px] font-semibold">Billing identity (GST invoices)</h2>
          <p className="mt-1 text-[13px] text-ink-2">Printed on every tax invoice and frozen into each invoice when it is issued. Confirm the SAC code and GST rate with your tax adviser.</p>
          <form
            key={JSON.stringify(supplier)}
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              try {
                await api('/billing/supplier', {
                  method: 'PUT',
                  body: JSON.stringify({ legalName: f.get('legalName'), gstin: f.get('gstin'), pan: f.get('pan') || null, address: f.get('address'), sacCode: f.get('sacCode'), defaultGstRatePercent: Number(f.get('defaultGstRatePercent')), paymentTermsDays: Number(f.get('paymentTermsDays')), bankDetails: f.get('bankDetails') || null, invoiceFooter: f.get('invoiceFooter') || null }),
                });
                await reloadSupplier();
                setMsg({ tone: 'success', text: 'Billing identity saved.' });
              } catch (err) {
                setMsg({ tone: 'error', text: errorMessage(err) });
              }
            }}
          >
            <fieldset disabled={!can('settings.update_system')} className="contents">
              <Field label="Legal name" name="legalName" defaultValue={String(supplier?.legalName ?? '')} required className="sm:col-span-2" />
              <Field label="GSTIN" name="gstin" defaultValue={String(supplier?.gstin ?? '')} required maxLength={15} />
              <Field label="PAN" name="pan" defaultValue={String(supplier?.pan ?? '')} maxLength={10} />
              <TextArea label="Registered address" name="address" defaultValue={String(supplier?.address ?? '')} required className="sm:col-span-2" />
              <Field label="SAC code for advertising" name="sacCode" defaultValue={String(supplier?.sacCode ?? '')} required />
              <Field label="Default GST rate (%)" name="defaultGstRatePercent" type="number" step="0.01" min={0} max={28} defaultValue={supplier?.defaultGstRatePercent ?? ''} required />
              <Field label="Payment terms (days)" name="paymentTermsDays" type="number" min={0} max={180} defaultValue={supplier?.paymentTermsDays ?? 15} required />
              <TextArea label="Bank details (printed on invoices)" name="bankDetails" defaultValue={String(supplier?.bankDetails ?? '')} className="sm:col-span-2" />
              <TextArea label="Invoice footer" name="invoiceFooter" defaultValue={String(supplier?.invoiceFooter ?? '')} className="sm:col-span-2" />
              {can('settings.update_system') && (
                <div className="sm:col-span-2">
                  <Button type="submit" variant="secondary">Save billing identity</Button>
                </div>
              )}
            </fieldset>
          </form>
        </section>
      )}

      {careers && (
        <section className="mt-10 max-w-3xl border-t-2 border-ink pt-5">
          <h2 className="font-serif text-[20px] font-semibold">Applicant data retention</h2>
          <p className="mt-1 text-[13px] text-ink-2">
            Job applications and resumes are deleted automatically this many months after they are received (except applicants still shortlisted, interviewing or offered). Applies to new applications. Confirm the period with your legal adviser.
          </p>
          <form
            className="mt-3 flex items-end gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const months = Number(new FormData(e.currentTarget).get('retentionMonths'));
              try {
                await api('/careers/settings', { method: 'PUT', body: JSON.stringify({ retentionMonths: months }) });
                await reloadCareers();
                setMsg({ tone: 'success', text: `Applications will be kept for ${months} months.` });
              } catch (err) {
                setMsg({ tone: 'error', text: errorMessage(err) });
              }
            }}
          >
            <Field label="Months" name="retentionMonths" type="number" min={1} max={36} defaultValue={careers.retentionMonths} disabled={!can('settings.update_system')} className="w-32" />
            {can('settings.update_system') && (
              <Button type="submit" variant="secondary">
                Save
              </Button>
            )}
          </form>
        </section>
      )}
    </>
  );
}
