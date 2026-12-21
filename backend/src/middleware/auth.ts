import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User';
import HttpError from '../utils/httpError';
import { jwtSecret } from '../config/env';
import type { Role } from '../config/roles';
import { DEFAULT_SECTION, isSection, type Section } from '../config/sections';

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
  req.section = isSection(section) ? section : DEFAULT_SECTION;
  next();
}

type UserDoc = InstanceType<typeof User>;

// Whose stock the request works in. An encoder only ever their own, whatever the header says. The
// manager: the user the app sends (X-Owner), or their own without one. An unknown user is refused,
// not replaced by the manager, so nothing is saved in the wrong person's stock.
async function ownerFor(user: UserDoc, asked: string | undefined): Promise<UserDoc> {
  if (user.role !== 'admin' || !asked || asked === user.id) return user;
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
export const isAdmin = (req: Request) => req.user?.role === 'admin';

// One user's section. Spread it into every query for, and new record of, items, releases and
// stock entries.
export interface Scope {
  owner: mongoose.Types.ObjectId;
  section: Section;
}
// The request's scope, for routes behind requireAuth (which always sets both).
export const scopeOf = (req: Request): Scope => ({ owner: req.owner!._id, section: req.section! });
