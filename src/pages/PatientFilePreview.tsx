import { useEffect, useMemo, useState } from 'react'
import { AppNoticeStack } from '../components/AppNoticeStack'
import { appNoticeEventName, createAppNoticeId, type AppNotice } from '../lib/appNotice'
import { PatientCaseManagement } from '../components/patients/PatientCaseManagement'
import { CopyPatientLinkButton } from '../components/patients/CopyPatientLinkButton'
import { PatientLinkAccessControls } from '../components/patients/PatientLinkAccessControls'
import { OnboardingOutstandingNotice } from '../components/OnboardingOutstandingNotice'
import { ConsentSignatureView } from '../components/patients/ConsentSignatureView'
import { Tabs } from '../components/ui'
import type { Database } from '../lib/database.types'
import type { FeedbackCommunicationRow } from '../lib/feedbackCommunication'
import type { PatientCaseSection, PatientWorkspaceSection } from '../lib/patientCaseManagement'

type PatientRow = Database['public']['Tables']['patients']['Row']
type ClinicalNoteRow = Database['public']['Tables']['clinical_notes']['Row']
type PatientHistoryEventRow = Database['public']['Tables']['patient_history_events']['Row']
type ResponsiblePartyRow = Database['public']['Tables']['responsible_parties']['Row']

const previewPatient = {
  id: 'pat-ami',
  tenant_id: 'tenant-harbour',
  patient_number: 'PT-1042',
  patient_status: 'active',
  patient_type: 'child',
  title: null,
  first_name: 'Amina',
  last_name: 'Cole',
  preferred_name: 'Ami',
  date_of_birth: '2016-04-12',
  id_number: null,
  gender: null,
  language: 'English',
  email: 'ami.cole@example.test',
  phone: '021 000 0101',
  referral_source: null,
  active_icd10_code: null,
  assigned_therapist_profile_id: null,
  intake_sent_at: '2026-12-28T08:00:00.000Z',
  intake_started_at: null,
  intake_completed_at: null,
  reviewed_at: null,
  archived_at: null,
  archive_reason: null,
  merged_into_patient_id: null,
  metadata: {},
  created_by_profile_id: null,
  updated_by_profile_id: null,
  deleted_at: null,
  created_at: '2026-12-01T08:00:00.000Z',
  updated_at: '2026-12-01T08:00:00.000Z',
} as PatientRow

const previewContact = {
  id: 'party-jordan',
  tenant_id: 'tenant-harbour',
  patient_id: 'pat-ami',
  party_type: 'person',
  relationship_to_patient: 'parent',
  full_name: 'Jordan Cole',
  organisation_name: null,
  id_number: null,
  email: 'jordan.cole@example.test',
  phone: '021 000 0102',
  is_primary: true,
  is_billing_contact: true,
  account_responsibility_status: 'active',
  medical_aid_member_number: null,
  medical_aid_dependant_code: null,
  metadata: {},
  created_by_profile_id: null,
  updated_by_profile_id: null,
  deleted_at: null,
  created_at: '2026-12-01T08:00:00.000Z',
  updated_at: '2026-12-01T08:00:00.000Z',
} as ResponsiblePartyRow

const previewSecondContact = {
  ...previewContact,
  id: 'party-sam',
  full_name: 'Sam Cole',
  email: 'sam.cole@example.test',
  phone: '021 000 0103',
  is_primary: false,
  is_billing_contact: false,
  relationship_to_patient: 'guardian',
} as ResponsiblePartyRow

const previewProcessNote = {
  id: 'note-process-1',
  tenant_id: 'tenant-harbour',
  patient_id: 'pat-ami',
  clinical_encounter_id: null,
  booking_id: 'book-ami',
  session_id: 'ses-ami',
  responsible_therapist_profile_id: null,
  author_profile_id: 'user-lebo',
  note_type: 'process_note',
  note_title: 'Process Note',
  note_status: 'finalised',
  clinical_visibility: 'internal',
  patient_visible_allowed: false,
  is_restricted: false,
  latest_version_id: 'ver-1',
  finalised_at: '2026-12-18T10:12:00.000Z',
  finalised_by_profile_id: 'user-lebo',
  signed_at: null,
  signed_by_profile_id: null,
  amended_at: null,
  amended_by_profile_id: null,
  locked_at: null,
  locked_by_profile_id: null,
  amendment_count: 0,
  metadata: {},
  lock_version: 1,
  created_by_profile_id: 'user-lebo',
  updated_by_profile_id: 'user-lebo',
  deleted_at: null,
  created_at: '2026-12-18T10:05:00.000Z',
  updated_at: '2026-12-18T10:12:00.000Z',
} as ClinicalNoteRow

