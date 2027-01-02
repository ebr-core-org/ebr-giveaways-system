import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import Release from '../models/Release';
import Transaction from '../models/Transaction';
import HttpError from '../utils/httpError';
import { allWordsFilter, parseDay, parseObjectId, parsePage, parsePastDay, parseWholeNumber, today } from '../utils/parse';
import { inTransaction } from '../utils/db';
import { nextId } from '../services/ids.service';
import { diff, record, releaseTarget } from '../services/audit.service';
import { settleItems } from '../services/stock.service';
import { activeItems } from './stock.controller';
import { scopeOf } from '../middleware/auth';

const { REASONS, STATUSES, LINE_LIMIT } = Release;
// What can be corrected after saving, with its longest length. The items, quantities and date are
// stock movements, so a mistake there means voiding the release and recording it again.
const EDITABLE = { recipient: 120, refNo: 40, requestedBy: 80, approvedBy: 80, reason: 40, notes: 300 };
const DAY_MS = 24 * 60 * 60 * 1000;

type ReleaseDoc = InstanceType<typeof Release>;

const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);

// The lines sent, checked, with the same item on two lines added together.
function parseLines(value: unknown) {
  const lines = Array.isArray(value) ? value : [];
  if (!lines.length) throw new HttpError(400, 'Add at least one item');
  const byItem = new Map<string, number>();
  lines.forEach((line: { item?: unknown; quantity?: unknown }, i) => {
    const item = String(parseObjectId(line?.item, `Item on line ${i + 1}`));
    const quantity = parseWholeNumber(line?.quantity, `Quantity on line ${i + 1}`, { min: 1 });
    byItem.set(item, (byItem.get(item) ?? 0) + quantity);
  });
  if (byItem.size > LINE_LIMIT) throw new HttpError(400, `A release can have at most ${LINE_LIMIT} items`);
  return [...byItem].map(([item, quantity]) => ({ item, quantity }));
}

const itemIdsOf = (release: { lines: { item: unknown }[] }) => release.lines.map((l) => String(l.item));

// The release with what the screens show: its items and who recorded, edited and voided it.
function populated(id: unknown, session?: mongoose.ClientSession) {
  return Release.findById(id)
    .session(session ?? null)
    .populate('lines.item', 'itemId name typeDesign boxNo balance')
    .populate('createdBy', 'name userId')
    .populate('editedBy', 'name userId')
    .populate('voidedBy', 'name userId');
}

// The OUT entries for a release, one per line, dated the release's day.
async function releaseStock(release: ReleaseDoc, session: mongoose.ClientSession, userId: mongoose.Types.ObjectId) {
  const entries = await Transaction.create(
    release.lines.map((line) => ({
      item: line.item,
      owner: release.owner,
      section: release.section,
      date: release.date,
      type: 'OUT',
      quantity: line.quantity,
      release: release._id,
      notes: release.notes,
      createdBy: userId,
    })),
    { session, ordered: true },
  );
  release.lines.forEach((line, i) => {
    line.transaction = entries[i]._id;
  });
}

// A release of the request's owner and section, or 404: anyone else's releases are not found.
async function ownRelease(req: Request, id: unknown, session?: mongoose.ClientSession) {
  const release = await Release.findOne({ _id: id, ...scopeOf(req) }).session(session ?? null);
  if (!release) throw new HttpError(404, 'Release not found');
  return release;
}

// POST /api/releases { date, recipient, refNo, requestedBy, approvedBy, reason, notes, lines: [{ item, quantity }] }
// The items go out at once: one OUT entry per line.
export async function createRelease(req: Request, res: Response) {
  const body = req.body ?? {};
  const recipient = text(body.recipient, 120);
  if (!recipient) throw new HttpError(400, 'Enter who receives the items');
  const approvedBy = text(body.approvedBy, 80);
  if (!approvedBy) throw new HttpError(400, 'Enter who approved the release');
  const reason = String(body.reason ?? '');
  const reasons = REASONS[scopeOf(req).section];
  if (!reasons.includes(reason)) throw new HttpError(400, `Pick a reason: ${reasons.join(', ')}`);
  const date = body.date ? parsePastDay(body.date) : today();
  const lines = parseLines(body.lines);

  const scope = scopeOf(req);
  const releaseNo = await nextId('release');
  const id = await inTransaction(async (session) => {
    await activeItems(lines.map((l) => l.item), scope, session);
    const [release] = await Release.create(
      [
        {
          releaseNo,
          ...scope,
          date,
          recipient,
          refNo: text(body.refNo, 40),
          requestedBy: text(body.requestedBy, 80),
          approvedBy,
          reason,
          notes: text(body.notes, 300),
          lines,
          createdBy: req.user!._id,
        },
      ],
      { session },
    );
    await releaseStock(release, session, req.user!._id);
    await release.save({ session });
    await settleItems(itemIdsOf(release), session);
    await record(
      req,
      { action: 'release.create', target: releaseTarget(release), details: { lines, reason } },
      session,
    );
    return release._id;
  });
  res.status(201).json({ release: await populated(id) });
}

