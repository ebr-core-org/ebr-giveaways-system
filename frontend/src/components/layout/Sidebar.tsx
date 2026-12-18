import { useEffect, useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '../../hooks/useQuery'
import { releases } from '../../api/endpoints'
import { useAuth } from '../../features/auth/useAuth'
import { useSection } from '../../features/section/useSection'
import { SECTIONS, sectionLabel } from '../../utils/sections'
import chevronIcon from '../../assets/icons/chevron-right-sm.svg'
import checkIcon from '../../assets/icons/check.svg'
import Icon from '../ui/Icon'
import type { Section } from '../../api/types'
import './Sidebar.css'

interface SidebarLink {
  to: string
  label: string
  // The sidebar-icon-* class (Sidebar.css).
  icon: string
  adminOnly?: boolean
}

// Options for closing the section card.
type CloseOptions = { returnFocus?: boolean }

// Keep in step with the AdminRoute wrapper in App.tsx.
const LINKS: SidebarLink[] = [
  { to: '/', label: 'Dashboard', icon: 'dashboard' },
  { to: '/releases', label: 'Releases', icon: 'reservations' },
  { to: '/items', label: 'Items', icon: 'items' },
  { to: '/stock', label: 'Stock entries', icon: 'transactions' },
  { to: '/reports', label: 'Reports', icon: 'reports' },
  { to: '/activity', label: 'Activity', icon: 'activity', adminOnly: true },
  { to: '/users', label: 'Users', icon: 'users', adminOnly: true },
  { to: '/import', label: 'Import', icon: 'import', adminOnly: true },
]

// Shows icons only, and expands over the page on hover or keyboard focus.
// Phones (below 768px, see Sidebar.css): a drawer that slides in while isOpen.
export default function Sidebar({ isOpen = false, onClose }: { isOpen?: boolean; onClose?: () => void }) {
  const { user } = useAuth()
  const isAdmin = user!.role === 'admin'
  const links = LINKS.filter((link) => !link.adminOnly || isAdmin)
  const navRef = useRef<HTMLElement>(null)
  const { section, allowed, canSwitch, setSection } = useSection()
  const label = sectionLabel(section)
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const pickerId = useId()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // Requests waiting for the manager in this section, on the Releases link. Checked every minute.
  const { data } = useQuery(() => releases.list({ status: ['pending'], limit: 1 }), [section], { refreshMs: 60_000 })
  const pending = data?.total ?? 0

  useEffect(() => {
    if (!isOpen) return
    navRef.current?.querySelector<HTMLElement>('.sidebar-link.active')?.focus({ preventScroll: true })
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      // The section card handles its own Escape.
      if ((event.target as Element).closest?.('.cost-center-card')) return
      event.stopPropagation()
      onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, onClose])

  function closePicker({ returnFocus = false }: CloseOptions = {}) {
    setIsPickerOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }

  return (
    <aside className={`sidebar ${isOpen ? 'is-open' : ''}`}>
      {isOpen && <div className="sidebar-backdrop" aria-hidden="true" onClick={onClose} />}
      {/* Stays expanded while the section card is open, so the card stays beside it. */}
      <nav id="app-nav" ref={navRef} className={`sidebar-panel ${isPickerOpen ? 'is-pinned' : ''}`} aria-label="Main">
        {/* Collapsed: the section's initial. Expanded: its name; for the manager, a button that
            opens the section card. */}
        {canSwitch ? (
          <button
            ref={triggerRef}
            type="button"
            className="sidebar-branch sidebar-branch-trigger"
            title={`Section: ${label}`}
            aria-haspopup="true"
            aria-expanded={isPickerOpen}
            aria-controls={pickerId}
            onClick={() => setIsPickerOpen((open) => !open)}
          >
            <span className="sidebar-branch-mark" aria-hidden="true">
              {label.charAt(0)}
            </span>
            <span className="sidebar-branch-control sidebar-branch-name">
              <span className="visually-hidden">Section: </span>
              {label}
            </span>
            <Icon src={chevronIcon} size={16} className="sidebar-branch-chevron" />
          </button>
        ) : (
          <div className="sidebar-branch" title={`Section: ${label}`}>
            <span className="sidebar-branch-mark" aria-hidden="true">
              {label.charAt(0)}
            </span>
            <span className="sidebar-branch-control sidebar-branch-name">
              <span className="visually-hidden">Section: </span>
              {label}
            </span>
          </div>
        )}
        {links.map((link) => (
          <NavLink
            key={link.to}
            to={link.to}
            end={link.to === '/'}
            className="sidebar-link"
            title={link.label}
            onClick={onClose}
            aria-label={link.to === '/releases' && pending ? `${link.label}, ${pending} waiting for approval` : undefined}
          >
            <span className={`sidebar-icon sidebar-icon-${link.icon}`} aria-hidden="true" />
            <span className="sidebar-label">{link.label}</span>
            {link.to === '/releases' && pending > 0 && (
              <span className="sidebar-badge" aria-hidden="true">
                {pending > 99 ? '99+' : pending}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {isPickerOpen && (
        <SectionCard
          id={pickerId}
          value={section}
          options={SECTIONS.filter((s) => allowed.includes(s.value))}
          triggerRef={triggerRef}
          onSelect={(value) => {
            setSection(value)
            // The page's filters and open record belong to the other section: start it clean.
            navigate(pathname)
            closePicker({ returnFocus: true })
            onClose?.()
          }}
          onClose={closePicker}
        />
      )}
    </aside>
  )
}

// The section choices, in a card beside the sidebar. Arrow keys move between them, Escape
// closes it, and pressing outside it (except on its trigger) closes it too.
interface SectionCardProps {
  id: string
  value: Section
  options: { value: Section; label: string }[]
  triggerRef: RefObject<HTMLButtonElement | null>
  onSelect: (value: Section) => void
  onClose: (options?: CloseOptions) => void
}

function SectionCard({ id, value, options, triggerRef, onSelect, onClose }: SectionCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  // Start on the current section.
  useEffect(() => {
    cardRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
  }, [])

  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })
  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node
      if (cardRef.current?.contains(target) || triggerRef.current?.contains(target)) return
      onCloseRef.current()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [triggerRef])

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      // Stop here so an open side panel doesn't also close.
      event.stopPropagation()
      onClose({ returnFocus: true })
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const items = [...cardRef.current!.querySelectorAll<HTMLElement>('[role="menuitemradio"]')]
    const index = items.indexOf(document.activeElement as HTMLElement)
    const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next].focus()
  }

  return (
    <div id={id} ref={cardRef} className="cost-center-card" onKeyDown={handleKeyDown}>
      <div className="cost-center-card-header">
        <p id={titleId} className="cost-center-card-title">
          Sections
        </p>
        <p className="cost-center-card-hint">Pages show this section's items, releases and stock.</p>
      </div>
      <div role="menu" aria-labelledby={titleId}>
        {options.map((s) => (
          <button
            key={s.value}
            type="button"
            role="menuitemradio"
            aria-checked={s.value === value}
            className="cost-center-option"
            onClick={() => (s.value === value ? onClose({ returnFocus: true }) : onSelect(s.value))}
          >
            <span className="cost-center-option-mark" aria-hidden="true">
              {s.label.charAt(0)}
            </span>
            <span className="cost-center-option-label">{s.label}</span>
            {s.value === value && <Icon src={checkIcon} tone="success" size={16} />}
          </button>
        ))}
      </div>
    </div>
  )
}
