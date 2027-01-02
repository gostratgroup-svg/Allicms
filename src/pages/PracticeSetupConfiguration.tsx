import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuthorization } from '../auth/permissions'
import { FinancePriceListsPage } from './FinancePriceLists'
import { PracticeBankingPage } from './PracticeBanking'
import { PracticeBillingPage } from './PracticeBilling'
import { PracticeBrandingPage } from './PracticeBranding'
import { PracticeFormsPage } from './PracticeForms'
import { PracticeLocationsPage } from './PracticeLocations'
import { PracticeAllideskBillingPage } from './PracticeAllideskBilling'
import { PracticeProfilePage } from './PracticeProfile'
import { PracticeVatSettings } from './PracticeSetupChecklist'
import { PracticeTherapistsPage } from './PracticeTherapists'
import { PasswordSecuritySection } from './Settings'
import { Tabs } from '../components/ui'

type PracticeSetupSection = 'profile' | 'locations' | 'therapists' | 'branding' | 'forms' | 'banking' | 'billing' | 'services' | 'allidesk' | 'password'

export function PracticeSetupConfigurationPage() {
  const authorization = useAuthorization()
  const [searchParams, setSearchParams] = useSearchParams()
  const sections = useMemo(() => [
    authorization.hasPermission('tenant.practice.configure') && { id: 'profile' as const, label: 'Practice Profile' },
    authorization.hasPermission('tenant.practice.configure') && { id: 'locations' as const, label: 'Locations' },
    authorization.hasPermission('tenant.team.view', 'tenant.practice.configure') && { id: 'therapists' as const, label: 'Therapists & Team' },
    authorization.hasPermission('tenant.practice.configure') && { id: 'branding' as const, label: 'Branding' },
    authorization.hasPermission('tenant.practice.configure') && { id: 'forms' as const, label: 'Forms' },
    authorization.canAccess('practice_banking') && { id: 'banking' as const, label: 'Banking' },
    authorization.canAccess('practice_billing') && { id: 'billing' as const, label: 'Billing' },
    authorization.canAccess('practice_billing') && { id: 'services' as const, label: 'Services' },
    authorization.hasPermission('tenant.practice.configure') && { id: 'allidesk' as const, label: 'AlliDesk plan' },
    authorization.canAccess('overview') && { id: 'password' as const, label: 'Password' },
  ].filter((section): section is { id: PracticeSetupSection; label: string } => Boolean(section)), [authorization])

  const requestedSection = searchParams.get('section') as PracticeSetupSection | null
  const activeSection = sections.some((section) => section.id === requestedSection)
    ? requestedSection as PracticeSetupSection
    : sections[0]?.id ?? 'profile'

  const selectSection = (section: PracticeSetupSection) => {
    setSearchParams(section === 'profile' ? {} : { section }, { replace: true })
  }

  return (
    <div className="practice-setup-configuration-workspace">
      <Tabs
        className="practice-setup-configuration-tabs"
        label="Practice setup sections"
        value={activeSection}
        onChange={selectSection}
        items={sections}
      />

      {activeSection === 'profile' && <PracticeProfilePage />}
      {activeSection === 'locations' && <PracticeLocationsPage />}
      {activeSection === 'therapists' && <PracticeTherapistsPage />}
      {activeSection === 'branding' && <PracticeBrandingPage />}
      {activeSection === 'forms' && <PracticeFormsPage />}
      {activeSection === 'banking' && <PracticeBankingPage />}
      {activeSection === 'billing' && (
        <>
          <PracticeBillingPage />
          <PracticeVatSettings />
        </>
      )}
      {activeSection === 'services' && <FinancePriceListsPage />}
      {activeSection === 'allidesk' && <PracticeAllideskBillingPage />}
      {activeSection === 'password' && <PasswordSecuritySection />}
    </div>
  )
}
