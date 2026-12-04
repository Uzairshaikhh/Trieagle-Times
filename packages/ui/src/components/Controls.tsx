import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../cx';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

const BUTTON: Record<ButtonVariant, string> = {
  primary: 'bg-navy-solid text-white hover:bg-brand-navy border border-navy',
  secondary: 'bg-paper text-ink border border-border hover:border-ink-2',
  ghost: 'bg-transparent text-ink hover:bg-neutral-50 border border-transparent',
  danger: 'bg-paper text-danger border border-danger/40 hover:bg-[#a11212] hover:text-white',
};

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' }>(
  function Button({ variant = 'primary', size = 'md', className, ...rest }, ref) {
    return (
      <button
        ref={ref}
        className={cx(
          'inline-flex items-center justify-center gap-2 rounded-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
          size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-10 px-4 text-sm',
          BUTTON[variant],
          className,
        )}
        {...rest}
      />
    );
  },
);

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
  error?: string;
}

export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field({ label, hint, error, id, className, ...rest }, ref) {
  const inputId = id ?? rest.name;
  const describedBy = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className="text-[13px] font-medium text-ink">
        {label}
      </label>
      <input
        ref={ref}
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={cx(
          'h-10 rounded-sm border bg-paper px-3 text-sm text-ink placeholder:text-ink-2/70 focus:border-navy focus:outline-none',
          error ? 'border-danger' : 'border-border',
        )}
        {...rest}
      />
      {error ? (
        <p id={`${inputId}-error`} className="text-[12px] text-danger">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-[12px] text-ink-2">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'navy' | 'red' | 'gold' | 'success' | 'warning' }) {
  const tones = {
    neutral: 'bg-neutral-50 text-ink-2 border-border',
    navy: 'bg-paper text-navy border-navy/30',
    red: 'bg-paper text-brand-red-fg border-brand-red/30',
    gold: 'bg-paper text-gold border-gold/40',
    success: 'bg-paper text-success border-success/30',
    warning: 'bg-paper text-warning border-warning/40',
  };
  return <span className={cx('inline-flex items-center rounded-xs border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide', tones[tone])}>{children}</span>;
}
