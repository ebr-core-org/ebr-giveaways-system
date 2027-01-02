import express, { Router } from 'express';
import { login, logout, me } from '../controllers/auth.controller';
import { listUsers, createUser, updateUser, resetPassword, unlockUser } from '../controllers/users.controller';
import { listItems, itemFacets, getItem, createItem, updateItem, archiveItem, restoreItem } from '../controllers/items.controller';
import { receiveStock, countStock, rollbackEntry, listEntries } from '../controllers/stock.controller';
import {
  createRelease,
  listReleases,
  getRelease,
  updateRelease,
  voidRelease,
} from '../controllers/releases.controller';
import { summary, movement, released } from '../controllers/reports.controller';
import { getDashboard } from '../controllers/dashboard.controller';
import { listAuditLog } from '../controllers/audit.controller';
import { getHealth } from '../controllers/health.controller';
import { listOwners } from '../controllers/owners.controller';
import { importFile } from '../controllers/import.controller';
import { requireAuth, requireAdmin, viewStock, changeStock } from '../middleware/auth';

// Every API route in one place. Signed in: requireAuth. Admin only: requireAdmin.
// Stock: viewStock to read (everyone), changeStock to change (its owner and the admin).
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

// Whose stock can be opened (the sidebar's picker).
api.get('/owners', requireAuth, listOwners);

api.get('/items', requireAuth, viewStock, listItems);
api.get('/items/facets', requireAuth, viewStock, itemFacets);
api.get('/items/:id', requireAuth, viewStock, getItem);
api.post('/items', requireAuth, changeStock, createItem);
api.patch('/items/:id', requireAuth, changeStock, updateItem);
api.post('/items/:id/archive', requireAuth, changeStock, archiveItem);
api.post('/items/:id/restore', requireAuth, changeStock, restoreItem);

api.get('/stock', requireAuth, viewStock, listEntries);
api.post('/stock/receive', requireAuth, changeStock, receiveStock);
api.post('/stock/count', requireAuth, changeStock, countStock);
api.delete('/stock/:id', requireAuth, changeStock, rollbackEntry);

api.get('/releases', requireAuth, viewStock, listReleases);
api.post('/releases', requireAuth, changeStock, createRelease);
api.get('/releases/:id', requireAuth, viewStock, getRelease);
api.patch('/releases/:id', requireAuth, changeStock, updateRelease);
api.post('/releases/:id/void', requireAuth, changeStock, voidRelease);

api.get('/reports/summary', requireAuth, viewStock, summary);
api.get('/reports/movement', requireAuth, viewStock, movement);
api.get('/reports/released', requireAuth, viewStock, released);

api.get('/dashboard', requireAuth, viewStock, getDashboard);
api.get('/audit', requireAuth, requireAdmin, listAuditLog);
// The workbook arrives as the raw request body (no form encoding), up to 20 MB.
api.post('/import', requireAuth, requireAdmin, changeStock, express.raw({ type: () => true, limit: '20mb' }), importFile);

export = api;
