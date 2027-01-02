import { BrandingStep } from './PracticeSetupChecklist'

export function SetupBrandingPreviewPage() {
  return (
    <main className="onboarding-shell setup-shell">
      <section className="onboarding-card setup-card setup-card-branding">
        <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        <p>First login</p>
        <h1>Set up Harbour Kids Therapy</h1>
        <p>Branding, banking, VAT, and services must be saved before the practice can run. Therapists and staff can wait.</p>
        <BrandingStep tenantId="" displayName="Harbour Kids Therapy" onSaved={async () => undefined} />
      </section>
    </main>
  )
}
