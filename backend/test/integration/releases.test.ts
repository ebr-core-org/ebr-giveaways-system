import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

type TestUser = Awaited<ReturnType<typeof createUser>>;

async function stocked(user: TestUser, quantity: number, overrides = {}) {
  const item = await createItem(user, overrides);
  const res = await as(user).post('/api/stock/receive', { date: '2026-12-01', source: 'Goodyear promo kit', lines: [{ item: item.id, quantity }] });
  expect(res.status).toBe(201);
  return item;
}

const stockOf = async (id: unknown) => {
  const item = await Item.findById(id).lean();
  return { balance: item!.balance, pending: item!.pending };
};

const request = (item: { id: string }, quantity: number, extra = {}) => ({
  date: '2026-12-15',
  recipient: "Ma'am Manel",
  refNo: 'DR#53222',
  requestedBy: 'Salesman Ryan',
  reason: 'Customer promo',
  lines: [{ item: item.id, quantity }],
  ...extra,
});

describe('release requests and approval', () => {
  let manager: TestUser;
  let encoder: TestUser;
  beforeEach(async () => {
    manager = await createUser({ role: 'admin' });
    encoder = await createUser();
  });

  it("holds stock while pending, and takes it out when the manager approves", async () => {
    const item = await stocked(encoder, 10);
    const filed = await as(encoder).post('/api/releases', request(item, 3));
    expect(filed.status).toBe(201);
    expect(filed.body.release).toMatchObject({ status: 'pending', releaseNo: 'REL-00001', recipient: "Ma'am Manel" });
    expect(await stockOf(item.id)).toEqual({ balance: 10, pending: 3 });
    expect(await Transaction.countDocuments({ type: 'OUT' })).toBe(0);

    const approved = await as(manager, 'giveaways', encoder).post(`/api/releases/${filed.body.release._id}/approve`);
    expect(approved.status).toBe(200);
    expect(approved.body.release).toMatchObject({ status: 'approved', selfApproved: false });
    expect(await stockOf(item.id)).toEqual({ balance: 7, pending: 0 });
    const out = await Transaction.findOne({ type: 'OUT' }).lean();
    expect(out).toMatchObject({ quantity: 3, endingBalance: 7 });
    expect(out!.date.toISOString()).toBe('2026-12-15T00:00:00.000Z');
    expect(await AuditLog.countDocuments({ action: 'release.approve' })).toBe(1);
  });

  it("won't promise more than is available, counting other pending requests", async () => {
    const item = await stocked(encoder, 5);
    expect((await as(encoder).post('/api/releases', request(item, 4))).status).toBe(201);
    const second = await as(encoder).post('/api/releases', request(item, 2));
    expect(second.status).toBe(409);
    expect(second.body.message).toMatch(/only 5 in stock, but pending requests already hold 6/);
    expect(await stockOf(item.id)).toEqual({ balance: 5, pending: 4 });
  });

  it('lets only the manager approve, reject or void', async () => {
    const item = await stocked(encoder, 5);
    const { body } = await as(encoder).post('/api/releases', request(item, 1));
    const id = body.release._id;
    expect((await as(encoder).post(`/api/releases/${id}/approve`)).status).toBe(403);
    expect((await as(encoder).post(`/api/releases/${id}/reject`, { note: 'no' })).status).toBe(403);
    expect((await as(encoder).post('/api/releases', request(item, 1, { approveNow: true }))).status).toBe(403);
  });

  it('frees the hold when a request is rejected (with a reason) or cancelled', async () => {
    const item = await stocked(encoder, 5);
    const a = (await as(encoder).post('/api/releases', request(item, 2))).body.release._id;
    const b = (await as(encoder).post('/api/releases', request(item, 1))).body.release._id;
    expect((await as(manager, 'giveaways', encoder).post(`/api/releases/${a}/reject`, {})).status).toBe(400);
    expect((await as(manager, 'giveaways', encoder).post(`/api/releases/${a}/reject`, { note: 'Out of season' })).body.release.status).toBe('rejected');
    expect((await as(encoder).post(`/api/releases/${b}/cancel`)).body.release.status).toBe('cancelled');
    expect(await stockOf(item.id)).toEqual({ balance: 5, pending: 0 });
    // A decided request can't be decided again.
    expect((await as(manager, 'giveaways', encoder).post(`/api/releases/${a}/approve`)).status).toBe(409);
  });

  it("doesn't let an encoder cancel a request the manager filed from their stock", async () => {
    const item = await stocked(encoder, 5);
    const id = (await as(manager, 'giveaways', encoder).post('/api/releases', request(item, 1))).body.release._id;
    expect((await as(encoder).post(`/api/releases/${id}/cancel`)).status).toBe(403);
  });

  it('lets the manager release directly, recorded as self-approved', async () => {
    const item = await stocked(manager, 5);
    const res = await as(manager).post('/api/releases', request(item, 2, { approveNow: true }));
    expect(res.status).toBe(201);
    expect(res.body.release).toMatchObject({ status: 'approved', selfApproved: true });
    expect(await stockOf(item.id)).toEqual({ balance: 3, pending: 0 });
  });

  it('voiding an approved release puts the stock back', async () => {
    const item = await stocked(manager, 5);
    const id = (await as(manager).post('/api/releases', request(item, 2, { approveNow: true }))).body.release._id;
    expect((await as(manager).post(`/api/releases/${id}/void`, { note: 'Wrong item' })).body.release.status).toBe('voided');
    expect(await stockOf(item.id)).toEqual({ balance: 5, pending: 0 });
    expect(await Transaction.countDocuments({ type: 'OUT' })).toBe(0);
  });

  it('adds up the same item on two lines', async () => {
    const item = await stocked(encoder, 5);
    const res = await as(encoder).post('/api/releases', { ...request(item, 1), lines: [{ item: item.id, quantity: 1 }, { item: item.id, quantity: 2 }] });
    expect(res.body.release.lines).toHaveLength(1);
    expect(res.body.release.lines[0].quantity).toBe(3);
  });

  it('refuses archived items, a missing recipient and unknown reasons', async () => {
    const item = await stocked(encoder, 5);
    expect((await as(encoder).post('/api/releases', request(item, 1, { recipient: ' ' }))).status).toBe(400);
    expect((await as(encoder).post('/api/releases', request(item, 1, { reason: 'Because' }))).status).toBe(400);
    await Item.updateOne({ _id: item._id }, { archivedAt: new Date() });
    expect((await as(encoder).post('/api/releases', request(item, 1))).status).toBe(400);
  });
});

