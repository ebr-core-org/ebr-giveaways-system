import type { Section, User } from '../api/types'

// Keep in step with backend/src/config/sections.ts.
export const SECTIONS: { value: Section; label: string }[] = [
  { value: 'giveaways', label: 'Giveaways' },
  { value: 'office', label: 'Office Supplies' },
]

export const DEFAULT_SECTION: Section = 'giveaways'

export const isSection = (value: unknown): value is Section => SECTIONS.some((s) => s.value === value)

export const sectionLabel = (value: Section | null | undefined) => SECTIONS.find((s) => s.value === value)?.label ?? ''

// The sections a user can open: every one for the manager, their own for an encoder.
export function userSections(user: User | null): Section[] {
  if (!user) return []
  if (user.role === 'admin') return SECTIONS.map((s) => s.value)
  return [isSection(user.section) ? user.section : DEFAULT_SECTION]
}
