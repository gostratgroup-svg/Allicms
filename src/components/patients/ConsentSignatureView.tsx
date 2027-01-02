import { signatureImageSrc } from '../../lib/patientLinkSignature'
import { formatClockDateTime } from '../../lib/formatTime'

type ConsentSignatureViewProps = {
  signedByName?: string | null
  signedAt?: string | null
  signatureUrl?: string | null
}

export function ConsentSignatureView({ signedByName, signedAt, signatureUrl }: ConsentSignatureViewProps) {
  const imageSrc = signatureImageSrc(signatureUrl)
  if (!imageSrc && !signedByName) return null

  return (
    <div className="patient-consent-signature">
      <span>Signature</span>
      {imageSrc ? (
        <img src={imageSrc} alt={signedByName ? `Signature of ${signedByName}` : 'Patient signature'} />
      ) : (
        <p>No drawn signature was stored with this consent.</p>
      )}
      <p>
        {[signedByName || 'Signer not captured', signedAt ? formatSignedAt(signedAt) : '']
          .filter(Boolean)
          .join(' · ')}
      </p>
    </div>
  )
}

function formatSignedAt(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return formatClockDateTime(date, undefined, value)
}
