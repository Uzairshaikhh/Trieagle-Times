import type { ReactNode } from 'react';
import type { LanguageCode } from '@trieagle/shared';
import type { Card } from '@/lib/site';
import { t } from '@/lib/i18n';
import { Pager, Shell } from './Shell';
import { SectionHeader } from './Blocks';
import { ListStory } from './Story';

/** Shared layout for topic, edition, author, latest and search result pages. */
export function Listing({ lang, title, intro, items, page, pages, base, active, edition, empty }: { lang: LanguageCode; title: string; intro?: ReactNode; items: Card[]; page: number; pages: number; base: string; active?: string; edition?: string; empty?: string }) {
  return (
    <Shell lang={lang} active={active} edition={edition}>
      <div className="mx-auto max-w-[920px] py-8">
        <SectionHeader title={title} lang={lang} as="h1" />
        {intro}
        {items.length === 0 ? <p className="py-10 text-[15px] text-ink-2">{empty ?? t(lang).ui.noStories}</p> : items.map((c, i) => <ListStory key={c.id} card={c} lang={lang} priority={i === 0} />)}
        <Pager page={page} pages={pages} base={base} lang={lang} />
      </div>
    </Shell>
  );
}
