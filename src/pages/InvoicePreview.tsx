import { CompactInvoiceDocument } from '../components/finance/CompactInvoiceDocument'
import { buildCompactInvoiceModel } from '../lib/invoiceDocument'
import { buildFinancialPdfFile } from '../lib/financePdf'
import { buildInvoicePdfDefinition, safePdfFilename } from '../lib/invoicePdf'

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
        <CompactInvoiceDocument invoice={buildCompactInvoiceModel({ ...previewInvoice, showAlliDeskFooter: true })} />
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
