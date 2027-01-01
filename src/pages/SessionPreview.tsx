import { useMemo, useState } from 'react'
import { SessionCompletionDialog, type CompletionTodoDraft } from '../components/SessionCompletionDialog'
import { Button, ButtonLink, Card, StatusBadge } from '../components/ui'
import { getDisplayedSessionStatus } from '../lib/sessionStatus'

const previewNow = new Date('2027-01-01T12:20:00.000Z')
const timeZone = 'Africa/Johannesburg'

const previewSessions = [
  {
    id: 'ses-future',
    patientName: 'Ami Cole',
    startAt: '2027-01-01T16:00:00+02:00',
    endAt: '2027-01-01T17:00:00+02:00',
    sessionStatus: 'not_started',
    bookingStatus: 'scheduled',
  },
  {
    id: 'ses-current',
    patientName: 'Ben Hart',
    startAt: '2027-01-01T14:00:00+02:00',
    endAt: '2027-01-01T15:00:00+02:00',
    sessionStatus: 'not_started',
    bookingStatus: 'scheduled',
  },
  {
    id: 'ses-ended',
    patientName: 'Cara Nguyen',
    startAt: '2027-01-01T10:00:00+02:00',
    endAt: '2027-01-01T11:00:00+02:00',
    sessionStatus: 'not_started',
    bookingStatus: 'confirmed',
  },
]

export function SessionPreviewPage() {
  const params = new URLSearchParams(window.location.search)
  const showDialog = params.get('dialog') !== '0'
  const [dialogOpen, setDialogOpen] = useState(showDialog)
  const [detailsOpen, setDetailsOpen] = useState(params.get('details') === '1')
  const [processNote, setProcessNote] = useState('Ben settled quickly and practised the home programme with less prompting.')
  const [todoTitle, setTodoTitle] = useState('Send home practice sheet')
  const [todoDueDate, setTodoDueDate] = useState('2027-01-03')
  const [todos, setTodos] = useState<CompletionTodoDraft[]>([
    { id: 'todo-preview-1', title: 'Call parent after school', dueDate: '2027-01-02' },
  ])
  const current = previewSessions[1]
  const displayed = useMemo(() => getDisplayedSessionStatus({
    sessionStatus: current.sessionStatus,
    bookingStatus: current.bookingStatus,
    startAt: current.startAt,
    endAt: current.endAt,
    now: previewNow,
    timeZone,
  }), [current.bookingStatus, current.endAt, current.sessionStatus, current.startAt])

  return (
    <div className="booking-engine-page session-engine-page" style={{ padding: 18 }}>
      <Card className="practice-profile-form-card">
        <div className="practice-profile-form-header">
          <div className="session-patient-heading">
            <span>Session workspace</span>
            <h3>{current.patientName}</h3>
            <div className="session-patient-status-row">
              <StatusBadge tone={displayed.tone}>{displayed.label}</StatusBadge>
            </div>
          </div>
          <div className="session-header-actions">
            <div className="patients-action-row">
              <ButtonLink variant="secondary" to="/session-preview">Patient File</ButtonLink>
              <Button onClick={() => setDialogOpen(true)}>Completed</Button>
            </div>
            <div className="session-terminal-secondary-actions" aria-label="Other session outcomes">
              <button type="button">Cancelled</button>
              <span aria-hidden="true">·</span>
              <button type="button">No Show</button>
            </div>
          </div>
        </div>
        <p className="quiet">Fictional preview data for 1 January 2027, 14:20 Africa/Johannesburg.</p>
        <div className="booking-agenda-list" style={{ marginTop: 12 }}>
          {previewSessions.map((session) => {
            const status = getDisplayedSessionStatus({
              sessionStatus: session.sessionStatus,
              bookingStatus: session.bookingStatus,
              startAt: session.startAt,
              endAt: session.endAt,
              now: previewNow,
              timeZone,
            })
            return (
              <button type="button" key={session.id}>
                <div className="booking-agenda-time">
                  <strong>{session.startAt.slice(11, 16)}</strong>
                  <span>60 min</span>
                </div>
                <div>
                  <strong>{session.patientName}</strong>
                  <span>Preview therapist · fictional appointment</span>
                </div>
                <StatusBadge tone={status.tone}>{status.label}</StatusBadge>
              </button>
            )
          })}
        </div>
      </Card>

      {dialogOpen && (
        <SessionCompletionDialog
          intent="complete"
          saving={false}
          error=""
          detailsOpen={detailsOpen}
          actualStartAt="2027-01-01T14:00"
          actualEndAt="2027-01-01T15:00"
          attendanceOutcome="attended"
          sessionOutcome="completed_as_planned"
          attendanceOutcomes={['attended', 'partial_attendance']}
          sessionOutcomes={['completed_as_planned', 'completed_with_changes', 'follow_up_required']}
          canWriteProcessNote
          processNote={processNote}
          processNoteLocked={false}
          todoTitle={todoTitle}
          todoDueDate={todoDueDate}
          todos={todos}
          onClose={() => setDialogOpen(false)}
          onToggleDetails={() => setDetailsOpen((currentOpen) => !currentOpen)}
          onActualStartAtChange={() => undefined}
          onActualEndAtChange={() => undefined}
          onAttendanceOutcomeChange={() => undefined}
          onSessionOutcomeChange={() => undefined}
          onProcessNoteChange={setProcessNote}
          onTodoTitleChange={setTodoTitle}
          onTodoDueDateChange={setTodoDueDate}
          onAddTodo={() => {
            if (!todoTitle.trim()) return
            setTodos((currentTodos) => [...currentTodos, { id: `todo-${currentTodos.length + 1}`, title: todoTitle.trim(), dueDate: todoDueDate }])
            setTodoTitle('')
            setTodoDueDate('')
          }}
          onRemoveTodo={(id) => setTodos((currentTodos) => currentTodos.filter((todo) => todo.id !== id))}
          onSubmit={() => setDialogOpen(false)}
        />
      )}
    </div>
  )
}
