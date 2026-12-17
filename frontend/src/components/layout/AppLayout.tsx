import { useCallback, useState } from 'react'
import { Outlet } from 'react-router-dom'
import AppBar from './AppBar'
import Sidebar from './Sidebar'
import './AppLayout.css'

export default function AppLayout() {
  // Phones: the sidebar is a drawer, opened from the app bar's menu button.
  const [isNavOpen, setIsNavOpen] = useState(false)
  const closeNav = useCallback(() => setIsNavOpen(false), [])

  return (
    <div className="app-layout">
      <AppBar isNavOpen={isNavOpen} onMenuClick={() => setIsNavOpen((open) => !open)} onNavigate={closeNav} />
      <div className="app-body">
        <Sidebar isOpen={isNavOpen} onClose={closeNav} />
        <main className="app-content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
