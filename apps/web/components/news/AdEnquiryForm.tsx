'use client';

import { useState, type FormEvent } from 'react';

const L = {
  en: {
    name: 'Your name', company: 'Company or brand (optional)', email: 'Email', phone: 'Phone (optional)', interest: 'Where do you want to advertise?',
    website: 'Website', newspaper: 'Printed newspaper / e-paper', both: 'Both', editions: 'Editions or cities (optional)', budget: 'Approximate budget (optional)',
    message: 'Tell us about your campaign (dates, size, audience)', consent: 'I agree that TRIEAGLE TIMES may use these details to reply to my enquiry.', notice: 'We use your details only to respond to this enquiry and, if you advertise with us, to manage your booking.', policy: 'Privacy Policy',
    send: 'Send enquiry', sending: 'Sending…', done: 'Thank you. Our advertising team will contact you soon. Your reference number:', err: 'Something went wrong. Please try again.', limit: 'Too many enquiries from your connection. Please try again later.',
  },
  hi: {
    name: 'आपका नाम', company: 'कंपनी या ब्रांड (वैकल्पिक)', email: 'ईमेल', phone: 'फ़ोन (वैकल्पिक)', interest: 'आप कहाँ विज्ञापन देना चाहते हैं?',
    website: 'वेबसाइट', newspaper: 'छपा अख़बार / ई-पेपर', both: 'दोनों', editions: 'संस्करण या शहर (वैकल्पिक)', budget: 'अनुमानित बजट (वैकल्पिक)',
    message: 'अपने अभियान के बारे में बताएँ (तारीख़ें, आकार, पाठक)', consent: 'मैं सहमत हूँ कि TRIEAGLE TIMES मेरी पूछताछ का उत्तर देने के लिए इन विवरणों का उपयोग कर सकता है।', notice: 'हम आपके विवरण का उपयोग केवल इस पूछताछ के उत्तर और, विज्ञापन देने पर, आपकी बुकिंग के प्रबंधन के लिए करते हैं।', policy: 'गोपनीयता नीति',
    send: 'पूछताछ भेजें', sending: 'भेजा जा रहा है…', done: 'धन्यवाद। हमारी विज्ञापन टीम जल्द ही आपसे संपर्क करेगी। आपका संदर्भ नंबर:', err: 'कुछ गलत हो गया। कृपया फिर प्रयास करें।', limit: 'बहुत अधिक पूछताछ। कृपया बाद में प्रयास करें।',
  },
};
const input = 'w-full rounded-sm border border-border bg-paper px-3 py-2 text-[15px] focus:border-navy focus:outline-none';

/** "Advertise with us" enquiry. It reaches the newsroom's Ad enquiries page and notifies the ad team. */
export function AdEnquiryForm({ lang, privacyHref }: { lang: 'en' | 'hi'; privacyHref?: string | null }) {
  const s = L[lang];
  const [busy, setBusy] = useState(false);
  const [ref, setRef] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setErr(null);
    const body = { name: f.name, company: f.company || undefined, email: f.email, phone: f.phone || undefined, interest: f.interest, editions: f.editions || undefined, budget: f.budget || undefined, message: f.message, language: lang, consent: f.consent === 'on', website: f.website };
    const r = await fetch('/api/v1/public/ad-enquiries', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const j = await r?.json().catch(() => null);
    if (r?.ok) setRef(j?.reference ?? '—');
    else setErr(r?.status === 429 ? s.limit : Array.isArray(j?.message) ? j.message.join(' ') : (j?.message ?? s.err));
    setBusy(false);
  }
  if (ref)
    return (
      <p role="status" className="border-l-[3px] border-success bg-warm px-5 py-4 text-[16px]" data-testid="enquiry-done">
        {s.done} <strong className="font-mono">{ref}</strong>
      </p>
    );
  const field = (id: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`ae-${id}`} className="text-[13px] font-medium">{label}</label>
      <input id={`ae-${id}`} name={id} className={input} {...props} />
    </div>
  );
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="ad-enquiry-form">
      <div className="grid gap-4 sm:grid-cols-2">
        {field('name', s.name, { required: true, minLength: 2, maxLength: 120, autoComplete: 'name' })}
        {field('company', s.company, { maxLength: 160, autoComplete: 'organization' })}
        {field('email', s.email, { required: true, type: 'email', autoComplete: 'email' })}
        {field('phone', s.phone, { type: 'tel', autoComplete: 'tel', pattern: '[+0-9 ()\\-]{7,20}' })}
      </div>
      <fieldset>
        <legend className="mb-1.5 text-[13px] font-medium">{s.interest}</legend>
        <div className="flex flex-wrap gap-4 text-[15px]">
          {(['WEBSITE', 'NEWSPAPER', 'BOTH'] as const).map((v, i) => (
            <label key={v} className="flex items-center gap-2"><input type="radio" name="interest" value={v} defaultChecked={i === 2} required /> {v === 'WEBSITE' ? s.website : v === 'NEWSPAPER' ? s.newspaper : s.both}</label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        {field('editions', s.editions, { maxLength: 200 })}
        {field('budget', s.budget, { maxLength: 100 })}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="ae-message" className="text-[13px] font-medium">{s.message}</label>
        <textarea id="ae-message" name="message" required minLength={10} maxLength={3000} rows={5} className={input} />
      </div>
      <div aria-hidden="true" className="absolute -left-[10000px]"><input name="website" tabIndex={-1} autoComplete="off" /></div>
      <p className="text-[13px] text-ink-2">
        {s.notice}{privacyHref ? <> <a href={privacyHref} className="underline">{s.policy}</a>.</> : null}
      </p>
      <label className="flex items-start gap-3 text-[14px]"><input type="checkbox" name="consent" required className="mt-1" /> {s.consent}</label>
      {err && <p role="alert" className="text-[14px] text-danger">{err}</p>}
      <button type="submit" disabled={busy} className="rounded-full bg-brand-navy px-6 py-2.5 text-[15px] font-semibold text-white hover:bg-brand-red disabled:opacity-60">{busy ? s.sending : s.send}</button>
    </form>
  );
}
