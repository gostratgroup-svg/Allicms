import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { PasswordInput } from '../components/PasswordInput'
import { Card } from '../components/ui'
import { readFunctionInvokeError } from '../lib/functionErrors'
import { publicOnboardingClient, type OnboardingInvite } from '../lib/onboardingClient'
import {
  emptyPracticeOnboardingDetails,
  firstPracticeOnboardingErrorField,
  PRACTICE_ONBOARDING_PROVINCES,
  readPracticeOnboardingForm,
  validatePracticeOnboardingForm,
  type PracticeOnboardingDetails,
  type PracticeOnboardingField,
  type PracticeOnboardingFieldErrors,
} from '../lib/practiceOnboardingForm'
import { normalizeWebsite } from '../lib/website'

function fieldId(field: PracticeOnboardingField) {
  return `onboarding-${field}`
}

function FieldError({ field, message }: { field: PracticeOnboardingField; message?: string }) {
  if (!message) return null
  return <small className="onboarding-field-error" id={`${fieldId(field)}-error`}>{message}</small>
}

export function PracticeOnboardingForm() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const [invite, setInvite] = useState<OnboardingInvite | null>(null)
  const [details, setDetails] = useState(emptyPracticeOnboardingDetails)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<PracticeOnboardingFieldErrors>({})
  const [done, setDone] = useState(false)

  useEffect(() => {
    const client = publicOnboardingClient()
    if (!client) {
      setError('AlliDesk is not connected yet.')
      setLoading(false)
      return
    }
    void client.rpc('get_practice_onboarding_invite', { raw_token: token }).then(({ data, error: lookupError }) => {
      if (lookupError) setError('This invite could not be opened yet. Ask AlliDesk to resend the link after setup is applied.')
      else {
        const next = data as OnboardingInvite
        setInvite(next)
        if (next?.ok) {
          setDetails((current) => ({
            ...current,
            legal_name: next.practice_name ?? '',
            trading_name: next.trading_name || next.practice_name || '',
            main_email: next.contact_email ?? '',
            main_phone: next.contact_phone ?? '',
          }))
        }
      }
      setLoading(false)
    })
  }, [token])

  const update = (field: keyof PracticeOnboardingDetails, value: string) => {
    setDetails((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const submittedDetails = readPracticeOnboardingForm(event.currentTarget, details)
    const normalisedDetails = { ...submittedDetails, website: normalizeWebsite(submittedDetails.website) }
    setDetails(normalisedDetails)
    const nextErrors = validatePracticeOnboardingForm(normalisedDetails, password, confirmation)
    setFieldErrors(nextErrors)
    const firstInvalid = firstPracticeOnboardingErrorField(nextErrors)
    if (firstInvalid) {
      setError('Please check the highlighted fields.')
      window.requestAnimationFrame(() => {
        const target = document.getElementById(fieldId(firstInvalid))
        target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        target?.focus()
      })
      return
    }
    const client = publicOnboardingClient()
    if (!client) return
    setSaving(true)
    setError('')
    const { data, error: submitError } = await client.functions.invoke('practice-onboarding', {
      body: { action: 'complete_practice', token, password, details: normalisedDetails },
    })
    setSaving(false)
    if (submitError) {
      setError(await readFunctionInvokeError(submitError))
      return
    }
    if (!(data as { ok?: boolean } | null)?.ok) {
      setError((data as { message?: string } | null)?.message || 'The practice details could not be saved.')
      return
    }
    setDone(true)
  }

  const invalidClass = (field: PracticeOnboardingField) => (fieldErrors[field] ? 'invalid' : undefined)
  const describedBy = (field: PracticeOnboardingField) => (fieldErrors[field] ? `${fieldId(field)}-error` : undefined)

  return (
    <main className="onboarding-shell">
      <section className="onboarding-card">
        <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        <p>Practice setup</p>
        <h1>Finish your practice details</h1>
        {loading && <p>Checking your invite…</p>}
        {!loading && error && !invite?.ok && <p className="onboarding-error">{error}</p>}
        {!loading && invite && !invite.ok && !error && (
          <p className="onboarding-error">
            {invite.reason === 'completed'
              ? 'These practice details are already finished. Sign in with the password you chose.'
              : 'This invite link is invalid or has already been used.'}
          </p>
        )}
        {done && (
          <div>
            <p>Your practice details are saved and your admin login is ready.</p>
            <button type="button" onClick={() => navigate('/')}>Sign in</button>
          </div>
        )}
        {!loading && invite?.ok && !done && (
          <form noValidate onSubmit={(event) => void handleSubmit(event)}>
            <p>Confirm the details for {invite.practice_name}.</p>
            <div className="onboarding-sections">
              <Card className="onboarding-section">
                <h2>Practice details</h2>
                <div className="onboarding-grid">
                  <label>
                    <span>Legal name *</span>
                    <input id={fieldId('legal_name')} name="legal_name" required className={invalidClass('legal_name')} aria-invalid={Boolean(fieldErrors.legal_name)} aria-describedby={describedBy('legal_name')} value={details.legal_name} onChange={(event) => update('legal_name', event.target.value)} autoComplete="organization" />
                    <FieldError field="legal_name" message={fieldErrors.legal_name} />
                  </label>
                  <label>
                    <span>Trading name *</span>
                    <input id={fieldId('trading_name')} name="trading_name" required className={invalidClass('trading_name')} aria-invalid={Boolean(fieldErrors.trading_name)} aria-describedby={describedBy('trading_name')} value={details.trading_name} onChange={(event) => update('trading_name', event.target.value)} />
                    <FieldError field="trading_name" message={fieldErrors.trading_name} />
                  </label>
                  <label>
                    <span>Business registration number</span>
                    <input id={fieldId('business_registration_number')} name="business_registration_number" value={details.business_registration_number} onChange={(event) => update('business_registration_number', event.target.value)} />
                  </label>
                  <label>
                    <span>Tax number</span>
                    <input id={fieldId('tax_number')} name="tax_number" value={details.tax_number} onChange={(event) => update('tax_number', event.target.value)} />
                  </label>
                </div>
              </Card>

              <Card className="onboarding-section">
                <h2>Contact</h2>
                <div className="onboarding-grid">
                  <label>
                    <span>Main email *</span>
                    <input id={fieldId('main_email')} name="main_email" required type="email" className={invalidClass('main_email')} aria-invalid={Boolean(fieldErrors.main_email)} aria-describedby={describedBy('main_email')} value={details.main_email} onChange={(event) => update('main_email', event.target.value)} autoComplete="email" />
                    <FieldError field="main_email" message={fieldErrors.main_email} />
                  </label>
                  <label>
                    <span>Main phone *</span>
                    <input id={fieldId('main_phone')} name="main_phone" required className={invalidClass('main_phone')} aria-invalid={Boolean(fieldErrors.main_phone)} aria-describedby={describedBy('main_phone')} value={details.main_phone} onChange={(event) => update('main_phone', event.target.value)} autoComplete="tel" />
                    <FieldError field="main_phone" message={fieldErrors.main_phone} />
                  </label>
                  <label className="onboarding-span-2">
                    <span>Website</span>
                    <input id={fieldId('website')} name="website" className={invalidClass('website')} aria-invalid={Boolean(fieldErrors.website)} aria-describedby={describedBy('website')} value={details.website} onChange={(event) => update('website', event.target.value)} onBlur={() => update('website', normalizeWebsite(details.website))} placeholder="https://" autoComplete="url" />
                    <FieldError field="website" message={fieldErrors.website} />
                  </label>
                </div>
              </Card>

              <Card className="onboarding-section">
                <h2>Location</h2>
                <div className="onboarding-grid">
                  <label className="onboarding-span-2">
                    <span>Address line 1 *</span>
                    <input id={fieldId('address_line_1')} name="address_line_1" required className={invalidClass('address_line_1')} aria-invalid={Boolean(fieldErrors.address_line_1)} aria-describedby={describedBy('address_line_1')} value={details.address_line_1} onChange={(event) => update('address_line_1', event.target.value)} autoComplete="address-line1" />
                    <FieldError field="address_line_1" message={fieldErrors.address_line_1} />
                  </label>
                  <label className="onboarding-span-2">
                    <span>Address line 2</span>
                    <input id={fieldId('address_line_2')} name="address_line_2" value={details.address_line_2} onChange={(event) => update('address_line_2', event.target.value)} autoComplete="address-line2" />
                  </label>
                  <label>
                    <span>Suburb *</span>
                    <input id={fieldId('suburb')} name="suburb" required className={invalidClass('suburb')} aria-invalid={Boolean(fieldErrors.suburb)} aria-describedby={describedBy('suburb')} value={details.suburb} onChange={(event) => update('suburb', event.target.value)} autoComplete="address-level3" />
                    <FieldError field="suburb" message={fieldErrors.suburb} />
                  </label>
                  <label>
                    <span>City *</span>
                    <input id={fieldId('city')} name="city" required className={invalidClass('city')} aria-invalid={Boolean(fieldErrors.city)} aria-describedby={describedBy('city')} value={details.city} onChange={(event) => update('city', event.target.value)} autoComplete="address-level2" />
                    <FieldError field="city" message={fieldErrors.city} />
                  </label>
                  <label>
                    <span>Province *</span>
                    <select id={fieldId('province')} name="province" required className={invalidClass('province')} aria-invalid={Boolean(fieldErrors.province)} aria-describedby={describedBy('province')} value={details.province} onChange={(event) => update('province', event.target.value)} autoComplete="address-level1">
                      <option value="">Choose a province</option>
                      {PRACTICE_ONBOARDING_PROVINCES.map((province) => <option key={province} value={province}>{province}</option>)}
                    </select>
                    <FieldError field="province" message={fieldErrors.province} />
                  </label>
                  <label>
                    <span>Postal code *</span>
                    <input id={fieldId('postal_code')} name="postal_code" required inputMode="numeric" className={invalidClass('postal_code')} aria-invalid={Boolean(fieldErrors.postal_code)} aria-describedby={describedBy('postal_code')} value={details.postal_code} onChange={(event) => update('postal_code', event.target.value)} autoComplete="postal-code" />
                    <FieldError field="postal_code" message={fieldErrors.postal_code} />
                  </label>
                </div>
              </Card>

              <Card className="onboarding-section">
                <h2>Your login</h2>
                <div className="onboarding-grid">
                  <label>
                    <span>Admin password *</span>
                    <PasswordInput id={fieldId('password')} name="password" className={invalidClass('password')} aria-invalid={Boolean(fieldErrors.password)} aria-describedby={describedBy('password')} value={password} onChange={(event) => { setPassword(event.target.value); setFieldErrors((current) => ({ ...current, password: undefined })) }} autoComplete="new-password" />
                    <small className="onboarding-hint">Use at least 10 characters, including uppercase, lowercase and a number.</small>
                    <FieldError field="password" message={fieldErrors.password} />
                  </label>
                  <label>
                    <span>Confirm password *</span>
                    <PasswordInput id={fieldId('confirmation')} name="confirmation" className={invalidClass('confirmation')} aria-invalid={Boolean(fieldErrors.confirmation)} aria-describedby={describedBy('confirmation')} value={confirmation} onChange={(event) => { setConfirmation(event.target.value); setFieldErrors((current) => ({ ...current, confirmation: undefined })) }} autoComplete="new-password" />
                    <FieldError field="confirmation" message={fieldErrors.confirmation} />
                  </label>
                </div>
              </Card>
            </div>
            {error && <p className="onboarding-error">{error}</p>}
            <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save details and create login'}</button>
          </form>
        )}
      </section>
    </main>
  )
}
