import { DEFAULT_PRACTICE_TIME_ZONE, getPracticeTimeZone } from './overview.ts'

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export type DisplayedSessionStatusKey =
  | 'not_started'
  | 'in_session'
  | 'awaiting_completion'
  | 'completed'
  | 'cancelled'
  | 'no_show'
  | 'paused'
  | 'reopened'
  | 'draft'
  | 'rescheduled'
  | 'ready'
  | 'in_progress'
  | 'checked_in'
  | 'scheduled'
  | 'confirmed'

export type DisplayedSessionStatus = {
  key: string
  label: string
  tone: StatusTone
}

export type DisplayedSessionStatusInput = {
  sessionStatus?: string | null
  bookingStatus?: string | null
  startAt?: string | null
  endAt?: string | null
  now?: Date | number
  timeZone?: string | null
}

const TERMINAL_STATUSES = new Set(['completed', 'cancelled', 'no_show'])
const PRESERVED_SESSION_STATUSES = new Set(['paused', 'reopened'])
const PRESERVED_BOOKING_STATUSES = new Set(['draft', 'rescheduled'])
const HAS_EXPLICIT_ZONE = /(?:Z|[+-]\d{2}:?\d{2}|[+-]\d{2})$/i
const NAIVE_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/

const STATUS_LABELS: Record<string, string> = {
  not_started: 'Not started',
  in_session: 'In session',
  awaiting_completion: 'Awaiting completion',
  completed: 'Completed',
  cancelled: 'Cancelled',
  no_show: 'No show',
  paused: 'Paused',
  reopened: 'Reopened',
  draft: 'Draft',
  rescheduled: 'Rescheduled',
  ready: 'Ready',
  in_progress: 'In progress',
  checked_in: 'Checked in',
  scheduled: 'Scheduled',
  confirmed: 'Confirmed',
}

function readPart(parts: Intl.DateTimeFormatPart[], type: Intl.DateTimeFormatPartTypes) {
  return Number(parts.find((part) => part.type === type)?.value ?? '0')
}

function getTimeZoneOffsetMs(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)

  let hour = readPart(parts, 'hour')
  if (hour === 24) hour = 0

  const asUtc = Date.UTC(
    readPart(parts, 'year'),
    readPart(parts, 'month') - 1,
    readPart(parts, 'day'),
    hour,
    readPart(parts, 'minute'),
    readPart(parts, 'second'),
  )
  return asUtc - date.getTime()
}

function zonedLocalTimeToUtc(
  parts: { year: number; month: number; day: number; hour: number; minute: number; second: number },
  timeZone: string,
) {
  const utcGuess = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  const firstPass = new Date(utcGuess - getTimeZoneOffsetMs(new Date(utcGuess), timeZone))
  return new Date(utcGuess - getTimeZoneOffsetMs(firstPass, timeZone))
}

export function parsePracticeDateTime(value: string | null | undefined, timeZone?: string | null) {
  if (!value?.trim()) return null
  const trimmed = value.trim()

  if (HAS_EXPLICIT_ZONE.test(trimmed)) {
    const date = new Date(trimmed)
    return Number.isNaN(date.getTime()) ? null : date
  }

  const match = trimmed.match(NAIVE_DATE_TIME)
  if (!match) {
    const date = new Date(trimmed)
    return Number.isNaN(date.getTime()) ? null : date
  }

  try {
    return zonedLocalTimeToUtc({
      year: Number(match[1]),
      month: Number(match[2]),
      day: Number(match[3]),
      hour: Number(match[4] ?? '0'),
      minute: Number(match[5] ?? '0'),
      second: Number(match[6] ?? '0'),
    }, getPracticeTimeZone(timeZone))
  } catch {
    const date = new Date(trimmed)
    return Number.isNaN(date.getTime()) ? null : date
  }
}

export function formatDisplayedSessionStatusLabel(status: string | null | undefined) {
  if (!status) return 'Not set'
  return STATUS_LABELS[status] ?? status.replaceAll('_', ' ')
}

export function getDisplayedSessionStatusTone(status: string): StatusTone {
  if (status === 'completed') return 'success'
  if (status === 'cancelled' || status === 'no_show') return 'danger'
  if (status === 'in_session' || status === 'in_progress' || status === 'paused' || status === 'reopened' || status === 'awaiting_completion') {
    return 'warning'
  }
  if (status === 'ready' || status === 'confirmed' || status === 'checked_in') return 'info'
  if (status === 'draft' || status === 'rescheduled') return 'warning'
  return 'neutral'
}

function firstMatchingStatus(statuses: Array<string | null | undefined>, allowed: Set<string>) {
  return statuses.find((status) => status && allowed.has(status)) ?? null
}

function fallbackStoredStatus(sessionStatus?: string | null, bookingStatus?: string | null) {
  return sessionStatus || bookingStatus || 'not_started'
}

export function getDisplayedSessionStatus(input: DisplayedSessionStatusInput): DisplayedSessionStatus {
  const sessionStatus = input.sessionStatus?.trim() || null
  const bookingStatus = input.bookingStatus?.trim() || null
  const timeZone = getPracticeTimeZone(input.timeZone ?? DEFAULT_PRACTICE_TIME_ZONE)
  const nowMs = input.now instanceof Date ? input.now.getTime() : (input.now ?? Date.now())

  const terminal = firstMatchingStatus([sessionStatus, bookingStatus], TERMINAL_STATUSES)
  if (terminal) {
    return {
      key: terminal,
      label: formatDisplayedSessionStatusLabel(terminal),
      tone: getDisplayedSessionStatusTone(terminal),
    }
  }

  const preservedSession = firstMatchingStatus([sessionStatus], PRESERVED_SESSION_STATUSES)
  if (preservedSession) {
    return {
      key: preservedSession,
      label: formatDisplayedSessionStatusLabel(preservedSession),
      tone: getDisplayedSessionStatusTone(preservedSession),
    }
  }

  const preservedBooking = firstMatchingStatus([bookingStatus], PRESERVED_BOOKING_STATUSES)
  if (preservedBooking && !sessionStatus) {
    return {
      key: preservedBooking,
      label: formatDisplayedSessionStatusLabel(preservedBooking),
      tone: getDisplayedSessionStatusTone(preservedBooking),
    }
  }

  const start = parsePracticeDateTime(input.startAt, timeZone)
  const end = parsePracticeDateTime(input.endAt, timeZone)

  if (!start) {
    const stored = fallbackStoredStatus(sessionStatus, bookingStatus)
    return {
      key: stored,
      label: formatDisplayedSessionStatusLabel(stored),
      tone: getDisplayedSessionStatusTone(stored),
    }
  }

  if (nowMs < start.getTime()) {
    return {
      key: 'not_started',
      label: formatDisplayedSessionStatusLabel('not_started'),
      tone: getDisplayedSessionStatusTone('not_started'),
    }
  }

  if (end && nowMs >= end.getTime()) {
    return {
      key: 'awaiting_completion',
      label: formatDisplayedSessionStatusLabel('awaiting_completion'),
      tone: getDisplayedSessionStatusTone('awaiting_completion'),
    }
  }

  return {
    key: 'in_session',
    label: formatDisplayedSessionStatusLabel('in_session'),
    tone: getDisplayedSessionStatusTone('in_session'),
  }
}

export function hasSessionEnded(endAt: string | null | undefined, now: Date | number = Date.now(), timeZone?: string | null) {
  const end = parsePracticeDateTime(endAt, timeZone)
  if (!end) return false
  const nowMs = now instanceof Date ? now.getTime() : now
  return nowMs >= end.getTime()
}
