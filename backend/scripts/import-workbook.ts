// Brings the old giveaways workbook (EBR_Inventory_Giveaways.xlsm) into the Giveaways section: its items,
// every IN as a stock-in entry, and every OUT as an approved release (one per recipient per day).
// Balances are worked out again from the ledger and must match the workbook's last ENDING BALANCE
// for every item, or nothing is saved.
//
//   npm run import:workbook -- <path to .xlsm> --as <manager username>            (dry run: report only)
//   npm run import:workbook -- <path to .xlsm> --as <manager username> --apply    (saves)
//
// The releases are recorded as approved by the --as manager. Add --filed-by <username> to record
// them as filed by another active account (an encoder, say) instead of the manager; without it the
// manager filed them too, and they show as released directly.
//
// Saves only while Giveaways has no items and no section has releases, all in one transaction. It uses MONGO_URI and
// MONGO_DB_NAME from backend/.env: always do the dry run first.
import ExcelJS from 'exceljs';
import mongoose from 'mongoose';
import connectDB from '../src/config/db';
import { mongoDbName } from '../src/config/env';
import User from '../src/models/User';
import Item from '../src/models/Item';
import Transaction from '../src/models/Transaction';
import Release from '../src/models/Release';
import Counter from '../src/models/Counter';
import { formatId } from '../src/services/ids.service';
import { recalculateItem } from '../src/services/stock.service';
import { planImport, type WorkbookRow } from './lib/workbook';

const IMPORT_NOTE = 'Imported from the giveaways workbook';
const section = 'giveaways' as const;

function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value as unknown;
  if (value == null) return '';
  if (value instanceof Date) return `${value.getUTCMonth() + 1}/${value.getUTCDate()}/${value.getUTCFullYear()}`;
  if (typeof value === 'object' && 'result' in (value as object)) return String((value as { result: unknown }).result ?? '');
  if (typeof value === 'object' && 'richText' in (value as object)) return (value as { richText: { text: string }[] }).richText.map((r) => r.text).join('');
  return String(value).trim();
}

async function readRows(file: string): Promise<WorkbookRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(file);
  const sheet = workbook.getWorksheet('Inventory');
  if (!sheet) throw new Error('The workbook has no "Inventory" sheet');
  const rows: WorkbookRow[] = [];
  sheet.eachRow((row, n) => {
    if (n === 1) return;
    const [name, box, type, date, customer, txn, quantity, ending] = [1, 2, 3, 4, 5, 6, 7, 8].map((c) => cellText(row.getCell(c)));
    if (name) rows.push({ row: n, name, box, type, date, customer, txn, quantity, ending });
  });
  return rows;
}