// GET /api/releases?status=&search=&from=&to=&mine=1&page=&limit=
export async function listReleases(req: Request, res: Response) {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 25, maxLimit: 100 });
  const filter: Record<string, any> = { ...scopeOf(req) };
  const statuses = ([] as unknown[]).concat(req.query.status ?? []).map(String).filter(Boolean);
  if (statuses.length) {
    const unknown = statuses.find((s) => !(STATUSES as readonly string[]).includes(s));
    if (unknown) throw new HttpError(400, `Unknown status: ${unknown}`);
    filter.status = { $in: statuses };
  }
  if (req.query.mine === '1') filter.createdBy = req.user!._id;
  if (req.query.from || req.query.to) {
    filter.date = {};
    if (req.query.from) filter.date.$gte = parseDay(req.query.from, 'From date');
    if (req.query.to) filter.date.$lt = new Date(parseDay(req.query.to, 'To date').getTime() + DAY_MS);
  }
  const search = allWordsFilter(req.query.search, ['releaseNo', 'recipient', 'refNo', 'requestedBy', 'approvedBy', 'notes']);
  if (search) filter.$and = search.$and;

  const [total, releases] = await Promise.all([
    Release.countDocuments(filter),
    Release.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('lines.item', 'itemId name typeDesign boxNo')
      .populate('createdBy', 'name userId')
      .lean(),
  ]);
  res.json({ releases, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}

// GET /api/releases/:id
export async function getRelease(req: Request, res: Response) {
  const { _id } = await ownRelease(req, parseObjectId(req.params.id, 'Release'));
  res.json({ release: await populated(_id) });
}

// PATCH /api/releases/:id { recipient, refNo, requestedBy, approvedBy, reason, notes } — corrects the
// details of a release; fields left out stay as they are. No stock moves.
export async function updateRelease(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'Release');
  const body = req.body ?? {};
  if (['lines', 'date'].some((field) => field in body)) {
    throw new HttpError(400, 'Items, quantities and the date cannot be edited. Void the release and record it again.');
  }
  const fields: Record<string, string> = {};
  for (const [field, max] of Object.entries(EDITABLE)) {
    if (field in body) fields[field] = text(body[field], max);
  }

  await inTransaction(async (session) => {
    const release = await ownRelease(req, id, session);
    if (release.status !== 'released') throw new HttpError(409, 'A voided release cannot be edited');
    const before = release.toObject() as unknown as Record<string, unknown>;
    const changes = diff(before, { ...before, ...fields }, Object.keys(EDITABLE));
    if (!changes) return;
    // Only what changed is checked: imported releases have no approver, and may stay that way.
    if (changes.recipient && !fields.recipient) throw new HttpError(400, 'Enter who receives the items');
    if (changes.approvedBy && !fields.approvedBy) throw new HttpError(400, 'Enter who approved the release');
    const reasons = REASONS[scopeOf(req).section];
    if (changes.reason && !reasons.includes(fields.reason)) throw new HttpError(400, `Pick a reason: ${reasons.join(', ')}`);

    release.set({ ...fields, editedBy: req.user!._id, editedAt: new Date() });
    await release.save({ session });
    // Its OUT entries carry a copy of the notes. Balances don't change, so there is nothing to settle.
    if (changes.notes) await Transaction.updateMany({ release: release._id }, { notes: release.notes }, { session });
    await record(req, { action: 'release.update', target: releaseTarget(release), changes }, session);
  });
  res.json({ release: await populated(id) });
}

// POST /api/releases/:id/void { note } — takes back a release entered by mistake:
// its OUT entries are removed and the stock returns.
export async function voidRelease(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'Release');
  const note = text(req.body?.note, 300);
  if (!note) throw new HttpError(400, 'Say why the release is voided');
  await inTransaction(async (session) => {
    const release = await ownRelease(req, id, session);
    if (release.status !== 'released') throw new HttpError(409, 'This release is already voided');
    await Transaction.deleteMany({ release: release._id }, { session });
    release.lines.forEach((line) => {
      line.transaction = undefined;
    });
    release.set({ status: 'voided', voidedBy: req.user!._id, voidedAt: new Date(), voidNote: note });
    await release.save({ session });
    await settleItems(itemIdsOf(release), session);
    await record(req, { action: 'release.void', target: releaseTarget(release), details: { note } }, session);
  });
  res.json({ release: await populated(id) });
}
