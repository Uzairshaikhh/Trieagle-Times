'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Field, Logo } from '@trieagle/ui';
import { placeOfSupplyLabel } from '@trieagle/shared';
import { Drawer, Notice, Select } from '@/components/Kit';
import { api } from '@/lib/api-client';
import { errorMessage, fmtDate, fmtDateTime, useApi } from '@/lib/use-api';
import { useAuth } from '@/lib/auth-context';
import { inr } from '@/lib/money';

interface Line { id: string; description: string; hsnSac: string | null; quantity: string; unitPrice: string; discountAmount: string; taxableAmount: string; gstRatePercent: string; cgstAmount: string; sgstAmount: string; igstAmount: string }
interface Supplier { legalName: string; gstin: string; pan: string | null; address: string; sacCode: string; bankDetails: string | null; invoiceFooter: string | null }
interface Invoice {
  id: string;
  invoiceNumber: string;
  status: string;
  issueDate: string;
  dueDate: string | null;
  placeOfSupply: string | null;
  supplierGstin: string | null;
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  grandTotal: string;
  amountPaid: string;
  balance: string;
  overdue: boolean;
  amountInWords: string;
  notes: string | null;
  voidReason: string | null;
  supplierSnapshot: Supplier | null;
  buyerSnapshot: { name: string; gstin: string | null; address: string; stateCode: string | null; email: string | null } | null;
  advertiser: { companyName: string; gstin: string | null; addressLine1: string | null; city: string | null; state: string | null; stateCode: string | null };
  lines: Line[];
  payments: { id: string; receiptNumber: string; amount: string; method: string; reference: string | null; paidAt: string }[];
}

