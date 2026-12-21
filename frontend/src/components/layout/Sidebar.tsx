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
import type { Owner, Section } from '../../api/types'
import './Sidebar.css'

interface SidebarLink {
  to: string
  label: string
  // The sidebar-icon-* class (Sidebar.css).
  icon: string
  adminOnly?: boolean
}

const badgeText = (count: number) => (count > 99 ? '99+' : count)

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
  const { section, ownerId, owners, setScope } = useSection()
  const label = sectionLabel(section)
  const ownerName = owners.find((o) => o._id === ownerId)?.name
  const title = ownerName ? `${ownerName}: ${label}` : `Section: ${label}`
  // The manager: requests waiting in the stock that isn't open, so they aren't missed.
  const waitingElsewhere = owners.reduce(
    (sum, o) => sum + SECTIONS.reduce((n, s) => n + (o._id === ownerId && s.value === section ? 0 : o.pending[s.value]), 0),
    0,
  )
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const pickerId = useId()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  // Requests waiting for the manager in the stock that is open, on the Releases link. Checked every minute.
  const { data } = useQuery(() => releases.list({ status: ['pending'], limit: 1 }), [ownerId, section], { refreshMs: 60_000 })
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
        {/* Collapsed: the section's initial. Expanded: its name (and whose it is, for the manager), in
            a button that opens the card to switch. */}
        <button
          ref={triggerRef}
          type="button"
          className="sidebar-branch sidebar-branch-trigger"
          title={title}
          aria-label={waitingElsewhere ? `${title}, ${waitingElsewhere} waiting for approval in other stock` : title}
          aria-haspopup="true"
          aria-expanded={isPickerOpen}
          aria-controls={pickerId}
          onClick={() => setIsPickerOpen((open) => !open)}
        >
          <span className="sidebar-branch-mark" aria-hidden="true">
            {label.charAt(0)}
          </span>
          <span className={`sidebar-branch-control sidebar-branch-name ${ownerName ? 'has-owner' : ''}`}>
            {ownerName && <span className="sidebar-branch-owner">{ownerName}</span>}
            <span>{label}</span>
          </span>
          {waitingElsewhere > 0 && (
            <span className="sidebar-badge" title="Waiting for approval in other stock">
              {badgeText(waitingElsewhere)}
            </span>
          )}
          <Icon src={chevronIcon} size={16} className="sidebar-branch-chevron" />
        </button>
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
                {badgeText(pending)}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {isPickerOpen && (
        <SectionCard
          id={pickerId}
          section={section}
          ownerId={ownerId}
          owners={owners}
          triggerRef={triggerRef}
          onSelect={(owner, value) => {
            setScope(owner, value)
            // The page's filters and open record belong to the stock that was open: start it clean.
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

// What can be opened, in a card beside the sidebar: the user's two sections, or for the manager
// everyone's, with the requests waiting in each. Arrow keys move between them, Escape closes it,
// and pressing outside it (except on its trigger) closes it too.
interface SectionCardProps {
  id: string
  section: Section
  ownerId: string
  // Empty for an encoder, who only has their own stock.
  owners: Owner[]
  triggerRef: RefObject<HTMLButtonElement | null>
  onSelect: (ownerId: string, section: Section) => void
  onClose: (options?: CloseOptions) => void
}

function SectionCard({ id, section, ownerId, owners, triggerRef, onSelect, onClose }: SectionCardProps) {
  const cardRef = useRef<HTMLDivElement>(null)
  const titleId = useId()

  // Start on what is open now.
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

  function options(optionOwner: string, pending?: Owner['pending']) {
    return SECTIONS.map((s) => {
      const isCurrent = optionOwner === ownerId && s.value === section
      const waiting = pending?.[s.value] ?? 0
      return (
        <button
          key={s.value}
          type="button"
          role="menuitemradio"
          aria-checked={isCurrent}
          className="cost-center-option"
          onClick={() => (isCurrent ? onClose({ returnFocus: true }) : onSelect(optionOwner, s.value))}
        >
          <span className="cost-center-option-mark" aria-hidden="true">
            {s.label.charAt(0)}
          </span>
          <span className="cost-center-option-label">{s.label}</span>
          {waiting > 0 && <span className="cost-center-option-waiting">{waiting} waiting</span>}
          {isCurrent && <Icon src={checkIcon} tone="success" size={16} />}
        </button>
      )
    })
  }

  return (
    <div id={id} ref={cardRef} className="cost-center-card" onKeyDown={handleKeyDown}>
      <div className="cost-center-card-header">
        <p id={titleId} className="cost-center-card-title">
          {owners.length ? 'Whose stock' : 'Sections'}
        </p>
        <p className="cost-center-card-hint">
          {owners.length ? "Pages show this user's items, releases and stock." : "Pages show this section's items, releases and stock."}
        </p>
      </div>
      <div role="menu" aria-labelledby={titleId}>
        {owners.length
          ? owners.map((o) => (
              <div key={o._id} role="group" aria-label={o.name}>
                <p className="cost-center-group" aria-hidden="true">
                  {o.name}
                  {!o.isActive && ' (disabled)'}
                </p>
                {options(o._id, o.pending)}
              </div>
            ))
          : options(ownerId)}
      </div>
    </div>
  )
}
