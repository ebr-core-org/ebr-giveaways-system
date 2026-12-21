import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { setRequestScope } from '../../api/client'
import { listOwners } from '../../api/endpoints'
import { useQuery } from '../../hooks/useQuery'
import { DEFAULT_SECTION, isSection } from '../../utils/sections'
import { useAuth } from '../auth/useAuth'
import { SectionContext, type SectionValue } from './SectionContext'
import type { Owner, Section } from '../../api/types'

// The last choices, per PC.
const SECTION_KEY = 'ebr.giveaways.section'
const OWNER_KEY = 'ebr.giveaways.owner'

function load(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage blocked: the choice lasts until the page reloads.
  }
}

const NO_OWNERS: Owner[] = []

// Whose stock the pages show, and which section: Giveaways or Office Supplies. Every user has their
// own of both and switches in the sidebar; the manager can also open another user's (the server
// enforces it too).
export default function SectionProvider({ children }: { children: ReactNode }) {
  // Only rendered inside <ProtectedRoute>, so someone is logged in.
  const user = useAuth().user!
  const isAdmin = user.role === 'admin'
  // Checked every minute, for the requests waiting in each.
  const list = useQuery(() => (isAdmin ? listOwners() : Promise.resolve(NO_OWNERS)), [user._id, isAdmin], { refreshMs: isAdmin ? 60_000 : undefined })
  const owners = isAdmin ? (list.data ?? NO_OWNERS) : NO_OWNERS

  const [section, setSection] = useState<Section>(() => {
    const saved = load(SECTION_KEY)
    return isSection(saved) ? saved : DEFAULT_SECTION
  })
  const [choice, setChoice] = useState(() => load(OWNER_KEY))
  // The manager starts on their last choice, or else the first encoder.
  const picked = owners.find((o) => o._id === choice) ?? owners.find((o) => o.role === 'encoder' && o.isActive)
  const ownerId = picked?._id ?? user._id
  const otherOwner = picked && picked._id !== user._id ? picked : null

  // A layout effect, so requests the pages send from their own effects already carry it.
  useLayoutEffect(() => {
    setRequestScope({ section, owner: isAdmin ? ownerId : null })
  }, [section, ownerId, isAdmin])

  const setScope = useCallback((nextOwner: string, nextSection: Section) => {
    setChoice(nextOwner)
    setSection(nextSection)
    save(OWNER_KEY, nextOwner)
    save(SECTION_KEY, nextSection)
  }, [])

  const reloadOwners = list.reload
  const value = useMemo<SectionValue>(
    () => ({ section, ownerId, otherOwner, owners, setScope, reloadOwners }),
    [section, ownerId, otherOwner, owners, setScope, reloadOwners],
  )

  // The manager's pages wait for the list, so they never open on the wrong person's stock.
  if (isAdmin && !list.data) {
    if (!list.error) return <div className="page-loading">Loading…</div>
    return (
      <div className="page-loading">
        <p className="alert">{list.error}</p>
        <button type="button" className="link-button" onClick={list.reload}>
          Try again
        </button>
      </div>
    )
  }
  return <SectionContext.Provider value={value}>{children}</SectionContext.Provider>
}
