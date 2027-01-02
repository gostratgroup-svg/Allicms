import { Link } from 'react-router-dom'
import { Button, Card, StatusBadge } from '../components/ui'
import { AppShell, MainContent, Topbar } from '../layout/AppShell'
import { PracticeSidebar } from '../layout/PracticeSidebar'
import { buildFinancialPdfFile } from '../lib/financePdf'
import {
  buildPlatformInvoicePdfDefinition,
  defaultPlatformBillingSettings,
  formatPlanCostSummary,
  formatPlatformMoney,
  monthlyPlatformCost,
  platformInvoiceFilename,
  type PlatformInvoice,
} from '../lib/platformBilling'
import { PracticeAllideskBillingView, type PracticeBillingView } from './PracticeAllideskBilling'

const previewSettings = {
  ...defaultPlatformBillingSettings,
  company_name: 'Example AlliDesk Billing',
  company_email: 'billing@example.com',
  company_address: '1 Example Street, Cape Town',
  bank_account_holder: 'Example Holder',
  bank_name: 'Example Bank',
  bank_account_number: '000111222',
  bank_branch_code: '000000',
}

const previewInvoice: PlatformInvoice = {
  id: 'preview-invoice',
  tenant_id: 'tenant-oak',
  practice_name: 'Oak & Ivy Therapy',
  invoice_number: 'AD-0001',
  invoice_status: 'draft',
  usage_year: 2026,
  usage_month: 12,
  usage_month_label: 'December 2026',
  invoice_date: '2027-01-01',
  due_date: '2027-01-08',
  billable_user_count: 3,
  additional_user_count: 2,
  base_price: 499,
  additional_user_price: 199,
  subtotal_amount: 897,
  vat_enabled: false,
  vat_rate: 0,
  vat_amount: 0,
  total_amount: 897,
  currency_code: 'ZAR',
  payment_reference: 'Oak & Ivy Therapy',
  payment_provider: null,
  provider_reference: null,
  provider_status: null,
  paid_at: null,
  paid_method: null,
  sent_at: null,
  recipient_email: 'admin@oakivy.example',
  recipient_name: 'Lebo Mokoena',
  line_items: [
    { description: 'AlliDesk subscription, December 2026', detail: 'Platform fee for 1 user', quantity: 1, unit_price: 499, line_total: 499 },
    { description: 'Additional users x 2 at R199', detail: 'Highest active user count in December 2026', quantity: 2, unit_price: 199, line_total: 398 },
  ],
  issuer_snapshot: previewSettings,
}

const sentInvoice: PlatformInvoice = {
  ...previewInvoice,
  invoice_status: 'sent',
  payment_reference: 'AD-0001',
  sent_at: '2027-01-01T08:00:00.000Z',
}

const practicePreview: PracticeBillingView = {
  plan_code: 'paid',
  plan_name: 'AlliDesk',
  active_user_count: 3,
  additional_user_count: 2,
  base_price_monthly: 499,
  additional_user_price: 199,
  monthly_cost: 897,
  currency_code: 'ZAR',
  paystack_enabled: false,
  payment_terms_days: 7,
  bank_account_holder: previewSettings.bank_account_holder,
  bank_name: previewSettings.bank_name,
  bank_account_number: previewSettings.bank_account_number,
  bank_branch_code: previewSettings.bank_branch_code,
  bank_account_type: '',
  invoices: [sentInvoice],
}

function downloadPreviewPdf() {
  const file = buildFinancialPdfFile(buildPlatformInvoicePdfDefinition(sentInvoice, previewSettings), platformInvoiceFilename(sentInvoice))
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = file.name
  link.click()
  URL.revokeObjectURL(url)
}

