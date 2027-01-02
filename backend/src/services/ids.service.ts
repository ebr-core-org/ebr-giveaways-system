import type mongoose from 'mongoose';
import Counter from '../models/Counter';
import Item from '../models/Item';
import type { Section } from '../config/sections';

// Running numbers for items (GA-00001 in Giveaways, OS-00001 in Office Supplies, SB-00001 in Service
// Batteries) and releases (REL-00001, one series for every section). Each series is shared by all
// users, so a number never names two items or two releases. Numbers are
// never handed out twice, even if the record is later removed or its save is rolled back.
// An item moved to another section (scripts/move-section.ts) keeps its number.
const ITEM_SERIES: Record<Section, { counter: string; prefix: string }> = {
  giveaways: { counter: 'itemId', prefix: 'GA' },
  office: { counter: 'itemId:office', prefix: 'OS' },
  batteries: { counter: 'itemId:batteries', prefix: 'SB' },
};
const RELEASE_SERIES = { counter: 'releaseNo', prefix: 'REL' };

export type Series = 'item' | 'release';

const seriesOf = (series: Series, section: Section) => (series === 'item' ? ITEM_SERIES[section] : RELEASE_SERIES);

export const formatId = (series: Series, n: number, section: Section = 'giveaways') =>
  `${seriesOf(series, section).prefix}-${String(n).padStart(5, '0')}`;

// The counter document behind a series, e.g. 'itemId:office'.
export const counterName = (series: Series, section: Section = 'giveaways') => seriesOf(series, section).counter;

// Reserves `count` new numbers in one step, e.g. ['GA-00012', 'GA-00013'].
// Runs outside the request's transaction on purpose: a counter bump inside one would make every
// concurrent save conflict on the same counter document.
export async function nextIds(series: Series, count = 1, section: Section = 'giveaways'): Promise<string[]> {
  if (count <= 0) return [];
  const counter = await Counter.findOneAndUpdate(
    { _id: counterName(series, section) },
    { $inc: { seq: count } },
    { upsert: true, returnDocument: 'after' },
  );
  // upsert: the counter always comes back.
  const first = counter!.seq - count + 1;
  return Array.from({ length: count }, (_, i) => formatId(series, first + i, section));
}

export async function nextId(series: Series, section: Section = 'giveaways'): Promise<string> {
  const [id] = await nextIds(series, 1, section);
  return id;
}

// Starts a section's item numbers at 1 again, for scripts/wipe-section.ts. Only when no item has a
// number of that series: one moved to another section still does, and would get a double. Returns
// whether they restarted.
export async function restartItemNumbers(section: Section, session?: mongoose.ClientSession): Promise<boolean> {
  const { counter, prefix } = ITEM_SERIES[section];
  if (await Item.exists({ itemId: new RegExp(`^${prefix}-`) }).session(session ?? null)) return false;
  await Counter.deleteOne({ _id: counter }, { session });
  return true;
}
