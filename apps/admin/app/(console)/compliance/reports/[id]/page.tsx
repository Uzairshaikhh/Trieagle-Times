'use client';

import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { Notice } from '@/components/Kit';
import { ComplianceResults, type Report } from '@/components/ComplianceResults';
import { useApi } from '@/lib/use-api';

export default function ComplianceReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useApi<Report>(`/compliance/reports/${id}`);
  const [rep, setRep] = useState<Report | null>(null);
  useEffect(() => setRep(data), [data]);
  if (error) return <Notice>{error}</Notice>;
  if (!rep) return null;
  return (
    <>
      <PageHeader kicker="Compliance centre" title={`Compliance report — ${rep.subject === 'ISSUE' ? 'issue' : 'story'}`} description={`Run on ${new Date(rep.createdAt).toLocaleString('en-IN')}.`} actions={<Link className="underline" href={rep.subject === 'ISSUE' ? `/issues/${rep.subjectId}` : `/articles/${rep.subjectId}`}>Open the {rep.subject === 'ISSUE' ? 'issue' : 'story'}</Link>} />
      <ComplianceResults report={rep} onChange={setRep} />
    </>
  );
}
