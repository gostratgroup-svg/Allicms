import { useEffect, useState } from 'react'
import { PracticeBrandPreviewGallery } from './PracticeBranding'

export function PracticeBrandingPreviewPage() {
  const [logoUrl, setLogoUrl] = useState('')

  useEffect(() => () => {
    if (logoUrl) URL.revokeObjectURL(logoUrl)
  }, [logoUrl])

  return (
    <main className="practice-branding-preview-shell">
      <section className="practice-branding-page">
        <div className="practice-brand-template-heading">
          <span>Practice Setup</span>
          <h3>Branding</h3>
        </div>
        <label>
          <span>Upload logo</span>
          <input
            type="file"
            accept="image/png,image/jpeg"
            onChange={(event) => {
              const file = event.target.files?.[0]
              setLogoUrl(file ? URL.createObjectURL(file) : '')
            }}
          />
        </label>
        <PracticeBrandPreviewGallery
          displayName="Harbour Kids Therapy"
          logoUrl={logoUrl}
          primary="#107870"
          secondary="#E7F4F3"
          accent="#E85D4A"
          practiceDetails={['Main location', 'Main location address not configured']}
          bankDetails={['No default bank account configured']}
        />
      </section>
    </main>
  )
}
