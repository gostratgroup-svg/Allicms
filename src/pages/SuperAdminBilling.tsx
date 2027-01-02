import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ErrorState, LoadingState } from '../components/UiState'
import { Button, Card, StatusBadge } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { buildFinancialPdfFile } from '../lib/financePdf'
import {
  buildPlatformInvoicePdfDefinition,
  defaultPlatformBillingSettings,
  displayInvoiceStatus,
  formatPlatformMoney,
  invoiceStatusLabel,
  invoiceStatusTone,
  placeholderOrValue,
  platformInvoiceFilename,
  previousUsageMonth,
  usageMonthLabel,
  type PlatformBillingSettings,
  type PlatformInvoice,
} from '../lib/platformBilling'
import {
  generateSuperAdminPlatformInvoices,
  getSuperAdminPlatformBilling,
  listSuperAdminPlatformInvoices,
  markSuperAdminPlatformInvoicePaid,
  saveSuperAdminPlatformBilling,
  sendSuperAdminPlatformInvoices,
} from '../lib/platformBillingClient'

function downloadInvoice(invoice: PlatformInvoice, settings: PlatformBillingSettings) {
  const file = buildFinancialPdfFile(buildPlatformInvoicePdfDefinition(invoice, settings), platformInvoiceFilename(invoice))
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  URL.revokeObjectURL(url)
}

