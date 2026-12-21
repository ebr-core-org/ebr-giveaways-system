import mongoose from 'mongoose';
import { SECTIONS } from '../config/sections';

// The stock ledger. IN adds stock (received). OUT takes it away, and only comes from a
// release (models/Release.ts). ADJUST is a physical count: it sets the balance to what was counted
// (services/stock.service.ts).
const TYPES = ['IN', 'OUT', 'ADJUST'] as const;

const transactionSchema = new mongoose.Schema(
  {
    item: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    // Its item's owner and section, kept here so lists and reports filter without a join.
    owner: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    section: { type: String, enum: SECTIONS, required: true },
    // Calendar day only, stored as UTC midnight.
    date: { type: Date, required: true },
    type: { type: String, enum: TYPES, required: true },
    // For ADJUST, the size of the change the count made (kept by stock.service.ts); it can be 0.
    quantity: {
      type: Number,
      required: true,
      validate: [
        { validator: Number.isInteger, message: 'Quantity must be a whole number' },
        {
          validator(this: { type?: string }, value: number) {
            return value >= (this.type === 'ADJUST' ? 0 : 1);
          },
          message: 'Quantity must be at least 1',
        },
      ],
    },
    // ADJUST only: the physical count, and the signed change it made (counted − balance before).
    countedQuantity: {
      type: Number,
      min: [0, 'Physical count cannot be negative'],
      validate: { validator: Number.isInteger, message: 'Physical count must be a whole number' },
    },
    adjustment: Number,
    // IN: who or where it came from ("Goodyear promo kit").
    source: { type: String, default: '', trim: true, maxlength: 120 },
    // IN: its BRR number, if any. (A release has its own DR / OR number.)
    refNo: { type: String, default: '', trim: true, maxlength: 40 },
    // OUT: the release it belongs to.
    release: { type: mongoose.Schema.Types.ObjectId, ref: 'Release' },
    notes: { type: String, default: '', trim: true, maxlength: 300 },
    // Item balance right after this entry. Recalculated by services/stock.service.ts.
    endingBalance: { type: Number, default: 0 },
    // Entries brought over from the old workbook (scripts/import-workbook.ts): its row number.
    importedRow: Number,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

// Ledger order for one item: by date, then by entry order.
transactionSchema.index({ item: 1, date: 1, _id: 1 });
transactionSchema.index({ owner: 1, section: 1, date: 1 });
transactionSchema.index({ release: 1 }, { sparse: true });

export = Object.assign(mongoose.model('Transaction', transactionSchema), {
  TYPES,
  LEDGER_ORDER: { date: 1, _id: 1 } as const,
});
