import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import Release from '../models/Release';
import Transaction from '../models/Transaction';
import HttpError from '../utils/httpError';
import { allWordsFilter, parseDay, parseObjectId, parsePage, parsePastDay, parseWholeNumber, today } from '../utils/parse';
import { inTransaction } from '../utils/db';
import { nextId } from '../services/ids.service';
import { record, releaseTarget } from '../services/audit.service';
import { settleItems } from '../services/stock.service';
import { activeItems } from './stock.controller';
import { isAdmin, sectionOf } from '../middleware/auth';

const { REASONS, STATUSES, LINE_LIMIT } = Release;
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

// The release with what the screens show: its items and who filed and decided it.
function populated(id: unknown, session?: mongoose.ClientSession) {
  return Release.findById(id)
    .session(session ?? null)
    .populate('lines.item', 'itemId name typeDesign boxNo balance pending')
    .populate('createdBy', 'name userId')
    .populate('decidedBy', 'name userId')
    .populate('voidedBy', 'name userId');
}

// The OUT entries for an approved release, one per line, dated the release's day.
async function releaseStock(release: ReleaseDoc, session: mongoose.ClientSession, userId: mongoose.Types.ObjectId) {
  const entries = await Transaction.create(
    release.lines.map((line) => ({
      item: line.item,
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

// A release of the request's section, or 404: another section's releases are not found.
async function sectionRelease(req: Request, id: unknown, session?: mongoose.ClientSession) {
  const release = await Release.findOne({ _id: id, section: sectionOf(req) }).session(session ?? null);
  if (!release) throw new HttpError(404, 'Release not found');
  return release;
}

// A pending release, for one of the decisions below, inside the transaction.
async function pendingRelease(req: Request, id: unknown, session: mongoose.ClientSession) {
  const release = await sectionRelease(req, id, session);
  if (!release) throw new HttpError(404, 'Release not found');
  if (release.status !== 'pending') throw new HttpError(409, `This release is already ${release.status}`);
  return release;
}

// POST /api/releases { date, recipient, refNo, requestedBy, reason, notes, lines: [{ item, quantity }], approveNow? }
// An encoder's release waits for the manager (pending) and holds the stock meanwhile. The manager
// can release directly with approveNow: it is approved at once and recorded as self-approved.
export async function createRelease(req: Request, res: Response) {
  const body = req.body ?? {};
  const recipient = text(body.recipient, 120);
  if (!recipient) throw new HttpError(400, 'Enter who receives the giveaway');
  const reason = String(body.reason ?? '') as (typeof REASONS)[number];
  if (!REASONS.includes(reason)) throw new HttpError(400, `Pick a reason: ${REASONS.join(', ')}`);
  const date = body.date ? parsePastDay(body.date) : today();
  const lines = parseLines(body.lines);
  const approveNow = body.approveNow === true;
  if (approveNow && !isAdmin(req)) throw new HttpError(403, 'Only the manager can release without approval');

  const section = sectionOf(req);
  const releaseNo = await nextId('release');
  const id = await inTransaction(async (session) => {
    await activeItems(lines.map((l) => l.item), section, session);
    const [release] = await Release.create(
      [
        {
          releaseNo,
          section,
          date,
          recipient,
          refNo: text(body.refNo, 40),
          requestedBy: text(body.requestedBy, 80),
          reason,
          notes: text(body.notes, 300),
          lines,
          createdBy: req.user!._id,
          ...(approveNow && { status: 'approved' as const, decidedBy: req.user!._id, decidedAt: new Date(), selfApproved: true }),
        },
      ],
      { session },
    );
    if (approveNow) {
      await releaseStock(release, session, req.user!._id);
      await release.save({ session });
    }
    await settleItems(itemIdsOf(release), session);
    await record(
      req,
      { action: 'release.create', target: releaseTarget(release), details: { lines, reason, approveNow } },
      session,
    );
    if (approveNow) await record(req, { action: 'release.approve', target: releaseTarget(release), details: { selfApproved: true } }, session);
    return release._id;
  });
  res.status(201).json({ release: await populated(id) });
}

// GET /api/releases?status=&search=&from=&to=&mine=1&page=&limit=
export async function listReleases(req: Request, res: Response) {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 25, maxLimit: 100 });
  const filter: Record<string, any> = { section: sectionOf(req) };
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
  const search = allWordsFilter(req.query.search, ['releaseNo', 'recipient', 'refNo', 'requestedBy', 'notes']);
  if (search) filter.$and = search.$and;

  const [total, releases] = await Promise.all([
    Release.countDocuments(filter),
    Release.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('lines.item', 'itemId name typeDesign boxNo')
      .populate('createdBy', 'name userId')
      .populate('decidedBy', 'name userId')
      .lean(),
  ]);
  res.json({ releases, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}

// GET /api/releases/:id
export async function getRelease(req: Request, res: Response) {
  const { _id } = await sectionRelease(req, parseObjectId(req.params.id, 'Release'));
  res.json({ release: await populated(_id) });
}

// POST /api/releases/:id/approve (manager) — the stock goes out: one OUT entry per line.
export async function approveRelease(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'Release');
  await inTransaction(async (session) => {
    const release = await pendingRelease(req, id, session);
    await activeItems(itemIdsOf(release), release.section, session);
    release.set({ status: 'approved', decidedBy: req.user!._id, decidedAt: new Date(), selfApproved: release.createdBy.equals(req.user!._id) });
    await releaseStock(release, session, req.user!._id);
    await release.save({ session });
    await settleItems(itemIdsOf(release), session);
    await record(req, { action: 'release.approve', target: releaseTarget(release) }, session);
  });
  res.json({ release: await populated(id) });
}

// POST /api/releases/:id/reject { note } (manager) — no stock moves; the hold is let go.
export async function rejectRelease(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'Release');
  const note = text(req.body?.note, 300);
  if (!note) throw new HttpError(400, 'Say why the request is rejected');
  await inTransaction(async (session) => {
    const release = await pendingRelease(req, id, session);
    release.set({ status: 'rejected', decidedBy: req.user!._id, decidedAt: new Date(), decisionNote: note });
    await release.save({ session });
    await settleItems(itemIdsOf(release), session);
    await record(req, { action: 'release.reject', target: releaseTarget(release), details: { note } }, session);
  });
  res.json({ release: await populated(id) });
}

// POST /api/releases/:id/cancel — whoever filed it (or the manager) withdraws a pending request.
export async function cancelRelease(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'Release');
  await inTransaction(async (session) => {
    const release = await pendingRelease(req, id, session);
    if (!isAdmin(req) && !release.createdBy.equals(req.user!._id)) throw new HttpError(403, 'Only whoever filed this request can cancel it');
    release.set({ status: 'cancelled', decidedBy: req.user!._id, decidedAt: new Date() });
    await release.save({ session });
    await settleItems(itemIdsOf(release), session);
    await record(req, { action: 'release.cancel', target: releaseTarget(release) }, session);
  });
  res.json({ release: await populated(id) });
}

// POST /api/releases/:id/void { note } (manager) — takes back an approved release entered by
// mistake: its OUT entries are removed and the stock returns.
export async function voidRelease(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'Release');
  const note = text(req.body?.note, 300);
  if (!note) throw new HttpError(400, 'Say why the release is voided');
  await inTransaction(async (session) => {
    const release = await sectionRelease(req, id, session);
    if (release.status !== 'approved') throw new HttpError(409, 'Only an approved release can be voided');
    await Transaction.deleteMany({ release: release._id }, { session });
    release.lines.forEach((line) => {
      line.transaction = undefined;
    });
    release.set({ status: 'voided', voidedBy: req.user!._id, voidedAt: new Date(), decisionNote: note });
    await release.save({ session });
    await settleItems(itemIdsOf(release), session);
    await record(req, { action: 'release.void', target: releaseTarget(release), details: { note } }, session);
  });
  res.json({ release: await populated(id) });
}