export function SuperAdminBillingPage() {
  const previous = previousUsageMonth()
  const [settings, setSettings] = useState<PlatformBillingSettings>(defaultPlatformBillingSettings)
  const [invoices, setInvoices] = useState<PlatformInvoice[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [usageYear, setUsageYear] = useState(previous.year)
  const [usageMonth, setUsageMonth] = useState(previous.month)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [busy, setBusy] = useState('')
  const [savingSettings, setSavingSettings] = useState(false)

  const loadBilling = async () => {
    setLoading(true)
    setError('')
    try {
      const [nextSettings, nextInvoices] = await Promise.all([
        getSuperAdminPlatformBilling(),
        listSuperAdminPlatformInvoices(),
      ])
      setSettings(nextSettings)
      setInvoices(nextInvoices)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'AlliDesk billing could not be loaded.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadBilling()
  }, [])

  const draftInvoices = useMemo(
    () => invoices.filter((invoice) => displayInvoiceStatus(invoice) === 'draft'),
    [invoices],
  )

  const generateInvoices = async () => {
    setBusy('generate')
    try {
      const result = await generateSuperAdminPlatformInvoices(usageYear, usageMonth)
      showSuccessNotice(`${result.created_count} draft invoice${result.created_count === 1 ? '' : 's'} created for ${result.usage_month_label}.`)
      await loadBilling()
    } catch (generateError) {
      showErrorNotice(generateError instanceof Error ? generateError.message : 'The invoices could not be generated.')
    } finally {
      setBusy('')
    }
  }

  const sendInvoices = async (ids: string[]) => {
    if (ids.length === 0) {
      showErrorNotice('Choose at least one draft invoice to send.')
      return
    }
    setBusy('send')
    try {
      const result = await sendSuperAdminPlatformInvoices(ids)
      showSuccessNotice(`${result.sent_count} invoice${result.sent_count === 1 ? '' : 's'} queued for email. Nothing is sent until you choose Send.`)
      setSelectedIds([])
      await loadBilling()
    } catch (sendError) {
      showErrorNotice(sendError instanceof Error ? sendError.message : 'The invoices could not be sent.')
    } finally {
      setBusy('')
    }
  }

  const markPaid = async (invoice: PlatformInvoice) => {
    setBusy(invoice.id)
    try {
      await markSuperAdminPlatformInvoicePaid(invoice.id)
      showSuccessNotice(`${invoice.invoice_number || invoice.practice_name} was marked paid.`)
      await loadBilling()
    } catch (paidError) {
      showErrorNotice(paidError instanceof Error ? paidError.message : 'The invoice could not be marked paid.')
    } finally {
      setBusy('')
    }
  }

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSavingSettings(true)
    try {
      const saved = await saveSuperAdminPlatformBilling(settings)
      setSettings(saved)
      showSuccessNotice('AlliDesk invoice settings were saved.')
    } catch (saveError) {
      showErrorNotice(saveError instanceof Error ? saveError.message : 'The invoice settings could not be saved.')
    } finally {
      setSavingSettings(false)
    }
  }

  const updateSetting = <K extends keyof PlatformBillingSettings>(key: K, value: PlatformBillingSettings[K]) => {
    setSettings((current) => ({ ...current, [key]: value }))
  }

  return (
    <div className="super-admin-console">
      <header className="super-admin-page-header">
        <div>
          <p>Platform</p>
          <h2>Billing</h2>
          <span>Generate last month’s AlliDesk invoices as drafts, review them, then send. Free practices are skipped. Payment is by EFT.</span>
        </div>
      </header>

      {loading && <LoadingState title="Loading billing" description="Checking Super Admin access and loading AlliDesk invoices." />}
      {!loading && error && (
        <ErrorState title="Billing unavailable" description={error} actions={<Button onClick={() => void loadBilling()}>Try again</Button>} />
      )}

      {!loading && !error && (
        <>
          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>Generate monthly invoices</h3>
                <p>Invoices are dated the 1st of the next month and name the month of use, for example AlliDesk subscription, December 2026.</p>
              </div>
            </div>
            <div className="super-admin-billing-generate">
              <label>
                <span>Month of use</span>
                <input
                  type="month"
                  value={`${usageYear}-${String(usageMonth).padStart(2, '0')}`}
                  onChange={(event) => {
                    const [year, month] = event.target.value.split('-').map(Number)
                    if (year && month) {
                      setUsageYear(year)
                      setUsageMonth(month)
                    }
                  }}
                />
              </label>
              <Button onClick={() => void generateInvoices()} disabled={busy === 'generate'}>
                {busy === 'generate' ? 'Generating...' : `Generate drafts for ${usageMonthLabel(usageYear, usageMonth)}`}
              </Button>
            </div>
          </Card>

          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>AlliDesk invoices</h3>
                <p>Review drafts, download a PDF, send one or many, and mark EFT payments as paid.</p>
              </div>
              <Button
                variant="secondary"
                disabled={busy === 'send' || selectedIds.length === 0}
                onClick={() => void sendInvoices(selectedIds)}
              >
                Send selected
              </Button>
            </div>
            {invoices.length === 0 && <p className="super-admin-empty">No AlliDesk invoices yet. Generate drafts for a finished month.</p>}
            <div className="super-admin-invoice-list">
              {invoices.map((invoice) => {
                const status = displayInvoiceStatus(invoice)
                return (
                  <article className="super-admin-invoice-row" key={invoice.id}>
                    <label className="super-admin-checkbox">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(invoice.id)}
                        disabled={status !== 'draft'}
                        onChange={(event) => {
                          setSelectedIds((current) => event.target.checked
                            ? [...current, invoice.id]
                            : current.filter((id) => id !== invoice.id))
                        }}
                      />
                      <span className="sr-only">Select {invoice.practice_name}</span>
                    </label>
                    <div>
                      <strong>{invoice.practice_name}</strong>
                      <span>{invoice.invoice_number || 'Draft'} · {invoice.usage_month_label} · {invoice.billable_user_count} users</span>
                    </div>
                    <div>
                      <span>Amount</span>
                      <strong>{formatPlatformMoney(Number(invoice.total_amount), invoice.currency_code)}</strong>
                    </div>
                    <StatusBadge tone={invoiceStatusTone(status)}>{invoiceStatusLabel(status)}</StatusBadge>
                    <div className="super-admin-invoice-actions">
                      <Button variant="secondary" onClick={() => downloadInvoice(invoice, settings)}>Download PDF</Button>
                      {status === 'draft' && (
                        <Button disabled={busy === 'send'} onClick={() => void sendInvoices([invoice.id])}>Send</Button>
                      )}
                      {(status === 'sent' || status === 'overdue') && (
                        <Button disabled={busy === invoice.id} onClick={() => void markPaid(invoice)}>Mark paid</Button>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
            {draftInvoices.length > 0 && (
              <p className="super-admin-checklist-note">{draftInvoices.length} draft invoice{draftInvoices.length === 1 ? '' : 's'} waiting for review. Emails go out only when you send.</p>
            )}
          </Card>

          <Card className="super-admin-list-card">
            <div className="super-admin-section-heading">
              <div>
                <h3>Invoice settings</h3>
                <p>Company details, banking details, numbering, payment terms and VAT. Leave blank until the real details are ready.</p>
              </div>
            </div>
            <form className="super-admin-form-grid" onSubmit={(event) => void saveSettings(event)}>
              <label>
                <span>Company name</span>
                <input value={settings.company_name} placeholder="Company name" onChange={(event) => updateSetting('company_name', event.target.value)} />
              </label>
              <label>
                <span>Registration number</span>
                <input value={settings.company_registration_number} placeholder="Registration number" onChange={(event) => updateSetting('company_registration_number', event.target.value)} />
              </label>
              <label>
                <span>VAT number</span>
                <input value={settings.company_vat_number} placeholder="VAT number" onChange={(event) => updateSetting('company_vat_number', event.target.value)} />
              </label>
              <label>
                <span>Company email</span>
                <input value={settings.company_email} placeholder="accounts@example.com" onChange={(event) => updateSetting('company_email', event.target.value)} />
              </label>
              <label>
                <span>Company phone</span>
                <input value={settings.company_phone} placeholder="Phone number" onChange={(event) => updateSetting('company_phone', event.target.value)} />
              </label>
              <label className="super-admin-form-wide">
                <span>Company address</span>
                <input value={settings.company_address} placeholder="Company address" onChange={(event) => updateSetting('company_address', event.target.value)} />
              </label>
              <label>
                <span>Account holder</span>
                <input value={settings.bank_account_holder} placeholder="Account holder" onChange={(event) => updateSetting('bank_account_holder', event.target.value)} />
              </label>
              <label>
                <span>Bank</span>
                <input value={settings.bank_name} placeholder="Bank name" onChange={(event) => updateSetting('bank_name', event.target.value)} />
              </label>
              <label>
                <span>Account number</span>
                <input value={settings.bank_account_number} placeholder="Account number" onChange={(event) => updateSetting('bank_account_number', event.target.value)} />
              </label>
              <label>
                <span>Branch code</span>
                <input value={settings.bank_branch_code} placeholder="Branch code" onChange={(event) => updateSetting('bank_branch_code', event.target.value)} />
              </label>
              <label>
                <span>Account type</span>
                <input value={settings.bank_account_type} placeholder="Cheque or current" onChange={(event) => updateSetting('bank_account_type', event.target.value)} />
              </label>
              <label>
                <span>Invoice prefix</span>
                <input value={settings.invoice_prefix} onChange={(event) => updateSetting('invoice_prefix', event.target.value)} />
              </label>
              <label>
                <span>Payment terms, days</span>
                <input type="number" min="1" step="1" value={settings.payment_terms_days} onChange={(event) => updateSetting('payment_terms_days', Number(event.target.value))} />
              </label>
              <label>
                <span>VAT rate %</span>
                <input type="number" min="0" step="0.01" value={settings.vat_rate} onChange={(event) => updateSetting('vat_rate', Number(event.target.value))} />
              </label>
              <label className="super-admin-checkbox">
                <input type="checkbox" checked={settings.vat_enabled} onChange={(event) => updateSetting('vat_enabled', event.target.checked)} />
                <span>Charge VAT on AlliDesk invoices</span>
              </label>
              <label className="super-admin-checkbox">
                <input type="checkbox" checked={settings.paystack_enabled} onChange={(event) => updateSetting('paystack_enabled', event.target.checked)} />
                <span>Show Pay now when Paystack is connected</span>
              </label>
              <p className="super-admin-form-wide super-admin-checklist-note">
                Paystack stays off until the Noord account, keys and webhook are ready. Turning this on does not take payments yet.
                Banking shown on invoices: {placeholderOrValue(settings.bank_name, 'not added yet')}.
              </p>
              <div className="super-admin-form-wide">
                <Button type="submit" disabled={savingSettings}>{savingSettings ? 'Saving...' : 'Save invoice settings'}</Button>
              </div>
            </form>
          </Card>
        </>
      )}
    </div>
  )
}
