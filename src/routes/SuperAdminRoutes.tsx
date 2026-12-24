import { Navigate, Route, Routes } from 'react-router-dom'
import { SuperAdminPage } from '../pages/SuperAdmin'
import { SuperAdminTenantPage } from '../pages/SuperAdminTenant'

export function SuperAdminRoutes() {
  return (
    <Routes>
      <Route path="/super-admin" element={<SuperAdminPage />} />
      <Route path="/super-admin/tenants/:tenantId" element={<SuperAdminTenantPage />} />
      <Route path="/platform" element={<Navigate to="/super-admin" replace />} />
      <Route path="/platform/*" element={<Navigate to="/super-admin" replace />} />
      <Route path="*" element={<Navigate to="/super-admin" replace />} />
    </Routes>
  )
}