const previewFeedback: FeedbackCommunicationRow[] = [
  {
    id: 'fb-1',
    tenant_id: 'tenant-harbour',
    patient_id: 'pat-ami',
    booking_id: 'book-ami',
    session_id: 'ses-ami',
    author_profile_id: 'user-lebo',
    author_display_name: 'Lebo Mokoena',
    subject: 'Home practice for this week',
    body: 'Please try the breathing exercise twice a day.',
    recipient_email: 'jordan.cole@example.test',
    recipient_type: 'responsible_party',
    email_status: 'accepted',
    communication_request_id: null,
    sent_at: '2026-12-18T10:20:00.000Z',
    metadata: {},
    created_at: '2026-12-18T10:20:00.000Z',
    updated_at: '2026-12-18T10:20:00.000Z',
    deleted_at: null,
  },
  {
    id: 'fb-2',
    tenant_id: 'tenant-harbour',
    patient_id: 'pat-ami',
    booking_id: null,
    session_id: null,
    author_profile_id: 'user-sam',
    author_display_name: 'Sam Naidoo',
    subject: 'Clinic closed on Friday',
    body: 'The practice will be closed this Friday. Please reply if you need another time.',
    recipient_email: null,
    recipient_type: 'patient',
    email_status: 'not_emailed_no_email',
    communication_request_id: null,
    sent_at: null,
    metadata: {},
    created_at: '2026-12-20T09:00:00.000Z',
    updated_at: '2026-12-20T09:00:00.000Z',
    deleted_at: null,
  },
]

const previewHistory = [
  {
    id: 'hist-1',
    tenant_id: 'tenant-harbour',
    patient_id: 'pat-ami',
    event_type: 'feedback_communication_sent',
    event_title: 'Communication sent',
    event_body: 'Sent by Lebo Mokoena.',
    source_table: 'patient_feedback_communications',
    source_id: 'fb-1',
    is_patient_visible: false,
    patient_visible_title: null,
    patient_visible_body: null,
    occurred_at: '2026-12-18T10:20:00.000Z',
    created_by_profile_id: 'user-lebo',
    metadata: {
      subject: 'Home practice for this week',
      sender: 'Lebo Mokoena',
      recipients: ['ami.cole@example.test', 'jordan.cole@example.test'],
    },
    deleted_at: null,
    created_at: '2026-12-18T10:20:00.000Z',
    updated_at: '2026-12-18T10:20:00.000Z',
  },
  {
    id: 'hist-2',
    tenant_id: 'tenant-harbour',
    patient_id: 'pat-ami',
    event_type: 'clinical_note_finalised',
    event_title: 'Process note completed by Lebo Mokoena',
    event_body: 'Completed by Lebo Mokoena',
    source_table: 'clinical_notes',
    source_id: 'note-process-1',
    is_patient_visible: false,
    patient_visible_title: null,
    patient_visible_body: null,
    occurred_at: '2026-12-18T10:12:00.000Z',
    created_by_profile_id: 'user-lebo',
    metadata: {},
    deleted_at: null,
    created_at: '2026-12-18T10:12:00.000Z',
    updated_at: '2026-12-18T10:12:00.000Z',
  },
  {
    id: 'hist-3',
    tenant_id: 'tenant-harbour',
    patient_id: 'pat-ami',
    event_type: 'session_completed',
    event_title: 'Session completed',
    event_body: 'A session was completed.',
    source_table: 'sessions',
    source_id: 'ses-ami',
    is_patient_visible: true,
    patient_visible_title: 'Session completed',
    patient_visible_body: null,
    occurred_at: '2027-01-01T14:14:14.000Z',
    created_by_profile_id: 'user-lebo',
    metadata: { booking_id: 'book-ami' },
    deleted_at: null,
    created_at: '2027-01-01T14:14:14.000Z',
    updated_at: '2027-01-01T14:14:14.000Z',
  },
  {
    id: 'hist-4',
    tenant_id: 'tenant-harbour',
    patient_id: 'pat-ami',
    event_type: 'invoice_created',
    event_title: 'Draft invoice created',
    event_body: 'DRAFT-CC0ED6D5 created from the completed session.',
    source_table: 'invoices',
    source_id: 'inv-ami',
    is_patient_visible: false,
    patient_visible_title: null,
    patient_visible_body: null,
    occurred_at: '2027-01-01T14:15:00.000Z',
    created_by_profile_id: 'user-lebo',
    metadata: {},
    deleted_at: null,
    created_at: '2027-01-01T14:15:00.000Z',
    updated_at: '2027-01-01T14:15:00.000Z',
  },
] as PatientHistoryEventRow[]