export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useAuth();
  const { data: inv, reload, error } = useApi<Invoice>(`/ad-invoices/${id}`);
  const { data: liveSupplier } = useApi<Supplier | null>('/billing/supplier');
  const [paying, setPaying] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);
  if (error) return <Notice>{error}</Notice>;
  if (!inv) return <p className="text-[13px] text-ink-2">Loading…</p>;
  const draft = inv.status === 'DRAFT';
  const supplier = inv.supplierSnapshot ?? liveSupplier;
  const buyer = inv.buyerSnapshot ?? { name: inv.advertiser.companyName, gstin: inv.advertiser.gstin, address: [inv.advertiser.addressLine1, inv.advertiser.city, inv.advertiser.state].filter(Boolean).join(', '), stateCode: inv.advertiser.stateCode, email: null };
  const interState = Number(inv.igstAmount) > 0;

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setMsg({ tone: 'success', text: ok });
      await reload();
    } catch (e) {
      setMsg({ tone: 'error', text: errorMessage(e) });
    }
  };
  async function pay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await act(
      () => api(`/ad-invoices/${id}/payments`, { method: 'POST', body: JSON.stringify({ amount: f.get('amount'), method: f.get('method'), reference: f.get('reference') || null, paidAt: new Date(String(f.get('paidAt'))).toISOString() }) }),
      'Payment recorded.',
    );
    setPaying(false);
  }

  return (
    <>
      <div className="no-print mb-6 flex flex-wrap items-center gap-3">
        <Link href="/invoices" className="text-[13px] text-ink-2 hover:text-ink">← Invoices</Link>
        <Badge tone={inv.status === 'PAID' ? 'success' : inv.status === 'VOID' ? 'red' : draft ? 'neutral' : 'navy'}>{inv.status.toLowerCase().replace('_', ' ')}</Badge>
        {inv.overdue && <Badge tone="red">overdue</Badge>}
        <div className="ml-auto flex flex-wrap gap-2">
          {draft && can('ad_invoices.create') && <Button size="sm" onClick={() => window.confirm('Issue this invoice? It gets the next number in the series and can no longer be edited.') && void act(() => api(`/ad-invoices/${id}/issue`, { method: 'POST' }), 'Invoice issued.')}>Issue invoice</Button>}
          {draft && can('ad_invoices.update') && <Button size="sm" variant="ghost" onClick={() => window.confirm('Delete this draft?') && void api(`/ad-invoices/${id}`, { method: 'DELETE' }).then(() => (window.location.href = '/invoices'))}>Delete draft</Button>}
          {['ISSUED', 'PARTIALLY_PAID'].includes(inv.status) && can('ad_invoices.record_payment') && <Button size="sm" onClick={() => setPaying(true)}>Record payment</Button>}
          {['ISSUED', 'PARTIALLY_PAID', 'PAID'].includes(inv.status) && can('ad_invoices.void') && inv.payments.length === 0 && (
            <Button size="sm" variant="danger" onClick={() => { const r = window.prompt('Reason for voiding this invoice?'); if (r) void act(() => api(`/ad-invoices/${id}/void`, { method: 'POST', body: JSON.stringify({ reason: r }) }), 'Invoice voided; its bookings can be invoiced again.'); }}>Void</Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => window.print()}>Print / PDF</Button>
        </div>
      </div>
      <div className="no-print">{msg && <Notice tone={msg.tone}>{msg.text}</Notice>}</div>
      {!supplier && <Notice>Billing details are not configured — ask a Super Admin to complete Settings → Billing identity.</Notice>}

      {/* Printable GST invoice */}
      <article className="mx-auto max-w-[820px] border border-border bg-paper p-10 text-[12.5px] leading-relaxed print:border-0 print:p-0">
        {inv.status === 'VOID' && <p className="mb-4 border-2 border-danger py-2 text-center text-[16px] font-bold uppercase tracking-[0.3em] text-danger">Void — {inv.voidReason}</p>}
        {draft && <p className="mb-4 border border-dashed border-ink-2 py-2 text-center font-semibold uppercase tracking-[0.25em] text-ink-2">Draft — not a valid tax invoice</p>}
        <header className="flex items-start justify-between gap-6 border-b-2 border-ink pb-4">
          <div>
            <Logo width={220} />
            {supplier && (
              <div className="mt-3">
                <p className="font-semibold">{supplier.legalName}</p>
                <p className="max-w-xs text-ink-2">{supplier.address}</p>
                <p>GSTIN: <span className="font-mono">{supplier.gstin}</span>{supplier.pan ? ` · PAN: ${supplier.pan}` : ''}</p>
              </div>
            )}
          </div>
          <div className="text-right">
            <h1 className="font-serif text-[24px] font-bold uppercase tracking-wide">Tax Invoice</h1>
            <p className="mt-1 font-mono text-[13px]">{inv.invoiceNumber}</p>
            <p>Date: {draft ? '—' : fmtDate(inv.issueDate)}</p>
            <p>Due: {fmtDate(inv.dueDate)}</p>
            <p>Place of supply: {placeOfSupplyLabel(inv.placeOfSupply)}</p>
          </div>
        </header>
        <section className="grid grid-cols-2 gap-6 border-b border-border py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-2">Bill to</p>
            <p className="font-semibold">{buyer.name}</p>
            <p className="text-ink-2">{buyer.address}</p>
            {buyer.gstin && <p>GSTIN: <span className="font-mono">{buyer.gstin}</span></p>}
          </div>
          <div className="text-right text-ink-2">
            <p>Tax: {interState ? 'IGST (inter-state supply)' : 'CGST + SGST (intra-state supply)'}</p>
          </div>
        </section>
        <table className="mt-4 w-full border-collapse">
          <thead>
            <tr className="border-b border-ink text-left text-[11px] uppercase tracking-wider text-ink-2">
              <th className="py-1.5 pr-2">#</th>
              <th className="py-1.5 pr-2">Description</th>
              <th className="py-1.5 pr-2">SAC</th>
              <th className="py-1.5 pr-2 text-right">Qty</th>
              <th className="py-1.5 pr-2 text-right">Rate</th>
              <th className="py-1.5 pr-2 text-right">Discount</th>
              <th className="py-1.5 pr-2 text-right">Taxable</th>
              <th className="py-1.5 text-right">GST</th>
            </tr>
          </thead>
          <tbody>
            {inv.lines.map((l, i) => (
              <tr key={l.id} className="border-b border-border align-top">
                <td className="py-2 pr-2">{i + 1}</td>
                <td className="py-2 pr-2">{l.description}</td>
                <td className="py-2 pr-2 font-mono">{l.hsnSac}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{Number(l.quantity)}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{inr(l.unitPrice)}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{inr(l.discountAmount)}</td>
                <td className="py-2 pr-2 text-right tabular-nums">{inr(l.taxableAmount)}</td>
                <td className="py-2 text-right tabular-nums">{Number(l.gstRatePercent)}%<br />{inr(Number(l.cgstAmount) + Number(l.sgstAmount) + Number(l.igstAmount))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 flex justify-end">
          <dl className="grid w-72 grid-cols-[1fr_auto] gap-y-0.5 tabular-nums">
            <dt>Subtotal</dt><dd className="text-right">{inr(inv.subtotal)}</dd>
            <dt>Discount</dt><dd className="text-right">− {inr(inv.discountTotal)}</dd>
            <dt>Taxable value</dt><dd className="text-right">{inr(inv.taxableTotal)}</dd>
            {interState ? (<><dt>IGST</dt><dd className="text-right">{inr(inv.igstAmount)}</dd></>) : (<><dt>CGST</dt><dd className="text-right">{inr(inv.cgstAmount)}</dd><dt>SGST</dt><dd className="text-right">{inr(inv.sgstAmount)}</dd></>)}
            <dt className="border-t border-ink pt-1 font-semibold">Total</dt><dd className="border-t border-ink pt-1 text-right font-semibold">{inr(inv.grandTotal)}</dd>
            {Number(inv.amountPaid) > 0 && (<><dt>Paid</dt><dd className="text-right">{inr(inv.amountPaid)}</dd><dt className="font-semibold">Balance due</dt><dd className="text-right font-semibold">{inr(inv.balance)}</dd></>)}
          </dl>
        </div>
        <p className="mt-3 border-y border-border py-2 italic">{inv.amountInWords}</p>
        {inv.notes && <p className="mt-3">{inv.notes}</p>}
        {supplier?.bankDetails && <p className="mt-3 whitespace-pre-wrap"><span className="font-semibold">Bank details: </span>{supplier.bankDetails}</p>}
        {supplier?.invoiceFooter && <p className="mt-3 text-ink-2">{supplier.invoiceFooter}</p>}
        <p className="mt-8 text-right">For {supplier?.legalName ?? 'Trieagle Times'}<br /><span className="mt-10 inline-block border-t border-ink-2 pt-1 text-ink-2">Authorised signatory</span></p>
      </article>

      {inv.payments.length > 0 && (
        <section className="no-print mx-auto mt-8 max-w-[820px]">
          <h2 className="mb-2 text-[12px] font-semibold uppercase tracking-wider text-ink-2">Payments</h2>
          <ul className="divide-y divide-border border-y border-border bg-paper">
            {inv.payments.map((p) => (
              <li key={p.id} className="flex items-center justify-between px-3 py-2 text-[13px]">
                <span>{p.receiptNumber} · {fmtDateTime(p.paidAt)} · {p.method.replace('_', ' ').toLowerCase()}{p.reference ? ` · ${p.reference}` : ''}</span>
                <span className="flex items-center gap-4 tabular-nums">{inr(p.amount)} <Link href={`/invoices/${id}/receipt/${p.id}`} className="text-navy hover:underline">Receipt</Link></span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Drawer open={paying} title="Record payment" onClose={() => setPaying(false)}>
        <form onSubmit={pay} className="space-y-4">
          <p className="text-[13px]">Balance due: <strong>{inr(inv.balance)}</strong></p>
          <Field label="Amount (₹)" name="amount" inputMode="decimal" defaultValue={inv.balance} required pattern="\d+(\.\d{1,2})?" />
          <Select label="Method" name="method" defaultValue="BANK_TRANSFER">
            <option value="BANK_TRANSFER">Bank transfer (NEFT/RTGS/IMPS)</option>
            <option value="UPI">UPI</option>
            <option value="CHEQUE">Cheque</option>
            <option value="CASH">Cash</option>
            <option value="CARD">Card</option>
            <option value="OTHER">Other</option>
          </Select>
          <Field label="Reference (UTR / cheque no.)" name="reference" />
          <Field label="Received on" name="paidAt" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required />
          <Button type="submit">Record payment</Button>
        </form>
      </Drawer>
    </>
  );
}
