'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button, Field } from '@trieagle/ui';
import type { LanguageCode } from '@trieagle/shared';

const L = {
  en: { name: 'Your name', email: 'Email', phone: 'Phone (optional)', subject: 'Subject', details: 'Details of your complaint or request', url: 'Link to the story concerned (optional)', consent: 'I agree that Trieagle Times may use these details to respond to my complaint.', send: 'Submit', sending: 'Sending…', done: 'Your grievance has been registered. Ticket number:', due: 'We will respond by', err: 'Something went wrong. Please try again.' },
  hi: { name: 'आपका नाम', email: 'ईमेल', phone: 'फ़ोन (वैकल्पिक)', subject: 'विषय', details: 'शिकायत या अनुरोध का विवरण', url: 'संबंधित ख़बर का लिंक (वैकल्पिक)', consent: 'मैं सहमत हूँ कि Trieagle Times मेरी शिकायत का उत्तर देने के लिए इन विवरणों का उपयोग कर सकता है।', send: 'भेजें', sending: 'भेजा जा रहा है…', done: 'आपकी शिकायत दर्ज हो गई है। टिकट संख्या:', due: 'हम इस तारीख़ तक उत्तर देंगे:', err: 'कुछ गलत हो गया। कृपया फिर प्रयास करें।' },
};

export function GrievanceForm({ lang, subject, relatedUrl }: { lang: LanguageCode; subject?: string; relatedUrl?: string }) {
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
      const body = { name: f.name, email: f.email, phone: f.phone || undefined, subject: f.subject, details: f.details, relatedUrl: f.relatedUrl || undefined, consent: f.consent === 'on', website: f.website };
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
      <label className="flex items-start gap-3 text-[14px]"><input type="checkbox" name="consent" required className="mt-1" /> {s.consent}</label>
      {error && <p role="alert" className="text-[14px] text-danger">{error}</p>}
      <Button type="submit" disabled={busy || !ready}>{busy ? s.sending : s.send}</Button>
    </form>
  );
}
