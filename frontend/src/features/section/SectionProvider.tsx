import { useCallback, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { setRequestSection } from '../../api/client'
import { DEFAULT_SECTION, isSection, userSections } from '../../utils/sections'
import { useAuth } from '../auth/useAuth'
import { SectionContext, type SectionValue } from './SectionContext'
import type { Section } from '../../api/types'

// The last choice, per PC.
const STORAGE_KEY = 'ebr.giveaways.section'

function loadChoice(): Section {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return isSection(saved) ? saved : DEFAULT_SECTION
  } catch {
    return DEFAULT_SECTION
  }
}

// The section whose data the pages show: Giveaways or Office Supplies. The manager switches in
// the sidebar; an encoder always works in their own (the server enforces it too).
export default function SectionProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const allowedKey = userSections(user).join()
  // The key is made of Section values, so its parts are too.
  const allowed = useMemo(() => (allowedKey ? (allowedKey.split(',') as Section[]) : []), [allowedKey])
  const [choice, setChoice] = useState(loadChoice)
  // A saved choice the user can't open falls back to their own section.
  const section = allowed.includes(choice) ? choice : (allowed[0] ?? DEFAULT_SECTION)

  // A layout effect, so requests the pages send from their own effects already carry it.
  useLayoutEffect(() => {
    setRequestSection(section)
  }, [section])

  const setSection = useCallback((value: Section) => {
    setChoice(value)
    try {
      localStorage.setItem(STORAGE_KEY, value)
    } catch {
      // Storage blocked: the choice lasts until the page reloads.
    }
  }, [])

  const value = useMemo<SectionValue>(() => ({ section, allowed, canSwitch: allowed.length > 1, setSection }), [section, allowed, setSection])

  return <SectionContext.Provider value={value}>{children}</SectionContext.Provider>
}
