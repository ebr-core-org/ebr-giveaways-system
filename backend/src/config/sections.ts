// The stockrooms the app keeps, each with its own items, releases and stock entries. Same screens
// and process, different data. Keep in step with frontend/src/utils/sections.ts.
//   The manager sees every section and switches between them in the sidebar.
//   An encoder works in the one section on their account (User.section).
export const SECTIONS = ['giveaways', 'office'] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_LABELS: Record<Section, string> = {
  giveaways: 'Giveaways',
  office: 'Office Supplies',
};

// Existing data, and requests that don't say which section, are Giveaways.
export const DEFAULT_SECTION: Section = 'giveaways';

export const isSection = (value: unknown): value is Section => (SECTIONS as readonly unknown[]).includes(value);
