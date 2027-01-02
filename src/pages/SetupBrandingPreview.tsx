import { BrandingStep } from './PracticeSetupChecklist'

const setupSteps = [
  { id: 'branding', label: 'Branding' },
  { id: 'banking', label: 'Banking' },
  { id: 'vat', label: 'VAT' },
  { id: 'prices', label: 'Services and prices' },
  { id: 'therapist', label: 'Therapists', optional: true },
  { id: 'staff', label: 'Staff', optional: true },
]

export function SetupBrandingPreviewPage() {
  return (
    <main className="onboarding-shell setup-shell">
      <section className="onboarding-card setup-card setup-card-branding">
        <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        <p>First login</p>
        <h1>Set up Harbour Kids Therapy</h1>
        <p>Branding, banking, VAT, and services must be saved before the practice can run. Therapists and staff can wait.</p>
        <div className="setup-progress">
          <div className="setup-progress-copy">
            <strong>0 of 4 required steps done</strong>
            <span>Therapists and staff are optional.</span>
          </div>
          <div className="setup-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={4} aria-valuenow={0} aria-label="Required setup progress">
            <span style={{ width: '0%' }} />
          </div>
          <ol className="setup-steps">
            {setupSteps.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`setup-step-chip${item.id === 'branding' ? ' current' : ''}${item.optional ? ' optional' : ''}`}
                  aria-current={item.id === 'branding' ? 'step' : undefined}
                >
                  {item.label}
                  {item.optional && <small>Optional</small>}
                </button>
              </li>
            ))}
          </ol>
        </div>
        <BrandingStep tenantId="" displayName="Harbour Kids Therapy" onSaved={async () => undefined} />
      </section>
    </main>
  )
}
