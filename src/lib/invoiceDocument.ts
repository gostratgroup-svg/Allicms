import type { Json } from './database.types.ts'
import { formatInvoiceLineCode, parseIcd10Codes } from './icd10.ts'

type InvoicePdfInvoice = {
  invoice_number: string | null
  draft_reference?: string | null
  invoice_date: string
  due_date: string | null
  invoice_status?: string
  payment_status?: string
  currency_code: string
  subtotal_amount: number | string
  tax_total: number | string
  total_amount: number | string
  amount_paid?: number | string
  balance_due: number | string
  vat_registered?: boolean
}

type InvoicePdfLine = {
  procedure_name: string
  procedure_code: string | null
  description: string | null
  service_date?: string | null
  quantity: number | string
  unit_price: number | string
  tax_amount?: number | string | null
  line_total: number | string
  currency_code: string
  icd10_code: string | null
  line_type?: string | null
}

type InvoicePdfIssuer = {
  practice_trading_name: string | null
  practice_legal_name: string | null
  practice_email: string | null
  practice_phone: string | null
  practice_website: string | null
  practice_registration_number?: string | null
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

type InvoicePdfParty = {
  responsible_party_name: string | null
  patient_full_name: string
  billing_email: string | null
  billing_phone: string | null
  billing_address: unknown
  patient_number?: string | null
  patient_date_of_birth: string | null
  patient_icd10_code?: string | null
  medical_aid_context?: unknown
}

function invoiceDisplayName(invoice: Pick<InvoicePdfInvoice, 'invoice_number' | 'draft_reference'>) {
  return invoice.invoice_number || invoice.draft_reference || 'Invoice'
}

function formatInvoicePdfDate(value: string | null | undefined) {
  if (!value) return 'Not set'
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00.000Z` : value
  const parsed = new Date(dateOnly)
  if (Number.isNaN(parsed.getTime())) return 'Not set'
  return new Intl.DateTimeFormat('en-ZA', { year: 'numeric', month: 'short', day: '2-digit' }).format(parsed)
}

function formatInvoicePdfMoney(value: number | string | null | undefined, currency = 'ZAR') {
  const numeric = typeof value === 'number' ? value : Number(value ?? 0)
  try {
    return new Intl.NumberFormat('en-ZA', { style: 'currency', currency }).format(Number.isFinite(numeric) ? numeric : 0)
  } catch {
    return `R ${(Number.isFinite(numeric) ? numeric : 0).toFixed(2)}`
  }
}

function formatInvoiceAddress(value: unknown) {
  const record = metadataRecord(value)
  if (typeof record.display === 'string') return record.display
  return Object.values(record)
    .filter((entry): entry is string => typeof entry === 'string' && Boolean(entry.trim()))
    .join(', ')
}

export type InvoiceMedicalAid = {
  hasMedicalAid: boolean
  schemeAndPlan: string
  membershipNumber: string
  mainMemberName: string
  mainMemberIdNumber: string
}

export type CompactInvoiceLine = {
  id?: string
  code: string
  item: string
  type: string
  unitPrice: string
  quantity: string
  tax: string
  amount: string
}

export type CompactInvoiceModel = {
  invoiceTitle: string
  invoiceNumber: string
  invoiceDate: string
  dueDate: string
  practiceName: string
  practiceNumber: string
  practitionerName: string
  practitionerProfession: string
  practiceLines: string[]
  invoiceToName: string
  invoiceToLines: string[]
  patientName: string
  patientDob: string
  medicalAid: InvoiceMedicalAid | null
  lines: CompactInvoiceLine[]
  subtotal: string
  taxLabel: string
  tax: string
  total: string
  outstanding: string
  bankingLines: string[]
  paymentReference: string
  notes: string
  accentColour: string
  logoUrl: string
  showAlliDeskFooter: boolean
}

function metadataRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

function metadataText(value: unknown, key: string) {
  const record = metadataRecord(value)
  return typeof record[key] === 'string' ? record[key] : ''
}

function jsonText(value: Json | unknown, key: string) {
  const record = metadataRecord(value)
  return typeof record[key] === 'string' ? record[key] : ''
}

export function medicalAidFromContext(value: unknown): InvoiceMedicalAid | null {
  const record = metadataRecord(value)
  const hasMedicalAid = record.has_medical_aid === true
    || Boolean(jsonText(record, 'scheme') || jsonText(record, 'medical_aid_name') || jsonText(record, 'member_number') || jsonText(record, 'membership_number'))
  if (!hasMedicalAid) return null
  const scheme = jsonText(record, 'scheme') || jsonText(record, 'medical_aid_name')
  const plan = jsonText(record, 'plan') || jsonText(record, 'medical_aid_plan')
  return {
    hasMedicalAid: true,
    schemeAndPlan: [scheme, plan].filter(Boolean).join(' '),
    membershipNumber: jsonText(record, 'membership_number') || jsonText(record, 'member_number') || jsonText(record, 'medical_aid_number'),
    mainMemberName: jsonText(record, 'main_member_name'),
    mainMemberIdNumber: jsonText(record, 'main_member_id_number'),
  }
}

export function resolvedPracticeNumber(issuer: InvoicePdfIssuer | null) {
  if (!issuer) return ''
  return issuer.practice_number?.trim()
    || issuer.therapist_practice_number?.trim()
    || metadataText(issuer.snapshot, 'practice_number')
    || ''
}

export function buildCompactInvoiceModel(input: {
  invoice: InvoicePdfInvoice
  issuer: InvoicePdfIssuer | null
  party: InvoicePdfParty | null
  lines: InvoicePdfLine[]
  logoUrl?: string
  showAlliDeskFooter?: boolean
}): CompactInvoiceModel {
  const invoice = input.invoice
  const issuer = input.issuer
  const party = input.party
  const invoiceNumber = invoiceDisplayName(invoice)
  const vatRegistered = Boolean(invoice.vat_registered)
  const snapshottedMainLocation = metadataRecord(issuer?.snapshot).main_location
  const snapshottedMainAddress = metadataRecord(snapshottedMainLocation).address
  const practiceName = issuer?.practice_trading_name
    || issuer?.practice_legal_name
    || metadataText(issuer?.branding, 'patient_facing_display_name')
    || 'Practice'
  const practiceAddress = formatInvoiceAddress(snapshottedMainAddress)
    || formatInvoiceAddress(issuer?.practice_address)
    || formatInvoiceAddress(issuer?.location_address)
  const practiceNumber = resolvedPracticeNumber(issuer)
  const medicalAid = medicalAidFromContext(party?.medical_aid_context)
  const paymentReference = issuer?.payment_reference_instruction?.trim()
    || issuer?.payment_instructions?.trim()
    || 'Use your SURNAME as reference'
  const notes = [
    issuer?.invoice_footer?.trim(),
    party && metadataText(party as unknown as Record<string, unknown>, 'invoice_notes'),
  ].filter(Boolean).join(' ')
    || issuer?.invoice_footer
    || ''

  return {
    invoiceTitle: vatRegistered ? 'Tax Invoice' : 'Invoice',
    invoiceNumber,
    invoiceDate: formatInvoicePdfDate(invoice.invoice_date),
    dueDate: formatInvoicePdfDate(invoice.due_date),
    practiceName,
    practiceNumber,
    practitionerName: issuer?.therapist_name?.trim() || '',
    practitionerProfession: issuer?.therapist_profession?.trim() || '',
    practiceLines: [
      practiceAddress,
      metadataText(snapshottedMainLocation, 'phone') || issuer?.practice_phone || '',
      issuer?.practice_website || '',
      issuer?.practice_email || '',
      issuer?.practice_vat_number ? `VAT ${issuer.practice_vat_number}` : '',
    ].filter(Boolean),
    invoiceToName: party?.responsible_party_name || party?.patient_full_name || 'Billing party',
    invoiceToLines: [
      formatInvoiceAddress(party?.billing_address),
      party?.billing_email || '',
      party?.billing_phone || '',
    ].filter(Boolean),
    patientName: party?.patient_full_name || '',
    patientDob: party?.patient_date_of_birth ? formatInvoicePdfDate(party.patient_date_of_birth) : '',
    medicalAid,
    lines: input.lines.map((line) => ({
      code: formatInvoiceLineCode(line.icd10_code, line.procedure_code),
      item: line.procedure_name || line.description || 'Service',
      type: line.line_type === 'product' ? 'Product' : 'Service',
      unitPrice: formatInvoicePdfMoney(line.unit_price, line.currency_code || invoice.currency_code),
      quantity: String(line.quantity),
      tax: formatInvoicePdfMoney(line.tax_amount ?? 0, line.currency_code || invoice.currency_code),
      amount: formatInvoicePdfMoney(line.line_total, line.currency_code || invoice.currency_code),
    })),
    subtotal: formatInvoicePdfMoney(invoice.subtotal_amount, invoice.currency_code),
    taxLabel: vatRegistered ? 'VAT' : 'Tax',
    tax: formatInvoicePdfMoney(invoice.tax_total, invoice.currency_code),
    total: formatInvoicePdfMoney(invoice.total_amount, invoice.currency_code),
    outstanding: formatInvoicePdfMoney(invoice.balance_due, invoice.currency_code),
    bankingLines: [
      issuer?.bank_account_holder ? `Account name: ${issuer.bank_account_holder}` : '',
      issuer?.bank_name ? `Bank: ${issuer.bank_name}` : '',
      issuer?.bank_account_type ? `Account type: ${issuer.bank_account_type.replaceAll('_', ' ')}` : '',
      issuer?.bank_account_number ? `Account number: ${issuer.bank_account_number}` : '',
      issuer?.bank_branch_code ? `Branch code: ${issuer.bank_branch_code}` : '',
    ].filter(Boolean),
    paymentReference,
    notes: notes || issuer?.invoice_footer || '',
    accentColour: metadataText(issuer?.branding, 'primary_colour') || '#221672',
    logoUrl: input.logoUrl || metadataText(issuer?.branding, 'logo_url'),
    showAlliDeskFooter: input.showAlliDeskFooter !== false,
  }
}

export function invoiceLineIcd10List(value: string | null | undefined) {
  return parseIcd10Codes(value)
}
