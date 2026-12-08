import type { LanguageCode } from '@trieagle/shared';

export interface StoryFooterData {
  disclaimer: { heading: string; text: string };
  section: { heading: string; text: string } | null;
  closing: { heading: string; text: string };
  email: string | null;
}

/** The block after every story: section note (e.g. consumer advisory), disclaimer, and "stay connected". */
export function StoryFooter({ data, lang, site }: { data: StoryFooterData; lang: LanguageCode; site: string }) {
  const hi = lang === 'hi';
  const host = site.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const para = (t: string) => t.split(/\n{2,}/).map((x, i) => <p key={i} className="mt-1.5 first:mt-0">{x}</p>);
  return (
    <section aria-label={data.disclaimer.heading} className="mt-10 border-t border-border pt-5 text-[14.5px] leading-relaxed text-ink-2" data-testid="story-footer" lang={lang}>
      {data.section && (
        <div className="mb-4">
          <h2 className="font-semibold text-ink">🔔 {data.section.heading}</h2>
          <div className="mt-1">{para(data.section.text)}</div>
        </div>
      )}
      <div>
        <h2 className="font-semibold text-ink">{data.disclaimer.heading}</h2>
        <div className="mt-1">{para(data.disclaimer.text)}</div>
      </div>
      <div className="mt-4 border-t border-border pt-4">
        <p className="font-semibold text-ink">{data.closing.heading}</p>
        <p className="mt-1">{data.closing.text}</p>
        <p className="mt-3 font-semibold text-ink">🌐 Trieagle Times</p>
        <p>
          🔗 {hi ? 'वेबसाइट' : 'Website'}: <a href={site} className="text-brand-navy-fg underline-offset-2 hover:underline">{host}</a>
        </p>
        {data.email && (
          <p>
            ✉ {hi ? 'ईमेल' : 'Email'}: <a href={`mailto:${data.email}`} className="text-brand-navy-fg underline-offset-2 hover:underline">{data.email}</a>
          </p>
        )}
      </div>
    </section>
  );
}
