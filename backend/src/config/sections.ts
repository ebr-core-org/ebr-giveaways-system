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

// What a user keeps unless the admin says otherwise, and what accounts saved before
// User.sections existed keep.
export const DEFAULT_SECTIONS: readonly Section[] = ['giveaways'];

export const isSection = (value: unknown): value is Section => (SECTIONS as readonly unknown[]).includes(value);
