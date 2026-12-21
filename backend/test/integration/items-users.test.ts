import { createRequire } from 'node:module';
import { describe, it, expect, beforeAll, afterAll, beforeEach, inject } from 'vitest';

const require = createRequire(import.meta.url);
const request = require('supertest') as typeof import('supertest');
const app = require('../../src/app') as typeof import('../../src/app');
const db = require('../helpers/db') as typeof import('../helpers/db');
const { PASSWORD, createUser } = require('../helpers/factories') as typeof import('../helpers/factories');
const { as } = require('../helpers/api') as typeof import('../helpers/api');

beforeAll(() => db.connect(inject('mongoUri')));
afterAll(() => db.disconnect());
beforeEach(() => db.clearDb());

describe('setup and login', () => {
  it('reports the database as connected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ db: 'connected', version: expect.any(String) });
  });

  it("signs in with its own cookie, not the inventory system's", async () => {
    await createUser({ userId: 'juan' });
    const res = await request(app).post('/api/auth/login').send({ userId: 'JUAN', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.passwordHash).toBeUndefined();
    expect(res.headers['set-cookie'][0]).toMatch(/^ebr_giveaways_token=.+HttpOnly/);
  });

  it('needs a signed-in user', async () => {
    expect((await request(app).get('/api/items')).status).toBe(401);
  });
});

describe('items', () => {
  it('adds an item with opening stock and refuses a duplicate name + type + box, ignoring case', async () => {
    const encoder = await createUser();
    const res = await as(encoder).post('/api/items', { name: ' GY Cap  Blue ', typeDesign: 'cap', boxNo: '29', openingQuantity: 12 });
    expect(res.status).toBe(201);
    expect(res.body.item).toMatchObject({ itemId: 'GA-00001', name: 'GY Cap Blue', typeDesign: 'CAP', boxNo: '29', balance: 12, available: 12 });

    const dup = await as(encoder).post('/api/items', { name: 'gy cap blue', typeDesign: 'Cap', boxNo: '29' });
    expect(dup.status).toBe(409);
    // Same name in another box is a different item.
    expect((await as(encoder).post('/api/items', { name: 'GY Cap Blue', typeDesign: 'CAP', boxNo: '30' })).status).toBe(201);
  });

  it('lists with search, box and stock filters', async () => {
    const encoder = await createUser();
    await as(encoder).post('/api/items', { name: 'GY Cap Blue', typeDesign: 'CAP', boxNo: '29', openingQuantity: 2 });
    await as(encoder).post('/api/items', { name: 'Prestone Umbrella', typeDesign: 'UMBRELLA', boxNo: '7' });
    expect((await as(encoder).get('/api/items?search=cap gy')).body.total).toBe(1);
    expect((await as(encoder).get('/api/items?box=7')).body.items[0].name).toBe('Prestone Umbrella');
    expect((await as(encoder).get('/api/items?stock=out')).body.total).toBe(1);
    const facets = (await as(encoder).get('/api/items/facets')).body;
    expect(facets.boxes).toEqual(['7', '29']);
  });

  it('only the manager sets low stock alerts and archives', async () => {
    const encoder = await createUser();
    const manager = await createUser({ role: 'admin' });
    const id = (await as(encoder).post('/api/items', { name: 'Mug', typeDesign: 'MUG' })).body.item._id;
    expect((await as(encoder).patch(`/api/items/${id}`, { lowStockThreshold: 3 })).status).toBe(403);
    expect((await as(manager, 'giveaways', encoder).patch(`/api/items/${id}`, { lowStockThreshold: 3 })).body.item.lowStockThreshold).toBe(3);
    expect((await as(encoder).post(`/api/items/${id}/archive`)).status).toBe(403);
    expect((await as(manager, 'giveaways', encoder).post(`/api/items/${id}/archive`)).body.item.archivedAt).toBeTruthy();
  });
});

describe('users', () => {
  it('the manager adds users; encoders cannot', async () => {
    const manager = await createUser({ role: 'admin' });
    const encoder = await createUser();
    const body = { userId: 'maria', name: 'Maria', password: 'longenough', role: 'encoder' };
    expect((await as(encoder).post('/api/users', body)).status).toBe(403);
    expect((await as(manager).post('/api/users', body)).status).toBe(201);
    expect((await as(manager).post('/api/users', body)).status).toBe(409);
    expect((await as(manager).post('/api/users', { ...body, userId: 'short', password: 'x' })).status).toBe(400);
  });

  it("a manager can't disable themselves or drop their own manager role", async () => {
    const manager = await createUser({ role: 'admin' });
    expect((await as(manager).patch(`/api/users/${manager.id}`, { isActive: false })).status).toBe(409);
    expect((await as(manager).patch(`/api/users/${manager.id}`, { role: 'encoder' })).status).toBe(409);
  });

  it('a disabled user is signed out at once', async () => {
    const manager = await createUser({ role: 'admin' });
    const encoder = await createUser();
    await as(manager).patch(`/api/users/${encoder.id}`, { isActive: false });
    expect((await as(encoder).get('/api/items')).status).toBe(401);
  });
});
