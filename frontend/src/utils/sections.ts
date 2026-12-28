import type { Section } from '../api/types'

// Keep in step with backend/src/config/sections.ts, and itemPrefix (what new item IDs start with)
// with backend/src/services/ids.service.ts.
export const SECTIONS: { value: Section; label: string; itemPrefix: string }[] = [
  { value: 'giveaways', label: 'Giveaways', itemPrefix: 'GA' },
  { value: 'office', label: 'Office Supplies', itemPrefix: 'OS' },
  { value: 'batteries', label: 'Service Batteries', itemPrefix: 'SB' },
]

// What a new user keeps unless the admin says otherwise.
export const DEFAULT_SECTIONS: Section[] = ['giveaways']

export const isSection = (value: unknown): value is Section => SECTIONS.some((s) => s.value === value)

export const itemPrefix = (value: Section) => SECTIONS.find((s) => s.value === value)!.itemPrefix

export const sectionLabel = (value: Section | null | undefined) => SECTIONS.find((s) => s.value === value)?.label ?? ''
