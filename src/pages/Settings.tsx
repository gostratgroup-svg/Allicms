import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { PasswordInput } from '../components/PasswordInput'
import { Button, Card, StatusBadge } from '../components/ui'
import {
  getFriendlyPasswordUpdateError,
  getPasswordConfirmationError,
  getPasswordPolicyError,
} from '../lib/passwordPolicy'

export function SettingsPage() {
  return (
    <div className="settings-framework">
      <PasswordSecuritySection />
      <Card>
        <h2>Practice setup</h2>
        <p>Finish branding, banking, VAT, price lists, therapists, and staff invites from the practice screens if you skipped them at first login.</p>
        <p><Link to="/practice/branding">Branding</Link> · <Link to="/practice/billing">Banking and VAT</Link> · <Link to="/practice/billing?section=services-pricing">Services and prices</Link> · <Link to="/practice/profile?section=therapists">Therapists</Link></p>
      </Card>
    </div>
  )
}

function PasswordSecuritySection() {
  const { user, signIn, updatePassword } = useAuth()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage('')
    setSuccessMessage('')

    if (!user?.email) {
      setErrorMessage('Your signed-in email could not be confirmed. Sign out and sign in again.')
      return
    }

    if (!currentPassword) {
      setErrorMessage('Enter your current password.')
      return
    }

    const policyError = getPasswordPolicyError(newPassword)
    if (policyError) {
      setErrorMessage(policyError)
      return
    }

    const confirmationError = getPasswordConfirmationError(newPassword, confirmation)
    if (confirmationError) {
      setErrorMessage(confirmationError)
      return
    }

    if (currentPassword === newPassword) {
      setErrorMessage('Choose a new password that is different from the current one.')
      return
    }

    setIsSubmitting(true)

    const { error: signInError } = await signIn(user.email, currentPassword)
    if (signInError) {
      setIsSubmitting(false)
      setErrorMessage('The current password does not look right. Please check it and try again.')
      return
    }

    const { error: updateError } = await updatePassword(newPassword)
    setIsSubmitting(false)

    if (updateError) {
      setErrorMessage(getFriendlyPasswordUpdateError(updateError.message))
      return
    }

    setCurrentPassword('')
    setNewPassword('')
    setConfirmation('')
    setSuccessMessage('Your password was updated.')
  }

  return (
    <Card className="settings-password-card">
      <div className="settings-password-header">
        <div>
          <span>Security</span>
          <h3>Password & Security</h3>
          <p>Change the password for your own AlliDesk account. Use a strong password that you do not use elsewhere.</p>
        </div>
        <StatusBadge tone="success">Connected</StatusBadge>
      </div>

      <form className="settings-password-form" onSubmit={handleSubmit}>
        <label>
          <span>Current password</span>
          <PasswordInput
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <label>
          <span>New password</span>
          <PasswordInput
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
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

        <p className="settings-password-help">
          Use at least 10 characters, including uppercase, lowercase, and a number.
        </p>

        {errorMessage && (
          <div className="login-error" role="alert">
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div className="login-success" role="status">
            {successMessage}
          </div>
        )}

        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Updating password...' : 'Update password'}
        </Button>
      </form>
    </Card>
  )
}
