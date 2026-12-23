import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import User from '../models/User';
import Item from '../models/Item';
import Release from '../models/Release';
import Transaction from '../models/Transaction';
import HttpError from '../utils/httpError';
import { isRole, ROLES } from '../config/roles';
import { DEFAULT_SECTIONS, isSection, SECTION_LABELS, SECTIONS, type Section } from '../config/sections';
import { record } from '../services/audit.service';
import { parseObjectId } from '../utils/parse';
import { lockedUntilByUser, unlockUser as clearUserLock } from '../services/loginThrottle.service';

// A user document's password method (models/User.ts); Mongoose doesn't type methods added later.
type WithSetPassword = { setPassword(password: string): Promise<void> };

export const MIN_PASSWORD_LENGTH = 8;

const label = (user: { name: string; userId: string }) => `${user.name} (${user.userId})`;

function parsePassword(value: unknown) {
  const password = String(value ?? '');
  if (password.length < MIN_PASSWORD_LENGTH) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  return password;
}

// The sections sent, checked, without repeats and in the usual order.
function parseSections(value: unknown): Section[] {
  if (!Array.isArray(value) || !value.every(isSection)) throw new HttpError(400, `Sections must be a list of: ${SECTIONS.join(', ')}`);
  return SECTIONS.filter((s) => value.includes(s));
}

function needsSection(role: string, sections: readonly Section[]) {
  if (role === 'encoder' && !sections.length) throw new HttpError(400, 'Pick at least one kind of stock the user keeps');
}

// A section with records can't be taken away: they would be hidden from everyone.
async function refuseIfUsed(owner: mongoose.Types.ObjectId, sections: Section[]) {
  for (const section of sections) {
    const scope = { owner, section };
    const used = (await Promise.all([Item.exists(scope), Release.exists(scope), Transaction.exists(scope)])).some(Boolean);
    if (used) throw new HttpError(409, `${SECTION_LABELS[section]} still has items or releases, so it can't be removed.`);
  }
}

// GET /api/users — every account, for the admin's Users page.
export async function listUsers(req: Request, res: Response) {
  const users = await User.find().sort({ name: 1, userId: 1 }).select('userId name role sections isActive lastLoginAt createdAt').lean();
  // lockedUntil: when a user locked out by wrong passwords may try again, or null.
  const locks = await lockedUntilByUser(users.map((u) => u.userId));
  res.json({ users: users.map((u) => ({ ...u, sections: u.sections ?? DEFAULT_SECTIONS, lockedUntil: locks.get(u.userId) ?? null })) });
}

// POST /api/users { userId, name, password, role, sections? }
export async function createUser(req: Request, res: Response) {
  const userId = String(req.body?.userId ?? '').trim().toLowerCase();
  const name = String(req.body?.name ?? '').trim();
  const role = String(req.body?.role ?? 'encoder');
  if (!userId || !name || !req.body?.password) throw new HttpError(400, 'Enter an ID, name, and password');
  const password = parsePassword(req.body.password);
  if (!isRole(role)) throw new HttpError(400, `Role must be one of: ${ROLES.join(', ')}`);
  const sections = req.body.sections === undefined ? [...DEFAULT_SECTIONS] : parseSections(req.body.sections);
  needsSection(role, sections);
  if (await User.exists({ userId })) throw new HttpError(409, 'That ID is already taken');

  const user = new User({ userId, name, role, sections });
  await (user as unknown as WithSetPassword).setPassword(password);
  try {
    await user.save();
  } catch (err) {
    if (err instanceof mongoose.Error.ValidationError) throw new HttpError(400, Object.values(err.errors)[0].message);
    // Another request saved the same ID between the check above and this save.
    if ((err as { code?: number }).code === 11000) throw new HttpError(409, 'That ID is already taken');
    throw err;
  }

  await record(req, { action: 'user.create', target: { type: 'user', id: user._id, label: label(user) }, details: { userId, name, role, sections } });
  res.status(201).json({ user });
}

// PATCH /api/users/:id { name?, role?, sections?, isActive? }. No one can disable their own account or
// take away their own admin role, so there is always an active admin.
export async function updateUser(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'User');
  const body = req.body ?? {};
  const user = await User.findById(id);
  if (!user) throw new HttpError(404, 'User not found');
  const self = user._id.equals(req.user!._id);

  const updates: { name?: string; role?: string; sections?: Section[]; isActive?: boolean } = {};
  if (body.name !== undefined) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) throw new HttpError(400, 'Enter a name');
    if (name.length > 80) throw new HttpError(400, 'Name must be at most 80 characters');
    updates.name = name;
  }
  if (body.role !== undefined) {
    if (!isRole(body.role)) throw new HttpError(400, `Role must be one of: ${ROLES.join(', ')}`);
    if (self && body.role !== 'admin') throw new HttpError(409, "You can't remove your own admin role.");
    updates.role = body.role;
  }
  const current = [...user.sections];
  if (body.sections !== undefined) {
    const sections = parseSections(body.sections);
    await refuseIfUsed(user._id, current.filter((s) => !sections.includes(s)));
    updates.sections = sections;
  }
  needsSection(updates.role ?? user.role, updates.sections ?? current);
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== 'boolean') throw new HttpError(400, 'isActive must be true or false');
    if (self && !body.isActive) throw new HttpError(409, "You can't disable your own account.");
    updates.isActive = body.isActive;
  }

  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [field, to] of Object.entries(updates)) {
    const from = field === 'sections' ? current : (user as unknown as Record<string, unknown>)[field];
    // As text, so two equal lists of sections count as the same.
    if (String(from) !== String(to)) changes[field] = { from, to };
  }
  if (Object.keys(changes).length) {
    user.set(updates);
    await user.save();
    await record(req, { action: 'user.update', target: { type: 'user', id: user._id, label: label(user) }, changes });
  }
  res.json({ user });
}

// POST /api/users/:id/password { password } — the admin sets a new password for a user.
export async function resetPassword(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'User');
  const password = parsePassword(req.body?.password);
  const user = await User.findById(id);
  if (!user) throw new HttpError(404, 'User not found');
  await (user as unknown as WithSetPassword).setPassword(password);
  await user.save();
  await record(req, { action: 'user.password_reset', target: { type: 'user', id: user._id, label: label(user) } });
  res.status(204).end();
}

// POST /api/users/:id/unlock — lets a user locked out by wrong passwords try again at once.
export async function unlockUser(req: Request, res: Response) {
  const id = parseObjectId(req.params.id, 'User');
  const user = await User.findById(id).select('userId name').lean();
  if (!user) throw new HttpError(404, 'User not found');
  const unlocked = await clearUserLock(user.userId);
  if (unlocked) await record(req, { action: 'user.unlock', target: { type: 'user', id: user._id, label: label(user) } });
  res.json({ unlocked });
}
