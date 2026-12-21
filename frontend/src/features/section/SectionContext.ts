import { createContext } from 'react'
import type { Owner, Section } from '../../api/types'

// What SectionProvider shares.
export interface SectionValue {
  section: Section
  // Whose stock the pages show: the user's own, or for the manager the one they picked.
  ownerId: string
  // That user, when it isn't the signed-in user themselves.
  otherOwner: Owner | null
  // Whose stock the manager can open. Empty for an encoder, who only has their own.
  owners: Owner[]
  setScope: (ownerId: string, section: Section) => void
  reloadOwners: () => void
}

export const SectionContext = createContext<SectionValue | null>(null)
