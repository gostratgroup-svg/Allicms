import type { PdfDefinition } from './financePdf.ts'
import { formatInvoiceLineCode } from './icd10.ts'
import { medicalAidFromContext, resolvedPracticeNumber } from './invoiceDocument.ts'
import { formatClockDateTime } from './formatTime.ts'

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

function compactAddressLines(parts: string[], maxChars = 30) {
  const lines: string[] = []
  let current = ''
  parts.forEach((part) => {
    const next = current ? `${current}, ${part}` : part
    if (next.length > maxChars && current) {
      lines.push(current)
      current = part
    } else {
      current = next
    }
  })
  if (current) lines.push(current)
  return lines
}

export function formatInvoiceAddressLines(value: unknown) {
  const record = metadataRecord(value)
  const structured = [
    record.address_line_1 || record.line1 || record.street,
    record.address_line_2 || record.line2,
    [record.suburb, record.city].filter((entry) => typeof entry === 'string' && entry.trim()).join(', '),
    [record.province || record.region, record.postal_code || record.postcode]
      .filter((entry) => typeof entry === 'string' && entry.trim())
      .join(', '),
    record.country,
  ].filter((entry): entry is string => typeof entry === 'string' && Boolean(entry.trim()))
  if (structured.length) return compactAddressLines(structured, 28)
  const display = typeof record.display === 'string' ? record.display : formatInvoiceAddress(value)
  if (!display) return []
  return compactAddressLines(display.split(',').map((part) => part.trim()).filter(Boolean), 28)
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
  const practiceAddressLines = formatInvoiceAddressLines(snapshottedMainAddress).length
    ? formatInvoiceAddressLines(snapshottedMainAddress)
    : formatInvoiceAddressLines(issuer?.practice_address).length
      ? formatInvoiceAddressLines(issuer?.practice_address)
      : formatInvoiceAddressLines(issuer?.location_address)
  const practiceLocationName = metadataText(snapshottedMainLocation, 'name') || issuer?.location_name || ''
  const practiceEmail = metadataText(snapshottedMainLocation, 'email') || issuer?.practice_email || ''
  const practicePhone = metadataText(snapshottedMainLocation, 'phone') || issuer?.practice_phone || ''
  const billingAddress = formatInvoiceAddress(party?.billing_address)
  const billingAddressLines = formatInvoiceAddressLines(party?.billing_address)
  const practiceNumber = resolvedPracticeNumber(issuer)
  const medicalAid = medicalAidFromContext(party?.medical_aid_context)
  const paymentReference = issuer?.payment_reference_instruction?.trim()
    || issuer?.payment_instructions?.trim()
    || 'Use your SURNAME as reference'
  const invoiceToName = party?.responsible_party_name || party?.patient_full_name || 'Billing party not captured'

  return {
    title: 'Invoice',
    subtitle: practiceName,
    documentNumber: invoiceName,
    generatedAt: input.generatedAt || formatClockDateTime(new Date().toISOString()),
    sections: [
      {
        title: 'To',
        rows: [
          ['Invoice to', invoiceToName],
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
          ['Profession', issuer?.therapist_profession ?? 'Not set'],
          ['Practice number', practiceNumber || 'Not set'],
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
          line.procedure_name || line.description || 'Service',
          formatInvoicePdfMoney(line.unit_price, line.currency_code),
          String(line.quantity),
          formatInvoicePdfMoney(line.line_total, line.currency_code),
        ],
        notes: [
          line.procedure_name && line.description ? line.description : '',
          line.service_date ? formatInvoicePdfDate(line.service_date) : '',
          formatInvoiceLineCode(line.icd10_code, line.procedure_code),
        ].filter(Boolean),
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
        issuer?.therapist_name || '',
        issuer?.therapist_profession || '',
        practiceNumber ? `Practice number: ${practiceNumber}` : '',
        practiceLocationName,
        ...practiceAddressLines,
        practiceEmail,
        practicePhone,
        issuer?.practice_website ?? '',
        [
          issuer?.practice_registration_number ? `Registration: ${issuer.practice_registration_number}` : '',
          issuer?.practice_vat_number ? `VAT: ${issuer.practice_vat_number}` : '',
        ].filter(Boolean).join(' | '),
      ],
      recipientName: invoiceToName,
      recipientDetails: [
        ...billingAddressLines,
        party?.billing_email ?? '',
        party?.billing_phone ?? '',
      ],
      invoiceToLines: [
        ...billingAddressLines,
        party?.billing_email ?? '',
        party?.billing_phone ?? '',
      ],
      patientLines: [
        party?.patient_full_name || '',
        party?.patient_date_of_birth ? `DOB: ${formatInvoicePdfDate(party.patient_date_of_birth)}` : '',
        party?.patient_number ? `Patient no: ${party.patient_number}` : '',
      ],
      medicalAidLines: medicalAid ? [
        medicalAid.schemeAndPlan,
        medicalAid.membershipNumber ? `Membership ${medicalAid.membershipNumber}` : '',
        medicalAid.mainMemberName ? `Main member ${medicalAid.mainMemberName}` : '',
        medicalAid.mainMemberIdNumber ? `ID ${medicalAid.mainMemberIdNumber}` : '',
      ].filter(Boolean) : [],
      invoiceDate: formatInvoicePdfDate(input.invoice.invoice_date),
      dueDate: formatInvoicePdfDate(input.invoice.due_date),
      amountDue: formatInvoicePdfMoney(input.invoice.balance_due, input.invoice.currency_code),
      paymentDetails: [
        issuer?.bank_account_holder ? `Account holder: ${issuer.bank_account_holder}` : '',
        issuer?.bank_name ? `Bank: ${issuer.bank_name}` : '',
        issuer?.bank_account_number ? `Account number: ${issuer.bank_account_number}` : '',
        issuer?.bank_branch_code ? `Branch code: ${issuer.bank_branch_code}` : '',
        issuer?.bank_account_type ? `Account type: ${formatLabel(issuer.bank_account_type)}` : '',
        paymentReference,
      ],
      terms: issuer?.invoice_footer?.trim()
        || (issuer?.payment_instructions?.trim() && issuer.payment_instructions.trim() !== paymentReference
          ? issuer.payment_instructions.trim()
          : '')
        || 'Payment is due by the date shown above.',
      accentColour: metadataText(issuer?.branding, 'primary_colour') || '#2B9A9A',
      logoPosition: 'top_left',
    },
  }
}
