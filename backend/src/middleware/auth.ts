import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import User from '../models/User';
import HttpError from '../utils/httpError';
import { jwtSecret } from '../config/env';
import type { Role } from '../config/roles';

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
  next();
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!roles.includes(req.user?.role as Role)) throw new HttpError(403, 'You do not have access to this action');
    next();
  };
}

export const requireAdmin = requireRole('admin');
export const isAdmin = (req: Request) => req.user?.role === 'admin';
