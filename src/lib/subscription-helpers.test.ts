import { describe, it, expect } from 'vitest';
import {
  parseCalendarDateToNoon,
  formatDateInputValue,
  getNextBillingDate,
} from './subscription-helpers';

describe('subscription-helpers', () => {
  it('parses YYYY-MM-DD strings at local noon to avoid timezone day shift', () => {
    const parsed = parseCalendarDateToNoon('2027-01-15');
    expect(parsed.getFullYear()).toBe(2027);
    expect(parsed.getMonth()).toBe(0);
    expect(parsed.getDate()).toBe(15);
    expect(parsed.getHours()).toBe(12);
    expect(formatDateInputValue(parsed)).toBe('2027-01-15');
  });

  it('computes next monthly billing date after reference date', () => {
    const ref = new Date(2026, 11, 29, 10, 0, 0);
    expect(getNextBillingDate('2026-12-20T12:00:00.000Z', 'monthly', ref)).toBe('2027-01-20');
    expect(getNextBillingDate('2026-12-30T12:00:00.000Z', 'monthly', ref)).toBe('2027-01-30');
  });

  it('advances old transactions past reference date without losing original day', () => {
    const ref = new Date(2026, 11, 29, 10, 0, 0);
    expect(getNextBillingDate('2026-10-15T12:00:00.000Z', 'monthly', ref)).toBe('2027-01-15');
    expect(getNextBillingDate('2026-01-31T12:00:00.000Z', 'monthly', ref)).toBe('2026-12-31');
  });

  it('clamps month-end days for shorter months and leap years', () => {
    const janRef = new Date(2027, 0, 31, 10, 0, 0);
    expect(getNextBillingDate('2027-01-31', 'monthly', janRef)).toBe('2027-02-28');

    const febLeapRef = new Date(2024, 1, 29, 10, 0, 0);
    expect(getNextBillingDate('2024-02-29', 'yearly', febLeapRef)).toBe('2025-02-28');
  });
});
