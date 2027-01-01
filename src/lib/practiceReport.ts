import { DEFAULT_PRACTICE_TIME_ZONE, formatDateInTimeZone } from './overview.ts'

export type DateRangePreset = 'this_month' | 'last_month' | 'last_3_months' | 'this_year' | 'custom'

export type ReportDateRange = {
  preset: DateRangePreset
  start: string
  end: string
  prevStart: string
  prevEnd: string
  label: string
  comparisonLabel: string
}

export type NamedAmount = {
  id?: string | null
  name: string
  amount: number
  quantity?: number
}

export type PaymentMethodTotal = {
  method: string
  amount: number
  count: number
}

export type TherapistLoad = {
  id?: string | null
  name: string
  bookings: number
  completed: number
  booked_hours: number
}

export type HeatmapCell = {
  dow: number
  hour: number
  count: number
}

export type SeriesPoint = {
  bucket_start: string
  invoiced?: number
  paid?: number
  bookings?: number
}

export type PracticeReportKpis = {
  revenue_invoiced: number
  revenue_invoiced_prev: number
  payments_received: number
  payments_received_prev: number
  outstanding: number
  bookings: number
  bookings_prev: number
  attendance_rate: number | null
  attendance_rate_prev: number | null
  new_patients: number
  new_patients_prev: number
}

export type PracticeReport = {
  currency_code: string
  time_zone: string
  bucket: 'day' | 'week' | 'month'
  kpis: PracticeReportKpis
  revenue_series: SeriesPoint[]
  bookings_series: SeriesPoint[]
  ageing: {
    days_0_30: number
    days_31_60: number
    days_61_90: number
    days_90_plus: number
  }
  revenue_by_service: NamedAmount[]
  revenue_by_therapist: NamedAmount[]
  payment_methods: PaymentMethodTotal[]
  bookings_by_status: {
    completed: number
    cancelled: number
    no_show: number
    scheduled: number
  }
  utilisation_by_therapist: TherapistLoad[]
  heatmap: HeatmapCell[]
  patient_mix: {
    new_patients: number
    returning_patients: number
  }
}

export type ReportInvoice = {
  id: string
  invoice_status: string
  payment_status: string
  total_amount: number
  balance_due: number
  due_date: string | null
  invoice_date: string
  issued_at: string | null
  therapist_profile_id: string | null
  practice_location_id: string | null
  currency_code: string
}

export type ReportInvoiceLine = {
  invoice_id: string
  procedure_name: string
  quantity: number
  line_total: number
}

export type ReportPayment = {
  amount: number
  payment_date: string
  payment_method: string
  payment_status: string
  therapist_profile_id: string | null
  practice_location_id: string | null
}

export type ReportBooking = {
  patient_id: string
  therapist_profile_id: string | null
  practice_location_id: string | null
  booking_status: string
  start_at: string | null
  duration_minutes: number | null
}

export type ReportLookups = {
  therapists: Array<{ id: string; display_name: string }>
  locations: Array<{ id: string; location_name: string }>
}

export type AggregateInput = {
  invoices: ReportInvoice[]
  invoiceLines: ReportInvoiceLine[]
  payments: ReportPayment[]
  bookings: ReportBooking[]
  lookups: ReportLookups
  range: ReportDateRange
  timeZone?: string | null
  therapistId?: string | null
  locationId?: string | null
  today?: string
}

const issuedInvoiceStatuses = ['confirmed', 'issued', 'awaiting_payment', 'partially_paid', 'paid', 'overdue', 'disputed', 'written_off']
const excludedInvoiceStatuses = ['draft', 'review_required', 'ready_to_confirm', 'cancelled', 'voided']
const excludedPaymentStatuses = ['reversed', 'failed', 'refunded']
const excludedBookingStatuses = ['draft', 'rescheduled']
const openBookingStatuses = ['scheduled', 'confirmed', 'checked_in', 'in_progress']

export const skippedPracticeReportMetrics = [
  'Therapist utilisation against contracted hours, because working hours and rosters are not modelled.',
  'Room or venue capacity, because rooms are stored only as optional labels.',
  'Clinical outcome scores and assessment change, which sit outside practice finance and bookings.',
  'Medical-aid claim success, because claims are not modelled as a separate workflow.',
]

