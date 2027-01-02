import type { MobileSessionPill } from '../lib/mobileSessionStatus'
import type { WrapUpQueueItem } from '../lib/sessionWrapUp'

export type MobileTherapist = {
  id: string
  userId: string | null
  displayName: string
  isActive: boolean
}

export type MobileLocation = {
  id: string
  name: string
  address: string
  roomLabel: string | null
  isActive: boolean
}

export type MobilePatientSummary = {
  id: string
  name: string
  phone: string | null
  email: string | null
  dateOfBirth: string | null
  patientNumber: string | null
}

export type MobileServiceOption = {
  id: string
  priceListId: string
  name: string
  durationMinutes: number
  price: number
}

export type MobileDaySession = {
  bookingId: string
  sessionId: string | null
  patientId: string
  patientName: string
  serviceName: string
  startAt: string
  endAt: string
  therapistId: string | null
  therapistName: string
  locationName: string
  locationAddress: string
  bookingStatus: string
  sessionStatus: string | null
  pill: MobileSessionPill
  phone: string | null
}

export type MobileTodayData = {
  greetingName: string
  dateLabel: string
  timeZone: string
  sessions: MobileDaySession[]
  wrapUpItems: WrapUpQueueItem[]
  therapists: MobileTherapist[]
  canFilterTherapists: boolean
  canManageBookings: boolean
}

export type MobileSessionDetail = MobileDaySession & {
  ageLabel: string
  medicalAid: string
  lastNoteSummary: string
  booking: {
    id: string
    booking_status: string
    start_at: string | null
    end_at: string | null
    duration_minutes: number | null
  }
}

export type MobilePatientProfile = {
  patient: MobilePatientSummary
  nextBookingLabel: string
  outstandingLabel: string
  notes: Array<{ id: string; title: string; dateLabel: string; summary: string }>
  canViewNotes: boolean
  canViewFinance: boolean
}
