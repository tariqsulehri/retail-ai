import { Routes, Route, Navigate } from 'react-router-dom'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { useAuthStore }   from '@/store/authStore'
import { useLocaleStore } from '@/store/localeStore'

// Layouts
import DashboardLayout from '@/components/layout/DashboardLayout'
import AuthLayout      from '@/components/layout/AuthLayout'

// Pages
import LoginPage       from '@/pages/LoginPage'
import DashboardPage   from '@/pages/DashboardPage'
import BranchesPage    from '@/pages/BranchesPage'
import BranchDetailPage from '@/pages/BranchDetailPage'
import ItemsPage       from '@/pages/ItemsPage'
import HierarchyPage   from '@/pages/HierarchyPage'
import ReportsPage     from '@/pages/ReportsPage'
import ChatPage        from '@/pages/ChatPage'
import ShopSalePage    from '@/pages/ShopSalePage'
import SalesChatPage   from '@/pages/SalesChatPage'
import UploadPage      from '@/pages/UploadPage'
import SettingsPage    from '@/pages/SettingsPage'
import NotFoundPage    from '@/pages/NotFoundPage'

// Auth guard
function PrivateRoute({ children }) {
  const token = useAuthStore(s => s.token)
  return token ? children : <Navigate to="/login" replace />
}

export default function App() {
  const { i18n }  = useTranslation()
  const { locale } = useLocaleStore()

  // Sync locale → HTML lang attribute (always LTR)
  useEffect(() => {
    document.documentElement.setAttribute('dir',  'ltr')
    document.documentElement.setAttribute('lang', locale)
    i18n.changeLanguage(locale)
  }, [locale, i18n])

  return (
    <Routes>
      {/* ── Auth ─────────────────────────────────────── */}
      <Route element={<AuthLayout />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>

      {/* ── Protected Dashboard ──────────────────────── */}
      <Route
        element={
          <PrivateRoute>
            <DashboardLayout />
          </PrivateRoute>
        }
      >
        <Route path="/"           element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard"  element={<DashboardPage />} />
        <Route path="/branches"   element={<BranchesPage />} />
        <Route path="/branches/:bid" element={<BranchDetailPage />} />
        <Route path="/items"      element={<ItemsPage />} />
        <Route path="/hierarchy"  element={<HierarchyPage />} />
        <Route path="/reports"    element={<ReportsPage />} />
        <Route path="/shop-sale"       element={<ShopSalePage />} />
        <Route path="/shop-sale/chat"  element={<SalesChatPage />} />
        <Route path="/chat"       element={<ChatPage />} />
        <Route path="/upload"     element={<UploadPage />} />
        <Route path="/settings"   element={<SettingsPage />} />
      </Route>

      {/* ── 404 ──────────────────────────────────────── */}
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  )
}
