import mongoose from 'mongoose';
import { SECTIONS } from '../config/sections';

// Why a giveaway goes out. Keep in step with frontend/src/utils/releases.ts.
const REASONS = ['Customer promo', 'Employee', 'Event', 'Management request', 'Other'] as const;

// pending:   filed by an encoder, waiting for the manager. Holds the stock (Item.pending).
// approved:  the manager approved it (or released it directly); its lines are OUT entries.
// rejected:  the manager said no, with a reason. Holds nothing.
// cancelled: withdrawn while pending, by whoever filed it or the manager. Holds nothing.
// voided:    an approved release taken back by the manager (wrong entry); its OUT entries are removed.
const STATUSES = ['pending', 'approved', 'rejected', 'cancelled', 'voided'] as const;
const LINE_LIMIT = 30;

const lineSchema = new mongoose.Schema(
  {
    item: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    quantity: {
      type: Number,
      required: true,
      min: [1, 'Quantity must be at least 1'],
      validate: { validator: Number.isInteger, message: 'Quantity must be a whole number' },
    },
    // Set on approval: the OUT entry for this line.
    transaction: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' },
  },
  { _id: false },
);

const releaseSchema = new mongoose.Schema(
  {
    // Permanent, human-readable number such as REL-00001 (services/ids.service.ts).
    releaseNo: { type: String, required: true },
    // Whose stock it comes out of, and which section (config/sections.ts), the same as its items'.
    // (createdBy is who filed it: the manager can file one from another user's stock.)
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    section: { type: String, enum: SECTIONS, required: true },
    status: { type: String, enum: STATUSES, default: 'pending' },
    lines: {
      type: [lineSchema],
      validate: { validator: (lines: unknown[]) => lines.length >= 1 && lines.length <= LINE_LIMIT, message: `1 to ${LINE_LIMIT} items` },
    },
    // Who gets it.
    recipient: { type: String, required: true, trim: true, maxlength: 120 },
    // DR / OR / BRR number of the sale or document it goes with, if any.
    refNo: { type: String, default: '', trim: true, maxlength: 40 },
    // Who asked for it, e.g. "Salesman Ryan", "Sir EBR".
    requestedBy: { type: String, default: '', trim: true, maxlength: 80 },
    reason: { type: String, enum: REASONS, required: true },
    notes: { type: String, default: '', trim: true, maxlength: 300 },
    // The day the giveaway goes out (calendar day, UTC midnight). The OUT entries use it.
    date: { type: Date, required: true },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Approve, reject, cancel or void: who and when. selfApproved: the manager released it directly.
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedAt: Date,
    selfApproved: { type: Boolean, default: false },
    // Void: who took back an approved release, and when (decidedBy stays the approver).
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    voidedAt: Date,
    // Reject or void: why.
    decisionNote: { type: String, default: '', trim: true, maxlength: 300 },
    importedRow: Number,
  },
  { timestamps: true },
);

releaseSchema.index({ releaseNo: 1 }, { unique: true });
releaseSchema.index({ owner: 1, section: 1, status: 1, createdAt: -1 });
releaseSchema.index({ 'lines.item': 1, status: 1 });
releaseSchema.index({ owner: 1, section: 1, date: -1 });

export = Object.assign(mongoose.model('Release', releaseSchema), { REASONS, STATUSES, LINE_LIMIT });
