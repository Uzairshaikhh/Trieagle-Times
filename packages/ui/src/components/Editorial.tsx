import type { ReactNode } from 'react';
import { cx } from '../cx';

/** Small uppercase section label with a short brand-red lead rule. */
export function SectionLabel({ children, className, as: Tag = 'h2' }: { children: ReactNode; className?: string; as?: 'h2' | 'h3' | 'p' }) {
  return (
    <Tag className={cx('flex items-center gap-2 text-brand-navy-fg kicker', className)}>
      <span aria-hidden className="inline-block h-[3px] w-5 bg-brand-red" />
      {children}
    </Tag>
  );
}

export function Rule({ variant = 'hairline', className }: { variant?: 'hairline' | 'heavy' | 'double'; className?: string }) {
  const v = { hairline: 'border-t border-border', heavy: 'border-t-2 border-ink', double: 'rule-double' }[variant];
  return <hr className={cx(v, 'my-0', className)} />;
}

export function Kicker({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cx('kicker text-brand-red-fg', className)}>{children}</p>;
}
