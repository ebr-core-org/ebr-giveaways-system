import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import User from '../../src/models/User';
import Item from '../../src/models/Item';
import { AUTH_COOKIE } from '../../src/middleware/auth';
import { jwtSecret } from '../../src/config/env';
import { nextId } from '../../src/services/ids.service';
import type { Section } from '../../src/config/sections';

export type TestUser = InstanceType<typeof User>;

export const PASSWORD = 'password123';
// Hashed once with few rounds: the app's 12 rounds would make every test user slow.
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

let seq = 0;

// A saved user (an encoder unless role says otherwise) who keeps Giveaways and Office Supplies.
export async function createUser(overrides: Record<string, unknown> = {}): Promise<TestUser> {
  seq += 1;
  return User.create({ userId: `user${seq}`, name: `Test User ${seq}`, passwordHash: PASSWORD_HASH, role: 'encoder', sections: ['giveaways', 'office'], ...overrides });
}

// A saved item of `owner` with no stock (in Giveaways unless overrides say otherwise). Give it
// stock through the API (receive), so the ledger is real.
export async function createItem(owner: Pick<TestUser, '_id'>, overrides: Record<string, unknown> = {}) {
  seq += 1;
  const section = (overrides.section as Section | undefined) ?? 'giveaways';
  return Item.create({ owner: owner._id, section, itemId: await nextId('item', section), name: `Test Cap ${seq}`, typeDesign: 'CAP', boxNo: '1', ...overrides });
}

// The Cookie header that signs `user` in.
export function authCookie(user: Pick<TestUser, 'id' | 'role'>) {
  const token = jwt.sign({ sub: user.id, role: user.role }, jwtSecret, { expiresIn: '1h' });
  return `${AUTH_COOKIE}=${token}`;
}
