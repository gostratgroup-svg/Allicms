import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { useAuthorization } from '../auth/permissions'
import { EmptyState, ErrorState, LoadingState } from '../components/UiState'
import { PencilIcon, SaveIcon } from '../components/icons'
import { Button, Card, SearchBar, StatusBadge } from '../components/ui'
import { showErrorNotice, showSuccessNotice } from '../lib/appNotice'
import { getMonthlyFinanceFlagsByPatient } from '../lib/financeFlags'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { BOOKING_EMAIL_REQUIRED_MESSAGE, bookingEmailProblem, isValidEmailAddress } from '../lib/notifications/bookingContact'
import type { Database, Json } from '../lib/database.types'
import { FinancePage } from './Finance'

type PatientRow = Database['public']['Tables']['patients']['Row']
type PatientInsert = Database['public']['Tables']['patients']['Insert']
type PatientUpdate = Database['public']['Tables']['patients']['Update']
type ResponsiblePartyRow = Database['public']['Tables']['responsible_parties']['Row']
type ResponsiblePartyInsert = Database['public']['Tables']['responsible_parties']['Insert']
type ResponsiblePartyUpdate = Database['public']['Tables']['responsible_parties']['Update']
type PatientAddressRow = Database['public']['Tables']['patient_addresses']['Row']
type PatientAddressInsert = Database['public']['Tables']['patient_addresses']['Insert']
type PatientAddressUpdate = Database['public']['Tables']['patient_addresses']['Update']
type EmergencyContactRow = Database['public']['Tables']['patient_emergency_contacts']['Row']
type EmergencyContactInsert = Database['public']['Tables']['patient_emergency_contacts']['Insert']
type EmergencyContactUpdate = Database['public']['Tables']['patient_emergency_contacts']['Update']
type MedicalInfoRow = Database['public']['Tables']['patient_medical_information']['Row']
type MedicalInfoInsert = Database['public']['Tables']['patient_medical_information']['Insert']
type MedicalInfoUpdate = Database['public']['Tables']['patient_medical_information']['Update']
type PatientAlertRow = Database['public']['Tables']['patient_alerts']['Row']
type PatientAlertInsert = Database['public']['Tables']['patient_alerts']['Insert']
type PatientAlertUpdate = Database['public']['Tables']['patient_alerts']['Update']
type PatientConsentRow = Database['public']['Tables']['patient_consents']['Row']
type PatientConsentInsert = Database['public']['Tables']['patient_consents']['Insert']
type PatientConsentUpdate = Database['public']['Tables']['patient_consents']['Update']
type PatientHistoryEventRow = Database['public']['Tables']['patient_history_events']['Row']
type PatientHistoryEventInsert = Database['public']['Tables']['patient_history_events']['Insert']
type ClinicalNoteRow = Database['public']['Tables']['clinical_notes']['Row']
type BookingSummaryRow = Pick<Database['public']['Tables']['bookings']['Row'], 'id' | 'patient_id' | 'booking_status' | 'start_at' | 'end_at'>
type SessionSummaryRow = Pick<Database['public']['Tables']['sessions']['Row'], 'id' | 'patient_id' | 'session_status'>
type InvoiceFlagRow = Pick<Database['public']['Tables']['invoices']['Row'], 'patient_id' | 'invoice_status' | 'balance_due' | 'issued_at'>

type PatientFormState = {
  patient_number: string
  patient_status: string
  patient_type: string
  title: string
  first_name: string
  last_name: string
  preferred_name: string
  date_of_birth: string
  id_number: string
  gender: string
  language: string
  email: string
  phone: string
  referral_source: string
  active_icd10_code: string
}

type ResponsiblePartyFormState = {
  party_type: string
  relationship_to_patient: string
  full_name: string
  organisation_name: string
  id_number: string
  email: string
  phone: string
  is_primary: boolean
  is_billing_contact: boolean
  account_responsibility_status: string
  medical_aid_member_number: string
  medical_aid_dependant_code: string
}

type AddressFormState = {
  address_line_1: string
  address_line_2: string
  suburb: string
  city: string
  province: string
  postal_code: string
  country: string
}

type EmergencyContactFormState = {
  full_name: string
  phone: string
  relationship_to_patient: string
  email: string
  notes: string
}

type MedicalInfoFormState = {
  has_medical_aid: boolean
  medical_aid_name: string
  medical_aid_number: string
  medical_aid_dependant_code: string
  medical_aid_plan: string
  main_member_name: string
  main_member_id_number: string
  referring_professional: string
  referring_practice: string
  medical_conditions: string
  current_medication: string
  medical_notes: string
}

type AlertFormState = {
  alert_type: string
  severity: string
  title: string
  description: string
  is_active: boolean
  is_patient_visible: boolean
}

type ConsentFormState = {
  consent_type: string
  consent_status: string
  consent_version: string
  consent_text: string
  signed_by_name: string
  signed_by_relationship: string
  source: string
}

type PatientWorkspaceSection = 'overview' | 'details' | 'accounts' | 'notes' | 'history'
type PatientDetailsSection = 'patient' | 'contact' | 'responsible' | 'medical' | 'alerts' | 'consents'
type PatientNotesSection = 'process_notes' | 'session_feedback' | 'reports'
type PatientDetailEditor = 'patient' | 'responsible' | 'address' | 'emergency' | 'medical' | 'alert' | 'consent'

const emptyPatientForm: PatientFormState = {
  patient_number: '',
  patient_status: 'active',
  patient_type: 'unspecified',
  title: '',
  first_name: '',
  last_name: '',
  preferred_name: '',
  date_of_birth: '',
  id_number: '',
  gender: '',
  language: '',
  email: '',
  phone: '',
  referral_source: '',
  active_icd10_code: '',
}

const emptyResponsiblePartyForm: ResponsiblePartyFormState = {
  party_type: 'person',
  relationship_to_patient: '',
  full_name: '',
  organisation_name: '',
  id_number: '',
  email: '',
  phone: '',
  is_primary: true,
  is_billing_contact: true,
  account_responsibility_status: 'active',
  medical_aid_member_number: '',
  medical_aid_dependant_code: '',
}

const emptyAddressForm: AddressFormState = {
  address_line_1: '',
  address_line_2: '',
  suburb: '',
  city: '',
  province: '',
  postal_code: '',
  country: 'South Africa',
}

const emptyEmergencyContactForm: EmergencyContactFormState = {
  full_name: '',
  phone: '',
  relationship_to_patient: '',
  email: '',
  notes: '',
}

const emptyMedicalInfoForm: MedicalInfoFormState = {
  has_medical_aid: false,
  medical_aid_name: '',
  medical_aid_number: '',
  medical_aid_dependant_code: '',
  medical_aid_plan: '',
  main_member_name: '',
  main_member_id_number: '',
  referring_professional: '',
  referring_practice: '',
  medical_conditions: '',
  current_medication: '',
  medical_notes: '',
}

const emptyAlertForm: AlertFormState = {
  alert_type: 'admin',
  severity: 'medium',
  title: '',
  description: '',
  is_active: true,
  is_patient_visible: false,
}

const emptyConsentForm: ConsentFormState = {
  consent_type: 'popia',
  consent_status: 'accepted',
  consent_version: '',
  consent_text: '',
  signed_by_name: '',
  signed_by_relationship: '',
  source: 'internal',
}

const patientStatuses = ['active', 'inactive']
const patientTypes = ['adult', 'teen', 'child', 'other', 'unspecified']
const partyTypes = ['person', 'organisation', 'employer', 'school', 'medical_aid_member', 'third_party']
const accountStatuses = ['active', 'inactive', 'pending_review']
const alertTypes = ['allergy', 'medical', 'risk', 'consent', 'intake', 'finance', 'admin', 'clinical', 'other']
const alertSeverities = ['info', 'low', 'medium', 'high', 'critical']
const consentStatuses = ['pending', 'accepted', 'declined', 'revoked', 'expired']
const consentTypes = ['popia', 'treatment', 'assessment', 'communication', 'financial_responsibility', 'other']
const consentSources = ['internal', 'patient_link', 'imported']
const patientWorkspaceSections: Array<{ id: PatientWorkspaceSection; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'details', label: 'Personal Details' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'notes', label: 'Notes' },
  { id: 'history', label: 'History' },
]
const patientDetailsSections: Array<{ id: PatientDetailsSection; label: string }> = [
  { id: 'patient', label: 'Patient' },
  { id: 'contact', label: 'Contact and Address' },
  { id: 'responsible', label: 'Responsible Party' },
  { id: 'medical', label: 'Medical Aid' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'consents', label: 'Consents' },
]
const patientNotesSections: Array<{ id: PatientNotesSection; label: string }> = [
  { id: 'process_notes', label: 'Process Notes' },
  { id: 'session_feedback', label: 'Session Feedback' },
  { id: 'reports', label: 'Reports' },
]

function emptyToNull(value: string) {
  const trimmedValue = value.trim()
  return trimmedValue.length > 0 ? trimmedValue : null
}

function formatLabel(value: string) {
  return value.replaceAll('_', ' ')
}

function formatPatientName(patient: PatientRow) {
  return `${patient.first_name} ${patient.last_name}`.trim()
}

