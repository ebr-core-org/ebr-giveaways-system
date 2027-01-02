import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs') as typeof import('exceljs');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const User = require('../../src/models/User') as typeof import('../../src/models/User');
const Release = require('../../src/models/Release') as typeof import('../../src/models/Release');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');
const { today } = require('../../src/utils/parse') as typeof import('../../src/utils/parse');
const { dropOldItemIndexes } = require('../../src/services/indexes.service') as typeof import('../../src/services/indexes.service');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

type TestUser = Awaited<ReturnType<typeof createUser>>;
const PEN = { name: 'Ballpen Blue', typeDesign: 'PEN', boxNo: '1' };
const idsOf = (res: { body: { items: { _id: string }[] } }) => res.body.items.map((i) => i._id);

describe('each user has their own stock', () => {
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
    // Without a section (or an unknown one): the first they keep.
    expect(idsOf(await as(cedav, 'nonsense').get('/api/items'))).toEqual([ga.body.item._id]);
  });

  it('keeps Service Batteries apart from Office Supplies, with its own item numbers', async () => {
    await User.updateOne({ _id: cedav._id }, { sections: ['office', 'batteries'] });
    const pen = await as(cedav, 'office').post('/api/items', PEN);
    const battery = await as(cedav, 'batteries').post('/api/items', { name: 'NS60 (2020-00001)', typeDesign: 'SERVICE BATTERY C/O ANA' });
    expect(battery.body.item).toMatchObject({ itemId: 'SB-00001', section: 'batteries', owner: cedav.id });
    expect(idsOf(await as(cedav, 'batteries').get('/api/items'))).toEqual([battery.body.item._id]);
    expect(idsOf(await as(cedav, 'office').get('/api/items'))).toEqual([pen.body.item._id]);
  });

  it('allows two users the same item, never with the same item number', async () => {
    expect((await as(cedav).post('/api/items', PEN)).body.item.itemId).toBe('GA-00001');
    const second = await as(maria).post('/api/items', PEN);
    expect(second.status).toBe(201);
    expect(second.body.item.itemId).toBe('GA-00002');
    expect((await as(maria).post('/api/items', PEN)).status).toBe(409);
  });

  it("lets an encoder view another user's stock, and change nothing in it", async () => {
    const item = await createItem(cedav);
    await as(cedav).post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] });
    const filed = await as(cedav).post('/api/releases', { date: '2026-12-02', recipient: 'Ana', approvedBy: 'Sir EBR', reason: 'Employee', lines: [{ item: item.id, quantity: 1 }] });
    const releaseId = filed.body.release._id;
    const entry = await Transaction.findOne({ type: 'IN' }).lean();
    const everything = async () => JSON.stringify([await Item.find().lean(), await Release.find().lean(), await Transaction.find().sort({ _id: 1 }).lean()]);
    const before = await everything();

    const viewer = as(maria, 'giveaways', cedav);
    expect((await viewer.get('/api/items')).body.total).toBe(1);
    expect((await viewer.get('/api/items/facets')).body.boxes).toEqual(['1']);
    expect((await viewer.get(`/api/items/${item.id}`)).body.entries).toHaveLength(2);
    expect((await viewer.get('/api/stock')).body.total).toBe(2);
    expect((await viewer.get('/api/releases')).body.total).toBe(1);
    expect((await viewer.get(`/api/releases/${releaseId}`)).status).toBe(200);
    expect((await viewer.get('/api/dashboard')).body).toMatchObject({ itemCount: 1 });
    for (const report of ['summary?asOf=2026-12-31', 'movement?from=2026-12-01&to=2026-12-31', 'released?from=2026-12-01&to=2026-12-31']) {
      expect((await viewer.get(`/api/reports/${report}`)).body.rows).toHaveLength(1);
      expect((await viewer.get(`/api/reports/${report}&format=xlsx`)).status).toBe(200);
    }

    const changes = [
      viewer.post('/api/items', PEN),
      viewer.patch(`/api/items/${item.id}`, { notes: 'x' }),
      viewer.post(`/api/items/${item.id}/archive`),
      viewer.post(`/api/items/${item.id}/restore`),
      viewer.post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] }),
      viewer.post('/api/stock/count', { item: item.id, date: '2026-12-01', countedQuantity: 9 }),
      viewer.delete(`/api/stock/${entry!._id}`),
      viewer.post('/api/releases', { recipient: 'Ana', approvedBy: 'Sir EBR', reason: 'Employee', lines: [{ item: item.id, quantity: 1 }] }),
      viewer.patch(`/api/releases/${releaseId}`, { recipient: 'x' }),
      viewer.post(`/api/releases/${releaseId}/void`, { note: 'x' }),
    ];
    for (const change of changes) {
      const res = await change;
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('You can only view this stock');
    }
    // Nor by sending another user's records as if they were her own.
    const own = as(maria, 'giveaways');
    expect((await own.patch(`/api/items/${item.id}`, { notes: 'x' })).status).toBe(404);
    expect((await own.delete(`/api/stock/${entry!._id}`)).status).toBe(404);
    expect((await own.patch(`/api/releases/${releaseId}`, { recipient: 'x' })).status).toBe(404);
    expect((await own.post(`/api/releases/${releaseId}/void`, { note: 'x' })).status).toBe(404);
    expect((await own.post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] })).status).toBe(400);
    expect(await everything()).toBe(before);
  });

  it('only opens the sections a user keeps, for everyone', async () => {
    await User.updateOne({ _id: cedav._id }, { sections: ['giveaways'] });
    for (const user of [as(cedav, 'office'), as(maria, 'office', cedav), as(admin, 'office', cedav)]) {
      const res = await user.get('/api/items');
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('Cedav Caryl does not keep Office Supplies');
    }
    expect((await as(cedav, 'office').post('/api/items', PEN)).status).toBe(403);
    expect((await as(admin, 'office', cedav).post('/api/items', PEN)).status).toBe(403);
    expect(await Item.countDocuments()).toBe(0);
    // Pages that aren't about stock still work with that section picked.
    expect((await as(cedav, 'office').get('/api/auth/me')).status).toBe(200);
    expect((await as(cedav, 'office').get('/api/owners')).status).toBe(200);
  });

  it('an account from before sections were set keeps Giveaways, with all its stock', async () => {
    const item = await createItem(cedav);
    await as(cedav).post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] });
    await User.collection.updateOne({ _id: cedav._id }, { $unset: { sections: 1 } });

    expect((await as(cedav).get('/api/auth/me')).body.user.sections).toEqual(['giveaways']);
    expect((await as(maria).get('/api/owners')).body.owners[0]).toMatchObject({ name: 'Cedav Caryl', sections: ['giveaways'] });
    expect((await as(admin).get('/api/users')).body.users.find((u: { _id: string }) => u._id === cedav.id).sections).toEqual(['giveaways']);
    expect((await as(cedav, 'giveaways').get('/api/items')).body.items[0]).toMatchObject({ _id: item.id, balance: 5 });
    expect((await as(cedav, 'giveaways').patch(`/api/items/${item.id}`, { notes: 'mine' })).status).toBe(200);
    expect((await as(cedav, 'office').get('/api/items')).status).toBe(403);
  });

  it('has its own release reasons in each section', async () => {
    await User.updateOne({ _id: cedav._id }, { sections: ['giveaways', 'office', 'batteries'] });
    const release = async (section: string, reason: string) => {
      const item = await createItem(cedav, { section });
      await as(cedav, section).post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: item.id, quantity: 5 }] });
      return (await as(cedav, section).post('/api/releases', { recipient: 'Ana', approvedBy: 'Sir EBR', reason, lines: [{ item: item.id, quantity: 1 }] })).status;
    };
    expect(await release('office', 'Office use')).toBe(201);
    expect(await release('giveaways', 'Customer promo')).toBe(201);
    expect(await release('office', 'Customer promo')).toBe(400);
    expect(await release('giveaways', 'Office use')).toBe(400);
    expect(await release('batteries', 'Borrowed')).toBe(201);
    expect(await release('batteries', 'Office use')).toBe(400);
    expect(await release('office', 'Borrowed')).toBe(400);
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
    // Released today, because the dashboard counts the current month.
    const day = today().toISOString().slice(0, 10);
    const filed = await as(cedav, 'office').post('/api/releases', { date: day, recipient: 'Accounting', approvedBy: 'Sir EBR', reason: 'Office use', lines: [{ item: item.id, quantity: 4 }] });
    const url = `/api/releases/${filed.body.release._id}`;

    // Only with both the right user and the right section open.
    expect((await as(admin, 'office', maria).get(url)).status).toBe(404);
    expect((await as(admin, 'giveaways', cedav).get(url)).status).toBe(404);
    expect((await as(admin, 'office').get(url)).status).toBe(404);
    expect((await as(admin, 'office', cedav).get(url)).status).toBe(200);

    const entries = await Transaction.find().lean();
    expect(entries.map((e) => [e.type, String(e.owner), e.section])).toEqual([['IN', cedav.id, 'office'], ['OUT', cedav.id, 'office']]);
    expect((await as(cedav, 'office').get('/api/dashboard')).body).toMatchObject({ itemCount: 1, releasedThisMonth: 4 });
    expect((await as(cedav, 'office').get(`/api/reports/released?from=${day}&to=${day}`)).body.rows).toHaveLength(1);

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

  it('lists whose stock can be opened: not admins, unless they have items', async () => {
    const names = async () => (await as(admin).get('/api/owners')).body.owners.map((o: { name: string }) => o.name);
    expect(await names()).toEqual(['Cedav Caryl', 'Maria Cruz']);
    await createItem(await createUser({ role: 'admin', name: 'Was an encoder' }));
    expect(await names()).toEqual(['Cedav Caryl', 'Maria Cruz', 'Was an encoder']);
  });

  it('names stock by its place, and by its keeper when it has none', async () => {
    const conference = await createUser({ userId: 'cedav', name: 'Conf Keeper' });
    await createUser({ userId: 'ycaera', name: 'Office Keeper' });
    const { owners } = (await as(maria).get('/api/owners')).body;
    const namesOf = (name: string) => owners.find((o: { name: string }) => o.name === name).stockNames;
    expect(namesOf('Conf Keeper').giveaways).toBe('Giveaways (Conference Room)');
    expect(namesOf('Office Keeper')).toEqual({ giveaways: 'Giveaways (Office)', office: 'Office Supplies', batteries: 'Service Batteries' });
    expect(namesOf('Maria Cruz')).toEqual({
      giveaways: 'Giveaways (Maria Cruz)',
      office: 'Office Supplies (Maria Cruz)',
      batteries: 'Service Batteries (Maria Cruz)',
    });

    const xlsx = await as(admin, 'giveaways', conference)
      .get('/api/reports/summary?asOf=2026-12-31&format=xlsx')
      .buffer(true)
      .parse((res, done) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => done(null, Buffer.concat(chunks)));
      });
    expect(xlsx.headers['content-disposition']).toContain('"Giveaways_Conference_Room_Summary_2026-12-31.xlsx"');
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(xlsx.body);
    expect(workbook.getWorksheet('Summary')!.getCell('A1').value).toBe('Giveaways (Conference Room) — ending balance as of 2026-12-31');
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
