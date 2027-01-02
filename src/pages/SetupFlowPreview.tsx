import { BankingStep, PricesStep, TherapistStep } from './PracticeSetupChecklist'

const setupSteps = [
  { id: 'branding', label: 'Branding' },
  { id: 'banking', label: 'Banking' },
  { id: 'vat', label: 'VAT' },
  { id: 'prices', label: 'Services and prices' },
  { id: 'therapist', label: 'Therapists', optional: true },
  { id: 'staff', label: 'Staff', optional: true },
]

export function SetupFlowPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const step = params.get('step') ?? 'banking'

  return (
    <main className="onboarding-shell setup-shell">
      <section className="onboarding-card setup-card">
        <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        <p>First login</p>
        <h1>Set up Harbour Kids Therapy</h1>
        <p>Branding, banking, VAT, and services must be saved before the practice can run. Therapists and staff can wait.</p>
        <div className="setup-progress">
          <div className="setup-progress-copy">
            <strong>1 of 4 required steps done</strong>
            <span>Therapists and staff are optional.</span>
          </div>
          <ol className="setup-steps">
            {setupSteps.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`setup-step-chip${item.id === 'branding' ? ' done' : ''}${step === item.id ? ' current' : ''}${item.optional ? ' optional' : ''}`}
                >
                  {item.id === 'branding' && <span aria-hidden="true">✓</span>}
                  {item.label}
                  {item.optional && <small>Optional</small>}
                </button>
              </li>
            ))}
          </ol>
        </div>
        {step === 'banking' && <BankingStep tenantId="" onSaved={async () => undefined} />}
        {step === 'prices' && <PricesStep tenantId="" onSaved={async () => undefined} />}
        {step === 'therapist' && (
          <TherapistStep
            tenantId=""
            displayName="Lebo Mokoena"
            profileEmail="lebo@harbour.example"
            profilePhone="021 000 0100"
            profileId="preview-admin"
            onDone={async () => undefined}
          />
        )}
      </section>
    </main>
  )
}
