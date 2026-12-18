import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

type TestUser = Awaited<ReturnType<typeof createUser>>;

describe('sections: Giveaways and Office Supplies keep their own data', () => {
  let manager: TestUser;
  let giveaways: TestUser;
  let office: TestUser;
  beforeEach(async () => {
    manager = await createUser({ role: 'admin' });
    giveaways = await createUser({ section: 'giveaways' });
    office = await createUser({ section: 'office' });
  });

  it('numbers each section’s items in its own series, and allows the same name in both', async () => {
    const ga = await as(giveaways).post('/api/items', { name: 'Ballpen Blue', typeDesign: 'PEN', boxNo: '1' });
    const os = await as(office).post('/api/items', { name: 'Ballpen Blue', typeDesign: 'PEN', boxNo: '1' });
    expect(ga.status).toBe(201);
    expect(os.status).toBe(201);
    expect(ga.body.item).toMatchObject({ itemId: 'GA-00001', section: 'giveaways' });
    expect(os.body.item).toMatchObject({ itemId: 'OS-00001', section: 'office' });
  });

  it('shows an encoder only their own section, whatever section they ask for', async () => {
    const gaItem = await createItem({ section: 'giveaways' });
    const osItem = await createItem({ section: 'office' });

    const list = await as(office, 'giveaways').get('/api/items');
    expect(list.body.items.map((i: { _id: string }) => i._id)).toEqual([osItem.id]);
    expect((await as(office).get(`/api/items/${gaItem.id}`)).status).toBe(404);
    expect((await as(office).patch(`/api/items/${gaItem.id}`, { notes: 'x' })).status).toBe(404);
  });

  it('lets the manager switch sections with the X-Section header', async () => {
    const gaItem = await createItem({ section: 'giveaways' });
    const osItem = await createItem({ section: 'office' });
    const ids = async (section?: string) => (await as(manager, section).get('/api/items')).body.items.map((i: { _id: string }) => i._id);
    expect(await ids()).toEqual([gaItem.id]);
    expect(await ids('giveaways')).toEqual([gaItem.id]);
    expect(await ids('office')).toEqual([osItem.id]);
    expect(await ids('nonsense')).toEqual([gaItem.id]);
  });

  it("won't receive, count or release another section's items", async () => {
    const gaItem = await createItem({ section: 'giveaways' });
    const receive = await as(office).post('/api/stock/receive', { date: '2026-12-01', lines: [{ item: gaItem.id, quantity: 5 }] });
    expect(receive.status).toBe(400);
    const count = await as(office).post('/api/stock/count', { item: gaItem.id, date: '2026-12-01', countedQuantity: 5 });
    expect(count.status).toBe(400);
    const release = await as(office).post('/api/releases', { recipient: 'Accounting', reason: 'Employee', lines: [{ item: gaItem.id, quantity: 1 }] });
    expect(release.status).toBe(400);
    expect(await Transaction.countDocuments()).toBe(0);
  });

  it("keeps releases, stock entries, the dashboard and reports to the section", async () => {
    const osItem = await createItem({ section: 'office' });
    await as(office).post('/api/stock/receive', { date: '2026-12-01', source: 'National Book Store', lines: [{ item: osItem.id, quantity: 20 }] });
    const filed = await as(office).post('/api/releases', { date: '2026-12-02', recipient: 'Accounting', reason: 'Employee', lines: [{ item: osItem.id, quantity: 4 }] });
    expect(filed.body.release).toMatchObject({ section: 'office', releaseNo: 'REL-00001', status: 'pending' });

    // The manager in Giveaways doesn't see it, and can't approve it from there.
    expect((await as(manager, 'giveaways').get('/api/releases')).body.total).toBe(0);
    expect((await as(manager, 'giveaways').post(`/api/releases/${filed.body.release._id}/approve`)).status).toBe(404);
    expect((await as(manager, 'giveaways').get('/api/dashboard')).body).toMatchObject({ itemCount: 0, pendingCount: 0 });

    const approved = await as(manager, 'office').post(`/api/releases/${filed.body.release._id}/approve`);
    expect(approved.status).toBe(200);
    expect(await Transaction.countDocuments({ section: 'office' })).toBe(2);

    expect((await as(giveaways).get('/api/stock')).body.total).toBe(0);
    expect((await as(office).get('/api/stock')).body.total).toBe(2);
    expect((await as(office).get('/api/dashboard')).body).toMatchObject({ itemCount: 1, releasedThisMonth: 4 });
    expect((await as(giveaways).get('/api/reports/released?from=2026-12-01&to=2026-12-31')).body.rows).toHaveLength(0);
    expect((await as(office).get('/api/reports/released?from=2026-12-01&to=2026-12-31')).body.rows).toHaveLength(1);

    const xlsx = await as(manager, 'office').get('/api/reports/summary?asOf=2026-12-31&format=xlsx');
    expect(xlsx.headers['content-disposition']).toContain('Office_Supplies_Summary_2026-12-31.xlsx');
    expect(await AuditLog.findOne({ action: 'release.approve' }).lean()).toMatchObject({ section: 'office' });
  });

  it('saves the section on an account, and refuses an unknown one', async () => {
    const created = await as(manager).post('/api/users', { userId: 'cedav', name: 'Cedav Caryl', password: 'password123', role: 'encoder', section: 'office' });
    expect(created.status).toBe(201);
    expect(created.body.user).toMatchObject({ section: 'office' });
    const moved = await as(manager).patch(`/api/users/${created.body.user._id}`, { section: 'giveaways' });
    expect(moved.body.user).toMatchObject({ section: 'giveaways' });
    expect((await as(manager).patch(`/api/users/${created.body.user._id}`, { section: 'garage' })).status).toBe(400);
  });
});