export function getReportTimeZone(timeZone?: string | null) {
  return timeZone?.trim() || DEFAULT_PRACTICE_TIME_ZONE
}

export function todayInTimeZone(timeZone?: string | null, now = new Date()) {
  return formatDateInTimeZone(now, getReportTimeZone(timeZone))
}

function parseDateKey(dateKey: string) {
  const [year, month, day] = dateKey.split('-').map(Number)
  return { year, month, day }
}

function toDateKey(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function addDays(dateKey: string, days: number) {
  const { year, month, day } = parseDateKey(dateKey)
  const next = new Date(Date.UTC(year, month - 1, day + days))
  return toDateKey(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate())
}

function addMonths(dateKey: string, months: number) {
  const { year, month, day } = parseDateKey(dateKey)
  const next = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate()
  return toDateKey(next.getUTCFullYear(), next.getUTCMonth() + 1, Math.min(day, lastDay))
}

function startOfMonth(dateKey: string) {
  const { year, month } = parseDateKey(dateKey)
  return toDateKey(year, month, 1)
}

function endOfMonth(dateKey: string) {
  const { year, month } = parseDateKey(dateKey)
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return toDateKey(year, month, lastDay)
}

function startOfYear(dateKey: string) {
  return `${dateKey.slice(0, 4)}-01-01`
}

function endOfYear(dateKey: string) {
  return `${dateKey.slice(0, 4)}-12-31`
}

function daysBetween(start: string, end: string) {
  const startDate = Date.parse(`${start}T00:00:00Z`)
  const endDate = Date.parse(`${end}T00:00:00Z`)
  return Math.round((endDate - startDate) / 86_400_000)
}

function previousEqualRange(start: string, end: string) {
  const length = daysBetween(start, end) + 1
  const prevEnd = addDays(start, -1)
  return { prevStart: addDays(prevEnd, -(length - 1)), prevEnd }
}

export function resolveReportDateRange(
  preset: DateRangePreset,
  timeZone?: string | null,
  customStart?: string,
  customEnd?: string,
  now = new Date(),
): ReportDateRange {
  const today = todayInTimeZone(timeZone, now)

  if (preset === 'last_month') {
    const lastMonth = addMonths(startOfMonth(today), -1)
    const start = startOfMonth(lastMonth)
    const end = endOfMonth(lastMonth)
    const previous = previousEqualRange(start, end)
    return { preset, start, end, ...previous, label: 'Last month', comparisonLabel: 'Previous month' }
  }

  if (preset === 'last_3_months') {
    const start = startOfMonth(addMonths(today, -2))
    const end = endOfMonth(today)
    const prevEnd = addDays(start, -1)
    const prevStart = startOfMonth(addMonths(prevEnd, -2))
    return { preset, start, end, prevStart, prevEnd, label: 'Last 3 months', comparisonLabel: 'Previous 3 months' }
  }

  if (preset === 'this_year') {
    const start = startOfYear(today)
    const end = endOfYear(today)
    const prevStart = `${Number(today.slice(0, 4)) - 1}-01-01`
    const prevEnd = `${Number(today.slice(0, 4)) - 1}-12-31`
    return { preset, start, end, prevStart, prevEnd, label: 'This year', comparisonLabel: 'Previous year' }
  }

  if (preset === 'custom' && customStart && customEnd && customEnd >= customStart) {
    const previous = previousEqualRange(customStart, customEnd)
    return {
      preset,
      start: customStart,
      end: customEnd,
      ...previous,
      label: 'Custom range',
      comparisonLabel: 'Previous period',
    }
  }

  const start = startOfMonth(today)
  const end = endOfMonth(today)
  const previousMonth = addMonths(start, -1)
  return {
    preset: 'this_month',
    start,
    end,
    prevStart: startOfMonth(previousMonth),
    prevEnd: endOfMonth(previousMonth),
    label: 'This month',
    comparisonLabel: 'Last month',
  }
}

export function percentChange(current: number | null | undefined, previous: number | null | undefined) {
  if (current == null || previous == null) return null
  if (previous === 0) return current === 0 ? 0 : null
  return ((current - previous) / Math.abs(previous)) * 100
}

export function formatPercentChip(change: number | null) {
  if (change == null) return { label: 'n/a', tone: 'neutral' as const }
  const rounded = Math.round(change)
  if (rounded === 0) return { label: '0%', tone: 'neutral' as const }
  return {
    label: `${rounded > 0 ? '+' : ''}${rounded}%`,
    tone: rounded > 0 ? 'success' as const : 'danger' as const,
  }
}

export function formatReportMoney(value: number | null | undefined, currency = 'ZAR') {
  const amount = Number(value ?? 0)
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount)).replaceAll(',', ' ').replace('.', ',')
  const sign = amount < 0 ? '-' : ''
  if (currency === 'ZAR') return `${sign}R ${formatted}`
  return `${sign}${currency} ${formatted}`
}

