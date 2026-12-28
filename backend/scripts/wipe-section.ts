// Clears one section's test data before the real import: the items, releases and stock entries of
// one user, or of every user (--user all, which also covers data saved before stock had owners).
// Item numbers restart (GA-00001 / OS-00001 / SB-00001) once no item has a number of that series
// left, wherever it is now (scripts/move-section.ts), and
// release numbers (REL-00001) once there are no releases at all: users share both series.
// Accounts and the Activity log are kept.
//
//   npm run wipe:section -- --section giveaways --user cedav          (dry run: report only)
//   npm run wipe:section -- --section giveaways --user cedav --apply  (deletes)
//   npm run wipe:section -- --section giveaways --user all --apply    (deletes everyone's)
//
// There is no undo. It uses MONGO_URI and MONGO_DB_NAME from backend/.env: check the database
// name it prints before adding --apply.
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import { mongoDbName } from '../src/config/env';
import { isSection, SECTION_LABELS, SECTIONS } from '../src/config/sections';
import Item from '../src/models/Item';
import Transaction from '../src/models/Transaction';
import Release from '../src/models/Release';
import User from '../src/models/User';
import Counter from '../src/models/Counter';
import { counterName, restartItemNumbers } from '../src/services/ids.service';

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const section = arg('--section');
  const apply = process.argv.includes('--apply');
  const username = arg('--user')?.toLowerCase();
  // No defaults: the section and whose it is are always named on purpose.
  if (!isSection(section) || !username || username.startsWith('--')) {
    throw new Error(`Usage: npm run wipe:section -- --section ${SECTIONS.join('|')} --user <username>|all [--apply]`);
  }

  await connectDB();
  const owner = username === 'all' ? null : await User.findOne({ userId: username });
  if (username !== 'all' && !owner) throw new Error(`No account "${username}" in ${mongoDbName}.`);
  const filter = { section, ...(owner && { owner: owner._id }) };
  const label = `${SECTION_LABELS[section]} of ${owner ? `${owner.name} (${owner.userId})` : 'EVERY user'}`;
  console.log(`Database: ${mongoose.connection.host} / ${mongoDbName}, ${label}`);
  const [items, releases, entries] = await Promise.all([
    Item.countDocuments(filter),
    Release.countDocuments(filter),
    Transaction.countDocuments(filter),
  ]);
  console.log(`  ${items} items, ${releases} releases, ${entries} stock entries`);
  if (!apply) {
    console.log('Dry run: nothing was deleted. Add --apply to delete them.');
    return;
  }

  let restarted = false;
  await mongoose.connection.transaction(async (session) => {
    await Transaction.deleteMany(filter, { session });
    await Release.deleteMany(filter, { session });
    await Item.deleteMany(filter, { session });
    restarted = await restartItemNumbers(section, session);
    if (!(await Release.exists({}).session(session))) await Counter.deleteOne({ _id: counterName('release') }, { session });
  });
  const itemNumbers = restarted ? 'restart at 1' : 'continue (other items still have numbers of this series)';
  const releaseNumbers = (await Release.exists({})) ? 'continue (there are other releases)' : 'restart at REL-00001';
  console.log(`Deleted. ${label} is empty; item numbers ${itemNumbers}, release numbers ${releaseNumbers}.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
