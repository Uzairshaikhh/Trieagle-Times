import { describe, expect, it } from 'vitest';
import { defaultPeriodEnd, halfMonthOf, periodLabel, periodProblem } from './issue-period.js';

describe('issue periods', () => {
  it('defaults to the 15th or the last day of the month', () => {
    expect(defaultPeriodEnd('2026-12-01')).toBe('2026-12-15');
    expect(defaultPeriodEnd('2026-12-15')).toBe('2026-12-15');
    expect(defaultPeriodEnd('2026-12-16')).toBe('2026-12-31');
    expect(defaultPeriodEnd('2026-11-16')).toBe('2026-11-30');
    expect(defaultPeriodEnd('2027-02-16')).toBe('2027-02-28');
    expect(defaultPeriodEnd('2028-02-20')).toBe('2028-02-29');
  });
  it('finds the half-month around a date', () => {
    expect(halfMonthOf('2026-12-09')).toEqual({ start: '2026-12-01', end: '2026-12-15' });
    expect(halfMonthOf('2026-12-21')).toEqual({ start: '2026-12-16', end: '2026-12-31' });
  });
  it('prints ranges in English and Hindi', () => {
    expect(periodLabel('2026-12-01', '2026-12-15', 'en')).toBe('1–15 December 2026');
    expect(periodLabel('2026-12-16T00:00:00.000Z', '2026-12-31T00:00:00.000Z', 'en')).toBe('16–31 December 2026');
    expect(periodLabel('2026-12-01', '2026-12-15', 'hi')).toBe('1–15 दिसंबर 2026');
    expect(periodLabel('2026-12-25', '2027-01-08', 'en')).toBe('25 December 2026 – 8 January 2027');
    expect(periodLabel('2026-11-25', '2026-12-08', 'en')).toBe('25 November – 8 December 2026');
  });
  it('prints a single date when there is no range', () => {
    expect(periodLabel('2026-12-09', null, 'en')).toBe('9 December 2026');
    expect(periodLabel('2026-12-09', '2026-12-09', 'en', { weekday: true })).toBe('Wednesday, 9 December 2026');
  });
  it('checks ranges', () => {
    expect(periodProblem('2026-12-01', '2026-12-15')).toBeNull();
    expect(periodProblem('2026-12-15', '2026-12-01')).toMatch(/before/);
    expect(periodProblem('2026-01-01', '2026-06-01')).toMatch(/two months/);
  });
});
