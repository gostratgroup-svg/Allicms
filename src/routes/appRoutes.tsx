import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useSearchParams } from 'react-router-dom'
import { useAuthorization, type AccessArea } from '../auth/permissions'
import { PageHeader, type BreadcrumbItem } from '../components/PageHeader'
import { AccessDeniedState } from '../components/UiState'
import { BookingsPage } from '../pages/Bookings'
import { ClinicalPage } from '../pages/Clinical'
import { FinancePage } from '../pages/Finance'
import { HelpCentrePage } from '../pages/HelpCentre'
import { OverviewPage } from '../pages/Overview'
import { PatientsPage } from '../pages/Patients'
import { ClinicalTemplatesPage } from '../pages/ClinicalTemplates'
import { PracticeCommunicationTemplatesPage } from '../pages/PracticeCommunicationTemplates'
import { PracticePage } from '../pages/Practice'
import { PracticeReportPage } from '../pages/PracticeReport'
import { ResourcesPage } from '../pages/Resources'
import { PracticeSetupConfigurationPage } from '../pages/PracticeSetupConfiguration'
import { PracticeWorkflowsPage } from '../pages/PracticeWorkflows'
import { SessionsPage } from '../pages/Sessions'

export type AppRoute = {
  path: string
  label: string
  title: string
  description: string
  accessArea: AccessArea
  placeholderPattern: 'overview' | 'bookings' | 'sessions' | 'patients' | 'clinical' | 'finance' | 'financePriceLists' | 'resources' | 'practice' | 'practiceProfile' | 'practiceLocations' | 'practiceBanking' | 'practiceBilling' | 'practiceBranding' | 'clinicalTemplates' | 'practiceCommunicationTemplates' | 'practiceTherapists' | 'practiceWorkflows' | 'practiceReport' | 'settings' | 'help'
  showInNav?: boolean
}

