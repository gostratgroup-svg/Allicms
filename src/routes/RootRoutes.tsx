import { Navigate, Route, Routes } from 'react-router-dom'
import AppModeGuard from '../auth/AppModeGuard'
import { AuthProvider } from '../auth/AuthContext'
import { PatientLinkPortal } from '../pages/PatientLinkPortal'
import { PracticeOnboardingForm } from '../pages/PracticeOnboardingForm'
import { SetupBrandingPreviewPage } from '../pages/SetupBrandingPreview'
import { SetupFlowPreviewPage } from '../pages/SetupFlowPreview'
import { PracticeSetupPreviewPage } from '../pages/PracticeSetupPreview'
import { PracticeBrandingPreviewPage } from '../pages/PracticeBrandingPreview'
import { StaffInviteForm } from '../pages/StaffInviteForm'
import ResetPassword from '../pages/ResetPassword'
import { LayoutPreviewPage } from '../pages/LayoutPreview'
import { OverviewPreviewPage } from '../pages/OverviewPreview'
import { PatientFilePreviewPage } from '../pages/PatientFilePreview'
import { PatientImportPreviewPage } from '../pages/PatientImportPreview'
import { PatientLinkPreviewPage } from '../pages/PatientLinkPreview'
import { ResourcesPreviewPage } from '../pages/Resources'
import { OnboardingPreviewPage } from '../pages/OnboardingPreview'
import { SessionPreviewPage } from '../pages/SessionPreview'
import { InvoicePreviewPage, InvoiceSettingsPreviewPage } from '../pages/InvoicePreview'
import { BookingsPreviewPage } from '../pages/BookingsPreview'
import { CalendarColourPreviewPage } from '../pages/CalendarColourPreview'
import { PlatformBillingPreviewPage } from '../pages/PlatformBillingPreview'
import { SuperAdminPreviewPage } from '../pages/SuperAdminPreview'
import { SupportTicketsPreviewPage } from '../pages/SupportTicketsPreview'
import { SharedResourcePage } from '../pages/SharedResource'

function AuthenticatedAppRoutes() {
  return (
    <Routes>
      <Route path="/reset-password" element={<ResetPassword />} />
      {import.meta.env.DEV && <Route path="/overview-preview" element={<OverviewPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/layout-preview" element={<LayoutPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/patients-preview" element={<PatientFilePreviewPage />} />}
      {import.meta.env.DEV && <Route path="/patients-import-preview" element={<PatientImportPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/resources-preview" element={<ResourcesPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/session-preview" element={<SessionPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/invoice-preview" element={<InvoicePreviewPage />} />}
      {import.meta.env.DEV && <Route path="/invoice-settings-preview" element={<InvoiceSettingsPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/onboarding-preview" element={<OnboardingPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/bookings-preview" element={<BookingsPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/calendar-colour-preview" element={<CalendarColourPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/super-admin-preview" element={<SuperAdminPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/platform-billing-preview" element={<PlatformBillingPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/support-tickets-preview/*" element={<SupportTicketsPreviewPage />} />}
      <Route path="*" element={<AppModeGuard />} />
    </Routes>
  )
}

export function RootRoutes() {
  return (
    <Routes>
      <Route path="/p/:publicIdentifier/*" element={<PatientLinkPortal />} />
      {import.meta.env.DEV && <Route path="/patient-link-preview" element={<PatientLinkPreviewPage />} />}
      <Route path="/r/:token" element={<SharedResourcePage />} />
      <Route path="/onboarding/:token" element={<PracticeOnboardingForm />} />
      {import.meta.env.DEV && <Route path="/setup-branding-preview" element={<SetupBrandingPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/setup-flow-preview" element={<SetupFlowPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/practice-setup-preview" element={<PracticeSetupPreviewPage />} />}
      {import.meta.env.DEV && <Route path="/practice-branding-preview" element={<PracticeBrandingPreviewPage />} />}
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
