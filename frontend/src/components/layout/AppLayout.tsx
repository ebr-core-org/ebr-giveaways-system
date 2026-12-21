import { useCallback, useState } from 'react'
import { Outlet } from 'react-router-dom'
import AppBar from './AppBar'
import Sidebar from './Sidebar'
import SectionProvider from '../../features/section/SectionProvider'
import { useSection } from '../../features/section/useSection'
import './AppLayout.css'

export default function AppLayout() {
  return (
    <SectionProvider>
      <Layout />
    </SectionProvider>
  )
}

function Layout() {
  const { section, ownerId } = useSection()
  // Phones: the sidebar is a drawer, opened from the app bar's menu button.
  const [isNavOpen, setIsNavOpen] = useState(false)
  const closeNav = useCallback(() => setIsNavOpen(false), [])

  return (
    <div className="app-layout">
      <AppBar isNavOpen={isNavOpen} onMenuClick={() => setIsNavOpen((open) => !open)} onNavigate={closeNav} />
      <div className="app-body">
        <Sidebar isOpen={isNavOpen} onClose={closeNav} />
        <main className="app-content">
          {/* Another section or user starts each page afresh, so nothing from the last one stays on screen. */}
          <Outlet key={`${ownerId}:${section}`} />
        </main>
      </div>
    </div>
  )
}
