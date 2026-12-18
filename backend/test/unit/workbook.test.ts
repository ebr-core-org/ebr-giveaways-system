import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);
const { planImport, parseWorkbookDate, splitCustomer } = require('../../src/services/workbook') as typeof import('../../src/services/workbook');

const row = (n: number, values: Partial<Record<'name' | 'box' | 'type' | 'date' | 'customer' | 'txn' | 'quantity' | 'ending', string>>) => ({
  row: n,
  name: 'GY Totebag White',
  box: '34',
  type: 'Bag',
  date: '8/14/2026',
  customer: '',
  txn: 'IN',
  quantity: '3',
  ending: '3',
  ...values,
});

describe('workbook import', () => {
  it('reads mm/dd/yyyy and the long date strings a few rows hold', () => {
    expect(parseWorkbookDate('8/14/2026')?.date.toISOString()).toBe('2026-08-14T00:00:00.000Z');
    expect(parseWorkbookDate('Mon Sep 28 2026 08:00:00 GMT+0800 (Philippine Standard Time)')).toEqual({ date: new Date('2026-09-28T00:00:00Z'), fixed: true });
    expect(parseWorkbookDate('13/40/2026')).toBeNull();
  });

  it('splits a DR number or a note out of the customer name', () => {
    expect(splitCustomer('Laila Tutor (DR#53222)')).toEqual({ recipient: 'Laila Tutor', refNo: 'DR#53222', notes: '' });
    expect(splitCustomer('Ycaera (For Atty. Cartegena)')).toEqual({ recipient: 'Ycaera', refNo: '', notes: 'For Atty. Cartegena' });
    expect(splitCustomer("Ma'am Manel")).toEqual({ recipient: "Ma'am Manel", refNo: '', notes: '' });
  });

  it('merges names that differ only in capitals, and groups OUT rows into one release per recipient per day', () => {
    const plan = planImport([
      row(2, {}),
      row(3, { date: '12/15/2026', customer: "Ma'am Manel", txn: 'OUT', quantity: '1', ending: '2' }),
      row(4, { name: 'GY Cap Blue', box: '29', type: 'Key Holder', quantity: '5', ending: '5' }),
      row(5, { name: 'GY Cap Blue', box: '29', type: 'Key holder', date: '12/15/2026', customer: "Ma'am Manel", txn: 'OUT', quantity: '2', ending: '3' }),
      row(6, { box: '-', quantity: '1', ending: '1' }),
    ]);
    expect(plan.items.map((i) => [i.name, i.typeDesign, i.boxNo, i.expectedBalance])).toEqual([
      ['GY Totebag White', 'BAG', '34', 2],
      ['GY Cap Blue', 'KEY HOLDER', '29', 3],
      ['GY Totebag White', 'BAG', '', 1],
    ]);
    expect(plan.releases).toHaveLength(1);
    expect(plan.releases[0].lines.map((l) => l.quantity)).toEqual([1, 2]);
    expect(plan.fixes[0]).toMatch(/merged/);
    expect(plan.problems).toEqual([]);
  });

  it("follows the old macro: an item's first entry, with no stock yet, is its starting balance", () => {
    const plan = planImport([row(2, { txn: 'OUT', customer: 'Laila Tutor (DR#53222)', quantity: '8', ending: '8' })]);
    expect(plan.ins).toHaveLength(1);
    expect(plan.releases).toHaveLength(0);
    expect(plan.fixes[0]).toMatch(/CHECK THIS ROW/);
  });

  it('reports rows it cannot read instead of guessing', () => {
    const plan = planImport([row(2, { quantity: 'two' }), row(3, { txn: 'MOVE' })]);
    expect(plan.problems).toHaveLength(2);
  });
});
