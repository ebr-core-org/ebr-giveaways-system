import type { Request, Response } from 'express';
import User from '../models/User';
import Item from '../models/Item';

// GET /api/owners (admin) — whose stock can be opened: every encoder, and anyone else who has items
// (an encoder made admin, say). Not the admin themselves otherwise: they keep no stock.
export async function listOwners(req: Request, res: Response) {
  const owners = await User.find({ $or: [{ role: 'encoder' }, { _id: { $in: await Item.distinct('owner') } }] })
    .sort({ name: 1, userId: 1 })
    .select('userId name role isActive')
    .lean();
  res.json({ owners });
}
