import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContext'
import { Button, Card, StatusBadge } from '../components/ui'
import {
  getFriendlyPasswordUpdateError,
  getPasswordConfirmationError,
  getPasswordPolicyError,
} from '../lib/passwordPolicy'

const settingsSections = [
  {
    title: 'My Profile',
    description: 'Personal profile details, contact preferences and user-specific display information.',
    status: 'Personal settings',
  },
  {
    title: 'Notifications',
    description: 'Personal notification preferences for booking, finance, patient and platform updates.',
    status: 'Notification setup',
  },
  {
    title: 'Appearance',
    description: 'Personal display preferences, theme options and interface density settings.',
    status: 'Display',
  },
  {
    title: 'Calendar Preferences',
    description: 'Personal calendar defaults, working hours display and reminder preferences.',
    status: 'Calendar',
  },
]

export function SettingsPage() {
  return (
    <div className="settings-framework">
      <Card className="settings-framework-intro">
        <div>
          <span>User settings</span>
          <h3>Personal settings</h3>
          <p>
            Update your password here. Other personal preferences are still being prepared. Practice administration lives
            in the Practice area.
          </p>
        </div>
        <StatusBadge tone="info">Account security</StatusBadge>
      </Card>

      <PasswordSecuritySection />

      <section className="settings-framework-grid" aria-label="Settings placeholder sections">
        {settingsSections.map((section) => (
          <Card className="settings-framework-card" key={section.title}>
            <div>
              <span>{section.status}</span>
              <h3>{section.title}</h3>
              <p>{section.description}</p>
            </div>
            <StatusBadge>Not connected</StatusBadge>
          </Card>
        ))}
      </section>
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
          <input
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        <label>
          <span>New password</span>
          <input
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            autoComplete="new-password"
            required
          />
        </label>

        <label>
          <span>Confirm new password</span>
          <input
            type="password"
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
