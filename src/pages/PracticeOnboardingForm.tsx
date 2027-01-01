import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { PasswordInput } from '../components/PasswordInput'
import { readFunctionInvokeError } from '../lib/functionErrors'
import { publicOnboardingClient, type OnboardingInvite } from '../lib/onboardingClient'
import { getPasswordConfirmationError, getPasswordPolicyError, isValidEmail } from '../lib/passwordPolicy'
import { normalizeWebsite } from '../lib/website'

const provinces = [
  'Eastern Cape',
  'Free State',
  'Gauteng',
  'KwaZulu-Natal',
  'Limpopo',
  'Mpumalanga',
  'Northern Cape',
  'North West',
  'Western Cape',
]

const emptyDetails = {
  legal_name: '',
  trading_name: '',
  business_registration_number: '',
  tax_number: '',
  vat_number: '',
  main_email: '',
  main_phone: '',
  website: '',
  address_line_1: '',
  address_line_2: '',
  suburb: '',
  city: '',
  province: '',
  postal_code: '',
}

const requiredDetailFields: Array<keyof typeof emptyDetails> = [
  'legal_name',
  'trading_name',
  'main_email',
  'main_phone',
  'address_line_1',
  'suburb',
  'city',
  'province',
  'postal_code',
]

type FieldErrors = Partial<Record<keyof typeof emptyDetails | 'password' | 'confirmation', string>>

function validateOnboardingForm(details: typeof emptyDetails, password: string, confirmation: string): FieldErrors {
  const nextErrors: FieldErrors = {}

  for (const field of requiredDetailFields) {
    if (!details[field].trim()) {
      nextErrors[field] = field === 'province' ? 'Please choose a province.' : 'This field is required.'
    }
  }

  if (details.main_email.trim() && !isValidEmail(details.main_email.trim())) {
    nextErrors.main_email = 'Please enter a valid practice email.'
  }

  const website = normalizeWebsite(details.website)
  if (website && !/^https?:\/\//i.test(website)) {
    nextErrors.website = 'Please enter a website such as https://www.example.co.za.'
  }

  const passwordError = getPasswordPolicyError(password)
  if (passwordError) nextErrors.password = passwordError

  const confirmationError = getPasswordConfirmationError(password, confirmation)
  if (confirmationError) nextErrors.confirmation = confirmationError

  return nextErrors
}

export function PracticeOnboardingForm() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const [invite, setInvite] = useState<OnboardingInvite | null>(null)
  const [details, setDetails] = useState(emptyDetails)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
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

  const update = (field: keyof typeof emptyDetails, value: string) => {
    setDetails((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => ({ ...current, [field]: undefined }))
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const normalisedDetails = { ...details, website: normalizeWebsite(details.website) }
    setDetails(normalisedDetails)
    const nextErrors = validateOnboardingForm(normalisedDetails, password, confirmation)
    setFieldErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      setError(nextErrors.province || nextErrors.password || nextErrors.confirmation || 'Please complete the required practice details.')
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

  const invalidClass = (field: keyof FieldErrors) => (fieldErrors[field] ? 'invalid' : undefined)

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
            <div className="onboarding-grid">
              <label><span>Legal name *</span><input required className={invalidClass('legal_name')} aria-invalid={Boolean(fieldErrors.legal_name)} value={details.legal_name} onChange={(event) => update('legal_name', event.target.value)} /></label>
              <label><span>Trading name *</span><input required className={invalidClass('trading_name')} aria-invalid={Boolean(fieldErrors.trading_name)} value={details.trading_name} onChange={(event) => update('trading_name', event.target.value)} /></label>
              <label><span>Business registration number</span><input value={details.business_registration_number} onChange={(event) => update('business_registration_number', event.target.value)} /></label>
              <label><span>Tax number</span><input value={details.tax_number} onChange={(event) => update('tax_number', event.target.value)} /></label>
              <label><span>VAT number</span><input value={details.vat_number} onChange={(event) => update('vat_number', event.target.value)} /></label>
              <label><span>Main email *</span><input required type="email" className={invalidClass('main_email')} aria-invalid={Boolean(fieldErrors.main_email)} value={details.main_email} onChange={(event) => update('main_email', event.target.value)} /></label>
              <label><span>Main phone *</span><input required className={invalidClass('main_phone')} aria-invalid={Boolean(fieldErrors.main_phone)} value={details.main_phone} onChange={(event) => update('main_phone', event.target.value)} /></label>
              <label><span>Website</span><input className={invalidClass('website')} aria-invalid={Boolean(fieldErrors.website)} value={details.website} onChange={(event) => update('website', event.target.value)} onBlur={() => update('website', normalizeWebsite(details.website))} placeholder="https://" /></label>
              <label><span>Address line 1 *</span><input required className={invalidClass('address_line_1')} aria-invalid={Boolean(fieldErrors.address_line_1)} value={details.address_line_1} onChange={(event) => update('address_line_1', event.target.value)} /></label>
              <label><span>Address line 2</span><input value={details.address_line_2} onChange={(event) => update('address_line_2', event.target.value)} /></label>
              <label><span>Suburb *</span><input required className={invalidClass('suburb')} aria-invalid={Boolean(fieldErrors.suburb)} value={details.suburb} onChange={(event) => update('suburb', event.target.value)} /></label>
              <label><span>City *</span><input required className={invalidClass('city')} aria-invalid={Boolean(fieldErrors.city)} value={details.city} onChange={(event) => update('city', event.target.value)} /></label>
              <label>
                <span>Province *</span>
                <select required className={invalidClass('province')} aria-invalid={Boolean(fieldErrors.province)} value={details.province} onChange={(event) => update('province', event.target.value)}>
                  <option value="">Choose a province</option>
                  {provinces.map((province) => <option key={province} value={province}>{province}</option>)}
                </select>
              </label>
              <label><span>Postal code *</span><input required className={invalidClass('postal_code')} aria-invalid={Boolean(fieldErrors.postal_code)} value={details.postal_code} onChange={(event) => update('postal_code', event.target.value)} /></label>
              <label>
                <span>Admin password *</span>
                <PasswordInput className={invalidClass('password')} aria-invalid={Boolean(fieldErrors.password)} value={password} onChange={(event) => { setPassword(event.target.value); setFieldErrors((current) => ({ ...current, password: undefined })) }} autoComplete="new-password" />
                <small className="onboarding-hint">Use at least 10 characters, including uppercase, lowercase and a number.</small>
              </label>
              <label>
                <span>Confirm password *</span>
                <PasswordInput className={invalidClass('confirmation')} aria-invalid={Boolean(fieldErrors.confirmation)} value={confirmation} onChange={(event) => { setConfirmation(event.target.value); setFieldErrors((current) => ({ ...current, confirmation: undefined })) }} autoComplete="new-password" />
              </label>
            </div>
            {error && <p className="onboarding-error">{error}</p>}
            <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save details and create login'}</button>
          </form>
        )}
      </section>
    </main>
  )
}
