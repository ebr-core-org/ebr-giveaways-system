import type { Section } from '../api/types'

// Keep in step with backend/src/config/sections.ts.
export const SECTIONS: { value: Section; label: string }[] = [
  { value: 'giveaways', label: 'Giveaways' },
  { value: 'office', label: 'Office Supplies' },
]

// What a new user keeps unless the admin says otherwise.
export const DEFAULT_SECTIONS: Section[] = ['giveaways']

export const isSection = (value: unknown): value is Section => SECTIONS.some((s) => s.value === value)

export const sectionLabel = (value: Section | null | undefined) => SECTIONS.find((s) => s.value === value)?.label ?? ''
