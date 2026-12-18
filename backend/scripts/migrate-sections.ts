// Puts the data from before sections existed (config/sections.ts) into Giveaways: items, releases
// and stock entries without a section, and accounts without one. Also drops the old item index
// (name + type + box across the whole database), so Office Supplies can have an item with the
// same name as a giveaway. Safe to run again: it only touches what isn't done yet.
//
//   npm run migrate:sections            (dry run: report only)
//   npm run migrate:sections -- --apply (saves)
//
// It uses MONGO_URI and MONGO_DB_NAME from backend/.env.
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import { mongoDbName } from '../src/config/env';
import User from '../src/models/User';
import Item from '../src/models/Item';
import Transaction from '../src/models/Transaction';
import Release from '../src/models/Release';

const OLD_ITEM_INDEX = 'name_1_typeDesign_1_boxNo_1';
const missing = { section: { $exists: false } };

async function main() {
  const apply = process.argv.includes('--apply');
  await connectDB();
  console.log(`Database: ${mongoose.connection.host} / ${mongoDbName}`);

  const models = { items: Item, releases: Release, 'stock entries': Transaction, users: User } as const;
  for (const [name, model] of Object.entries(models)) {
    const count = await (model as typeof Item).countDocuments(missing);
    console.log(`  ${name} without a section: ${count}`);
    // updateMany skips the schema, on purpose: the documents are only given a section.
    if (apply && count) await (model as typeof Item).collection.updateMany(missing, { $set: { section: 'giveaways' } });
  }

  const indexes = await Item.collection.indexes().catch(() => []);
  const hasOld = indexes.some((index) => index.name === OLD_ITEM_INDEX);
  console.log(`  old item index (${OLD_ITEM_INDEX}): ${hasOld ? 'present' : 'gone'}`);
  if (apply && hasOld) await Item.collection.dropIndex(OLD_ITEM_INDEX);
  // The new indexes (with section); the app also makes them when it starts.
  if (apply) await Promise.all([Item.createIndexes(), Release.createIndexes(), Transaction.createIndexes()]);

  console.log(apply ? 'Done: everything above is in Giveaways now.' : 'Dry run: nothing was changed. Add --apply to save.');
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
