import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import AdminRoute from './components/layout/AdminRoute'
import AppLayout from './components/layout/AppLayout'
import ProtectedRoute from './components/layout/ProtectedRoute'
import AuthProvider from './features/auth/AuthProvider'
import LoginPage from './features/auth/LoginPage'
import ThemeProvider from './features/theme/ThemeProvider'
import DashboardPage from './features/dashboard/DashboardPage'
import ItemsPage from './features/items/ItemsPage'
import ReleasesPage from './features/releases/ReleasesPage'
import StockPage from './features/stock/StockPage'
import ReportsPage from './features/reports/ReportsPage'
import UsersPage from './features/users/UsersPage'
import ActivityPage from './features/activity/ActivityPage'
import ImportPage from './features/import/ImportPage'

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppLayout />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/releases" element={<ReleasesPage />} />
                <Route path="/items" element={<ItemsPage />} />
                <Route path="/stock" element={<StockPage />} />
                <Route path="/reports" element={<ReportsPage />} />
                {/* Manager only; keep in step with the Sidebar links. */}
                <Route element={<AdminRoute />}>
                  <Route path="/users" element={<UsersPage />} />
                  <Route path="/activity" element={<ActivityPage />} />
                  <Route path="/import" element={<ImportPage />} />
                </Route>
              </Route>
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </ThemeProvider>
  )
}
