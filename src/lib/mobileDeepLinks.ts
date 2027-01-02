export type MobileTab = 'today' | 'calendar' | 'patients' | 'more'

const DESKTOP_ONLY_PREFIXES = [
  '/practice',
  '/finance',
  '/resources',
  '/help',
  '/settings',
  '/super-admin',
  '/bookings/sessions',
]

export function mobileTabForPath(pathname: string): MobileTab {
  if (pathname === '/more' || pathname.startsWith('/more/')) return 'more'
  if (pathname === '/patients' || pathname.startsWith('/patients/')) return 'patients'
  if (pathname === '/bookings' || pathname.startsWith('/bookings/') || pathname === '/calendar' || pathname === '/appointments') {
    return 'calendar'
  }
  return 'today'
}

export function isDesktopOnlyMobilePath(pathname: string) {
  return DESKTOP_ONLY_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

export function mobileSessionHref(bookingId: string) {
  return `/bookings?booking=${encodeURIComponent(bookingId)}`
}

export function mobilePatientHref(patientId: string) {
  return `/patients?patient=${encodeURIComponent(patientId)}`
}

export function mobileWrapUpHref(bookingId: string, sessionId?: string | null) {
  const params = new URLSearchParams({ booking: bookingId, wrapup: '1' })
  if (sessionId) params.set('session', sessionId)
  return `/bookings?${params.toString()}`
}

export function mobileEndOfDayHref() {
  return '/overview?endofday=1'
}

export function mobileAddBookingHref(date?: string, time?: string) {
  const params = new URLSearchParams({ new: '1' })
  if (date) params.set('date', date)
  if (time) params.set('time', time)
  return `/bookings?${params.toString()}`
}
