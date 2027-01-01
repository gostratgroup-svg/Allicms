import type { PdfDefinition } from './financePdf.ts'

export type InvoicePdfInvoice = {
  invoice_number: string | null
  draft_reference?: string | null
  invoice_date: string
  due_date: string | null
  invoice_status: string
  payment_status: string
  currency_code: string
  subtotal_amount: number | string
  tax_total: number | string
  total_amount: number | string
  amount_paid: number | string
  balance_due: number | string
  vat_registered?: boolean
}

export type InvoicePdfLine = {
  procedure_name: string
  procedure_code: string | null
  description: string | null
  service_date: string | null
  quantity: number | string
  unit_price: number | string
  line_total: number | string
  currency_code: string
  icd10_code: string | null
}

export type InvoicePdfIssuer = {
  practice_trading_name: string | null
  practice_legal_name: string | null
  practice_email: string | null
  practice_phone: string | null
  practice_website: string | null
  practice_registration_number: string | null
  practice_vat_number: string | null
  practice_address: unknown
  location_name: string | null
  location_address: unknown
  therapist_name: string | null
  therapist_practice_number: string | null
  bank_account_holder: string | null
  bank_name: string | null
  bank_account_number: string | null
  bank_branch_code: string | null
  bank_account_type: string | null
  invoice_footer: string | null
  payment_instructions: string | null
  branding: unknown
  snapshot: unknown
}

export type InvoicePdfParty = {
  responsible_party_name: string | null
  patient_full_name: string
  billing_email: string | null
  billing_phone: string | null
  billing_address: unknown
  patient_number: string | null
  patient_date_of_birth: string | null
  patient_icd10_code: string | null
}

export function invoiceDisplayName(invoice: Pick<InvoicePdfInvoice, 'invoice_number' | 'draft_reference'>) {
  return invoice.invoice_number || invoice.draft_reference || 'Invoice'
}

export function safePdfFilename(value: string) {
  return `${value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'allidesk-document'}.pdf`
}

