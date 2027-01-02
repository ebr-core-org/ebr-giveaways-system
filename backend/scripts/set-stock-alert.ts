// Sets the low stock alert of every item at once, instead of editing them one by one.
//
//   npm run set:stock-alert                   (dry run: report only)
//   npm run set:stock-alert -- --apply        (saves)
//
// Without options: alert at 2, for every user, in every section, archived items included.
// Options: --alert <number>  --user <username>  --section giveaways|office|batteries
//
// It replaces alerts that were already set to another number; the dry run lists those, so keep
// its output if you may want them back. Only the alert changes, never the stock. Not recorded in
// the Activity log. It uses MONGO_URI and MONGO_DB_NAME from backend/.env: check the database
// name it prints before adding --apply.
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import { mongoDbName } from '../src/config/env';
import { isSection, SECTION_LABELS, SECTIONS } from '../src/config/sections';
import Item from '../src/models/Item';
import User from '../src/models/User';

async function main() {
  // Strict: a mistyped option stops the script instead of silently changing everyone's items.
  const { values } = parseArgs({
    options: {
      alert: { type: 'string', default: '2' },
      user: { type: 'string' },
      section: { type: 'string' },
      apply: { type: 'boolean', default: false },
    },
  });
  const { section, apply } = values;
  if (!/^\d+$/.test(values.alert)) throw new Error('--alert must be a whole number, 0 or more');
  if (section !== undefined && !isSection(section)) throw new Error(`--section must be one of: ${SECTIONS.join(', ')}`);
  const alert = Number(values.alert);

  // Connecting normally creates missing collections and indexes. Off, so a dry run writes nothing at all.
  mongoose.set('autoCreate', false);
  mongoose.set('autoIndex', false);
  await connectDB();
  const username = values.user?.toLowerCase();
  const owner = username === undefined ? null : await User.findOne({ userId: username });
  if (username !== undefined && !owner) throw new Error(`No account "${username}" in ${mongoDbName}.`);
  const scope = { ...(section && { section }), ...(owner && { owner: owner._id }) };
  const toChange = { ...scope, lowStockThreshold: { $ne: alert } };

  console.log(`Database: ${mongoose.connection.host} / ${mongoDbName}`);
  console.log(`Items of ${owner ? `${owner.name} (${owner.userId})` : 'EVERY user'}, ${section ? SECTION_LABELS[section] : 'all sections'}`);
  const [total, changing, replaced] = await Promise.all([
    Item.countDocuments(scope),
    Item.countDocuments(toChange),
    Item.find({ ...scope, lowStockThreshold: { $nin: [null, alert] } }).sort({ itemId: 1 }),
  ]);
  console.log(`  ${total} items: ${changing} to set to ${alert}, ${total - changing} already at ${alert}`);
  for (const item of replaced) console.log(`  replaces: ${item.itemId} ${item.name}, alert at ${item.lowStockThreshold}`);
  if (!apply) {
    console.log('Dry run: nothing was saved. Add --apply to save.');
    return;
  }

  const result = await Item.updateMany(toChange, { $set: { lowStockThreshold: alert } }, { runValidators: true });
  console.log(`Saved: ${result.modifiedCount} items now have a low stock alert at ${alert}.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
