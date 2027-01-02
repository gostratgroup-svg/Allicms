export const SUPPORT_TICKET_TOPICS = [
  { value: 'bookings_calendar', label: 'Bookings and calendar' },
  { value: 'patients', label: 'Patients' },
  { value: 'sessions_notes', label: 'Sessions and notes' },
  { value: 'invoices_payments', label: 'Invoices and payments' },
  { value: 'patient_link', label: 'Patient Link' },
  { value: 'practice_setup', label: 'Practice setup' },
  { value: 'login_access', label: 'Login and access' },
  { value: 'something_else', label: 'Something else' },
] as const

export const SUPPORT_TICKET_KINDS = [
  { value: 'not_working', label: "Something isn't working" },
  { value: 'how_do_i', label: 'How do I...' },
  { value: 'idea_request', label: 'Idea or request' },
] as const

export const SUPPORT_TICKET_URGENCIES = [
  { value: 'blocking', label: 'Blocking my work' },
  { value: 'soon', label: 'Soon' },
  { value: 'whenever', label: 'Whenever' },
] as const

export const SUPPORT_TICKET_STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'resolved', label: 'Resolved' },
] as const

export type SupportTicketTopic = (typeof SUPPORT_TICKET_TOPICS)[number]['value']
export type SupportTicketKind = (typeof SUPPORT_TICKET_KINDS)[number]['value']
export type SupportTicketUrgency = (typeof SUPPORT_TICKET_URGENCIES)[number]['value']
export type SupportTicketStatus = (typeof SUPPORT_TICKET_STATUSES)[number]['value']

const SCREENSHOT_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024

export function supportTicketTopicLabel(value: string) {
  return SUPPORT_TICKET_TOPICS.find((item) => item.value === value)?.label ?? 'Something else'
}

export function supportTicketKindLabel(value: string) {
  return SUPPORT_TICKET_KINDS.find((item) => item.value === value)?.label ?? 'Something else'
}

export function supportTicketUrgencyLabel(value: string) {
  return SUPPORT_TICKET_URGENCIES.find((item) => item.value === value)?.label ?? 'Whenever'
}

export function supportTicketStatusLabel(value: string) {
  return SUPPORT_TICKET_STATUSES.find((item) => item.value === value)?.label ?? 'Open'
}

export function supportTicketStatusTone(value: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (value === 'resolved') return 'success'
  if (value === 'in_progress') return 'info'
  if (value === 'open') return 'warning'
  return 'neutral'
}

export function supportTicketUrgencyTone(value: string): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  if (value === 'blocking') return 'danger'
  if (value === 'soon') return 'warning'
  return 'neutral'
}

export function collectSupportTicketBrowserInfo() {
  if (typeof navigator === 'undefined') return ''
  const parts = [navigator.userAgent, navigator.language].filter(Boolean)
  return parts.join(' · ').slice(0, 400)
}

export function collectSupportTicketPageUrl() {
  if (typeof window === 'undefined') return ''
  return `${window.location.pathname}${window.location.search}`.slice(0, 500)
}

export function validateSupportTicketDraft(input: {
  topic: string
  issueKind: string
  urgency: string
  description: string
}) {
  if (!SUPPORT_TICKET_TOPICS.some((item) => item.value === input.topic)) return 'Choose what this is about.'
  if (!SUPPORT_TICKET_KINDS.some((item) => item.value === input.issueKind)) return 'Choose what kind of issue this is.'
  if (!SUPPORT_TICKET_URGENCIES.some((item) => item.value === input.urgency)) return 'Choose how urgent this is.'
  const description = input.description.trim()
  if (!description) return 'Add a short description so we know how to help.'
  if (description.length > 800) return 'Keep the description under 800 characters.'
  return ''
}

export function validateSupportTicketScreenshot(file: File | null | undefined) {
  if (!file) return ''
  if (!SCREENSHOT_TYPES.has(file.type)) return 'Use a JPG, PNG or WebP screenshot.'
  if (file.size > SCREENSHOT_MAX_BYTES) return 'Keep the screenshot under 5 MB.'
  return ''
}

export function screenshotExtension(file: File) {
  if (file.type === 'image/png') return 'png'
  if (file.type === 'image/webp') return 'webp'
  return 'jpg'
}

export function formatSupportTicketWhen(value: string) {
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(parsed)
}
