import { Navigate, Route, Routes } from 'react-router-dom'
import { SuperAdminPage } from '../pages/SuperAdmin'
import { SuperAdminTenantPage } from '../pages/SuperAdminTenant'
import { SuperAdminTicketsPage } from '../pages/SuperAdminTickets'
import { SuperAdminUsersPage } from '../pages/SuperAdminUsers'

export function SuperAdminRoutes() {
  return (
    <Routes>
      <Route path="/super-admin" element={<SuperAdminPage />} />
      <Route path="/super-admin/users" element={<SuperAdminUsersPage />} />
      <Route path="/super-admin/tickets" element={<SuperAdminTicketsPage />} />
      <Route path="/super-admin/tenants/:tenantId" element={<SuperAdminTenantPage />} />
      <Route path="/platform" element={<Navigate to="/super-admin" replace />} />
      <Route path="/platform/*" element={<Navigate to="/super-admin" replace />} />
      <Route path="*" element={<Navigate to="/super-admin" replace />} />
    </Routes>
  )
}
