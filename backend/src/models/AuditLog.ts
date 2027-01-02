import mongoose from 'mongoose';
import { SECTIONS } from '../config/sections';

// Every action an audit log entry can record. See services/audit.service.ts.
const ACTIONS = [
  'auth.login',
  'auth.login_failed',
  'auth.logout',
  'user.create',
  'user.update',
  'user.password_reset',
  'user.unlock',
  'item.create',
  'item.update',
  'item.archive',
  'item.restore',
  'stock.receive',
  'stock.count',
  'stock.rollback',
  'release.create',
  'release.update',
  'release.void',
  'report.export',
  'import.workbook',
  // From when releases needed approval. No longer recorded; listed so the old entries still filter.
  'release.approve',
  'release.reject',
  'release.cancel',
] as const;

const TARGET_TYPES = ['item', 'user', 'transaction', 'release'] as const;

// How long entries are kept. Changing it also updates an existing database's TTL index
// at startup (services/audit.service.ts syncAuditRetention).
const RETENTION_SECONDS = 365 * 24 * 60 * 60; // 1 year: few entries, and releases are worth tracing

// Who did what, to what, and when. Append-only: entries are never edited or deleted
// by the app; MongoDB removes them after RETENTION_SECONDS (TTL index below).
const auditLogSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now },
    action: { type: String, enum: ACTIONS, required: true },
    // A copy of the user at the time, so the entry stays readable if they're renamed.
    // Empty for failed logins (the attempted ID is in details).
    actor: {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      userId: String,
      name: String,
      role: String,
    },
    target: {
      type: { type: String, enum: TARGET_TYPES },
      id: mongoose.Schema.Types.ObjectId,
      label: String,
    },
    // Edits: { field: { from, to } } for the fields that changed.
    changes: mongoose.Schema.Types.Mixed,
    details: mongoose.Schema.Types.Mixed,
    // The section the item, stock, release or report action was in. Empty for logins and users.
    section: { type: String, enum: SECTIONS },
    // Whose stock it was, with their name at the time. Empty where section is.
    owner: {
      user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      name: String,
    },
    ip: String,
    userAgent: String,
  },
  { versionKey: false },
);

auditLogSchema.index({ action: 1, at: -1 });
auditLogSchema.index({ 'actor.user': 1, at: -1 });
auditLogSchema.index({ 'target.id': 1, at: -1 });
auditLogSchema.index({ at: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

// Append-only. (TTL expiry runs inside MongoDB, so it isn't blocked by this.)
const WRITE_OPS: mongoose.MongooseQueryOrDocumentMiddleware[] = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'findOneAndReplace',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
];
auditLogSchema.pre(WRITE_OPS, { document: true, query: true }, function refuse() {
  throw new Error('Audit log entries cannot be changed or deleted');
});

export = Object.assign(mongoose.model('AuditLog', auditLogSchema), { ACTIONS, TARGET_TYPES, RETENTION_SECONDS });