export function PatientFilePreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const requested = (params.get('section') ?? 'process_notes') as PatientCaseSection
  const requestedTab = params.get('tab')
  const requestedWorkspace = requestedTab === 'overview' || requestedTab === 'details' ? requestedTab : 'case_management'
  const previewLinkOff = params.get('link') === 'off'
  const [section, setSection] = useState<PatientWorkspaceSection>(requestedWorkspace)
  const previewSignature = useMemo(() => fictionalSignaturePng(), [])
  const [caseSection, setCaseSection] = useState<PatientCaseSection>(requested)
  const [feedbackItems, setFeedbackItems] = useState(previewFeedback)
  const [notices, setNotices] = useState<AppNotice[]>([])

  useEffect(() => {
    function handleNotice(event: Event) {
      const detail = (event as CustomEvent<AppNotice>).detail
      if (!detail?.message) return
      const notice = { ...detail, id: detail.id ?? createAppNoticeId() }
      setNotices((current) => [...current.filter((item) => item.id !== notice.id), notice].slice(-4))
      if (notice.tone === 'success') {
        window.setTimeout(() => {
          setNotices((current) => current.filter((item) => item.id !== notice.id))
        }, 5200)
      }
    }
    function handleDismiss(event: Event) {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id
      if (!id) return
      setNotices((current) => current.filter((item) => item.id !== id))
    }
    window.addEventListener(appNoticeEventName, handleNotice)
    window.addEventListener('allidesk:notice-dismiss', handleDismiss)
    return () => {
      window.removeEventListener(appNoticeEventName, handleNotice)
      window.removeEventListener('allidesk:notice-dismiss', handleDismiss)
    }
  }, [])
  const workspaceTabs = useMemo(() => ([
    { id: 'overview' as const, label: 'Overview' },
    { id: 'details' as const, label: 'Personal Details' },
    { id: 'accounts' as const, label: 'Accounts' },
    { id: 'case_management' as const, label: 'Case Management' },
  ]), [])

  return (
    <div className="patients-engine-page" style={{ padding: 16, maxWidth: 980, margin: '0 auto' }}>
      <div className="topbar-actions" style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
        <AppNoticeStack
          notices={notices}
          firstName="Lebo"
          timeZone="Africa/Johannesburg"
          showGreeting={false}
          onDismissNotice={(id) => setNotices((current) => current.filter((notice) => notice.id !== id))}
        />
      </div>
      <div className="practice-location-cards" style={{ marginBottom: 16 }}>
        <div className="patient-list-row active">
          <button type="button">
            <div>
              <strong>Ami Cole</strong>
              <span>HAH-0007 · Child</span>
            </div>
          </button>
          <CopyPatientLinkButton patientId="pat-ami" previewUrl="https://allidesk.co.za/p/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" />
        </div>
      </div>
      <div className="patients-file-workspace-head">
        <div className="patients-file-header">
          <div>
            <span>Patient File</span>
            <h2>Ami Cole</h2>
            <small className="patient-number-with-copy">
              HAH-0007 · Fictional preview
              <CopyPatientLinkButton patientId="pat-ami" previewUrl="https://allidesk.co.za/p/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" showLabel />
            </small>
          </div>
          <PatientLinkAccessControls
            patientId="pat-ami"
            canManage
            previewUrl="https://allidesk.co.za/p/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
            previewStatus={previewLinkOff
              ? { active: false, active_until: null, link_status: 'revoked' }
              : { active: true, active_until: null, link_status: 'active' }}
          />
        </div>
        <OnboardingOutstandingNotice patient={previewPatient} previewStatus="sent" compact />
        <Tabs
          className="patients-workspace-tabs"
          label="Patient file sections"
          value={section}
          onChange={setSection}
          items={workspaceTabs}
        />
      </div>
      {section === 'overview' ? (
        <div className="patient-overview-workspace">
          <div className="patient-overview-details-grid">
            <section className="ui-card patient-overview-card">
              <div className="patient-overview-card-heading">
                <div><span>Patient details</span><h3>Amina Cole</h3></div>
              </div>
              <dl className="patient-overview-detail-list">
                <div><dt>Patient number</dt><dd>HAH-0007</dd></div>
                <div><dt>Date of birth</dt><dd>12/04/2016</dd></div>
                <div><dt>Cellphone</dt><dd>021 000 0101</dd></div>
                <div><dt>Email</dt><dd>Not captured</dd></div>
              </dl>
            </section>
            <section className="ui-card patient-overview-card">
              <div className="patient-overview-card-heading">
                <div>
                  <span>Parent / Guardian</span>
                  <h3>Jordan Cole</h3>
                </div>
              </div>
              <dl className="patient-overview-detail-list">
                <div><dt>Relationship</dt><dd>Parent</dd></div>
                <div><dt>Cellphone</dt><dd>021 000 0102</dd></div>
                <div><dt>Email</dt><dd>jordan.cole@example.test</dd></div>
                <div><dt>Contact type</dt><dd>Primary contact</dd></div>
              </dl>
            </section>
          </div>
          <section className="ui-card patient-overview-note-card" aria-labelledby="booking-intake-note-heading">
            <div className="patient-overview-card-heading">
              <div>
                <span>Internal note</span>
                <h3 id="booking-intake-note-heading">Booking intake note</h3>
              </div>
            </div>
            <p>Referral from school. Assessment for speech delay and classroom listening.</p>
            <small>Internal practice information. Never shared through Patient Link.</small>
          </section>
        </div>
      ) : section === 'details' ? (
        <section className="ui-card practice-profile-form-card patient-detail-editor is-saved">
          <div className="practice-profile-form-header">
            <div><span>Consents</span><h3>POPIA</h3></div>
          </div>
          <div className="patients-record-list">
            <button className="active" type="button">
              <strong>POPIA</strong>
              <span>Accepted · Charl Spurgon</span>
            </button>
          </div>
          <div className="settings-form-grid patients-form-grid">
            <label><span>Signed by</span><input value="Charl Spurgon" disabled readOnly /></label>
            <label><span>Source</span><input value="Patient Link" disabled readOnly /></label>
            <label className="wide-field"><span>Consent text</span><textarea value="I acknowledge the practice POPIA notice and consent to my details being stored and used for my care and billing, and I agree to the practice terms." disabled readOnly /></label>
          </div>
          <ConsentSignatureView
            signedByName="Charl Spurgon"
            signedAt="2027-01-01T18:40:00.000Z"
            signatureUrl={previewSignature}
          />
        </section>
      ) : section === 'case_management' ? (
        <PatientCaseManagement
          patient={previewPatient}
          tenantId="tenant-harbour"
          profileId="user-lebo"
          canViewClinical
          canManageClinical
          canViewFeedback
          canCreateFeedback
          selectedCaseSection={caseSection}
          onCaseSectionChange={setCaseSection}
          processNotes={[previewProcessNote]}
          processNoteSkips={[]}
          sessionFeedback={[]}
          feedbackItems={feedbackItems}
          contacts={[previewContact, previewSecondContact]}
          practiceName="Harbour Allied Health"
          historyEvents={previewHistory}
          previewNoteBodies={{ 'note-process-1': 'Reviewed goals and planned home practice.' }}
          previewHistorySessions={{
            'hist-3': {
              sessionId: 'ses-ami',
              bookingId: 'book-ami',
              startAt: '2027-01-01T10:00:00',
              endAt: '2027-01-01T11:00:00',
              service: 'Speech therapy session',
              therapist: 'Lebo Mokoena',
              place: 'Room 2',
              missingBooking: false,
            },
          }}
          previewHistoryCommunications={{
            'hist-1': {
              sender: 'Lebo Mokoena',
              recipients: ['ami.cole@example.test', 'jordan.cole@example.test'],
              subject: 'Home practice for this week',
              body: 'Please try the breathing exercise twice a day. A short practice after school is enough, and you can send a note if anything feels unclear.',
              resources: [{ title: 'Home programme: pencil grasp', shareUrl: 'https://app.allidesk.co.za/r/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' }],
              deliveryStatus: 'Email sent',
            },
          }}
          onFeedbackSent={(item) => setFeedbackItems((current) => [item, ...current])}
        />
      ) : (
        <p>Preview focuses on Case Management.</p>
      )}
    </div>
  )
}

function fictionalSignaturePng() {
  const canvas = document.createElement('canvas')
  canvas.width = 640
  canvas.height = 180
  const context = canvas.getContext('2d')
  if (!context) return ''
  context.strokeStyle = '#181818'
  context.lineWidth = 3
  context.lineCap = 'round'
  context.lineJoin = 'round'
  context.beginPath()
  context.moveTo(48, 118)
  context.bezierCurveTo(90, 40, 140, 150, 190, 78)
  context.bezierCurveTo(230, 28, 250, 140, 310, 86)
  context.bezierCurveTo(360, 42, 390, 130, 470, 92)
  context.stroke()
  return canvas.toDataURL('image/png')
}