export function PlatformBillingPreviewPage() {
  const view = new URLSearchParams(window.location.search).get('view') || 'plans'

  if (view === 'practice') {
    return (
      <AppShell
        sidebar={(
          <PracticeSidebar
            pathname="/practice/profile"
            routes={[{ path: '/practice', label: 'Practice' }]}
            practiceName="Oak & Ivy Therapy"
            timeZone="Africa/Johannesburg"
            displayName="Lebo Mokoena"
            email="admin@oakivy.example"
            roleLabel="Admin"
            workspaceName="Oak & Ivy Therapy"
            onLogout={() => undefined}
            defaultPracticeOpen
          />
        )}
        topbar={<Topbar title="Practice Setup" />}
      >
        <MainContent>
          <p className="super-admin-checklist-note">Fictional preview data for Oak & Ivy Therapy.</p>
          <PracticeAllideskBillingView billing={practicePreview} />
        </MainContent>
      </AppShell>
    )
  }

  return (
    <AppShell
      sidebar={(
        <nav className="main-nav platform-nav" aria-label="AlliDesk billing preview">
          <Link to="/platform-billing-preview?view=plans">Plans</Link>
          <Link to="/platform-billing-preview?view=practice-cost">Practice plan</Link>
          <Link to="/platform-billing-preview?view=billing">Billing</Link>
          <Link to="/platform-billing-preview?view=invoice">Invoice PDF</Link>
          <Link to="/platform-billing-preview?view=practice">Practice admin</Link>
        </nav>
      )}
      topbar={<Topbar title="Super Admin" />}
    >
      <MainContent>
        {view === 'plans' && (
          <div className="super-admin-console">
            <header className="super-admin-page-header">
              <div>
                <p>Platform</p>
                <h2>Plans</h2>
                <span>AlliDesk is R499 for the first user, plus R199 for every extra user. Free stays available for pilots.</span>
              </div>
            </header>
            <Card className="super-admin-list-card">
              <div className="super-admin-section-heading">
                <div>
                  <h3>Plan prices</h3>
                  <p>These amounts are used for the monthly cost and for AlliDesk invoices.</p>
                </div>
              </div>
              <div className="super-admin-form-grid">
                <label><span>First user, per month</span><input readOnly value="499" /></label>
                <label><span>Each extra user, per month</span><input readOnly value="199" /></label>
                <div className="super-admin-plan-summary">
                  <div><span>AlliDesk</span><strong>2 practices</strong></div>
                  <div><span>Free</span><strong>1 practice</strong></div>
                </div>
              </div>
            </Card>
            <Card className="super-admin-list-card">
              <div className="super-admin-section-heading">
                <div>
                  <h3>Practice plans</h3>
                  <p>Assign AlliDesk or Free. Pending invites are not billed until they join.</p>
                </div>
              </div>
              <div className="super-admin-plan-practice-list">
                {[
                  { name: 'Oak & Ivy Therapy', users: 3, plan: 'paid' as const },
                  { name: 'Harbour Speech Studio', users: 2, plan: 'paid' as const },
                  { name: 'Northbank Psychology', users: 1, plan: 'free' as const },
                ].map((practice) => (
                  <div className="super-admin-plan-practice-row super-admin-plan-practice-row-cost" key={practice.name}>
                    <div>
                      <strong>{practice.name}</strong>
                      <span>{formatPlanCostSummary({
                        plan_code: practice.plan,
                        active_user_count: practice.users,
                        monthly_cost: monthlyPlatformCost({ planCode: practice.plan, activeUserCount: practice.users }),
                        base_price_monthly: 499,
                        additional_user_price: 199,
                      })}</span>
                    </div>
                    <StatusBadge tone={practice.plan === 'free' ? 'info' : 'success'}>{practice.plan === 'free' ? 'Free' : 'AlliDesk'}</StatusBadge>
                    <label>
                      <span>Plan</span>
                      <select defaultValue={practice.plan}>
                        <option value="paid">AlliDesk</option>
                        <option value="free">Free</option>
                      </select>
                    </label>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {view === 'practice-cost' && (
          <div className="super-admin-console">
            <header className="super-admin-page-header">
              <div>
                <p>Practice support</p>
                <h2>Oak & Ivy Therapy</h2>
                <span>Oak & Ivy · Africa/Johannesburg</span>
              </div>
              <StatusBadge tone="success">active</StatusBadge>
            </header>
            <Card>
              <h3>Practice setup</h3>
              <dl className="super-admin-detail-list">
                <div><dt>Plan</dt><dd>AlliDesk</dd></div>
                <div><dt>Active users</dt><dd>3</dd></div>
                <div><dt>Monthly cost</dt><dd>1 user + 2 extra · R 897 / month</dd></div>
                <div><dt>Pending invites</dt><dd>1 not billed until they join</dd></div>
              </dl>
            </Card>
          </div>
        )}

        {view === 'billing' && (
          <div className="super-admin-console">
            <header className="super-admin-page-header">
              <div>
                <p>Platform</p>
                <h2>Billing</h2>
                <span>Generate last month’s AlliDesk invoices as drafts, review them, then send. Free practices are skipped.</span>
              </div>
            </header>
            <Card className="super-admin-list-card">
              <div className="super-admin-section-heading">
                <div>
                  <h3>AlliDesk invoices</h3>
                  <p>Review drafts, download a PDF, send one or many, and mark EFT payments as paid.</p>
                </div>
                <Button variant="secondary">Send selected</Button>
              </div>
              <div className="super-admin-invoice-list">
                <article className="super-admin-invoice-row">
                  <div>
                    <strong>Oak & Ivy Therapy</strong>
                    <span>Draft · December 2026 · 3 users</span>
                  </div>
                  <div>
                    <span>Amount</span>
                    <strong>{formatPlatformMoney(897)}</strong>
                  </div>
                  <StatusBadge tone="warning">Draft</StatusBadge>
                  <div className="super-admin-invoice-actions">
                    <Button variant="secondary">Download PDF</Button>
                    <Button>Send</Button>
                  </div>
                </article>
                <article className="super-admin-invoice-row">
                  <div>
                    <strong>Harbour Speech Studio</strong>
                    <span>Draft · December 2026 · 2 users</span>
                  </div>
                  <div>
                    <span>Amount</span>
                    <strong>{formatPlatformMoney(698)}</strong>
                  </div>
                  <StatusBadge tone="warning">Draft</StatusBadge>
                  <div className="super-admin-invoice-actions">
                    <Button variant="secondary">Download PDF</Button>
                    <Button>Send</Button>
                  </div>
                </article>
              </div>
            </Card>
          </div>
        )}

        {view === 'invoice' && (
          <div className="super-admin-console">
            <header className="super-admin-page-header">
              <div>
                <p>Platform</p>
                <h2>AlliDesk invoice</h2>
                <span>Fictional invoice AD-0001 for Oak & Ivy Therapy, December 2026.</span>
              </div>
            </header>
            <Card>
              <p>Invoice AD-0001 · AlliDesk subscription, December 2026 · {formatPlatformMoney(897)}</p>
              <p>Pay by EFT with reference AD-0001. Paystack Pay now stays off until it is connected.</p>
              <Button onClick={downloadPreviewPdf}>Download PDF</Button>
              <iframe
                title="AlliDesk invoice PDF preview"
                className="platform-invoice-preview-frame"
                src={URL.createObjectURL(buildFinancialPdfFile(buildPlatformInvoicePdfDefinition(sentInvoice, previewSettings), 'ad-0001.pdf'))}
              />
            </Card>
          </div>
        )}
      </MainContent>
    </AppShell>
  )
}
