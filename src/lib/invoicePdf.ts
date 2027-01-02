import type { PdfDefinition } from './financePdf.ts'
import { buildCompactInvoiceModel } from './invoiceDocument.ts'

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
  tax_amount?: number | string | null
  line_total: number | string
  currency_code: string
  icd10_code: string | null
  line_type?: string | null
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
  therapist_profession?: string | null
  therapist_practice_number: string | null
  practice_number?: string | null
  bank_account_holder: string | null
  bank_name: string | null
  bank_account_number: string | null
  bank_branch_code: string | null
  bank_account_type: string | null
  invoice_footer: string | null
  payment_instructions: string | null
  payment_reference_instruction?: string | null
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
  medical_aid_context?: unknown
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
  const compact = buildCompactInvoiceModel(input)

  return {
    title: compact.invoiceTitle,
    subtitle: practiceName,
    documentNumber: invoiceName,
    generatedAt: input.generatedAt || formatInvoicePdfDate(new Date().toISOString()),
    sections: [
      {
        title: 'To',
        rows: [
          ['Invoice to', party?.responsible_party_name || party?.patient_full_name || 'Not set'],
          ['Billing email', party?.billing_email ?? 'Not set'],
          ['Billing phone', party?.billing_phone ?? 'Not set'],
          ['Billing address', billingAddress || 'Not set'],
          ['Patient', party?.patient_full_name ?? 'Not captured'],
          ['Patient number', party?.patient_number ?? 'Not set'],
          ['DOB', formatInvoicePdfDate(party?.patient_date_of_birth)],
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
          ['Practice number', compact.practiceNumber || 'Not set'],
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
      headers: ['Code', 'Item', 'Type', 'Unit price', 'Qty', 'Tax', 'Amount'],
      rows: compact.lines.map((line) => ({
        columns: [line.code, line.item, line.type, line.unitPrice, line.quantity, line.tax, line.amount],
      })),
    },
    totals: [
      ['Subtotal', compact.subtotal],
      [compact.taxLabel, compact.tax],
      ['Total amount', compact.total],
      ['Outstanding balance', compact.outstanding],
    ],
    footer: compact.notes || compact.paymentReference,
    invoiceLayout: {
      practiceName,
      practiceDetails: compact.practiceLines,
      recipientName: compact.invoiceToName,
      recipientDetails: compact.invoiceToLines,
      invoiceDate: compact.invoiceDate,
      dueDate: compact.dueDate,
      amountDue: compact.outstanding,
      paymentDetails: compact.bankingLines,
      terms: compact.notes,
      accentColour: compact.accentColour,
      logoPosition: 'top_left',
      invoiceTitle: compact.invoiceTitle,
      practiceNumber: compact.practiceNumber,
      practitionerName: compact.practitionerName,
      practitionerProfession: compact.practitionerProfession,
      invoiceToName: compact.invoiceToName,
      invoiceToLines: compact.invoiceToLines,
      patientName: compact.patientName,
      patientDob: compact.patientDob,
      medicalAidLines: compact.medicalAid ? [
        compact.medicalAid.schemeAndPlan,
        compact.medicalAid.membershipNumber ? `Membership ${compact.medicalAid.membershipNumber}` : '',
        compact.medicalAid.mainMemberName ? `Main member ${compact.medicalAid.mainMemberName}` : '',
        compact.medicalAid.mainMemberIdNumber ? `Main member ID ${compact.medicalAid.mainMemberIdNumber}` : '',
      ].filter(Boolean) : [],
      paymentReference: compact.paymentReference,
      outstanding: compact.outstanding,
      compactLines: compact.lines,
    },
  }
}
