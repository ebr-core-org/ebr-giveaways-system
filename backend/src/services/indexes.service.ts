import Item from '../models/Item';

// Unique item indexes from before each user had their own stock (and before sections). MongoDB
// keeps an index after the code stops asking for it, and these would refuse a second user's item
// with the same name, type and box as the first's.
const OLD_ITEM_INDEXES = ['name_1_typeDesign_1_boxNo_1', 'section_1_name_1_typeDesign_1_boxNo_1'];

// Run at startup (server.ts), once connected. Waits for the current indexes first, so items are
// never without a unique index. Returns the names dropped.
export async function dropOldItemIndexes(): Promise<string[]> {
  await Item.init();
  const indexes = await Item.collection.indexes();
  const old = indexes.map((index) => index.name!).filter((name) => OLD_ITEM_INDEXES.includes(name));
  for (const name of old) await Item.collection.dropIndex(name);
  return old;
}
