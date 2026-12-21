import mongoose from 'mongoose';
import { SECTIONS } from '../config/sections';

// Kinds of giveaway (TYPE / DESIGN in the old workbook). Offered as choices; new ones can be typed.
const DEFAULT_TYPES = [
  'ARMBAND', 'BAG', 'CAP', 'CHAIR', 'ECO BAG', 'FAN', 'GLASS', 'HAT', 'JACKET', 'JERSEY', 'KEY HOLDER',
  'KEYCHAIN', 'LUNCH BOX', 'MUG', 'NOTEBOOK', 'PLANNER', 'POLO SHIRT', 'STICKER', 'T-SHIRT', 'TOOLBOX',
  'TUMBLER', 'UMBRELLA',
];

// Trim and collapse inner spaces, so "GY Cap  Blue " and "GY Cap Blue" are the same name.
// Names keep their case ("GY Totebag White"), as people type them; matching ignores case (collation below).
const tidy = (value: unknown) => String(value ?? '').trim().replace(/\s+/g, ' ');
// Types are a short list, so they're stored in capitals: "Key holder" and "Key Holder" are one type.
const tidyUpper = (value: unknown) => tidy(value).toUpperCase();

const itemSchema = new mongoose.Schema(
  {
    // Whose stock it is (models/User.ts): each user has their own Giveaways and Office Supplies. Never changes.
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Which of the owner's two sections it belongs to (config/sections.ts). Never changes.
    section: { type: String, enum: SECTIONS, required: true },
    // Permanent, human-readable ID such as GA-00001 or OS-00001. Set by services/ids.service.ts.
    itemId: { type: String, required: true },
    // The item's name, e.g. "GY Totebag (125 years) Dark Blue" (ITEM CODE in the workbook).
    name: { type: String, required: true, maxlength: 120, set: tidy },
    typeDesign: { type: String, default: '', maxlength: 60, set: tidyUpper },
    // Where it is stored: the box or plastic number ("47", "Uniform"). Can change when stock is moved.
    boxNo: { type: String, default: '', maxlength: 30, set: tidy },
    notes: { type: String, default: '', maxlength: 300, trim: true },
    // Admin-set: "low stock" when the available quantity is at or below this. null: no alert.
    lowStockThreshold: {
      type: Number,
      default: null,
      min: [0, 'Low stock threshold must be 0 or more'],
      validate: { validator: (v: number | null) => v == null || Number.isInteger(v), message: 'Low stock threshold must be a whole number' },
    },

    // Kept in sync by services/stock.service.ts. Never set these directly.
    // balance: on hand, from the ledger. pending: held by release requests waiting for approval.
    balance: { type: Number, default: 0 },
    pending: { type: Number, default: 0 },
    transactionCount: { type: Number, default: 0 },
    lastTransactionDate: Date,
    lastTransactionType: { type: String, enum: ['IN', 'OUT', 'ADJUST'] },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    // Archived items are hidden from lists and can't get new entries, but keep their ledger.
    archivedAt: { type: Date, default: null },
    archivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  {
    timestamps: true,
    // Available to release: on hand less what pending requests already hold.
    toJSON: { virtuals: true, versionKey: false },
    toObject: { virtuals: true },
  },
);

itemSchema.virtual('available').get(function available() {
  return this.balance - this.pending;
});

// One item = name + type + box within one user's section, ignoring case (the old workbook's key).
// The same name can be in two boxes, e.g. a batch kept apart. (services/indexes.service.ts drops
// the older indexes without owner.)
itemSchema.index({ owner: 1, section: 1, name: 1, typeDesign: 1, boxNo: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
itemSchema.index({ itemId: 1 }, { unique: true });
itemSchema.index({ owner: 1, section: 1, archivedAt: 1, lastTransactionDate: -1 });

const ACTIVE = { archivedAt: null };

export = Object.assign(mongoose.model('Item', itemSchema), { DEFAULT_TYPES, ACTIVE, tidy, tidyUpper });