export const appRoutes: AppRoute[] = [
  {
    path: '/overview',
    label: 'Overview',
    title: 'Overview',
    accessArea: 'overview',
    description: 'Daily command centre for today’s bookings, billing tasks, unpaid accounts and quick actions.',
    placeholderPattern: 'overview',
  },
  {
    path: '/bookings',
    label: 'Bookings',
    title: 'Bookings',
    accessArea: 'bookings',
    description: 'Your daily working desk for appointments, session preparation and care delivery.',
    placeholderPattern: 'bookings',
  },
  {
    path: '/bookings/sessions',
    label: 'Sessions',
    title: 'Sessions',
    accessArea: 'bookings',
    description: 'Plan, document and complete care while keeping clinical and billing context connected.',
    placeholderPattern: 'sessions',
    showInNav: false,
  },
  {
    path: '/patients',
    label: 'Patients',
    title: 'Patients',
    accessArea: 'patients',
    description: 'Patient database, onboarding, history, Patient Link and document structure.',
    placeholderPattern: 'patients',
  },
  {
    path: '/patients/clinical',
    label: 'Clinical Workspace',
    title: 'Clinical Workspace',
    accessArea: 'clinical',
    description: 'Clinical encounters, notes, treatment plans, outcomes, diagnoses, attachments and Patient Link publication controls.',
    placeholderPattern: 'clinical',
    showInNav: false,
  },
  {
    path: '/finance',
    label: 'Finance',
    title: 'Finance',
    accessArea: 'finance',
    description: 'Billing queue, invoices, payments, statements, price lists and finance reports structure.',
    placeholderPattern: 'finance',
  },
  {
    path: '/resources',
    label: 'Resources',
    title: 'Resources',
    accessArea: 'resources',
    description: 'Practice files, links, videos and documents that staff can share with patients.',
    placeholderPattern: 'resources',
  },
  {
    path: '/finance/price-lists',
    label: 'Services & Pricing',
    title: 'Services & Pricing',
    accessArea: 'practice_billing',
    description: 'Create and maintain tenant price lists and procedure line items.',
    placeholderPattern: 'financePriceLists',
    showInNav: false,
  },
  {
    path: '/practice',
    label: 'Practice',
    title: 'Practice',
    accessArea: 'settings',
    description: 'Practice administration, locations, team, therapists, branding, banking and configuration structure.',
    placeholderPattern: 'practice',
  },
  {
    path: '/practice/profile',
    label: 'Practice Setup',
    title: 'Practice Setup',
    accessArea: 'practice_team',
    description: 'Create and maintain the current tenant practice profile.',
    placeholderPattern: 'practiceProfile',
    showInNav: false,
  },
  {
    path: '/practice/locations',
    label: 'Locations',
    title: 'Practice Locations',
    accessArea: 'settings',
    description: 'Create and maintain active tenant practice locations.',
    placeholderPattern: 'practiceLocations',
    showInNav: false,
  },
  {
    path: '/practice/therapists',
    label: 'Therapists & Team',
    title: 'Therapists & Team',
    accessArea: 'practice_team',
    description: 'Create and maintain therapist profiles and professional registrations.',
    placeholderPattern: 'practiceTherapists',
    showInNav: false,
  },
  {
    path: '/practice/banking',
    label: 'Banking Details',
    title: 'Banking Details',
    accessArea: 'practice_banking',
    description: 'Create and maintain tenant-owned practice bank accounts.',
    placeholderPattern: 'practiceBanking',
    showInNav: false,
  },
  {
    path: '/practice/billing',
    label: 'Billing Configuration',
    title: 'Billing Configuration',
    accessArea: 'practice_billing',
    description: 'Create and maintain tenant billing defaults.',
    placeholderPattern: 'practiceBilling',
    showInNav: false,
  },
  {
    path: '/practice/branding',
    label: 'Branding',
    title: 'Practice Branding',
    accessArea: 'settings',
    description: 'Create and maintain tenant branding configuration.',
    placeholderPattern: 'practiceBranding',
    showInNav: false,
  },
  {
    path: '/practice/clinical-templates',
    label: 'Clinical Templates',
    title: 'Clinical Templates',
    accessArea: 'clinical',
    description: 'Manage tenant clinical documentation templates, draft versions, validation, assignments and publication readiness.',
    placeholderPattern: 'clinicalTemplates',
    showInNav: false,
  },
  {
    path: '/practice/communication-templates',
    label: 'Communication Templates',
    title: 'Communication Templates',
    accessArea: 'settings',
    description: 'Maintain message templates and choose which practice emails are sent.',
    placeholderPattern: 'practiceCommunicationTemplates',
    showInNav: false,
  },
  {
    path: '/practice/workflows',
    label: 'Workflows',
    title: 'Workflow Engine',
    accessArea: 'settings',
    description: 'Administer workflow definitions, executions, scheduled jobs, failures, communication requests and staff task readiness.',
    placeholderPattern: 'practiceWorkflows',
    showInNav: false,
  },
  {
    path: '/practice/report',
    label: 'Practice Report',
    title: 'Practice Report',
    accessArea: 'practice_report',
    description: 'Bird’s-eye view of practice revenue, collections, bookings and attendance.',
    placeholderPattern: 'practiceReport',
    showInNav: false,
  },
  {
    path: '/settings',
    label: 'Settings',
    title: 'Settings',
    accessArea: 'overview',
    description: 'Personal account security settings, including password updates.',
    placeholderPattern: 'settings',
    showInNav: false,
  },
  {
    path: '/help',
    label: 'How it works',
    title: 'How it works',
    accessArea: 'overview',
    description: 'Short guides for bookings, sessions, patients, notifications, finance and practice setup.',
    placeholderPattern: 'help',
    showInNav: false,
  },
  {
    path: '/help/whats-new',
    label: "What's new",
    title: "What's new",
    accessArea: 'overview',
    description: 'Recent AlliDesk updates for the practice, newest first.',
    placeholderPattern: 'help',
    showInNav: false,
  },
  {
    path: '/help/support',
    label: 'Ask AlliDesk',
    title: 'Ask AlliDesk',
    accessArea: 'overview',
    description: 'Send a short support ticket to the AlliDesk team and follow replies for this practice.',
    placeholderPattern: 'help',
    showInNav: false,
  },
  {
    path: '/help/support/:ticketId',
    label: 'Ask AlliDesk',
    title: 'Ask AlliDesk',
    accessArea: 'overview',
    description: 'See a practice support ticket and any reply from the AlliDesk team.',
    placeholderPattern: 'help',
    showInNav: false,
  },
]

const legacyRouteRedirects: Record<string, string> = {
  '/platform': '/super-admin',
  '/dashboard': '/overview',
  '/appointments': '/bookings',
  '/calendar': '/bookings',
  '/clinical-notes': '/patients',
  '/documents': '/patients',
  '/billing': '/finance',
  '/reports': '/finance',
  '/team': '/practice',
}

export function getRouteForPath(pathname: string) {
  const redirectedPath = legacyRouteRedirects[pathname] ?? pathname
  if (redirectedPath === '/help/whats-new' || redirectedPath.startsWith('/help/whats-new/')) {
    return appRoutes.find((route) => route.path === '/help/whats-new') ?? appRoutes[0]
  }
  if (redirectedPath === '/help/support' || redirectedPath.startsWith('/help/support/')) {
    return appRoutes.find((route) => route.path === '/help/support') ?? appRoutes[0]
  }
  if (redirectedPath === '/help' || redirectedPath.startsWith('/help/')) {
    return appRoutes.find((route) => route.path === '/help') ?? appRoutes[0]
  }
  return appRoutes.find((route) => route.path === redirectedPath) ?? appRoutes[0]
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/overview" replace />} />
      {['/super-admin', '/super-admin/*'].map((path) => (
        <Route
          path={path}
          element={(
            <AccessNotAllowed
              route={{
                path: '/super-admin',
                label: 'Super Admin',
                title: 'Super Admin',
                description: 'Platform practice overview and support.',
                accessArea: 'platform',
                placeholderPattern: 'overview',
              }}
            />
          )}
          key={path}
        />
      ))}
      {Object.entries(legacyRouteRedirects).map(([from, to]) => (
        <Route path={from} element={<Navigate to={to} replace />} key={from} />
      ))}
      {appRoutes.map((route) => (
        <Route
          path={route.path}
          element={(
            <ProtectedRoute route={route}>
              <PlaceholderPage route={route} />
            </ProtectedRoute>
          )}
          key={route.path}
        />
      ))}
      <Route path="/more" element={<Navigate to="/overview" replace />} />
      <Route path="*" element={<Navigate to="/overview" replace />} />
    </Routes>
  )
}

