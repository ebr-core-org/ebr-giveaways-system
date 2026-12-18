// Clears one section's test data before the real import: its items, releases and stock entries,
// and restarts its item numbers (GA-00001 / OS-00001). Release numbers restart at REL-00001 only
// when no section has releases left. Accounts and the Activity log are kept.
//
//   npm run wipe:section -- --section giveaways            (dry run: report only)
//   npm run wipe:section -- --section giveaways --apply    (deletes)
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
import Counter from '../src/models/Counter';
import { counterName } from '../src/services/ids.service';

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const section = arg('--section');
  const apply = process.argv.includes('--apply');
  // No default: the section is always named on purpose.
  if (!isSection(section)) throw new Error(`Usage: npm run wipe:section -- --section ${SECTIONS.join('|')} [--apply]`);

  await connectDB();
  console.log(`Database: ${mongoose.connection.host} / ${mongoDbName}, section ${SECTION_LABELS[section]}`);
  const [items, releases, entries] = await Promise.all([
    Item.countDocuments({ section }),
    Release.countDocuments({ section }),
    Transaction.countDocuments({ section }),
  ]);
  console.log(`  ${items} items, ${releases} releases, ${entries} stock entries`);
  if (!apply) {
    console.log('Dry run: nothing was deleted. Add --apply to delete them.');
    return;
  }

  await mongoose.connection.transaction(async (session) => {
    await Transaction.deleteMany({ section }, { session });
    await Release.deleteMany({ section }, { session });
    await Item.deleteMany({ section }, { session });
    await Counter.deleteOne({ _id: counterName('item', section) }, { session });
    if (!(await Release.exists({}).session(session))) await Counter.deleteOne({ _id: counterName('release') }, { session });
  });
  const releaseNumbers = (await Release.exists({})) ? 'continue from the other section' : 'restart at REL-00001';
  console.log(`Deleted. ${SECTION_LABELS[section]} is empty; item numbers restart at 1, release numbers ${releaseNumbers}.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