export function formatInvoicePdfDate(value: string | null | undefined) {
  if (!value) return 'Not set'
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00.000Z` : value
  const parsed = new Date(dateOnly)
  if (Number.isNaN(parsed.getTime())) return 'Not set'
  return new Intl.DateTimeFormat('en-ZA', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed)
}

export function formatInvoicePdfMoney(value: number | string | null | undefined, currency = 'ZAR') {
  const numeric = typeof value === 'number' ? value : Number(value ?? 0)
  try {
    return new Intl.NumberFormat('en-ZA', { style: 'currency', currency }).format(Number.isFinite(numeric) ? numeric : 0)
  } catch {
    return `R ${(Number.isFinite(numeric) ? numeric : 0).toFixed(2)}`
  }
}

function formatLabel(value: string | null | undefined) {
  if (!value) return 'Not set'
  return value.replaceAll('_', ' ')
}

function metadataRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function metadataText(value: unknown, key: string) {
  const record = metadataRecord(value)
  return typeof record[key] === 'string' ? record[key] : ''
}

export function formatInvoiceAddress(value: unknown) {
  const record = metadataRecord(value)
  if (typeof record.display === 'string') return record.display
  return Object.values(record)
    .filter((entry): entry is string => typeof entry === 'string' && Boolean(entry.trim()))
    .join(', ')
}

export function buildInvoicePdfDefinition(input: {
  invoice: InvoicePdfInvoice
  issuer: InvoicePdfIssuer | null
  party: InvoicePdfParty | null
  lines: InvoicePdfLine[]
  generatedAt?: string
}): PdfDefinition {
  const invoiceName = invoiceDisplayName(input.invoice)
  const issuer = input.issuer
  const party = input.party
  const snapshottedMainLocation = metadataRecord(issuer?.snapshot).main_location
  const snapshottedMainAddress = metadataRecord(snapshottedMainLocation).address
  const practiceName = issuer?.practice_trading_name
    || issuer?.practice_legal_name
    || metadataText(issuer?.branding, 'patient_facing_display_name')
    || 'Practice details not captured'
  const practiceAddress = formatInvoiceAddress(snapshottedMainAddress)
    || formatInvoiceAddress(issuer?.practice_address)
    || formatInvoiceAddress(issuer?.location_address)
  const practiceLocationName = metadataText(snapshottedMainLocation, 'name') || issuer?.location_name || ''
  const practiceEmail = metadataText(snapshottedMainLocation, 'email') || issuer?.practice_email || ''
  const practicePhone = metadataText(snapshottedMainLocation, 'phone') || issuer?.practice_phone || ''
  const billingAddress = formatInvoiceAddress(party?.billing_address)

  return {
    title: 'Invoice',
    subtitle: practiceName,
    documentNumber: invoiceName,
    generatedAt: input.generatedAt || formatInvoicePdfDate(new Date().toISOString()),
    sections: [
      {
        title: 'To',
        rows: [
          ['Responsible party', party?.responsible_party_name || party?.patient_full_name || 'Not set'],
          ['Billing email', party?.billing_email ?? 'Not set'],
          ['Billing phone', party?.billing_phone ?? 'Not set'],
          ['Billing address', billingAddress || 'Not set'],
          ['Patient', party?.patient_full_name ?? 'Not captured'],
          ['Patient number', party?.patient_number ?? 'Not set'],
          ['DOB', formatInvoicePdfDate(party?.patient_date_of_birth)],
          ['ICD-10', party?.patient_icd10_code ?? 'Not set'],
        ],
      },
      {
        title: 'From',
        rows: [
          ['Practice', issuer?.practice_trading_name || issuer?.practice_legal_name || 'Not set'],
          ['Address', practiceAddress || 'Not captured'],
          ['Email', issuer?.practice_email ?? 'Not set'],
          ['Phone', issuer?.practice_phone ?? 'Not set'],
          ['Therapist', issuer?.therapist_name ?? 'Not captured'],
          ['Practice number', issuer?.therapist_practice_number ?? 'Not set'],
          ['Banking', [issuer?.bank_account_holder, issuer?.bank_name, issuer?.bank_account_number, issuer?.bank_branch_code].filter(Boolean).join(' | ') || 'Not set'],
        ],
      },
      {
        title: 'Invoice dates',
        rows: [
          ['Invoice date', formatInvoicePdfDate(input.invoice.invoice_date)],
          ['Due date', formatInvoicePdfDate(input.invoice.due_date)],
          ['Status', formatLabel(input.invoice.invoice_status)],
          ['Payment status', formatLabel(input.invoice.payment_status)],
        ],
      },
    ],
    table: {
      headers: ['Item description', 'Unit price', 'Qty', 'Total'],
      rows: input.lines.map((line) => ({
        columns: [
          [
            line.procedure_name,
            line.description,
            [formatInvoicePdfDate(line.service_date), line.procedure_code, line.icd10_code ?? party?.patient_icd10_code]
              .filter(Boolean)
              .join(' | '),
          ].filter(Boolean).join(' - '),
          formatInvoicePdfMoney(line.unit_price, line.currency_code),
          String(line.quantity),
          formatInvoicePdfMoney(line.line_total, line.currency_code),
        ],
      })),
    },
    totals: [
      ['Subtotal', formatInvoicePdfMoney(input.invoice.subtotal_amount, input.invoice.currency_code)],
      [input.invoice.vat_registered ? 'VAT' : 'Tax', formatInvoicePdfMoney(input.invoice.tax_total, input.invoice.currency_code)],
      ['Total', formatInvoicePdfMoney(input.invoice.total_amount, input.invoice.currency_code)],
      ['Paid', formatInvoicePdfMoney(input.invoice.amount_paid, input.invoice.currency_code)],
      ['Balance', formatInvoicePdfMoney(input.invoice.balance_due, input.invoice.currency_code)],
    ],
    footer: issuer?.invoice_footer ?? issuer?.payment_instructions ?? 'Thank you for choosing our practice.',
    invoiceLayout: {
      practiceName,
      practiceDetails: [
        practiceLocationName ? `Main location: ${practiceLocationName}` : '',
        practiceAddress,
        practiceEmail,
        practicePhone,
        issuer?.practice_website ?? '',
        [
          issuer?.practice_registration_number ? `Registration: ${issuer.practice_registration_number}` : '',
          issuer?.practice_vat_number ? `VAT: ${issuer.practice_vat_number}` : '',
        ].filter(Boolean).join(' | '),
      ],
      recipientName: party?.responsible_party_name || party?.patient_full_name || 'Billing party not captured',
      recipientDetails: [
        billingAddress,
        party?.billing_email ?? '',
        party?.billing_phone ?? '',
        party?.patient_full_name ? `Patient: ${party.patient_full_name}` : '',
        party?.patient_number ? `Patient no: ${party.patient_number}` : '',
      ],
      invoiceDate: formatInvoicePdfDate(input.invoice.invoice_date),
      dueDate: formatInvoicePdfDate(input.invoice.due_date),
      amountDue: formatInvoicePdfMoney(input.invoice.balance_due, input.invoice.currency_code),
      paymentDetails: [
        issuer?.bank_account_holder ? `Account holder: ${issuer.bank_account_holder}` : '',
        issuer?.bank_name ? `Bank: ${issuer.bank_name}` : '',
        issuer?.bank_account_number ? `Account number: ${issuer.bank_account_number}` : '',
        issuer?.bank_branch_code ? `Branch code: ${issuer.bank_branch_code}` : '',
        issuer?.bank_account_type ? `Account type: ${formatLabel(issuer.bank_account_type)}` : '',
        `Reference: ${invoiceName}`,
      ],
      terms: issuer?.invoice_footer ?? issuer?.payment_instructions ?? 'Payment is due by the date shown above.',
      accentColour: metadataText(issuer?.branding, 'primary_colour') || '#2B9A9A',
      logoPosition: 'top_left',
    },
  }
}
