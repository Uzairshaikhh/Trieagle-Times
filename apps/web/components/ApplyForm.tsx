'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Button, Field, cx } from '@trieagle/ui';
import type { LanguageCode } from '@trieagle/shared';
import { t } from '@/lib/i18n';

const MAX = 5 * 1024 * 1024;

export function ApplyForm({ lang, slug, noticeVersion, notice }: { lang: LanguageCode; slug: string; noticeVersion: string; notice: { title: string; points: string[] } }) {
  const f = t(lang).careers.form;
  const [hydrated, setHydrated] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  useEffect(() => setHydrated(true), []);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const file = form.get('resume');
    if (!(file instanceof File) || file.size === 0) return setError(lang === 'hi' ? 'कृपया अपना बायोडाटा संलग्न करें।' : 'Please attach your resume.');
    if (file.size > MAX) return setError(lang === 'hi' ? 'बायोडाटा 5 MB से बड़ा नहीं होना चाहिए।' : 'Your resume must be 5 MB or smaller.');
    form.set('consent', form.get('consent') === 'on' ? 'true' : 'false');
    form.set('noticeVersion', noticeVersion);
    for (const [k, v] of [...form.entries()]) if (typeof v === 'string' && v.trim() === '' && k !== 'website') form.delete(k);
    setBusy(true);
    try {
      const res = await fetch(`/api/v1/public/careers/jobs/${encodeURIComponent(slug)}/apply`, { method: 'POST', body: form });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        const m = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
        setError(res.status === 429 ? (lang === 'hi' ? 'बहुत अधिक प्रयास। कृपया बाद में प्रयास करें।' : 'Too many attempts. Please try again later.') : (m ?? 'Something went wrong.'));
      } else setReference(body.reference);
    } catch {
      setError(lang === 'hi' ? 'नेटवर्क त्रुटि। कृपया फिर प्रयास करें।' : 'Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (reference)
    return (
      <div role="status" className="mt-5 border-l-[3px] border-success bg-warm px-5 py-4">
        <p className="font-serif text-[19px] font-semibold">{f.thanks}</p>
        <p className="mt-2 text-[14px]">
          {f.reference}: <strong className="font-mono tracking-wider">{reference}</strong>
        </p>
        <p className="mt-1 text-[14px] text-ink-2">{f.next}</p>
      </div>
    );

  const opt = <span className="font-normal text-ink-2"> ({f.optional})</span>;
  return (
    <form method="post" onSubmit={submit} noValidate={false} className="mt-6 space-y-5" encType="multipart/form-data">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label={f.fullName} name="fullName" required minLength={2} maxLength={120} autoComplete="name" />
        <Field label={f.email} name="email" type="email" required autoComplete="email" />
        <Field label={`${f.phone}`} name="phone" type="tel" autoComplete="tel" hint={f.optional} />
        <Field label={f.city} name="city" autoComplete="address-level2" hint={f.optional} />
        <Field label={f.experienceYears} name="experienceYears" type="number" min={0} max={60} hint={f.optional} />
        <Field label={f.currentRole} name="currentRole" maxLength={120} hint={f.optional} />
      </div>
      <Field label={f.portfolio} name="portfolioUrl" type="url" placeholder="https://" hint={f.optional} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="coverLetter" className="text-[13px] font-medium">
          {f.coverLetter}
          {opt}
        </label>
        <textarea id="coverLetter" name="coverLetter" maxLength={5000} rows={5} className="rounded-sm border border-border bg-paper px-3 py-2 text-[15px] focus:border-navy focus:outline-none" />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="resume" className="text-[13px] font-medium">
          {f.resume}
        </label>
        <input id="resume" name="resume" type="file" required accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="text-[14px] file:mr-3 file:rounded-sm file:border file:border-border file:bg-paper file:px-3 file:py-1.5" />
      </div>

      {/* Honeypot: invisible to people and screen readers; bots fill it in. */}
      <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <details className="border border-border bg-warm px-4 py-3" open>
        <summary className="cursor-pointer text-[14px] font-semibold">{notice.title}</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[13.5px] leading-relaxed text-ink-2">
          {notice.points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </details>
      <label className="flex items-start gap-3 text-[14px]">
        <input type="checkbox" name="consent" required className="mt-1" />
        <span>{f.consent}</span>
      </label>

      {error && (
        <p role="alert" className={cx('border-l-[3px] border-danger bg-paper px-3 py-2 text-[14px] text-danger')}>
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy || !hydrated}>
        {busy ? f.sending : f.submit}
      </Button>
    </form>
  );
}
