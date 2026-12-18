import { useContext } from 'react'
import { SectionContext, type SectionValue } from './SectionContext'

// { section, allowed, canSwitch, setSection }
export function useSection(): SectionValue {
  const ctx = useContext(SectionContext)
  if (!ctx) throw new Error('useSection must be used inside <SectionProvider>')
  return ctx
}
