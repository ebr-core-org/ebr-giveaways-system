import type { Request, Response } from 'express';
import AuditLog from '../models/AuditLog';
import HttpError from '../utils/httpError';
import { parseDay, parseObjectId, allWordsFilter, parsePage } from '../utils/parse';
import { isSection } from '../config/sections';

const { ACTIONS } = AuditLog;

// The Activity page's "type" filter → the actions each covers.
const TYPES: { value: string; label: string; actions: readonly string[] }[] = [
  { value: 'login', label: 'Logins', actions: ['auth.login', 'auth.logout', 'auth.login_failed'] },
  { value: 'item', label: 'Items', actions: ACTIONS.filter((a) => a.startsWith('item.')) },
  { value: 'stock', label: 'Stock in and counts', actions: ACTIONS.filter((a) => a.startsWith('stock.')) },
  { value: 'release', label: 'Releases', actions: ACTIONS.filter((a) => a.startsWith('release.')) },
  { value: 'report', label: 'Reports', actions: ['report.export'] },
  { value: 'import', label: 'Imports', actions: ['import.workbook'] },
  { value: 'user', label: 'Users', actions: ACTIONS.filter((a) => a.startsWith('user.')) },
];
const DAY_MS = 24 * 60 * 60 * 1000;

// GET /api/audit?type=&owner=&section=&from=&to=&search=&page=&limit= — the manager's Activity page.
export async function listAuditLog(req: Request, res: Response) {
  const { page, limit, skip } = parsePage(req.query, { defaultLimit: 50, maxLimit: 100 });
  const filter: Record<string, any> = {};
  if (req.query.type) {
    const type = TYPES.find((t) => t.value === req.query.type);
    if (!type) throw new HttpError(400, `Unknown activity type: ${req.query.type}`);
    filter.action = { $in: type.actions };
  }
  if (req.query.owner) filter['owner.user'] = parseObjectId(req.query.owner, 'User');
  if (req.query.section) {
    if (!isSection(req.query.section)) throw new HttpError(400, `Unknown section: ${req.query.section}`);
    filter.section = req.query.section;
  }
  if (req.query.from || req.query.to) {
    filter.at = {};
    if (req.query.from) filter.at.$gte = parseDay(req.query.from, 'From date');
    if (req.query.to) filter.at.$lt = new Date(parseDay(req.query.to, 'To date').getTime() + DAY_MS);
  }
  const search = allWordsFilter(req.query.search, ['target.label', 'details.userId', 'actor.userId', 'actor.name']);
  if (search) filter.$and = search.$and;

  const [total, entries] = await Promise.all([
    AuditLog.countDocuments(filter),
    AuditLog.find(filter).sort({ at: -1, _id: -1 }).skip(skip).limit(limit).lean(),
  ]);
  res.json({ entries, types: TYPES.map(({ value, label }) => ({ value, label })), page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) });
}
