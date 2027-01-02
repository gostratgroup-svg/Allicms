import { buildFinancialPdfFile } from '../lib/financePdf'
import { buildInvoicePdfDefinition, safePdfFilename } from '../lib/invoicePdf'
import { formatInvoiceLineCode } from '../lib/icd10'
import { medicalAidFromContext } from '../lib/invoiceDocument'

const previewInvoice = {
  invoice: {
    invoice_number: '0003202',
    invoice_date: '2026-10-19',
    due_date: '2026-10-26',
    invoice_status: 'issued',
    payment_status: 'unpaid',
    currency_code: 'ZAR',
    subtotal_amount: 395,
    tax_total: 0,
    total_amount: 395,
    amount_paid: 0,
    balance_due: 395,
    vat_registered: true,
  },
  issuer: {
    practice_trading_name: 'Example OT Practice',
    practice_legal_name: 'Example OT Practice',
    practice_email: 'accounts@example.test',
    practice_phone: '021 555 0100',
    practice_website: 'example.test',
    practice_registration_number: null,
    practice_vat_number: '4123456789',
    practice_address: { display: '12 Sample Street, Gardens, Cape Town, Western Cape, 8001, South Africa' },
    location_name: 'Gardens rooms',
    location_address: {},
    therapist_name: 'Jane Smith',
    therapist_profession: 'Occupational Therapist',
    therapist_practice_number: '0123456',
    practice_number: '0123456',
    bank_account_holder: 'Jane Smith Therapy',
    bank_name: 'Example Bank',
    bank_account_number: '123456789',
    bank_branch_code: '250655',
    bank_account_type: 'cheque',
    invoice_footer: 'The practice does not claim directly from your medical aid and the parent or guardian is responsible for the account. For queries email accounts@example.test.',
    payment_instructions: null,
    payment_reference_instruction: 'Use your SURNAME as reference',
    branding: { primary_colour: '#221672' },
    snapshot: {},
  },
  party: {
    responsible_party_name: 'Mrs Anna Example',
    patient_full_name: 'Ms Tom Example',
    billing_email: 'anna.example@example.test',
    billing_phone: '021 555 0101',
    billing_address: { display: '8 Sample Road, Gardens, Cape Town' },
    patient_number: 'P-100',
    patient_date_of_birth: '2022-06-23',
    patient_icd10_code: 'Z50.1',
    medical_aid_context: {
      has_medical_aid: true,
      scheme: 'Bankmed',
      plan: 'Plus',
      membership_number: '123456',
      main_member_name: 'Anna Example',
      main_member_id_number: '8001010000000',
    },
  },
  lines: [{
    procedure_name: '30 min Parent Feedback',
    procedure_code: '66108',
    description: null,
    service_date: '2026-10-19',
    quantity: 1,
    unit_price: 395,
    tax_amount: 0,
    line_total: 395,
    currency_code: 'ZAR',
    icd10_code: 'Z50.1',
    line_type: 'session_procedure',
  }],
}

