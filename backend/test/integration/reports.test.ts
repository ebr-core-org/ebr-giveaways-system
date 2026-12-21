import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

describe('reports', () => {
  it('summary as of a date, movement and released', async () => {
    const manager = await createUser({ role: 'admin', name: 'Manager' });
    const item = await createItem(manager, { name: 'GY Jacket Black', typeDesign: 'JACKET', boxNo: '47' });
    await as(manager).post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 10 }] });
    await as(manager).post('/api/releases', {
      date: '2026-12-15',
      recipient: 'Laila Tutor',
      refNo: 'DR#53220',
      reason: 'Customer promo',
      lines: [{ item: item.id, quantity: 4 }],
      approveNow: true,
    });

    const before = await as(manager).get('/api/reports/summary?asOf=2026-12-14');
    expect(before.body.rows[0]).toMatchObject({ balance: 10 });
    const after = await as(manager).get('/api/reports/summary?asOf=2026-12-15');
    expect(after.body.rows[0]).toMatchObject({ balance: 6 });

    const movement = await as(manager).get('/api/reports/movement?from=2026-12-15&to=2026-12-15');
    expect(movement.body.rows[0]).toMatchObject({ opening: 10, in: 0, out: 4, closing: 6 });

    const released = await as(manager).get('/api/reports/released?from=2026-12-01&to=2026-12-31');
    expect(released.body.rows[0]).toMatchObject({ recipient: 'Laila Tutor', refNo: 'DR#53220', quantity: 4, approvedBy: 'Manager', selfApproved: true });

    const xlsx = await as(manager).get('/api/reports/released?from=2026-12-01&to=2026-12-31&format=xlsx');
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
  });
});
