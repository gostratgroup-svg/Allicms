import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { PasswordInput } from '../components/PasswordInput'
import { getPasswordConfirmationError, getPasswordPolicyError } from '../lib/passwordPolicy'
import { readFunctionInvokeError } from '../lib/functionErrors'
import { publicOnboardingClient } from '../lib/onboardingClient'

export function StaffInviteForm() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const [invite, setInvite] = useState<{ ok: boolean; practice_name?: string; full_name?: string; email?: string; role?: string } | null>(null)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)

  useEffect(() => {
    const client = publicOnboardingClient()
    if (!client) {
      setError('AlliDesk is not connected yet.')
      return
    }
    void client.rpc('get_practice_staff_invite', { raw_token: token }).then(({ data, error: lookupError }) => {
      if (lookupError) setError('This staff invite could not be opened yet.')
      else setInvite(data as { ok: boolean; practice_name?: string; full_name?: string; email?: string; role?: string })
    })
  }, [token])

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
    const { data, error: submitError } = await client.functions.invoke('practice-onboarding', {
      body: { action: 'complete_staff', token, password },
    })
    setSaving(false)
    if (submitError) {
      setError(await readFunctionInvokeError(submitError, 'The staff login could not be created.'))
      return
    }
    if (!(data as { ok?: boolean } | null)?.ok) {
      setError((data as { message?: string } | null)?.message || 'The staff login could not be created.')
      return
    }
    setDone(true)
  }

  return (
    <main className="onboarding-shell">
      <section className="onboarding-card">
        <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        <p>Staff invite</p>
        <h1>Join the practice</h1>
        {error && <p className="onboarding-error">{error}</p>}
        {invite && !invite.ok && <p className="onboarding-error">This staff invite is invalid or has already been used.</p>}
        {done && (
          <div>
            <p>Your login is ready.</p>
            <button type="button" onClick={() => navigate('/')}>Sign in</button>
          </div>
        )}
        {invite?.ok && !done && (
          <form onSubmit={(event) => void handleSubmit(event)}>
            <p>{invite.full_name}, you are joining {invite.practice_name} as {invite.role}.</p>
            <label><span>Password</span><PasswordInput value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" /></label>
            <label><span>Confirm password</span><PasswordInput value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password" /></label>
            <button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create login'}</button>
          </form>
        )}
      </section>
    </main>
  )
}
