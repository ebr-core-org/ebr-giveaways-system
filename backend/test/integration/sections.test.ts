import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
const { dropOldItemIndexes } = require('../../src/services/indexes.service') as typeof import('../../src/services/indexes.service');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

type TestUser = Awaited<ReturnType<typeof createUser>>;
const PEN = { name: 'Ballpen Blue', typeDesign: 'PEN', boxNo: '1' };
const idsOf = (res: { body: { items: { _id: string }[] } }) => res.body.items.map((i) => i._id);

describe('each user has their own Giveaways and Office Supplies', () => {
  let admin: TestUser;
  let cedav: TestUser;
  let maria: TestUser;
  beforeEach(async () => {
    admin = await createUser({ role: 'admin', name: 'Admin' });
    cedav = await createUser({ name: 'Cedav Caryl' });
    maria = await createUser({ name: 'Maria Cruz' });
  });

  it('lets an encoder work in both sections, each with its own items and item numbers', async () => {
    const ga = await as(cedav, 'giveaways').post('/api/items', PEN);
    const os = await as(cedav, 'office').post('/api/items', PEN);
    expect(ga.body.item).toMatchObject({ itemId: 'GA-00001', section: 'giveaways', owner: cedav.id });
    expect(os.body.item).toMatchObject({ itemId: 'OS-00001', section: 'office', owner: cedav.id });
    expect(idsOf(await as(cedav, 'giveaways').get('/api/items'))).toEqual([ga.body.item._id]);
    expect(idsOf(await as(cedav, 'office').get('/api/items'))).toEqual([os.body.item._id]);
    // Without a section (or an unknown one): Giveaways.
    expect(idsOf(await as(cedav, 'nonsense').get('/api/items'))).toEqual([ga.body.item._id]);
  });

  it('allows two users the same item, never with the same item number', async () => {
    expect((await as(cedav).post('/api/items', PEN)).body.item.itemId).toBe('GA-00001');
    const second = await as(maria).post('/api/items', PEN);
    expect(second.status).toBe(201);
    expect(second.body.item.itemId).toBe('GA-00002');
    expect((await as(maria).post('/api/items', PEN)).status).toBe(409);
  });

  it("never shows or changes another encoder's stock, whoever they ask for", async () => {
    const item = await createItem(cedav);
    await as(cedav).post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] });
    const filed = await as(cedav).post('/api/releases', { date: '2026-12-02', recipient: 'Ana', approvedBy: 'Sir EBR', reason: 'Employee', lines: [{ item: item.id, quantity: 1 }] });
    const releaseId = filed.body.release._id;

    // X-Owner is for the admin only: an encoder's is ignored.
    const spy = as(maria, 'giveaways', cedav);
    expect((await spy.get('/api/items')).body.total).toBe(0);
    expect((await spy.get('/api/stock')).body.total).toBe(0);
    expect((await spy.get('/api/releases')).body.total).toBe(0);
    expect((await spy.get('/api/items/facets')).body.boxes).toEqual([]);
    expect((await spy.get('/api/dashboard')).body).toMatchObject({ itemCount: 0, releasedThisMonth: 0, recent: [] });
    for (const report of ['summary?asOf=2026-12-31', 'movement?from=2026-12-01&to=2026-12-31', 'released?from=2026-12-01&to=2026-12-31']) {
      expect((await spy.get(`/api/reports/${report}`)).body.rows).toEqual([]);
    }
    expect((await spy.get(`/api/items/${item.id}`)).status).toBe(404);
    expect((await spy.patch(`/api/items/${item.id}`, { notes: 'x' })).status).toBe(404);
    expect((await spy.get(`/api/releases/${releaseId}`)).status).toBe(404);
    expect((await spy.post(`/api/releases/${releaseId}/void`, { note: 'x' })).status).toBe(404);
    expect((await spy.post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] })).status).toBe(400);
    expect((await spy.post('/api/stock/count', { item: item.id, date: '2026-12-01', countedQuantity: 9 })).status).toBe(400);
    expect((await spy.post('/api/releases', { recipient: 'Ana', approvedBy: 'Sir EBR', reason: 'Employee', lines: [{ item: item.id, quantity: 1 }] })).status).toBe(400);
    expect((await spy.get('/api/owners')).status).toBe(403);
    expect(await Item.findById(item._id).lean()).toMatchObject({ balance: 4, notes: '' });
  });

  it('has its own release reasons in each section', async () => {
    const release = async (section: string, reason: string) => {
      const item = await createItem(cedav, { section });
      await as(cedav, section).post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] });
      return (await as(cedav, section).post('/api/releases', { recipient: 'Ana', approvedBy: 'Sir EBR', reason, lines: [{ item: item.id, quantity: 1 }] })).status;
    };
    expect(await release('office', 'Office use')).toBe(201);
    expect(await release('giveaways', 'Customer promo')).toBe(201);
    expect(await release('office', 'Customer promo')).toBe(400);
    expect(await release('giveaways', 'Office use')).toBe(400);
  });

  it("won't use an item from the user's other section", async () => {
    const item = await createItem(cedav, { section: 'giveaways' });
    const office = as(cedav, 'office');
    expect((await office.get(`/api/items/${item.id}`)).status).toBe(404);
    expect((await office.post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] })).status).toBe(400);
    expect(await Transaction.countDocuments()).toBe(0);
  });

  it("lets the admin open anyone's stock, and void there", async () => {
    const item = await createItem(cedav, { section: 'office' });
    await as(cedav, 'office').post('/api/stock/receive', { date: '2026-12-01', source: 'National Book Store', lines: [{ item: item.id, quantity: 20 }] });
    const filed = await as(cedav, 'office').post('/api/releases', { date: '2026-12-02', recipient: 'Accounting', approvedBy: 'Sir EBR', reason: 'Office use', lines: [{ item: item.id, quantity: 4 }] });
    const url = `/api/releases/${filed.body.release._id}`;

    // Only with both the right user and the right section open.
    expect((await as(admin, 'office', maria).get(url)).status).toBe(404);
    expect((await as(admin, 'giveaways', cedav).get(url)).status).toBe(404);
    expect((await as(admin, 'office').get(url)).status).toBe(404);
    expect((await as(admin, 'office', cedav).get(url)).status).toBe(200);

    const entries = await Transaction.find().lean();
    expect(entries.map((e) => [e.type, String(e.owner), e.section])).toEqual([['IN', cedav.id, 'office'], ['OUT', cedav.id, 'office']]);
    expect((await as(cedav, 'office').get('/api/dashboard')).body).toMatchObject({ itemCount: 1, releasedThisMonth: 4 });
    expect((await as(cedav, 'office').get('/api/reports/released?from=2026-12-01&to=2026-12-31')).body.rows).toHaveLength(1);

    const xlsx = await as(admin, 'office', cedav).get('/api/reports/summary?asOf=2026-12-31&format=xlsx');
    expect(xlsx.headers['content-disposition']).toContain('Office_Supplies_Cedav_Caryl_Summary_2026-12-31.xlsx');

    expect((await as(admin, 'office', cedav).post(`${url}/void`, { note: 'Wrong item' })).status).toBe(200);
    // The Activity log says whose stock it was, and filters by it.
    expect(await AuditLog.findOne({ action: 'release.void' }).lean()).toMatchObject({ section: 'office', actor: { name: 'Admin' }, owner: { name: 'Cedav Caryl' } });
    expect((await as(admin).get(`/api/audit?owner=${cedav.id}&type=release`)).body.total).toBe(2);
    expect((await as(admin).get(`/api/audit?owner=${maria.id}`)).body.total).toBe(0);
  });

  it("saves what the admin adds in the picked user's stock, and refuses an unknown user", async () => {
    const added = await as(admin, 'giveaways', cedav).post('/api/items', { ...PEN, openingQuantity: 3 });
    expect(added.body.item).toMatchObject({ owner: cedav.id, createdBy: admin.id, balance: 3 });
    expect((await as(cedav).get('/api/items')).body.total).toBe(1);

    for (const id of ['nonsense', '64b000000000000000000000']) {
      expect((await as(admin, 'giveaways', { id }).post('/api/items', PEN)).status).toBe(400);
    }
    expect(await Item.countDocuments()).toBe(1);
  });

  it('lists whose stock the admin can open: not admins, unless they have items', async () => {
    const names = async () => (await as(admin).get('/api/owners')).body.owners.map((o: { name: string }) => o.name);
    expect(await names()).toEqual(['Cedav Caryl', 'Maria Cruz']);
    await createItem(await createUser({ role: 'admin', name: 'Was an encoder' }));
    expect(await names()).toEqual(['Cedav Caryl', 'Maria Cruz', 'Was an encoder']);
  });

  it('drops the old unique index that kept two users from having the same item', async () => {
    await Item.collection.createIndex({ section: 1, name: 1, typeDesign: 1, boxNo: 1 }, { unique: true });
    await as(cedav).post('/api/items', PEN);
    expect((await as(maria).post('/api/items', PEN)).status).toBe(409);

    expect(await dropOldItemIndexes()).toEqual(['section_1_name_1_typeDesign_1_boxNo_1']);
    expect((await as(maria).post('/api/items', PEN)).status).toBe(201);
    expect(await dropOldItemIndexes()).toEqual([]);
  });
});
