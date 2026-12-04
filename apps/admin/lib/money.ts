/** Formats a rupee amount string ("12345.5") as ₹12,345.50 using Indian digit grouping. */
export function inr(v: string | number | null | undefined, opts: { decimals?: boolean } = {}) {
  const n = Number(v ?? 0);
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: opts.decimals === false ? 0 : 2, maximumFractionDigits: opts.decimals === false ? 0 : 2 }).format(n);
}
export const paiseToInr = (p: number) => inr(p / 100);
