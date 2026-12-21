import Counter from '../models/Counter';
import type { Section } from '../config/sections';

// Running numbers for items (GA-00001 in Giveaways, OS-00001 in Office Supplies) and releases
// (REL-00001, one series for every section). Each series is shared by all users, so a number never
// names two items or two releases. Numbers are
// never handed out twice, even if the record is later removed or its save is rolled back.
const ITEM_SERIES: Record<Section, { counter: string; prefix: string }> = {
  giveaways: { counter: 'itemId', prefix: 'GA' },
  office: { counter: 'itemId:office', prefix: 'OS' },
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
