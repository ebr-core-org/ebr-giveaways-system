import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');
const User = require('../../src/models/User') as typeof import('../../src/models/User');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const Release = require('../../src/models/Release') as typeof import('../../src/models/Release');
const Transaction = require('../../src/models/Transaction') as typeof import('../../src/models/Transaction');
const { moveSection } = require('../../src/services/moveSection.service') as typeof import('../../src/services/moveSection.service');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

type TestUser = Awaited<ReturnType<typeof createUser>>;
type TestItem = Awaited<ReturnType<typeof createItem>>;

const ANA = 'SERVICE BATTERY C/O ANA';
const BEN = 'SERVICE BATTERY C/O BEN';

// Every stored user, item, entry and release, to compare before and after.
const everything = async () =>
  JSON.stringify([
    await User.find().sort({ _id: 1 }).lean(),
    await Item.find().sort({ _id: 1 }).lean(),
    await Transaction.find().sort({ _id: 1 }).lean(),
    await Release.find().sort({ _id: 1 }).lean(),
  ]);

describe('moving items to another section', () => {
  let keeper: TestUser;
  let other: TestUser;
  let pen: TestItem;
  let lent: TestItem;
  let kept: TestItem;

  const receive = (user: TestUser, item: TestItem, quantity: number) =>
    as(user, 'office').post('/api/stock/receive', { date: '2026-09-26', source: 'Beginning Balance', lines: [{ item: item.id, quantity }] });
  const release = (user: TestUser, items: TestItem[], recipient: string) =>
    as(user, 'office').post('/api/releases', { date: '2026-10-09', recipient, approvedBy: 'Sir EBR', reason: 'Other', lines: items.map((i) => ({ item: i.id, quantity: 1 })) });
  const move = (options: Partial<Parameters<typeof moveSection>[0]> = {}) =>
    moveSection({ owner: keeper._id, from: 'office', to: 'batteries', type: 'service battery', apply: true, ...options });

  // The live data in small: office supplies and batteries in one Office Supplies, some of each released.
  beforeEach(async () => {
    keeper = await createUser({ name: 'Office Keeper' });
    other = await createUser({ name: 'Maria Cruz' });
    pen = await createItem(keeper, { section: 'office', name: 'Ballpen Blue', typeDesign: 'OFFICE SUPPLIES', boxNo: '' });
    lent = await createItem(keeper, { section: 'office', name: 'NS60 (2020-00001)', typeDesign: ANA, boxNo: '' });
    kept = await createItem(keeper, { section: 'office', name: 'N50 (2020-00002)', typeDesign: BEN, boxNo: '' });
    await receive(keeper, pen, 10);
    await receive(keeper, lent, 1);
    await receive(keeper, kept, 1);
    await release(keeper, [pen], 'Accounting');
    await release(keeper, [lent], 'c/o Carlo');
    await Item.updateOne({ _id: kept._id }, { archivedAt: new Date('2026-12-01') });
    // Someone else's battery, which has to stay where it is.
    const theirs = await createItem(other, { section: 'office', name: 'NS60 (2020-00001)', typeDesign: ANA, boxNo: '' });
    await receive(other, theirs, 1);
  });

  it('moves the matching items with their entries and releases, and nothing else', async () => {
    const report = await move();
    expect(report).toMatchObject({ entries: 3, saved: true });
    expect(report.items.map((i) => i.itemId)).toEqual(['OS-00002', 'OS-00003']);
    expect(report.releases.map((r) => r.recipient)).toEqual(['c/o Carlo']);

    const batteries = as(keeper, 'batteries');
    const office = as(keeper, 'office');
    // The archived one moved too, and is still archived.
    expect((await batteries.get('/api/items')).body.items).toMatchObject([{ itemId: 'OS-00002', balance: 0, typeDesign: ANA }]);
    expect((await batteries.get('/api/items?archived=1')).body.items).toMatchObject([{ itemId: 'OS-00003', balance: 1, typeDesign: BEN }]);
    expect((await batteries.get('/api/stock')).body.total).toBe(3);
    expect((await batteries.get('/api/releases')).body.total).toBe(1);
    expect((await office.get('/api/items')).body.items).toMatchObject([{ itemId: 'OS-00001', balance: 9 }]);
    expect((await office.get('/api/items?archived=1')).body.total).toBe(0);
    expect((await office.get('/api/stock')).body.total).toBe(2);
    expect((await office.get('/api/releases')).body.total).toBe(1);
    expect(await Item.countDocuments({ owner: other._id, section: 'office' })).toBe(1);
    expect(await Transaction.countDocuments({ owner: other._id, section: 'office' })).toBe(1);
  });

  it('gives the user the new section and keeps the ones they had', async () => {
    await move();
    expect((await User.findById(keeper._id))!.sections).toEqual(['giveaways', 'office', 'batteries']);
    expect((await User.findById(other._id))!.sections).toEqual(['giveaways', 'office']);
  });

  it('lets the moved items be received and released in their new section', async () => {
    await move();
    const batteries = as(keeper, 'batteries');
    expect((await batteries.post('/api/stock/receive', { date: '2026-11-18', source: 'Returned by Carlo', lines: [{ item: lent.id, quantity: 1 }] })).status).toBe(201);
    expect((await batteries.post('/api/releases', { date: '2026-11-19', recipient: 'Dina', approvedBy: 'Sir EBR', reason: 'Borrowed', lines: [{ item: lent.id, quantity: 1 }] })).status).toBe(201);
    expect((await Item.findById(lent._id))!.balance).toBe(0);
  });

  it('only reports without apply', async () => {
    const before = await everything();
    expect(await move({ apply: false })).toMatchObject({ entries: 3, saved: false, items: [{ itemId: 'OS-00002' }, { itemId: 'OS-00003' }] });
    expect(await everything()).toBe(before);
  });

  it('can be undone by moving back', async () => {
    const records = async () => JSON.parse(await everything()).slice(1);
    const before = await records();
    await move();
    expect(await records()).not.toEqual(before);
    await move({ from: 'batteries', to: 'office' });
    // Everything but the user, who keeps the (now empty) section until it's unticked.
    expect(await records()).toEqual(before);
  });

  it.each([true, false])('refuses when a release also has items that stay (apply: %s)', async (apply) => {
    await receive(keeper, lent, 1);
    await Item.updateOne({ _id: kept._id }, { archivedAt: null });
    expect((await release(keeper, [pen, kept], 'Mixed')).status).toBe(201);
    const before = await everything();
    await expect(move({ apply })).rejects.toThrow(/REL-\d+ also has items that stay/);
    expect(await everything()).toBe(before);
  });

  it.each([true, false])('refuses when the other section already has the same item (apply: %s)', async (apply) => {
    await createItem(keeper, { section: 'batteries', name: 'ns60 (2020-00001)', typeDesign: ANA, boxNo: '' });
    const before = await everything();
    await expect(move({ apply })).rejects.toThrow(/OS-00002 .* is already in Service Batteries/);
    expect(await everything()).toBe(before);
  });

  it("undoes everything when one of the items' entries can't be moved", async () => {
    // Saved under another section than its item, so it isn't where the move looks.
    await Transaction.updateOne({ item: lent._id, type: 'IN' }, { section: 'giveaways' });
    const before = await everything();
    await expect(move()).rejects.toThrow('Only 2 items, 2 entries and 1 releases could be moved, so nothing was saved');
    expect(await everything()).toBe(before);
  });

  it('refuses a type nothing has, an empty type, and the same section twice', async () => {
    const before = await everything();
    await expect(move({ type: 'TIRE' })).rejects.toThrow(/No items/);
    // Only the start of the type counts, and it is plain text, not a pattern.
    await expect(move({ type: 'BATTERY' })).rejects.toThrow(/No items/);
    await expect(move({ type: '.*' })).rejects.toThrow(/No items/);
    await expect(move({ type: '  ' })).rejects.toThrow(/type/);
    await expect(move({ to: 'office' })).rejects.toThrow(/different sections/);
    expect(await everything()).toBe(before);
  });
});
