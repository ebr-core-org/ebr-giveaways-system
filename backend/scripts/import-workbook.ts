// The workbook import (services/import.service.ts) from the command line. The manager's Import
// page does the same in the app.
//
//   npm run import:workbook -- <path to .xlsm> --as <manager username>            (dry run: report only)
//   npm run import:workbook -- <path to .xlsm> --as <manager username> --apply    (saves)
//
// Options: --section giveaways|office (default giveaways), --filed-by <username> to record the
// releases as filed by another active account (an encoder, say); without it the manager filed
// them too, and they show as released directly.
//
// Only into an empty section. It uses MONGO_URI and MONGO_DB_NAME from backend/.env: always do
// the dry run first.
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import { mongoDbName } from '../src/config/env';
import { isSection, SECTION_LABELS } from '../src/config/sections';
import User from '../src/models/User';
import { importWorkbook, readWorkbookRows } from '../src/services/import.service';

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const file = process.argv[2];
  const asUser = arg('--as')?.toLowerCase();
  const filedByUser = arg('--filed-by')?.toLowerCase();
  const section = arg('--section') ?? 'giveaways';
  const apply = process.argv.includes('--apply');
  const usage = 'Usage: npm run import:workbook -- <file.xlsm> --as <manager username> [--section giveaways|office] [--filed-by <username>] [--apply]';
  if (!file || file.startsWith('--') || !asUser) throw new Error(usage);
  if (process.argv.includes('--filed-by') && (!filedByUser || filedByUser.startsWith('--'))) throw new Error(usage);
  if (!isSection(section)) throw new Error(usage);

  const rows = await readWorkbookRows(file);
  await connectDB();
  console.log(`Database: ${mongoose.connection.host} / ${mongoDbName}, section ${SECTION_LABELS[section]}`);
  const admin = await User.findOne({ userId: asUser, role: 'admin', isActive: true });
  if (!admin) throw new Error(`No active manager account "${asUser}" in ${mongoDbName}. Create it first (npm run seed:admin).`);
  const filer = filedByUser ? await User.findOne({ userId: filedByUser, isActive: true }) : admin;
  if (!filer) throw new Error(`No active account "${filedByUser}" in ${mongoDbName}. Create it first on the Users page.`);
  console.log(`Releases: filed by ${filer.name} (${filer.userId}), approved by ${admin.name} (${admin.userId})`);

  const report = await importWorkbook({ rows, section, approver: admin, filer, apply });
  console.log(`Workbook: ${report.items} items, ${report.stockIns} stock-in entries, ${report.releases} releases (${report.piecesOut} pcs out)`);
  for (const fix of report.fixes) console.log(`  fixed: ${fix}`);
  for (const problem of report.problems) console.log(`  PROBLEM: ${problem}`);
  for (const m of report.mismatches) console.log(`  MISMATCH: ${m}`);
  if (report.suffixed) console.log(`  note: ${report.suffixed} items end in " - 1", " - 2"…; they're kept as separate items (rename or merge them in the app if they're one)`);
  if (report.problems.length) throw new Error('Fix the problems above in the workbook first; nothing was saved.');
  if (report.mismatches.length) throw new Error(`${report.mismatches.length} balances differ from the workbook; nothing was saved.`);
  console.log(report.saved ? `Saved to ${mongoDbName}. Every balance matches the workbook.` : 'Dry run: every balance matches the workbook. Nothing was saved. Add --apply to save.');
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
