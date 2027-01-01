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
