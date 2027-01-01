import type { CSSProperties } from 'react'
import { Button } from '../ui'
import { sanitizeDocumentHtml } from '../../lib/documentHtml'
import {
  ALLIDESK_SITE_URL,
  publicDocumentBranding,
  type PracticeDocumentBranding,
} from '../../lib/practiceDocumentBranding'

type BrandedDocumentProps = {
  title: string
  html: string
  branding: PracticeDocumentBranding
  description?: string | null
  showActions?: boolean
  onPrint?: () => void
}

function contactLine(branding: PracticeDocumentBranding) {
  return [branding.phone, branding.email, branding.website].filter(Boolean).join(' · ')
}

export function BrandedDocument({
  title,
  html,
  branding,
  description,
  showActions = true,
  onPrint,
}: BrandedDocumentProps) {
  const safeBranding = publicDocumentBranding(branding)
  const safeHtml = sanitizeDocumentHtml(html)
  const style = {
    '--document-primary': safeBranding.primaryColour,
    '--document-secondary': safeBranding.secondaryColour,
    '--document-accent': safeBranding.accentColour,
  } as CSSProperties

  const printDocument = () => {
    if (onPrint) {
      onPrint()
      return
    }
    window.print()
  }

  return (
    <div className="branded-document-shell" style={style}>
      {showActions && (
        <div className="branded-document-actions no-print">
          <Button onClick={printDocument}>Print / Save as PDF</Button>
        </div>
      )}
      <article className="branded-document">
        <header className="branded-document-header">
          {safeBranding.logoUrl ? (
            <img src={safeBranding.logoUrl} alt="" className="branded-document-logo" />
          ) : (
            <span className="branded-document-mark">{safeBranding.practiceName.slice(0, 1)}</span>
          )}
          <div>
            <p className="branded-document-practice">{safeBranding.practiceName}</p>
            <h1>{title}</h1>
            {description && <p className="branded-document-description">{description}</p>}
          </div>
        </header>
        <div
          className="branded-document-body"
          dangerouslySetInnerHTML={{ __html: safeHtml }}
        />
        <footer className="branded-document-footer">
          <div>
            <strong>{safeBranding.practiceName}</strong>
            {safeBranding.address && <p>{safeBranding.address}</p>}
            {contactLine(safeBranding) && <p>{contactLine(safeBranding)}</p>}
            {(safeBranding.practiceNumber || safeBranding.registrationNumber) && (
              <p>
                {safeBranding.practiceNumber ? `Practice number ${safeBranding.practiceNumber}` : ''}
                {safeBranding.practiceNumber && safeBranding.registrationNumber ? ' · ' : ''}
                {safeBranding.registrationNumber ? `Registration ${safeBranding.registrationNumber}` : ''}
              </p>
            )}
          </div>
          <p className="branded-document-powered">
            Powered by <a href={ALLIDESK_SITE_URL}>AlliDesk</a>
          </p>
        </footer>
      </article>
    </div>
  )
}
