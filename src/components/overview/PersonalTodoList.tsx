import { useMemo, useState } from 'react'
import { formatPatientPreferredName } from '../../lib/overview'
import { isPersonalTodoOverdue, sortPersonalTodos } from '../../lib/personalTodos'
import { Button, StatusBadge } from '../ui'

export type PersonalTodoPatient = {
  id: string
  first_name: string
  last_name: string
  preferred_name: string | null
}

export type PersonalTodoRow = {
  id: string
  title: string
  due_date: string | null
  patient_id: string | null
  completed_at: string | null
  created_at: string
}

type PersonalTodoListProps = {
  todos: PersonalTodoRow[]
  patients: PersonalTodoPatient[]
  todayKey: string
  saving?: boolean
  onAdd: (input: { title: string; dueDate: string; patientId: string }) => Promise<void> | void
  onToggle: (todo: PersonalTodoRow) => Promise<void> | void
  onEdit: (todo: PersonalTodoRow, input: { title: string; dueDate: string; patientId: string }) => Promise<void> | void
  onDelete: (todo: PersonalTodoRow) => Promise<void> | void
}

export function PersonalTodoList({
  todos,
  patients,
  todayKey,
  saving = false,
  onAdd,
  onToggle,
  onEdit,
  onDelete,
}: PersonalTodoListProps) {
  const [title, setTitle] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [patientQuery, setPatientQuery] = useState('')
  const [patientId, setPatientId] = useState('')
  const [showCompleted, setShowCompleted] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDueDate, setEditDueDate] = useState('')
  const [editPatientId, setEditPatientId] = useState('')
  const [hidingIds, setHidingIds] = useState<string[]>([])

  const patientById = useMemo(() => new Map(patients.map((patient) => [patient.id, patient])), [patients])
  const matchingPatients = useMemo(() => {
    const query = patientQuery.trim().toLowerCase()
    if (!query) return []
    return patients
      .filter((patient) => formatPatientPreferredName(patient).toLowerCase().includes(query))
      .slice(0, 6)
  }, [patientQuery, patients])

  const visibleTodos = useMemo(() => {
    const filtered = todos.filter((todo) => showCompleted || !todo.completed_at || hidingIds.includes(todo.id))
    return sortPersonalTodos(filtered, todayKey)
  }, [hidingIds, showCompleted, todayKey, todos])

  const submitNew = async () => {
    const nextTitle = title.trim()
    if (!nextTitle || saving) return
    await onAdd({ title: nextTitle, dueDate, patientId })
    setTitle('')
    setDueDate('')
    setPatientId('')
    setPatientQuery('')
  }

  const startEdit = (todo: PersonalTodoRow) => {
    setEditingId(todo.id)
    setEditTitle(todo.title)
    setEditDueDate(todo.due_date ?? '')
    setEditPatientId(todo.patient_id ?? '')
  }

  return (
    <div className="overview-personal-todos">
      <form
        className="overview-personal-add"
        onSubmit={(event) => {
          event.preventDefault()
          void submitNew()
        }}
      >
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Add a to-do and press Enter"
          aria-label="New personal to-do"
          disabled={saving}
        />
        <input
          type="date"
          value={dueDate}
          onChange={(event) => setDueDate(event.target.value)}
          aria-label="Optional due date"
          disabled={saving}
        />
        <div className="overview-personal-patient-picker">
          <input
            value={patientId ? formatPatientPreferredName(patientById.get(patientId)) : patientQuery}
            onChange={(event) => {
              setPatientId('')
              setPatientQuery(event.target.value)
            }}
            placeholder="Link patient (optional)"
            aria-label="Optional patient link"
            disabled={saving}
          />
          {matchingPatients.length > 0 && !patientId && (
            <div className="overview-personal-patient-options" role="listbox" aria-label="Matching patients">
              {matchingPatients.map((patient) => (
                <button
                  type="button"
                  key={patient.id}
                  onClick={() => {
                    setPatientId(patient.id)
                    setPatientQuery('')
                  }}
                >
                  {formatPatientPreferredName(patient)}
                </button>
              ))}
            </div>
          )}
        </div>
      </form>

      <div className="overview-personal-toolbar">
        <button type="button" className="overview-personal-toggle" onClick={() => setShowCompleted((current) => !current)}>
          {showCompleted ? 'Hide completed' : 'Show completed'}
        </button>
      </div>

      {visibleTodos.length ? (
        <div className="overview-personal-items" role="list">
          {visibleTodos.map((todo) => {
            const overdue = isPersonalTodoOverdue(todo, todayKey)
            const patient = todo.patient_id ? patientById.get(todo.patient_id) : null
            const hiding = hidingIds.includes(todo.id)
            if (editingId === todo.id) {
              return (
                <form
                  className="overview-personal-item is-editing"
                  key={todo.id}
                  onSubmit={(event) => {
                    event.preventDefault()
                    void onEdit(todo, { title: editTitle, dueDate: editDueDate, patientId: editPatientId })
                    setEditingId(null)
                  }}
                >
                  <input value={editTitle} onChange={(event) => setEditTitle(event.target.value)} aria-label="Edit to-do title" />
                  <input type="date" value={editDueDate} onChange={(event) => setEditDueDate(event.target.value)} aria-label="Edit due date" />
                  <select value={editPatientId} onChange={(event) => setEditPatientId(event.target.value)} aria-label="Edit linked patient">
                    <option value="">No patient</option>
                    {patients.map((item) => (
                      <option value={item.id} key={item.id}>{formatPatientPreferredName(item)}</option>
                    ))}
                  </select>
                  <Button type="submit" disabled={saving || !editTitle.trim()}>Save</Button>
                  <Button variant="ghost" onClick={() => setEditingId(null)}>Cancel</Button>
                </form>
              )
            }

            return (
              <article className={`overview-personal-item ${todo.completed_at || hiding ? 'is-complete' : ''} ${overdue ? 'is-overdue' : ''}`.trim()} key={todo.id} role="listitem">
                <label>
                  <input
                    type="checkbox"
                    checked={Boolean(todo.completed_at) || hiding}
                    disabled={saving}
                    onChange={() => {
                      if (!todo.completed_at) {
                        setHidingIds((current) => [...current, todo.id])
                        window.setTimeout(() => {
                          setHidingIds((current) => current.filter((id) => id !== todo.id))
                        }, 420)
                      }
                      void onToggle(todo)
                    }}
                  />
                  <span>
                    <strong>{todo.title}</strong>
                    <small>
                      {todo.due_date ?? 'No due date'}
                      {patient ? ` · ${formatPatientPreferredName(patient)}` : ''}
                    </small>
                  </span>
                </label>
                {overdue && <StatusBadge tone="danger">Overdue</StatusBadge>}
                <div className="overview-personal-actions">
                  <button type="button" onClick={() => startEdit(todo)}>Edit</button>
                  <button type="button" onClick={() => void onDelete(todo)}>Delete</button>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <p className="overview-todo-empty">{showCompleted ? 'No personal to-dos yet' : 'Nothing on your list'}</p>
      )}
    </div>
  )
}
