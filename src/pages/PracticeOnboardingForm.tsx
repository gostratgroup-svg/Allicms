import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { PasswordInput } from '../components/PasswordInput'
import { getPasswordConfirmationError, getPasswordPolicyError } from '../lib/passwordPolicy'
import { publicOnboardingClient, type OnboardingInvite } from '../lib/onboardingClient'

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
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const policy = getPasswordPolicyError(password) || getPasswordConfirmationError(password, confirmation)
    if (policy) {
      setError(policy)
      return
    }
    const client = publicOnboardingClient()
    if (!client) return
    setSaving(true)
    setError('')
    const { data, error: submitError } = await client.functions.invoke('practice-onboarding', {
      body: { action: 'complete_practice', token, password, details },
    })
    setSaving(false)
    if (submitError || !(data as { ok?: boolean } | null)?.ok) {
      setError((data as { message?: string } | null)?.message || submitError?.message || 'The practice details could not be saved.')
      return
    }
    setDone(true)
  }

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
          <form onSubmit={(event) => void handleSubmit(event)}>
            <p>Confirm the details for {invite.practice_name}. Use fictional details while testing.</p>
            <div className="onboarding-grid">
              <label><span>Legal name *</span><input required value={details.legal_name} onChange={(event) => update('legal_name', event.target.value)} /></label>
              <label><span>Trading name *</span><input required value={details.trading_name} onChange={(event) => update('trading_name', event.target.value)} /></label>
              <label><span>Business registration number</span><input value={details.business_registration_number} onChange={(event) => update('business_registration_number', event.target.value)} /></label>
              <label><span>Tax number</span><input value={details.tax_number} onChange={(event) => update('tax_number', event.target.value)} /></label>
              <label><span>VAT number</span><input value={details.vat_number} onChange={(event) => update('vat_number', event.target.value)} /></label>
              <label><span>Main email *</span><input required type="email" value={details.main_email} onChange={(event) => update('main_email', event.target.value)} /></label>
              <label><span>Main phone *</span><input required value={details.main_phone} onChange={(event) => update('main_phone', event.target.value)} /></label>
              <label><span>Website</span><input value={details.website} onChange={(event) => update('website', event.target.value)} placeholder="https://" /></label>
              <label><span>Address line 1 *</span><input required value={details.address_line_1} onChange={(event) => update('address_line_1', event.target.value)} /></label>
              <label><span>Address line 2</span><input value={details.address_line_2} onChange={(event) => update('address_line_2', event.target.value)} /></label>
              <label><span>Suburb *</span><input required value={details.suburb} onChange={(event) => update('suburb', event.target.value)} /></label>
              <label><span>City *</span><input required value={details.city} onChange={(event) => update('city', event.target.value)} /></label>
              <label>
                <span>Province *</span>
                <select required value={details.province} onChange={(event) => update('province', event.target.value)}>
                  <option value="">Choose a province</option>
                  {provinces.map((province) => <option key={province} value={province}>{province}</option>)}
                </select>
              </label>
              <label><span>Postal code *</span><input required value={details.postal_code} onChange={(event) => update('postal_code', event.target.value)} /></label>
              <label><span>Admin password *</span><PasswordInput value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></label>
              <label><span>Confirm password *</span><PasswordInput value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" /></label>
            </div>
            {error && <p className="onboarding-error">{error}</p>}
            <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save details and create login'}</button>
          </form>
        )}
      </section>
    </main>
  )
}
