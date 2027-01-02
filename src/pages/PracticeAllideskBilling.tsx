import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthContext'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge } from '../components/ui'
import { buildFinancialPdfFile } from '../lib/financePdf'
import {
  buildPlatformInvoicePdfDefinition,
  displayInvoiceStatus,
  formatPlanCostSummary,
  formatPlatformMoney,
  invoiceStatusLabel,
  invoiceStatusTone,
  placeholderOrValue,
  platformInvoiceFilename,
  type PlatformInvoice,
} from '../lib/platformBilling'
import { getPracticeAdminPlatformBilling } from '../lib/platformBillingClient'

export type PracticeBillingView = Awaited<ReturnType<typeof getPracticeAdminPlatformBilling>>

function downloadInvoice(invoice: PlatformInvoice) {
  const file = buildFinancialPdfFile(buildPlatformInvoicePdfDefinition(invoice), platformInvoiceFilename(invoice))
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  URL.revokeObjectURL(url)
}

export function PracticeAllideskBillingView({ billing }: { billing: PracticeBillingView }) {
  return (
    <div className="practice-allidesk-billing">
      <Card>
        <div className="super-admin-section-heading">
          <div>
            <h3>AlliDesk plan</h3>
            <p>This is what AlliDesk charges this practice. It is separate from invoices to patients.</p>
          </div>
          <StatusBadge tone={billing.plan_code === 'free' ? 'info' : 'success'}>{billing.plan_name}</StatusBadge>
        </div>
        <dl className="super-admin-detail-list">
          <div><dt>Active users</dt><dd>{billing.active_user_count}</dd></div>
          <div><dt>Monthly cost</dt><dd>{formatPlanCostSummary(billing)}</dd></div>
          {billing.plan_code !== 'free' && (
            <div>
              <dt>How it is counted</dt>
              <dd>{formatPlatformMoney(billing.base_price_monthly)} for the first user, plus {formatPlatformMoney(billing.additional_user_price)} for each extra active user. Pending invites are not counted until they join.</dd>
            </div>
          )}
        </dl>
      </Card>

      <Card>
        <div className="super-admin-section-heading">
          <div>
            <h3>AlliDesk invoices</h3>
            <p>Monthly invoices for AlliDesk. Pay by EFT using the invoice number as the reference.</p>
          </div>
        </div>
        {billing.plan_code === 'free' && billing.invoices.length === 0 && (
          <p className="super-admin-empty">This practice is on Free, so AlliDesk does not send invoices.</p>
        )}
        {billing.plan_code !== 'free' && billing.invoices.length === 0 && (
          <p className="super-admin-empty">No AlliDesk invoices have been sent yet.</p>
        )}
        <div className="super-admin-invoice-list">
          {billing.invoices.map((invoice) => {
            const status = displayInvoiceStatus(invoice)
            return (
              <article className="super-admin-invoice-row" key={invoice.id}>
                <div>
                  <strong>{invoice.invoice_number || 'Invoice'}</strong>
                  <span>{invoice.usage_month_label} · due {invoice.due_date}</span>
                </div>
                <div>
                  <span>Amount</span>
                  <strong>{formatPlatformMoney(Number(invoice.total_amount), invoice.currency_code)}</strong>
                </div>
                <StatusBadge tone={invoiceStatusTone(status)}>{invoiceStatusLabel(status)}</StatusBadge>
                <div className="super-admin-invoice-actions">
                  <Button variant="secondary" onClick={() => downloadInvoice(invoice)}>Download PDF</Button>
                  {billing.paystack_enabled && status !== 'paid' && (
                    <Button disabled>Pay now</Button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
        {billing.invoices.length > 0 && (
          <dl className="super-admin-detail-list">
            <div><dt>Account holder</dt><dd>{placeholderOrValue(billing.bank_account_holder, 'To be added by AlliDesk')}</dd></div>
            <div><dt>Bank</dt><dd>{placeholderOrValue(billing.bank_name, 'To be added by AlliDesk')}</dd></div>
            <div><dt>Account number</dt><dd>{placeholderOrValue(billing.bank_account_number, 'To be added by AlliDesk')}</dd></div>
            <div><dt>Branch code</dt><dd>{placeholderOrValue(billing.bank_branch_code, 'To be added by AlliDesk')}</dd></div>
            <div><dt>Payment reference</dt><dd>Use the invoice number, for example AD-0001.</dd></div>
          </dl>
        )}
      </Card>
    </div>
  )
}

export function PracticeAllideskBillingPage() {
  const { activeTenant } = useAuth()
  const [billing, setBilling] = useState<PracticeBillingView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadBilling = async () => {
    if (!activeTenant?.id) {
      setError('Choose a practice to see the AlliDesk plan.')
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      setBilling(await getPracticeAdminPlatformBilling(activeTenant.id))
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Your AlliDesk plan could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadBilling()
  }, [activeTenant?.id])

  if (loading) {
    return <LoadingState title="Loading AlliDesk plan" description="Checking this practice’s plan, users and invoices." />
  }

  if (error || !billing) {
    return <ErrorState title="AlliDesk plan unavailable" description={error || 'The plan could not be loaded.'} actions={<Button onClick={() => void loadBilling()}>Try again</Button>} />
  }

  return <PracticeAllideskBillingView billing={billing} />
}
