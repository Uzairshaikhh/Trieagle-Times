'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Button, Logo } from '@trieagle/ui';
import { Notice } from '@/components/Kit';
import { fmtDate, useApi } from '@/lib/use-api';
import { inr } from '@/lib/money';

interface Receipt {
  receiptNumber: string;
  amount: string;
  method: string;
  reference: string | null;
  paidAt: string;
  amountInWords: string;
  invoice: { id: string; invoiceNumber: string; supplierSnapshot: { legalName: string; gstin: string; address: string } | null; advertiser: { companyName: string } };
}

export default function ReceiptPage() {
  const { id, paymentId } = useParams<{ id: string; paymentId: string }>();
  const { data: r, error } = useApi<Receipt>(`/ad-payments/${paymentId}/receipt`);
  if (error) return <Notice>{error}</Notice>;
  if (!r) return null;
  const s = r.invoice.supplierSnapshot;
  return (
    <>
      <div className="no-print mb-6 flex items-center gap-3">
        <Link href={`/invoices/${id}`} className="text-[13px] text-ink-2 hover:text-ink">← Invoice {r.invoice.invoiceNumber}</Link>
        <Button size="sm" variant="secondary" className="ml-auto" onClick={() => window.print()}>Print / PDF</Button>
      </div>
      <article className="mx-auto max-w-[640px] border border-border bg-paper p-10 text-[13px] print:border-0 print:p-0">
        <header className="flex items-start justify-between border-b-2 border-ink pb-4">
          <div>
            <Logo width={200} />
            {s && <p className="mt-2 font-semibold">{s.legalName}</p>}
            {s && <p className="text-ink-2">{s.address} · GSTIN {s.gstin}</p>}
          </div>
          <div className="text-right">
            <h1 className="font-serif text-[22px] font-bold uppercase">Receipt</h1>
            <p className="font-mono">{r.receiptNumber}</p>
            <p>{fmtDate(r.paidAt)}</p>
          </div>
        </header>
        <p className="mt-6 leading-relaxed">
          Received with thanks from <strong>{r.invoice.advertiser.companyName}</strong> the sum of <strong>{inr(r.amount)}</strong> ({r.amountInWords}) by {r.method.replace('_', ' ').toLowerCase()}
          {r.reference ? ` (ref. ${r.reference})` : ''} against invoice <span className="font-mono">{r.invoice.invoiceNumber}</span>.
        </p>
        <p className="mt-12 text-right">For {s?.legalName ?? 'Trieagle Times'}<br /><span className="mt-10 inline-block border-t border-ink-2 pt-1 text-ink-2">Authorised signatory</span></p>
      </article>
    </>
  );
}