export function formatReportNumber(value: number | null | undefined) {
  return new Intl.NumberFormat('en-ZA').format(Number(value ?? 0))
}

export function formatAttendance(value: number | null | undefined) {
  if (value == null) return '—'
  return `${value.toFixed(1)}%`
}

function invoiceIssuedOn(invoice: ReportInvoice, timeZone: string) {
  if (invoice.issued_at) return formatDateInTimeZone(new Date(invoice.issued_at), timeZone)
  return invoice.invoice_date
}

function isIssuedInvoice(invoice: ReportInvoice) {
  if (excludedInvoiceStatuses.includes(invoice.invoice_status)) return false
  return Boolean(invoice.issued_at) || issuedInvoiceStatuses.includes(invoice.invoice_status)
}

function isReceivableInvoice(invoice: ReportInvoice) {
  if (!isIssuedInvoice(invoice)) return false
  if (['paid', 'written_off'].includes(invoice.invoice_status)) return false
  if (invoice.payment_status === 'paid') return false
  return Number(invoice.balance_due ?? 0) > 0
}

function matchesScope(
  therapistId: string | null | undefined,
  locationId: string | null | undefined,
  filterTherapist?: string | null,
  filterLocation?: string | null,
) {
  if (filterTherapist && therapistId !== filterTherapist) return false
  if (filterLocation && locationId !== filterLocation) return false
  return true
}

function inRange(dateKey: string | null | undefined, start: string, end: string) {
  return Boolean(dateKey && dateKey >= start && dateKey <= end)
}

function bucketForRange(start: string, end: string): PracticeReport['bucket'] {
  const days = daysBetween(start, end)
  if (days <= 45) return 'day'
  if (days <= 180) return 'week'
  return 'month'
}

function bucketStart(dateKey: string, bucket: PracticeReport['bucket']) {
  if (bucket === 'day') return dateKey
  if (bucket === 'month') return startOfMonth(dateKey)
  const { year, month, day } = parseDateKey(dateKey)
  const utc = new Date(Date.UTC(year, month - 1, day))
  const weekday = utc.getUTCDay()
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday
  return addDays(dateKey, mondayOffset)
}

function localParts(iso: string, timeZone: string) {
  const date = new Date(iso)
  const dateKey = formatDateInTimeZone(date, timeZone)
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(date))
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(date)
  const dowMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return { dateKey, hour, dow: dowMap[weekday] ?? 0 }
}

function attendanceRate(bookings: ReportBooking[]) {
  const completed = bookings.filter((booking) => booking.booking_status === 'completed').length
  const noShow = bookings.filter((booking) => booking.booking_status === 'no_show').length
  const denominator = completed + noShow
  if (!denominator) return null
  return Math.round((completed / denominator) * 1000) / 10
}

function therapistName(lookups: ReportLookups, id: string | null) {
  return lookups.therapists.find((therapist) => therapist.id === id)?.display_name ?? 'Unassigned'
}

