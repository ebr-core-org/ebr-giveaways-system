// Moves one kind of item from one of a user's sections to another, with its stock entries and
// releases (services/moveSection.service.ts). First used to take the service batteries out of
// Office Supplies.
//
//   npm run move:section -- --user <username> --from office --to batteries --type "SERVICE BATTERY"           (dry run: report only)
//   npm run move:section -- --user <username> --from office --to batteries --type "SERVICE BATTERY" --apply   (saves)
//
// --type: the start of the items' type. Archived items move too. The user gets the new section if
// they don't keep it yet. Items keep their IDs (OS-00032 stays OS-00032). It refuses, and saves
// nothing, when a release also has items that stay. To undo it, swap --from and --to.
//
// Deploy an app version that knows the new section first, or the items can't be opened. Not recorded
// in the Activity log. It uses MONGO_URI and MONGO_DB_NAME from backend/.env: check the database
// name it prints before adding --apply.
import { parseArgs } from 'node:util';
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import { mongoDbName } from '../src/config/env';
import { isSection, SECTION_LABELS, SECTIONS } from '../src/config/sections';
import User from '../src/models/User';
import { moveSection } from '../src/services/moveSection.service';

async function main() {
  // Strict: a mistyped option stops the script. No defaults: what moves is always named on purpose.
  const { values } = parseArgs({
    options: {
      user: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      type: { type: 'string' },
      apply: { type: 'boolean', default: false },
    },
  });
  const { from, to, type, apply } = values;
  const username = values.user?.toLowerCase();
  if (!username || !type || !isSection(from) || !isSection(to)) {
    throw new Error(`Usage: npm run move:section -- --user <username> --from ${SECTIONS.join('|')} --to ${SECTIONS.join('|')} --type "<start of the type>" [--apply]`);
  }

  // Connecting normally creates missing collections and indexes. Off, so a dry run writes nothing at all.
  mongoose.set('autoCreate', false);
  mongoose.set('autoIndex', false);
  await connectDB();
  console.log(`Database: ${mongoose.connection.host} / ${mongoDbName}`);
  const owner = await User.findOne({ userId: username });
  if (!owner) throw new Error(`No account "${username}" in ${mongoDbName}.`);
  console.log(`${owner.name} (${owner.userId}): ${SECTION_LABELS[from]} to ${SECTION_LABELS[to]}`);

  const report = await moveSection({ owner: owner._id, from, to, type, apply });
  for (const item of report.items) console.log(`  ${item.itemId} ${item.name}, ${item.typeDesign}, ${item.balance} on hand`);
  for (const release of report.releases) console.log(`  ${release.releaseNo} ${release.recipient}`);
  const onHand = report.items.reduce((sum, i) => sum + i.balance, 0);
  console.log(`  ${report.items.length} items (${onHand} on hand), ${report.entries} stock entries, ${report.releases.length} releases`);
  console.log(report.saved ? `Saved: they are now in ${SECTION_LABELS[to]}.` : 'Dry run: nothing was saved. Add --apply to save.');
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
