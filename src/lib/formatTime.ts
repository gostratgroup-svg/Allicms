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

export function clockPartsInTimeZone(value: ClockValue, timeZone?: string | null) {
  const date = parseClockValue(value)
  if (!date) return null
  const zone = resolveTimeZone(timeZone)
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date)
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]))
    let hour = Number(values.hour)
    if (hour === 24) hour = 0
    return {
      dateKey: `${values.year}-${values.month}-${values.day}`,
      hour,
      minute: Number(values.minute),
      minutes: hour * 60 + Number(values.minute),
      time: `${String(hour).padStart(2, '0')}:${String(values.minute).padStart(2, '0')}`,
    }
  } catch {
    return {
      dateKey: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
      hour: date.getHours(),
      minute: date.getMinutes(),
      minutes: date.getHours() * 60 + date.getMinutes(),
      time: `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
    }
  }
}

export function overviewBookingCalendarHref(bookingId: string, dateKey: string) {
  const params = new URLSearchParams({
    booking: bookingId,
    date: dateKey,
    view: 'week',
  })
  return `/bookings?${params.toString()}`
}
