'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button, Field } from '@trieagle/ui';
import { GRIEVANCE_CATEGORIES, GRIEVANCE_CATEGORY_LABEL, type GrievanceCategory, type LanguageCode } from '@trieagle/shared';

const L = {
  en: { name: 'Your name', email: 'Email', phone: 'Phone (optional)', subject: 'Subject', details: 'Details of your complaint or request', url: 'Link to the story concerned (optional)', consent: 'I agree that TRIEAGLE TIMES may use these details to handle and respond to my request.', type: 'Type of request', notice: 'We use your details only to handle this request and keep a record of how it was handled.', policy: 'Privacy Policy', send: 'Submit', sending: 'Sending…', done: 'Your grievance has been registered. Ticket number:', due: 'We will respond by', err: 'Something went wrong. Please try again.' },
  hi: { name: 'आपका नाम', email: 'ईमेल', phone: 'फ़ोन (वैकल्पिक)', subject: 'विषय', details: 'शिकायत या अनुरोध का विवरण', url: 'संबंधित ख़बर का लिंक (वैकल्पिक)', consent: 'मैं सहमत हूँ कि TRIEAGLE TIMES मेरे अनुरोध के निपटारे और उत्तर के लिए इन विवरणों का उपयोग कर सकता है।', type: 'अनुरोध का प्रकार', notice: 'हम आपके विवरण का उपयोग केवल इस अनुरोध के निपटारे और उसके रिकॉर्ड के लिए करते हैं।', policy: 'गोपनीयता नीति', send: 'भेजें', sending: 'भेजा जा रहा है…', done: 'आपकी शिकायत दर्ज हो गई है। टिकट संख्या:', due: 'हम इस तारीख़ तक उत्तर देंगे:', err: 'कुछ गलत हो गया। कृपया फिर प्रयास करें।' },
};

export function GrievanceForm({ lang, subject, relatedUrl, category = 'COMPLAINT', privacyHref }: { lang: LanguageCode; subject?: string; relatedUrl?: string; category?: GrievanceCategory; privacyHref?: string | null }) {
  const s = L[lang];
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ticket, setTicket] = useState<{ ticket: string; dueBy?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setReady(true), []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    try {
      const body = { category: f.category, name: f.name, email: f.email, phone: f.phone || undefined, subject: f.subject, details: f.details, relatedUrl: f.relatedUrl || undefined, consent: f.consent === 'on', website: f.website };
      const r = await fetch('/api/v1/public/grievances', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => null);
      if (!r.ok) setError(Array.isArray(j?.message) ? j.message.join(' ') : (j?.message ?? s.err));
      else setTicket({ ticket: j.ticket, dueBy: j.dueBy });
    } catch {
      setError(s.err);
    } finally {
      setBusy(false);
    }
  }
  if (ticket)
    return (
      <div role="status" className="border-l-[3px] border-success bg-warm px-5 py-4 text-[16px]">
        <p>
          {s.done} <strong className="font-mono">{ticket.ticket}</strong>
        </p>
        {ticket.dueBy && (
          <p className="mt-1 text-[14.5px] text-ink-2">
            {s.due} {new Date(ticket.dueBy).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })}
          </p>
        )}
      </div>
    );
  return (
    <form method="post" onSubmit={submit} className="space-y-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="g-category" className="text-[13px] font-medium">{s.type}</label>
        <select id="g-category" name="category" defaultValue={category} className="h-10 rounded-sm border border-border bg-paper px-2 text-[15px] focus:border-navy focus:outline-none" data-testid="grievance-category">
          {GRIEVANCE_CATEGORIES.map((c) => <option key={c} value={c}>{GRIEVANCE_CATEGORY_LABEL[c][lang]}</option>)}
        </select>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={s.name} name="name" required minLength={2} autoComplete="name" />
        <Field label={s.email} name="email" type="email" required autoComplete="email" />
        <Field label={s.phone} name="phone" type="tel" autoComplete="tel" />
        <Field label={s.subject} name="subject" required minLength={5} maxLength={200} defaultValue={subject} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="details" className="text-[13px] font-medium">{s.details}</label>
        <textarea id="details" name="details" required minLength={20} maxLength={5000} rows={6} className="rounded-sm border border-border bg-paper px-3 py-2 text-[15px] focus:border-navy focus:outline-none" />
      </div>
      <Field label={s.url} name="relatedUrl" type="url" placeholder="https://" defaultValue={relatedUrl} />
      <div aria-hidden="true" className="absolute -left-[10000px]"><input name="website" tabIndex={-1} autoComplete="off" /></div>
      <p className="text-[13px] text-ink-2">
        {s.notice}{privacyHref ? <> <a href={privacyHref} className="underline">{s.policy}</a>.</> : null}
      </p>
      <label className="flex items-start gap-3 text-[14px]"><input type="checkbox" name="consent" required className="mt-1" /> {s.consent}</label>
      {error && <p role="alert" className="text-[14px] text-danger">{error}</p>}
      <Button type="submit" disabled={busy || !ready}>{busy ? s.sending : s.send}</Button>
    </form>
  );
}
