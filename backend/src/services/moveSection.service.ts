// Moves one kind of item from one of a user's sections to another, e.g. the service batteries that
// were imported with the office supplies. Its stock entries and releases go along, so only their
// section changes: item IDs, release numbers, dates and balances stay. Used by scripts/move-section.ts.
import type mongoose from 'mongoose';
import Item from '../models/Item';
import Release from '../models/Release';
import Transaction from '../models/Transaction';
import User from '../models/User';
import { SECTION_LABELS, SECTIONS, type Section } from '../config/sections';
import { inTransaction } from '../utils/db';
import { containsRegex } from '../utils/parse';
import { itemKey } from './workbook';

interface MoveOptions {
  owner: mongoose.Types.ObjectId;
  from: Section;
  to: Section;
  // The start of the items' type, ignoring case: "SERVICE BATTERY" also takes "SERVICE BATTERY C/O BEN".
  type: string;
  // false: only report what would move.
  apply: boolean;
}

export interface MoveReport {
  items: { itemId: string; name: string; typeDesign: string; balance: number }[];
  entries: number;
  releases: { releaseNo: string; recipient: string }[];
  saved: boolean;
}

// What would move, or an error when it can't move whole. Reads one after another: a transaction
// can't run them side by side.
async function planMove({ owner, from, to, type }: MoveOptions, session: mongoose.ClientSession | null) {
  const typeStart = Item.tidyUpper(type);
  if (!typeStart) throw new Error('Say which type of item to move');
  if (from === to) throw new Error('Pick two different sections');

  // Archived ones too: their history belongs with the others.
  const items = await Item.find({ owner, section: from, typeDesign: new RegExp(`^${containsRegex(typeStart).source}`) })
    .sort({ itemId: 1 })
    .session(session);
  if (!items.length) throw new Error(`No items in ${SECTION_LABELS[from]} have a type that starts with "${typeStart}"`);
  const ids = items.map((i) => i._id);
  const moving = new Set(ids.map(String));

  const releases = await Release.find({ 'lines.item': { $in: ids } }).sort({ releaseNo: 1 }).session(session);
  // A release is in one section, so it can't be split.
  const mixed = releases.filter((r) => r.lines.some((l) => !moving.has(String(l.item))));
  if (mixed.length) throw new Error(`${mixed.map((r) => r.releaseNo).join(', ')} also has items that stay in ${SECTION_LABELS[from]}`);

  const keyOf = (i: (typeof items)[number]) => itemKey(i.name, i.typeDesign, i.boxNo);
  const taken = new Set((await Item.find({ owner, section: to }).session(session)).map(keyOf));
  const doubles = items.filter((i) => taken.has(keyOf(i)));
  if (doubles.length) throw new Error(`${doubles.map((i) => `${i.itemId} ${i.name}`).join(', ')} is already in ${SECTION_LABELS[to]}`);

  const entries = await Transaction.countDocuments({ item: { $in: ids } }).session(session);
  return { ids, items, releases, entries };
}

export async function moveSection(options: MoveOptions): Promise<MoveReport> {
  const { owner, from, to, apply } = options;
  const report = ({ items, releases, entries }: Awaited<ReturnType<typeof planMove>>, saved: boolean): MoveReport => ({
    items: items.map(({ itemId, name, typeDesign, balance }) => ({ itemId, name, typeDesign, balance })),
    entries,
    releases: releases.map(({ releaseNo, recipient }) => ({ releaseNo, recipient })),
    saved,
  });
  if (!apply) return report(await planMove(options, null), false);

  return inTransaction(async (session) => {
    const plan = await planMove(options, session);
    // Before the records, which can only be opened in a section their owner keeps.
    const user = await User.findById(owner).session(session);
    if (!user) throw new Error('The user was not found');
    user.sections = SECTIONS.filter((s) => s === to || user.sections.includes(s));
    await user.save({ session });

    const scope = { owner, section: from };
    // Not an edit of the records themselves, so their updatedAt stays.
    const change = [{ $set: { section: to } }, { session, timestamps: false }] as const;
    const moved = {
      items: (await Item.updateMany({ ...scope, _id: { $in: plan.ids } }, ...change)).modifiedCount,
      entries: (await Transaction.updateMany({ ...scope, item: { $in: plan.ids } }, ...change)).modifiedCount,
      releases: (await Release.updateMany({ ...scope, _id: { $in: plan.releases.map((r) => r._id) } }, ...change)).modifiedCount,
    };
    // An entry or release saved under another section or user than its item: undo it all.
    if (moved.items !== plan.items.length || moved.entries !== plan.entries || moved.releases !== plan.releases.length) {
      throw new Error(`Only ${moved.items} items, ${moved.entries} entries and ${moved.releases} releases could be moved, so nothing was saved`);
    }
    return report(plan, true);
  });
}
