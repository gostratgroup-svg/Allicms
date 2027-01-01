import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useAuth } from '../auth/AuthContext'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge, Tabs } from '../components/ui'
import { formatLabel } from '../lib/overview'
import {
  emptyPracticeReport,
  fictionalPracticeReport,
  formatAttendance,
  formatPercentChip,
  formatReportMoney,
  formatReportNumber,
  getReportTimeZone,
  isPracticeReportEmpty,
  percentChange,
  resolveReportDateRange,
  skippedPracticeReportMetrics,
  weekdayLabels,
  type DateRangePreset,
  type PracticeReport,
} from '../lib/practiceReport'
import { loadPracticeReport, loadPracticeReportLookups } from '../lib/practiceReportClient'
import { isSupabaseConfigured } from '../lib/supabase'

type ReportTab = 'overview' | 'finance' | 'bookings'

const reportTabs: Array<{ id: ReportTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'finance', label: 'Finance' },
  { id: 'bookings', label: 'Bookings' },
]

const presetOptions: Array<{ id: DateRangePreset; label: string }> = [
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'last_3_months', label: 'Last 3 months' },
  { id: 'this_year', label: 'This year' },
  { id: 'custom', label: 'Custom' },
]

function formatBucketLabel(value: unknown) {
  const date = new Date(`${String(value ?? '')}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return String(value ?? '')
  return date.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })
}

function ChangeChip({ current, previous }: { current: number | null; previous: number | null }) {
  const chip = formatPercentChip(percentChange(current, previous))
  return <StatusBadge tone={chip.tone}>{chip.label}</StatusBadge>
}

function CompactEmpty({ title, description }: { title: string; description: string }) {
  return (
    <div className="practice-report-empty">
      <strong>{title}</strong>
      <span>{description}</span>
    </div>
  )
}

export function PracticeReportPage() {
  const { activeTenant, identityLoading } = useAuth()
  const [searchParams] = useSearchParams()
  const fixtureMode = import.meta.env.DEV ? searchParams.get('fixture') : null
  const timeZone = getReportTimeZone(activeTenant?.time_zone)
  const [preset, setPreset] = useState<DateRangePreset>('this_month')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [therapistId, setTherapistId] = useState('')
  const [locationId, setLocationId] = useState('')
  const [tab, setTab] = useState<ReportTab>('overview')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [report, setReport] = useState<PracticeReport>(() => emptyPracticeReport(timeZone))
  const [therapists, setTherapists] = useState<Array<{ id: string; display_name: string }>>([])
  const [locations, setLocations] = useState<Array<{ id: string; location_name: string }>>([])

  const range = useMemo(
    () => resolveReportDateRange(preset, timeZone, customStart, customEnd),
    [customEnd, customStart, preset, timeZone],
  )

  const loadReport = useCallback(async () => {
    if (fixtureMode === '1') {
      setReport(fictionalPracticeReport())
      setTherapists([
        { id: 't1', display_name: 'Amina Patel' },
        { id: 't2', display_name: 'Leo Martins' },
        { id: 't3', display_name: 'Chris Naidoo' },
      ])
      setLocations([{ id: 'loc-1', location_name: 'Gardens rooms' }, { id: 'loc-2', location_name: 'School hall' }])
      setLoading(false)
      setLoadError('')
      return
    }

    if (fixtureMode === 'empty') {
      setReport(emptyPracticeReport(timeZone))
      setTherapists([])
      setLocations([])
      setLoading(false)
      setLoadError('')
      return
    }

    if (!activeTenant?.id) {
      setReport(emptyPracticeReport(timeZone))
      setLoading(false)
      setLoadError(isSupabaseConfigured ? '' : 'Supabase is not configured for this workspace yet.')
      return
    }

    setLoading(true)
    setLoadError('')
    try {
      const [nextReport, lookups] = await Promise.all([
        loadPracticeReport({
          tenantId: activeTenant.id,
          range,
          timeZone,
          therapistId: therapistId || undefined,
          locationId: locationId || undefined,
        }),
        loadPracticeReportLookups(activeTenant.id),
      ])
      setReport(nextReport)
      setTherapists(lookups.therapists)
      setLocations(lookups.locations)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Practice report could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [activeTenant?.id, fixtureMode, locationId, range, therapistId, timeZone])

  useEffect(() => {
    if (identityLoading) return
    void loadReport()
  }, [identityLoading, loadReport])

  useEffect(() => {
    const requestedTab = searchParams.get('tab')
    if (requestedTab === 'finance' || requestedTab === 'bookings' || requestedTab === 'overview') {
      setTab(requestedTab)
    }
  }, [searchParams])

  if (identityLoading || loading) {
    return <LoadingState title="Loading practice report" description="Preparing revenue, bookings and performance totals." />
  }

  if (!activeTenant && !fixtureMode) {
    return <ErrorState title="Workspace unavailable" description="Select a practice workspace to open the practice report." />
  }

  if (loadError) {
    return (
      <ErrorState
        title="Practice report unavailable"
        description={loadError}
        actions={<Button variant="secondary" onClick={() => void loadReport()}>Try again</Button>}
      />
    )
  }

  const empty = isPracticeReportEmpty(report)
  const currency = report.currency_code || 'ZAR'

  return (
    <div className="practice-report">
      <div className="practice-report-toolbar">
        <Tabs items={reportTabs} value={tab} onChange={setTab} label="Practice report sections" />
        <div className="practice-report-filters">
          <label>
            <span>Period</span>
            <select value={preset} onChange={(event) => setPreset(event.target.value as DateRangePreset)}>
              {presetOptions.map((option) => (
                <option value={option.id} key={option.id}>{option.label}</option>
              ))}
            </select>
          </label>
          {preset === 'custom' && (
            <>
              <label>
                <span>From</span>
                <input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
              </label>
              <label>
                <span>To</span>
                <input type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} />
              </label>
            </>
          )}
          {therapists.length > 0 && (
            <label>
              <span>Therapist</span>
              <select value={therapistId} onChange={(event) => setTherapistId(event.target.value)}>
                <option value="">All therapists</option>
                {therapists.map((therapist) => (
                  <option value={therapist.id} key={therapist.id}>{therapist.display_name}</option>
                ))}
              </select>
            </label>
          )}
          {locations.length > 0 && (
            <label>
              <span>Location</span>
              <select value={locationId} onChange={(event) => setLocationId(event.target.value)}>
                <option value="">All locations</option>
                {locations.map((location) => (
                  <option value={location.id} key={location.id}>{location.location_name}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      <p className="practice-report-range">
        {range.label}: {range.start} to {range.end}
        {' · '}
        compared with {range.comparisonLabel.toLowerCase()} ({range.prevStart} to {range.prevEnd})
        {' · '}
        {timeZone.replace('_', ' ')}
      </p>

      {empty ? (
        <CompactEmpty
          title="No practice activity in this period"
          description="When invoices, payments or bookings are recorded, this report will show revenue, attendance and booking patterns for the practice."
        />
      ) : (
        <>
          {tab === 'overview' && <OverviewTab report={report} currency={currency} />}
          {tab === 'finance' && <FinanceTab report={report} currency={currency} />}
          {tab === 'bookings' && <BookingsTab report={report} />}
        </>
      )}

      <p className="practice-report-footnote">
        Figures are practice totals only. {skippedPracticeReportMetrics[0]}
      </p>
    </div>
  )
}

function OverviewTab({ report, currency }: { report: PracticeReport; currency: string }) {
  return (
    <div className="practice-report-stack">
      <section className="practice-report-kpis" aria-label="Practice totals">
        <KpiTile label="Revenue invoiced" value={formatReportMoney(report.kpis.revenue_invoiced, currency)} current={report.kpis.revenue_invoiced} previous={report.kpis.revenue_invoiced_prev} />
        <KpiTile label="Payments received" value={formatReportMoney(report.kpis.payments_received, currency)} current={report.kpis.payments_received} previous={report.kpis.payments_received_prev} />
        <KpiTile label="Outstanding" value={formatReportMoney(report.kpis.outstanding, currency)} hint="Current unpaid balance" />
        <KpiTile label="Bookings" value={formatReportNumber(report.kpis.bookings)} current={report.kpis.bookings} previous={report.kpis.bookings_prev} />
        <KpiTile label="Attendance rate" value={formatAttendance(report.kpis.attendance_rate)} current={report.kpis.attendance_rate} previous={report.kpis.attendance_rate_prev} hint="Completed vs no-shows" />
        <KpiTile label="New patients" value={formatReportNumber(report.kpis.new_patients)} current={report.kpis.new_patients} previous={report.kpis.new_patients_prev} />
      </section>

      <div className="practice-report-charts">
        <Card className="practice-report-panel">
          <header>
            <span>Revenue</span>
            <h3>Invoiced over time</h3>
          </header>
          {report.revenue_series.length ? (
            <div className="practice-report-chart">
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={report.revenue_series}>
                <CartesianGrid stroke="#dedff0" vertical={false} />
                <XAxis dataKey="bucket_start" tickFormatter={formatBucketLabel} tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} width={56} />
                <Tooltip formatter={(value) => formatReportMoney(Number(value ?? 0), currency)} labelFormatter={formatBucketLabel} />
                <Line type="monotone" dataKey="invoiced" name="Invoiced" stroke="#221672" strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
            </div>
          ) : (
            <CompactEmpty title="No invoiced revenue yet" description="Issued invoices in this period will draw the revenue line." />
          )}
        </Card>
        <Card className="practice-report-panel">
          <header>
            <span>Bookings</span>
            <h3>Appointments over time</h3>
          </header>
          {report.bookings_series.length ? (
            <div className="practice-report-chart">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={report.bookings_series}>
                <CartesianGrid stroke="#dedff0" vertical={false} />
                <XAxis dataKey="bucket_start" tickFormatter={formatBucketLabel} tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={36} />
                <Tooltip labelFormatter={formatBucketLabel} />
                <Bar dataKey="bookings" name="Bookings" fill="#fc844c" radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
            </div>
          ) : (
            <CompactEmpty title="No bookings in this period" description="Appointments will appear here once the calendar has activity." />
          )}
        </Card>
      </div>
    </div>
  )
}

function FinanceTab({ report, currency }: { report: PracticeReport; currency: string }) {
  const ageingRows = [
    { label: '0-30 days', value: report.ageing.days_0_30 },
    { label: '31-60 days', value: report.ageing.days_31_60 },
    { label: '61-90 days', value: report.ageing.days_61_90 },
    { label: '90+ days', value: report.ageing.days_90_plus },
  ]

  return (
    <div className="practice-report-stack">
      <Card className="practice-report-panel">
        <header>
          <span>Cash vs billing</span>
          <h3>Invoiced vs paid</h3>
        </header>
        {report.revenue_series.length ? (
          <div className="practice-report-chart">
          <ResponsiveContainer width="100%" height={230}>
            <LineChart data={report.revenue_series}>
              <CartesianGrid stroke="#dedff0" vertical={false} />
              <XAxis dataKey="bucket_start" tickFormatter={formatBucketLabel} tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} width={56} />
              <Tooltip formatter={(value) => formatReportMoney(Number(value ?? 0), currency)} labelFormatter={formatBucketLabel} />
              <Legend />
              <Line type="monotone" dataKey="invoiced" name="Invoiced" stroke="#221672" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="paid" name="Paid" stroke="#fc844c" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
          </div>
        ) : (
          <CompactEmpty title="No finance movement yet" description="Issued invoices and recorded payments will compare here." />
        )}
      </Card>

      <div className="practice-report-split">
        <Card className="practice-report-panel">
          <header>
            <span>Outstanding</span>
            <h3>Ageing buckets</h3>
          </header>
          <div className="practice-report-ageing">
            {ageingRows.map((row) => (
              <div key={row.label}>
                <span>{row.label}</span>
                <strong>{formatReportMoney(row.value, currency)}</strong>
              </div>
            ))}
          </div>
        </Card>
        <Card className="practice-report-panel">
          <header>
            <span>Collections</span>
            <h3>Payment methods</h3>
          </header>
          {report.payment_methods.length ? (
            <ul className="practice-report-rank">
              {report.payment_methods.map((method) => (
                <li key={method.method}>
                  <span>{formatLabel(method.method)}</span>
                  <strong>{formatReportMoney(method.amount, currency)}</strong>
                  <small>{method.count} payment{method.count === 1 ? '' : 's'}</small>
                </li>
              ))}
            </ul>
          ) : (
            <CompactEmpty title="No payments in this period" description="Recorded payments will group here by method." />
          )}
        </Card>
      </div>

      <div className="practice-report-split">
        <RankPanel title="Top services" eyebrow="Revenue" rows={report.revenue_by_service} currency={currency} empty="Issued invoice lines will rank services here." />
        <RankPanel title="By therapist" eyebrow="Revenue" rows={report.revenue_by_therapist} currency={currency} empty="Issued invoices will rank therapists here." />
      </div>
    </div>
  )
}

function BookingsTab({ report }: { report: PracticeReport }) {
  const hours = [...new Set(report.heatmap.map((cell) => cell.hour))].sort((left, right) => left - right)
  const maxHeat = Math.max(1, ...report.heatmap.map((cell) => cell.count))
  const heatLookup = new Map(report.heatmap.map((cell) => [`${cell.dow}-${cell.hour}`, cell.count]))
  const statusRows = [
    { label: 'Completed', value: report.bookings_by_status.completed },
    { label: 'Cancelled', value: report.bookings_by_status.cancelled },
    { label: 'No-show', value: report.bookings_by_status.no_show },
    { label: 'Still scheduled', value: report.bookings_by_status.scheduled },
  ]
  const mixTotal = report.patient_mix.new_patients + report.patient_mix.returning_patients

  return (
    <div className="practice-report-stack">
      <section className="practice-report-kpis is-compact" aria-label="Booking totals">
        {statusRows.map((row) => (
          <Card className="practice-report-kpi" key={row.label}>
            <span>{row.label}</span>
            <strong>{formatReportNumber(row.value)}</strong>
          </Card>
        ))}
      </section>

      <div className="practice-report-split">
        <Card className="practice-report-panel">
          <header>
            <span>Therapist load</span>
            <h3>Booked hours</h3>
          </header>
          {report.utilisation_by_therapist.length ? (
            <ul className="practice-report-rank">
              {report.utilisation_by_therapist.map((row) => (
                <li key={row.id ?? row.name}>
                  <span>{row.name}</span>
                  <strong>{row.booked_hours.toFixed(1)} h</strong>
                  <small>{row.completed} completed · {row.bookings} booked</small>
                </li>
              ))}
            </ul>
          ) : (
            <CompactEmpty title="No therapist load yet" description="Booked hours will appear once appointments are on the calendar." />
          )}
        </Card>
        <Card className="practice-report-panel">
          <header>
            <span>Patient mix</span>
            <h3>New vs returning</h3>
          </header>
          {mixTotal ? (
            <div className="practice-report-mix">
              <div>
                <span>New patients</span>
                <strong>{formatReportNumber(report.patient_mix.new_patients)}</strong>
              </div>
              <div>
                <span>Returning patients</span>
                <strong>{formatReportNumber(report.patient_mix.returning_patients)}</strong>
              </div>
            </div>
          ) : (
            <CompactEmpty title="No patient mix yet" description="New and returning patients are counted from first and later visits." />
          )}
        </Card>
      </div>

      <Card className="practice-report-panel">
        <header>
          <span>Diary pattern</span>
          <h3>Busiest days and times</h3>
        </header>
        {hours.length ? (
          <div className="practice-report-heatmap" style={{ gridTemplateColumns: `52px repeat(${hours.length}, minmax(28px, 1fr))` }}>
            <span />
            {hours.map((hour) => <span key={hour}>{String(hour).padStart(2, '0')}:00</span>)}
            {weekdayLabels.map((label, dow) => (
              <div className="practice-report-heatmap-row" key={label}>
                <span>{label}</span>
                {hours.map((hour) => {
                  const count = heatLookup.get(`${dow}-${hour}`) ?? 0
                  return (
                    <span
                      key={`${label}-${hour}`}
                      className="practice-report-heat-cell"
                      style={{ background: `rgba(34, 22, 114, ${count ? 0.12 + (count / maxHeat) * 0.7 : 0.04})` }}
                      title={`${label} ${String(hour).padStart(2, '0')}:00 · ${count}`}
                    >
                      {count || ''}
                    </span>
                  )
                })}
              </div>
            ))}
          </div>
        ) : (
          <CompactEmpty title="No busy times yet" description="Once appointments are booked, the busiest days and hours will show here." />
        )}
      </Card>
    </div>
  )
}

function KpiTile({
  label,
  value,
  current,
  previous,
  hint,
}: {
  label: string
  value: string
  current?: number | null
  previous?: number | null
  hint?: string
}) {
  return (
    <Card className="practice-report-kpi">
      <div className="practice-report-kpi-top">
        <span>{label}</span>
        {current !== undefined && <ChangeChip current={current ?? null} previous={previous ?? null} />}
      </div>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </Card>
  )
}

function RankPanel({
  title,
  eyebrow,
  rows,
  currency,
  empty,
}: {
  title: string
  eyebrow: string
  rows: Array<{ name: string; amount: number }>
  currency: string
  empty: string
}) {
  return (
    <Card className="practice-report-panel">
      <header>
        <span>{eyebrow}</span>
        <h3>{title}</h3>
      </header>
      {rows.length ? (
        <ul className="practice-report-rank">
          {rows.map((row) => (
            <li key={row.name}>
              <span>{row.name}</span>
              <strong>{formatReportMoney(row.amount, currency)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <CompactEmpty title={`No ${title.toLowerCase()} yet`} description={empty} />
      )}
    </Card>
  )
}
