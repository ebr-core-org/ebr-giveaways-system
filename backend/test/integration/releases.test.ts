import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Release = require('../../src/models/Release') as typeof import('../../src/models/Release');
const { removeApprovals } = require('../../src/services/approvalCleanup.service') as typeof import('../../src/services/approvalCleanup.service');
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

const stockOf = async (id: unknown) => (await Item.findById(id).lean())!.balance;

const request = (item: { id: string }, quantity: number, extra = {}) => ({
  date: '2026-12-15',
  recipient: "Ma'am Manel",
  refNo: 'DR#53222',
  requestedBy: 'Salesman Ryan',
  approvedBy: 'Sir EBR',
  reason: 'Customer promo',
  lines: [{ item: item.id, quantity }],
  ...extra,
});

describe('releases', () => {
  let encoder: TestUser;
  beforeEach(async () => {
    encoder = await createUser();
  });

  it('takes the items out of stock at once, and keeps the name of who approved it', async () => {
    const item = await stocked(encoder, 10);
    const res = await as(encoder).post('/api/releases', request(item, 3));
    expect(res.status).toBe(201);
    expect(res.body.release).toMatchObject({ status: 'released', releaseNo: 'REL-00001', recipient: "Ma'am Manel", approvedBy: 'Sir EBR' });
    expect((await as(encoder).get('/api/releases?search=sir ebr')).body.total).toBe(1);
    expect(await stockOf(item.id)).toBe(7);
    const out = await Transaction.findOne({ type: 'OUT' }).lean();
    expect(out).toMatchObject({ quantity: 3, endingBalance: 7 });
    expect(out!.date.toISOString()).toBe('2026-12-15T00:00:00.000Z');
    expect(String(res.body.release.lines[0].transaction)).toBe(String(out!._id));
    expect(await AuditLog.countDocuments({ action: 'release.create' })).toBe(1);
  });

  it("won't release more than is in stock, and saves nothing then", async () => {
    const item = await stocked(encoder, 5);
    expect((await as(encoder).post('/api/releases', request(item, 4))).status).toBe(201);
    const second = await as(encoder).post('/api/releases', request(item, 2));
    expect(second.status).toBe(409);
    expect(second.body.message).toMatch(/less than 0 in stock/);
    expect(await stockOf(item.id)).toBe(1);
    expect((await as(encoder).get('/api/releases')).body.total).toBe(1);
  });

  it('lets a user void their own release, with a reason, which puts the stock back', async () => {
    const item = await stocked(encoder, 5);
    const id = (await as(encoder).post('/api/releases', request(item, 2))).body.release._id;
    expect((await as(encoder).post(`/api/releases/${id}/void`, {})).status).toBe(400);
    expect((await as(encoder).post(`/api/releases/${id}/void`, { note: 'Wrong item' })).body.release).toMatchObject({ status: 'voided', voidNote: 'Wrong item' });
    expect(await stockOf(item.id)).toBe(5);
    expect(await Transaction.countDocuments({ type: 'OUT' })).toBe(0);
    expect((await as(encoder).post(`/api/releases/${id}/void`, { note: 'Again' })).status).toBe(409);
  });

  it('corrects the details of a release without moving stock, and logs the old and new values', async () => {
    const item = await stocked(encoder, 5);
    const id = (await as(encoder).post('/api/releases', request(item, 2))).body.release._id;
    const res = await as(encoder).patch(`/api/releases/${id}`, { recipient: ' Laila Tutor ', approvedBy: 'Sir Ryan', reason: 'Event', notes: 'For the booth' });
    expect(res.status).toBe(200);
    expect(res.body.release).toMatchObject({ recipient: 'Laila Tutor', approvedBy: 'Sir Ryan', reason: 'Event', notes: 'For the booth', refNo: 'DR#53222', editedBy: { name: encoder.name } });
    expect(res.body.release.editedAt).toBeTruthy();
    expect(await Transaction.findOne({ type: 'OUT' }).lean()).toMatchObject({ quantity: 2, endingBalance: 3, notes: 'For the booth' });
    expect(await stockOf(item.id)).toBe(3);
    const log = await AuditLog.find({ action: 'release.update' }).lean();
    expect(log).toHaveLength(1);
    expect(log[0].changes).toEqual({
      recipient: { from: "Ma'am Manel", to: 'Laila Tutor' },
      approvedBy: { from: 'Sir EBR', to: 'Sir Ryan' },
      reason: { from: 'Customer promo', to: 'Event' },
      notes: { from: '', to: 'For the booth' },
    });

    // Saving the same values again is not an edit.
    expect((await as(encoder).patch(`/api/releases/${id}`, { recipient: 'Laila Tutor' })).status).toBe(200);
    expect(await AuditLog.countDocuments({ action: 'release.update' })).toBe(1);
  });

  it('refuses edits that empty a required detail, touch the stock, or are to a voided release', async () => {
    const item = await stocked(encoder, 5);
    const id = (await as(encoder).post('/api/releases', request(item, 2))).body.release._id;
    const edit = async (body: object) => (await as(encoder).patch(`/api/releases/${id}`, body)).status;
    expect(await edit({ recipient: ' ' })).toBe(400);
    expect(await edit({ approvedBy: '' })).toBe(400);
    expect(await edit({ reason: 'Because' })).toBe(400);
    expect(await edit({ date: '2026-12-16' })).toBe(400);
    expect(await edit({ lines: [{ item: item.id, quantity: 1 }] })).toBe(400);
    await as(encoder).post(`/api/releases/${id}/void`, { note: 'Wrong item' });
    expect(await edit({ recipient: 'Ana' })).toBe(409);
    expect((await Release.findById(id).lean())!.recipient).toBe("Ma'am Manel");
    expect(await AuditLog.countDocuments({ action: 'release.update' })).toBe(0);
  });

  it('lets an imported release without an approver, or with a reason from another section, be edited', async () => {
    const item = await stocked(encoder, 5);
    const id = (await as(encoder).post('/api/releases', request(item, 2))).body.release._id;
    await Release.updateOne({ _id: id }, { approvedBy: '', reason: 'Office use' });
    const res = await as(encoder).patch(`/api/releases/${id}`, { recipient: 'Ana', approvedBy: '', reason: 'Office use' });
    expect(res.status).toBe(200);
    expect(res.body.release).toMatchObject({ recipient: 'Ana', approvedBy: '', reason: 'Office use' });
  });

  it('adds up the same item on two lines', async () => {
    const item = await stocked(encoder, 5);
    const res = await as(encoder).post('/api/releases', { ...request(item, 1), lines: [{ item: item.id, quantity: 1 }, { item: item.id, quantity: 2 }] });
    expect(res.body.release.lines).toHaveLength(1);
    expect(res.body.release.lines[0].quantity).toBe(3);
  });

  it('refuses archived items, a missing recipient or approver, and unknown reasons', async () => {
    const item = await stocked(encoder, 5);
    expect((await as(encoder).post('/api/releases', request(item, 1, { recipient: ' ' }))).status).toBe(400);
    expect((await as(encoder).post('/api/releases', request(item, 1, { approvedBy: ' ' }))).status).toBe(400);
    expect((await as(encoder).post('/api/releases', request(item, 1, { reason: 'Because' }))).status).toBe(400);
    await Item.updateOne({ _id: item._id }, { archivedAt: new Date() });
    expect((await as(encoder).post('/api/releases', request(item, 1))).status).toBe(400);
  });

  it('brings releases from when they needed approval into the two statuses, once', async () => {
    const item = await stocked(encoder, 5);
    const old = (releaseNo: string, status: string, extra = {}) => ({ releaseNo, status, owner: encoder._id, section: 'giveaways', recipient: 'Ana', reason: 'Other', date: new Date('2026-12-10'), lines: [{ item: item._id, quantity: 1 }], createdBy: encoder._id, selfApproved: false, decisionNote: '', ...extra });
    await Release.collection.insertMany([
      old('REL-1', 'approved', { decidedBy: encoder._id, decidedAt: new Date() }),
      old('REL-2', 'pending'),
      old('REL-3', 'rejected', { decidedBy: encoder._id, decidedAt: new Date('2026-12-11'), decisionNote: 'Out of season' }),
      old('REL-4', 'cancelled', { decidedBy: encoder._id, decidedAt: new Date() }),
      old('REL-5', 'voided', { voidedBy: encoder._id, voidedAt: new Date(), decisionNote: 'Wrong item' }),
    ]);
    await Item.collection.updateOne({ _id: item._id }, { $set: { pending: 1 } });

    expect(await removeApprovals()).toBe(4);
    const all = await Release.collection.find().sort({ releaseNo: 1 }).toArray();
    expect(all.map((r) => r.status)).toEqual(['released', 'voided', 'voided', 'voided', 'voided']);
    expect(all.map((r) => r.voidNote)).toEqual(['', expect.stringMatching(/waiting for approval/), expect.stringMatching(/rejected.*Out of season/), expect.stringMatching(/cancelled/), 'Wrong item']);
    expect(all[0].voidedAt).toBeUndefined();
    expect(all[2].voidedAt).toEqual(new Date('2026-12-11'));
    expect(all.some((r) => 'decidedBy' in r || 'selfApproved' in r || 'decisionNote' in r)).toBe(false);
    expect(await Item.collection.findOne({ _id: item._id })).not.toHaveProperty('pending');
    expect(await removeApprovals()).toBe(0);
    expect(await stockOf(item.id)).toBe(5);
  });
});

