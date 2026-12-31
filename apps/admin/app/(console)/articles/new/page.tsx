'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState, type FormEvent } from 'react';
import { Button, Field } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Notice, Select } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, useApi } from '@/lib/use-api';
import { SimilarStories } from '@/components/SimilarStories';

interface Cat {
  id: string;
  isActive: boolean;
  name: { en?: string; hi?: string };
}

function NewArticle() {
  const router = useRouter();
  const params = useSearchParams();
  const counterpartOf = params.get('counterpartOf') ?? undefined;
  const [language, setLanguage] = useState<'en' | 'hi'>((params.get('language') as 'en' | 'hi') ?? 'en');
  const { data: cats } = useApi<Cat[]>('/categories');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [headline, setHeadline] = useState('');

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const a = await api<{ id: string }>('/articles', {
        method: 'POST',
        body: JSON.stringify({ language, headline: String(f.get('headline') ?? ''), categoryId: String(f.get('categoryId') ?? ''), counterpartOf }),
      });
      router.replace(`/articles/${a.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader kicker="Editorial" title="New story" description={counterpartOf ? 'This story will be linked as the other-language version. Nothing is translated automatically.' : 'Start with the language, a working headline and the section. You can change everything except the language later.'} />
      <form onSubmit={submit} className="max-w-xl space-y-5 border border-border bg-paper p-6">
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium">Language</legend>
          <div className="flex gap-3">
            {(['en', 'hi'] as const).map((l) => (
              <label key={l} className="flex items-center gap-2 border border-border px-3 py-2 text-[14px] has-[:checked]:border-navy">
                <input type="radio" name="language" value={l} checked={language === l} onChange={() => setLanguage(l)} disabled={Boolean(counterpartOf)} />
                {l === 'en' ? 'English' : 'हिन्दी (Hindi)'}
              </label>
            ))}
          </div>
        </fieldset>
        <div lang={language}>
          <Field label={language === 'hi' ? 'शीर्षक (Headline)' : 'Headline'} name="headline" required maxLength={300} autoComplete="off" onChange={(e) => setHeadline(e.currentTarget.value)} />
          <SimilarStories headline={headline} language={language} />
        </div>
        <Select label="Section" name="categoryId" required defaultValue="">
          <option value="" disabled>
            Choose a section…
          </option>
          {cats?.filter((c) => c.isActive).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name.en} · {c.name.hi}
            </option>
          ))}
        </Select>
        <Notice>{error}</Notice>
        <Button type="submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create draft'}
        </Button>
      </form>
    </>
  );
}

export default function NewArticlePage() {
  return (
    <Suspense>
      <NewArticle />
    </Suspense>
  );
}
