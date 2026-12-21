import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import HttpError from '../utils/httpError';
import { parseDay, parseObjectId, parsePage, parsePastDay, parseWholeNumber, today } from '../utils/parse';
import { inTransaction } from '../utils/db';
import { itemTarget, record } from '../services/audit.service';
import { settleItems } from '../services/stock.service';
import { scopeOf, type Scope } from '../middleware/auth';

const RECEIVE_LINE_LIMIT = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// Active (not archived) items of `scope` by ID, in one query; 400 for any that is missing,
// archived, or in another user's stock or section.
export async function activeItems(ids: string[], scope: Scope, session?: mongoose.ClientSession) {
  const items = await Item.find({ _id: { $in: ids }, ...scope }).session(session ?? null);
  const byId = new Map(items.map((item) => [String(item._id), item]));
  for (const id of ids) {
    const item = byId.get(id);
    if (!item) throw new HttpError(400, 'One of the items was not found');
    if (item.archivedAt) throw new HttpError(400, `${item.name} is archived`);
  }
  return byId;
}

// POST /api/stock/receive { date, source, refNo, notes, lines: [{ item, quantity }] } — stock that came in.
// Each line is an IN entry; all are saved together or none is.
export async function receiveStock(req: Request, res: Response) {
  const body = req.body ?? {};
  const date = body.date ? parsePastDay(body.date) : today();
  const source = String(body.source ?? '').trim();
  const refNo = String(body.refNo ?? '').trim();
  const notes = String(body.notes ?? '').trim();
  const lines = Array.isArray(body.lines) ? body.lines : [];
  if (!lines.length || lines.length > RECEIVE_LINE_LIMIT) throw new HttpError(400, `Add 1 to ${RECEIVE_LINE_LIMIT} items`);
  const parsed = lines.map((line: { item?: unknown; quantity?: unknown }, i: number) => ({
    item: String(parseObjectId(line?.item, `Item on line ${i + 1}`)),
    quantity: parseWholeNumber(line?.quantity, `Quantity on line ${i + 1}`, { min: 1 }),
  }));

  const scope = scopeOf(req);
  const entries = await inTransaction(async (session) => {
    const items = await activeItems(parsed.map((l: { item: string }) => l.item), scope, session);
    const created = await Transaction.create(
      parsed.map((l: { item: string; quantity: number }) => ({ item: l.item, ...scope, date, type: 'IN', quantity: l.quantity, source, refNo, notes, createdBy: req.user!._id })),
      { session, ordered: true },
    );
    await settleItems(parsed.map((l: { item: string }) => l.item), session);
    for (const entry of created) {
      await record(
        req,
        { action: 'stock.receive', target: itemTarget(items.get(String(entry.item))!), details: { quantity: entry.quantity, date, source, refNo } },
        session,
      );
    }
    return created;
  });
  res.status(201).json({ entries });
}

// POST /api/stock/count { item, date, countedQuantity, notes } — a physical count: the balance on
// that day becomes what was counted (an ADJUST entry).
export async function countStock(req: Request, res: Response) {
  const body = req.body ?? {};
  const itemId = String(parseObjectId(body.item, 'Item'));
  const date = body.date ? parsePastDay(body.date) : today();
  const counted = parseWholeNumber(body.countedQuantity, 'Physical count');
  const notes = String(body.notes ?? '').trim();

  const scope = scopeOf(req);
  const entry = await inTransaction(async (session) => {
    const items = await activeItems([itemId], scope, session);
    const [created] = await Transaction.create(
      [{ item: itemId, ...scope, date, type: 'ADJUST', quantity: 0, countedQuantity: counted, notes, createdBy: req.user!._id }],
      { session },
    );
    await settleItems([itemId], session);
    const saved = await Transaction.findById(created._id).session(session).lean();
    await record(
      req,
      { action: 'stock.count', target: itemTarget(items.get(itemId)!), details: { date, countedQuantity: counted, adjustment: saved?.adjustment } },
      session,
    );
    return saved;
  });
  res.status(201).json({ entry });
}

// DELETE /api/stock/:id — takes back a received or counted entry entered by mistake.
// Released stock (OUT) is taken back by voiding its release instead.
export async function rollbackEntry(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'Entry');
  await inTransaction(async (session) => {
    const entry = await Transaction.findOne({ _id: id, ...scopeOf(req) }).session(session);
    if (!entry) throw new HttpError(404, 'Entry not found');
    if (entry.type === 'OUT') throw new HttpError(409, 'Released stock is taken back by voiding its release.');
    const item = await Item.findById(entry.item).session(session);
    await entry.deleteOne({ session });
    await settleItems([entry.item], session);
    await record(
      req,
      {
        action: 'stock.rollback',
        target: item ? itemTarget(item) : { type: 'transaction', id: entry._id },
        details: { type: entry.type, date: entry.date, quantity: entry.quantity, countedQuantity: entry.countedQuantity, source: entry.source },
      },
      session,
    );
  });
  res.status(204).end();
}

// GET /api/stock?from=&to=&type=IN|OUT|ADJUST&item=&page=&limit= — ledger entries across items,
// newest first (the Transactions page and the daily view).
export async function listEntries(req: Request, res: Response) {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 50, maxLimit: 200 });
  const filter: Record<string, any> = { ...scopeOf(req) };
  if (req.query.from || req.query.to) {
    filter.date = {};
    if (req.query.from) filter.date.$gte = parseDay(req.query.from, 'From date');
    if (req.query.to) filter.date.$lt = new Date(parseDay(req.query.to, 'To date').getTime() + DAY_MS);
  }
  if (req.query.type) {
    if (!(Transaction.TYPES as readonly string[]).includes(String(req.query.type))) throw new HttpError(400, 'Unknown entry type');
    filter.type = req.query.type;
  }
  if (req.query.item) filter.item = parseObjectId(req.query.item, 'Item');

  const [total, entries] = await Promise.all([
    Transaction.countDocuments(filter),
    Transaction.find(filter)
      .sort({ date: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('item', 'itemId name typeDesign boxNo')
      .populate('createdBy', 'name userId')
      .populate('release', 'releaseNo recipient refNo requestedBy reason')
      .lean(),
  ]);
  res.json({ entries, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}
