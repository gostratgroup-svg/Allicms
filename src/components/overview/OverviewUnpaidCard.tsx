import { Link } from 'react-router-dom'
import { ButtonLink, Card, StatusBadge } from '../ui'
import {
  daysPastDue,
  formatMoney,
  formatPatientPreferredName,
  overdueBadgeTone,
} from '../../lib/overview'
import type { Database } from '../../lib/database.types'

type PatientRow = Pick<Database['public']['Tables']['patients']['Row'], 'id' | 'first_name' | 'last_name' | 'preferred_name'>
type InvoiceRow = Pick<
  Database['public']['Tables']['invoices']['Row'],
  'id' | 'patient_id' | 'balance_due' | 'due_date' | 'invoice_number' | 'draft_reference' | 'currency_code'
>

type OverviewUnpaidCardProps = {
  invoices: InvoiceRow[]
  patients: PatientRow[]
  todayKey: string
  outstandingTotal: number
  overdueTotal: number
  currencyCode: string
  overdueCount: number
}

export function OverviewUnpaidCard({
  invoices,
  patients,
  todayKey,
  outstandingTotal,
  overdueTotal,
  currencyCode,
  overdueCount,
}: OverviewUnpaidCardProps) {
  const patientById = new Map(patients.map((patient) => [patient.id, patient]))

  return (
    <Card className="overview-panel overview-unpaid-panel">
      <div className="overview-panel-heading overview-unpaid-heading">
        <div>
          <span>Accounts</span>
          <h3>Unpaid and overdue</h3>
        </div>
        <div className="overview-unpaid-heading-meta">
          <div className="overview-stat-chip">
            <span>Outstanding</span>
            <strong>{formatMoney(outstandingTotal, currencyCode)}</strong>
          </div>
          <div className={`overview-stat-chip ${overdueCount ? 'is-alert' : ''}`.trim()}>
            <span>Past due</span>
            <strong>{formatMoney(overdueTotal, currencyCode)}</strong>
          </div>
          <ButtonLink variant="secondary" className="overview-unpaid-open" to="/finance">Open invoices</ButtonLink>
        </div>
      </div>

      {invoices.length ? (
        <div className="overview-unpaid-scroll" role="list">
          {invoices.map((invoice) => {
            const patient = patientById.get(invoice.patient_id)
            const overdueDays = daysPastDue(invoice.due_date, todayKey)
            const overdue = overdueDays > 0
            return (
              <Link
                className={`overview-unpaid-row ${overdue ? 'is-overdue' : ''}`.trim()}
                key={invoice.id}
                role="listitem"
                to={`/finance?section=accounts&patient=${invoice.patient_id}`}
              >
                <span className="overview-unpaid-copy">
                  <strong>{formatPatientPreferredName(patient)}</strong>
                  <small>{invoice.invoice_number ?? invoice.draft_reference}</small>
                </span>
                <strong className="overview-unpaid-amount">{formatMoney(invoice.balance_due, invoice.currency_code)}</strong>
                <span className="overview-unpaid-due">
                  {invoice.due_date ?? 'No due date'}
                  {overdue ? ` · ${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue` : ''}
                </span>
                {overdue ? (
                  <StatusBadge tone={overdueBadgeTone(overdueDays)}>{overdueDays}d overdue</StatusBadge>
                ) : (
                  <StatusBadge tone="warning">Unpaid</StatusBadge>
                )}
              </Link>
            )
          })}
        </div>
      ) : (
        <p className="overview-unpaid-empty">No unpaid invoices</p>
      )}
    </Card>
  )
}