export function emptyPracticeReport(timeZone?: string | null): PracticeReport {
  return {
    currency_code: 'ZAR',
    time_zone: getReportTimeZone(timeZone),
    bucket: 'day',
    kpis: {
      revenue_invoiced: 0,
      revenue_invoiced_prev: 0,
      payments_received: 0,
      payments_received_prev: 0,
      outstanding: 0,
      bookings: 0,
      bookings_prev: 0,
      attendance_rate: null,
      attendance_rate_prev: null,
      new_patients: 0,
      new_patients_prev: 0,
    },
    revenue_series: [],
    bookings_series: [],
    ageing: { days_0_30: 0, days_31_60: 0, days_61_90: 0, days_90_plus: 0 },
    revenue_by_service: [],
    revenue_by_therapist: [],
    payment_methods: [],
    bookings_by_status: { completed: 0, cancelled: 0, no_show: 0, scheduled: 0 },
    utilisation_by_therapist: [],
    heatmap: [],
    patient_mix: { new_patients: 0, returning_patients: 0 },
  }
}

export function isPracticeReportEmpty(report: PracticeReport) {
  return (
    report.kpis.revenue_invoiced === 0
    && report.kpis.payments_received === 0
    && report.kpis.outstanding === 0
    && report.kpis.bookings === 0
    && report.kpis.new_patients === 0
  )
}

