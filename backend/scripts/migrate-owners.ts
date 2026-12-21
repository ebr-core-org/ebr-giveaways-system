// Gives the data from before each user had their own stock an owner: the items, releases and stock
// entries of a section that have none go to the user named for it. Until then nobody sees them.
// Safe to run again: it only touches what has no owner.
//
//   npm run migrate:owners -- --giveaways <username> --office <username>            (dry run: report only)
//   npm run migrate:owners -- --giveaways <username> --office <username> --apply    (saves)
//
// A section can be left out. It uses MONGO_URI and MONGO_DB_NAME from backend/.env.
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import { mongoDbName } from '../src/config/env';
import { SECTION_LABELS, SECTIONS } from '../src/config/sections';
import User from '../src/models/User';
import Item from '../src/models/Item';
import Transaction from '../src/models/Transaction';
import Release from '../src/models/Release';

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const apply = process.argv.includes('--apply');
  // The app makes the indexes when it starts; a dry run changes nothing at all.
  mongoose.set('autoIndex', false);
  await connectDB();
  console.log(`Database: ${mongoose.connection.host} / ${mongoDbName}`);

  const plan: { filter: { section: string; owner: { $exists: boolean } }; owner: mongoose.Types.ObjectId }[] = [];
  for (const section of SECTIONS) {
    const username = arg(`--${section}`)?.toLowerCase();
    const owner = username ? await User.findOne({ userId: username }) : null;
    if (username && !owner) throw new Error(`No account "${username}" in ${mongoDbName}. Nothing was changed.`);
    const filter = { section, owner: { $exists: false } };
    const [items, releases, entries] = await Promise.all([Item.countDocuments(filter), Release.countDocuments(filter), Transaction.countDocuments(filter)]);
    console.log(`  ${SECTION_LABELS[section]} without an owner: ${items} items, ${releases} releases, ${entries} stock entries → ${owner ? `${owner.name} (${owner.userId})` : `left as is (no --${section})`}`);
    if (owner) plan.push({ filter, owner: owner._id });
  }
  if (!apply) {
    console.log('Dry run: nothing was changed. Add --apply to save.');
    return;
  }

  await mongoose.connection.transaction(async (session) => {
    for (const { filter, owner } of plan) {
      // Through the driver, so the documents only gain an owner (no updatedAt change).
      for (const model of [Item, Release, Transaction]) await model.collection.updateMany(filter, { $set: { owner } }, { session });
    }
  });
  console.log('Done.');
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
