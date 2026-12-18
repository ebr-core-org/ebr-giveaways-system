import type { Request, Response } from 'express';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import Release from '../models/Release';
import HttpError from '../utils/httpError';
import { allWordsFilter, parseObjectId, parsePage, parsePastDay, parseWholeNumber, today } from '../utils/parse';
import { inTransaction } from '../utils/db';
import { nextId } from '../services/ids.service';
import { diff, itemTarget, record } from '../services/audit.service';
import { settleItems } from '../services/stock.service';
import { isAdmin, sectionOf } from '../middleware/auth';

const { ACTIVE, tidy, tidyUpper } = Item;
const EDITABLE = ['name', 'typeDesign', 'boxNo', 'notes', 'lowStockThreshold'];
const SORTS: Record<string, Record<string, 1 | -1>> = {
  name: { name: 1, _id: 1 },
  box: { boxNo: 1, name: 1 },
  stock: { balance: 1, name: 1 },
  recent: { lastTransactionDate: -1, updatedAt: -1 },
};

// The item fields sent in a create or edit, checked. Only the manager sets the low stock alert.
function parseItemFields(req: Request, body: Record<string, unknown>, { partial }: { partial: boolean }) {
  const fields: Record<string, unknown> = {};
  if (!partial || body.name !== undefined) {
    const name = tidy(body.name);
    if (!name) throw new HttpError(400, 'Enter the item name');
    fields.name = name;
  }
  for (const field of ['typeDesign', 'boxNo', 'notes'] as const) {
    if (body[field] !== undefined) fields[field] = String(body[field] ?? '');
  }
  if (body.lowStockThreshold !== undefined) {
    if (!isAdmin(req)) throw new HttpError(403, 'Only the manager sets low stock alerts');
    fields.lowStockThreshold =
      body.lowStockThreshold === null || body.lowStockThreshold === '' ? null : parseWholeNumber(body.lowStockThreshold, 'Low stock threshold');
  }
  return fields;
}

// The same name + type + box in the request's section, ignoring case and spacing.
async function findDuplicate(req: Request, fields: { name?: unknown; typeDesign?: unknown; boxNo?: unknown }, exceptId?: unknown) {
  return Item.findOne({
    section: sectionOf(req),
    name: tidy(fields.name),
    typeDesign: tidyUpper(fields.typeDesign),
    boxNo: tidy(fields.boxNo),
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  })
    .collation({ locale: 'en', strength: 2 })
    .lean();
}

// An item of the request's section, or 404: another section's items are not found.
async function sectionItem(req: Request) {
  const item = await Item.findOne({ _id: parseObjectId(req.params.id, 'Item'), section: sectionOf(req) });
  if (!item) throw new HttpError(404, 'Item not found');
  return item;
}

