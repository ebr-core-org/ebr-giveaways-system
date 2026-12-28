import type { Request, Response } from 'express';
import User from '../models/User';
import Item from '../models/Item';
import { DEFAULT_SECTIONS, SECTIONS, stockName } from '../config/sections';

// GET /api/owners — whose stock can be opened, which sections they keep and what each is called
// (stockNames): every encoder, and anyone else who has items
// (an encoder made admin, say). Not the admin themselves otherwise: they keep no stock.
export async function listOwners(req: Request, res: Response) {
  const owners = await User.find({ $or: [{ role: 'encoder' }, { _id: { $in: await Item.distinct('owner') } }] })
    .sort({ name: 1, userId: 1 })
    .select('userId name role isActive sections')
    .lean();
  res.json({
    owners: owners.map((o) => ({
      ...o,
      sections: o.sections ?? DEFAULT_SECTIONS,
      stockNames: Object.fromEntries(SECTIONS.map((s) => [s, stockName(o, s)])),
    })),
  });
}