export function InvoicePreviewPage() {
  const medicalAid = medicalAidFromContext(previewInvoice.party.medical_aid_context)
  const downloadPdf = () => {
    const file = buildFinancialPdfFile(buildInvoicePdfDefinition(previewInvoice), safePdfFilename('invoice-0003202'))
    const url = URL.createObjectURL(file)
    const link = document.createElement('a')
    link.href = url
    link.download = file.name
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="invoice-preview-page">
      <div className="invoice-preview-sheet">
        <p>
          <button type="button" className="ui-button ui-button-primary" onClick={downloadPdf}>Download PDF</button>
        </p>
        <article className="practice-brand-template practice-brand-invoice-template is-expanded finance-official-invoice" aria-label="Invoice 0003202">
          <div className="practice-brand-template-topline" style={{ background: '#221672' }} />
          <section className="practice-brand-invoice-masthead">
            <header>
              <div className="practice-brand-preview-identity">
                <span>E</span>
                <strong>Example OT Practice</strong>
              </div>
              <div className="practice-brand-invoice-heading">
                <strong>INVOICE</strong>
                <span>0003202</span>
                <small>19 Oct 2026</small>
              </div>
            </header>
            <div className="practice-brand-invoice-parties">
              <div>
                <span>Practice details</span>
                <strong>Example OT Practice</strong>
                <small>Jane Smith</small>
                <small>Occupational Therapist</small>
                <small>Practice number: 0123456</small>
                <small>12 Sample Street, Gardens, Cape Town</small>
              </div>
              <div>
                <span>Invoice to</span>
                <strong>Mrs Anna Example</strong>
                <small>8 Sample Road, Gardens, Cape Town</small>
              </div>
              <div>
                <span>Patient</span>
                <strong>Ms Tom Example</strong>
                <small>DOB: 23 Jun 2022</small>
              </div>
              {medicalAid && (
                <div>
                  <span>Medical aid</span>
                  <strong>{medicalAid.schemeAndPlan}</strong>
                  <small>Membership {medicalAid.membershipNumber}</small>
                  <small>Main member {medicalAid.mainMemberName}</small>
                  <small>Main member ID {medicalAid.mainMemberIdNumber}</small>
                </div>
              )}
            </div>
            <div className="practice-brand-invoice-total" style={{ background: '#221672' }}>
              <span>Total</span>
              <strong>R 395,00</strong>
            </div>
          </section>
          <div className="practice-brand-invoice-table">
            <div className="practice-brand-invoice-table-head" style={{ color: '#221672' }}>
              <span>Item description</span><span>Unit price</span><span>Qty</span><span>Total</span>
            </div>
            <div className="practice-brand-invoice-table-row">
              <span>
                <strong>30 min Parent Feedback</strong>
                <small>{formatInvoiceLineCode('Z50.1', '66108')}</small>
              </span>
              <span>R 395,00</span>
              <span>1</span>
              <strong>R 395,00</strong>
            </div>
          </div>
          <div className="practice-brand-invoice-summary">
            <div>
              <span>Payment details</span>
              <strong>Example Bank</strong>
              <small>Account holder: Jane Smith Therapy</small>
              <small>Account number: 123456789</small>
              <small>Branch code: 250655</small>
              <small>Use your SURNAME as reference</small>
            </div>
            <dl>
              <div><dt>Subtotal</dt><dd>R 395,00</dd></div>
              <div><dt>Tax</dt><dd>R 0,00</dd></div>
              <div><dt>Paid</dt><dd>R 0,00</dd></div>
              <div><dt>Outstanding balance</dt><dd>R 395,00</dd></div>
            </dl>
          </div>
          <footer>
            <div className="practice-brand-invoice-terms">
              <strong>Terms &amp; notes</strong>
              <span>The practice does not claim directly from your medical aid and the parent or guardian is responsible for the account.</span>
            </div>
            <div className="practice-brand-invoice-supported" aria-label="This practice is supported by AlliDesk.">
              <span>This practice is supported by</span><img src="/assets/Allidesk_Blue_Logo%20copy.png" alt="AlliDesk" /><span aria-hidden="true">.</span>
            </div>
          </footer>
        </article>
      </div>
    </div>
  )
}

export function InvoiceSettingsPreviewPage() {
  return (
    <div className="invoice-settings-preview-page">
      <div className="invoice-settings-preview-grid">
        <section className="ui-card">
          <h2>Practice profile</h2>
          <label><span>Practice number</span><input defaultValue="0654321" readOnly /></label>
        </section>
        <section className="ui-card">
          <h2>Billing</h2>
          <label><span>Payment reference instruction</span><input defaultValue="Use your SURNAME as reference" readOnly /></label>
          <label><span>Invoice note or disclaimer</span><textarea defaultValue="The practice does not claim directly from your medical aid and the parent or guardian is responsible for the account." readOnly /></label>
        </section>
        <section className="ui-card">
          <h2>Therapist overrides</h2>
          <label><span>Practice number override</span><input defaultValue="0123456" readOnly /></label>
          <label><span>Own account name</span><input defaultValue="Jane Smith Therapy" readOnly /></label>
          <label><span>Own bank</span><input defaultValue="Example Bank" readOnly /></label>
          <label><span>Own account number</span><input defaultValue="123456789" readOnly /></label>
          <label><span>Own branch code</span><input defaultValue="250655" readOnly /></label>
          <label><span>Own account type</span><input defaultValue="cheque" readOnly /></label>
        </section>
      </div>
    </div>
  )
}
