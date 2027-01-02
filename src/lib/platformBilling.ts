import type { PdfDefinition } from './financePdf.ts'

export type PlatformPlanCode = 'paid' | 'free'

export type PlatformBillingSettings = {
  base_price_monthly: number
  additional_user_price: number
  currency_code: string
  invoice_prefix: string
  next_invoice_number: number
  payment_terms_days: number
  vat_enabled: boolean
  vat_rate: number
  company_name: string
  company_registration_number: string
  company_vat_number: string
  company_email: string
  company_phone: string
  company_address: string
  bank_account_holder: string
  bank_name: string
  bank_account_number: string
  bank_branch_code: string
  bank_account_type: string
  paystack_enabled: boolean
}

export type PlatformInvoiceLine = {
  description: string
  detail?: string
  quantity: number
  unit_price: number
  line_total: number
}

export type PlatformInvoiceStatus = 'draft' | 'sent' | 'paid' | 'overdue'

export type PlatformInvoice = {
  id: string
  tenant_id: string
  practice_name: string
  invoice_number: string | null
  invoice_status: PlatformInvoiceStatus
  usage_year: number
  usage_month: number
  usage_month_label: string
  invoice_date: string
  due_date: string
  billable_user_count: number
  additional_user_count: number
  base_price: number
  additional_user_price: number
  subtotal_amount: number
  vat_enabled: boolean
  vat_rate: number
  vat_amount: number
  total_amount: number
  currency_code: string
  payment_reference: string
  payment_provider: 'eft' | 'paystack' | null
  provider_reference: string | null
  provider_status: string | null
  paid_at: string | null
  paid_method: string | null
  sent_at: string | null
  recipient_email: string | null
  recipient_name: string | null
  line_items: PlatformInvoiceLine[]
  issuer_snapshot: Partial<PlatformBillingSettings>
}

export type PracticePlanCost = {
  plan_code: PlatformPlanCode
  plan_name: string
  active_user_count: number
  pending_invite_count?: number
  billable_user_count?: number
  additional_user_count: number
  base_price_monthly: number
  additional_user_price: number
  monthly_cost: number
  currency_code: string
}

export const defaultPlatformBillingSettings: PlatformBillingSettings = {
  base_price_monthly: 499,
  additional_user_price: 199,
  currency_code: 'ZAR',
  invoice_prefix: 'AD-',
  next_invoice_number: 1,
  payment_terms_days: 7,
  vat_enabled: false,
  vat_rate: 15,
  company_name: '',
  company_registration_number: '',
  company_vat_number: '',
  company_email: '',
  company_phone: '',
  company_address: '',
  bank_account_holder: '',
  bank_name: '',
  bank_account_number: '',
  bank_branch_code: '',
  bank_account_type: '',
  paystack_enabled: false,
}

export const platformPlanOptions = [
  { value: 'paid', label: 'AlliDesk' },
  { value: 'free', label: 'Free' },
] as const

export function canonicalPlanCode(planCode: string | null | undefined): PlatformPlanCode {
  return planCode === 'free' ? 'free' : 'paid'
}

export function readPlatformBillingSettings(value: unknown): PlatformBillingSettings {
  const record = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
  const numberOr = (key: keyof PlatformBillingSettings, fallback: number) => {
    const raw = record[key]
    const numeric = typeof raw === 'number' ? raw : Number(raw)
    return Number.isFinite(numeric) ? numeric : fallback
  }
  const textOr = (key: keyof PlatformBillingSettings, fallback = '') => (
    typeof record[key] === 'string' ? record[key] as string : fallback
  )
  return {
    ...defaultPlatformBillingSettings,
    base_price_monthly: numberOr('base_price_monthly', 499),
    additional_user_price: numberOr('additional_user_price', 199),
    next_invoice_number: numberOr('next_invoice_number', 1),
    payment_terms_days: numberOr('payment_terms_days', 7),
    vat_enabled: record.vat_enabled === true,
    vat_rate: numberOr('vat_rate', 15),
    invoice_prefix: textOr('invoice_prefix', 'AD-') || 'AD-',
    company_name: textOr('company_name'),
    company_registration_number: textOr('company_registration_number'),
    company_vat_number: textOr('company_vat_number'),
    company_email: textOr('company_email'),
    company_phone: textOr('company_phone'),
    company_address: textOr('company_address'),
    bank_account_holder: textOr('bank_account_holder'),
    bank_name: textOr('bank_name'),
    bank_account_number: textOr('bank_account_number'),
    bank_branch_code: textOr('bank_branch_code'),
    bank_account_type: textOr('bank_account_type'),
    paystack_enabled: record.paystack_enabled === true,
  }
}

