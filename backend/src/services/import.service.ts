// Brings an old stock workbook (the layout of EBR_Inventory_Giveaways.xlsm) into one user's section: its
// items, every IN as a stock-in entry, and every OUT as an approved release (one per recipient per
// day). Balances are worked out again from the ledger and must match the workbook's last ENDING
// BALANCE for every item, or nothing is saved. Used by the manager's Import page
// (controllers/import.controller.ts) and by scripts/import-workbook.ts.
import ExcelJS from 'exceljs';
import mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import Release from '../models/Release';
import Counter from '../models/Counter';
import HttpError from '../utils/httpError';
import { counterName, formatId, type Series } from './ids.service';
import { recalculateItem } from './stock.service';
import { planImport, type WorkbookRow } from './workbook';
import { SECTION_LABELS, type Section } from '../config/sections';
import type { Scope } from '../middleware/auth';

const IMPORT_NOTE = 'Imported from the old workbook';
// Thrown inside the transaction to undo a check (dry run) or a failed balance check.
const UNDO = 'undo import';

function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value as unknown;
  if (value == null) return '';
  if (value instanceof Date) return `${value.getUTCMonth() + 1}/${value.getUTCDate()}/${value.getUTCFullYear()}`;
  if (typeof value === 'object' && 'result' in (value as object)) return String((value as { result: unknown }).result ?? '');
  if (typeof value === 'object' && 'richText' in (value as object)) return (value as { richText: { text: string }[] }).richText.map((r) => r.text).join('');
  return String(value).trim();
}

// The Inventory sheet's rows (columns A–H), from the file's bytes or its path.
export async function readWorkbookRows(source: Buffer | string): Promise<WorkbookRow[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    if (typeof source === 'string') await workbook.xlsx.readFile(source);
    // ExcelJS's Buffer type is older than Node's; the bytes are the same.
    else await workbook.xlsx.load(source as unknown as ArrayBuffer);
  } catch {
    throw new HttpError(400, 'Could not read the file. Upload the workbook as .xlsm or .xlsx.');
  }
  const sheet = workbook.getWorksheet('Inventory');
  if (!sheet) throw new HttpError(400, 'The workbook has no "Inventory" sheet');
  const rows: WorkbookRow[] = [];
  sheet.eachRow((row, n) => {
    if (n === 1) return;
    const [name, box, type, date, customer, txn, quantity, ending] = [1, 2, 3, 4, 5, 6, 7, 8].map((c) => cellText(row.getCell(c)));
    if (name) rows.push({ row: n, name, box, type, date, customer, txn, quantity, ending });
  });
  if (!rows.length) throw new HttpError(400, 'The Inventory sheet has no rows to import');
  return rows;
}

export interface ImportReport {
  section: Section;
  items: number;
  stockIns: number;
  releases: number;
  piecesOut: number;
  // Fixed on the way in (worth checking), and what stops the import.
  fixes: string[];
  problems: string[];
  // Items whose balance from the ledger differs from the workbook's.
  mismatches: string[];
  // Items whose names end in " - 1", " - 2"…: kept apart, maybe worth merging later.
  suffixed: number;
  // The numbers the import would give (or gave), e.g. GA-00001 to GA-00175.
  itemIds: { first: string; last: string } | null;
  releaseNos: { first: string; last: string } | null;
  saved: boolean;
}

interface ImportOptions {
  rows: WorkbookRow[];
  // Whose stock and which section it goes into, and their name for messages.
  scope: Scope;
  ownerName: string;
  // The manager approving the imported releases, and who they're recorded as filed by.
  approver: { _id: mongoose.Types.ObjectId };
  filer: { _id: mongoose.Types.ObjectId };
  // false: check everything inside a transaction, then undo it (the preview).
  apply: boolean;
}

// Reserves `count` numbers inside the import's transaction, so a check or a failed import gives
// them back. (Day-to-day saves reserve outside their transactions; see ids.service.ts.)
async function reserve(series: Series, section: Section, count: number, session: mongoose.ClientSession) {
  if (!count) return [];
  const counter = await Counter.findOneAndUpdate(
    { _id: counterName(series, section) },
    { $inc: { seq: count } },
    { upsert: true, returnDocument: 'after', session },
  );
  const first = counter!.seq - count + 1;
  return Array.from({ length: count }, (_, i) => formatId(series, first + i, section));
}

