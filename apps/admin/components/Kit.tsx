'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Badge, Button, cx } from '@trieagle/ui';

export const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Submitted',
  UNDER_REVIEW: 'Under review',
  RETURNED_FOR_REVISION: 'Returned',
  APPROVED: 'Approved',
  SCHEDULED: 'Scheduled',
  PUBLISHED: 'Published',
  REJECTED: 'Rejected',
  ARCHIVED: 'Archived',
  IN_DESIGN: 'In design',
  PENDING_APPROVAL: 'Pending Super Admin approval',
  REVISION_REQUESTED: 'Revision requested',
  EDITORIAL_REVIEW: 'Editorial review',
  DESIGN_REVIEW: 'Design review',
  COMPLIANCE_REVIEW: 'Compliance review',
  READY_FOR_PRINT: 'Ready for print',
};
const STATUS_TONE: Record<string, 'neutral' | 'navy' | 'red' | 'gold' | 'success' | 'warning'> = {
  DRAFT: 'neutral',
  SUBMITTED: 'navy',
  UNDER_REVIEW: 'navy',
  RETURNED_FOR_REVISION: 'warning',
  APPROVED: 'gold',
  SCHEDULED: 'gold',
  PUBLISHED: 'success',
  REJECTED: 'red',
  ARCHIVED: 'neutral',
  IN_DESIGN: 'navy',
  PENDING_APPROVAL: 'gold',
  REVISION_REQUESTED: 'warning',
  EDITORIAL_REVIEW: 'warning',
  DESIGN_REVIEW: 'warning',
  COMPLIANCE_REVIEW: 'warning',
  READY_FOR_PRINT: 'success',
};

export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{STATUS_LABEL[status] ?? status}</Badge>;
}

export function LangBadge({ lang }: { lang: string }) {
  return (
    <span className="inline-flex h-5 min-w-7 items-center justify-center rounded-xs border border-border px-1 text-[10.5px] font-bold text-ink-2" title={lang === 'hi' ? 'Hindi' : 'English'}>
      {lang === 'hi' ? 'हि' : 'EN'}
    </span>
  );
}

export function Notice({ tone = 'error', children }: { tone?: 'error' | 'success' | 'info'; children: ReactNode }) {
  if (!children) return null;
  const t = { error: 'border-danger/40 text-danger', success: 'border-success/40 text-success', info: 'border-navy/30 text-navy' }[tone];
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={cx('mb-5 border-l-[3px] bg-paper px-4 py-2.5 text-[13px]', t)}>
      {children}
    </p>
  );
}

export function Pagination({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return <p className="mt-4 text-[12px] text-ink-2">{total} {total === 1 ? 'item' : 'items'}</p>;
  return (
    <div className="mt-4 flex items-center justify-between text-[12.5px] text-ink-2">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

/** Right-hand slide-over panel (modal). Escape closes; focus moves into the panel. */
export function Drawer({ open, title, onClose, children, width = 480 }: { open: boolean; title: string; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input, select, textarea, button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-shade/20" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className="flex h-full flex-col border-l border-border bg-paper shadow-lift" style={{ width: `min(${width}px, 100vw)` }}>
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <h2 className="font-serif text-[20px] font-semibold">{title}</h2>
          <button onClick={onClose} className="text-[13px] text-ink-2 hover:text-ink" aria-label="Close">
            Close
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}

export function TextArea({ label, hint, className, ...rest }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; hint?: string }) {
  const id = rest.id ?? rest.name;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <textarea id={id} className="min-h-20 rounded-sm border border-border bg-paper px-3 py-2 text-sm focus:border-navy focus:outline-none" {...rest} />
      {hint && <p className="text-[12px] text-ink-2">{hint}</p>}
    </div>
  );
}

export function Select({ label, children, className, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const auto = useId();
  const id = rest.id ?? rest.name ?? auto;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <select id={id} className="h-10 rounded-sm border border-border bg-paper px-2.5 text-sm focus:border-navy focus:outline-none" {...rest}>
        {children}
      </select>
    </div>
  );
}

export const th = 'border-b border-ink px-3 py-2 text-left text-[11.5px] font-semibold uppercase tracking-wider text-ink-2';
export const td = 'border-b border-border px-3 py-2.5 align-top text-[13.5px]';