export function aggregatePracticeReport(input: AggregateInput): PracticeReport {
  const timeZone = getReportTimeZone(input.timeZone)
  const today = input.today ?? todayInTimeZone(timeZone)
  const bucket = bucketForRange(input.range.start, input.range.end)
  const invoices = input.invoices.filter((invoice) => (
    isIssuedInvoice(invoice)
    && matchesScope(invoice.therapist_profile_id, invoice.practice_location_id, input.therapistId, input.locationId)
  ))
  const payments = input.payments.filter((payment) => (
    !excludedPaymentStatuses.includes(payment.payment_status)
    && matchesScope(payment.therapist_profile_id, payment.practice_location_id, input.therapistId, input.locationId)
  ))
  const bookings = input.bookings.filter((booking) => (
    booking.start_at
    && !excludedBookingStatuses.includes(booking.booking_status)
    && matchesScope(booking.therapist_profile_id, booking.practice_location_id, input.therapistId, input.locationId)
  ))

  const periodInvoices = invoices.filter((invoice) => (
    invoice.invoice_status !== 'written_off'
    && inRange(invoiceIssuedOn(invoice, timeZone), input.range.start, input.range.end)
  ))
  const prevInvoices = invoices.filter((invoice) => (
    invoice.invoice_status !== 'written_off'
    && inRange(invoiceIssuedOn(invoice, timeZone), input.range.prevStart, input.range.prevEnd)
  ))
  const periodPayments = payments.filter((payment) => inRange(payment.payment_date, input.range.start, input.range.end))
  const prevPayments = payments.filter((payment) => inRange(payment.payment_date, input.range.prevStart, input.range.prevEnd))
  const periodBookings = bookings.filter((booking) => inRange(localParts(booking.start_at as string, timeZone).dateKey, input.range.start, input.range.end))
  const prevBookings = bookings.filter((booking) => inRange(localParts(booking.start_at as string, timeZone).dateKey, input.range.prevStart, input.range.prevEnd))

  const firstBookingByPatient = new Map<string, string>()
  input.bookings.forEach((booking) => {
    if (!booking.start_at || ['draft', 'cancelled', 'rescheduled'].includes(booking.booking_status)) return
    const dateKey = localParts(booking.start_at, timeZone).dateKey
    const current = firstBookingByPatient.get(booking.patient_id)
    if (!current || dateKey < current) firstBookingByPatient.set(booking.patient_id, dateKey)
  })

  const periodPatientIds = new Set(periodBookings.filter((booking) => booking.booking_status !== 'cancelled').map((booking) => booking.patient_id))
  const prevPatientIds = new Set(prevBookings.filter((booking) => booking.booking_status !== 'cancelled').map((booking) => booking.patient_id))
  const newPatients = [...periodPatientIds].filter((patientId) => inRange(firstBookingByPatient.get(patientId), input.range.start, input.range.end)).length
  const newPatientsPrev = [...prevPatientIds].filter((patientId) => inRange(firstBookingByPatient.get(patientId), input.range.prevStart, input.range.prevEnd)).length
  const returningPatients = [...periodPatientIds].filter((patientId) => {
    const firstOn = firstBookingByPatient.get(patientId)
    return Boolean(firstOn && firstOn < input.range.start)
  }).length

  const receivable = invoices.filter(isReceivableInvoice)
  const ageing = { days_0_30: 0, days_31_60: 0, days_61_90: 0, days_90_plus: 0 }
  receivable.forEach((invoice) => {
    const amount = Number(invoice.balance_due ?? 0)
    if (!invoice.due_date || invoice.due_date >= today) {
      ageing.days_0_30 += amount
      return
    }
    const overdueDays = daysBetween(invoice.due_date, today)
    if (overdueDays <= 30) ageing.days_0_30 += amount
    else if (overdueDays <= 60) ageing.days_31_60 += amount
    else if (overdueDays <= 90) ageing.days_61_90 += amount
    else ageing.days_90_plus += amount
  })

  const seriesMap = new Map<string, SeriesPoint>()
  const touchSeries = (dateKey: string) => {
    const key = bucketStart(dateKey, bucket)
    const current = seriesMap.get(key) ?? { bucket_start: key, invoiced: 0, paid: 0, bookings: 0 }
    seriesMap.set(key, current)
    return current
  }
  periodInvoices.forEach((invoice) => {
    const point = touchSeries(invoiceIssuedOn(invoice, timeZone))
    point.invoiced = (point.invoiced ?? 0) + Number(invoice.total_amount ?? 0)
  })
  periodPayments.forEach((payment) => {
    const point = touchSeries(payment.payment_date)
    point.paid = (point.paid ?? 0) + Number(payment.amount ?? 0)
  })
  periodBookings.forEach((booking) => {
    const point = touchSeries(localParts(booking.start_at as string, timeZone).dateKey)
    point.bookings = (point.bookings ?? 0) + 1
  })
  const series = [...seriesMap.values()].sort((left, right) => left.bucket_start.localeCompare(right.bucket_start))

  const periodInvoiceIds = new Set(periodInvoices.map((invoice) => invoice.id))
  const serviceMap = new Map<string, NamedAmount>()
  input.invoiceLines.forEach((line) => {
    if (!periodInvoiceIds.has(line.invoice_id)) return
    const name = line.procedure_name.trim() || 'Unnamed service'
    const current = serviceMap.get(name) ?? { name, amount: 0, quantity: 0 }
    current.amount += Number(line.line_total ?? 0)
    current.quantity = (current.quantity ?? 0) + Number(line.quantity ?? 0)
    serviceMap.set(name, current)
  })

  const therapistRevenue = new Map<string, NamedAmount>()
  periodInvoices.forEach((invoice) => {
    const key = invoice.therapist_profile_id ?? 'unassigned'
    const current = therapistRevenue.get(key) ?? {
      id: invoice.therapist_profile_id,
      name: therapistName(input.lookups, invoice.therapist_profile_id),
      amount: 0,
    }
    current.amount += Number(invoice.total_amount ?? 0)
    therapistRevenue.set(key, current)
  })

  const methodMap = new Map<string, PaymentMethodTotal>()
  periodPayments.forEach((payment) => {
    const current = methodMap.get(payment.payment_method) ?? { method: payment.payment_method, amount: 0, count: 0 }
    current.amount += Number(payment.amount ?? 0)
    current.count += 1
    methodMap.set(payment.payment_method, current)
  })

  const loadMap = new Map<string, TherapistLoad>()
  periodBookings.filter((booking) => booking.booking_status !== 'cancelled').forEach((booking) => {
    const key = booking.therapist_profile_id ?? 'unassigned'
    const current = loadMap.get(key) ?? {
      id: booking.therapist_profile_id,
      name: therapistName(input.lookups, booking.therapist_profile_id),
      bookings: 0,
      completed: 0,
      booked_hours: 0,
    }
    current.bookings += 1
    if (booking.booking_status === 'completed') current.completed += 1
    current.booked_hours += Number(booking.duration_minutes ?? 0) / 60
    loadMap.set(key, current)
  })

  const heatmapMap = new Map<string, HeatmapCell>()
  periodBookings.filter((booking) => booking.booking_status !== 'cancelled').forEach((booking) => {
    const parts = localParts(booking.start_at as string, timeZone)
    const key = `${parts.dow}-${parts.hour}`
    const current = heatmapMap.get(key) ?? { dow: parts.dow, hour: parts.hour, count: 0 }
    current.count += 1
    heatmapMap.set(key, current)
  })

  return {
    currency_code: periodInvoices[0]?.currency_code ?? invoices[0]?.currency_code ?? 'ZAR',
    time_zone: timeZone,
    bucket,
    kpis: {
      revenue_invoiced: periodInvoices.reduce((total, invoice) => total + Number(invoice.total_amount ?? 0), 0),
      revenue_invoiced_prev: prevInvoices.reduce((total, invoice) => total + Number(invoice.total_amount ?? 0), 0),
      payments_received: periodPayments.reduce((total, payment) => total + Number(payment.amount ?? 0), 0),
      payments_received_prev: prevPayments.reduce((total, payment) => total + Number(payment.amount ?? 0), 0),
      outstanding: receivable.reduce((total, invoice) => total + Number(invoice.balance_due ?? 0), 0),
      bookings: periodBookings.length,
      bookings_prev: prevBookings.length,
      attendance_rate: attendanceRate(periodBookings),
      attendance_rate_prev: attendanceRate(prevBookings),
      new_patients: newPatients,
      new_patients_prev: newPatientsPrev,
    },
    revenue_series: series.map((point) => ({ bucket_start: point.bucket_start, invoiced: point.invoiced ?? 0, paid: point.paid ?? 0 })),
    bookings_series: series.filter((point) => (point.bookings ?? 0) > 0).map((point) => ({ bucket_start: point.bucket_start, bookings: point.bookings ?? 0 })),
    ageing,
    revenue_by_service: [...serviceMap.values()].sort((left, right) => right.amount - left.amount).slice(0, 8),
    revenue_by_therapist: [...therapistRevenue.values()].sort((left, right) => right.amount - left.amount),
    payment_methods: [...methodMap.values()].sort((left, right) => right.amount - left.amount),
    bookings_by_status: {
      completed: periodBookings.filter((booking) => booking.booking_status === 'completed').length,
      cancelled: periodBookings.filter((booking) => booking.booking_status === 'cancelled').length,
      no_show: periodBookings.filter((booking) => booking.booking_status === 'no_show').length,
      scheduled: periodBookings.filter((booking) => openBookingStatuses.includes(booking.booking_status)).length,
    },
    utilisation_by_therapist: [...loadMap.values()]
      .map((row) => ({ ...row, booked_hours: Math.round(row.booked_hours * 10) / 10 }))
      .sort((left, right) => right.booked_hours - left.booked_hours || right.bookings - left.bookings),
    heatmap: [...heatmapMap.values()].sort((left, right) => left.dow - right.dow || left.hour - right.hour),
    patient_mix: { new_patients: newPatients, returning_patients: returningPatients },
  }
}

