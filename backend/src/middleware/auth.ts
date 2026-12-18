import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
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
  req.section = sectionFor(user, req.get('X-Section'));
  next();
}

// The manager works in the section the app sends (X-Section); an encoder only ever in their own,
// whatever the header says.
export function sectionFor(user: { role?: string | null; section?: string | null }, asked: unknown): Section {
  if (user.role === 'admin') return isSection(asked) ? asked : DEFAULT_SECTION;
  return isSection(user.section) ? user.section : DEFAULT_SECTION;
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(req.user?.role as Role)) throw new HttpError(403, 'You do not have access to this action');
    next();
  };
}

export const requireAdmin = requireRole('admin');
export const isAdmin = (req: Request) => req.user?.role === 'admin';
// The request's section; requireAuth always sets it.
export const sectionOf = (req: Request): Section => req.section ?? DEFAULT_SECTION;
