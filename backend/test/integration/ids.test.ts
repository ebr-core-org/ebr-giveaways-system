import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const db = require('../helpers/db') as typeof import('../helpers/db');
const { createUser, createItem } = require('../helpers/factories') as typeof import('../helpers/factories');
const Item = require('../../src/models/Item') as typeof import('../../src/models/Item');
const { nextId, restartItemNumbers } = require('../../src/services/ids.service') as typeof import('../../src/services/ids.service');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

// What scripts/wipe-section.ts does with the numbers once it has emptied a section.
describe('restarting item numbers', () => {
  it('starts again at 1 once no item has a number of that series', async () => {
    const item = await createItem(await createUser(), { section: 'office' });
    expect(item.itemId).toBe('OS-00001');
    await Item.deleteMany({});

    expect(await restartItemNumbers('office')).toBe(true);
    expect(await nextId('item', 'office')).toBe('OS-00001');
  });

  it('carries on while an item moved to another section still has one', async () => {
    // Moved out of Office Supplies, with its number (scripts/move-section.ts).
    const battery = await createItem(await createUser(), { section: 'office' });
    await Item.updateOne({ _id: battery._id }, { section: 'batteries' });

    expect(await restartItemNumbers('office')).toBe(false);
    expect(await nextId('item', 'office')).toBe('OS-00002');
  });
});