describe('stock in, counts and rollback', () => {
  it('keeps back-dated entries in order and refuses a rollback that would go below zero', async () => {
    const encoder = await createUser();
    const item = await stocked(encoder, 5);
    await as(encoder).post('/api/releases', request(item, 4));
    // A late IN dated before the release still lands in date order.
    await as(encoder).post('/api/stock/receive', { date: '2026-12-10', lines: [{ item: item.id, quantity: 3 }] });
    const ledger = await Transaction.find({ item: item._id }).sort({ date: 1, _id: 1 }).lean();
    expect(ledger.map((e) => [e.type, e.endingBalance])).toEqual([['IN', 5], ['IN', 8], ['OUT', 4]]);

    // Without the first IN (5), only 3 are in stock when the release of 4 goes out on the 15th.
    const first = ledger[0];
    const res = await as(encoder).delete(`/api/stock/${first._id}`);
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/less than 0 in stock on 2026-12-15/);
    expect(await stockOf(item.id)).toBe(4);
  });

  it('keeps an optional BRR number on stock received', async () => {
    const encoder = await createUser();
    const item = await createItem(encoder);
    const receive = (extra = {}) => as(encoder).post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 1 }], ...extra });
    expect((await receive({ refNo: ' BRR#46980 ' })).body.entries[0].refNo).toBe('BRR#46980');
    const without = await receive();
    expect(without.status).toBe(201);
    expect(without.body.entries[0].refNo).toBe('');
  });

  it('a physical count sets the balance', async () => {
    const encoder = await createUser();
    const item = await stocked(encoder, 10);
    const res = await as(encoder).post('/api/stock/count', { item: item.id, date: '2026-12-16', countedQuantity: 7 });
    expect(res.status).toBe(201);
    expect(res.body.entry).toMatchObject({ type: 'ADJUST', adjustment: -3, quantity: 3, endingBalance: 7 });
    expect(await stockOf(item.id)).toBe(7);
  });

  it('lets a user roll back their own entries, but never a release', async () => {
    const encoder = await createUser();
    const other = await createUser();
    const item = await stocked(encoder, 5);
    const spare = await stocked(encoder, 2);
    await as(encoder).post('/api/releases', request(item, 1));
    const [inEntry, outEntry] = await Transaction.find({ item: item._id }).sort({ date: 1 }).lean();
    expect((await as(other).delete(`/api/stock/${inEntry._id}`)).status).toBe(404);
    expect((await as(encoder).delete(`/api/stock/${outEntry._id}`)).status).toBe(409);
    const spareEntry = await Transaction.findOne({ item: spare._id }).lean();
    expect((await as(encoder).delete(`/api/stock/${spareEntry!._id}`)).status).toBe(204);
    expect(await stockOf(spare.id)).toBe(0);
  });

  it("refuses future dates", async () => {
    const encoder = await createUser();
    const item = await createItem(encoder);
    const res = await as(encoder).post('/api/stock/receive', { date: '2999-01-01', lines: [{ item: item.id, quantity: 1 }] });
    expect(res.status).toBe(400);
  });
});
