import type { Request, Response } from 'express';
import type ExcelJS from 'exceljs';
import HttpError from '../utils/httpError';
import { parseDay, today } from '../utils/parse';
import { record } from '../services/audit.service';
import { scopeOf } from '../middleware/auth';
import { SECTION_LABELS } from '../config/sections';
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
// "Office Supplies (Maria Cruz)": whose stock a report covers.
const stockLabel = (req: Request) => `${SECTION_LABELS[scopeOf(req).section]} (${req.owner!.name})`;
// "Office_Supplies_Maria_Cruz": the start of a report's file name. Plain letters and digits only,
// because it goes in a response header.
const filePrefix = (req: Request) =>
  stockLabel(req)
    .normalize('NFD')
    .replace(/[^A-Za-z0-9\s(]/g, '')
    .split(/[\s(]+/)
    .filter(Boolean)
    .join('_');

// GET /api/reports/summary?asOf=YYYY-MM-DD[&format=xlsx]
export async function summary(req: Request, res: Response) {
  const asOf = req.query.asOf ? parseDay(req.query.asOf, 'As of date') : today();
  if (wantsExcel(req)) return sendWorkbook(req, res, await summaryWorkbook(scopeOf(req), stockLabel(req), asOf), `${filePrefix(req)}_Summary_${dayText(asOf)}.xlsx`, 'summary');
  res.json({ asOf: dayText(asOf), rows: await summaryRows(scopeOf(req), asOf) });
}

// GET /api/reports/movement?from=&to=[&format=xlsx]
export async function movement(req: Request, res: Response) {
  const { from, to } = period(req);
  const name = from.getTime() === to.getTime() ? dayText(from) : `${dayText(from)}_to_${dayText(to)}`;
  if (wantsExcel(req)) return sendWorkbook(req, res, await movementWorkbook(scopeOf(req), stockLabel(req), from, to), `${filePrefix(req)}_Movement_${name}.xlsx`, 'movement');
  res.json({ from: dayText(from), to: dayText(to), rows: await movementRows(scopeOf(req), from, to) });
}

// GET /api/reports/released?from=&to=[&format=xlsx]
export async function released(req: Request, res: Response) {
  const { from, to } = period(req);
  if (wantsExcel(req)) return sendWorkbook(req, res, await releasedWorkbook(scopeOf(req), stockLabel(req), from, to), `${filePrefix(req)}_Released_${dayText(from)}_to_${dayText(to)}.xlsx`, 'released');
  res.json({ from: dayText(from), to: dayText(to), rows: await releasedRows(scopeOf(req), from, to) });
}
