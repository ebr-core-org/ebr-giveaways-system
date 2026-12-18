import type { Request, Response } from 'express';
import User from '../models/User';
import HttpError from '../utils/httpError';
import { parseObjectId } from '../utils/parse';
import { record } from '../services/audit.service';
import { importWorkbook, readWorkbookRows } from '../services/import.service';
import { sectionOf } from '../middleware/auth';

// POST /api/import?filedBy=<user id>&apply=1 (manager), the workbook file as the request body.
// Imports into the section the manager has open, which must be empty. Without apply=1 it only
// checks: the report says what would be saved, and nothing is.
export async function importFile(req: Request, res: Response) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Choose the workbook file to import');
  const apply = req.query.apply === '1';
  const filer = req.query.filedBy ? await User.findOne({ _id: parseObjectId(req.query.filedBy, 'Filed by'), isActive: true }) : req.user!;
  if (!filer) throw new HttpError(400, 'Pick an active user for "Filed by"');

  const rows = await readWorkbookRows(req.body);
  const report = await importWorkbook({ rows, section: sectionOf(req), approver: req.user!, filer, apply });
  if (report.saved) {
    await record(req, {
      action: 'import.workbook',
      details: { items: report.items, stockIns: report.stockIns, releases: report.releases, filedBy: filer.userId },
    });
  }
  res.status(report.saved ? 201 : 200).json({ report });
}
