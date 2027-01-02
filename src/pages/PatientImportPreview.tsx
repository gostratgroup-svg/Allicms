import { AppNoticeStack } from '../components/AppNoticeStack'
import { SearchBar } from '../components/ui'
import { AppShell, MainContent, Topbar } from '../layout/AppShell'
import { PracticeSidebar, practiceNavigationItems } from '../layout/PracticeSidebar'
import { appRoutes } from '../routes/appRoutes'
import {
  autoMatchPatientHeaders,
  parseCsv,
  previewPatientImportRows,
  type PatientImportResult,
} from '../lib/patientImport'
import { PatientImportPanel } from './PatientImportPanel'

const previewCsv = [
  'Name,Surname,DOB,Email,Phone,Medical aid,Scheme,Member number',
  'Amina,Cole,12/04/2016,ami.cole@example.test,021 000 0101,yes,Example Medical Aid,123456',
  ',Mokoena,not-a-date,bad-email,12,,,',
  'Lebo,Naidoo,03/11/1988,lebo.naidoo@example.test,082 000 0104,no,,',
].join('\n')

const existingPatients = [{
  id: 'pat-ami',
  first_name: 'Amina',
  last_name: 'Cole',
  date_of_birth: '2016-04-12',
  email: 'ami.cole@example.test',
  patient_number: 'HK-1001',
}]

const previewTable = parseCsv(previewCsv)
const previewRows = previewPatientImportRows(previewTable, autoMatchPatientHeaders(previewTable[0]), existingPatients)

const previewResult: PatientImportResult = {
  created: [{ rowNumber: 4, patientId: 'preview-1', patientNumber: 'HK-0020', name: 'Lebo Naidoo' }],
  skipped: [
    { rowNumber: 2, name: 'Amina Cole', reason: 'Same email as Amina Cole (HK-1001)' },
    { rowNumber: 3, name: 'Mokoena', reason: 'First name is required' },
  ],
  failed: [],
}

export function PatientImportPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const view = params.get('view') ?? 'list'
  const adminPreviewRoutes = appRoutes.filter((item) => item.showInNav !== false)

  return (
    <AppShell
      sidebar={(
        <PracticeSidebar
          pathname="/patients"
          routes={adminPreviewRoutes}
          practiceItems={practiceNavigationItems}
          practiceName="Harbour Kids Therapy"
          timeZone="Africa/Johannesburg"
          displayName="Lebo Mokoena"
          email="lebo@harbour.example"
          roleLabel="Admin"
          workspaceName="Harbour Kids Therapy"
          onLogout={() => undefined}
          hrefForPath={() => '/patients-import-preview'}
          defaultPracticeOpen
        />
      )}
      topbar={<Topbar title="Patients" />}
    >
      <MainContent>
        <div className="patients-engine-page">
          <div className="page-toolbar patients-filter-row">
            <SearchBar label="Search patients" value="" placeholder="Name, number, phone or email" onChange={() => undefined} />
            <label>
              <span>Status</span>
              <select defaultValue="all">
                <option value="all">All statuses</option>
              </select>
            </label>
            <PatientImportPanel
              canImport
              preview
              previewOpen={view === 'preview' || view === 'result'}
              previewRows={view === 'preview' || view === 'result' ? previewRows : undefined}
              previewResult={view === 'result' ? previewResult : null}
              existingPatients={existingPatients}
            />
          </div>
          <div className="practice-location-cards">
            <div className="patient-list-row">
              <button type="button">
                <div>
                  <strong>Amina Cole</strong>
                  <span>HK-1001 · Child</span>
                </div>
              </button>
            </div>
          </div>
          <p className="patient-import-preview-note">Fictional preview data only.</p>
        </div>
        <AppNoticeStack notices={[]} firstName="Lebo" timeZone="Africa/Johannesburg" showGreeting={false} onDismissNotice={() => undefined} />
      </MainContent>
    </AppShell>
  )
}
