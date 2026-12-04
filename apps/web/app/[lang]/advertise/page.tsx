import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Shell } from '@/components/news/Shell';
import { SectionHeader } from '@/components/news/Blocks';
import { ArticleBody } from '@/components/news/ArticleBody';
import { AdEnquiryForm } from '@/components/news/AdEnquiryForm';
import { getPublic } from '@/lib/site';
import { parseLang } from '@/lib/i18n';
import { privacyHref } from '@/lib/pages';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  return { title: (await params).lang === 'hi' ? 'हमारे साथ विज्ञापन दें' : 'Advertise with us', alternates: { canonical: `/${(await params).lang}/advertise` } };
}

/**
 * Advertise with us: the publisher's own text (Pages & Policies → "advertise", when published)
 * and an enquiry form that reaches the newsroom's Ad enquiries page.
 */
export default async function AdvertisePage({ params }: { params: Promise<{ lang: string }> }) {
  const lang = parseLang((await params).lang);
  if (!lang) notFound();
  const hi = lang === 'hi';
  const page = await getPublic<{ title: string; body: unknown }>(`/page/${lang}/advertise`);
  const options = hi
    ? [['वेबसाइट', 'होमपेज, ख़बरों के पन्ने, सेक्शन पेज और वीडियो पेज पर बैनर; साफ़ "विज्ञापन" लेबल के साथ।'], ['छपा अख़बार और ई-पेपर', 'संस्करण और तारीख़ के अनुसार डिस्प्ले, क्लासिफ़ाइड और विशेष पृष्ठ।'], ['प्रायोजित सामग्री', 'प्रायोजित लेख, हमेशा "प्रायोजित" लेबल के साथ और समाचारों से अलग।'], ['रिपोर्ट', 'वेबसाइट विज्ञापनों के वास्तविक व्यू और क्लिक, बिना पाठकों को ट्रैक किए।']]
    : [['Website', 'Banners on the homepage, story pages, section pages and video pages, always labelled "Advertisement".'], ['Printed newspaper & e-paper', 'Display, classified and special pages, booked by edition and date.'], ['Sponsored content', 'Sponsored articles, always labelled "Sponsored" and kept separate from our news coverage.'], ['Reporting', 'Genuine views and clicks for website ads, counted without tracking readers.']];
  return (
    <Shell lang={lang}>
      <div className="mx-auto grid max-w-[1080px] gap-10 py-8 sm:py-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-12">
        <section>
          <SectionHeader title={page?.title ?? (hi ? 'हमारे साथ विज्ञापन दें' : 'Advertise with us')} lang={lang} as="h1" />
          {page ? (
            <ArticleBody body={page.body} lang={lang} />
          ) : (
            <ul className="space-y-4">
              {options.map(([t, d]) => (
                <li key={t} className="tt-panel p-4">
                  <h2 className="font-serif text-[18px] font-bold">{t}</h2>
                  <p className="mt-1 text-[15px] text-ink-2">{d}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="enq">
          <h2 id="enq" className="mb-2 font-serif text-[22px] font-bold">{hi ? 'विज्ञापन पूछताछ' : 'Send an advertising enquiry'}</h2>
          <p className="mb-5 text-[14px] text-ink-2">{hi ? 'हमारी विज्ञापन टीम दरें और उपलब्ध स्थान बताने के लिए आपसे संपर्क करेगी।' : 'Our advertising team will reply with rates and available space.'}</p>
          <AdEnquiryForm lang={lang} privacyHref={await privacyHref(lang)} />
        </section>
      </div>
    </Shell>
  );
}
