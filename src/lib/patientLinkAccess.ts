import { patientLinkUrl } from './notifications/templates.ts'

export type PatientLinkStaffStatus = {
  active?: boolean
  active_until?: string | null
  link_status?: string
  patient_link_id?: string
}

export type PatientLinkIssueResult = {
  ok?: boolean
  access_token?: string
  expires_at?: string
  emailed?: boolean
  missing_email?: boolean
  error?: string
}

export function patientLinkOnboardingOutstanding(intake: {
  ok?: boolean
  requires_intake?: boolean
  requires_forms?: boolean
  forms?: unknown[] | null
} | null | undefined) {
  if (!intake || intake.ok === false) return true
  if (intake.requires_intake) return true
  return Boolean(intake.requires_forms && (intake.forms?.length ?? 0) > 0)
}

export function patientLinkIntakeReady(intake: { ok?: boolean } | null | undefined) {
  return Boolean(intake && intake.ok !== false)
}

export function patientLinkShouldRedirectToOnboarding(options: {
  portalActive: boolean
  intake: {
    ok?: boolean
    requires_intake?: boolean
    requires_forms?: boolean
    forms?: unknown[] | null
  } | null | undefined
  previewOnboardingOutstanding?: boolean
}) {
  if (!options.portalActive) return false
  if (typeof options.previewOnboardingOutstanding === 'boolean') {
    return options.previewOnboardingOutstanding
  }
  if (!patientLinkIntakeReady(options.intake)) return false
  return patientLinkOnboardingOutstanding(options.intake)
}

const MAX_TIMEOUT_MS = 2_147_483_647

export function patientLinkSessionExpiryDelayMs(expiresAt?: string | null, now = Date.now()) {
  if (!expiresAt) return null
  const expires = new Date(expiresAt).getTime()
  if (!Number.isFinite(expires)) return null
  const delay = expires - now
  if (delay <= 0) return 0
  return Math.min(delay, MAX_TIMEOUT_MS)
}

export function capitalizeDisplayName(value?: string | null) {
  return (value ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

export function patientLinkPatientDisplayName(source: {
  preferred_name?: string | null
  first_name?: string | null
  last_name?: string | null
  display_name?: string | null
} | null | undefined) {
  const given = source?.preferred_name?.trim() || source?.first_name?.trim() || ''
  const family = source?.last_name?.trim() || ''
  const composed = [given, family].filter(Boolean).join(' ')
  return capitalizeDisplayName(composed || source?.display_name?.trim() || '')
}

export function patientLinkGreetingName(source: {
  preferred_name?: string | null
  first_name?: string | null
  display_name?: string | null
} | null | undefined) {
  const given = source?.preferred_name?.trim() || source?.first_name?.trim() || source?.display_name?.trim().split(/\s+/)[0] || ''
  return capitalizeDisplayName(given)
}

export function currentPatientLinkUrl(accessToken: string | null | undefined) {
  const token = accessToken?.trim() ?? ''
  if (!token) return ''
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/p/${token}`
  }
  return patientLinkUrl(token)
}

export function formatPatientLinkUntil(value?: string | null) {
  if (!value) return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium' }).format(parsed)
}

export function coarseUserAgent(userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent) {
  const ua = userAgent.toLowerCase()
  if (!ua) return 'Unknown device'
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('chrome/') && !ua.includes('edg/')
      ? 'Chrome'
      : ua.includes('firefox/')
        ? 'Firefox'
        : ua.includes('safari/') && !ua.includes('chrome/')
          ? 'Safari'
          : 'Browser'
  const device = ua.includes('iphone') || ua.includes('ipad')
    ? 'iPhone or iPad'
    : ua.includes('android')
      ? 'Android'
      : ua.includes('mac os') || ua.includes('macintosh')
        ? 'Mac'
        : ua.includes('windows')
          ? 'Windows'
          : ua.includes('linux')
            ? 'Linux'
            : 'device'
  return `${browser} on ${device}`
}
