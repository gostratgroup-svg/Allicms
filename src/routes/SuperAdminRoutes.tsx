import { Navigate, Route, Routes } from 'react-router-dom'
import { SuperAdminBillingPage } from '../pages/SuperAdminBilling'
import { SuperAdminHealthPage } from '../pages/SuperAdminHealth'
import { SuperAdminPage } from '../pages/SuperAdmin'
import { SuperAdminPlansPage } from '../pages/SuperAdminPlans'
import { SuperAdminTenantPage } from '../pages/SuperAdminTenant'
import { SuperAdminTicketsPage } from '../pages/SuperAdminTickets'
import { SuperAdminUsersPage } from '../pages/SuperAdminUsers'

export function SuperAdminRoutes() {
  return (
    <Routes>
      <Route path="/super-admin" element={<SuperAdminPage />} />
      <Route path="/super-admin/users" element={<SuperAdminUsersPage />} />
      <Route path="/super-admin/tickets" element={<SuperAdminTicketsPage />} />
      <Route path="/super-admin/tickets/:ticketId" element={<SuperAdminTicketsPage />} />
      <Route path="/super-admin/plans" element={<SuperAdminPlansPage />} />
      <Route path="/super-admin/billing" element={<SuperAdminBillingPage />} />
      <Route path="/super-admin/health" element={<SuperAdminHealthPage />} />
      <Route path="/super-admin/tenants/:tenantId" element={<SuperAdminTenantPage />} />
      <Route path="/platform" element={<Navigate to="/super-admin" replace />} />
      <Route path="/platform/*" element={<Navigate to="/super-admin" replace />} />
      <Route path="*" element={<Navigate to="/super-admin" replace />} />
    </Routes>
  )
}
