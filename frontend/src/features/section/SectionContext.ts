import { createContext } from 'react'
import type { Owner, Section } from '../../api/types'

// What SectionProvider shares.
export interface SectionValue {
  section: Section
  // Whose stock the pages show: the user's own, or the one they picked.
  ownerId: string
  // That user, when it isn't the signed-in user themselves.
  otherOwner: Owner | null
  // Whose stock can be opened, and which sections each keeps.
  owners: Owner[]
  // False in someone else's stock, which is view only, except for the admin.
  canEdit: boolean
  setScope: (ownerId: string, section: Section) => void
  reloadOwners: () => void
}

export const SectionContext = createContext<SectionValue | null>(null)
