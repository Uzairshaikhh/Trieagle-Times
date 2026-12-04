'use client';

import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, ImprintLine, Kicker, Logo, Masthead, Rule, SectionLabel, type MastheadProfile } from '@trieagle/ui';
import { BRAND_COLORS, COMPLIANCE_DISCLAIMER } from '@trieagle/shared';
import { TT_CLE_001_LEDGER, validateFamily } from '@trieagle/template-schema';
import { TemplateWireframe } from '@/components/TemplateWireframe';

interface Pub {
  language: 'en' | 'hi';
  frequency: string;
  profile: MastheadProfile | null;
}

const SWATCHES = [
  ['Pure white', '#FFFFFF'],
  ['Warm white', '#FAF9F6'],
  ['Light neutral', '#F4F3EF'],
  ['Soft highlight', '#F0EEE8'],
  ['Border', '#E7E5DF'],
  ['Main text', '#171717'],
  ['Secondary text', '#626262'],
  ['Navy (UI)', '#183451'],
  ['Muted gold', '#A6814D'],
  ['Logo navy', BRAND_COLORS.logoNavy],
  ['Logo red', BRAND_COLORS.logoRed],
] as const;

export default function DesignSystemPage() {
  const [pubs, setPubs] = useState<Pub[] | null>(null);
  const [apiDown, setApiDown] = useState(false);
  useEffect(() => {
    fetch('/api/v1/public/publications')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setPubs)
      .catch(() => setApiDown(true));
  }, []);
  const family = useMemo(() => validateFamily(TT_CLE_001_LEDGER), []);
  const profile = (lang: 'en' | 'hi') => pubs?.find((p) => p.language === lang && p.frequency === 'DAILY')?.profile ?? null;
  const dateLine = (lang: 'en' | 'hi') =>
    new Intl.DateTimeFormat(lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <main className="mx-auto max-w-[1200px] px-8 py-12">
      <Kicker>Internal reference</Kicker>
      <h1 className="mt-1 font-serif text-[40px] font-semibold">Trieagle Times brand & design system</h1>
      <p className="mt-2 max-w-2xl text-[15px] text-ink-2">
        Official logo, editable masthead, palette, typography and the template architecture, rendered from the same packages the website, admin and
        designer use.
      </p>

      <section className="mt-12">
        <SectionLabel className="mb-5">Official logo</SectionLabel>
        <div className="grid gap-6 md:grid-cols-3">
          {[480, 280, 160].map((w) => (
            <div key={w} className="flex h-40 items-center justify-center border border-border bg-paper">
              <Logo width={Math.min(w, 320)} />
            </div>
          ))}
        </div>
        <p className="mt-3 text-[12.5px] text-ink-2">
          Width is the only size control; height always follows the artwork&apos;s aspect ratio. Masters are kept untouched in <code>brand/masters</code>.
        </p>
      </section>

      <section className="mt-14">
        <SectionLabel className="mb-5">Masthead — composed, not flattened</SectionLabel>
        {apiDown && <p className="mb-4 text-[13px] text-warning">API not reachable — mastheads render once the API and seed are running.</p>}
        {(['en', 'hi'] as const).map((lang) => {
          const p = profile(lang);
          return p ? (
            <div key={lang} className="mb-8 border border-border bg-paper px-8 pb-4">
              <Masthead profile={p} language={lang} dateLine={dateLine(lang)} editionName={lang === 'hi' ? 'मुंबई संस्करण' : 'Mumbai Edition'} issueLine="Vol. 1 • No. 1 • Pages 4" logoWidth={480} />
              {!p.registrationVerified && (
                <p className="mt-3 text-[12px] text-warning">Registration details are publisher-provided and not yet verified in Settings.</p>
              )}
            </div>
          ) : null;
        })}
        <p className="text-[12px] text-ink-2">Edition and issue values above are illustrative labels for this reference page only.</p>
      </section>

      <section className="mt-14">
        <SectionLabel className="mb-5">Palette</SectionLabel>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
          {SWATCHES.map(([name, hex]) => (
            <div key={name}>
              <div className="h-16 border border-border" style={{ background: hex }} />
              <p className="mt-1.5 text-[12.5px] font-medium">{name}</p>
              <p className="font-mono text-[11.5px] text-ink-2">{hex}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-14 grid gap-10 md:grid-cols-2">
        <div>
          <SectionLabel className="mb-5">English typography</SectionLabel>
          <p className="kicker text-brand-red">Investigation</p>
          <h2 className="mt-1 font-serif text-[40px] font-bold leading-[1.05]">Port tenders were rewritten weeks before the bids opened</h2>
          <p className="mt-3 font-serif text-[18px] italic text-ink-2">Documents reviewed by Trieagle Times show three late changes to eligibility terms.</p>
          <p className="mt-4 font-serif text-[16px] leading-[1.65]">
            Body copy is set in Source Serif 4 for long-form reading, with Inter reserved for labels, captions and interface text. Headlines use tight
            leading; body text keeps generous leading and comfortable measure.
          </p>
          <p className="mt-2 text-[12px] text-ink-2">Specimen text — not a published story.</p>
        </div>
        <div lang="hi">
          <SectionLabel className="mb-5">हिन्दी टाइपोग्राफी</SectionLabel>
          <p className="text-[13px] font-bold text-brand-red">अन्वेषण</p>
          <h2 className="mt-1 font-serif text-[36px] font-bold leading-[1.3]">बोली खुलने से कुछ सप्ताह पहले बदली गईं निविदा की शर्तें</h2>
          <p className="mt-3 font-serif text-[18px] leading-[1.6] text-ink-2">दस्तावेज़ों में पात्रता शर्तों में तीन देर से किए गए बदलाव दिखते हैं।</p>
          <p className="mt-4 font-serif text-[16px] leading-[1.85]">
            देवनागरी पाठ नोटो सेरिफ़ देवनागरी में, मात्राओं और संयुक्ताक्षरों के लिए अधिक पंक्ति-अंतर के साथ। क्षेत्र, प्रकाशन, श्रृंखला, द्वितीय, शुद्ध — संयुक्ताक्षर
            सही आकार लेते हैं; अक्षर-अंतर कभी नहीं जोड़ा जाता।
          </p>
          <p className="mt-2 text-[12px] text-ink-2" lang="en">
            Specimen text — not a published story.
          </p>
        </div>
      </section>

      <section className="mt-14">
        <SectionLabel className="mb-5">Controls</SectionLabel>
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
          <Badge tone="navy">Navy</Badge>
          <Badge tone="red">Breaking</Badge>
          <Badge tone="gold">Sponsored</Badge>
          <Badge tone="success">Approved</Badge>
          <Badge tone="warning">Review</Badge>
        </div>
        <Rule variant="double" className="mt-8" />
      </section>

      <section className="mt-14">
        <SectionLabel className="mb-2">Template architecture — {TT_CLE_001_LEDGER.familyKey} “{TT_CLE_001_LEDGER.name}”</SectionLabel>
        <p className="mb-6 text-[13px] text-ink-2">
          Rendered directly from the template spec. Red outlines mark protected compliance zones.{' '}
          {family.ok ? <Badge tone="success">Spec valid</Badge> : <Badge tone="red">Spec invalid</Badge>}
        </p>
        {family.spec &&
          (['en', 'hi'] as const).map((lang) => (
            <div key={lang} className="mb-8">
              <p className="mb-3 text-[12px] font-semibold uppercase tracking-wider">{lang === 'en' ? 'English variant' : 'Hindi variant (Devanagari-adapted)'}</p>
              <div className="flex flex-wrap gap-5">
                {family.spec!.variants[lang].pages.map((page, i) => (
                  <figure key={i}>
                    <TemplateWireframe variant={family.spec!.variants[lang]} page={page} width={200} />
                    <figcaption className="mt-1.5 text-[11.5px] text-ink-2">
                      {i + 1}. {page.role.replace('_', ' & ').toLowerCase()}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          ))}
      </section>

      <section className="mt-14 max-w-3xl">
        <SectionLabel className="mb-5">Protected components</SectionLabel>
        <ImprintLine particulars={{}} language="en" mode="preview" />
        <p className="mt-6 border-l-[3px] border-gold bg-paper px-4 py-3 text-[13px] text-ink">{COMPLIANCE_DISCLAIMER}</p>
      </section>
    </main>
  );
}