function getPatientStatus(status: string) {
  return ['inactive', 'archived', 'merged'].includes(status) ? 'inactive' : 'active'
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return 'Not recorded'
  return new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

function isValidEmail(value: string) {
  return !value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

function isValidPhone(value: string) {
  return !value.trim() || /^[0-9+\-()\s]{7,}$/.test(value.trim())
}

function isFutureDate(value: string) {
  return Boolean(value) && new Date(value) > new Date()
}

function valuesMatch(left: string | null | undefined, right: string | null | undefined) {
  return (left ?? '') === (right ?? '')
}

function formFromPatient(patient: PatientRow | null): PatientFormState {
  if (!patient) return emptyPatientForm

  return {
    patient_number: patient.patient_number ?? '',
    patient_status: getPatientStatus(patient.patient_status),
    patient_type: patient.patient_type,
    title: patient.title ?? '',
    first_name: patient.first_name,
    last_name: patient.last_name,
    preferred_name: patient.preferred_name ?? '',
    date_of_birth: patient.date_of_birth ?? '',
    id_number: patient.id_number ?? '',
    gender: patient.gender ?? '',
    language: patient.language ?? '',
    email: patient.email ?? '',
    phone: patient.phone ?? '',
    referral_source: patient.referral_source ?? '',
    active_icd10_code: patient.active_icd10_code ?? '',
  }
}

function formFromResponsibleParty(party: ResponsiblePartyRow | null): ResponsiblePartyFormState {
  if (!party) return emptyResponsiblePartyForm

  return {
    party_type: party.party_type,
    relationship_to_patient: party.relationship_to_patient ?? '',
    full_name: party.full_name,
    organisation_name: party.organisation_name ?? '',
    id_number: party.id_number ?? '',
    email: party.email ?? '',
    phone: party.phone ?? '',
    is_primary: party.is_primary,
    is_billing_contact: party.is_billing_contact,
    account_responsibility_status: party.account_responsibility_status,
    medical_aid_member_number: party.medical_aid_member_number ?? '',
    medical_aid_dependant_code: party.medical_aid_dependant_code ?? '',
  }
}

function formFromAddress(address: PatientAddressRow | null): AddressFormState {
  if (!address) return emptyAddressForm

  return {
    address_line_1: address.address_line_1 ?? '',
    address_line_2: address.address_line_2 ?? '',
    suburb: address.suburb ?? '',
    city: address.city ?? '',
    province: address.province ?? '',
    postal_code: address.postal_code ?? '',
    country: address.country,
  }
}

function formFromEmergencyContact(contact: EmergencyContactRow | null): EmergencyContactFormState {
  if (!contact) return emptyEmergencyContactForm

  return {
    full_name: contact.full_name,
    phone: contact.phone,
    relationship_to_patient: contact.relationship_to_patient ?? '',
    email: contact.email ?? '',
    notes: contact.notes ?? '',
  }
}

function formFromMedicalInfo(info: MedicalInfoRow | null): MedicalInfoFormState {
  if (!info) return emptyMedicalInfoForm

  return {
    has_medical_aid: info.has_medical_aid,
    medical_aid_name: info.medical_aid_name ?? '',
    medical_aid_number: info.medical_aid_number ?? '',
    medical_aid_dependant_code: info.medical_aid_dependant_code ?? '',
    medical_aid_plan: info.medical_aid_plan ?? '',
    main_member_name: info.main_member_name ?? '',
    main_member_id_number: info.main_member_id_number ?? '',
    referring_professional: info.referring_professional ?? '',
    referring_practice: info.referring_practice ?? '',
    medical_conditions: info.medical_conditions ?? '',
    current_medication: info.current_medication ?? '',
    medical_notes: info.medical_notes ?? '',
  }
}

function formFromAlert(alert: PatientAlertRow | null): AlertFormState {
  if (!alert) return emptyAlertForm

  return {
    alert_type: alert.alert_type,
    severity: alert.severity,
    title: alert.title,
    description: alert.description ?? '',
    is_active: alert.is_active,
    is_patient_visible: alert.is_patient_visible,
  }
}

function formFromConsent(consent: PatientConsentRow | null): ConsentFormState {
  if (!consent) return emptyConsentForm

  return {
    consent_type: consent.consent_type,
    consent_status: consent.consent_status,
    consent_version: consent.consent_version ?? '',
    consent_text: consent.consent_text ?? '',
    signed_by_name: consent.signed_by_name ?? '',
    signed_by_relationship: consent.signed_by_relationship ?? '',
    source: consent.source,
  }
}

function toPatientPayload(formState: PatientFormState, actorProfileId: string | null): Omit<PatientInsert, 'tenant_id'> {
  return {
    patient_number: emptyToNull(formState.patient_number),
    patient_status: formState.patient_status,
    patient_type: formState.patient_type,
    title: emptyToNull(formState.title),
    first_name: formState.first_name.trim(),
    last_name: formState.last_name.trim(),
    preferred_name: emptyToNull(formState.preferred_name),
    date_of_birth: formState.date_of_birth || null,
    id_number: emptyToNull(formState.id_number),
    gender: emptyToNull(formState.gender),
    language: emptyToNull(formState.language),
    email: emptyToNull(formState.email),
    phone: emptyToNull(formState.phone),
    referral_source: emptyToNull(formState.referral_source),
    active_icd10_code: emptyToNull(formState.active_icd10_code),
    updated_by_profile_id: actorProfileId,
  }
}

function getJsonText(metadata: Json, key: string) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return ''
  const value = metadata[key]
  return typeof value === 'string' ? value : ''
}

export function PatientsPage() {
  const [searchParams] = useSearchParams()
  const { activeTenant, profile } = useAuth()
  const authorization = useAuthorization()
  const canEditPatients = authorization.hasPermission('tenant.patients.manage')
  const canEditFinanceContact = authorization.hasPermission('tenant.patients.manage', 'tenant.finance.manage')
  const canEditMedical = authorization.hasPermission('tenant.clinical.manage')
  const canViewClinical = authorization.hasPermission('tenant.clinical.view') && !authorization.isSuperAdmin
  const canViewFinance = authorization.hasPermission('tenant.finance.view') && !authorization.isSuperAdmin
  const canViewBookings = authorization.hasPermission('tenant.bookings.view') && !authorization.isSuperAdmin
  const canReadCareDetails = authorization.hasRole('admin', 'receptionist', 'therapist')
  const canEditInternalNote = authorization.hasRole('admin')
  const [patients, setPatients] = useState<PatientRow[]>([])
  const [responsibleParties, setResponsibleParties] = useState<ResponsiblePartyRow[]>([])
  const [addresses, setAddresses] = useState<PatientAddressRow[]>([])
  const [emergencyContacts, setEmergencyContacts] = useState<EmergencyContactRow[]>([])
  const [medicalInformation, setMedicalInformation] = useState<MedicalInfoRow[]>([])
  const [alerts, setAlerts] = useState<PatientAlertRow[]>([])
  const [consents, setConsents] = useState<PatientConsentRow[]>([])
  const [historyEvents, setHistoryEvents] = useState<PatientHistoryEventRow[]>([])
  const [clinicalNotes, setClinicalNotes] = useState<ClinicalNoteRow[]>([])
  const [bookingSummaries, setBookingSummaries] = useState<BookingSummaryRow[]>([])
  const [sessionSummaries, setSessionSummaries] = useState<SessionSummaryRow[]>([])
  const [invoiceFlagRows, setInvoiceFlagRows] = useState<InvoiceFlagRow[]>([])
  const [billingFlagMetadata, setBillingFlagMetadata] = useState<Json | null>(null)
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null)
  const [selectedSection, setSelectedSection] = useState<PatientWorkspaceSection>('overview')
  const [selectedDetailsSection, setSelectedDetailsSection] = useState<PatientDetailsSection>('patient')
  const [selectedNotesSection, setSelectedNotesSection] = useState<PatientNotesSection>('process_notes')
  const [selectedAlertId, setSelectedAlertId] = useState<string | null>(null)
  const [selectedConsentId, setSelectedConsentId] = useState<string | null>(null)
  const [patientForm, setPatientForm] = useState<PatientFormState>(emptyPatientForm)
  const [responsiblePartyForm, setResponsiblePartyForm] = useState<ResponsiblePartyFormState>(emptyResponsiblePartyForm)
  const [addressForm, setAddressForm] = useState<AddressFormState>(emptyAddressForm)
  const [emergencyForm, setEmergencyForm] = useState<EmergencyContactFormState>(emptyEmergencyContactForm)
  const [medicalForm, setMedicalForm] = useState<MedicalInfoFormState>(emptyMedicalInfoForm)
  const [alertForm, setAlertForm] = useState<AlertFormState>(emptyAlertForm)
  const [consentForm, setConsentForm] = useState<ConsentFormState>(emptyConsentForm)
  const [searchTerm, setSearchTerm] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [savingPatient, setSavingPatient] = useState(false)
  const [savingRelated, setSavingRelated] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [internalNoteDraft, setInternalNoteDraft] = useState('')
  const [editingInternalNote, setEditingInternalNote] = useState(false)
  const [savingInternalNote, setSavingInternalNote] = useState(false)
  const [editingDetail, setEditingDetail] = useState<PatientDetailEditor | null>(null)

  useEffect(() => {
    if (saveError) showErrorNotice(saveError)
  }, [saveError])

  useEffect(() => {
    if (successMessage) showSuccessNotice(successMessage)
  }, [successMessage])

  const selectedPatient = useMemo(
    () => patients.find((patient) => patient.id === selectedPatientId) ?? null,
    [patients, selectedPatientId],
  )
  const selectedResponsibleParty = useMemo(
    () => responsibleParties.find((party) => party.patient_id === selectedPatientId && party.is_primary) ?? responsibleParties.find((party) => party.patient_id === selectedPatientId) ?? null,
    [responsibleParties, selectedPatientId],
  )
  const selectedAddress = useMemo(
    () => addresses.find((address) => address.patient_id === selectedPatientId && address.is_primary) ?? addresses.find((address) => address.patient_id === selectedPatientId) ?? null,
    [addresses, selectedPatientId],
  )
  const selectedEmergencyContact = useMemo(
    () => emergencyContacts.find((contact) => contact.patient_id === selectedPatientId && contact.is_primary) ?? emergencyContacts.find((contact) => contact.patient_id === selectedPatientId) ?? null,
    [emergencyContacts, selectedPatientId],
  )
  const selectedMedicalInfo = useMemo(
    () => medicalInformation.find((info) => info.patient_id === selectedPatientId) ?? null,
    [medicalInformation, selectedPatientId],
  )
  const selectedPatientAlerts = useMemo(
    () => alerts.filter((alert) => alert.patient_id === selectedPatientId),
    [alerts, selectedPatientId],
  )
  const selectedPatientConsents = useMemo(
    () => consents.filter((consent) => consent.patient_id === selectedPatientId),
    [consents, selectedPatientId],
  )
  const selectedPatientHistory = useMemo(
    () => historyEvents.filter((event) => event.patient_id === selectedPatientId),
    [historyEvents, selectedPatientId],
  )
  const selectedInternalPatientNote = useMemo(
    () => selectedPatientHistory
      .filter((event) => (
        event.event_type === 'internal_patient_note'
        && event.is_patient_visible === false
        && (getJsonText(event.metadata, 'note_kind') === 'initial_patient_note' || event.source_table === 'patients')
      ))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null,
    [selectedPatientHistory],
  )
  const selectedPatientProcessNotes = useMemo(
    () => clinicalNotes
      .filter((note) => note.patient_id === selectedPatientId && note.note_type === 'process_note')
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [clinicalNotes, selectedPatientId],
  )
  const selectedPatientProcessNoteSkips = useMemo(
    () => selectedPatientHistory.filter((event) => event.event_type === 'process_note_skipped'),
    [selectedPatientHistory],
  )
  const selectedPatientSessionFeedback = useMemo(
    () => clinicalNotes
      .filter((note) => note.patient_id === selectedPatientId && note.note_type === 'session_feedback')
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [clinicalNotes, selectedPatientId],
  )
  const selectedPatientReports = useMemo(
    () => clinicalNotes
      .filter((note) => note.patient_id === selectedPatientId && note.note_type === 'report_note')
      .sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [clinicalNotes, selectedPatientId],
  )
  const selectedAlert = useMemo(
    () => selectedPatientAlerts.find((alert) => alert.id === selectedAlertId) ?? null,
    [selectedAlertId, selectedPatientAlerts],
  )
  const selectedConsent = useMemo(
    () => selectedPatientConsents.find((consent) => consent.id === selectedConsentId) ?? null,
    [selectedConsentId, selectedPatientConsents],
  )
  const selectedCompletedSessionCount = useMemo(
    () => sessionSummaries.filter((session) => session.patient_id === selectedPatientId && session.session_status === 'completed').length,
    [selectedPatientId, sessionSummaries],
  )
  const selectedUpcomingBookingCount = useMemo(() => {
    const now = Date.now()
    return bookingSummaries.filter((booking) => (
      booking.patient_id === selectedPatientId
      && Boolean(booking.start_at)
      && new Date(booking.start_at ?? '').getTime() > now
      && !['cancelled', 'no_show', 'completed'].includes(booking.booking_status)
    )).length
  }, [bookingSummaries, selectedPatientId])
  const financeFlagByPatientId = useMemo(() => getMonthlyFinanceFlagsByPatient({
    invoices: invoiceFlagRows,
    billingMetadata: billingFlagMetadata,
    timeZone: activeTenant?.time_zone,
  }), [activeTenant?.time_zone, billingFlagMetadata, invoiceFlagRows])
  const selectedPatientFinanceFlag = selectedPatientId ? financeFlagByPatientId.get(selectedPatientId) ?? null : null
  const filteredPatients = useMemo(() => {
    const normalizedSearch = searchTerm.trim().toLowerCase()

    return patients.filter((patient) => {
      const matchesStatus = statusFilter === 'all' || getPatientStatus(patient.patient_status) === statusFilter
      const matchesSearch = !normalizedSearch
        || formatPatientName(patient).toLowerCase().includes(normalizedSearch)
        || (patient.patient_number ?? '').toLowerCase().includes(normalizedSearch)
        || (patient.phone ?? '').toLowerCase().includes(normalizedSearch)
        || (patient.email ?? '').toLowerCase().includes(normalizedSearch)

      return matchesStatus && matchesSearch
    })
  }, [patients, searchTerm, statusFilter])
  const isPatientReadOnly = !canEditPatients || savingPatient || editingDetail !== 'patient'
  const isResponsibleReadOnly = !canEditFinanceContact || savingRelated || !selectedPatientId || editingDetail !== 'responsible'
  const isAddressReadOnly = !canEditFinanceContact || savingRelated || !selectedPatientId || editingDetail !== 'address'
  const isEmergencyReadOnly = !canEditPatients || savingRelated || !selectedPatientId || editingDetail !== 'emergency'
  const isMedicalReadOnly = !canEditMedical || savingRelated || !selectedPatientId || editingDetail !== 'medical'
  const isAlertReadOnly = !canEditMedical || savingRelated || !selectedPatientId || editingDetail !== 'alert'
  const isConsentReadOnly = !canEditPatients || savingRelated || !selectedPatientId || editingDetail !== 'consent'

  useEffect(() => {
    if (!activeTenant?.id) {
      setLoading(false)
      setLoadError('No active tenant workspace is selected.')
      return
    }

    if (!supabase) {
      setLoading(false)
      setLoadError('Supabase is not configured for this environment.')
      return
    }

    let isMounted = true
    const supabaseClient = supabase
    const tenantId = activeTenant.id

    async function loadPatientData() {
      setLoading(true)
      setLoadError('')
      setSaveError('')
      setSuccessMessage('')

      const restrictedEmptyResult = Promise.resolve({ data: [], error: null })
      const restrictedEmptySingleResult = Promise.resolve({ data: null, error: null })
      const [patientsResult, responsiblePartiesResult, addressesResult, emergencyContactsResult, medicalResult, alertsResult, consentsResult, historyResult, clinicalNotesResult, bookingsResult, sessionsResult, invoicesResult, billingSettingsResult] = await Promise.all([
        supabaseClient
          .from('patients')
          .select('id, tenant_id, patient_number, patient_status, patient_type, title, first_name, last_name, preferred_name, date_of_birth, id_number, gender, language, email, phone, referral_source, active_icd10_code, assigned_therapist_profile_id, intake_sent_at, intake_started_at, intake_completed_at, reviewed_at, archived_at, archive_reason, merged_into_patient_id, metadata, created_by_profile_id, updated_by_profile_id, deleted_at, created_at, updated_at')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .order('last_name', { ascending: true })
          .order('first_name', { ascending: true }),
        supabaseClient
          .from('responsible_parties')
          .select('id, tenant_id, patient_id, party_type, relationship_to_patient, full_name, organisation_name, id_number, email, phone, is_primary, is_billing_contact, account_responsibility_status, medical_aid_member_number, medical_aid_dependant_code, metadata, created_by_profile_id, updated_by_profile_id, deleted_at, created_at, updated_at')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null),
        supabaseClient
          .from('patient_addresses')
          .select('id, tenant_id, patient_id, responsible_party_id, address_owner_type, address_type, address_line_1, address_line_2, suburb, city, province, postal_code, country, is_primary, metadata, created_by_profile_id, updated_by_profile_id, deleted_at, created_at, updated_at')
          .eq('tenant_id', tenantId)
          .eq('address_owner_type', 'patient')
          .is('deleted_at', null),
        supabaseClient
          .from('patient_emergency_contacts')
          .select('id, tenant_id, patient_id, full_name, phone, relationship_to_patient, email, notes, is_primary, metadata, created_by_profile_id, updated_by_profile_id, deleted_at, created_at, updated_at')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null),
        canReadCareDetails
          ? supabaseClient
              .from('patient_medical_information')
              .select('id, tenant_id, patient_id, has_medical_aid, medical_aid_name, medical_aid_number, medical_aid_dependant_code, medical_aid_plan, main_member_name, main_member_id_number, referring_professional, referring_practice, medical_conditions, current_medication, medical_notes, metadata, created_by_profile_id, updated_by_profile_id, deleted_at, created_at, updated_at')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
          : restrictedEmptyResult,
        canReadCareDetails
          ? supabaseClient
              .from('patient_alerts')
              .select('id, tenant_id, patient_id, alert_type, severity, title, description, is_active, is_patient_visible, resolved_at, resolved_by_profile_id, metadata, created_by_profile_id, updated_by_profile_id, deleted_at, created_at, updated_at')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
          : restrictedEmptyResult,
        canReadCareDetails
          ? supabaseClient
              .from('patient_consents')
              .select('id, tenant_id, patient_id, responsible_party_id, consent_type, consent_status, consent_version, consent_text, signed_by_name, signed_by_relationship, signature_url, accepted_at, revoked_at, source, metadata, created_by_profile_id, updated_by_profile_id, deleted_at, created_at, updated_at')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
          : restrictedEmptyResult,
        supabaseClient
          .from('patient_history_events')
          .select('id, tenant_id, patient_id, event_type, event_title, event_body, source_table, source_id, is_patient_visible, patient_visible_title, patient_visible_body, occurred_at, created_by_profile_id, metadata, deleted_at, created_at, updated_at')
          .eq('tenant_id', tenantId)
          .is('deleted_at', null)
          .order('occurred_at', { ascending: false }),
        canViewClinical
          ? supabaseClient
              .from('clinical_notes')
              .select('*')
              .eq('tenant_id', tenantId)
              .in('note_type', ['process_note', 'session_feedback', 'report_note'])
              .is('deleted_at', null)
              .order('created_at', { ascending: false })
          : restrictedEmptyResult,
        canViewBookings
          ? supabaseClient
              .from('bookings')
              .select('id, patient_id, booking_status, start_at, end_at')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
          : restrictedEmptyResult,
        canViewBookings || canViewClinical
          ? supabaseClient
              .from('sessions')
              .select('id, patient_id, session_status')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
          : restrictedEmptyResult,
        canViewFinance
          ? supabaseClient
              .from('invoices')
              .select('patient_id, invoice_status, balance_due, issued_at')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
          : restrictedEmptyResult,
        canViewFinance
          ? supabaseClient
              .from('billing_settings')
              .select('metadata')
              .eq('tenant_id', tenantId)
              .is('deleted_at', null)
              .maybeSingle()
          : restrictedEmptySingleResult,
      ])

      if (!isMounted) return

      const firstError = patientsResult.error || responsiblePartiesResult.error || addressesResult.error || emergencyContactsResult.error || medicalResult.error || alertsResult.error || consentsResult.error || historyResult.error || clinicalNotesResult.error || bookingsResult.error || sessionsResult.error || invoicesResult.error || billingSettingsResult.error
      if (firstError) {
        setLoadError(firstError.message)
        setLoading(false)
        return
      }

      const nextPatients = (patientsResult.data ?? []) as PatientRow[]
      setPatients(nextPatients)
      setResponsibleParties((responsiblePartiesResult.data ?? []) as ResponsiblePartyRow[])
      setAddresses((addressesResult.data ?? []) as PatientAddressRow[])
      setEmergencyContacts((emergencyContactsResult.data ?? []) as EmergencyContactRow[])
      setMedicalInformation((medicalResult.data ?? []) as MedicalInfoRow[])
      setAlerts((alertsResult.data ?? []) as PatientAlertRow[])
      setConsents((consentsResult.data ?? []) as PatientConsentRow[])
      setHistoryEvents((historyResult.data ?? []) as PatientHistoryEventRow[])
      setClinicalNotes((clinicalNotesResult.data ?? []) as ClinicalNoteRow[])
      setBookingSummaries((bookingsResult.data ?? []) as BookingSummaryRow[])
      setSessionSummaries((sessionsResult.data ?? []) as SessionSummaryRow[])
      setInvoiceFlagRows((invoicesResult.data ?? []) as InvoiceFlagRow[])
      setBillingFlagMetadata(billingSettingsResult.data?.metadata ?? null)
      const firstPatient = nextPatients[0] ?? null
      setSelectedPatientId(firstPatient?.id ?? null)
      setPatientForm(formFromPatient(firstPatient))
      setLoading(false)
    }

    loadPatientData()

    return () => {
      isMounted = false
    }
  }, [activeTenant?.id, canReadCareDetails, canViewBookings, canViewClinical, canViewFinance])

  useEffect(() => {
    const requestedPatientId = searchParams.get('patient')
    if (requestedPatientId && patients.some((patient) => patient.id === requestedPatientId)) {
      setSelectedPatientId(requestedPatientId)
    }
  }, [patients, searchParams])

  useEffect(() => {
    setPatientForm(formFromPatient(selectedPatient))
    setResponsiblePartyForm(formFromResponsibleParty(selectedResponsibleParty))
    setAddressForm(formFromAddress(selectedAddress))
    setEmergencyForm(formFromEmergencyContact(selectedEmergencyContact))
    setMedicalForm(formFromMedicalInfo(selectedMedicalInfo))
    setAlertForm(formFromAlert(selectedAlert))
    setConsentForm(formFromConsent(selectedConsent))
  }, [selectedAddress, selectedAlert, selectedConsent, selectedEmergencyContact, selectedMedicalInfo, selectedPatient, selectedResponsibleParty])

  useEffect(() => {
    setInternalNoteDraft(selectedInternalPatientNote?.event_body ?? '')
    setEditingInternalNote(false)
  }, [selectedInternalPatientNote])

  const updatePatientField = <Field extends keyof PatientFormState>(field: Field, value: PatientFormState[Field]) => {
    setPatientForm((currentFormState) => ({ ...currentFormState, [field]: value }))
    setSaveError('')
    setSuccessMessage('')
  }

  const selectPatient = (patient: PatientRow) => {
    setSelectedPatientId(patient.id)
    setSelectedSection('overview')
    setSelectedDetailsSection('patient')
    setSelectedNotesSection('process_notes')
    setSelectedAlertId(null)
    setSelectedConsentId(null)
    setEditingDetail(null)
    setSaveError('')
    setSuccessMessage('')
  }

  const recordHistoryEvent = async (
    patientId: string,
    event: Omit<PatientHistoryEventInsert, 'tenant_id' | 'patient_id'>,
  ) => {
    if (!activeTenant?.id || !supabase) return

    const result = await supabase
      .from('patient_history_events')
      .insert({
        ...event,
        tenant_id: activeTenant.id,
        patient_id: patientId,
        created_by_profile_id: profile?.id ?? null,
      })
      .select()
      .single()

    if (!result.error && result.data) {
      setHistoryEvents((currentEvents) => [result.data as PatientHistoryEventRow, ...currentEvents])
    }
  }

  const saveInternalPatientNote = async () => {
    if (!activeTenant?.id || !selectedPatientId || !supabase || !canEditInternalNote) return
    const noteText = internalNoteDraft.trim()
    if (!noteText) {
      setSaveError('Add the internal note before saving.')
      return
    }

    setSavingInternalNote(true)
    setSaveError('')
    setSuccessMessage('')
    const editedAt = new Date().toISOString()
    const existingMetadata = selectedInternalPatientNote?.metadata
    const metadata = existingMetadata && typeof existingMetadata === 'object' && !Array.isArray(existingMetadata)
      ? existingMetadata
      : {}

    const result = selectedInternalPatientNote
      ? await supabase
          .from('patient_history_events')
          .update({
            event_body: noteText,
            metadata: {
              ...metadata,
              note_kind: 'initial_patient_note',
              visibility: 'internal',
              last_edited_at: editedAt,
              last_edited_by_profile_id: profile?.id ?? null,
            },
          })
          .eq('id', selectedInternalPatientNote.id)
          .eq('tenant_id', activeTenant.id)
          .eq('patient_id', selectedPatientId)
          .eq('is_patient_visible', false)
          .select()
          .single()
      : await supabase
          .from('patient_history_events')
          .insert({
            tenant_id: activeTenant.id,
            patient_id: selectedPatientId,
            event_type: 'internal_patient_note',
            event_title: 'Internal patient note',
            event_body: noteText,
            source_table: 'patients',
            source_id: selectedPatientId,
            is_patient_visible: false,
            metadata: {
              source: 'patient_overview',
              note_kind: 'initial_patient_note',
              visibility: 'internal',
            },
            created_by_profile_id: profile?.id ?? null,
          } satisfies PatientHistoryEventInsert)
          .select()
          .single()

    setSavingInternalNote(false)
    if (result.error || !result.data) {
      setSaveError(result.error?.message ?? 'The internal patient note could not be saved.')
      return
    }

    const savedNote = result.data as PatientHistoryEventRow
    setHistoryEvents((currentEvents) => selectedInternalPatientNote
      ? currentEvents.map((event) => event.id === savedNote.id ? savedNote : event)
      : [savedNote, ...currentEvents])
    setInternalNoteDraft(savedNote.event_body ?? '')
    setEditingInternalNote(false)
    setSuccessMessage('Internal patient note saved.')
  }

  const savePatient = async () => {
    if (!activeTenant?.id || !supabase || !canEditPatients || !selectedPatient) return

    if (!patientForm.first_name.trim() || !patientForm.last_name.trim()) {
      setSaveError('Patient first name and last name are required.')
      return
    }
    if (!isValidEmail(patientForm.email)) {
      setSaveError('Please enter a valid patient email address.')
      return
    }
    const patientEmailProblem = bookingEmailProblem(
      { email: patientForm.email, patientType: patientForm.patient_type },
      responsibleParties.filter((party) => party.patient_id === selectedPatient.id).map((party) => ({
        email: party.email,
        isBillingContact: party.is_billing_contact,
        isPrimary: party.is_primary,
        relationship: party.relationship_to_patient,
      })),
    )
    if (patientEmailProblem) {
      setSaveError(patientEmailProblem)
      return
    }
    if (!isValidPhone(patientForm.phone)) {
      setSaveError('Please enter a valid patient phone number.')
      return
    }
    if (isFutureDate(patientForm.date_of_birth)) {
      setSaveError('Date of birth cannot be in the future.')
      return
    }

    setSavingPatient(true)
    setSaveError('')
    setSuccessMessage('')

    const previousStatus = selectedPatient.patient_status
    const payload = toPatientPayload(patientForm, profile?.id ?? null)
    if (selectedPatient && valuesMatch(payload.patient_number, selectedPatient.patient_number)
      && valuesMatch(payload.patient_status, selectedPatient.patient_status)
      && valuesMatch(payload.patient_type, selectedPatient.patient_type)
      && valuesMatch(payload.title, selectedPatient.title)
      && valuesMatch(payload.first_name, selectedPatient.first_name)
      && valuesMatch(payload.last_name, selectedPatient.last_name)
      && valuesMatch(payload.preferred_name, selectedPatient.preferred_name)
      && valuesMatch(payload.date_of_birth, selectedPatient.date_of_birth)
      && valuesMatch(payload.id_number, selectedPatient.id_number)
      && valuesMatch(payload.gender, selectedPatient.gender)
      && valuesMatch(payload.language, selectedPatient.language)
      && valuesMatch(payload.email, selectedPatient.email)
      && valuesMatch(payload.phone, selectedPatient.phone)
      && valuesMatch(payload.referral_source, selectedPatient.referral_source)
      && valuesMatch(payload.active_icd10_code, selectedPatient.active_icd10_code)) {
      setSuccessMessage('No patient changes to save.')
      setSavingPatient(false)
      setEditingDetail(null)
      return
    }

    const result = await supabase
      .from('patients')
      .update(payload satisfies PatientUpdate)
      .eq('id', selectedPatient.id)
      .eq('tenant_id', activeTenant.id)
      .select()
      .single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingPatient(false)
      return
    }

    const savedPatient = result.data as PatientRow
    setPatients((currentPatients) => currentPatients
      .map((patient) => (patient.id === savedPatient.id ? savedPatient : patient))
      .sort((a, b) => a.last_name.localeCompare(b.last_name) || a.first_name.localeCompare(b.first_name)))
    setSelectedPatientId(savedPatient.id)
    setPatientForm(formFromPatient(savedPatient))
    setSuccessMessage('Patient updated.')
    await recordHistoryEvent(savedPatient.id, {
      event_type: previousStatus !== savedPatient.patient_status ? 'patient_status_changed' : 'patient_updated',
      event_title: previousStatus !== savedPatient.patient_status ? 'Patient status changed' : 'Patient updated',
      event_body: previousStatus !== savedPatient.patient_status
        ? `Status changed from ${formatLabel(previousStatus ?? 'unknown')} to ${formatLabel(savedPatient.patient_status)}.`
        : `${formatPatientName(savedPatient)} was updated.`,
      source_table: 'patients',
      source_id: savedPatient.id,
      is_patient_visible: false,
      metadata: {},
    })
    setSavingPatient(false)
    setEditingDetail(null)
  }

  const saveResponsibleParty = async () => {
    if (!activeTenant?.id || !supabase || !selectedPatientId || !canEditFinanceContact) return

    if (!responsiblePartyForm.full_name.trim()) {
      setSaveError('Responsible party name is required.')
      return
    }
    if (!isValidEmail(responsiblePartyForm.email)) {
      setSaveError('Please enter a valid responsible party email address.')
      return
    }
    if (selectedPatient) {
      const nextContacts = responsibleParties
        .filter((party) => party.patient_id === selectedPatient.id && party.id !== selectedResponsibleParty?.id)
        .map((party) => ({
          email: party.email,
          isBillingContact: party.is_billing_contact,
          isPrimary: party.is_primary,
          relationship: party.relationship_to_patient,
        }))
      nextContacts.push({
        email: responsiblePartyForm.email,
        isBillingContact: responsiblePartyForm.is_billing_contact,
        isPrimary: responsiblePartyForm.is_primary,
        relationship: responsiblePartyForm.relationship_to_patient,
      })
      const contactEmailProblem = bookingEmailProblem(
        { email: selectedPatient.email, patientType: selectedPatient.patient_type },
        nextContacts,
      )
      if (contactEmailProblem && !isValidEmailAddress(selectedPatient.email)) {
        setSaveError(BOOKING_EMAIL_REQUIRED_MESSAGE)
        return
      }
    }
    if (!isValidPhone(responsiblePartyForm.phone)) {
      setSaveError('Please enter a valid responsible party phone number.')
      return
    }

    setSavingRelated(true)
    setSaveError('')
    setSuccessMessage('')

    const payload: Omit<ResponsiblePartyInsert, 'tenant_id' | 'patient_id'> = {
      party_type: responsiblePartyForm.party_type,
      relationship_to_patient: emptyToNull(responsiblePartyForm.relationship_to_patient),
      full_name: responsiblePartyForm.full_name.trim(),
      organisation_name: emptyToNull(responsiblePartyForm.organisation_name),
      id_number: emptyToNull(responsiblePartyForm.id_number),
      email: emptyToNull(responsiblePartyForm.email),
      phone: emptyToNull(responsiblePartyForm.phone),
      is_primary: responsiblePartyForm.is_primary,
      is_billing_contact: responsiblePartyForm.is_billing_contact,
      account_responsibility_status: responsiblePartyForm.account_responsibility_status,
      medical_aid_member_number: emptyToNull(responsiblePartyForm.medical_aid_member_number),
      medical_aid_dependant_code: emptyToNull(responsiblePartyForm.medical_aid_dependant_code),
      updated_by_profile_id: profile?.id ?? null,
    }

    const result = selectedResponsibleParty?.id
      ? await supabase.from('responsible_parties').update(payload satisfies ResponsiblePartyUpdate).eq('id', selectedResponsibleParty.id).eq('tenant_id', activeTenant.id).select().single()
      : await supabase.from('responsible_parties').insert({ ...payload, tenant_id: activeTenant.id, patient_id: selectedPatientId, created_by_profile_id: profile?.id ?? null }).select().single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingRelated(false)
      return
    }

    const savedParty = result.data as ResponsiblePartyRow
    setResponsibleParties((currentParties) => selectedResponsibleParty?.id
      ? currentParties.map((party) => (party.id === savedParty.id ? savedParty : party))
      : [...currentParties, savedParty])
    setSuccessMessage(selectedResponsibleParty?.id ? 'Responsible party updated.' : 'Responsible party created.')
    await recordHistoryEvent(selectedPatientId, {
      event_type: selectedResponsibleParty?.id ? 'responsible_party_updated' : 'responsible_party_added',
      event_title: selectedResponsibleParty?.id ? 'Responsible party updated' : 'Responsible party added',
      event_body: `${savedParty.full_name} was ${selectedResponsibleParty?.id ? 'updated' : 'added'} as responsible party.`,
      source_table: 'responsible_parties',
      source_id: savedParty.id,
      is_patient_visible: false,
      metadata: {},
    })
    setSavingRelated(false)
    setEditingDetail(null)
  }

  const saveAddress = async () => {
    if (!activeTenant?.id || !supabase || !selectedPatientId || !canEditFinanceContact) return

    setSavingRelated(true)
    setSaveError('')
    setSuccessMessage('')

    const payload: Omit<PatientAddressInsert, 'tenant_id'> = {
      patient_id: selectedPatientId,
      responsible_party_id: null,
      address_owner_type: 'patient',
      address_type: 'residential',
      address_line_1: emptyToNull(addressForm.address_line_1),
      address_line_2: emptyToNull(addressForm.address_line_2),
      suburb: emptyToNull(addressForm.suburb),
      city: emptyToNull(addressForm.city),
      province: emptyToNull(addressForm.province),
      postal_code: emptyToNull(addressForm.postal_code),
      country: addressForm.country,
      is_primary: true,
      updated_by_profile_id: profile?.id ?? null,
    }

    const result = selectedAddress?.id
      ? await supabase.from('patient_addresses').update(payload satisfies PatientAddressUpdate).eq('id', selectedAddress.id).eq('tenant_id', activeTenant.id).select().single()
      : await supabase.from('patient_addresses').insert({ ...payload, tenant_id: activeTenant.id, created_by_profile_id: profile?.id ?? null }).select().single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingRelated(false)
      return
    }

    const savedAddress = result.data as PatientAddressRow
    setAddresses((currentAddresses) => selectedAddress?.id
      ? currentAddresses.map((address) => (address.id === savedAddress.id ? savedAddress : address))
      : [...currentAddresses, savedAddress])
    setSuccessMessage(selectedAddress?.id ? 'Address updated.' : 'Address created.')
    await recordHistoryEvent(selectedPatientId, {
      event_type: selectedAddress?.id ? 'patient_address_updated' : 'patient_address_added',
      event_title: selectedAddress?.id ? 'Address updated' : 'Address added',
      event_body: 'Residential address was updated.',
      source_table: 'patient_addresses',
      source_id: savedAddress.id,
      is_patient_visible: false,
      metadata: {},
    })
    setSavingRelated(false)
    setEditingDetail(null)
  }

  const saveEmergencyContact = async () => {
    if (!activeTenant?.id || !supabase || !selectedPatientId || !canEditPatients) return

    if (!emergencyForm.full_name.trim() || !emergencyForm.phone.trim()) {
      setSaveError('Emergency contact name and phone are required.')
      return
    }
    if (!isValidPhone(emergencyForm.phone)) {
      setSaveError('Please enter a valid emergency contact phone number.')
      return
    }
    if (!isValidEmail(emergencyForm.email)) {
      setSaveError('Please enter a valid emergency contact email address.')
      return
    }

    setSavingRelated(true)
    setSaveError('')
    setSuccessMessage('')

    const payload: Omit<EmergencyContactInsert, 'tenant_id' | 'patient_id'> = {
      full_name: emergencyForm.full_name.trim(),
      phone: emergencyForm.phone.trim(),
      relationship_to_patient: emptyToNull(emergencyForm.relationship_to_patient),
      email: emptyToNull(emergencyForm.email),
      notes: emptyToNull(emergencyForm.notes),
      is_primary: true,
      updated_by_profile_id: profile?.id ?? null,
    }

    const result = selectedEmergencyContact?.id
      ? await supabase.from('patient_emergency_contacts').update(payload satisfies EmergencyContactUpdate).eq('id', selectedEmergencyContact.id).eq('tenant_id', activeTenant.id).select().single()
      : await supabase.from('patient_emergency_contacts').insert({ ...payload, tenant_id: activeTenant.id, patient_id: selectedPatientId, created_by_profile_id: profile?.id ?? null }).select().single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingRelated(false)
      return
    }

    const savedContact = result.data as EmergencyContactRow
    setEmergencyContacts((currentContacts) => selectedEmergencyContact?.id
      ? currentContacts.map((contact) => (contact.id === savedContact.id ? savedContact : contact))
      : [...currentContacts, savedContact])
    setSuccessMessage(selectedEmergencyContact?.id ? 'Emergency contact updated.' : 'Emergency contact created.')
    await recordHistoryEvent(selectedPatientId, {
      event_type: selectedEmergencyContact?.id ? 'emergency_contact_updated' : 'emergency_contact_added',
      event_title: selectedEmergencyContact?.id ? 'Emergency contact updated' : 'Emergency contact added',
      event_body: `${savedContact.full_name} was ${selectedEmergencyContact?.id ? 'updated' : 'added'} as emergency contact.`,
      source_table: 'patient_emergency_contacts',
      source_id: savedContact.id,
      is_patient_visible: false,
      metadata: {},
    })
    setSavingRelated(false)
    setEditingDetail(null)
  }

  const saveMedicalInfo = async () => {
    if (!activeTenant?.id || !supabase || !selectedPatientId || !canEditMedical) return

    setSavingRelated(true)
    setSaveError('')
    setSuccessMessage('')

    const payload: Omit<MedicalInfoInsert, 'tenant_id' | 'patient_id'> = {
      has_medical_aid: medicalForm.has_medical_aid,
      medical_aid_name: emptyToNull(medicalForm.medical_aid_name),
      medical_aid_number: emptyToNull(medicalForm.medical_aid_number),
      medical_aid_dependant_code: emptyToNull(medicalForm.medical_aid_dependant_code),
      medical_aid_plan: emptyToNull(medicalForm.medical_aid_plan),
      main_member_name: emptyToNull(medicalForm.main_member_name),
      main_member_id_number: emptyToNull(medicalForm.main_member_id_number),
      referring_professional: emptyToNull(medicalForm.referring_professional),
      referring_practice: emptyToNull(medicalForm.referring_practice),
      medical_conditions: emptyToNull(medicalForm.medical_conditions),
      current_medication: emptyToNull(medicalForm.current_medication),
      medical_notes: emptyToNull(medicalForm.medical_notes),
      updated_by_profile_id: profile?.id ?? null,
    }

    const result = selectedMedicalInfo?.id
      ? await supabase.from('patient_medical_information').update(payload satisfies MedicalInfoUpdate).eq('id', selectedMedicalInfo.id).eq('tenant_id', activeTenant.id).select().single()
      : await supabase.from('patient_medical_information').insert({ ...payload, tenant_id: activeTenant.id, patient_id: selectedPatientId, created_by_profile_id: profile?.id ?? null }).select().single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingRelated(false)
      return
    }

    const savedInfo = result.data as MedicalInfoRow
    setMedicalInformation((currentInfo) => selectedMedicalInfo?.id
      ? currentInfo.map((info) => (info.id === savedInfo.id ? savedInfo : info))
      : [...currentInfo, savedInfo])
    setSuccessMessage(selectedMedicalInfo?.id ? 'Medical information updated.' : 'Medical information created.')
    await recordHistoryEvent(selectedPatientId, {
      event_type: selectedMedicalInfo?.id ? 'medical_information_updated' : 'medical_information_added',
      event_title: selectedMedicalInfo?.id ? 'Medical information updated' : 'Medical information added',
      event_body: 'Medical aid and clinical context were updated.',
      source_table: 'patient_medical_information',
      source_id: savedInfo.id,
      is_patient_visible: false,
      metadata: {},
    })
    setSavingRelated(false)
    setEditingDetail(null)
  }

  const startNewAlert = () => {
    setSelectedAlertId(null)
    setAlertForm(emptyAlertForm)
    setSaveError('')
    setSuccessMessage('')
    setEditingDetail('alert')
  }

  const saveAlert = async () => {
    if (!activeTenant?.id || !supabase || !selectedPatientId || !canEditMedical) return

    if (!alertForm.title.trim()) {
      setSaveError('Alert title is required.')
      return
    }

    setSavingRelated(true)
    setSaveError('')
    setSuccessMessage('')

    const payload: Omit<PatientAlertInsert, 'tenant_id' | 'patient_id'> = {
      alert_type: alertForm.alert_type,
      severity: alertForm.severity,
      title: alertForm.title.trim(),
      description: emptyToNull(alertForm.description),
      is_active: alertForm.is_active,
      is_patient_visible: alertForm.is_patient_visible,
      updated_by_profile_id: profile?.id ?? null,
    }

    const result = selectedAlert?.id
      ? await supabase.from('patient_alerts').update(payload satisfies PatientAlertUpdate).eq('id', selectedAlert.id).eq('tenant_id', activeTenant.id).select().single()
      : await supabase.from('patient_alerts').insert({ ...payload, tenant_id: activeTenant.id, patient_id: selectedPatientId, created_by_profile_id: profile?.id ?? null }).select().single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingRelated(false)
      return
    }

    const savedAlert = result.data as PatientAlertRow
    setAlerts((currentAlerts) => selectedAlert?.id
      ? currentAlerts.map((alert) => (alert.id === savedAlert.id ? savedAlert : alert))
      : [...currentAlerts, savedAlert])
    setSelectedAlertId(savedAlert.id)
    setSuccessMessage(selectedAlert?.id ? 'Alert updated.' : 'Alert added.')
    await recordHistoryEvent(selectedPatientId, {
      event_type: selectedAlert?.id ? 'patient_alert_updated' : 'patient_alert_added',
      event_title: selectedAlert?.id ? 'Alert updated' : 'Alert added',
      event_body: `${formatLabel(savedAlert.alert_type)} alert: ${savedAlert.title}`,
      source_table: 'patient_alerts',
      source_id: savedAlert.id,
      is_patient_visible: savedAlert.is_patient_visible,
      patient_visible_title: savedAlert.is_patient_visible ? savedAlert.title : null,
      patient_visible_body: savedAlert.is_patient_visible ? savedAlert.description : null,
      metadata: {},
    })
    setSavingRelated(false)
    setEditingDetail(null)
  }

  const archiveAlert = async (alert: PatientAlertRow) => {
    if (!activeTenant?.id || !supabase || !selectedPatientId || !canEditMedical) return

    setSavingRelated(true)
    setSaveError('')
    setSuccessMessage('')

    const result = await supabase
      .from('patient_alerts')
      .update({
        is_active: false,
        deleted_at: new Date().toISOString(),
        updated_by_profile_id: profile?.id ?? null,
      } satisfies PatientAlertUpdate)
      .eq('id', alert.id)
      .eq('tenant_id', activeTenant.id)
      .select()
      .single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingRelated(false)
      return
    }

    setAlerts((currentAlerts) => currentAlerts.filter((currentAlert) => currentAlert.id !== alert.id))
    setSelectedAlertId(null)
    setAlertForm(emptyAlertForm)
    setEditingDetail(null)
    setSuccessMessage('Alert archived.')
    await recordHistoryEvent(selectedPatientId, {
      event_type: 'patient_alert_archived',
      event_title: 'Alert archived',
      event_body: `${formatLabel(alert.alert_type)} alert archived: ${alert.title}`,
      source_table: 'patient_alerts',
      source_id: alert.id,
      is_patient_visible: false,
      metadata: {},
    })
    setSavingRelated(false)
  }

  const startNewConsent = () => {
    setSelectedConsentId(null)
    setConsentForm(emptyConsentForm)
    setSaveError('')
    setSuccessMessage('')
    setEditingDetail('consent')
  }

  const saveConsent = async () => {
    if (!activeTenant?.id || !supabase || !selectedPatientId || !canEditPatients) return

    if (!consentForm.consent_type.trim()) {
      setSaveError('Consent type is required.')
      return
    }
    if (!consentForm.signed_by_name.trim() && consentForm.consent_status === 'accepted') {
      setSaveError('Signed by name is required for accepted consent.')
      return
    }

    setSavingRelated(true)
    setSaveError('')
    setSuccessMessage('')

    const acceptedAt = consentForm.consent_status === 'accepted'
      ? selectedConsent?.accepted_at ?? new Date().toISOString()
      : null
    const revokedAt = consentForm.consent_status === 'revoked'
      ? selectedConsent?.revoked_at ?? new Date().toISOString()
      : null
    const payload: Omit<PatientConsentInsert, 'tenant_id' | 'patient_id'> = {
      responsible_party_id: selectedResponsibleParty?.id ?? null,
      consent_type: consentForm.consent_type.trim(),
      consent_status: consentForm.consent_status,
      consent_version: emptyToNull(consentForm.consent_version),
      consent_text: emptyToNull(consentForm.consent_text),
      signed_by_name: emptyToNull(consentForm.signed_by_name),
      signed_by_relationship: emptyToNull(consentForm.signed_by_relationship),
      source: consentForm.source,
      accepted_at: acceptedAt,
      revoked_at: revokedAt,
      updated_by_profile_id: profile?.id ?? null,
    }

    const result = selectedConsent?.id
      ? await supabase.from('patient_consents').update(payload satisfies PatientConsentUpdate).eq('id', selectedConsent.id).eq('tenant_id', activeTenant.id).select().single()
      : await supabase.from('patient_consents').insert({ ...payload, tenant_id: activeTenant.id, patient_id: selectedPatientId, created_by_profile_id: profile?.id ?? null }).select().single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingRelated(false)
      return
    }

    const savedConsent = result.data as PatientConsentRow
    setConsents((currentConsents) => selectedConsent?.id
      ? currentConsents.map((consent) => (consent.id === savedConsent.id ? savedConsent : consent))
      : [...currentConsents, savedConsent])
    setSelectedConsentId(savedConsent.id)
    setSuccessMessage(selectedConsent?.id ? 'Consent updated.' : 'Consent recorded.')
    await recordHistoryEvent(selectedPatientId, {
      event_type: selectedConsent?.id ? 'patient_consent_updated' : 'patient_consent_recorded',
      event_title: selectedConsent?.id ? 'Consent updated' : 'Consent recorded',
      event_body: `${formatLabel(savedConsent.consent_type)} consent is ${formatLabel(savedConsent.consent_status)}.`,
      source_table: 'patient_consents',
      source_id: savedConsent.id,
      is_patient_visible: false,
      metadata: {},
    })
    setSavingRelated(false)
    setEditingDetail(null)
  }

  const archiveConsent = async (consent: PatientConsentRow) => {
    if (!activeTenant?.id || !supabase || !selectedPatientId || !canEditPatients) return

    setSavingRelated(true)
    setSaveError('')
    setSuccessMessage('')

    const result = await supabase
      .from('patient_consents')
      .update({
        consent_status: 'revoked',
        revoked_at: new Date().toISOString(),
        deleted_at: new Date().toISOString(),
        updated_by_profile_id: profile?.id ?? null,
      } satisfies PatientConsentUpdate)
      .eq('id', consent.id)
      .eq('tenant_id', activeTenant.id)
      .select()
      .single()

    if (result.error) {
      setSaveError(result.error.message)
      setSavingRelated(false)
      return
    }

    setConsents((currentConsents) => currentConsents.filter((currentConsent) => currentConsent.id !== consent.id))
    setSelectedConsentId(null)
    setConsentForm(emptyConsentForm)
    setEditingDetail(null)
    setSuccessMessage('Consent archived.')
    await recordHistoryEvent(selectedPatientId, {
      event_type: 'patient_consent_archived',
      event_title: 'Consent archived',
      event_body: `${formatLabel(consent.consent_type)} consent was archived.`,
      source_table: 'patient_consents',
      source_id: consent.id,
      is_patient_visible: false,
      metadata: {},
    })
    setSavingRelated(false)
  }

  if (loading) {
    return <LoadingState title="Loading patients" description="Checking active tenant patient records." />
  }

  if (loadError) {
    return (
      <ErrorState
        title="Patients unavailable"
        description={loadError}
        actions={!isSupabaseConfigured ? undefined : <Button variant="secondary" onClick={() => window.location.reload()}>Retry</Button>}
      />
    )
  }

  return (
    <div className="patients-engine-page">
      <div className="practice-locations-layout patients-engine-layout">
        <section className="patients-browser">
          <div className="practice-locations-list-header">
            <div>
              <h3>Patients</h3>
            </div>
          </div>

          <div className="patients-filter-row">
            <SearchBar label="Search patients" value={searchTerm} placeholder="Name, number, phone or email" onChange={setSearchTerm} />
            <label>
              <span>Status</span>
              <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="all">All statuses</option>
                {patientStatuses.map((status) => (
                  <option value={status} key={status}>{formatLabel(status)}</option>
                ))}
              </select>
            </label>
          </div>

          {filteredPatients.length === 0 ? (
            <EmptyState title="No patients found" description="Create a patient or adjust the search and status filters." />
          ) : (
            <div className="practice-location-cards">
              {filteredPatients.map((patient) => (
                <button
                  className={selectedPatientId === patient.id ? 'active' : ''}
                  type="button"
                  onClick={() => selectPatient(patient)}
                  key={patient.id}
                >
                  <div>
                    <strong>{formatPatientName(patient)}</strong>
                    <span>{patient.patient_number || 'No patient number'} · {formatLabel(patient.patient_type)}</span>
                  </div>
                  <div className="practice-location-card-badges">
                    <StatusBadge tone={getPatientStatus(patient.patient_status) === 'active' ? 'success' : 'neutral'}>
                      {formatLabel(getPatientStatus(patient.patient_status))}
                    </StatusBadge>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <div className="practice-therapist-editor-stack patients-file-workspace">
          {selectedPatientId && (
            <>
            <div className="patients-file-header">
              <div>
                <span>Patient File</span>
                <h2>{selectedPatient ? formatPatientName(selectedPatient) : 'Patient details'}</h2>
                <small>{selectedPatient?.patient_number || 'No patient number'}</small>
              </div>
              <div className="segmented patients-workspace-tabs" role="tablist" aria-label="Patient file sections">
                {patientWorkspaceSections
                  .filter((section) => section.id !== 'accounts' || canViewFinance)
                  .filter((section) => section.id !== 'notes' || canViewClinical)
                  .map((section) => (
                    <button
                      className={selectedSection === section.id ? 'active' : ''}
                      type="button"
                      role="tab"
                      aria-selected={selectedSection === section.id}
                      onClick={() => { setSelectedSection(section.id); setEditingDetail(null) }}
                      key={section.id}
                    >
                      {section.label}
                    </button>
                  ))}
              </div>
            </div>
            {selectedSection === 'details' && (
              <div className="segmented patients-detail-tabs" role="tablist" aria-label="Personal detail sections">
                {patientDetailsSections
                  .filter((section) => !['medical', 'alerts'].includes(section.id) || canReadCareDetails)
                  .map((section) => (
                    <button
                      type="button"
                      className={selectedDetailsSection === section.id ? 'active' : ''}
                      role="tab"
                      aria-selected={selectedDetailsSection === section.id}
                      onClick={() => { setSelectedDetailsSection(section.id); setEditingDetail(null) }}
                      key={section.id}
                    >
                      {section.label}
                    </button>
                  ))}
              </div>
            )}
            </>
          )}

          {selectedPatientId && selectedSection === 'details' && selectedDetailsSection === 'patient' && (
          <Card className={`practice-profile-form-card patient-detail-editor ${editingDetail === 'patient' ? 'is-editing' : 'is-saved'}`}>
            <div className="practice-profile-form-header">
              <div>
                <span>Patient details</span>
                <h3>{selectedPatient ? formatPatientName(selectedPatient) : 'Patient'}</h3>
              </div>
              {canEditPatients && (
                <button type="button" className="ui-icon-action" aria-label={editingDetail === 'patient' ? 'Save patient details' : 'Edit patient details'} title={editingDetail === 'patient' ? 'Save' : 'Edit'} disabled={savingPatient} onClick={() => editingDetail === 'patient' ? savePatient() : setEditingDetail('patient')}>
                  {editingDetail === 'patient' ? <SaveIcon size={17} /> : <PencilIcon size={17} />}
                </button>
              )}
            </div>

            <div className="settings-form-grid patients-form-grid">
              <label>
                <span>Patient number</span>
                <input value={patientForm.patient_number} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('patient_number', event.target.value)} />
              </label>
              <label>
                <span>Status</span>
                <select value={patientForm.patient_status} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('patient_status', event.target.value)}>
                  {patientStatuses.map((status) => <option value={status} key={status}>{formatLabel(status)}</option>)}
                </select>
              </label>
              <label>
                <span>Patient type</span>
                <select value={patientForm.patient_type} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('patient_type', event.target.value)}>
                  {patientTypes.map((type) => <option value={type} key={type}>{formatLabel(type)}</option>)}
                </select>
              </label>
              <label>
                <span>Title</span>
                <input value={patientForm.title} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('title', event.target.value)} />
              </label>
              <label>
                <span>First name</span>
                <input value={patientForm.first_name} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('first_name', event.target.value)} />
              </label>
              <label>
                <span>Last name</span>
                <input value={patientForm.last_name} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('last_name', event.target.value)} />
              </label>
              <label>
                <span>Preferred name</span>
                <input value={patientForm.preferred_name} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('preferred_name', event.target.value)} />
              </label>
              <label>
                <span>Date of birth</span>
                <input type="date" value={patientForm.date_of_birth} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('date_of_birth', event.target.value)} />
              </label>
              <label>
                <span>ID number</span>
                <input value={patientForm.id_number} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('id_number', event.target.value)} />
              </label>
              <label>
                <span>Cell number</span>
                <input value={patientForm.phone} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('phone', event.target.value)} />
              </label>
              <label>
                <span>Email</span>
                <input type="email" value={patientForm.email} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('email', event.target.value)} />
              </label>
              {selectedPatient && bookingEmailProblem(
                { email: patientForm.email, patientType: patientForm.patient_type },
                responsibleParties.filter((party) => party.patient_id === selectedPatient.id).map((party) => ({
                  email: party.email,
                  isBillingContact: party.is_billing_contact,
                  isPrimary: party.is_primary,
                  relationship: party.relationship_to_patient,
                })),
              ) && (
                <p className="booking-email-required wide-field" role="alert">{BOOKING_EMAIL_REQUIRED_MESSAGE}</p>
              )}
              <label>
                <span>Active ICD-10</span>
                <input value={patientForm.active_icd10_code} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('active_icd10_code', event.target.value)} />
              </label>
              <label>
                <span>Gender</span>
                <input value={patientForm.gender} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('gender', event.target.value)} />
              </label>
              <label>
                <span>Language</span>
                <input value={patientForm.language} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('language', event.target.value)} />
              </label>
              <label>
                <span>Referral source</span>
                <input value={patientForm.referral_source} disabled={isPatientReadOnly} onChange={(event) => updatePatientField('referral_source', event.target.value)} />
              </label>
            </div>
          </Card>
          )}

          {selectedPatientId ? (
            <>
              {selectedSection === 'overview' && (
                <div className="patient-overview-workspace">
                  <div className="patient-overview-labels" aria-label="Patient activity summary">
                    {canViewFinance && (
                      <button
                        type="button"
                        className={selectedPatientFinanceFlag ? `finance-flag-${selectedPatientFinanceFlag}` : ''}
                        onClick={() => setSelectedSection('accounts')}
                        title={selectedPatientFinanceFlag ? `${formatLabel(selectedPatientFinanceFlag)} payment flag` : 'No payment flags'}
                      >
                        <strong>{selectedPatientFinanceFlag ? 1 : 0}</strong>
                        <span>{selectedPatientFinanceFlag ? `${formatLabel(selectedPatientFinanceFlag)} flag` : 'Flags'}</span>
                      </button>
                    )}
                    <div><strong>{selectedCompletedSessionCount}</strong><span>{selectedCompletedSessionCount === 1 ? 'Session completed' : 'Sessions completed'}</span></div>
                    <div><strong>{selectedUpcomingBookingCount}</strong><span>{selectedUpcomingBookingCount === 1 ? 'Upcoming session booked' : 'Upcoming sessions booked'}</span></div>
                  </div>

                  <div className="patient-overview-details-grid">
                    <Card className="patient-overview-card">
                      <div className="patient-overview-card-heading">
                        <div><span>Patient details</span><h3>{selectedPatient ? formatPatientName(selectedPatient) : 'Patient'}</h3></div>
                        <Button variant="ghost" onClick={() => { setSelectedSection('details'); setSelectedDetailsSection('patient') }}>View</Button>
                      </div>
                      <dl className="patient-overview-detail-list">
                        <div><dt>Patient number</dt><dd>{selectedPatient?.patient_number || 'Not captured'}</dd></div>
                        <div><dt>Date of birth</dt><dd>{selectedPatient?.date_of_birth ? new Date(`${selectedPatient.date_of_birth}T00:00:00`).toLocaleDateString() : 'Not captured'}</dd></div>
                        <div><dt>Cellphone</dt><dd>{selectedPatient?.phone || 'Not captured'}</dd></div>
                        <div><dt>Email</dt><dd>{selectedPatient?.email || 'Not captured'}</dd></div>
                      </dl>
                    </Card>

                    <Card className="patient-overview-card">
                      <div className="patient-overview-card-heading">
                        <div>
                          <span>{selectedResponsibleParty ? 'Parent / Guardian' : 'Secondary contact'}</span>
                          <h3>{selectedResponsibleParty?.full_name || selectedEmergencyContact?.full_name || 'Not captured'}</h3>
                        </div>
                        <Button variant="ghost" onClick={() => { setSelectedSection('details'); setSelectedDetailsSection(selectedResponsibleParty ? 'responsible' : 'contact') }}>View</Button>
                      </div>
                      <dl className="patient-overview-detail-list">
                        <div><dt>Relationship</dt><dd>{selectedResponsibleParty?.relationship_to_patient ? formatLabel(selectedResponsibleParty.relationship_to_patient) : selectedEmergencyContact?.relationship_to_patient || 'Not captured'}</dd></div>
                        <div><dt>Cellphone</dt><dd>{selectedResponsibleParty?.phone || selectedEmergencyContact?.phone || 'Not captured'}</dd></div>
                        <div><dt>Email</dt><dd>{selectedResponsibleParty?.email || selectedEmergencyContact?.email || 'Not captured'}</dd></div>
                        <div><dt>Contact type</dt><dd>{selectedResponsibleParty?.is_primary ? 'Primary contact' : selectedEmergencyContact?.is_primary ? 'Primary emergency contact' : 'Secondary contact'}</dd></div>
                      </dl>
                    </Card>
                  </div>

                  <Card className="patient-overview-note-card">
                    <div className="patient-overview-card-heading">
                      <div><span>Internal note</span><h3>Booking intake note</h3></div>
                      {canEditInternalNote && (
                        <button
                          type="button"
                          className="ui-icon-action"
                          aria-label={editingInternalNote ? 'Save internal note' : 'Edit internal note'}
                          title={editingInternalNote ? 'Save' : 'Edit'}
                          disabled={savingInternalNote}
                          onClick={() => editingInternalNote ? saveInternalPatientNote() : setEditingInternalNote(true)}
                        >
                          {editingInternalNote ? <SaveIcon size={17} /> : <PencilIcon size={17} />}
                        </button>
                      )}
                    </div>
                    {editingInternalNote ? (
                      <textarea
                        rows={4}
                        value={internalNoteDraft}
                        disabled={savingInternalNote}
                        autoFocus
                        onChange={(event) => setInternalNoteDraft(event.target.value)}
                        placeholder="Add an internal patient note"
                      />
                    ) : (
                      <p>{selectedInternalPatientNote?.event_body || 'No internal booking note captured.'}</p>
                    )}
                    <small>Internal practice information. Never shared through Patient Link.</small>
                  </Card>
                </div>
              )}

              {selectedSection === 'details' && selectedDetailsSection === 'responsible' && (
              <Card className={`practice-profile-form-card patient-detail-editor ${editingDetail === 'responsible' ? 'is-editing' : 'is-saved'}`}>
                <div className="practice-profile-form-header">
                  <div>
                    <span>Responsible party</span>
                    <h3>{selectedResponsibleParty ? selectedResponsibleParty.full_name : 'Account contact'}</h3>
                  </div>
                  {canEditFinanceContact && (
                    <button type="button" className="ui-icon-action" aria-label={editingDetail === 'responsible' ? 'Save responsible party' : 'Edit responsible party'} title={editingDetail === 'responsible' ? 'Save' : 'Edit'} disabled={savingRelated} onClick={() => editingDetail === 'responsible' ? saveResponsibleParty() : setEditingDetail('responsible')}>
                      {editingDetail === 'responsible' ? <SaveIcon size={17} /> : <PencilIcon size={17} />}
                    </button>
                  )}
                </div>
                <div className="settings-form-grid patients-form-grid">
                  <label><span>Full name</span><input value={responsiblePartyForm.full_name} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, full_name: event.target.value }))} /></label>
                  <label><span>Relationship</span><input value={responsiblePartyForm.relationship_to_patient} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, relationship_to_patient: event.target.value }))} /></label>
                  <label><span>Party type</span><select value={responsiblePartyForm.party_type} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, party_type: event.target.value }))}>{partyTypes.map((type) => <option value={type} key={type}>{formatLabel(type)}</option>)}</select></label>
                  <label><span>ID number</span><input value={responsiblePartyForm.id_number} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, id_number: event.target.value }))} /></label>
                  <label><span>Phone</span><input value={responsiblePartyForm.phone} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, phone: event.target.value }))} /></label>
                  <label><span>Email</span><input type="email" value={responsiblePartyForm.email} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, email: event.target.value }))} /></label>
                  <label><span>Account status</span><select value={responsiblePartyForm.account_responsibility_status} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, account_responsibility_status: event.target.value }))}>{accountStatuses.map((status) => <option value={status} key={status}>{formatLabel(status)}</option>)}</select></label>
                  <label><span>Medical aid member no.</span><input value={responsiblePartyForm.medical_aid_member_number} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, medical_aid_member_number: event.target.value }))} /></label>
                  <label><span>Dependent code</span><input value={responsiblePartyForm.medical_aid_dependant_code} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, medical_aid_dependant_code: event.target.value }))} /></label>
                  <label className="practice-number-toggle"><input type="checkbox" checked={responsiblePartyForm.is_billing_contact} disabled={isResponsibleReadOnly} onChange={(event) => setResponsiblePartyForm((current) => ({ ...current, is_billing_contact: event.target.checked }))} /><span>Billing contact</span></label>
                </div>
              </Card>
              )}

              {selectedSection === 'details' && selectedDetailsSection === 'contact' && (
              <>
              <Card className={`practice-profile-form-card patient-detail-editor ${editingDetail === 'address' ? 'is-editing' : 'is-saved'}`}>
                <div className="practice-profile-form-header">
                  <div><span>Address</span><h3>Residential address</h3></div>
                  {canEditFinanceContact && (
                    <button type="button" className="ui-icon-action" aria-label={editingDetail === 'address' ? 'Save address' : 'Edit address'} title={editingDetail === 'address' ? 'Save' : 'Edit'} disabled={savingRelated} onClick={() => editingDetail === 'address' ? saveAddress() : setEditingDetail('address')}>
                      {editingDetail === 'address' ? <SaveIcon size={17} /> : <PencilIcon size={17} />}
                    </button>
                  )}
                </div>
                <div className="settings-form-grid patients-form-grid">
                  <label><span>Street address</span><input value={addressForm.address_line_1} disabled={isAddressReadOnly} onChange={(event) => setAddressForm((current) => ({ ...current, address_line_1: event.target.value }))} /></label>
                  <label><span>Address line 2</span><input value={addressForm.address_line_2} disabled={isAddressReadOnly} onChange={(event) => setAddressForm((current) => ({ ...current, address_line_2: event.target.value }))} /></label>
                  <label><span>Suburb / area</span><input value={addressForm.suburb} disabled={isAddressReadOnly} onChange={(event) => setAddressForm((current) => ({ ...current, suburb: event.target.value }))} /></label>
                  <label><span>City</span><input value={addressForm.city} disabled={isAddressReadOnly} onChange={(event) => setAddressForm((current) => ({ ...current, city: event.target.value }))} /></label>
                  <label><span>Province</span><input value={addressForm.province} disabled={isAddressReadOnly} onChange={(event) => setAddressForm((current) => ({ ...current, province: event.target.value }))} /></label>
                  <label><span>Code</span><input value={addressForm.postal_code} disabled={isAddressReadOnly} onChange={(event) => setAddressForm((current) => ({ ...current, postal_code: event.target.value }))} /></label>
                </div>
              </Card>

              <Card className={`practice-profile-form-card patient-detail-editor ${editingDetail === 'emergency' ? 'is-editing' : 'is-saved'}`}>
                <div className="practice-profile-form-header">
                  <div><span>Emergency contact</span><h3>{selectedEmergencyContact ? selectedEmergencyContact.full_name : 'Primary emergency contact'}</h3></div>
                  {canEditPatients && (
                    <button type="button" className="ui-icon-action" aria-label={editingDetail === 'emergency' ? 'Save emergency contact' : 'Edit emergency contact'} title={editingDetail === 'emergency' ? 'Save' : 'Edit'} disabled={savingRelated} onClick={() => editingDetail === 'emergency' ? saveEmergencyContact() : setEditingDetail('emergency')}>
                      {editingDetail === 'emergency' ? <SaveIcon size={17} /> : <PencilIcon size={17} />}
                    </button>
                  )}
                </div>
                <div className="settings-form-grid patients-form-grid">
                  <label><span>Emergency contact</span><input value={emergencyForm.full_name} disabled={isEmergencyReadOnly} onChange={(event) => setEmergencyForm((current) => ({ ...current, full_name: event.target.value }))} /></label>
                  <label><span>Cell</span><input value={emergencyForm.phone} disabled={isEmergencyReadOnly} onChange={(event) => setEmergencyForm((current) => ({ ...current, phone: event.target.value }))} /></label>
                  <label><span>Relation</span><input value={emergencyForm.relationship_to_patient} disabled={isEmergencyReadOnly} onChange={(event) => setEmergencyForm((current) => ({ ...current, relationship_to_patient: event.target.value }))} /></label>
                  <label><span>Email</span><input type="email" value={emergencyForm.email} disabled={isEmergencyReadOnly} onChange={(event) => setEmergencyForm((current) => ({ ...current, email: event.target.value }))} /></label>
                  <label className="wide-field"><span>Notes</span><textarea value={emergencyForm.notes} disabled={isEmergencyReadOnly} onChange={(event) => setEmergencyForm((current) => ({ ...current, notes: event.target.value }))} /></label>
                </div>
              </Card>
              </>
              )}

              {selectedSection === 'details' && selectedDetailsSection === 'medical' && (
              <Card className={`practice-profile-form-card patient-detail-editor ${editingDetail === 'medical' ? 'is-editing' : 'is-saved'}`}>
                <div className="practice-profile-form-header">
                  <div><span>Medical information</span><h3>Medical aid and clinical context</h3></div>
                  {canEditMedical && (
                    <button type="button" className="ui-icon-action" aria-label={editingDetail === 'medical' ? 'Save medical information' : 'Edit medical information'} title={editingDetail === 'medical' ? 'Save' : 'Edit'} disabled={savingRelated} onClick={() => editingDetail === 'medical' ? saveMedicalInfo() : setEditingDetail('medical')}>
                      {editingDetail === 'medical' ? <SaveIcon size={17} /> : <PencilIcon size={17} />}
                    </button>
                  )}
                </div>
                <div className="settings-form-grid patients-form-grid">
                  <label className="practice-number-toggle"><input type="checkbox" checked={medicalForm.has_medical_aid} disabled={isMedicalReadOnly} onChange={(event) => setMedicalForm((current) => ({ ...current, has_medical_aid: event.target.checked }))} /><span>Has medical aid</span></label>
                  <label><span>Medical aid</span><input value={medicalForm.medical_aid_name} disabled={isMedicalReadOnly} onChange={(event) => setMedicalForm((current) => ({ ...current, medical_aid_name: event.target.value }))} /></label>
                  <label><span>Medical aid no.</span><input value={medicalForm.medical_aid_number} disabled={isMedicalReadOnly} onChange={(event) => setMedicalForm((current) => ({ ...current, medical_aid_number: event.target.value }))} /></label>
                  <label><span>Dependent code</span><input value={medicalForm.medical_aid_dependant_code} disabled={isMedicalReadOnly} onChange={(event) => setMedicalForm((current) => ({ ...current, medical_aid_dependant_code: event.target.value }))} /></label>
                  <label><span>Main member</span><input value={medicalForm.main_member_name} disabled={isMedicalReadOnly} onChange={(event) => setMedicalForm((current) => ({ ...current, main_member_name: event.target.value }))} /></label>
                  <label><span>Main member ID</span><input value={medicalForm.main_member_id_number} disabled={isMedicalReadOnly} onChange={(event) => setMedicalForm((current) => ({ ...current, main_member_id_number: event.target.value }))} /></label>
                  <label><span>Referring professional</span><input value={medicalForm.referring_professional} disabled={isMedicalReadOnly} onChange={(event) => setMedicalForm((current) => ({ ...current, referring_professional: event.target.value }))} /></label>
                  <label className="wide-field"><span>Medical notes</span><textarea value={medicalForm.medical_notes} disabled={isMedicalReadOnly} onChange={(event) => setMedicalForm((current) => ({ ...current, medical_notes: event.target.value }))} /></label>
                </div>
              </Card>
              )}

              {selectedSection === 'details' && selectedDetailsSection === 'alerts' && (
                <Card className={`practice-profile-form-card patient-detail-editor ${editingDetail === 'alert' ? 'is-editing' : 'is-saved'}`}>
                  <div className="practice-profile-form-header">
                    <div><span>Alerts and allergies</span><h3>{selectedAlert ? selectedAlert.title : 'New alert'}</h3></div>
                    <div className="patients-action-row">
                      {canEditMedical && <Button variant="secondary" disabled={savingRelated} onClick={startNewAlert}>New Alert</Button>}
                      {canEditMedical && selectedAlert && <Button variant="secondary" disabled={savingRelated} onClick={() => archiveAlert(selectedAlert)}>Archive</Button>}
                      {canEditMedical && (
                        <button type="button" className="ui-icon-action" aria-label={editingDetail === 'alert' ? 'Save alert' : 'Edit alert'} title={editingDetail === 'alert' ? 'Save' : 'Edit'} disabled={savingRelated} onClick={() => editingDetail === 'alert' ? saveAlert() : setEditingDetail('alert')}>
                          {editingDetail === 'alert' ? <SaveIcon size={17} /> : <PencilIcon size={17} />}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="patients-record-list">
                    {selectedPatientAlerts.length === 0 ? (
                      <EmptyState title="No alerts captured" description="Patient alerts and allergies will appear here." />
                    ) : selectedPatientAlerts.map((alert) => (
                      <button className={selectedAlertId === alert.id ? 'active' : ''} type="button" onClick={() => { setSelectedAlertId(alert.id); setEditingDetail(null) }} key={alert.id}>
                        <strong>{alert.title}</strong>
                        <span>{formatLabel(alert.alert_type)} · {formatLabel(alert.severity)} · {alert.is_active ? 'Active' : 'Inactive'}</span>
                      </button>
                    ))}
                  </div>
                  <div className="settings-form-grid patients-form-grid">
                    <label><span>Alert type</span><select value={alertForm.alert_type} disabled={isAlertReadOnly} onChange={(event) => setAlertForm((current) => ({ ...current, alert_type: event.target.value }))}>{alertTypes.map((type) => <option value={type} key={type}>{formatLabel(type)}</option>)}</select></label>
                    <label><span>Severity</span><select value={alertForm.severity} disabled={isAlertReadOnly} onChange={(event) => setAlertForm((current) => ({ ...current, severity: event.target.value }))}>{alertSeverities.map((severity) => <option value={severity} key={severity}>{formatLabel(severity)}</option>)}</select></label>
                    <label><span>Title</span><input value={alertForm.title} disabled={isAlertReadOnly} onChange={(event) => setAlertForm((current) => ({ ...current, title: event.target.value }))} /></label>
                    <label className="wide-field"><span>Description</span><textarea value={alertForm.description} disabled={isAlertReadOnly} onChange={(event) => setAlertForm((current) => ({ ...current, description: event.target.value }))} /></label>
                    <label className="practice-number-toggle"><input type="checkbox" checked={alertForm.is_active} disabled={isAlertReadOnly} onChange={(event) => setAlertForm((current) => ({ ...current, is_active: event.target.checked }))} /><span>Active alert</span></label>
                    <label className="practice-number-toggle"><input type="checkbox" checked={alertForm.is_patient_visible} disabled={isAlertReadOnly} onChange={(event) => setAlertForm((current) => ({ ...current, is_patient_visible: event.target.checked }))} /><span>Patient visible later</span></label>
                  </div>
                </Card>
              )}

              {selectedSection === 'details' && selectedDetailsSection === 'consents' && (
                <Card className={`practice-profile-form-card patient-detail-editor ${editingDetail === 'consent' ? 'is-editing' : 'is-saved'}`}>
                  <div className="practice-profile-form-header">
                    <div><span>Consents</span><h3>{selectedConsent ? formatLabel(selectedConsent.consent_type) : 'Record consent'}</h3></div>
                    <div className="patients-action-row">
                      {canEditPatients && <Button variant="secondary" disabled={savingRelated} onClick={startNewConsent}>New Consent</Button>}
                      {canEditPatients && selectedConsent && <Button variant="secondary" disabled={savingRelated} onClick={() => archiveConsent(selectedConsent)}>Archive</Button>}
                      {canEditPatients && (
                        <button type="button" className="ui-icon-action" aria-label={editingDetail === 'consent' ? 'Save consent' : 'Edit consent'} title={editingDetail === 'consent' ? 'Save' : 'Edit'} disabled={savingRelated} onClick={() => editingDetail === 'consent' ? saveConsent() : setEditingDetail('consent')}>
                          {editingDetail === 'consent' ? <SaveIcon size={17} /> : <PencilIcon size={17} />}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="patients-record-list">
                    {selectedPatientConsents.length === 0 ? (
                      <EmptyState title="No consents recorded" description="POPIA, intake and treatment consents will appear here." />
                    ) : selectedPatientConsents.map((consent) => (
                      <button className={selectedConsentId === consent.id ? 'active' : ''} type="button" onClick={() => { setSelectedConsentId(consent.id); setEditingDetail(null) }} key={consent.id}>
                        <strong>{formatLabel(consent.consent_type)}</strong>
                        <span>{formatLabel(consent.consent_status)} · {consent.signed_by_name || 'No signer captured'}</span>
                      </button>
                    ))}
                  </div>
                  <div className="settings-form-grid patients-form-grid">
                    <label><span>Consent type</span><select value={consentForm.consent_type} disabled={isConsentReadOnly} onChange={(event) => setConsentForm((current) => ({ ...current, consent_type: event.target.value }))}>{consentTypes.map((type) => <option value={type} key={type}>{formatLabel(type)}</option>)}</select></label>
                    <label><span>Status</span><select value={consentForm.consent_status} disabled={isConsentReadOnly} onChange={(event) => setConsentForm((current) => ({ ...current, consent_status: event.target.value }))}>{consentStatuses.map((status) => <option value={status} key={status}>{formatLabel(status)}</option>)}</select></label>
                    <label><span>Version</span><input value={consentForm.consent_version} disabled={isConsentReadOnly} onChange={(event) => setConsentForm((current) => ({ ...current, consent_version: event.target.value }))} /></label>
                    <label><span>Signed by</span><input value={consentForm.signed_by_name} disabled={isConsentReadOnly} onChange={(event) => setConsentForm((current) => ({ ...current, signed_by_name: event.target.value }))} /></label>
                    <label><span>Relationship</span><input value={consentForm.signed_by_relationship} disabled={isConsentReadOnly} onChange={(event) => setConsentForm((current) => ({ ...current, signed_by_relationship: event.target.value }))} /></label>
                    <label><span>Source</span><select value={consentForm.source} disabled={isConsentReadOnly} onChange={(event) => setConsentForm((current) => ({ ...current, source: event.target.value }))}>{consentSources.map((source) => <option value={source} key={source}>{formatLabel(source)}</option>)}</select></label>
                    <label className="wide-field"><span>Consent text</span><textarea value={consentForm.consent_text} disabled={isConsentReadOnly} onChange={(event) => setConsentForm((current) => ({ ...current, consent_text: event.target.value }))} /></label>
                  </div>
                </Card>
              )}

              {selectedSection === 'accounts' && canViewFinance && (
                <FinancePage embeddedPatientAccountId={selectedPatientId} />
              )}

              {selectedSection === 'notes' && canViewClinical && (
                <section className="patients-file-section">
                  <div className="patients-file-section-heading"><div><span>Session documentation</span><h3>Notes</h3></div></div>
                  <div className="segmented patients-notes-tabs" role="tablist" aria-label="Patient note types">
                    {patientNotesSections.map((section) => (
                      <button
                        type="button"
                        className={selectedNotesSection === section.id ? 'active' : ''}
                        role="tab"
                        aria-selected={selectedNotesSection === section.id}
                        onClick={() => setSelectedNotesSection(section.id)}
                        key={section.id}
                      >
                        {section.label}
                      </button>
                    ))}
                  </div>
                  <div className="patients-file-record-list">
                    {selectedNotesSection === 'process_notes' && (
                      <>
                        {selectedPatientProcessNotes.map((note) => (
                          <article key={note.id}>
                            <div>
                              <strong>{note.note_title || 'Process Note'}</strong>
                              <span>{formatDateTime(note.finalised_at ?? note.created_at)} · {formatLabel(note.note_status)}</span>
                            </div>
                            {note.session_id && <Link className="ui-button ui-button-ghost" to={`/sessions?session=${note.session_id}`}>Open Session</Link>}
                          </article>
                        ))}
                        {selectedPatientProcessNoteSkips.map((event) => (
                          <article key={event.id}>
                            <div>
                              <strong>Process Note skipped</strong>
                              <span>{formatDateTime(event.occurred_at)}</span>
                            </div>
                          </article>
                        ))}
                        {!selectedPatientProcessNotes.length && !selectedPatientProcessNoteSkips.length && (
                          <EmptyState title="No Process Notes" description="Process Notes saved or skipped from Sessions will appear here." />
                        )}
                      </>
                    )}
                    {selectedNotesSection === 'session_feedback' && (
                      <>
                        {selectedPatientSessionFeedback.map((note) => (
                          <article key={note.id}>
                            <div>
                              <strong>{note.note_title || 'Session Feedback'}</strong>
                              <span>{formatDateTime(note.finalised_at ?? note.created_at)} · {formatLabel(note.note_status)}</span>
                            </div>
                            {note.session_id && <Link className="ui-button ui-button-ghost" to={`/sessions?session=${note.session_id}`}>Open Session</Link>}
                          </article>
                        ))}
                        {!selectedPatientSessionFeedback.length && (
                          <EmptyState title="No Session Feedback" description="Session Feedback saved from completed Sessions will appear here." />
                        )}
                      </>
                    )}
                    {selectedNotesSection === 'reports' && (
                      <>
                        {selectedPatientReports.map((note) => (
                          <article key={note.id}>
                            <div>
                              <strong>{note.note_title || 'Clinical report'}</strong>
                              <span>{formatDateTime(note.finalised_at ?? note.created_at)} · {formatLabel(note.note_status)}</span>
                            </div>
                            {note.session_id && <Link className="ui-button ui-button-ghost" to={`/sessions?session=${note.session_id}`}>Open Source Session</Link>}
                          </article>
                        ))}
                        {!selectedPatientReports.length && <EmptyState title="No reports" description="Finalised patient reports will appear here when available." />}
                      </>
                    )}
                  </div>
                </section>
              )}

              {selectedSection === 'history' && (
                <Card className="patients-foundation-card">
                  <span>Patient history</span>
                  {selectedPatientHistory.length === 0 ? (
                    <EmptyState title="No history yet" description="Meaningful patient, consent, alert and administrative events will appear here." />
                  ) : (
                    <div className="patients-history-list">
                      {selectedPatientHistory.map((event) => {
                        const isPaidEvent = event.event_type === 'payment_recorded' || event.event_type === 'invoice_paid'
                        return (
                          <article className={isPaidEvent ? 'is-paid' : undefined} key={event.id}>
                            <div>
                              <div className="patients-history-title">
                                <strong>{event.event_title}</strong>
                                {isPaidEvent && <span>Paid</span>}
                              </div>
                              <span>{new Date(event.occurred_at).toLocaleString()}</span>
                            </div>
                            {event.event_body && <p>{event.event_body}</p>}
                          </article>
                        )
                      })}
                    </div>
                  )}
                </Card>
              )}
            </>
          ) : (
            <EmptyState title="Select a patient" description="New patients are created from the New Booking workflow." />
          )}

        </div>
      </div>
    </div>
  )
}
