import { useState } from 'react'
import { EditableField } from '../components/EditableField'
import { ServiceDurationSelect } from '../components/ServiceDurationSelect'
import { Button, Card } from '../components/ui'
import { AppShell, MainContent, Topbar } from '../layout/AppShell'
import { PracticeSidebar, practiceNavigationItems } from '../layout/PracticeSidebar'
import { appRoutes } from '../routes/appRoutes'

const adminPreviewRoutes = appRoutes.filter((item) => item.showInNav !== false)

export function PracticeSetupPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const section = params.get('section') ?? 'therapists'
  const [duration, setDuration] = useState('45')

  return (
    <AppShell
      sidebar={(
        <PracticeSidebar
          pathname="/practice/setup"
          routes={adminPreviewRoutes}
          practiceItems={practiceNavigationItems}
          practiceName="Harbour Kids Therapy"
          timeZone="Africa/Johannesburg"
          displayName="Lebo Mokoena"
          email="lebo@harbour.example"
          roleLabel="Admin"
          workspaceName="Harbour Kids Therapy"
          onLogout={() => undefined}
          hrefForPath={() => '/practice-setup-preview'}
          defaultPracticeOpen
        />
      )}
      topbar={<Topbar title="Practice Setup" />}
    >
      <MainContent>
        {section === 'therapists' && (
          <Card className="practice-profile-form-card">
            <div className="practice-profile-form-header">
              <div>
                <span>Edit therapist</span>
                <h3>Sam Patel</h3>
              </div>
              <Button>Save therapist profile</Button>
            </div>
            <div className="settings-form-grid practice-therapist-form">
              <EditableField label="Display name" isEditing value="Sam Patel">
                <input defaultValue="Sam Patel" />
              </EditableField>
              <EditableField label="Profession" isEditing value="Occupational therapist">
                <input defaultValue="Occupational therapist" />
              </EditableField>
              <div className="wide-field">
                <strong>Own bank account</strong>
                <p>Enter these details later if this therapist bills with their own bank account. They override the practice bank on invoices. Leave blank to keep practice banking.</p>
              </div>
              <EditableField label="Own account name" isEditing value="Sam Patel Therapy">
                <input defaultValue="Sam Patel Therapy" />
              </EditableField>
              <EditableField label="Own bank" isEditing value="Example Bank">
                <input defaultValue="Example Bank" />
              </EditableField>
              <EditableField label="Own account number" isEditing value="62000111222">
                <input defaultValue="62000111222" />
              </EditableField>
              <EditableField label="Own branch code" isEditing value="250655">
                <input defaultValue="250655" />
              </EditableField>
              <EditableField label="Own account type" isEditing value="Current">
                <input defaultValue="Current" />
              </EditableField>
            </div>
          </Card>
        )}
        {section === 'services' && (
          <Card className="practice-profile-form-card">
            <div className="practice-profile-form-header">
              <div>
                <span>Edit procedure</span>
                <h3>Speech therapy session</h3>
              </div>
              <Button>Save procedure</Button>
            </div>
            <div className="settings-form-grid finance-procedure-form">
              <EditableField label="Name" isEditing value="Speech therapy session">
                <input defaultValue="Speech therapy session" />
              </EditableField>
              <EditableField label="ICD-10 code" isEditing value="Z50.1">
                <input defaultValue="Z50.1" />
              </EditableField>
              <EditableField label="Procedure code" isEditing value="66108">
                <input defaultValue="66108" />
              </EditableField>
              <EditableField label="Price" isEditing value="R 850,00">
                <input defaultValue="850" />
              </EditableField>
              <EditableField label="Duration" isEditing value="45 min">
                <ServiceDurationSelect value={duration} onChange={setDuration} />
              </EditableField>
            </div>
          </Card>
        )}
        <p className="patient-import-preview-note">Fictional preview data only.</p>
      </MainContent>
    </AppShell>
  )
}
