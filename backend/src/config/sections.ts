// The kinds of stock, each with its own items, releases and stock entries. Same screens and
// process, different data. Keep in step with frontend/src/utils/sections.ts.
//   Each user keeps one or both (User.sections, set on the Users page).
//   Everyone can view everyone's; only its owner and the admin can change it (middleware/auth.ts).
export const SECTIONS = ['giveaways', 'office'] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_LABELS: Record<Section, string> = {
  giveaways: 'Giveaways',
  office: 'Office Supplies',
};

// What each user's stock is called, by login ID: where it is kept, not who keeps it. Shown in the
// app (GET /api/owners sends it) and on the Excel reports. Add a line here for a new place.
const STOCK_NAMES: Record<string, Partial<Record<Section, string>>> = {
  cedav: { giveaways: 'Giveaways (Conference Room)' },
  ycaera: { giveaways: 'Giveaways (Office)', office: 'Office Supplies' },
};

// Stock without a name above gets its keeper's, e.g. "Giveaways (Maria Cruz)", so it can still be told apart.
export const stockName = (owner: { userId: string; name: string }, section: Section) =>
  STOCK_NAMES[owner.userId]?.[section] ?? `${SECTION_LABELS[section]} (${owner.name})`;

// What a user keeps unless the admin says otherwise, and what accounts saved before
// User.sections existed keep.
export const DEFAULT_SECTIONS: readonly Section[] = ['giveaways'];

export const isSection = (value: unknown): value is Section => (SECTIONS as readonly unknown[]).includes(value);
