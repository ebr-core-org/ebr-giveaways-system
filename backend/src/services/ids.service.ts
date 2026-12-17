import Counter from '../models/Counter';

// Running numbers for items (GA-00001) and releases (REL-00001). Numbers are never handed out
// twice, even if the record is later removed or its save is rolled back.
const SERIES = {
  item: { counter: 'itemId', prefix: 'GA' },
  release: { counter: 'releaseNo', prefix: 'REL' },
} as const;

export type Series = keyof typeof SERIES;

export const formatId = (series: Series, n: number) => `${SERIES[series].prefix}-${String(n).padStart(5, '0')}`;

// Reserves `count` new numbers in one step, e.g. ['GA-00012', 'GA-00013'].
// Runs outside the request's transaction on purpose: a counter bump inside one would make every
// concurrent save conflict on the same counter document.
export async function nextIds(series: Series, count = 1): Promise<string[]> {
  if (count <= 0) return [];
  const counter = await Counter.findOneAndUpdate(
    { _id: SERIES[series].counter },
    { $inc: { seq: count } },
    { upsert: true, returnDocument: 'after' },
  );
  // upsert: the counter always comes back.
  const first = counter!.seq - count + 1;
  return Array.from({ length: count }, (_, i) => formatId(series, first + i));
}

export async function nextId(series: Series): Promise<string> {
  const [id] = await nextIds(series, 1);
  return id;
}
