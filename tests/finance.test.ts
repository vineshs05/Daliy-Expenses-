import { describe, it, expect } from 'vitest';
import {
  paise,
  decimal,
  sum,
  money,
  percent,
  periodStart,
  periodEnd,
  quickParse,
  type RecordRow,
} from '../frontend/src/lib';
describe('Exact money and calendar boundaries', () => {
  it('adds decimal values exactly', () =>
    expect(decimal(paise('0.10') + paise('0.20'))).toBe('0.30'));
  it('keeps totals beyond JS safe integer precision', () =>
    expect(
      decimal(sum(Array.from({ length: 100 }, () => ({ amount: '999999999999.99' }) as RecordRow))),
    ).toBe('99999999999999.00'));
  it('formats Indian rupees and negative balances', () => {
    expect(money('123456.50')).toBe('₹1,23,456.50');
    expect(money(-12345n)).toBe('−₹123.45');
  });
  it('rejects sub-paise values and exponent notation', () => {
    expect(() => paise('1.001')).toThrow();
    expect(() => paise('1e3')).toThrow();
  });
  it('computes budget thresholds without float addition', () =>
    expect(percent(1000000n, 1500000n)).toBe(66.67));
  it('uses Monday to Sunday across year boundaries', () => {
    expect(periodStart('2026-01-01', 'weekly')).toBe('2025-12-29');
    expect(periodEnd('2026-01-01', 'weekly')).toBe('2026-01-04');
  });
  it('supports leap-year month boundaries', () =>
    expect(periodEnd('2024-02-03', 'monthly')).toBe('2024-02-29'));
  it('parses quick entry into a confirmation draft', () =>
    expect(quickParse('Spent 150 on lunch using UPI today.', '2026-12-01')).toMatchObject({
      amount: '150',
      title: 'lunch',
      category: 'Food & Dining',
      payment_method: 'UPI',
      date: '2026-12-01',
    }));
  it('supports yesterday across month boundaries', () =>
    expect(quickParse('Paid 42 for coffee yesterday', '2026-03-01').date).toBe('2026-02-28'));
});
