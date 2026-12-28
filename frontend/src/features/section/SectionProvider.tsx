import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { setRequestScope } from '../../api/client'
import { listOwners } from '../../api/endpoints'
import { useQuery } from '../../hooks/useQuery'
import { isSection, sectionLabel } from '../../utils/sections'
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

// Whose stock the pages show, and which section: Giveaways or Office Supplies. Everyone can open
// anyone's in the sidebar, in the sections that user keeps. Only its owner and the admin can change
// it (the server enforces it too).
export default function SectionProvider({ children }: { children: ReactNode }) {
  // Only rendered inside <ProtectedRoute>, so someone is logged in.
  const user = useAuth().user!
  const isAdmin = user.role === 'admin'
  const list = useQuery(listOwners, [user._id])
  const owners = list.data ?? NO_OWNERS

  const [sectionChoice, setSectionChoice] = useState(() => load(SECTION_KEY))
  // The admin starts on their last choice, or else the first encoder. An encoder on their own.
  const [choice, setChoice] = useState(() => (isAdmin ? load(OWNER_KEY) : user._id))
  const picked = owners.find((o) => o._id === choice) ?? (isAdmin ? owners.find((o) => o.role === 'encoder' && o.isActive) : undefined)
  const ownerId = picked?._id ?? user._id
  const canEdit = isAdmin || ownerId === user._id
  // The last section picked, if this user keeps it; or else their first.
  const kept = (picked ?? user).sections
  const section: Section = isSection(sectionChoice) && kept.includes(sectionChoice) ? sectionChoice : (kept[0] ?? 'giveaways')
  const stockName = picked?.stockNames[section] ?? sectionLabel(section)

  // A layout effect, so requests the pages send from their own effects already carry it.
  useLayoutEffect(() => {
    setRequestScope({ section, owner: ownerId })
  }, [section, ownerId])

  const setScope = useCallback((nextOwner: string, nextSection: Section) => {
    setChoice(nextOwner)
    setSectionChoice(nextSection)
    if (isAdmin) save(OWNER_KEY, nextOwner)
    save(SECTION_KEY, nextSection)
  }, [isAdmin])

  const reloadOwners = list.reload
  const value = useMemo<SectionValue>(
    () => ({ section, ownerId, stockName, owners, canEdit, setScope, reloadOwners }),
    [section, ownerId, stockName, owners, canEdit, setScope, reloadOwners],
  )

  // Pages wait for the list, so they never open on the wrong stock.
  if (!list.data) {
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
