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
  const [itemCount, outOfStock, lowStock, releasedThisMonth, recent] = await Promise.all([
    Item.countDocuments(active),
    Item.countDocuments({ ...active, balance: { $lte: 0 } }),
    Item.find({ ...active, lowStockThreshold: { $ne: null }, balance: { $gt: 0 }, $expr: { $lte: ['$balance', '$lowStockThreshold'] } })
      .sort({ balance: 1 })
      .limit(10),
    Transaction.aggregate([
      { $match: { ...scope, type: 'OUT', date: { $gte: monthStart, $lt: new Date(today().getTime() + DAY_MS) } } },
      { $group: { _id: null, quantity: { $sum: '$quantity' } } },
    ]),
    Release.find({ ...scope, status: 'released' }).sort({ date: -1, releaseNo: -1 }).limit(8).populate('lines.item', 'itemId name').lean(),
  ]);
  res.json({
    itemCount,
    outOfStock,
    lowStock,
    releasedThisMonth: releasedThisMonth[0]?.quantity ?? 0,
    recent,
  });
}
