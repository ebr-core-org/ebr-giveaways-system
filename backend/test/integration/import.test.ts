import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const ExcelJS = require('exceljs') as typeof import('exceljs');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem, authCookie } = require('../helpers/factories') as typeof import('../helpers/factories');
const request = require('supertest') as typeof import('supertest');
const app = require('../../src/app') as typeof import('../../src/app');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Release = require('../../src/models/Release') as typeof import('../../src/models/Release');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const AuditLog = require('../../src/models/AuditLog') as typeof import('../../src/models/AuditLog');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

type TestUser = Awaited<ReturnType<typeof createUser>>;

// A workbook in the old layout: an Inventory sheet, columns A–H, a header row.
async function workbook(rows: (string | number)[][]) {
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet('Inventory');
  sheet.addRow(['ITEM CODE', 'BOX', 'TYPE / DESIGN', 'DATE', 'CUSTOMER NAME', 'IN/OUT', 'QTY', 'ENDING BALANCE']);
  rows.forEach((r) => sheet.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const GOOD = [
  ['GY Cap Blue', '29', 'CAP', '8/1/2026', '', 'IN', 10, 10],
  ['GY Cap Blue', '29', 'CAP', '8/2/2026', 'Laila Tutor (DR#53222)', 'OUT', 3, 7],
];

function upload(user: TestUser, file: Buffer, query: Record<string, string> = {}, section?: string, owner?: TestUser) {
  let req = request(app).post('/api/import').query(query).set('Cookie', authCookie(user)).set('Content-Type', 'application/octet-stream');
  if (section) req = req.set('X-Section', section);
  if (owner) req = req.set('X-Owner', owner.id);
  return req.send(file);
}

describe('importing a workbook from the Import page', () => {
  let manager: TestUser;
  let encoder: TestUser;
  beforeEach(async () => {
    manager = await createUser({ role: 'admin' });
    encoder = await createUser({ name: 'Cedav Caryl' });
  });

  it('checks without saving, then saves with apply=1, into the picked user’s stock and filed by them', async () => {
    const file = await workbook(GOOD);
    const check = await upload(manager, file, {}, 'giveaways', encoder);
    expect(check.status).toBe(200);
    expect(check.body.report).toMatchObject({ items: 1, stockIns: 1, releases: 1, piecesOut: 3, problems: [], mismatches: [], saved: false, itemIds: { first: 'GA-00001', last: 'GA-00001' } });
    expect(await Item.countDocuments()).toBe(0);

    const saved = await upload(manager, file, { apply: '1' }, 'giveaways', encoder);
    expect(saved.status).toBe(201);
    expect(saved.body.report).toMatchObject({ saved: true, releaseNos: { first: 'REL-00001', last: 'REL-00001' } });
    expect(await Item.findOne().lean()).toMatchObject({ itemId: 'GA-00001', section: 'giveaways', balance: 7 });
    const release = await Release.findOne().lean();
    expect(String(release!.owner)).toBe(encoder.id);
    expect(String(release!.createdBy)).toBe(encoder.id);
    expect((await Transaction.find().lean()).map((t) => String(t.owner))).toEqual([encoder.id, encoder.id]);
    expect(String(release!.decidedBy)).toBe(manager.id);
    expect(release!.selfApproved).toBe(false);
    expect(await AuditLog.findOne({ action: 'import.workbook' }).lean()).toMatchObject({ section: 'giveaways', owner: { name: 'Cedav Caryl' }, details: { items: 1 } });
  });

  it("imports the same items for a second user, and leaves the first user's alone", async () => {
    const other = await createUser({ name: 'Maria Cruz' });
    const file = await workbook(GOOD);
    expect((await upload(manager, file, { apply: '1' }, 'giveaways', encoder)).status).toBe(201);
    const second = await upload(manager, file, { apply: '1' }, 'giveaways', other);
    expect(second.status).toBe(201);
    expect(second.body.report).toMatchObject({ saved: true, itemIds: { first: 'GA-00002', last: 'GA-00002' } });
    expect(await Item.countDocuments({ owner: encoder._id })).toBe(1);
    expect(await Item.countDocuments({ owner: other._id })).toBe(1);
    const again = await upload(manager, file, { apply: '1' }, 'giveaways', other);
    expect(again.status).toBe(409);
    expect(again.body.message).toMatch(/Giveaways of Maria Cruz already has items/);
  });

  it('imports into the section the manager has open', async () => {
    await createItem(manager, { section: 'giveaways' });
    const saved = await upload(manager, await workbook(GOOD), { apply: '1' }, 'office');
    expect(saved.status).toBe(201);
    expect(await Item.findOne({ section: 'office' }).lean()).toMatchObject({ itemId: 'OS-00001' });
  });

  it('refuses a section that already has items, and saves nothing when a balance differs', async () => {
    await createItem(manager, { section: 'giveaways' });
    expect((await upload(manager, await workbook(GOOD), { apply: '1' })).status).toBe(409);

    const off = await upload(manager, await workbook([GOOD[0], ['GY Cap Blue', '29', 'CAP', '8/2/2026', 'Laila Tutor', 'OUT', 3, 9]]), { apply: '1' }, 'office');
    expect(off.status).toBe(200);
    expect(off.body.report.saved).toBe(false);
    expect(off.body.report.mismatches[0]).toMatch(/workbook says 9, ledger gives 7/);
    expect(await Item.countDocuments({ section: 'office' })).toBe(0);
  });

  it('gives every imported release one approval time', async () => {
    const file = await workbook([
      ['GY Cap Blue', '29', 'CAP', '8/1/2026', '', 'IN', 10, 10],
      ['GY Cap Blue', '29', 'CAP', '8/2/2026', 'Ana', 'OUT', 1, 9],
      ['GY Cap Blue', '29', 'CAP', '8/3/2026', 'Ben', 'OUT', 1, 8],
    ]);
    expect((await upload(manager, file, { apply: '1' })).status).toBe(201);
    expect(new Set((await Release.find().lean()).map((r) => r.decidedAt!.getTime())).size).toBe(1);
  });

  it('lists releases approved at the same time by release date on the dashboard, latest first', async () => {
    const item = await createItem(manager);
    const decidedAt = new Date();
    // Saved out of date order, so the order the database keeps them in can't pass for the right one.
    const saved = [
      { releaseNo: 'REL-00002', recipient: 'Ben', date: new Date('2026-08-05') },
      { releaseNo: 'REL-00001', recipient: 'Ana', date: new Date('2026-08-02') },
      { releaseNo: 'REL-00003', recipient: 'Cy', date: new Date('2026-08-03') },
    ];
    for (const r of saved) {
      await Release.create({ ...r, owner: manager._id, section: 'giveaways', status: 'approved', reason: 'Other', lines: [{ item: item._id, quantity: 1 }], createdBy: manager._id, decidedBy: manager._id, decidedAt });
    }
    const dashboard = await request(app).get('/api/dashboard').set('Cookie', authCookie(manager));
    expect(dashboard.body.recent.map((r: { recipient: string }) => r.recipient)).toEqual(['Ben', 'Cy', 'Ana']);
  });

  it('is for the manager only, and needs a readable workbook', async () => {
    expect((await upload(encoder, await workbook(GOOD))).status).toBe(403);
    expect((await upload(manager, Buffer.from('not a workbook'))).status).toBe(400);
  });
});
