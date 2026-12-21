import type { Request, Response } from 'express';
import Item from '../models/Item';
import Release from '../models/Release';
import Transaction from '../models/Transaction';
import { today } from '../utils/parse';
import { scopeOf } from '../middleware/auth';

const DAY_MS = 24 * 60 * 60 * 1000;

// GET /api/dashboard — the home page's numbers and short lists, for the request's owner and section.
export async function getDashboard(req: Request, res: Response) {
  const scope = scopeOf(req);
  const active = { ...Item.ACTIVE, ...scope };
  const monthStart = new Date(Date.UTC(today().getUTCFullYear(), today().getUTCMonth(), 1));
  const available = { $subtract: ['$balance', '$pending'] };
  const [itemCount, outOfStock, lowStock, pendingCount, pending, releasedThisMonth, recent] = await Promise.all([
    Item.countDocuments(active),
    Item.countDocuments({ ...active, $expr: { $lte: [available, 0] } }),
    Item.find({ ...active, lowStockThreshold: { $ne: null }, $expr: { $and: [{ $gt: [available, 0] }, { $lte: [available, '$lowStockThreshold'] }] } })
      .sort({ balance: 1 })
      .limit(10),
    Release.countDocuments({ ...scope, status: 'pending' }),
    Release.find({ ...scope, status: 'pending' }).sort({ createdAt: 1 }).limit(10).populate('lines.item', 'itemId name').populate('createdBy', 'name').lean(),
    Transaction.aggregate([
      { $match: { ...scope, type: 'OUT', date: { $gte: monthStart, $lt: new Date(today().getTime() + DAY_MS) } } },
      { $group: { _id: null, quantity: { $sum: '$quantity' } } },
    ]),
    // Imported releases share one approval time, so the release date then number order them.
    Release.find({ ...scope, status: 'approved' }).sort({ decidedAt: -1, date: -1, releaseNo: -1 }).limit(8).populate('lines.item', 'itemId name').lean(),
  ]);
  res.json({
    itemCount,
    outOfStock,
    lowStock,
    pendingCount,
    pending,
    releasedThisMonth: releasedThisMonth[0]?.quantity ?? 0,
    recent,
  });
}
