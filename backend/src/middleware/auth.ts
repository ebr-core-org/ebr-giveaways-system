import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User';
import HttpError from '../utils/httpError';
import { jwtSecret } from '../config/env';
import type { Role } from '../config/roles';
import { isSection, SECTION_LABELS, type Section } from '../config/sections';

// Not the inventory system's cookie name, so being signed in to one never confuses the other.
export const AUTH_COOKIE = 'ebr_giveaways_token';

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[AUTH_COOKIE];
  if (!token) throw new HttpError(401, 'Not signed in');

  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, jwtSecret) as jwt.JwtPayload;
  } catch {
    throw new HttpError(401, 'Session expired, please sign in again');
  }

  // Every request reloads the account, so a disabled user or a changed role applies at once.
  const user = await User.findById(payload.sub);
  if (!user || !user.isActive) throw new HttpError(401, 'Not signed in');

  req.user = user;
  req.owner = await ownerFor(user, req.get('X-Owner'));
  const section = req.get('X-Section');
  // Without one (or an unknown one): the first the owner keeps.
  req.section = isSection(section) ? section : req.owner.sections[0];
  next();
}

type UserDoc = InstanceType<typeof User>;

// Whose stock the request works in: the user the app sends (X-Owner), or the signed-in user's own
// without one. An unknown user is refused, not replaced by the signed-in user, so nothing is saved
// in the wrong person's stock. What they may do there: viewStock and changeStock below.
async function ownerFor(user: UserDoc, asked: string | undefined): Promise<UserDoc> {
  if (!asked || asked === user.id) return user;
  const owner = mongoose.isValidObjectId(asked) ? await User.findById(asked) : null;
  if (!owner) throw new HttpError(400, 'The user whose stock you picked was not found');
  return owner;
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(req.user?.role as Role)) throw new HttpError(403, 'You do not have access to this action');
    next();
  };
}

export const requireAdmin = requireRole('admin');

// For routes that read stock: anyone signed in may, in a section its owner keeps. Not part of
// requireAuth, because pages without stock (Users, say) send a section too.
export function viewStock(req: Request, res: Response, next: NextFunction) {
  const { owner, section } = req;
  if (!section || !owner!.sections.includes(section)) {
    throw new HttpError(403, `${owner!.name} does not keep ${section ? SECTION_LABELS[section] : 'any stock'}`);
  }
  next();
}

// For routes that change stock: only its owner, or the admin.
export function changeStock(req: Request, res: Response, next: NextFunction) {
  if (req.user!.role !== 'admin' && !req.owner!._id.equals(req.user!._id)) throw new HttpError(403, 'You can only view this stock');
  viewStock(req, res, next);
}

// One user's section. Spread it into every query for, and new record of, items, releases and
// stock entries.
export interface Scope {
  owner: mongoose.Types.ObjectId;
  section: Section;
}
// The request's scope, for routes behind viewStock or changeStock (which check both).
export const scopeOf = (req: Request): Scope => ({ owner: req.owner!._id, section: req.section! });
