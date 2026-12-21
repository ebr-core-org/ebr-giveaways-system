import ExcelJS from 'exceljs';
import mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import Release from '../models/Release';
import { walkLedger } from './stock.service';
import type { Scope } from '../middleware/auth';

const DAY_MS = 24 * 60 * 60 * 1000;
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export const dayText = (day: Date | null | undefined) => (day ? day.toISOString().slice(0, 10) : '');

interface ItemInfo {
  _id: mongoose.Types.ObjectId;
  itemId: string;
  name: string;
  typeDesign: string;
  boxNo: string;
}

const byTypeThenName = (a: ItemInfo, b: ItemInfo) => collator.compare(a.typeDesign, b.typeDesign) || collator.compare(a.name, b.name);

// Summary: every active item's balance at the end of `asOf`, and its last entry up to then.
// (What the old workbook's Summary Report gave.)
export async function summaryRows(scope: Scope, asOf: Date) {
  const [items, entries] = await Promise.all([
    Item.find({ ...Item.ACTIVE, ...scope }).select('itemId name typeDesign boxNo').lean<ItemInfo[]>(),
    Transaction.find({ ...scope, date: { $lte: asOf } }).sort({ item: 1, ...Transaction.LEDGER_ORDER }).select('item date type quantity countedQuantity').lean(),
  ]);
  const ledgers = new Map<string, typeof entries>();
  for (const entry of entries) {
    const key = String(entry.item);
    if (!ledgers.has(key)) ledgers.set(key, []);
    ledgers.get(key)!.push(entry);
  }
  return items.sort(byTypeThenName).map((item) => {
    const ledger = ledgers.get(String(item._id)) ?? [];
    return {
      item,
      balance: walkLedger(ledger).balance,
      lastEntryDate: ledger.at(-1)?.date ?? null,
    };
  });
}

// Movement: each item's IN, OUT and count changes from `from` to `to` (both days included), with
// its balance before and after. Only items with an entry in the period. (The workbook's Daily
// Transaction Report, for any period.)
export async function movementRows(scope: Scope, from: Date, to: Date) {
  const end = new Date(to.getTime() + DAY_MS);
  const touched = await Transaction.distinct('item', { ...scope, date: { $gte: from, $lt: end } });
  const [items, entries] = await Promise.all([
    Item.find({ _id: { $in: touched } }).select('itemId name typeDesign boxNo').lean<ItemInfo[]>(),
    Transaction.find({ item: { $in: touched }, date: { $lt: end } }).sort({ item: 1, ...Transaction.LEDGER_ORDER }).lean(),
  ]);
  const ledgers = new Map<string, typeof entries>();
  for (const entry of entries) {
    const key = String(entry.item);
    if (!ledgers.has(key)) ledgers.set(key, []);
    ledgers.get(key)!.push(entry);
  }
  return items.sort(byTypeThenName).map((item) => {
    const ledger = ledgers.get(String(item._id)) ?? [];
    const before = ledger.filter((e) => e.date < from);
    const during = ledger.filter((e) => e.date >= from);
    const sum = (type: string) => during.filter((e) => e.type === type).reduce((total, e) => total + e.quantity, 0);
    return {
      item,
      opening: walkLedger(before).balance,
      in: sum('IN'),
      out: sum('OUT'),
      adjusted: during.filter((e) => e.type === 'ADJUST').reduce((total, e) => total + (e.adjustment ?? 0), 0),
      closing: walkLedger(ledger).balance,
    };
  });
}

// Released: one row per item on each approved release from `from` to `to`.
export async function releasedRows(scope: Scope, from: Date, to: Date) {
  const releases = await Release.find({ ...scope, status: 'approved', date: { $gte: from, $lt: new Date(to.getTime() + DAY_MS) } })
    .sort({ date: 1, releaseNo: 1 })
    .populate<{ lines: { item: ItemInfo; quantity: number }[] }>('lines.item', 'itemId name typeDesign boxNo')
    .populate<{ createdBy: { name: string } | null; decidedBy: { name: string } | null }>([
      { path: 'createdBy', select: 'name' },
      { path: 'decidedBy', select: 'name' },
    ])
    .lean();
  return releases.flatMap((release) =>
    release.lines.map((line) => ({
      releaseNo: release.releaseNo,
      date: release.date,
      recipient: release.recipient,
      refNo: release.refNo,
      requestedBy: release.requestedBy,
      reason: release.reason,
      item: line.item,
      quantity: line.quantity,
      filedBy: release.createdBy?.name ?? '',
      approvedBy: release.decidedBy?.name ?? '',
      selfApproved: release.selfApproved,
      notes: release.notes,
    })),
  );
}

