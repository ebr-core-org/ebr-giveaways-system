import type { Request, Response } from 'express';
import HttpError from '../utils/httpError';
import { record } from '../services/audit.service';
import { importWorkbook, readWorkbookRows } from '../services/import.service';
import { scopeOf } from '../middleware/auth';
import { stockName } from '../config/sections';

// POST /api/import?apply=1 (admin), the workbook file as the request body.
// Imports into the user's stock and section the admin has open, which must be empty. Without apply=1
// it only checks: the report says what would be saved, and nothing is.
export async function importFile(req: Request, res: Response) {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'Choose the workbook file to import');
  const apply = req.query.apply === '1';

  const rows = await readWorkbookRows(req.body);
  const scope = scopeOf(req);
  const report = await importWorkbook({ rows, scope, stockName: stockName(req.owner!, scope.section), apply });
  if (report.saved) {
    await record(req, {
      action: 'import.workbook',
      details: { items: report.items, stockIns: report.stockIns, releases: report.releases },
    });
  }
  res.status(report.saved ? 201 : 200).json({ report });
}
