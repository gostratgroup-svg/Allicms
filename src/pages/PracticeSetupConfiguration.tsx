import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuthorization } from '../auth/permissions'
import { FinancePriceListsPage } from './FinancePriceLists'
import { PracticeBankingPage } from './PracticeBanking'
import { PracticeBillingPage } from './PracticeBilling'
import { PracticeBrandingPage } from './PracticeBranding'
import { PracticeLocationsPage } from './PracticeLocations'
import { PracticeProfilePage } from './PracticeProfile'
import { PracticeVatSettings } from './PracticeSetupChecklist'
import { PracticeTherapistsPage } from './PracticeTherapists'
import { PasswordSecuritySection } from './Settings'

type PracticeSetupSection = 'profile' | 'locations' | 'therapists' | 'branding' | 'banking' | 'billing' | 'services' | 'password'

export function PracticeSetupConfigurationPage() {
  const authorization = useAuthorization()
  const [searchParams, setSearchParams] = useSearchParams()
  const sections = useMemo(() => [
    authorization.hasPermission('tenant.practice.configure') && { id: 'profile' as const, label: 'Practice Profile' },
    authorization.hasPermission('tenant.practice.configure') && { id: 'locations' as const, label: 'Locations' },
    authorization.hasPermission('tenant.team.view', 'tenant.practice.configure') && { id: 'therapists' as const, label: 'Therapists & Team' },
    authorization.hasPermission('tenant.practice.configure') && { id: 'branding' as const, label: 'Branding' },
    authorization.canAccess('practice_banking') && { id: 'banking' as const, label: 'Banking' },
    authorization.canAccess('practice_billing') && { id: 'billing' as const, label: 'Billing' },
    authorization.canAccess('practice_billing') && { id: 'services' as const, label: 'Services' },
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
      <div className="segmented practice-setup-configuration-tabs" role="tablist" aria-label="Practice setup sections">
        {sections.map((section) => (
          <button
            type="button"
            className={activeSection === section.id ? 'active' : ''}
            role="tab"
            aria-selected={activeSection === section.id}
            onClick={() => selectSection(section.id)}
            key={section.id}
          >
            {section.label}
          </button>
        ))}
      </div>

      {activeSection === 'profile' && <PracticeProfilePage />}
      {activeSection === 'locations' && <PracticeLocationsPage />}
      {activeSection === 'therapists' && <PracticeTherapistsPage />}
      {activeSection === 'branding' && <PracticeBrandingPage />}
      {activeSection === 'banking' && <PracticeBankingPage />}
      {activeSection === 'billing' && (
        <>
          <PracticeBillingPage />
          <PracticeVatSettings />
        </>
      )}
      {activeSection === 'services' && <FinancePriceListsPage />}
      {activeSection === 'password' && <PasswordSecuritySection />}
    </div>
  )
}
