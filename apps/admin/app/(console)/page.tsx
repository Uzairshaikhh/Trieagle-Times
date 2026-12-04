'use client';

import { useEffect, useState } from 'react';
import { SectionLabel } from '@trieagle/ui';
import { PageHeader } from '@/components/PageHeader';
import { MyNewspapers } from '@/components/MyNewspapers';
import { ReadersPanel } from '@/components/ReadersPanel';
import { PublishingChart, type DayPoint } from '@/components/PublishingChart';
import { api, ApiError } from '@/lib/api-client';
import { useAuth } from '@/lib/auth-context';

interface Overview {
  generatedAt: string;
  editorial: { published: number; drafts: number; awaitingApproval: number; scheduled?: number; breakingLast24h?: number; reporterSubmissions7d?: number; byStatus: Record<string, number>; publishedPerDay: DayPoint[] };
  media?: { videos: number; shorts: number; processing: number; failed: number; videosForReview: number; libraryFiles: number; uploads30d: number };
  newspapers: {
    publishedIssues: number;
    awaitingApproval?: number;
    inDesign?: number;
    activeEditions: number;
    upcomingDeadlines: { id: string; issueDate: string; issueNumber: number; status: string; deadlineAt: string; language: string; edition: { name: string } }[];
  };
  people: { activeReporters: number };
  audience30d: { website: { pageViews: number | null; visitors: number | null }; epaper: { pageViews: number | null; downloads: number | null } };
  commercial?: { newEnquiries?: number; activeAdvertisers: number; bookings30d: number; outstandingInvoices: number; outstandingAmount: string; revenueReceived30d: string };
  recentActivity?: { id: string; action: string; entityType: string | null; createdAt: string; actor: { displayName: string } | null }[];
}

const inr = (v: string) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(v));
const num = (v: number | null | undefined) => new Intl.NumberFormat('en-IN').format(v ?? 0);
const dt = (v: string) => new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(v));

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-t-2 border-ink pt-3">
      <p className="text-[12px] font-medium text-ink-2">{label}</p>
      <p className="mt-1 font-serif text-[32px] font-semibold leading-none tabular-nums text-ink">{value}</p>
      {note && <p className="mt-1.5 text-[11.5px] text-ink-2">{note}</p>}
    </div>
  );
}

export default function Dashboard() {
  const { me, can } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Overview>('/admin/overview')
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Could not load the overview'));
  }, []);

  return (
    <>
      <PageHeader
        kicker="Dashboard"
        title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, ${me?.displayName.split(' ')[0] ?? ''}`}
        description="Live figures from the newsroom, print desk and commercial teams."
      />
      <MyNewspapers />
      {error && (
        <p role="alert" className="mb-6 border border-danger/40 bg-paper px-4 py-3 text-[13px] text-danger">
          {error}
        </p>
      )}
      {!data && !error && <p className="text-[13px] text-ink-2">Loading…</p>}
      {data && (
        <div className="space-y-12">
          {can('analytics.read') && <ReadersPanel />}
          <section>
            <SectionLabel className="mb-5">Editorial</SectionLabel>
            <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
              <Stat label="Published articles" value={num(data.editorial.published)} />
              <Stat label="Drafts" value={num(data.editorial.drafts)} />
              <Stat label="Awaiting approval" value={num(data.editorial.awaitingApproval)} note="Submitted + under review" />
              <Stat label="Active reporters" value={num(data.people.activeReporters)} />
              <Stat label="Scheduled stories" value={num(data.editorial.scheduled ?? 0)} />
              <Stat label="Breaking news" value={num(data.editorial.breakingLast24h ?? 0)} note="Published in the last 24 hours" />
              <Stat label="Reporter submissions" value={num(data.editorial.reporterSubmissions7d ?? 0)} note="Waiting, last 7 days" />
            </div>
            <div className="mt-8">
              <PublishingChart data={data.editorial.publishedPerDay} />
            </div>
          </section>

          {data.media && (
            <section>
              <SectionLabel className="mb-5">Video & media</SectionLabel>
              <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
                <Stat label="Full-length videos" value={num(data.media.videos)} />
                <Stat label="Shorts" value={num(data.media.shorts)} />
                <Stat label="Processing now" value={num(data.media.processing)} note={data.media.failed ? `${data.media.failed} failed — see Videos` : 'Uploads being converted'} />
                <Stat label="Videos awaiting review" value={num(data.media.videosForReview)} />
                <Stat label="Library files" value={num(data.media.libraryFiles)} note={`${num(data.media.uploads30d)} uploaded in 30 days`} />
              </div>
            </section>
          )}

          <section>
            <SectionLabel className="mb-5">Newspaper</SectionLabel>
            <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
              <Stat label="Published issues" value={num(data.newspapers.publishedIssues)} />
              <Stat label="Active editions" value={num(data.newspapers.activeEditions)} />
              <Stat label="Issues awaiting approval" value={num(data.newspapers.awaitingApproval ?? 0)} />
              <Stat label="Issues in design" value={num(data.newspapers.inDesign ?? 0)} />
              <Stat label="Website page views" value={num(data.audience30d.website.pageViews)} note="Last 30 days" />
              <Stat label="E-paper downloads" value={num(data.audience30d.epaper.downloads)} note="Last 30 days" />
            </div>
            <div className="mt-8 border border-border bg-paper">
              <p className="border-b border-border px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Deadlines — next 7 days</p>
              {data.newspapers.upcomingDeadlines.length === 0 ? (
                <p className="px-4 py-5 text-[13px] text-ink-2">No issue deadlines in the next seven days.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {data.newspapers.upcomingDeadlines.map((d) => (
                    <li key={d.id} className="flex justify-between px-4 py-2.5 text-[13px]">
                      <span>
                        {d.edition.name} · {d.language.toUpperCase()} · No. {d.issueNumber}
                      </span>
                      <span className="tabular-nums text-ink-2">{dt(d.deadlineAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {data.commercial && (
            <section>
              <SectionLabel className="mb-5">Commercial</SectionLabel>
              <div className="grid grid-cols-2 gap-8 lg:grid-cols-4">
                <Stat label="New ad enquiries" value={num(data.commercial.newEnquiries ?? 0)} note="From “Advertise with us”" />
                <Stat label="Active advertisers" value={num(data.commercial.activeAdvertisers)} />
                <Stat label="Bookings" value={num(data.commercial.bookings30d)} note="Last 30 days" />
                <Stat label="Revenue received" value={inr(data.commercial.revenueReceived30d)} note="Last 30 days" />
                <Stat label="Outstanding" value={inr(data.commercial.outstandingAmount)} note={`${data.commercial.outstandingInvoices} open invoices`} />
              </div>
            </section>
          )}

          {data.recentActivity && (
            <section>
              <SectionLabel className="mb-5">Recent activity</SectionLabel>
              <ul className="divide-y divide-border border-y border-border">
                {data.recentActivity.map((a) => (
                  <li key={a.id} className="grid grid-cols-[1fr_auto] gap-4 py-2.5 text-[13px]">
                    <span>
                      <span className="font-mono text-[12px] text-navy">{a.action}</span>
                      {a.actor && <span className="text-ink-2"> · {a.actor.displayName}</span>}
                    </span>
                    <span className="tabular-nums text-ink-2">{dt(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="text-[11.5px] text-ink-2">Updated {dt(data.generatedAt)}</p>
        </div>
      )}
    </>
  );
}