const range = (ids: string[]) => (ids.length ? { first: ids[0], last: ids.at(-1)! } : null);

// Only into a user's section with no items and no releases yet: clear test data first
// (scripts/wipe-section.ts).
export async function importWorkbook({ rows, scope, ownerName, approver, filer, apply }: ImportOptions): Promise<ImportReport> {
  const { section } = scope;
  if ((await Item.exists({ ...scope })) || (await Release.exists({ ...scope }))) {
    throw new HttpError(409, `${SECTION_LABELS[section]} of ${ownerName} already has items or releases. The import only goes into an empty section.`);
  }

  const plan = planImport(rows);
  const report: ImportReport = {
    section,
    items: plan.items.length,
    stockIns: plan.ins.length,
    releases: plan.releases.length,
    piecesOut: plan.releases.reduce((sum, r) => sum + r.lines.reduce((s, l) => s + l.quantity, 0), 0),
    fixes: plan.fixes,
    problems: plan.problems,
    mismatches: [],
    suffixed: plan.items.filter((i) => / - \d+$/.test(i.name)).length,
    itemIds: null,
    releaseNos: null,
    saved: false,
  };
  if (plan.problems.length) return report;

  try {
    await mongoose.connection.transaction(async (session) => {
      report.mismatches = [];
      const itemIds = await reserve('item', section, plan.items.length, session);
      const releaseNos = await reserve('release', section, plan.releases.length, session);
      report.itemIds = range(itemIds);
      report.releaseNos = range(releaseNos);

      const created = await Item.create(
        plan.items.map((item, i) => ({ ...scope, itemId: itemIds[i], name: item.name, typeDesign: item.typeDesign, boxNo: item.boxNo, notes: IMPORT_NOTE, createdBy: approver._id })),
        { session, ordered: true },
      );
      const idByKey = new Map(plan.items.map((item, i) => [item.key, created[i]._id]));

      // Workbook order within a day: entries are saved by row number, so _id keeps it.
      const entries: { row: number; doc: Record<string, unknown> }[] = plan.ins.map((e) => ({
        row: e.row,
        doc: { item: idByKey.get(e.key), ...scope, date: e.date, type: 'IN', quantity: e.quantity, source: e.source, notes: IMPORT_NOTE, importedRow: e.row, createdBy: approver._id },
      }));
      // One approval time for the whole import: the moment it was saved.
      const decidedAt = new Date();
      const savedReleases = await Release.create(
        plan.releases.map((r, i) => ({
          releaseNo: releaseNos[i],
          ...scope,
          status: 'approved' as const,
          date: r.date,
          recipient: r.recipient,
          refNo: r.refNo,
          reason: 'Other' as const,
          notes: [r.notes, `${IMPORT_NOTE} (customer: ${r.customer})`].filter(Boolean).join(' · '),
          lines: r.lines.map((l) => ({ item: idByKey.get(l.key), quantity: l.quantity })),
          createdBy: filer._id,
          decidedBy: approver._id,
          decidedAt,
          selfApproved: filer._id.equals(approver._id),
          importedRow: r.lines[0].row,
        })),
        { session, ordered: true },
      );
      savedReleases.forEach((release, i) =>
        plan.releases[i].lines.forEach((line, j) =>
          entries.push({
            row: line.row,
            doc: { item: release.lines[j].item, ...scope, date: release.date, type: 'OUT', quantity: line.quantity, release: release._id, notes: release.notes, importedRow: line.row, createdBy: approver._id },
          }),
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
        if (negativeOn) report.mismatches.push(`${item.name}: goes below 0 on ${negativeOn.toISOString().slice(0, 10)}`);
        if (item.expectedBalance !== null && saved!.balance !== item.expectedBalance) {
          report.mismatches.push(`${item.name}: workbook says ${item.expectedBalance}, ledger gives ${saved!.balance}`);
        }
      }
      if (report.mismatches.length || !apply) throw new Error(UNDO);
    });
  } catch (err) {
    if ((err as Error).message !== UNDO) throw err;
    return report;
  }
  report.saved = true;
  return report;
}
