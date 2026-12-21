import express, { Router } from 'express';
import { login, logout, me } from '../controllers/auth.controller';
import { listUsers, createUser, updateUser, resetPassword, unlockUser } from '../controllers/users.controller';
import { listItems, itemFacets, getItem, createItem, updateItem, archiveItem, restoreItem } from '../controllers/items.controller';
import { receiveStock, countStock, rollbackEntry, listEntries } from '../controllers/stock.controller';
import {
  createRelease,
  listReleases,
  getRelease,
  approveRelease,
  rejectRelease,
  cancelRelease,
  voidRelease,
} from '../controllers/releases.controller';
import { summary, movement, released } from '../controllers/reports.controller';
import { getDashboard } from '../controllers/dashboard.controller';
import { listAuditLog } from '../controllers/audit.controller';
import { getHealth } from '../controllers/health.controller';
import { listOwners } from '../controllers/owners.controller';
import { importFile } from '../controllers/import.controller';
import { requireAuth, requireAdmin } from '../middleware/auth';

// Every API route in one place. Signed in: requireAuth. Manager only: requireAdmin.
const api = Router();

api.get('/health', getHealth);

api.post('/auth/login', login);
api.post('/auth/logout', logout);
api.get('/auth/me', requireAuth, me);

api.get('/users', requireAuth, requireAdmin, listUsers);
api.post('/users', requireAuth, requireAdmin, createUser);
api.patch('/users/:id', requireAuth, requireAdmin, updateUser);
api.post('/users/:id/password', requireAuth, requireAdmin, resetPassword);
api.post('/users/:id/unlock', requireAuth, requireAdmin, unlockUser);

// Whose stock the manager can open (the sidebar's picker).
api.get('/owners', requireAuth, requireAdmin, listOwners);

api.get('/items', requireAuth, listItems);
api.get('/items/facets', requireAuth, itemFacets);
api.get('/items/:id', requireAuth, getItem);
api.post('/items', requireAuth, createItem);
api.patch('/items/:id', requireAuth, updateItem);
api.post('/items/:id/archive', requireAuth, requireAdmin, archiveItem);
api.post('/items/:id/restore', requireAuth, requireAdmin, restoreItem);

api.get('/stock', requireAuth, listEntries);
api.post('/stock/receive', requireAuth, receiveStock);
api.post('/stock/count', requireAuth, countStock);
api.delete('/stock/:id', requireAuth, requireAdmin, rollbackEntry);

api.get('/releases', requireAuth, listReleases);
api.post('/releases', requireAuth, createRelease);
api.get('/releases/:id', requireAuth, getRelease);
api.post('/releases/:id/approve', requireAuth, requireAdmin, approveRelease);
api.post('/releases/:id/reject', requireAuth, requireAdmin, rejectRelease);
api.post('/releases/:id/cancel', requireAuth, cancelRelease);
api.post('/releases/:id/void', requireAuth, requireAdmin, voidRelease);

api.get('/reports/summary', requireAuth, summary);
api.get('/reports/movement', requireAuth, movement);
api.get('/reports/released', requireAuth, released);

api.get('/dashboard', requireAuth, getDashboard);
api.get('/audit', requireAuth, requireAdmin, listAuditLog);
// The workbook arrives as the raw request body (no form encoding), up to 20 MB.
api.post('/import', requireAuth, requireAdmin, express.raw({ type: () => true, limit: '20mb' }), importFile);

export = api;