export function monthlyPlatformCost(input: {
  planCode: string | null | undefined
  activeUserCount: number
  basePrice?: number
  additionalUserPrice?: number
}) {
  if (canonicalPlanCode(input.planCode) === 'free') return 0
  const users = Math.max(input.activeUserCount, 1)
  const extra = Math.max(users - 1, 0)
  return (input.basePrice ?? 499) + extra * (input.additionalUserPrice ?? 199)
}

export function formatPlatformMoney(value: number, currency = 'ZAR') {
  try {
    return new Intl.NumberFormat('en-ZA', {
      style: 'currency',
      currency,
      maximumFractionDigits: Number.isInteger(value) ? 0 : 2,
    }).format(value)
  } catch {
    return `R ${value.toFixed(2)}`
  }
}

export function formatPlanCostSummary(cost: Pick<PracticePlanCost, 'plan_code' | 'active_user_count' | 'monthly_cost' | 'base_price_monthly' | 'additional_user_price'>) {
  if (canonicalPlanCode(cost.plan_code) === 'free') {
    return `Free · ${cost.active_user_count} active user${cost.active_user_count === 1 ? '' : 's'} · ${formatPlatformMoney(0)}`
  }
  const extra = Math.max(cost.active_user_count - 1, 0)
  const extraLabel = extra === 0 ? '1 user' : `1 user + ${extra} extra`
  return `${extraLabel} · ${formatPlatformMoney(cost.monthly_cost)} / month`
}

export function previousUsageMonth(today = new Date()) {
  const local = new Date(today.toLocaleString('en-US', { timeZone: 'Africa/Johannesburg' }))
  const year = local.getMonth() === 0 ? local.getFullYear() - 1 : local.getFullYear()
  const month = local.getMonth() === 0 ? 12 : local.getMonth()
  return { year, month }
}

export function usageMonthLabel(year: number, month: number) {
  return new Intl.DateTimeFormat('en-ZA', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, 1)))
}

