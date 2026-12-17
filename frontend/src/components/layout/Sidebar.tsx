import { useEffect, useRef } from 'react'
import { NavLink } from 'react-router-dom'
import { useQuery } from '../../hooks/useQuery'
import { releases } from '../../api/endpoints'
import { useAuth } from '../../features/auth/useAuth'
import './Sidebar.css'

interface SidebarLink {
  to: string
  label: string
  // The sidebar-icon-* class (Sidebar.css).
  icon: string
  adminOnly?: boolean
}

// Keep in step with the AdminRoute wrapper in App.tsx.
const LINKS: SidebarLink[] = [
  { to: '/', label: 'Dashboard', icon: 'dashboard' },
  { to: '/releases', label: 'Releases', icon: 'reservations' },
  { to: '/items', label: 'Items', icon: 'items' },
  { to: '/stock', label: 'Stock entries', icon: 'transactions' },
  { to: '/reports', label: 'Reports', icon: 'reports' },
  { to: '/activity', label: 'Activity', icon: 'activity', adminOnly: true },
  { to: '/users', label: 'Users', icon: 'users', adminOnly: true },
]

// Shows icons only, and expands over the page on hover or keyboard focus.
// Phones (below 768px, see Sidebar.css): a drawer that slides in while isOpen.
export default function Sidebar({ isOpen = false, onClose }: { isOpen?: boolean; onClose?: () => void }) {
  const { user } = useAuth()
  const isAdmin = user!.role === 'admin'
  const links = LINKS.filter((link) => !link.adminOnly || isAdmin)
  const navRef = useRef<HTMLElement>(null)
  // Requests waiting for the manager, on the Releases link. Checked every minute.
  const { data } = useQuery(() => releases.list({ status: ['pending'], limit: 1 }), [], { refreshMs: 60_000 })
  const pending = data?.total ?? 0

  useEffect(() => {
    if (!isOpen) return
    navRef.current?.querySelector<HTMLElement>('.sidebar-link.active')?.focus({ preventScroll: true })
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || document.querySelector('dialog[open]')) return
      event.stopPropagation()
      onClose?.()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [isOpen, onClose])

  return (
    <aside className={`sidebar ${isOpen ? 'is-open' : ''}`}>
      {isOpen && <div className="sidebar-backdrop" aria-hidden="true" onClick={onClose} />}
      <nav id="app-nav" ref={navRef} className="sidebar-panel" aria-label="Main">
        <div className="sidebar-branch" title="Giveaways">
          <span className="sidebar-branch-mark" aria-hidden="true">
            G
          </span>
          <span className="sidebar-branch-control sidebar-branch-name">Giveaways</span>
        </div>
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
    </aside>
  )
}
