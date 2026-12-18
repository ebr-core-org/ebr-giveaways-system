import { createContext } from 'react'
import type { Section } from '../../api/types'

// What SectionProvider shares.
export interface SectionValue {
  section: Section
  // The sections the user may pick (every one for the manager, their own for an encoder).
  allowed: Section[]
  canSwitch: boolean
  setSection: (value: Section) => void
}

export const SectionContext = createContext<SectionValue | null>(null)
