import type { Request, Response } from 'express';
import type mongoose from 'mongoose';
import User from '../models/User';
import Item from '../models/Item';
import Release from '../models/Release';
import { SECTIONS, type Section } from '../config/sections';

// GET /api/owners (manager) — whose stock can be opened: every encoder, anyone else who has items
// (an encoder made manager, say), and the manager themselves. pending: the requests waiting for
// approval in each of their sections, so none is missed while another user's stock is open.
export async function listOwners(req: Request, res: Response) {
  const [withItems, waiting] = await Promise.all([
    Item.distinct('owner'),
    Release.aggregate<{ _id: { owner: mongoose.Types.ObjectId; section: Section }; count: number }>([
      { $match: { status: 'pending' } },
      { $group: { _id: { owner: '$owner', section: '$section' }, count: { $sum: 1 } } },
    ]),
  ]);
  const users = await User.find({ $or: [{ role: 'encoder' }, { _id: { $in: [...withItems, req.user!._id] } }] })
    .sort({ name: 1, userId: 1 })
    .select('userId name role isActive')
    .lean();
  const counts = new Map(waiting.map((w) => [`${w._id.owner}:${w._id.section}`, w.count]));
  res.json({
    owners: users.map((u) => ({ ...u, pending: Object.fromEntries(SECTIONS.map((s) => [s, counts.get(`${u._id}:${s}`) ?? 0])) })),
  });
}
