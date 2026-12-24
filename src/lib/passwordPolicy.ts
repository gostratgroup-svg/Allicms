export const PASSWORD_MIN_LENGTH = 10

export const GENERIC_PASSWORD_RESET_CONFIRMATION =
  'If an AlliDesk account exists for that email, a password reset link has been sent. Check your inbox and spam folder.'

export function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function getPasswordPolicyError(password: string) {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`
  }

  if (!/[a-z]/.test(password)) {
    return 'Include at least one lowercase letter.'
  }

  if (!/[A-Z]/.test(password)) {
    return 'Include at least one uppercase letter.'
  }

  if (!/[0-9]/.test(password)) {
    return 'Include at least one number.'
  }

  return ''
}

export function getPasswordConfirmationError(password: string, confirmation: string) {
  if (!confirmation) {
    return 'Confirm the new password.'
  }

  if (password !== confirmation) {
    return 'The new password and confirmation do not match.'
  }

  return ''
}

export function getFriendlyPasswordUpdateError(message: string) {
  const normalisedMessage = message.toLowerCase()

  if (normalisedMessage.includes('supabase env variables') || normalisedMessage.includes('not configured')) {
    return 'Supabase is not configured locally yet. Add your project URL and anon key to .env.'
  }

  if (normalisedMessage.includes('same password') || normalisedMessage.includes('should be different')) {
    return 'Choose a new password that is different from the current one.'
  }

  if (normalisedMessage.includes('expired') || normalisedMessage.includes('invalid') || normalisedMessage.includes('session')) {
    return 'This password reset link is invalid or has expired. Request a new link from the sign-in screen.'
  }

  if (normalisedMessage.includes('rate limit') || normalisedMessage.includes('too many')) {
    return 'Too many attempts. Please wait a few minutes and try again.'
  }

  return message || 'The password could not be updated. Please try again.'
}
