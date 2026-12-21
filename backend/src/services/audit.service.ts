import mongoose from 'mongoose';
import type { Request } from 'express';
import AuditLog from '../models/AuditLog';
import logger from '../config/logger';

const { RETENTION_SECONDS } = AuditLog;

type Action = (typeof AuditLog.ACTIONS)[number];

// Who did it: a user document, or the user found at login.
interface ActorLike {
  _id: mongoose.Types.ObjectId;
  userId?: string;
  name?: string;
  role?: string | null;
}

// What an entry is about.
export interface AuditTarget {
  type: (typeof AuditLog.TARGET_TYPES)[number];
  id?: mongoose.Types.ObjectId;
  label?: string;
}

export interface AuditEntryInput {
  action: Action;
  target?: AuditTarget;
  changes?: Record<string, unknown> | null;
  details?: Record<string, unknown>;
  actor?: ActorLike | null;
}

// "GA-00012 · GY Cap Blue · CAP · Box 29"
export function itemLabel(item: { itemId?: string | null; name?: string | null; typeDesign?: string | null; boxNo?: string | null }) {
  return [item.itemId, item.name, item.typeDesign, item.boxNo && `Box ${item.boxNo}`].filter(Boolean).join(' · ');
}

export function itemTarget(item: { _id?: mongoose.Types.ObjectId; itemId?: string | null; name?: string | null; typeDesign?: string | null; boxNo?: string | null }): AuditTarget {
  return { type: 'item', id: item._id, label: itemLabel(item) };
}

export function releaseTarget(release: { _id: mongoose.Types.ObjectId; releaseNo: string; recipient?: string | null }): AuditTarget {
  return { type: 'release', id: release._id, label: [release.releaseNo, release.recipient].filter(Boolean).join(' · ') };
}

function actorOf(user: ActorLike | null | undefined) {
  return user ? { user: user._id, userId: user.userId, name: user.name, role: user.role } : undefined;
}

// Writes one entry for the signed-in user (or `actor`, e.g. at login). Pass the request's
// MongoDB session so the entry is saved, or rolled back, together with the change.
export async function record(
  req: Request,
  { action, target, changes, details, actor = req.user }: AuditEntryInput,
  session?: mongoose.ClientSession,
) {
  const [entry] = await AuditLog.create(
    [
      {
        action,
        actor: actorOf(actor),
        target,
        changes,
        details,
        // Logins and user changes aren't about anyone's stock.
        ...(req.section &&
          req.owner &&
          !action.startsWith('auth.') &&
          !action.startsWith('user.') && { section: req.section, owner: { user: req.owner._id, name: req.owner.name } }),
        ip: req.ip,
        userAgent: String(req.get('User-Agent') ?? '').slice(0, 300),
      },
    ],
    { session },
  );
  return entry;
}

// For logins and logouts: a logging problem is reported but never stops anyone signing in.
export async function recordQuietly(req: Request, entry: AuditEntryInput) {
  try {
    await record(req, entry);
  } catch (err) {
    logger.error({ err, action: entry.action }, 'Could not write audit log entry');
  }
}

// { field: { from, to } } for the fields whose value differs, or null when nothing changed.
export function diff(before: Record<string, unknown>, after: Record<string, unknown>, fields: string[]) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const field of fields) {
    const from = before[field] ?? '';
    const to = after[field] ?? '';
    if (from !== to) changes[field] = { from, to };
  }
  return Object.keys(changes).length ? changes : null;
}

// MongoDB keeps an existing TTL index's expiry when the code asks for a new one, so a
// changed RETENTION_SECONDS is applied here at startup. Returns { from, to } when it changed.
export async function syncAuditRetention() {
  const indexes = await AuditLog.collection.indexes().catch(() => []); // no collection yet
  const ttl = indexes.find((index) => index.expireAfterSeconds != null);
  if (!ttl || ttl.expireAfterSeconds === RETENTION_SECONDS) return null;

  // Only called once connected (server.ts), so the connection has a db.
  await mongoose.connection.db!.command({
    collMod: AuditLog.collection.collectionName,
    index: { name: ttl.name, expireAfterSeconds: RETENTION_SECONDS },
  });
  return { from: ttl.expireAfterSeconds, to: RETENTION_SECONDS };
}