function arg(name: string) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const file = process.argv[2];
  const asUser = arg('--as')?.toLowerCase();
  const filedByUser = arg('--filed-by')?.toLowerCase();
  const apply = process.argv.includes('--apply');
  const usage = 'Usage: npm run import:workbook -- <file.xlsm> --as <manager username> [--filed-by <username>] [--apply]';
  if (!file || file.startsWith('--') || !asUser) throw new Error(usage);
  if (process.argv.includes('--filed-by') && (!filedByUser || filedByUser.startsWith('--'))) throw new Error(usage);

  const plan = planImport(await readRows(file));
  const pieces = (lines: { quantity: number }[]) => lines.reduce((sum, l) => sum + l.quantity, 0);
  console.log(`Workbook: ${plan.items.length} items, ${plan.ins.length} stock-in entries, ${plan.releases.length} releases (${plan.releases.reduce((s, r) => s + pieces(r.lines), 0)} pcs out)`);
  for (const fix of plan.fixes) console.log(`  fixed: ${fix}`);
  for (const problem of plan.problems) console.log(`  PROBLEM: ${problem}`);
  const suffixed = plan.items.filter((i) => / - \d+$/.test(i.name));
  if (suffixed.length) console.log(`  note: ${suffixed.length} items end in " - 1", " - 2"…; they're kept as separate items (rename or merge them in the app if they're one)`);
  if (plan.problems.length) throw new Error('Fix the problems above in the workbook first; nothing was saved.');

  await connectDB();
  console.log(`Database: ${mongoose.connection.host} / ${mongoDbName}`);
  const admin = await User.findOne({ userId: asUser, role: 'admin', isActive: true });
  if (!admin) throw new Error(`No active manager account "${asUser}" in ${mongoDbName}. Create it first (npm run seed:admin).`);
  const filer = filedByUser ? await User.findOne({ userId: filedByUser, isActive: true }) : admin;
  if (!filer) throw new Error(`No active account "${filedByUser}" in ${mongoDbName}. Create it first on the Users page.`);
  console.log(`Releases: filed by ${filer.name} (${filer.userId}), approved by ${admin.name} (${admin.userId})`);
  // Release numbers are one series for every section, so no section may have releases yet.
  if ((await Item.exists({ section })) || (await Release.exists({}))) {
    throw new Error(`${mongoDbName} already has Giveaways items, or releases in any section; the import only runs before those exist.`);
  }

  // Nothing yet, so numbering starts at GA-00001 and REL-00001. The counters are set
  // inside the transaction, so a dry run or a failed import leaves them as they were.
  const itemIds = plan.items.map((_, i) => formatId('item', i + 1));
  const releaseNos = plan.releases.map((_, i) => formatId('release', i + 1));
  let mismatches: string[] = [];
  try {
    await mongoose.connection.transaction(async (session) => {
      mismatches = [];
      await Counter.updateOne({ _id: 'itemId' }, { $set: { seq: itemIds.length } }, { upsert: true, session });
      await Counter.updateOne({ _id: 'releaseNo' }, { $set: { seq: releaseNos.length } }, { upsert: true, session });
      const created = await Item.create(
        plan.items.map((item, i) => ({ section, itemId: itemIds[i], name: item.name, typeDesign: item.typeDesign, boxNo: item.boxNo, notes: IMPORT_NOTE, createdBy: admin._id })),
        { session, ordered: true },
      );
      const idByKey = new Map(plan.items.map((item, i) => [item.key, created[i]._id]));

      // Workbook order within a day: entries are saved by row number, so _id keeps it.
      const entries: { row: number; doc: Record<string, unknown> }[] = plan.ins.map((e) => ({
        row: e.row,
        doc: { item: idByKey.get(e.key), section, date: e.date, type: 'IN', quantity: e.quantity, source: e.source, notes: IMPORT_NOTE, importedRow: e.row, createdBy: admin._id },
      }));
      const releases = plan.releases.map((r, i) => ({
        releaseNo: releaseNos[i],
        section,
        status: 'approved' as const,
        date: r.date,
        recipient: r.recipient,
        refNo: r.refNo,
        reason: 'Other' as const,
        notes: [r.notes, `${IMPORT_NOTE} (customer: ${r.customer})`].filter(Boolean).join(' · '),
        lines: r.lines.map((l) => ({ item: idByKey.get(l.key), quantity: l.quantity })),
        createdBy: filer._id,
        decidedBy: admin._id,
        decidedAt: new Date(),
        selfApproved: filer._id.equals(admin._id),
        importedRow: r.lines[0].row,
      }));
      const savedReleases = await Release.create(releases, { session, ordered: true });
      savedReleases.forEach((release, i) =>
        plan.releases[i].lines.forEach((line, j) =>
          entries.push({ row: line.row, doc: { item: release.lines[j].item, section, date: release.date, type: 'OUT', quantity: line.quantity, release: release._id, notes: release.notes, importedRow: line.row, createdBy: admin._id } }),
        ),
      );
      entries.sort((a, b) => a.row - b.row);
      const savedEntries = await Transaction.create(entries.map((e) => e.doc), { session, ordered: true });
      // Link each release line to its OUT entry.
      for (const release of savedReleases) {
        release.lines.forEach((line) => {
          line.transaction = savedEntries.find((e) => e.release?.equals(release._id) && e.item.equals(line.item))?._id;
        });
        await release.save({ session });
      }

      for (const item of plan.items) {
        const { item: saved, negativeOn } = await recalculateItem(idByKey.get(item.key)!, session);
        if (negativeOn) mismatches.push(`${item.name}: goes below 0 on ${negativeOn.toISOString().slice(0, 10)}`);
        if (item.expectedBalance !== null && saved!.balance !== item.expectedBalance) {
          mismatches.push(`${item.name}: workbook says ${item.expectedBalance}, ledger gives ${saved!.balance}`);
        }
      }
      if (mismatches.length) throw new Error('balances differ');
      if (!apply) throw new Error('dry run');
    });
  } catch (err) {
    if (mismatches.length) {
      for (const m of mismatches) console.log(`  MISMATCH: ${m}`);
      throw new Error(`${mismatches.length} balances differ from the workbook; nothing was saved.`);
    }
    if ((err as Error).message === 'dry run') {
      console.log('Dry run: every balance matches the workbook. Nothing was saved. Add --apply to save.');
      return;
    }
    throw err;
  }
  console.log(`Saved to ${mongoDbName}. Every balance matches the workbook.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
