import { BookingFormsPanel } from '../components/BookingFormsPanel'
import { OnboardingOutstandingNotice } from '../components/OnboardingOutstandingNotice'
import { PatientFormAnswersCard } from '../components/PatientFormAnswersCard'
import { PersonalTodoList } from '../components/overview/PersonalTodoList'
import { Card, Tabs } from '../components/ui'
import { AppShell, MainContent, Topbar } from '../layout/AppShell'
import { PracticeSidebar, practiceNavigationItems } from '../layout/PracticeSidebar'
import { appRoutes } from '../routes/appRoutes'
import { PracticeFormsPage } from './PracticeForms'
import { FormQuestionField } from '../components/PracticeFormFillModal'

const previewForms = [
  { id: 'form-intake', name: 'First visit intake', description: 'Goals and school context', purpose: 'intake' as const, is_active: true, include_in_patient_link_onboarding: true, current_version_number: 2 },
  { id: 'form-sensory', name: 'Sensory snapshot', description: 'Short sensory questions', purpose: 'assessment' as const, is_active: true, include_in_patient_link_onboarding: false, current_version_number: 1 },
]

const previewEditor = {
  id: 'form-intake',
  name: 'First visit intake',
  description: 'Goals and school context for the first session.',
  purpose: 'intake' as const,
  is_active: true,
  include_in_patient_link_onboarding: true,
  questions: [
    { question_key: 'q1', question_type: 'profile_field' as const, question_text: 'Date of birth', help_text: 'Taken from the patient profile.', is_required: false, is_active: true, display_order: 1, options: [], profile_field_key: 'date_of_birth' },
    { question_key: 'q2', question_type: 'long_text' as const, question_text: 'What would you like help with first?', help_text: 'A short description of the main concern.', is_required: true, is_active: true, display_order: 2, options: [], profile_field_key: '' },
    { question_key: 'q3', question_type: 'single_choice' as const, question_text: 'Who usually brings the child?', help_text: '', is_required: true, is_active: true, display_order: 3, options: ['Parent', 'Guardian', 'Other'], profile_field_key: '' },
    { question_key: 'q4', question_type: 'short_text' as const, question_text: 'Medical aid number', help_text: '', is_required: false, is_active: true, display_order: 4, options: [], profile_field_key: '' },
  ],
}

const previewPatient = {
  id: 'pat-ami',
  intake_sent_at: '2026-12-28T08:00:00.000Z',
  intake_started_at: null,
  intake_completed_at: null,
}

