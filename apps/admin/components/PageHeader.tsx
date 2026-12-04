import type { ReactNode } from 'react';

export function PageHeader({ kicker, title, description, actions }: { kicker?: ReactNode; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-8 flex items-end justify-between gap-6 border-b border-border pb-5">
      <div>
        {kicker && <p className="kicker text-brand-red-fg">{kicker}</p>}
        <h1 className="mt-1 font-serif text-[30px] font-semibold leading-tight text-ink">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[14px] text-ink-2">{description}</p>}
      </div>
      {actions}
    </div>
  );
}