describe('stock in, counts and rollback', () => {
  it('keeps back-dated entries in order and refuses a rollback that would go below zero', async () => {
    const manager = await createUser({ role: 'admin' });
    const item = await stocked(manager, 5);
    await as(manager).post('/api/releases', request(item, 4, { approveNow: true }));
    // A late IN dated before the release still lands in date order.
    await as(manager).post('/api/stock/receive', { date: '2026-12-10', lines: [{ item: item.id, quantity: 3 }] });
    const ledger = await Transaction.find({ item: item._id }).sort({ date: 1, _id: 1 }).lean();
    expect(ledger.map((e) => [e.type, e.endingBalance])).toEqual([['IN', 5], ['IN', 8], ['OUT', 4]]);

    // Without the first IN (5), only 3 are in stock when the release of 4 goes out on the 15th.
    const first = ledger[0];
    const res = await as(manager).delete(`/api/stock/${first._id}`);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/less than 0 in stock on 2026-12-15/);
    expect(await stockOf(item.id)).toEqual({ balance: 4, pending: 0 });
  });

  it('a physical count sets the balance', async () => {
    const encoder = await createUser();
    const item = await stocked(encoder, 10);
    const res = await as(encoder).post('/api/stock/count', { item: item.id, date: '2026-12-16', countedQuantity: 7 });
    expect(res.status).toBe(201);
    expect(res.body.entry).toMatchObject({ type: 'ADJUST', adjustment: -3, quantity: 3, endingBalance: 7 });
    expect(await stockOf(item.id)).toEqual({ balance: 7, pending: 0 });
  });

  it('only the manager rolls back entries, and never a release', async () => {
    const manager = await createUser({ role: 'admin' });
    const encoder = await createUser();
    const item = await stocked(manager, 5);
    await as(manager).post('/api/releases', request(item, 1, { approveNow: true }));
    const [inEntry, outEntry] = await Transaction.find({ item: item._id }).sort({ date: 1 }).lean();
    expect((await as(encoder).delete(`/api/stock/${inEntry._id}`)).status).toBe(403);
    expect((await as(manager).delete(`/api/stock/${outEntry._id}`)).status).toBe(409);
  });

  it("refuses future dates", async () => {
    const encoder = await createUser();
    const item = await createItem(encoder);
    const res = await as(encoder).post('/api/stock/receive', { date: '2999-01-01', lines: [{ item: item.id, quantity: 1 }] });
    expect(res.status).toBe(400);
  });
});