// The Excel versions. label: whose stock it is, for the title, e.g. "Giveaways (Maria Cruz)".
// One sheet with a bold header row, frozen, with filters.
function sheet(workbook: ExcelJS.Workbook, name: string, title: string, columns: Partial<ExcelJS.Column>[], rows: Record<string, unknown>[]) {
  const ws = workbook.addWorksheet(name);
  ws.columns = columns;
  ws.spliceRows(1, 0, [title], []);
  ws.getRow(1).font = { bold: true, size: 13 };
  const header = ws.getRow(3);
  header.values = columns.map((c) => String(c.header ?? ''));
  header.font = { bold: true };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
  rows.forEach((row) => ws.addRow(row));
  ws.views = [{ state: 'frozen', ySplit: 3 }];
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: 3, column: columns.length } };
  return ws;
}

const itemColumns: Partial<ExcelJS.Column>[] = [
  { header: 'ITEM ID', key: 'itemId', width: 12 },
  { header: 'ITEM', key: 'name', width: 44 },
  { header: 'TYPE / DESIGN', key: 'typeDesign', width: 18 },
  { header: 'BOX NO.', key: 'boxNo', width: 10 },
];
const itemCells = (item: ItemInfo) => ({ itemId: item.itemId, name: item.name, typeDesign: item.typeDesign, boxNo: item.boxNo });

export async function summaryWorkbook(scope: Scope, label: string, asOf: Date) {
  const rows = await summaryRows(scope, asOf);
  const workbook = new ExcelJS.Workbook();
  sheet(
    workbook,
    'Summary',
    `${label} — ending balance as of ${dayText(asOf)}`,
    [...itemColumns, { header: 'ENDING BALANCE', key: 'balance', width: 16 }, { header: 'LAST ENTRY', key: 'last', width: 14 }],
    rows.map((r) => ({ ...itemCells(r.item), balance: r.balance, last: dayText(r.lastEntryDate) })),
  );
  return workbook;
}

export async function movementWorkbook(scope: Scope, label: string, from: Date, to: Date) {
  const rows = await movementRows(scope, from, to);
  const workbook = new ExcelJS.Workbook();
  sheet(
    workbook,
    'Movement',
    `${label} — stock movement ${dayText(from)} to ${dayText(to)}`,
    [
      ...itemColumns,
      { header: 'OPENING', key: 'opening', width: 11 },
      { header: 'IN', key: 'in', width: 8 },
      { header: 'OUT', key: 'out', width: 8 },
      { header: 'COUNT ADJ.', key: 'adjusted', width: 12 },
      { header: 'CLOSING', key: 'closing', width: 11 },
    ],
    rows.map((r) => ({ ...itemCells(r.item), opening: r.opening, in: r.in, out: r.out, adjusted: r.adjusted, closing: r.closing })),
  );
  return workbook;
}

export async function releasedWorkbook(scope: Scope, label: string, from: Date, to: Date) {
  const rows = await releasedRows(scope, from, to);
  const workbook = new ExcelJS.Workbook();
  sheet(
    workbook,
    'Released',
    `${label} released ${dayText(from)} to ${dayText(to)}`,
    [
      { header: 'RELEASE NO.', key: 'releaseNo', width: 13 },
      { header: 'DATE', key: 'date', width: 12 },
      { header: 'RECIPIENT', key: 'recipient', width: 28 },
      { header: 'DR/OR NO.', key: 'refNo', width: 13 },
      { header: 'REQUESTED BY', key: 'requestedBy', width: 20 },
      { header: 'REASON', key: 'reason', width: 20 },
      ...itemColumns,
      { header: 'QTY', key: 'quantity', width: 7 },
      { header: 'FILED BY', key: 'filedBy', width: 18 },
      { header: 'APPROVED BY', key: 'approvedBy', width: 18 },
      { header: 'NOTES', key: 'notes', width: 30 },
    ],
    rows.map((r) => ({ ...r, ...itemCells(r.item), date: dayText(r.date), approvedBy: r.selfApproved ? `${r.approvedBy} (direct)` : r.approvedBy })),
  );
  return workbook;
}