export function parsePracticeReport(value: unknown, timeZone?: string | null): PracticeReport {
  const fallback = emptyPracticeReport(timeZone)
  if (!value || typeof value !== 'object') return fallback
  const raw = value as Partial<PracticeReport>
  return {
    ...fallback,
    ...raw,
    kpis: { ...fallback.kpis, ...(raw.kpis ?? {}) },
    ageing: { ...fallback.ageing, ...(raw.ageing ?? {}) },
    bookings_by_status: { ...fallback.bookings_by_status, ...(raw.bookings_by_status ?? {}) },
    patient_mix: { ...fallback.patient_mix, ...(raw.patient_mix ?? {}) },
    revenue_series: raw.revenue_series ?? [],
    bookings_series: raw.bookings_series ?? [],
    revenue_by_service: raw.revenue_by_service ?? [],
    revenue_by_therapist: raw.revenue_by_therapist ?? [],
    payment_methods: raw.payment_methods ?? [],
    utilisation_by_therapist: raw.utilisation_by_therapist ?? [],
    heatmap: raw.heatmap ?? [],
  }
}

export function fictionalPracticeReport(): PracticeReport {
  return {
    currency_code: 'ZAR',
    time_zone: 'Africa/Johannesburg',
    bucket: 'day',
    kpis: {
      revenue_invoiced: 48650,
      revenue_invoiced_prev: 42100,
      payments_received: 39200,
      payments_received_prev: 36850,
      outstanding: 12480,
      bookings: 86,
      bookings_prev: 79,
      attendance_rate: 91.4,
      attendance_rate_prev: 88.2,
      new_patients: 11,
      new_patients_prev: 8,
    },
    revenue_series: [
      { bucket_start: '2027-01-02', invoiced: 4200, paid: 3100 },
      { bucket_start: '2027-01-05', invoiced: 5600, paid: 4800 },
      { bucket_start: '2027-01-08', invoiced: 3900, paid: 4200 },
      { bucket_start: '2027-01-12', invoiced: 7100, paid: 5400 },
      { bucket_start: '2027-01-15', invoiced: 6400, paid: 6100 },
      { bucket_start: '2027-01-19', invoiced: 5800, paid: 4900 },
      { bucket_start: '2027-01-22', invoiced: 7650, paid: 5200 },
      { bucket_start: '2027-01-26', invoiced: 8000, paid: 5500 },
    ],
    bookings_series: [
      { bucket_start: '2027-01-02', bookings: 8 },
      { bucket_start: '2027-01-05', bookings: 11 },
      { bucket_start: '2027-01-08', bookings: 9 },
      { bucket_start: '2027-01-12', bookings: 13 },
      { bucket_start: '2027-01-15', bookings: 12 },
      { bucket_start: '2027-01-19', bookings: 10 },
      { bucket_start: '2027-01-22', bookings: 12 },
      { bucket_start: '2027-01-26', bookings: 11 },
    ],
    ageing: { days_0_30: 6420, days_31_60: 3180, days_61_90: 1880, days_90_plus: 1000 },
    revenue_by_service: [
      { name: 'Follow-up session', amount: 18400, quantity: 32 },
      { name: 'Initial assessment', amount: 12600, quantity: 14 },
      { name: 'Group therapy', amount: 8750, quantity: 10 },
      { name: 'School visit', amount: 5400, quantity: 6 },
      { name: 'Parent feedback', amount: 3500, quantity: 7 },
    ],
    revenue_by_therapist: [
      { id: 't1', name: 'Amina Patel', amount: 19850 },
      { id: 't2', name: 'Leo Martins', amount: 16200 },
      { id: 't3', name: 'Chris Naidoo', amount: 12600 },
    ],
    payment_methods: [
      { method: 'eft', amount: 21400, count: 18 },
      { method: 'card', amount: 9800, count: 11 },
      { method: 'medical_aid', amount: 5400, count: 6 },
      { method: 'cash', amount: 2600, count: 4 },
    ],
    bookings_by_status: { completed: 64, cancelled: 9, no_show: 6, scheduled: 7 },
    utilisation_by_therapist: [
      { id: 't1', name: 'Amina Patel', bookings: 34, completed: 29, booked_hours: 28.5 },
      { id: 't2', name: 'Leo Martins', bookings: 28, completed: 22, booked_hours: 23 },
      { id: 't3', name: 'Chris Naidoo', bookings: 24, completed: 13, booked_hours: 19.5 },
    ],
    heatmap: [
      { dow: 1, hour: 8, count: 4 }, { dow: 1, hour: 9, count: 7 }, { dow: 1, hour: 10, count: 6 }, { dow: 1, hour: 14, count: 5 },
      { dow: 2, hour: 9, count: 8 }, { dow: 2, hour: 11, count: 5 }, { dow: 2, hour: 15, count: 6 },
      { dow: 3, hour: 8, count: 5 }, { dow: 3, hour: 10, count: 7 }, { dow: 3, hour: 13, count: 4 }, { dow: 3, hour: 16, count: 3 },
      { dow: 4, hour: 9, count: 6 }, { dow: 4, hour: 12, count: 4 }, { dow: 4, hour: 15, count: 5 },
      { dow: 5, hour: 8, count: 3 }, { dow: 5, hour: 10, count: 5 }, { dow: 5, hour: 11, count: 4 },
    ],
    patient_mix: { new_patients: 11, returning_patients: 27 },
  }
}

export const weekdayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
