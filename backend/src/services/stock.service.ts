import mongoose from 'mongoose';
import Item from '../models/Item';
import Transaction from '../models/Transaction';
import Release from '../models/Release';
import HttpError from '../utils/httpError';

const { LEDGER_ORDER } = Transaction;

// The fields of a ledger entry the stock rules read. countedQuantity: ADJUST only.
export interface LedgerStepEntry {
  type: string;
  quantity: number;
  countedQuantity?: number | null;
}

export interface LedgerStep {
  endingBalance: number;
  adjustment?: number;
}

// One ledger step: IN adds, OUT deducts, ADJUST (a physical count) sets the balance to what was counted.
function step(balance: number, entry: LedgerStepEntry): number {
  if (entry.type === 'ADJUST') return entry.countedQuantity!;
  return balance + (entry.type === 'IN' ? entry.quantity : -entry.quantity);
}

// Walks entries already in ledger order from nothing. Gives the balance after each entry (and,
// for a count, the signed change it made), plus the final balance.
// Pure: the stock rules in one place, without the database.
// firstNegative: the index of the first entry that leaves the balance below 0, or -1.
export function walkLedger(entries: LedgerStepEntry[]): { balance: number; firstNegative: number; steps: LedgerStep[] } {
  let balance = 0;
  let firstNegative = -1;
  const steps = entries.map((entry, i): LedgerStep => {
    const before = balance;
    balance = step(balance, entry);
    if (balance < 0 && firstNegative < 0) firstNegative = i;
    return entry.type === 'ADJUST' ? { endingBalance: balance, adjustment: balance - before } : { endingBalance: balance };
  });
  return { balance, firstNegative, steps };
}

type Session = mongoose.ClientSession | null | undefined;

// Walks an item's whole ledger and rewrites every entry's ending balance (and each count's
// change), then refreshes the item's balance and last-entry fields. Running the whole ledger
// (instead of "previous balance ± quantity", as the old workbook did) keeps back-dated and
// rolled-back entries correct.
export async function recalculateItem(itemId: mongoose.Types.ObjectId | string, session?: Session) {
  const entries = await Transaction.find({ item: itemId })
    .sort(LEDGER_ORDER)
    .select('date type quantity countedQuantity adjustment endingBalance')
    .session(session ?? null)
    .lean();

  const { balance, firstNegative, steps } = walkLedger(entries);
  const updates: mongoose.AnyBulkWriteOperation[] = [];
  entries.forEach((entry, i) => {
    const { endingBalance, adjustment } = steps[i];
    const update: { adjustment?: number; quantity?: number; endingBalance?: number } = {};
    if (entry.type === 'ADJUST') {
      if (entry.adjustment !== adjustment) update.adjustment = adjustment;
      if (entry.quantity !== Math.abs(adjustment!)) update.quantity = Math.abs(adjustment!);
    }
    if (entry.endingBalance !== endingBalance) update.endingBalance = endingBalance;
    if (Object.keys(update).length) updates.push({ updateOne: { filter: { _id: entry._id }, update } });
  });
  if (updates.length) await Transaction.bulkWrite(updates, { session: session ?? undefined });

  const last = entries.at(-1);
  const item = await Item.findByIdAndUpdate(
    itemId,
    {
      balance,
      transactionCount: entries.length,
      lastTransactionDate: last?.date ?? null,
      lastTransactionType: last?.type ?? null,
    },
    { returnDocument: 'after', session: session ?? undefined },
  );
  // The day the balance first goes below 0, if it does.
  const negativeOn = firstNegative >= 0 ? entries[firstNegative].date : null;
  return { item, negativeOn };
}

// An item's balance at the end of `day` (UTC midnight), from its ledger.
export async function balanceOn(itemId: mongoose.Types.ObjectId | string, day: Date, session?: Session) {
  const entries = await Transaction.find({ item: itemId, date: { $lte: day } })
    .sort(LEDGER_ORDER)
    .select('type quantity countedQuantity')
    .session(session ?? null)
    .lean();
  return walkLedger(entries).balance;
}

const dayText = (day: Date) => day.toISOString().slice(0, 10);

// After any change to stock: recalculates each item's ledger, then refuses the change (409, and the
// caller's transaction is rolled back) when an item would go below 0 on any day. Returns the items.
export async function settleItems(itemIds: (mongoose.Types.ObjectId | string)[], session: mongoose.ClientSession) {
  const ids = [...new Set(itemIds.map(String))];
  const items = [];
  for (const id of ids) {
    const { item, negativeOn } = await recalculateItem(id, session);
    if (!item) throw new HttpError(404, 'Item not found');
    if (negativeOn) {
      throw new HttpError(409, `${item.name}: this would leave less than 0 in stock on ${dayText(negativeOn)}.`);
    }
    items.push(item);
  }
  return items;
}
