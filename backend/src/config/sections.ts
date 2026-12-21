// Every user keeps both kinds of stock, each with its own items, releases and stock entries. Same
// screens and process, different data. Keep in step with frontend/src/utils/sections.ts.
//   Everyone switches between the sections in the sidebar.
//   An encoder only works in their own stock; the manager can open anyone's (middleware/auth.ts).
export const SECTIONS = ['giveaways', 'office'] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_LABELS: Record<Section, string> = {
  giveaways: 'Giveaways',
  office: 'Office Supplies',
};

// Requests that don't say which section are Giveaways.
export const DEFAULT_SECTION: Section = 'giveaways';

export const isSection = (value: unknown): value is Section => (SECTIONS as readonly unknown[]).includes(value);
