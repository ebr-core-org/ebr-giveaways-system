import { createRequire } from 'node:module';
import { describe, it, expect } from 'vitest';

const require = createRequire(import.meta.url);
const { walkLedger } = require('../../src/services/stock.service') as typeof import('../../src/services/stock.service');

describe('walkLedger', () => {
  it('adds IN, deducts OUT', () => {
    const { balance, steps, firstNegative } = walkLedger([
      { type: 'IN', quantity: 10 },
      { type: 'OUT', quantity: 3 },
      { type: 'IN', quantity: 2 },
    ]);
    expect(steps.map((s) => s.endingBalance)).toEqual([10, 7, 9]);
    expect(balance).toBe(9);
    expect(firstNegative).toBe(-1);
  });

  it('sets the balance to a physical count and records the change', () => {
    const { balance, steps } = walkLedger([
      { type: 'IN', quantity: 10 },
      { type: 'ADJUST', quantity: 0, countedQuantity: 8 },
      { type: 'OUT', quantity: 1 },
    ]);
    expect(steps[1]).toEqual({ endingBalance: 8, adjustment: -2 });
    expect(balance).toBe(7);
  });

  it('finds the first entry that goes below zero', () => {
    const { firstNegative } = walkLedger([
      { type: 'IN', quantity: 1 },
      { type: 'OUT', quantity: 2 },
      { type: 'IN', quantity: 5 },
    ]);
    expect(firstNegative).toBe(1);
  });

  it('starts from nothing', () => {
    expect(walkLedger([])).toEqual({ balance: 0, firstNegative: -1, steps: [] });
  });
});
