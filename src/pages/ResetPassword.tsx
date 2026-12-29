import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { PasswordInput } from '../components/PasswordInput'
import { supabase } from '../lib/supabase'
import {
  getFriendlyPasswordUpdateError,
  getPasswordConfirmationError,
  getPasswordPolicyError,
} from '../lib/passwordPolicy'

type RecoveryView = 'checking' | 'ready' | 'invalid' | 'success'

function readRecoveryParams() {
  const searchParams = new URLSearchParams(window.location.search)
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''))

  return {
    error: searchParams.get('error') || hashParams.get('error') || '',
  }
}

export default function ResetPassword() {
  const { session, loading, passwordRecovery, updatePassword, signOut } = useAuth()
  const navigate = useNavigate()
  const recoveryParams = useMemo(() => readRecoveryParams(), [])
  const [view, setView] = useState<RecoveryView>('checking')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (recoveryParams.error) {
      setView('invalid')
      setErrorMessage('This password reset link is invalid or has expired. Request a new link from the sign-in screen.')
      return undefined
    }

    if (loading) {
      return undefined
    }

    if (passwordRecovery || session) {
      setView('ready')
      return undefined
    }

    if (!supabase) {
      setView('invalid')
      setErrorMessage('Supabase is not configured locally yet. Add your project URL and anon key to .env.')
      return undefined
    }

    const timeoutId = window.setTimeout(() => {
      setView((current) => (current === 'checking' ? 'invalid' : current))
      setErrorMessage((current) => current || 'This password reset link is invalid or has expired. Request a new link from the sign-in screen.')
    }, 2500)

    return () => window.clearTimeout(timeoutId)
  }, [loading, passwordRecovery, recoveryParams.error, session])

  useEffect(() => {
    if (!supabase) return undefined

    const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setView('ready')
        setErrorMessage('')
      }
    })

    return () => {
      authListener.subscription.unsubscribe()
    }
  }, [])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage('')

    const policyError = getPasswordPolicyError(password)
    if (policyError) {
      setErrorMessage(policyError)
      return
    }

    const confirmationError = getPasswordConfirmationError(password, confirmation)
    if (confirmationError) {
      setErrorMessage(confirmationError)
      return
    }

    setIsSubmitting(true)
    const { error } = await updatePassword(password)

    if (error) {
      setIsSubmitting(false)
      setErrorMessage(getFriendlyPasswordUpdateError(error.message))
      return
    }

    setView('success')
    await signOut()
    navigate('/?reset=success', { replace: true })
  }

  return (
    <main className="login-shell">
      <section className="login-panel" aria-label="AlliDesk reset password">
        <div className="login-brand">
          <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        </div>

        <div className="login-copy">
          <p>Account recovery</p>
          <h1>Choose a new password</h1>
        </div>

        {view === 'checking' && (
          <p className="login-help" role="status">Checking your reset link...</p>
        )}

        {view === 'invalid' && (
          <>
            <div className="login-error" role="alert">
              {errorMessage || 'This password reset link is invalid or has expired. Request a new link from the sign-in screen.'}
            </div>
            <Link className="login-forgot-link" to="/">
              Back to sign in
            </Link>
          </>
        )}

        {view === 'ready' && (
          <form className="login-form" onSubmit={handleSubmit}>
            <p className="login-help">
              Use at least 10 characters, including uppercase, lowercase, and a number.
            </p>

            <label>
              <span>New password</span>
              <PasswordInput
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                required
              />
            </label>

            <label>
              <span>Confirm new password</span>
              <PasswordInput
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                autoComplete="new-password"
                required
              />
            </label>

            {errorMessage && (
              <div className="login-error" role="alert">
                {errorMessage}
              </div>
            )}

            <button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving password...' : 'Save new password'}
            </button>
          </form>
        )}

        {view === 'success' && (
          <div className="login-success" role="status">
            Your password was updated. Redirecting to sign in...
          </div>
        )}
      </section>
    </main>
  )
}