export function OnboardingPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view') ?? 'builder'
  const adminPreviewRoutes = appRoutes.filter((item) => item.showInNav !== false)

  return (
    <AppShell
      sidebar={(
        <PracticeSidebar
          pathname="/practice/profile"
          routes={adminPreviewRoutes}
          practiceItems={practiceNavigationItems}
          practiceName="Harbour Kids Therapy"
          timeZone="Africa/Johannesburg"
          displayName="Lebo Mokoena"
          email="lebo@harbour.example"
          roleLabel="Admin"
          workspaceName="Harbour Kids Therapy"
          onLogout={() => undefined}
          hrefForPath={() => '/onboarding-preview'}
          defaultPracticeOpen
        />
      )}
      topbar={<Topbar title="Onboarding preview" />}
    >
      <MainContent>
        {view === 'builder' && <PracticeFormsPage previewForms={previewForms} previewEditor={previewEditor} />}

        {view === 'patient-link' && (
          <main className="external-patient-link-page">
            <section className="external-patient-link-shell">
              <header className="external-patient-link-header">
                <div>
                  <span>Patient Link</span>
                  <h1>Harbour Kids Therapy</h1>
                  <p>Ami Cole</p>
                </div>
              </header>
              <Card className="external-patient-link-card external-patient-link-intake">
                <span>Before your visit</span>
                <h2>First visit intake</h2>
                <p>Please complete these questions after your personal details.</p>
                <form className="external-patient-link-intake-form practice-form-fill-form">
                  <FormQuestionField question={{ ...previewEditor.questions[0], profile_value: '2016-04-12' }} value="" onChange={() => undefined} />
                  <FormQuestionField question={previewEditor.questions[1]} value="Ami finds noisy classrooms hard." onChange={() => undefined} />
                  <FormQuestionField question={previewEditor.questions[2]} value="Parent" onChange={() => undefined} />
                </form>
                <div className="consent-placeholder-slot">Consent, POPIA and privacy will be added here as a later onboarding step.</div>
              </Card>
            </section>
          </main>
        )}

        {view === 'profile' && (
          <div className="patients-file-workspace">
            <div className="patients-file-workspace-head">
              <div className="patients-file-header">
                <div>
                  <span>Patient File</span>
                  <h2>Ami Cole</h2>
                  <small>PT-1042</small>
                </div>
              </div>
              <OnboardingOutstandingNotice patient={previewPatient} previewStatus="sent" />
              <Tabs
                className="patients-workspace-tabs"
                label="Patient file sections"
                value="overview"
                onChange={() => undefined}
                items={[
                  { id: 'overview', label: 'Overview' },
                  { id: 'details', label: 'Personal Details' },
                  { id: 'accounts', label: 'Accounts' },
                  { id: 'case_management', label: 'Case Management' },
                ]}
              />
            </div>
            <PatientFormAnswersCard
              patientId="pat-ami"
              previewSubmissions={[{
                id: 'sub-1',
                form_id: 'form-intake',
                form_name: 'First visit intake',
                purpose: 'intake',
                form_version_number: 2,
                booking_id: 'book-ami',
                status: 'completed',
                captured_by: 'staff',
                captured_by_name: 'Lebo Mokoena',
                completed_at: '2027-01-01T09:15:00.000Z',
                updated_at: '2027-01-01T09:15:00.000Z',
                answers: [
                  { question_key: 'q1', question_type: 'profile_field', question_text: 'Date of birth', help_text: null, profile_field_key: 'date_of_birth', answer_text: '2016-04-12', answer_json: null },
                  { question_key: 'q2', question_type: 'long_text', question_text: 'What would you like help with first?', help_text: null, profile_field_key: null, answer_text: 'Ami finds noisy classrooms hard.', answer_json: null },
                ],
              }]}
            />
          </div>
        )}

        {view === 'session' && (
          <Card className="practice-profile-form-card">
            <div className="session-patient-heading">
              <span>Session workspace</span>
              <h3>Ami Cole</h3>
            </div>
            <OnboardingOutstandingNotice
              patient={previewPatient}
              bookingId="book-ami"
              previewStatus="sent"
              previewForms={[{ form_id: 'form-intake', name: 'First visit intake', purpose: 'intake', status: 'not_started', submission_id: null }]}
            />
            <BookingFormsPanel
              patientId="pat-ami"
              bookingId="book-ami"
              canEdit
              previewAvailable={previewForms}
              previewForms={[{ form_id: 'form-intake', name: 'First visit intake', purpose: 'intake', status: 'not_started', submission_id: null }]}
              previewFill={{
                formName: 'First visit intake',
                questions: [
                  { ...previewEditor.questions[0], profile_value: '2016-04-12' },
                  previewEditor.questions[1],
                  previewEditor.questions[2],
                ],
              }}
            />
          </Card>
        )}

        {view === 'todo' && (
          <Card>
            <span>My To Do’s</span>
            <h3>Today</h3>
            <PersonalTodoList
              todos={[{ id: 'todo-onboard', title: 'Send onboarding link to Ami Cole before 02 Jan 2027', due_date: '2027-01-02', patient_id: 'pat-ami', completed_at: null, created_at: '2027-01-01T08:00:00.000Z' }]}
              patients={[{ id: 'pat-ami', first_name: 'Amina', last_name: 'Cole', preferred_name: 'Ami' }]}
              todayKey="2027-01-01"
              onAdd={async () => undefined}
              onToggle={async () => undefined}
              onEdit={async () => undefined}
              onDelete={async () => undefined}
            />
          </Card>
        )}
      </MainContent>
    </AppShell>
  )
}
