import { Navigate, Route, Routes } from 'react-router-dom'
import AppModeGuard from '../auth/AppModeGuard'
import { AuthProvider } from '../auth/AuthContext'
import { PatientLinkPortal } from '../pages/PatientLinkPortal'
import { PracticeOnboardingForm } from '../pages/PracticeOnboardingForm'
import { StaffInviteForm } from '../pages/StaffInviteForm'
import ResetPassword from '../pages/ResetPassword'

function AuthenticatedAppRoutes() {
  return (
    <Routes>
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="*" element={<AppModeGuard />} />
    </Routes>
  )
}

export function RootRoutes() {
  return (
    <Routes>
      <Route path="/p/:publicIdentifier/*" element={<PatientLinkPortal />} />
      <Route path="/onboarding/:token" element={<PracticeOnboardingForm />} />
      <Route path="/staff-invite/:token" element={<StaffInviteForm />} />
      <Route path="/platform" element={<Navigate to="/super-admin" replace />} />
      <Route path="/platform/*" element={<Navigate to="/super-admin" replace />} />
      <Route
        path="*"
        element={(
          <AuthProvider>
            <AuthenticatedAppRoutes />
          </AuthProvider>
        )}
      />
    </Routes>
  )
}
