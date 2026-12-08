'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, cx } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { Drawer, Notice, Pagination, Select, TextArea, td, th } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDate, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { DeleteButton } from '@/components/DeleteButton';

interface Job {
  id: string;
  slug: string;
  title: string;
  language: 'en' | 'hi';
  department: string | null;
  location: string;
  employmentType: string;
  experienceMinYears: number | null;
  experienceMaxYears: number | null;
  positions: number | null;
  salaryRange: string | null;
  description: string;
  requirements: string | null;
  applicationDeadline: string | null;
  status: 'DRAFT' | 'OPEN' | 'CLOSED' | 'ARCHIVED';
  publishedAt: string | null;
  applicationCount: number;
  acceptingApplications: boolean;
}

const TYPES: Record<string, string> = { FULL_TIME: 'Full-time', PART_TIME: 'Part-time', CONTRACT: 'Contract', INTERNSHIP: 'Internship', FREELANCE: 'Freelance' };
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

/** Converts an ISO date to the yyyy-mm-dd value a date input needs (IST calendar day). */
const dateInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 330 * 60000).toISOString().slice(0, 10) : '');

function JobStatus({ j }: { j: Job }) {
  if (j.status === 'OPEN' && !j.acceptingApplications) return <Badge tone="warning">Deadline passed</Badge>;
  const tone = { DRAFT: 'neutral', OPEN: 'success', CLOSED: 'red', ARCHIVED: 'neutral' } as const;
  return <Badge tone={tone[j.status]}>{j.status.toLowerCase()}</Badge>;
}

