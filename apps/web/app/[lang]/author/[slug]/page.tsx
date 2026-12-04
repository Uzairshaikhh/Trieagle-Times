import { notFound } from 'next/navigation';
import { Listing } from '@/components/news/Listing';
import { getPublic, type Card, type Paged } from '@/lib/site';
import { parseLang } from '@/lib/i18n';

/** Rendered per request (never at build time); data is cached by fetch revalidation. */
export const dynamic = 'force-dynamic';
interface R { slug: string; name: string; designation: string | null; beat: string | null; bio: string | null; photo: string | null }
export default async function AuthorPage({ params, searchParams }: { params: Promise<{ lang: string; slug: string }>; searchParams: Promise<{ page?: string }> }) {
  const { lang: l, slug } = await params;
  const lang = parseLang(l);
  if (!lang || !/^[a-z0-9-]+$/.test(slug)) notFound();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const data = await getPublic<Paged<Card> & { reporter: R }>(`/author/${lang}/${slug}?page=${page}`);
  if (!data) notFound();
  const r = data.reporter;
  return (
    <Listing
      lang={lang}
      title={r.name}
      items={data.items}
      page={data.page}
      pages={data.pages}
      base={`/${lang}/author/${slug}`}
      intro={
        <div className="mb-6 flex gap-4">
          {r.photo && <img src={r.photo} alt="" width={88} height={88} className="h-[88px] w-[88px] rounded-full object-cover" />}
          <div className="text-[15px]">
            <p className="font-semibold">{[r.designation, r.beat].filter(Boolean).join(' · ')}</p>
            {r.bio && <p className="mt-1 max-w-2xl text-ink-2">{r.bio}</p>}
          </div>
        </div>
      }
    />
  );
}
