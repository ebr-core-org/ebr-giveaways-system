import mongoose from 'mongoose';
import { SECTIONS, type Section } from '../config/sections';

// Why items go out, per section. Keep in step with frontend/src/utils/releases.ts. 'Other' stays in
// all of them: imported releases use it.
const REASONS: Record<Section, readonly string[]> = {
  giveaways: ['Customer promo', 'Employee', 'Event', 'Management request', 'Other'],
  office: ['Office use', 'New employee', 'Replacement', 'Event', 'Other'],
  batteries: ['Borrowed', 'Customer vehicle', 'Company vehicle', 'Replacement', 'Other'],
};

// released: the items went out; its lines are OUT entries. Approval is given in person before the
//           release is recorded (approvedBy says by whom), so there is no approval step here.
// voided:   taken back (a wrong entry); its OUT entries are removed and the stock returns.
const STATUSES = ['released', 'voided'] as const;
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
    // The OUT entry for this line. Empty once voided.
    transaction: { type: mongoose.Schema.Types.ObjectId, ref: 'Transaction' },
  },
  { _id: false },
);

const releaseSchema = new mongoose.Schema(
  {
    // Permanent, human-readable number such as REL-00001 (services/ids.service.ts).
    releaseNo: { type: String, required: true },
    // Whose stock it comes out of, and which section (config/sections.ts), the same as its items'.
    // (createdBy is who recorded it: the admin can record one in another user's stock.)
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    section: { type: String, enum: SECTIONS, required: true },
    status: { type: String, enum: STATUSES, default: 'released' },
    lines: {
      type: [lineSchema],
      validate: { validator: (lines: unknown[]) => lines.length >= 1 && lines.length <= LINE_LIMIT, message: `1 to ${LINE_LIMIT} items` },
    },
    // Who gets it.
    recipient: { type: String, required: true, trim: true, maxlength: 120 },
    // DR / OR number of the document it goes out with, if any. (BRR is for stock coming in.)
    refNo: { type: String, default: '', trim: true, maxlength: 40 },
    // Who asked for it, e.g. "Salesman Ryan", "Sir EBR".
    requestedBy: { type: String, default: '', trim: true, maxlength: 80 },
    // Who said yes, in person, before the items went out: a name, not an account. Asked for on every
    // new release (releases.controller.ts); empty on imported ones, as the workbook didn't have it.
    approvedBy: { type: String, default: '', trim: true, maxlength: 80 },
    reason: { type: String, enum: [...new Set(Object.values(REASONS).flat())], required: true },
    notes: { type: String, default: '', trim: true, maxlength: 300 },
    // The day the giveaway goes out (calendar day, UTC midnight). The OUT entries use it.
    date: { type: Date, required: true },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // The last time its details were corrected, and by whom. Every edit is in the activity log.
    editedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    editedAt: Date,
    // Void: who took it back, when and why.
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    voidedAt: Date,
    voidNote: { type: String, default: '', trim: true, maxlength: 300 },
    importedRow: Number,
  },
  { timestamps: true },
);

releaseSchema.index({ releaseNo: 1 }, { unique: true });
releaseSchema.index({ owner: 1, section: 1, status: 1, createdAt: -1 });
releaseSchema.index({ owner: 1, section: 1, date: -1 });

export = Object.assign(mongoose.model('Release', releaseSchema), { REASONS, STATUSES, LINE_LIMIT });