export default function CareersPage() {
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, reload } = useApi<{ items: Job[]; total: number; page: number; pageSize: number }>(`/careers/jobs?page=${page}&pageSize=25${status ? `&status=${status}` : ''}`);
  const [edit, setEdit] = useState<Job | 'new' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  const j = edit && edit !== 'new' ? edit : null;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const deadline = String(f.get('applicationDeadline') ?? '');
    const body: Record<string, unknown> = {
      title: f.get('title'),
      department: f.get('department'),
      location: f.get('location'),
      employmentType: f.get('employmentType'),
      experienceMinYears: f.get('experienceMinYears'),
      experienceMaxYears: f.get('experienceMaxYears'),
      positions: f.get('positions'),
      salaryRange: f.get('salaryRange'),
      description: f.get('description'),
      requirements: f.get('requirements'),
      // Deadline = end of that day in India.
      applicationDeadline: deadline ? new Date(`${deadline}T23:59:59+05:30`).toISOString() : null,
    };
    if (!j) body['language'] = f.get('language');
    try {
      await api(j ? `/careers/jobs/${j.id}` : '/careers/jobs', { method: j ? 'PATCH' : 'POST', body: JSON.stringify(body) });
      setEdit(null);
      setMsg({ tone: 'success', text: j ? 'Vacancy updated.' : 'Vacancy saved as a draft. Publish it when ready.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  async function act(job: Job, action: 'publish' | 'close') {
    if (action === 'close' && !window.confirm(`Close “${job.title}”? It will stop accepting applications.`)) return;
    try {
      await api(`/careers/jobs/${job.id}/${action}`, { method: 'POST' });
      setMsg({ tone: 'success', text: action === 'publish' ? 'Vacancy published on the website.' : 'Vacancy closed.' });
      await reload();
    } catch (err) {
      setMsg({ tone: 'error', text: errorMessage(err) });
    }
  }

  return (
    <>
      <PageHeader kicker="People" title="Careers" description="Vacancies advertised on the website. Drafts are private until published; closed vacancies stay visible but stop accepting applications." actions={can('careers.create') && <Button onClick={() => setEdit('new')}>New vacancy</Button>} />
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="mb-4">
        <select aria-label="Status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="h-9 rounded-sm border border-border bg-paper px-2 text-sm">
          <option value="">All vacancies</option>
          <option value="DRAFT">Drafts</option>
          <option value="OPEN">Open</option>
          <option value="CLOSED">Closed</option>
        </select>
      </div>
      <table className="w-full border-collapse bg-paper">
        <thead>
          <tr>
            <th className={th}>Vacancy</th>
            <th className={th}>Status</th>
            <th className={th}>Deadline</th>
            <th className={th}>Applications</th>
            <th className={th} />
          </tr>
        </thead>
        <tbody>
          {data?.items.map((x) => (
            <tr key={x.id}>
              <td className={td}>
                <p className="font-serif text-[16px] font-semibold" lang={x.language}>
                  {x.title}
                </p>
                <p className="text-[12px] text-ink-2">{[x.department, x.location, TYPES[x.employmentType]].filter(Boolean).join(' · ')}</p>
              </td>
              <td className={td}>
                <JobStatus j={x} />
              </td>
              <td className={cx(td, 'whitespace-nowrap text-ink-2')}>{x.applicationDeadline ? fmtDate(x.applicationDeadline) : 'Until filled'}</td>
              <td className={td}>
                {can('applications.read') ? (
                  <Link href={`/applications?jobPostId=${x.id}`} className="text-navy hover:underline">
                    {x.applicationCount}
                  </Link>
                ) : (
                  x.applicationCount
                )}
              </td>
              <td className={cx(td, 'space-x-3 whitespace-nowrap text-right text-[13px]')}>
                {x.publishedAt && x.status !== 'DRAFT' && (
                  <a href={`${SITE}/${x.language}/careers/${encodeURIComponent(x.slug)}`} target="_blank" rel="noreferrer" className="text-ink-2 hover:underline">
                    View
                  </a>
                )}
                {can('careers.update') && <button className="text-navy hover:underline" onClick={() => setEdit(x)}>Edit</button>}
                {can('careers.publish') && x.status !== 'OPEN' && <button className="text-navy hover:underline" onClick={() => void act(x, 'publish')}>{x.status === 'CLOSED' ? 'Reopen' : 'Publish'}</button>}
                {can('careers.close') && x.status === 'OPEN' && <button className="text-danger hover:underline" onClick={() => void act(x, 'close')}>Close</button>}
                {(can('careers.close') || can('careers.update')) && <DeleteButton type="job" id={x.id} name={x.title} onDeleted={() => void reload()} />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data && data.items.length === 0 && <p className="border-b border-border bg-paper px-3 py-8 text-center text-[13px] text-ink-2">No vacancies yet.</p>}
      {data && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      <Drawer open={Boolean(edit)} title={j ? `Edit vacancy` : 'New vacancy'} onClose={() => setEdit(null)} width={640}>
        <form key={j?.id ?? 'new'} onSubmit={save} className="space-y-4" lang={j?.language}>
          {!j && (
            <Select label="Language of this advert" name="language" defaultValue="en">
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </Select>
          )}
          <Field label="Job title" name="title" defaultValue={j?.title} required minLength={3} maxLength={140} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Department" name="department" defaultValue={j?.department ?? ''} placeholder="Newsroom, Desk, Sales…" />
            <Field label="Location" name="location" defaultValue={j?.location} required placeholder="Mumbai (on-site)" />
            <Select label="Employment type" name="employmentType" defaultValue={j?.employmentType ?? 'FULL_TIME'}>
              {Object.entries(TYPES).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            <Field label="Positions" name="positions" type="number" min={1} defaultValue={j?.positions ?? ''} />
            <Field label="Experience from (years)" name="experienceMinYears" type="number" min={0} defaultValue={j?.experienceMinYears ?? ''} />
            <Field label="Experience to (years)" name="experienceMaxYears" type="number" min={0} defaultValue={j?.experienceMaxYears ?? ''} />
            <Field label="Salary range (optional)" name="salaryRange" defaultValue={j?.salaryRange ?? ''} placeholder="₹6–9 LPA" />
            <Field label="Application deadline" name="applicationDeadline" type="date" defaultValue={dateInput(j?.applicationDeadline ?? null)} hint="Leave empty to keep open until filled." />
          </div>
          <TextArea label="Description" name="description" defaultValue={j?.description} required minLength={30} rows={9} hint="Plain text. Leave a blank line between paragraphs." />
          <TextArea label="Requirements" name="requirements" defaultValue={j?.requirements ?? ''} rows={6} hint="One requirement per line; shown as a list." />
          {j?.publishedAt && <p className="text-[12px] text-ink-2">The web address of an advertised vacancy does not change when you edit the title.</p>}
          <Button type="submit">{j ? 'Save changes' : 'Save draft'}</Button>
        </form>
      </Drawer>
    </>
  );
}