export function invoiceDateForUsageMonth(year: number, month: number) {
  const nextMonth = month === 12 ? 1 : month + 1
  const nextYear = month === 12 ? year + 1 : year
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`
}

export function displayInvoiceStatus(invoice: Pick<PlatformInvoice, 'invoice_status' | 'due_date'>, today = new Date()) {
  if (invoice.invoice_status === 'paid' || invoice.invoice_status === 'draft') return invoice.invoice_status
  const due = invoice.due_date
  const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Johannesburg' }).format(today)
  if (due < todayKey) return 'overdue'
  return invoice.invoice_status === 'overdue' ? 'overdue' : 'sent'
}

export function invoiceStatusLabel(status: PlatformInvoiceStatus) {
  if (status === 'draft') return 'Draft'
  if (status === 'sent') return 'Sent'
  if (status === 'paid') return 'Paid'
  return 'Overdue'
}

export function invoiceStatusTone(status: PlatformInvoiceStatus): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (status === 'paid') return 'success'
  if (status === 'overdue') return 'danger'
  if (status === 'sent') return 'info'
  return 'warning'
}

export function placeholderOrValue(value: string | null | undefined, placeholder: string) {
  const trimmed = value?.trim() ?? ''
  return trimmed || placeholder
}

export function buildPlatformInvoicePdfDefinition(invoice: PlatformInvoice, settings?: Partial<PlatformBillingSettings>): PdfDefinition {
  const issuer = { ...defaultPlatformBillingSettings, ...settings, ...invoice.issuer_snapshot }
  const invoiceName = invoice.invoice_number || 'Draft'
  const companyName = placeholderOrValue(issuer.company_name, 'AlliDesk company name')
  const paymentReference = invoice.payment_reference || invoice.invoice_number || invoice.practice_name
  const lines = invoice.line_items?.length
    ? invoice.line_items
    : [
      {
        description: `AlliDesk subscription, ${invoice.usage_month_label}`,
        detail: 'Platform fee for 1 user',
        quantity: 1,
        unit_price: invoice.base_price,
        line_total: invoice.base_price,
      },
      ...(invoice.additional_user_count > 0 ? [{
        description: `Additional users x ${invoice.additional_user_count} at ${formatPlatformMoney(invoice.additional_user_price)}`,
        detail: `Highest active user count in ${invoice.usage_month_label}`,
        quantity: invoice.additional_user_count,
        unit_price: invoice.additional_user_price,
        line_total: invoice.additional_user_count * invoice.additional_user_price,
      }] : []),
    ]

  return {
    title: 'Invoice',
    subtitle: companyName,
    documentNumber: invoiceName,
    generatedAt: invoice.invoice_date,
    sections: [],
    table: {
      headers: ['Item description', 'Unit price', 'Qty', 'Total'],
      rows: lines.map((line) => ({
        columns: [
          [line.description, line.detail].filter(Boolean).join(' - '),
          formatPlatformMoney(Number(line.unit_price), invoice.currency_code),
          String(line.quantity),
          formatPlatformMoney(Number(line.line_total), invoice.currency_code),
        ],
      })),
    },
    totals: [
      ['Subtotal', formatPlatformMoney(Number(invoice.subtotal_amount), invoice.currency_code)],
      ...(invoice.vat_enabled ? [['VAT', formatPlatformMoney(Number(invoice.vat_amount), invoice.currency_code)] as [string, string]] : []),
      ['Total', formatPlatformMoney(Number(invoice.total_amount), invoice.currency_code)],
    ],
    footer: `Payable within the terms shown. Use reference ${paymentReference}.`,
    invoiceLayout: {
      practiceName: companyName,
      practiceDetails: [
        placeholderOrValue(issuer.company_address, 'Company address to be added'),
        placeholderOrValue(issuer.company_email, 'Company email to be added'),
        placeholderOrValue(issuer.company_phone, 'Company phone to be added'),
        issuer.company_registration_number ? `Registration: ${issuer.company_registration_number}` : 'Registration number to be added',
        issuer.vat_enabled && issuer.company_vat_number ? `VAT: ${issuer.company_vat_number}` : '',
      ],
      recipientName: invoice.practice_name,
      recipientDetails: [
        invoice.recipient_name || '',
        invoice.recipient_email || '',
        `Month of use: ${invoice.usage_month_label}`,
      ],
      invoiceDate: invoice.invoice_date,
      dueDate: invoice.due_date,
      amountDue: formatPlatformMoney(Number(invoice.total_amount), invoice.currency_code),
      paymentDetails: [
        `Account holder: ${placeholderOrValue(issuer.bank_account_holder, 'To be added')}`,
        `Bank: ${placeholderOrValue(issuer.bank_name, 'To be added')}`,
        `Account number: ${placeholderOrValue(issuer.bank_account_number, 'To be added')}`,
        `Branch code: ${placeholderOrValue(issuer.bank_branch_code, 'To be added')}`,
        `Reference: ${paymentReference}`,
        issuer.paystack_enabled ? 'Online payment: Paystack, when connected' : 'Payment: EFT',
      ],
      terms: `Payable within ${issuer.payment_terms_days || 7} days. AlliDesk invoices are issued monthly in arrears for the month of use.`,
      accentColour: '#221672',
      logoPosition: 'top_left',
      documentLabel: 'AlliDesk invoice',
      supportFooter: false,
    },
  }
}

export function platformInvoiceFilename(invoice: Pick<PlatformInvoice, 'invoice_number' | 'practice_name' | 'usage_month_label'>) {
  const base = invoice.invoice_number || `${invoice.practice_name}-${invoice.usage_month_label}`
  return `${base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'allidesk-invoice'}.pdf`
}
