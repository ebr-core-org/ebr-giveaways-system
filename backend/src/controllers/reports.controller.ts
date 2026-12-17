import type { Request, Response } from 'express';
import type ExcelJS from 'exceljs';
import HttpError from '../utils/httpError';
import { parseDay, today } from '../utils/parse';
import { record } from '../services/audit.service';
import {
  dayText,
  movementRows,
  movementWorkbook,
  releasedRows,
  releasedWorkbook,
  summaryRows,
  summaryWorkbook,
} from '../services/reports.service';

const MAX_DAYS = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

function period(req: Request) {
  const from = req.query.from ? parseDay(req.query.from, 'From date') : today();
  const to = req.query.to ? parseDay(req.query.to, 'To date') : from;
  if (to < from) throw new HttpError(400, 'The To date is before the From date');
  if ((to.getTime() - from.getTime()) / DAY_MS > MAX_DAYS) throw new HttpError(400, `Pick at most ${MAX_DAYS} days`);
  return { from, to };
}

async function sendWorkbook(req: Request, res: Response, workbook: ExcelJS.Workbook, fileName: string, report: string) {
  await record(req, { action: 'report.export', details: { report, query: req.query } });
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  await workbook.xlsx.write(res);
  res.end();
}

const wantsExcel = (req: Request) => req.query.format === 'xlsx';

// GET /api/reports/summary?asOf=YYYY-MM-DD[&format=xlsx]
export async function summary(req: Request, res: Response) {
  const asOf = req.query.asOf ? parseDay(req.query.asOf, 'As of date') : today();
  if (wantsExcel(req)) return sendWorkbook(req, res, await summaryWorkbook(asOf), `Giveaways_Summary_${dayText(asOf)}.xlsx`, 'summary');
  res.json({ asOf: dayText(asOf), rows: await summaryRows(asOf) });
}

// GET /api/reports/movement?from=&to=[&format=xlsx]
export async function movement(req: Request, res: Response) {
  const { from, to } = period(req);
  const name = from.getTime() === to.getTime() ? dayText(from) : `${dayText(from)}_to_${dayText(to)}`;
  if (wantsExcel(req)) return sendWorkbook(req, res, await movementWorkbook(from, to), `Giveaways_Movement_${name}.xlsx`, 'movement');
  res.json({ from: dayText(from), to: dayText(to), rows: await movementRows(from, to) });
}

// GET /api/reports/released?from=&to=[&format=xlsx]
export async function released(req: Request, res: Response) {
  const { from, to } = period(req);
  if (wantsExcel(req)) return sendWorkbook(req, res, await releasedWorkbook(from, to), `Giveaways_Released_${dayText(from)}_to_${dayText(to)}.xlsx`, 'released');
  res.json({ from: dayText(from), to: dayText(to), rows: await releasedRows(from, to) });
}
