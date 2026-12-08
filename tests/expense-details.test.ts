import { describe, it, expect } from 'vitest';
import { buildSplit, validateReceipt } from '../frontend/src/expense-utils';
describe('Expense form calculations and receipt validation', () => {
  it('distributes remaining paise without losing money', () => {
    expect(
      buildSplit(
        '100',
        'equal',
        ['A', 'B', 'C'].map((name) => ({ name, amount: '' })),
      ).people.map((p) => p.amount),
    ).toEqual(['33.34', '33.33', '33.33']);
    expect(
      buildSplit(
        '0.01',
        'equal',
        ['A', 'B'].map((name) => ({ name, amount: '' })),
      ).people.map((p) => p.amount),
    ).toEqual(['0.01', '0.00']);
  });
  it('validates custom shares, names and positive totals', () => {
    expect(() =>
      buildSplit('100', 'custom', [
        { name: 'A', amount: '50' },
        { name: 'B', amount: '49.99' },
      ]),
    ).toThrow('add up');
    expect(() =>
      buildSplit('0', 'equal', [
        { name: 'A', amount: '' },
        { name: 'B', amount: '' },
      ]),
    ).toThrow('greater than zero');
    expect(() =>
      buildSplit('100', 'equal', [
        { name: 'A', amount: '' },
        { name: ' ', amount: '' },
      ]),
    ).toThrow('name');
    expect(
      buildSplit('100', 'custom', [
        { name: 'A', amount: '20.25' },
        { name: 'B', amount: '79.75' },
      ]).people[1].amount,
    ).toBe('79.75');
  });
  it('rejects disguised images and files larger than 5 MB', async () => {
    await expect(
      validateReceipt(new File(['not an image'], 'fake.png', { type: 'image/png' })),
    ).rejects.toThrow('valid JPEG');
    await expect(
      validateReceipt(new File([new Uint8Array(5242881)], 'large.png', { type: 'image/png' })),
    ).rejects.toThrow('5 MB');
    await expect(
      validateReceipt(
        new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'receipt.png', {
          type: 'image/png',
        }),
      ),
    ).resolves.toBeUndefined();
  });
});
