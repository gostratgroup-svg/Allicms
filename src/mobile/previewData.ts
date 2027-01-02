import type { WrapUpQueueItem } from '../lib/sessionWrapUp'
import type { MobileDaySession, MobilePatientProfile, MobilePatientSummary, MobileServiceOption, MobileSessionDetail, MobileTherapist } from './types'
import type { MobileWrapUpPreview } from './MobileWrapUp'

export const previewTimeZone = 'Africa/Johannesburg'
export const previewNow = new Date('2027-01-02T08:20:00+02:00')

export const previewTherapists: MobileTherapist[] = [
  { id: 'th-lebo', userId: 'user-lebo', displayName: 'Lebo Mokoena', isActive: true },
  { id: 'th-sam', userId: 'user-sam', displayName: 'Sam Naidoo', isActive: true },
]

export const previewPatients: MobilePatientSummary[] = [
  { id: 'pat-ami', name: 'Ami Cole', phone: '0820001001', email: 'ami.cole@example.test', dateOfBirth: '2018-06-12', patientNumber: 'P-1001' },
  { id: 'pat-ben', name: 'Ben Hart', phone: '0820001002', email: 'ben.hart@example.test', dateOfBirth: '2016-03-04', patientNumber: 'P-1002' },
  { id: 'pat-cara', name: 'Cara Nguyen', phone: '0820001003', email: 'jordan.nguyen@example.test', dateOfBirth: '2019-11-20', patientNumber: 'P-1003' },
]

export const previewServices: MobileServiceOption[] = [
  { id: 'svc-ot', priceListId: 'list-1', name: 'Occupational therapy', durationMinutes: 60, price: 850 },
  { id: 'svc-st', priceListId: 'list-1', name: 'Speech therapy', durationMinutes: 45, price: 780 },
]

export const previewSessions: MobileDaySession[] = [
  {
    bookingId: 'book-cara',
    sessionId: 'ses-cara',
    patientId: 'pat-cara',
    patientName: 'Cara Nguyen',
    serviceName: 'Speech therapy',
    startAt: '2027-01-02T07:30:00+02:00',
    endAt: '2027-01-02T08:15:00+02:00',
    therapistId: 'th-lebo',
    therapistName: 'Lebo Mokoena',
    locationName: 'Harbour Rooms',
    locationAddress: '12 Harbour Road, Cape Town',
    bookingStatus: 'confirmed',
    sessionStatus: 'in_progress',
    pill: 'needs_wrap_up',
    phone: '0820001003',
  },
  {
    bookingId: 'book-ami',
    sessionId: null,
    patientId: 'pat-ami',
    patientName: 'Ami Cole',
    serviceName: 'Occupational therapy',
    startAt: '2027-01-02T09:00:00+02:00',
    endAt: '2027-01-02T10:00:00+02:00',
    therapistId: 'th-lebo',
    therapistName: 'Lebo Mokoena',
    locationName: 'Harbour Rooms',
    locationAddress: '12 Harbour Road, Cape Town',
    bookingStatus: 'confirmed',
    sessionStatus: null,
    pill: 'upcoming',
    phone: '0820001001',
  },
  {
    bookingId: 'book-ben',
    sessionId: 'ses-ben',
    patientId: 'pat-ben',
    patientName: 'Ben Hart',
    serviceName: 'Occupational therapy',
    startAt: '2027-01-02T10:30:00+02:00',
    endAt: '2027-01-02T11:30:00+02:00',
    therapistId: 'th-sam',
    therapistName: 'Sam Naidoo',
    locationName: 'Harbour Rooms',
    locationAddress: '12 Harbour Road, Cape Town',
    bookingStatus: 'checked_in',
    sessionStatus: 'ready',
    pill: 'checked_in',
    phone: '0820001002',
  },
  {
    bookingId: 'book-done',
    sessionId: 'ses-done',
    patientId: 'pat-ami',
    patientName: 'Ami Cole',
    serviceName: 'Feedback session',
    startAt: '2027-01-02T12:00:00+02:00',
    endAt: '2027-01-02T12:30:00+02:00',
    therapistId: 'th-lebo',
    therapistName: 'Lebo Mokoena',
    locationName: 'Harbour Rooms',
    locationAddress: '12 Harbour Road, Cape Town',
    bookingStatus: 'completed',
    sessionStatus: 'completed',
    pill: 'done',
    phone: '0820001001',
  },
]

export const previewWrapUpItems: WrapUpQueueItem[] = [
  {
    sessionId: 'ses-cara',
    bookingId: 'book-cara',
    patientId: 'pat-cara',
    patientName: 'Cara Nguyen',
    startAt: '2027-01-02T07:30:00+02:00',
    endAt: '2027-01-02T08:15:00+02:00',
    sessionStatus: 'in_progress',
    bookingStatus: 'confirmed',
    invoiceStatus: 'draft',
    processNoteOutstanding: true,
  },
]

export const previewSessionDetail: MobileSessionDetail = {
  ...previewSessions[1],
  ageLabel: '8 years old',
  medicalAid: 'Discovery · Classic',
  lastNoteSummary: 'Ami practised pencil grip and completed the copying task with one reminder.',
  booking: {
    id: 'book-ami',
    booking_status: 'confirmed',
    start_at: previewSessions[1].startAt,
    end_at: previewSessions[1].endAt,
    duration_minutes: 60,
  },
}

export const previewProfile: MobilePatientProfile = {
  patient: previewPatients[0],
  nextBookingLabel: '2 Jan 2027, 09:00',
  outstandingLabel: 'R 850.00',
  notes: [
    { id: 'note-1', title: 'Process note', dateLabel: '18 Dec 2026, 09:40', summary: 'Pencil grip practice and a short copying task.' },
  ],
  canViewNotes: true,
  canViewFinance: true,
}

export const previewWrapUp: MobileWrapUpPreview = {
  patientName: 'Cara Nguyen',
  attendance: 'attended',
  lines: [
    { id: 'line-1', procedure_name: 'Speech therapy', procedure_code: 'ST01', icd10_code: '', line_total: 780 },
  ],
  previousIcd10Codes: ['F80.1', 'Z50.1'],
  note: 'Cara used two-word phrases with picture support.',
  issuedSummary: 'Invoice INV-0012 issued.',
}
