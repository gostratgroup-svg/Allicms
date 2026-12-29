import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { PasswordInput } from '../components/PasswordInput'
import {
  GENERIC_PASSWORD_RESET_CONFIRMATION,
  getFriendlyPasswordUpdateError,
  isValidEmail,
} from '../lib/passwordPolicy'

function getFriendlyAuthError(message: string) {
  const normalisedMessage = message.toLowerCase()

  if (normalisedMessage.includes('invalid login credentials')) {
    return 'Incorrect email or password. Check your password, or use Forgot Password to reset it.'
  }

  if (normalisedMessage.includes('email not confirmed')) {
    return 'Please verify your email before signing in.'
  }

  if (normalisedMessage.includes('supabase env variables')) {
    return 'Supabase is not configured locally yet. Add your project URL and anon key to .env.'
  }

  return message || 'Sign in failed. Please try again.'
}

export default function Login() {
  const { signIn, requestPasswordReset } = useAuth()
  const [searchParams] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [isResetMode, setIsResetMode] = useState(false)
  const [resetEmail, setResetEmail] = useState('')
  const [isResetSubmitting, setIsResetSubmitting] = useState(false)
  const [resetErrorMessage, setResetErrorMessage] = useState('')
  const [resetConfirmation, setResetConfirmation] = useState('')
  const passwordWasReset = searchParams.get('reset') === 'success'

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage('')
    setIsSubmitting(true)

    const { error } = await signIn(email.trim(), password)

    if (error) {
      setErrorMessage(getFriendlyAuthError(error.message))
    }

    setIsSubmitting(false)
  }

  const openResetMode = () => {
    setIsResetMode(true)
    setResetEmail(email.trim())
    setResetErrorMessage('')
    setResetConfirmation('')
  }

  const closeResetMode = () => {
    setIsResetMode(false)
    setResetErrorMessage('')
    setResetConfirmation('')
    setIsResetSubmitting(false)
  }

  const handleResetSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setResetErrorMessage('')
    setResetConfirmation('')

    const trimmedEmail = resetEmail.trim()
    if (!trimmedEmail) {
      setResetErrorMessage('Enter the email address for your AlliDesk account.')
      return
    }

    if (!isValidEmail(trimmedEmail)) {
      setResetErrorMessage('Enter a valid email address.')
      return
    }

    setIsResetSubmitting(true)
    const { error } = await requestPasswordReset(trimmedEmail)
    setIsResetSubmitting(false)

    if (error) {
      const normalisedMessage = error.message.toLowerCase()
      if (normalisedMessage.includes('rate limit') || normalisedMessage.includes('too many')) {
        setResetErrorMessage('Too many reset requests. Please wait a few minutes and try again.')
        return
      }

      if (normalisedMessage.includes('supabase env variables') || normalisedMessage.includes('not configured')) {
        setResetErrorMessage(getFriendlyPasswordUpdateError(error.message))
        return
      }
    }

    setResetConfirmation(GENERIC_PASSWORD_RESET_CONFIRMATION)
  }

  return (
    <main className="login-shell">
      <section className="login-panel" aria-label={isResetMode ? 'AlliDesk password reset' : 'AlliDesk sign in'}>
        <div className="login-brand">
          <img src="/assets/Allidesk_Main_Logo%20copy.png" alt="AlliDesk" />
        </div>

        <div className="login-copy">
          <p>{isResetMode ? 'Account recovery' : 'Welcome back'}</p>
          <h1>{isResetMode ? 'Forgot password' : 'Sign in to AlliDesk'}</h1>
        </div>

        {passwordWasReset && !isResetMode && (
          <div className="login-success" role="status">
            Your password was updated. Sign in with your new password.
          </div>
        )}

        {isResetMode ? (
          <form className="login-form" onSubmit={handleResetSubmit}>
            <p className="login-help">
              Enter the email for your AlliDesk account. If a matching account exists, we will send a reset link.
            </p>

            <label>
              <span>Email</span>
              <input
                type="email"
                value={resetEmail}
                onChange={(event) => setResetEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </label>

            {resetErrorMessage && (
              <div className="login-error" role="alert">
                {resetErrorMessage}
              </div>
            )}

            {resetConfirmation && (
              <div className="login-success" role="status">
                {resetConfirmation}
              </div>
            )}

            <button type="submit" disabled={isResetSubmitting}>
              {isResetSubmitting ? 'Sending reset link...' : 'Send reset link'}
            </button>
          </form>
        ) : (
          <form className="login-form" onSubmit={handleSubmit}>
            <label>
              <span>Email</span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="email"
                required
              />
            </label>

            <label>
              <span>Password</span>
              <PasswordInput
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
              />
            </label>

            {errorMessage && (
              <div className="login-error" role="alert">
                {errorMessage}
              </div>
            )}

            <button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>
        )}

        <button
          type="button"
          className="login-forgot-link"
          onClick={isResetMode ? closeResetMode : openResetMode}
        >
          {isResetMode ? 'Back to sign in' : 'Forgot Password'}
        </button>
      </section>
    </main>
  )
}