// GET /api/items?search=&type=&box=&stock=in|out|low&archived=1&sort=name|box|stock|recent&page=&limit=
export async function listItems(req: Request, res: Response) {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 50, maxLimit: 200 });
  const filter: Record<string, any> = { section: sectionOf(req), ...(req.query.archived === '1' ? { archivedAt: { $ne: null } } : ACTIVE) };
  const search = allWordsFilter(req.query.search, ['name', 'itemId', 'typeDesign', 'boxNo']);
  if (search) filter.$and = search.$and;
  if (req.query.type) filter.typeDesign = tidyUpper(req.query.type);
  if (req.query.box) filter.boxNo = tidy(req.query.box);
  // Available = balance − pending.
  if (req.query.stock === 'in') filter.$expr = { $gt: [{ $subtract: ['$balance', '$pending'] }, 0] };
  if (req.query.stock === 'out') filter.$expr = { $lte: [{ $subtract: ['$balance', '$pending'] }, 0] };
  if (req.query.stock === 'low') {
    filter.lowStockThreshold = { $ne: null };
    filter.$expr = { $lte: [{ $subtract: ['$balance', '$pending'] }, '$lowStockThreshold'] };
  }
  const sort = SORTS[String(req.query.sort)] ?? SORTS.name;

  const [total, items] = await Promise.all([
    Item.countDocuments(filter),
    Item.find(filter).collation({ locale: 'en', numericOrdering: true }).sort(sort).skip(skip).limit(limit),
  ]);
  res.json({ items, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}

// GET /api/items/facets — the types and boxes in use, for filters and the item form.
export async function itemFacets(req: Request, res: Response) {
  const section = sectionOf(req);
  const inUse = { ...ACTIVE, section };
  const [types, boxes] = await Promise.all([Item.distinct('typeDesign', inUse), Item.distinct('boxNo', inUse)]);
  const collator = new Intl.Collator('en', { numeric: true });
  // The suggested giveaway kinds only in Giveaways; Office Supplies starts with its own as typed.
  const suggested = section === 'giveaways' ? Item.DEFAULT_TYPES : [];
  res.json({
    types: [...new Set([...suggested, ...types.filter(Boolean)])].sort(collator.compare),
    boxes: boxes.filter(Boolean).sort(collator.compare),
  });
}

// GET /api/items/:id — the item, its whole ledger (stock card) and its pending requests.
export async function getItem(req: Request, res: Response) {
  const item = await sectionItem(req);
  const id = item._id;
  const [entries, pending] = await Promise.all([
    Transaction.find({ item: id })
      .sort(Transaction.LEDGER_ORDER)
      .populate('createdBy', 'name userId')
      .populate('release', 'releaseNo recipient refNo requestedBy reason')
      .lean(),
    Release.find({ status: 'pending', 'lines.item': id }).sort({ createdAt: 1 }).populate('createdBy', 'name userId').lean(),
  ]);
  res.json({ item, entries, pending });
}

// POST /api/items { name, typeDesign, boxNo, notes, lowStockThreshold?, openingQuantity?, date?, source? }
// An opening quantity is saved as the item's first IN entry.
export async function createItem(req: Request, res: Response) {
  const body = req.body ?? {};
  const fields = parseItemFields(req, body, { partial: false });
  const opening = body.openingQuantity === undefined || body.openingQuantity === '' ? 0 : parseWholeNumber(body.openingQuantity, 'Opening quantity');
  const date = body.date ? parsePastDay(body.date) : today();
  // Archived items count too: their name, type and box stay taken until they're restored or renamed.
  if (await findDuplicate(req, fields)) throw new HttpError(409, 'An item with this name, type and box already exists');

  const section = sectionOf(req);
  const itemId = await nextId('item', section);
  const item = await inTransaction(async (session) => {
    const [created] = await Item.create([{ ...fields, section, itemId, createdBy: req.user!._id }], { session });
    if (opening > 0) {
      await Transaction.create(
        [{ item: created._id, section, date, type: 'IN', quantity: opening, source: String(body.source ?? 'Opening stock'), createdBy: req.user!._id }],
        { session },
      );
    }
    const [settled] = await settleItems([created._id], session);
    await record(req, { action: 'item.create', target: itemTarget(settled), details: { ...fields, openingQuantity: opening } }, session);
    return settled;
  });
  res.status(201).json({ item });
}

// PATCH /api/items/:id { name?, typeDesign?, boxNo?, notes?, lowStockThreshold? }
export async function updateItem(req: Request, res: Response) {
  const item = await sectionItem(req);
  const fields = parseItemFields(req, req.body ?? {}, { partial: true });
  const before = item.toObject() as unknown as Record<string, unknown>;
  item.set(fields);
  const after = item.toObject() as unknown as Record<string, unknown>;
  const changes = diff(before, after, EDITABLE);
  if (changes) {
    if (await findDuplicate(req, after, item._id)) throw new HttpError(409, 'An item with this name, type and box already exists');
    await item.save();
    await record(req, { action: 'item.update', target: itemTarget(item), changes });
  }
  res.json({ item });
}

// POST /api/items/:id/archive and /restore (manager). Archived items are hidden and take no new
// entries; an item that pending requests still hold can't be archived.
export async function archiveItem(req: Request, res: Response) {
  const item = await sectionItem(req);
  if (item.archivedAt) return res.json({ item });
  if (item.pending > 0) throw new HttpError(409, 'Pending release requests still hold this item. Approve, reject or cancel them first.');
  item.set({ archivedAt: new Date(), archivedBy: req.user!._id });
  await item.save();
  await record(req, { action: 'item.archive', target: itemTarget(item) });
  res.json({ item });
}

export async function restoreItem(req: Request, res: Response) {
  const item = await sectionItem(req);
  if (!item.archivedAt) return res.json({ item });
  item.set({ archivedAt: null, archivedBy: null });
  await item.save();
  await record(req, { action: 'item.restore', target: itemTarget(item) });
  res.json({ item });
}
