import type { CompactInvoiceModel } from '../../lib/invoiceDocument'

type CompactInvoiceDocumentProps = {
  invoice: CompactInvoiceModel
  className?: string
}

export function CompactInvoiceDocument({ invoice, className = '' }: CompactInvoiceDocumentProps) {
  return (
    <article className={`compact-invoice ${className}`.trim()} aria-label={`${invoice.invoiceTitle} ${invoice.invoiceNumber}`}>
      <header className="compact-invoice-top" style={{ borderColor: invoice.accentColour }}>
        <div className="compact-invoice-brand">
          {invoice.logoUrl ? <img src={invoice.logoUrl} alt="" /> : <span style={{ background: invoice.accentColour }}>{invoice.practiceName.slice(0, 1).toUpperCase()}</span>}
          <strong>{invoice.practiceName}</strong>
        </div>
        <div className="compact-invoice-title">
          <strong>{invoice.invoiceTitle} # {invoice.invoiceNumber}</strong>
          <span>Date {invoice.invoiceDate}</span>
        </div>
      </header>

      <section className="compact-invoice-issuer">
        <div>
          <span>Practitioner</span>
          <strong>{invoice.practitionerName || invoice.practiceName}</strong>
          {invoice.practitionerProfession && <small>{invoice.practitionerProfession}</small>}
          {invoice.practiceNumber && <small>Practice Number {invoice.practiceNumber}</small>}
        </div>
        <div>
          <span>Practice</span>
          <strong>{invoice.practiceName}</strong>
          {invoice.practiceLines.map((line) => <small key={line}>{line}</small>)}
        </div>
      </section>

      <section className="compact-invoice-parties">
        <div>
          <span>Invoice to</span>
          <strong>{invoice.invoiceToName}</strong>
          {invoice.invoiceToLines.map((line) => <small key={line}>{line}</small>)}
        </div>
        <div>
          <span>Patient</span>
          <strong>{invoice.patientName || 'Patient'}</strong>
          {invoice.patientDob && <small>DOB: {invoice.patientDob}</small>}
        </div>
        {invoice.medicalAid && (
          <div>
            <span>Medical aid</span>
            <strong>{invoice.medicalAid.schemeAndPlan || 'Medical aid'}</strong>
            {invoice.medicalAid.membershipNumber && <small>Membership {invoice.medicalAid.membershipNumber}</small>}
            {invoice.medicalAid.mainMemberName && <small>Main member {invoice.medicalAid.mainMemberName}</small>}
            {invoice.medicalAid.mainMemberIdNumber && <small>Main member ID {invoice.medicalAid.mainMemberIdNumber}</small>}
          </div>
        )}
      </section>

      <div className="compact-invoice-table-wrap">
        <table className="compact-invoice-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Item</th>
              <th>Type</th>
              <th>Unit price</th>
              <th>Quantity</th>
              <th>Tax</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {invoice.lines.map((line, index) => (
              <tr key={line.id ?? `${line.item}-${index}`}>
                <td>{line.code || '—'}</td>
                <td>{line.item}</td>
                <td>{line.type}</td>
                <td>{line.unitPrice}</td>
                <td>{line.quantity}</td>
                <td>{line.tax}</td>
                <td>{line.amount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <section className="compact-invoice-totals">
        <div><span>Subtotal</span><strong>{invoice.subtotal}</strong></div>
        <div><span>{invoice.taxLabel}</span><strong>{invoice.tax}</strong></div>
        <div><span>Total amount</span><strong>{invoice.total}</strong></div>
        <div className="is-outstanding"><span>Outstanding balance</span><strong>{invoice.outstanding}</strong></div>
      </section>

      <footer className="compact-invoice-notes">
        <span>Notes</span>
        {invoice.bankingLines.map((line) => <small key={line}>{line}</small>)}
        {invoice.paymentReference && <strong>{invoice.paymentReference}</strong>}
        {invoice.notes && <p>{invoice.notes}</p>}
        {invoice.showAlliDeskFooter && (
          <div className="compact-invoice-powered">
            <span>Powered by</span>
            <img src="/assets/Allidesk_Blue_Logo%20copy.png" alt="AlliDesk" />
          </div>
        )}
      </footer>
    </article>
  )
}
