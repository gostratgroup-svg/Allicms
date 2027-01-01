import { useSearchParams } from 'react-router-dom'
import { FinancePriceListsPage } from './FinancePriceLists'
import { PracticeBankingPage } from './PracticeBanking'
import { PracticeBillingPage } from './PracticeBilling'
import { PracticeVatSettings } from './PracticeSetupChecklist'
import { Tabs } from '../components/ui'

type BillingSection = 'bank-accounts' | 'billing' | 'services-pricing'

export function PracticeBillingConfigurationPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedSection = searchParams.get('section')
  const activeSection: BillingSection = requestedSection === 'billing' || requestedSection === 'services-pricing'
    ? requestedSection
    : 'bank-accounts'

  const selectSection = (section: BillingSection) => {
    setSearchParams(section === 'bank-accounts' ? {} : { section }, { replace: true })
  }

  return (
    <div className="practice-billing-configuration-workspace">
      <Tabs
        className="practice-billing-configuration-tabs"
        label="Billing configuration sections"
        value={activeSection}
        onChange={selectSection}
        items={[
          { id: 'bank-accounts', label: 'Bank Accounts' },
          { id: 'billing', label: 'Billing Configuration' },
          { id: 'services-pricing', label: 'Services & Pricing' },
        ]}
      />

      {activeSection === 'bank-accounts' && <PracticeBankingPage />}
      {activeSection === 'billing' && (
        <>
          <PracticeBillingPage />
          <PracticeVatSettings />
        </>
      )}
      {activeSection === 'services-pricing' && <FinancePriceListsPage />}
    </div>
  )
}
