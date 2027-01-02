export const DEFAULT_CLOCK_TIME_ZONE = 'Africa/Johannesburg'
export const CLOCK_TIME_LOCALE = 'en-ZA'

type ClockValue = string | Date | null | undefined

function parseClockValue(value: ClockValue) {
  if (value == null || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function resolveTimeZone(timeZone?: string | null) {
  return timeZone?.trim() || DEFAULT_CLOCK_TIME_ZONE
}

function formatWithOptions(date: Date, options: Intl.DateTimeFormatOptions, timeZone?: string | null) {
  const zone = resolveTimeZone(timeZone)
  try {
    return new Intl.DateTimeFormat(CLOCK_TIME_LOCALE, { ...options, timeZone: zone }).format(date)
  } catch {
    return new Intl.DateTimeFormat(CLOCK_TIME_LOCALE, options).format(date)
  }
}

const clockTimeOptions: Intl.DateTimeFormatOptions = {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
}

const clockDateTimeOptions: Intl.DateTimeFormatOptions = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
}

export function formatClockTime(value: ClockValue, timeZone?: string | null, fallback = 'No time') {
  const date = parseClockValue(value)
  if (!date) return fallback
  return formatWithOptions(date, clockTimeOptions, timeZone)
}

export function formatClockDateTime(value: ClockValue, timeZone?: string | null, fallback = 'Not set') {
  const date = parseClockValue(value)
  if (!date) return fallback
  return formatWithOptions(date, clockDateTimeOptions, timeZone)
}

export function formatClockTimeRange(
  start: ClockValue,
  end?: ClockValue,
  timeZone?: string | null,
  fallback = 'No time',
) {
  const startText = formatClockTime(start, timeZone, '')
  if (!startText) return fallback
  const endText = formatClockTime(end, timeZone, '')
  return endText ? `${startText} – ${endText}` : startText
}

export function formatClockDateTimeRange(
  start: ClockValue,
  end?: ClockValue,
  timeZone?: string | null,
  fallback = '',
) {
  const startText = formatClockDateTime(start, timeZone, '')
  if (!startText) return fallback
  const endText = formatClockTime(end, timeZone, '')
  return endText ? `${startText} – ${endText}` : startText
}

export function overviewBookingCalendarHref(bookingId: string, dateKey: string) {
  const params = new URLSearchParams({
    booking: bookingId,
    date: dateKey,
    view: 'week',
  })
  return `/bookings?${params.toString()}`
}