function ProtectedRoute({ route, children }: { route: AppRoute; children: ReactNode }) {
  const authorization = useAuthorization()

  if (!authorization.canAccess(route.accessArea)) {
    return <AccessNotAllowed route={route} />
  }

  return children
}

function AccessNotAllowed({ route }: { route: AppRoute }) {
  return (
    <RoutedPageFrame route={route}>
      <AccessDeniedState title="Access not allowed" />
    </RoutedPageFrame>
  )
}

function PracticeBillingRedirect() {
  const [searchParams] = useSearchParams()
  const section = searchParams.get('section')
  if (section === 'billing') return <Navigate to="/practice/profile?section=billing" replace />
  if (section === 'services-pricing') return <Navigate to="/practice/profile?section=services" replace />
  return <Navigate to="/practice/profile?section=banking" replace />
}

function PlaceholderPage({ route }: { route: AppRoute }) {
  return (
    <RoutedPageFrame route={route}>
      {route.placeholderPattern === 'overview' && <OverviewPage />}
      {route.placeholderPattern === 'bookings' && <BookingsPage />}
      {route.placeholderPattern === 'sessions' && <SessionsPage />}
      {route.placeholderPattern === 'patients' && <PatientsPage />}
      {route.placeholderPattern === 'clinical' && <ClinicalPage />}
      {route.placeholderPattern === 'finance' && <FinancePage />}
      {route.placeholderPattern === 'resources' && <ResourcesPage />}
      {route.placeholderPattern === 'financePriceLists' && <Navigate to="/practice/profile?section=services" replace />}
      {route.placeholderPattern === 'practice' && <PracticePage />}
      {route.placeholderPattern === 'practiceBanking' && <Navigate to="/practice/profile?section=banking" replace />}
      {route.placeholderPattern === 'practiceBilling' && <PracticeBillingRedirect />}
      {route.placeholderPattern === 'practiceBranding' && <Navigate to="/practice/profile?section=branding" replace />}
      {route.placeholderPattern === 'clinicalTemplates' && <ClinicalTemplatesPage />}
      {route.placeholderPattern === 'practiceCommunicationTemplates' && <PracticeCommunicationTemplatesPage />}
      {route.placeholderPattern === 'practiceProfile' && <PracticeSetupConfigurationPage />}
      {route.placeholderPattern === 'practiceLocations' && <Navigate to="/practice/profile?section=locations" replace />}
      {route.placeholderPattern === 'practiceTherapists' && <Navigate to="/practice/profile?section=therapists" replace />}
      {route.placeholderPattern === 'practiceWorkflows' && <PracticeWorkflowsPage />}
      {route.placeholderPattern === 'practiceReport' && <PracticeReportPage />}
      {route.placeholderPattern === 'settings' && <Navigate to="/practice/profile?section=password" replace />}
      {route.placeholderPattern === 'help' && <HelpCentrePage />}
    </RoutedPageFrame>
  )
}

function RoutedPageFrame({ route, children }: { route: AppRoute; children: ReactNode }) {
  const breadcrumbs = getRouteBreadcrumbs(route)
  const showBreadcrumbs = route.path.split('/').filter(Boolean).length > 1

  return (
    <div className="routed-page-shell">
      {showBreadcrumbs && (
        <PageHeader
          breadcrumbs={breadcrumbs}
        />
      )}
      {children}
    </div>
  )
}

function getRouteBreadcrumbs(route: AppRoute): BreadcrumbItem[] {
  if (route.path.startsWith('/practice/') && route.path !== '/practice') {
    return [
      { label: 'Workspace', to: '/overview' },
      { label: 'Practice', to: '/practice' },
      { label: route.label },
    ]
  }

  if (route.path.startsWith('/finance/') && route.path !== '/finance') {
    return [
      { label: 'Workspace', to: '/overview' },
      { label: 'Finance', to: '/finance' },
      { label: route.label },
    ]
  }

  if (route.path.startsWith('/bookings/') && route.path !== '/bookings') {
    return [
      { label: 'Workspace', to: '/overview' },
      { label: 'Bookings', to: '/bookings' },
      { label: route.label },
    ]
  }

  if (route.path.startsWith('/patients/') && route.path !== '/patients') {
    return [
      { label: 'Workspace', to: '/overview' },
      { label: 'Patients', to: '/patients' },
      { label: route.label },
    ]
  }

  if (route.path.startsWith('/help/') && route.path !== '/help') {
    return [
      { label: 'Workspace', to: '/overview' },
      { label: 'How it works', to: '/help' },
      { label: route.label },
    ]
  }

  return [
    { label: 'Workspace', to: '/overview' },
    { label: route.label },
  ]
}
