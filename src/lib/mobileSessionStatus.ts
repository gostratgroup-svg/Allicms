import { getDisplayedSessionStatus } from './sessionStatus.ts'

export type MobileSessionPill = 'upcoming' | 'checked_in' | 'done' | 'needs_wrap_up'

export const MOBILE_SESSION_PILL_LABELS: Record<MobileSessionPill, string> = {
  upcoming: 'Upcoming',
  checked_in: 'Checked in',
  done: 'Done',
  needs_wrap_up: 'Needs wrap-up',
}

export type MobileSessionStatusInput = {
  sessionStatus?: string | null
  bookingStatus?: string | null
  startAt?: string | null
  endAt?: string | null
  now?: Date | number
  timeZone?: string | null
  needsWrapUp?: boolean
}

export function getMobileSessionPill(input: MobileSessionStatusInput): MobileSessionPill {
  if (input.needsWrapUp) return 'needs_wrap_up'

  const displayed = getDisplayedSessionStatus(input)
  if (displayed.key === 'completed') return 'done'
  if (displayed.key === 'awaiting_completion') return 'needs_wrap_up'
  if (
    displayed.key === 'checked_in'
    || displayed.key === 'in_session'
    || displayed.key === 'in_progress'
    || input.bookingStatus === 'checked_in'
    || input.bookingStatus === 'in_progress'
    || input.sessionStatus === 'in_progress'
    || input.sessionStatus === 'ready'
  ) {
    return 'checked_in'
  }
  return 'upcoming'
}

export function formatSessionCountdown(startAt: string | null | undefined, now: Date | number = Date.now()) {
  if (!startAt) return ''
  const start = new Date(startAt)
  if (Number.isNaN(start.getTime())) return ''
  const nowMs = now instanceof Date ? now.getTime() : now
  const deltaMs = start.getTime() - nowMs
  if (deltaMs <= 0) {
    const elapsedMinutes = Math.round(Math.abs(deltaMs) / 60000)
    if (elapsedMinutes < 1) return 'Starting now'
    if (elapsedMinutes < 60) return `Started ${elapsedMinutes} min ago`
    const hours = Math.floor(elapsedMinutes / 60)
    const minutes = elapsedMinutes % 60
    return minutes ? `Started ${hours} h ${minutes} min ago` : `Started ${hours} h ago`
  }
  const minutes = Math.round(deltaMs / 60000)
  if (minutes < 1) return 'Starting now'
  if (minutes < 60) return `in ${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? `in ${hours} h ${rest} min` : `in ${hours} h`
}

export function ageFromDateOfBirth(dateOfBirth: string | null | undefined, now = new Date()) {
  if (!dateOfBirth) return null
  const born = new Date(`${dateOfBirth}T00:00:00`)
  if (Number.isNaN(born.getTime())) return null
  let age = now.getFullYear() - born.getFullYear()
  const monthDelta = now.getMonth() - born.getMonth()
  if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < born.getDate())) age -= 1
  return age >= 0 ? age : null
}

export function formatAgeLabel(dateOfBirth: string | null | undefined, now = new Date()) {
  const age = ageFromDateOfBirth(dateOfBirth, now)
  if (age == null) return 'Age not recorded'
  return age === 1 ? '1 year old' : `${age} years old`
}
