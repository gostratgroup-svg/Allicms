import { createPortal } from 'react-dom'
import { Button, ModalCloseButton } from './ui'

export type CompletionTodoDraft = {
  id: string
  title: string
  dueDate: string
}

type SessionCompletionDialogProps = {
  intent: 'complete' | 'confirm_invoice'
  saving: boolean
  error: string
  detailsOpen: boolean
  actualStartAt: string
  actualEndAt: string
  attendanceOutcome: string
  sessionOutcome: string
  attendanceOutcomes: string[]
  sessionOutcomes: string[]
  canWriteProcessNote: boolean
  processNote: string
  processNoteLocked: boolean
  todoTitle: string
  todoDueDate: string
  todos: CompletionTodoDraft[]
  onClose: () => void
  onToggleDetails: () => void
  onActualStartAtChange: (value: string) => void
  onActualEndAtChange: (value: string) => void
  onAttendanceOutcomeChange: (value: string) => void
  onSessionOutcomeChange: (value: string) => void
  onProcessNoteChange: (value: string) => void
  onTodoTitleChange: (value: string) => void
  onTodoDueDateChange: (value: string) => void
  onAddTodo: () => void
  onRemoveTodo: (id: string) => void
  onSubmit: () => void
}

function formatLabel(value: string) {
  return value.replaceAll('_', ' ')
}

export function SessionCompletionDialog({
  intent,
  saving,
  error,
  detailsOpen,
  actualStartAt,
  actualEndAt,
  attendanceOutcome,
  sessionOutcome,
  attendanceOutcomes,
  sessionOutcomes,
  canWriteProcessNote,
  processNote,
  processNoteLocked,
  todoTitle,
  todoDueDate,
  todos,
  onClose,
  onToggleDetails,
  onActualStartAtChange,
  onActualEndAtChange,
  onAttendanceOutcomeChange,
  onSessionOutcomeChange,
  onProcessNoteChange,
  onTodoTitleChange,
  onTodoDueDateChange,
  onAddTodo,
  onRemoveTodo,
  onSubmit,
}: SessionCompletionDialogProps) {
  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      className="modal-backdrop nested session-completion-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target && !saving) onClose()
      }}
    >
      <section className="modal-window session-completion-modal" role="dialog" aria-modal="true" aria-labelledby="session-completion-title">
        <header className="modal-header">
          <div>
            <p>Clinical completion</p>
            <h2 id="session-completion-title">Complete session</h2>
          </div>
          <ModalCloseButton label="Close clinical completion confirmation" disabled={saving} onClick={onClose} />
        </header>
        <div className="modal-body session-completion-body">
          <p className="session-completion-assumption">Attendance is recorded as attended and completed as planned. Booking times are used unless you edit them.</p>

          <button className="session-completion-details-toggle" type="button" disabled={saving} onClick={onToggleDetails}>
            {detailsOpen ? 'Hide times and outcome' : 'Edit times/outcome'}
          </button>
          {detailsOpen && (
            <div className="settings-form-grid booking-form-grid session-completion-details">
              <label><span>Actual start</span><input type="datetime-local" value={actualStartAt} disabled={saving} onChange={(event) => onActualStartAtChange(event.target.value)} /></label>
              <label><span>Actual end</span><input type="datetime-local" value={actualEndAt} disabled={saving} onChange={(event) => onActualEndAtChange(event.target.value)} /></label>
              <label><span>Attendance</span><select value={attendanceOutcome} disabled={saving} onChange={(event) => onAttendanceOutcomeChange(event.target.value)}>{attendanceOutcomes.map((outcome) => <option value={outcome} key={outcome}>{formatLabel(outcome)}</option>)}</select></label>
              <label><span>Outcome</span><select value={sessionOutcome} disabled={saving} onChange={(event) => onSessionOutcomeChange(event.target.value)}>{sessionOutcomes.map((outcome) => <option value={outcome} key={outcome}>{formatLabel(outcome)}</option>)}</select></label>
            </div>
          )}

          {canWriteProcessNote && (
            <label className="session-completion-note">
              <span>Process Note</span>
              <textarea
                rows={4}
                value={processNote}
                disabled={saving || processNoteLocked}
                placeholder="Write the session process note"
                onChange={(event) => onProcessNoteChange(event.target.value)}
              />
              <small>{processNoteLocked ? 'This Process Note is already completed and can be reviewed in the Patient File.' : 'Saved as this session’s internal Process Note.'}</small>
            </label>
          )}

          <section className="session-completion-todos" aria-label="Add to My To Do's">
            <span>Add to My To Do's</span>
            <div className="session-completion-todo-row">
              <input
                value={todoTitle}
                disabled={saving}
                placeholder="Follow up with this patient"
                aria-label="New personal to-do"
                onChange={(event) => onTodoTitleChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    onAddTodo()
                  }
                }}
              />
              <input
                type="date"
                value={todoDueDate}
                disabled={saving}
                aria-label="Optional to-do due date"
                onChange={(event) => onTodoDueDateChange(event.target.value)}
              />
              <Button variant="secondary" disabled={saving || !todoTitle.trim()} onClick={onAddTodo}>Add</Button>
            </div>
            {todos.length > 0 && (
              <ul className="session-completion-todo-list">
                {todos.map((todo) => (
                  <li key={todo.id}>
                    <span>{todo.title}{todo.dueDate ? ` · ${todo.dueDate}` : ''}</span>
                    <button type="button" disabled={saving} onClick={() => onRemoveTodo(todo.id)}>Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {error && <p className="session-completion-error" role="alert">{error}</p>}
        </div>
        <footer className="modal-footer session-completion-footer">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button disabled={saving} onClick={onSubmit}>
            {saving ? 'Saving' : intent === 'confirm_invoice' ? 'Complete & Confirm Invoice' : 'Complete Session'}
          </Button>
        </footer>
      </section>
    </div>,
    document.body,
  )
}
